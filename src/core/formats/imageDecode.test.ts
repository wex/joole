import { describe, expect, it } from 'vitest';
import { decodePcx } from './pcxDecode';
import { decodeTga } from './tga';

/** Builds a minimal pcx with the given indices, no RLE compression. */
function buildPcx(width: number, height: number, indices: number[]): Uint8Array {
  const header = new Uint8Array(128);
  header[0] = 0x0a;
  header[1] = 5;
  header[2] = 1;
  header[3] = 8;
  const view = new DataView(header.buffer);
  view.setUint16(4, 0, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, width - 1, true);
  view.setUint16(10, height - 1, true);
  // RLE-escape indices >= 0xc0.
  const data: number[] = [];
  for (const index of indices) {
    if (index >= 0xc0) {
      data.push(0xc1, index);
    } else {
      data.push(index);
    }
  }
  const palette = new Uint8Array(769);
  palette[0] = 0x0c;
  for (let i = 0; i < 256; i++) {
    palette[1 + i * 3] = i;
    palette[1 + i * 3 + 1] = 255 - i;
    palette[1 + i * 3 + 2] = 7;
  }
  const out = new Uint8Array(128 + data.length + 769);
  out.set(header, 0);
  out.set(data, 128);
  out.set(palette, 128 + data.length);
  return out;
}

/** Builds a minimal uncompressed true-colour tga, bottom-up origin. */
function buildTga(
  width: number,
  height: number,
  pixelSize: 24 | 32,
  pixels: number[],
  topOrigin = false,
): Uint8Array {
  const header = new Uint8Array(18);
  header[2] = 2;
  const view = new DataView(header.buffer);
  view.setUint16(12, width, true);
  view.setUint16(14, height, true);
  header[16] = pixelSize;
  header[17] = topOrigin ? 0x20 : 0;
  const out = new Uint8Array(18 + pixels.length);
  out.set(header, 0);
  out.set(pixels, 18);
  return out;
}

describe('decodePcx (T6.14)', () => {
  it('decodes indices through the palette, top row first', () => {
    const image = decodePcx(buildPcx(2, 2, [1, 2, 3, 4]));
    expect(image.width).toBe(2);
    expect(image.height).toBe(2);
    expect([...image.rgba.subarray(0, 4)]).toEqual([1, 254, 7, 255]);
    expect([...image.rgba.subarray(4, 8)]).toEqual([2, 253, 7, 255]);
    expect([...image.rgba.subarray(8, 12)]).toEqual([3, 252, 7, 255]);
  });

  it('decodes RLE runs', () => {
    // 0xc4 + 5 means five copies of 5.
    const header = new Uint8Array(128);
    header[0] = 0x0a;
    header[1] = 5;
    header[2] = 1;
    header[3] = 8;
    const view = new DataView(header.buffer);
    view.setUint16(8, 1, true);
    view.setUint16(10, 1, true);
    const palette = new Uint8Array(769);
    palette[0] = 0x0c;
    palette[1 + 5 * 3] = 9;
    const out = new Uint8Array(128 + 4 + 769);
    out.set(header, 0);
    out.set([0xc2, 5, 0xc2, 5], 128);
    out.set(palette, 132);
    const image = decodePcx(out);
    expect(image.width).toBe(2);
    expect(image.rgba[0]).toBe(9);
    expect(image.rgba[3 * 4 + 3]).toBe(255);
  });

  it('rejects junk', () => {
    expect(() => decodePcx(new Uint8Array(100))).toThrow('too small');
  });
});

describe('decodeTga (T6.14)', () => {
  it('decodes a bottom-up 24-bit image flipped to top-first', () => {
    // 2x2, bottom-up rows: bottom row red, top row green.
    const pixels = [
      0,
      0,
      255,
      0,
      0,
      255, // bottom row: red, red (bgr)
      0,
      255,
      0,
      0,
      255,
      0, // top row: green, green
    ];
    const image = decodeTga(buildTga(2, 2, 24, pixels));
    expect([...image.rgba.subarray(0, 4)]).toEqual([0, 255, 0, 255]);
    expect([...image.rgba.subarray(8, 12)]).toEqual([255, 0, 0, 255]);
  });

  it('keeps a top-origin image unflipped', () => {
    const pixels = [0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255];
    const image = decodeTga(buildTga(2, 2, 24, pixels, true));
    expect([...image.rgba.subarray(0, 4)]).toEqual([0, 255, 0, 255]);
  });

  it('reads the alpha of a 32-bit image', () => {
    const pixels = [0, 0, 255, 128, 0, 0, 255, 128, 0, 0, 255, 128, 0, 0, 255, 128];
    const image = decodeTga(buildTga(2, 2, 32, pixels, true));
    expect(image.rgba[3]).toBe(128);
  });

  it('rejects junk', () => {
    expect(() => decodeTga(new Uint8Array(10))).toThrow('too small');
  });
});
