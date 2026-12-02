import { WAL_HEADER_SIZE } from './wal';

/**
 * Quantises RGBA pixels to the game palette and writes a .wal (T6.15).
 * The mip construction is verified against `ext/Quake-2-Tools/qdata/images.c`
 * `Cmd_Mip` / `AveragePixels` on 02.12.2026: sizes must be multiples of 16,
 * every mip level is built from mip 0 by averaging the palette colours of
 * the source block in RGB and re-quantising the average, and index 255 is
 * the transparent colour (the tools map a stray 255 in opaque art to 1).
 */

export interface WalWriteOptions {
  /** Texture name inside the pak, without `textures/` or `.wal`. */
  readonly name: string;
  readonly width: number;
  readonly height: number;
  /** RGBA8 source pixels, top row first. */
  readonly rgba: Uint8Array;
  /** The 768-byte game palette (256 rgb triples). */
  readonly palette: Uint8Array;
  /** Floyd–Steinberg dithering of the mip-0 quantisation. Default off. */
  readonly dither?: boolean;
  readonly animname?: string;
  readonly flags?: number;
  readonly contents?: number;
  readonly value?: number;
}

export class WalWriteError extends Error {
  constructor(public readonly reason: 'bad-size' | 'bad-palette') {
    super(reason);
    this.name = 'WalWriteError';
  }
}

const TRANSPARENT = 255;

/**
 * A nearest-colour lookup over a 32³ uniform grid of RGB space, built once
 * per palette. Index 255 is excluded so opaque quantisation never lands on
 * the transparent index.
 */
export function buildPaletteLookup(palette: Uint8Array): Uint8Array {
  if (palette.byteLength < 768) throw new WalWriteError('bad-palette');
  const grid = 32;
  const table = new Uint8Array(grid * grid * grid);
  for (let ri = 0; ri < grid; ri++) {
    for (let gi = 0; gi < grid; gi++) {
      for (let bi = 0; bi < grid; bi++) {
        const r = Math.round((ri * 255) / (grid - 1));
        const g = Math.round((gi * 255) / (grid - 1));
        const b = Math.round((bi * 255) / (grid - 1));
        let best = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < 255; i++) {
          const dr = r - palette[i * 3]!;
          const dg = g - palette[i * 3 + 1]!;
          const db = b - palette[i * 3 + 2]!;
          const distance = dr * dr + dg * dg + db * db;
          if (distance < bestDistance) {
            bestDistance = distance;
            best = i;
          }
        }
        table[(ri * grid + gi) * grid + bi] = best;
      }
    }
  }
  return table;
}

function quantize(
  r: number,
  g: number,
  b: number,
  palette: Uint8Array,
  lookup: Uint8Array | null,
): number {
  if (lookup) {
    const ri = Math.min(31, Math.max(0, Math.round((r * 31) / 255)));
    const gi = Math.min(31, Math.max(0, Math.round((g * 31) / 255)));
    const bi = Math.min(31, Math.max(0, Math.round((b * 31) / 255)));
    return lookup[(ri * 32 + gi) * 32 + bi]!;
  }
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < 255; i++) {
    const dr = r - palette[i * 3]!;
    const dg = g - palette[i * 3 + 1]!;
    const db = b - palette[i * 3 + 2]!;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** Quantises rgba8 to palette indices; transparent pixels become 255. */
export function quantizeToPalette(
  rgba: Uint8Array,
  width: number,
  height: number,
  palette: Uint8Array,
  lookup: Uint8Array | null,
  dither: boolean,
): Uint8Array {
  const out = new Uint8Array(width * height);
  const alphaThreshold = 128;
  if (!dither) {
    for (let i = 0; i < width * height; i++) {
      if (rgba[i * 4 + 3]! < alphaThreshold) {
        out[i] = TRANSPARENT;
      } else {
        out[i] = quantize(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!, palette, lookup);
      }
    }
    return out;
  }
  // Floyd–Steinberg in float rgb over the mip-0 grid.
  const work = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    work[i * 3] = rgba[i * 4]!;
    work[i * 3 + 1] = rgba[i * 4 + 1]!;
    work[i * 3 + 2] = rgba[i * 4 + 2]!;
  }
  const spread = (x: number, y: number, er: number, eg: number, eb: number, factor: number) => {
    if (x < 0 || x >= width || y >= height) return;
    const at = (y * width + x) * 3;
    work[at] = work[at]! + er * factor;
    work[at + 1] = work[at + 1]! + eg * factor;
    work[at + 2] = work[at + 2]! + eb * factor;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (rgba[i * 4 + 3]! < alphaThreshold) {
        out[i] = TRANSPARENT;
        continue;
      }
      const r = work[i * 3]!;
      const g = work[i * 3 + 1]!;
      const b = work[i * 3 + 2]!;
      const index = quantize(r, g, b, palette, lookup);
      out[i] = index;
      const er = r - palette[index * 3]!;
      const eg = g - palette[index * 3 + 1]!;
      const eb = b - palette[index * 3 + 2]!;
      spread(x + 1, y, er, eg, eb, 7 / 16);
      spread(x - 1, y + 1, er, eg, eb, 3 / 16);
      spread(x, y + 1, er, eg, eb, 5 / 16);
      spread(x + 1, y + 1, er, eg, eb, 1 / 16);
    }
  }
  return out;
}

/**
 * Builds a mip level from mip 0 indices, matching `Cmd_Mip`: the palette
 * colours of the block are averaged in RGB and the average is re-quantised.
 * A block that is entirely transparent stays transparent; a mixed block is
 * averaged over its opaque pixels only.
 */
export function buildMipLevel(
  mip0: Uint8Array,
  width: number,
  height: number,
  level: number,
  palette: Uint8Array,
  lookup: Uint8Array | null,
): Uint8Array {
  const step = 1 << level;
  const outWidth = width >> level;
  const outHeight = height >> level;
  const out = new Uint8Array(outWidth * outHeight);
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let yy = 0; yy < step; yy++) {
        for (let xx = 0; xx < step; xx++) {
          const index = mip0[(y * step + yy) * width + x * step + xx]!;
          if (index === TRANSPARENT) continue;
          r += palette[index * 3]!;
          g += palette[index * 3 + 1]!;
          b += palette[index * 3 + 2]!;
          count++;
        }
      }
      out[y * outWidth + x] =
        count === 0 ? TRANSPARENT : quantize(r / count, g / count, b / count, palette, lookup);
    }
  }
  return out;
}

function writeFixedString(view: DataView, offset: number, max: number, text: string): void {
  const length = Math.min(max - 1, text.length);
  for (let i = 0; i < length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i) & 0xff);
  }
}

/** Writes a complete .wal: 100-byte header plus the four mip levels. */
export function writeWal(options: WalWriteOptions): Uint8Array {
  const { width, height, palette } = options;
  if (width % 16 !== 0 || height % 16 !== 0 || width <= 0 || height <= 0) {
    throw new WalWriteError('bad-size');
  }
  if (palette.byteLength < 768) throw new WalWriteError('bad-palette');
  const lookup = buildPaletteLookup(palette);
  const mip0 = quantizeToPalette(
    options.rgba,
    width,
    height,
    palette,
    lookup,
    options.dither ?? false,
  );
  const mips = [mip0];
  const offsets: number[] = [];
  let total = WAL_HEADER_SIZE;
  for (let level = 0; level < 4; level++) {
    offsets.push(total);
    if (level > 0) {
      mips.push(buildMipLevel(mip0, width, height, level, palette, lookup));
    }
    total += (width >> level) * (height >> level);
  }

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  writeFixedString(view, 0, 32, options.name);
  view.setUint32(32, width, true);
  view.setUint32(36, height, true);
  for (let i = 0; i < 4; i++) view.setUint32(40 + i * 4, offsets[i]!, true);
  writeFixedString(view, 56, 32, options.animname ?? '');
  view.setInt32(88, options.flags ?? 0, true);
  view.setInt32(92, options.contents ?? 0, true);
  view.setInt32(96, options.value ?? 0, true);
  for (let level = 0; level < 4; level++) {
    out.set(mips[level]!, offsets[level]!);
  }
  return out;
}
