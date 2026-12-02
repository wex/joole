import type { DecodedImage } from './pcxDecode';

/**
 * A TGA decoder (T6.14): uncompressed (types 1, 2, 3) and RLE (9, 10, 11);
 * true-colour 24/32-bit, colour-mapped and greyscale; both vertical
 * origins. The header layout is verified against
 * `ext/Quake-2/ref_gl/gl_image.c` `LoadTGA` on 02.12.2026; the engine
 * reads only true-colour, the decoder accepts the other colour-mapped and
 * greyscale forms because the import quantises to the palette anyway.
 * Output is RGBA8, top row first.
 */
export function decodeTga(bytes: Uint8Array): DecodedImage {
  if (bytes.byteLength < 18) throw new Error('tga: file too small');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const idLength = bytes[0]!;
  const colormapType = bytes[1]!;
  const imageType = bytes[2]!;
  const colormapIndex = view.getUint16(3, true);
  const colormapLength = view.getUint16(5, true);
  const colormapSize = bytes[7]!;
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const pixelSize = bytes[16]!;
  const attributes = bytes[17]!;
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) {
    throw new Error('tga: bad dimensions');
  }
  const rle = imageType >= 9;
  const baseType = rle ? imageType - 8 : imageType;
  if (baseType < 1 || baseType > 3) throw new Error(`tga: unsupported image type ${imageType}`);
  if (baseType === 1 && (colormapType !== 1 || colormapSize !== 24)) {
    throw new Error('tga: colour-mapped images need a 24-bit palette');
  }
  if (baseType !== 1 && colormapType !== 0) throw new Error('tga: unexpected colour map');
  if (baseType === 2 && pixelSize !== 24 && pixelSize !== 32) {
    throw new Error('tga: true-colour needs 24 or 32 bits');
  }
  if (baseType === 3 && pixelSize !== 8) throw new Error('tga: greyscale needs 8 bits');
  if (baseType === 1 && pixelSize !== 8) throw new Error('tga: colour-mapped needs 8 bits');

  let pos = 18 + idLength;
  let palette: Uint8Array | null = null;
  if (colormapType === 1) {
    const entries = colormapIndex + colormapLength;
    palette = new Uint8Array(entries * 3);
    for (let i = 0; i < entries; i++) {
      // TGA palette entries are BGR.
      palette[i * 3] = bytes[pos + i * 3 + 2]!;
      palette[i * 3 + 1] = bytes[pos + i * 3 + 1]!;
      palette[i * 3 + 2] = bytes[pos + i * 3]!;
    }
    pos += entries * 3;
  }

  const bytesPerPixel = pixelSize / 8;
  const count = width * height;
  const raw = new Uint8Array(count * 4);
  const readPixel = (): [number, number, number, number] => {
    if (pos + bytesPerPixel > bytes.byteLength) throw new Error('tga: truncated pixel data');
    if (baseType === 2) {
      const b = bytes[pos]!;
      const g = bytes[pos + 1]!;
      const r = bytes[pos + 2]!;
      const a = pixelSize === 32 ? bytes[pos + 3]! : 255;
      pos += bytesPerPixel;
      return [r, g, b, a];
    }
    const index = bytes[pos]!;
    pos += 1;
    if (baseType === 3) return [index, index, index, 255];
    return [palette![index * 3]!, palette![index * 3 + 1]!, palette![index * 3 + 2]!, 255];
  };

  let written = 0;
  const pixels: [number, number, number, number][] = [];
  while (written < count) {
    if (rle) {
      const header = bytes[pos++]!;
      const runCount = (header & 0x7f) + 1;
      if (header & 0x80) {
        const pixel = readPixel();
        for (let i = 0; i < runCount && written < count; i++) {
          pixels.push(pixel);
          written++;
        }
      } else {
        for (let i = 0; i < runCount && written < count; i++) {
          pixels.push(readPixel());
          written++;
        }
      }
    } else {
      pixels.push(readPixel());
      written++;
    }
  }

  // The origin: bit 5 of the attributes says top-left; otherwise rows are
  // bottom-up. Output is always top row first.
  const topOrigin = (attributes & 0x20) !== 0;
  for (let y = 0; y < height; y++) {
    const sourceRow = topOrigin ? y : height - 1 - y;
    for (let x = 0; x < width; x++) {
      const pixel = pixels[sourceRow * width + x]!;
      const at = (y * width + x) * 4;
      raw[at] = pixel[0];
      raw[at + 1] = pixel[1];
      raw[at + 2] = pixel[2];
      raw[at + 3] = pixel[3];
    }
  }
  return { width, height, rgba: raw };
}
