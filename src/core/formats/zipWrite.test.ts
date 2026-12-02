import { describe, expect, it } from 'vitest';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { crc32, writeZip, ZipWriteError } from './zipWrite';
import { readPkzDirectory, readPkzFile } from './pkz';
import type { ByteSource } from '@core/types/index';

const deflate = (data: Uint8Array): Promise<Uint8Array> =>
  Promise.resolve(new Uint8Array(deflateRawSync(data)));

function memSource(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.byteLength,
    read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)),
  };
}

async function roundTrip(entries: readonly { path: string; data: Uint8Array }[]) {
  const zip = await writeZip(entries, deflate);
  const source = memSource(zip);
  const dir = await readPkzDirectory(source);
  const out = new Map<string, string>();
  for (const entry of dir) {
    const data = await readPkzFile(source, entry, (compressed) =>
      Promise.resolve(new Uint8Array(inflateRawSync(compressed))),
    );
    out.set(entry.name, new TextDecoder().decode(data));
  }
  return out;
}

describe('crc32', () => {
  it('matches the known vectors', () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe(
      0x414fa339,
    );
  });
});

describe('writeZip (T4.9)', () => {
  it('round-trips through the pkz reader', async () => {
    const out = await roundTrip([
      { path: 'textures/e2u1/x.wal', data: new TextEncoder().encode('aaaa'.repeat(500)) },
      { path: 'pics/x.pcx', data: new TextEncoder().encode('pcxdata') },
    ]);
    expect(out.get('textures/e2u1/x.wal')).toBe('aaaa'.repeat(500));
    expect(out.get('pics/x.pcx')).toBe('pcxdata');
  });

  it('deflates compressible data and stores incompressible data', async () => {
    const repetitive = new Uint8Array(4096).fill(65);
    const random = new Uint8Array(randomBytes(4096));
    const zip = await writeZip(
      [
        { path: 'a.txt', data: repetitive },
        { path: 'b.txt', data: random },
      ],
      deflate,
    );
    const dir = await readPkzDirectory(memSource(zip));
    const a = dir.find((e) => e.name === 'a.txt')!;
    const b = dir.find((e) => e.name === 'b.txt')!;
    expect(a.method).toBe(8);
    expect(a.compressedSize).toBeLessThan(100);
    expect(b.method).toBe(0);
    expect(b.compressedSize).toBe(4096);
  });

  it('handles empty files and nested paths', async () => {
    const out = await roundTrip([
      { path: 'deep/nested/dir/file.txt', data: new Uint8Array() },
      { path: 'x.txt', data: new TextEncoder().encode('x') },
    ]);
    expect(out.get('deep/nested/dir/file.txt')).toBe('');
  });

  it('lowercases and forward-slashes paths', async () => {
    const zip = await writeZip(
      [{ path: 'Textures\\E2U1\\X.WAL', data: new TextEncoder().encode('d') }],
      deflate,
    );
    const dir = await readPkzDirectory(memSource(zip));
    expect(dir[0]!.name).toBe('textures/e2u1/x.wal');
  });

  it('rejects non-ascii names', async () => {
    await expect(
      writeZip([{ path: 'tekstö.wal', data: new Uint8Array() }], deflate),
    ).rejects.toThrow(ZipWriteError);
  });
});
