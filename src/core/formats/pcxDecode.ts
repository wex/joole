/**
 * A full PCX decoder (T6.14): 8-bit, RLE-compressed, 256-colour palette.
 * The layout is verified against `ext/Quake-2/ref_gl/gl_image.c` `LoadPCX`
 * on 02.12.2026: manufacturer 0x0a, version 5, encoding 1, 8 bits per
 * pixel, the palette as 0x0c + 768 bytes at the file end. Unlike the
 * engine loader there is no size cap — the import resizes later.
 */
export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  /** RGBA8, top row first. */
  readonly rgba: Uint8Array;
}

export function decodePcx(bytes: Uint8Array): DecodedImage {
  if (bytes.byteLength < 128 + 769) throw new Error('pcx: file too small');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const manufacturer = bytes[0];
  const version = bytes[1];
  const encoding = bytes[2];
  const bitsPerPixel = bytes[3];
  if (manufacturer !== 0x0a || version !== 5 || encoding !== 1 || bitsPerPixel !== 8) {
    throw new Error('pcx: not an 8-bit RLE pcx');
  }
  const xmin = view.getUint16(4, true);
  const ymin = view.getUint16(6, true);
  const xmax = view.getUint16(8, true);
  const ymax = view.getUint16(10, true);
  const width = xmax - xmin + 1;
  const height = ymax - ymin + 1;
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) {
    throw new Error('pcx: bad dimensions');
  }
  if (bytes[bytes.byteLength - 769] !== 0x0c) throw new Error('pcx: no palette marker');
  const palette = bytes.subarray(bytes.byteLength - 768);

  const indices = new Uint8Array(width * height);
  let pos = 128;
  let x = 0;
  let y = 0;
  while (y < height) {
    if (pos >= bytes.byteLength - 769) throw new Error('pcx: truncated rle data');
    let dataByte = bytes[pos++]!;
    let runLength = 1;
    if ((dataByte & 0xc0) === 0xc0) {
      runLength = dataByte & 0x3f;
      dataByte = bytes[pos++]!;
    }
    while (runLength-- > 0) {
      if (x < width) indices[y * width + x] = dataByte;
      x++;
      if (x >= width) {
        x = 0;
        y++;
        if (y >= height) break;
      }
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i]!;
    rgba[i * 4] = palette[index * 3]!;
    rgba[i * 4 + 1] = palette[index * 3 + 1]!;
    rgba[i * 4 + 2] = palette[index * 3 + 2]!;
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}
