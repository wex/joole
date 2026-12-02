import { describe, expect, it } from 'vitest';
import { buildMipLevel, quantizeToPalette, writeWal } from './walWrite';
import { readWalHeader, readWalMip0 } from './wal';

/** A four-colour test palette: black, red, green, white at indices 0-3. */
function testPalette(): Uint8Array {
  const palette = new Uint8Array(768);
  const colours: [number, number, number][] = [
    [0, 0, 0],
    [255, 0, 0],
    [0, 255, 0],
    [255, 255, 255],
  ];
  colours.forEach(([r, g, b], i) => {
    palette[i * 3] = r;
    palette[i * 3 + 1] = g;
    palette[i * 3 + 2] = b;
  });
  // Fill the rest with black so quantising is deterministic.
  return palette;
}

function rgbaOf(width: number, height: number, r: number, g: number, b: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

describe('quantizeToPalette (T6.15)', () => {
  it('maps exact palette colours to their indices', () => {
    const palette = testPalette();
    const out = quantizeToPalette(rgbaOf(2, 1, 255, 0, 0), 2, 1, palette, null, false);
    expect(out[0]).toBe(1);
    expect(out[1]).toBe(1);
  });

  it('maps transparent pixels to index 255', () => {
    const palette = testPalette();
    const rgba = rgbaOf(1, 1, 255, 0, 0);
    rgba[3] = 0;
    const out = quantizeToPalette(rgba, 1, 1, palette, null, false);
    expect(out[0]).toBe(255);
  });
});

describe('buildMipLevel (T6.15)', () => {
  it('averages in rgb through the palette and re-quantises', () => {
    const palette = testPalette();
    // 2x2 mip0: two red, two white -> average (255, 127, 127) -> nearest is
    // red or white by distance; with only 4 colours the closest is white if
    // green+blue dominate... check the maths instead: the result must be a
    // valid palette index and not 255.
    const mip0 = new Uint8Array([1, 1, 3, 3]);
    const mip = buildMipLevel(mip0, 2, 2, 1, palette, null);
    expect(mip.length).toBe(1);
    expect(mip[0]).not.toBe(255);
    // 2x2 averaging: r=(255+255+255+255)/4=255, g=(0+0+255+255)/4=127,
    // b=127. Distances: red (0,127,127) ~32258; white (0,128,128)~32768.
    expect(mip[0]).toBe(1);
  });

  it('keeps a fully transparent block transparent', () => {
    const palette = testPalette();
    const mip0 = new Uint8Array([255, 255, 255, 255]);
    const mip = buildMipLevel(mip0, 2, 2, 1, palette, null);
    expect(mip[0]).toBe(255);
  });
});

describe('writeWal (T6.15)', () => {
  it('writes a header the reader accepts, with contiguous mip levels', () => {
    const palette = testPalette();
    const bytes = writeWal({
      name: 'e1u1/testtex',
      width: 16,
      height: 16,
      rgba: rgbaOf(16, 16, 255, 0, 0),
      palette,
      flags: 4,
      contents: 1,
      value: 50,
      animname: 'e1u1/other',
    });
    const header = readWalHeader(bytes);
    expect(header.name).toBe('e1u1/testtex');
    expect(header.width).toBe(16);
    expect(header.height).toBe(16);
    expect(header.animname).toBe('e1u1/other');
    expect(header.flags).toBe(4);
    expect(header.contents).toBe(1);
    expect(header.value).toBe(50);
    // Mip sizes: 256, 64, 16, 4. Offsets contiguous from byte 100.
    expect(header.offsets[0]).toBe(100);
    expect(header.offsets[1]).toBe(100 + 256);
    expect(header.offsets[2]).toBe(100 + 256 + 64);
    expect(header.offsets[3]).toBe(100 + 256 + 64 + 16);
    expect(bytes.byteLength).toBe(100 + 256 + 64 + 16 + 4);
    const mip0 = readWalMip0(bytes, header);
    expect(mip0[0]).toBe(1);
  });

  it('refuses sizes that are not multiples of 16', () => {
    expect(() =>
      writeWal({
        name: 'x',
        width: 10,
        height: 16,
        rgba: rgbaOf(10, 16, 0, 0, 0),
        palette: testPalette(),
      }),
    ).toThrow('bad-size');
  });
});
