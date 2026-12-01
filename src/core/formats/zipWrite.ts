import type { Deflate } from '@core/types/index';

/**
 * The ZIP writer of T4.9: stored and deflated entries, CRC-32, central
 * directory, forward-slash lowercase ASCII paths, no ZIP64. Compression
 * is injected as a Deflate so the core stays free of DOM APIs.
 */

export interface ZipEntryInput {
  readonly path: string;
  readonly data: Uint8Array;
  /** Deflate when it helps, store otherwise (the default). */
  readonly compress?: boolean;
}

export class ZipWriteError extends Error {
  constructor(public readonly reason: 'non-ascii-name' | 'too-large' | 'too-many') {
    super(reason);
    this.name = 'ZipWriteError';
  }
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

/** CRC-32 (IEEE 802.3), the ZIP checksum. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.byteLength; i++) {
    crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function asciiBytes(name: string): Uint8Array {
  const out = new Uint8Array(name.length);
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    if (code > 0x7f) {
      throw new ZipWriteError('non-ascii-name');
    }
    out[i] = code;
  }
  return out;
}

const LOCAL_SIG = 0x04034b50;
const CDIR_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const U32_MAX = 0xffffffff;

/**
 * Writes one ZIP archive. Sizes are checked against the 32-bit limits;
 * beyond them the export fails clearly instead of writing a corrupt file.
 */
export async function writeZip(
  entries: readonly ZipEntryInput[],
  deflate: Deflate,
): Promise<Uint8Array> {
  if (entries.length > 0xffff) {
    throw new ZipWriteError('too-many');
  }
  interface Written {
    nameBytes: Uint8Array;
    crc: number;
    compressed: Uint8Array;
    size: number;
    method: number;
    offset: number;
  }
  const written: Written[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const path = entry.path.replace(/\\/g, '/').toLowerCase();
    const nameBytes = asciiBytes(path);
    const crc = crc32(entry.data);
    let method = 0;
    let compressed = entry.data;
    if (entry.compress !== false) {
      const deflated = await deflate(entry.data);
      if (deflated.byteLength < entry.data.byteLength) {
        compressed = deflated;
        method = 8;
      }
    }
    if (entry.data.byteLength > U32_MAX || compressed.byteLength > U32_MAX) {
      throw new ZipWriteError('too-large');
    }
    const header = new Uint8Array(30 + nameBytes.byteLength);
    const view = new DataView(header.buffer);
    view.setUint32(0, LOCAL_SIG, true);
    view.setUint16(4, 20, true); // version needed
    view.setUint16(6, 0, true); // flags: plain ascii names
    view.setUint16(8, method, true);
    view.setUint16(10, 0, true); // time
    view.setUint16(12, 0x21, true); // date: 1980-01-01
    view.setUint32(14, crc, true);
    view.setUint32(18, compressed.byteLength, true);
    view.setUint32(22, entry.data.byteLength, true);
    view.setUint16(26, nameBytes.byteLength, true);
    view.setUint16(28, 0, true); // extra length
    header.set(nameBytes, 30);
    chunks.push(header, compressed);
    written.push({
      nameBytes,
      crc,
      compressed,
      size: entry.data.byteLength,
      method,
      offset,
    });
    offset += header.byteLength + compressed.byteLength;
    if (offset > U32_MAX) {
      throw new ZipWriteError('too-large');
    }
  }

  const cdStart = offset;
  for (const entry of written) {
    const cd = new Uint8Array(46 + entry.nameBytes.byteLength);
    const view = new DataView(cd.buffer);
    view.setUint32(0, CDIR_SIG, true);
    view.setUint16(4, 20, true); // version made by
    view.setUint16(6, 20, true); // version needed
    view.setUint16(8, 0, true); // flags
    view.setUint16(10, entry.method, true);
    view.setUint16(12, 0, true); // time
    view.setUint16(14, 0x21, true); // date
    view.setUint32(16, entry.crc, true);
    view.setUint32(20, entry.compressed.byteLength, true);
    view.setUint32(24, entry.size, true);
    view.setUint16(28, entry.nameBytes.byteLength, true);
    view.setUint32(42, entry.offset, true);
    cd.set(entry.nameBytes, 46);
    chunks.push(cd);
    offset += cd.byteLength;
  }
  const cdSize = offset - cdStart;

  const eocd = new Uint8Array(22);
  const endView = new DataView(eocd.buffer);
  endView.setUint32(0, EOCD_SIG, true);
  endView.setUint16(8, written.length, true);
  endView.setUint16(10, written.length, true);
  endView.setUint32(12, cdSize, true);
  endView.setUint32(16, cdStart, true);
  chunks.push(eocd);
  offset += eocd.byteLength;

  const out = new Uint8Array(offset);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
