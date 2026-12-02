/**
 * Planning of a custom texture import (T6.16): pure decisions about names,
 * sizes and collisions. Decoding and quantising live in core/formats and
 * the texture worker; storing lives in the Imported textures game source.
 */

/** What to do when the image size is not a multiple of 16. */
export type ImportResizeRule = 'pad' | 'crop' | 'stretch';

export interface ImportPlanInput {
  /** The original file name, extension included. */
  readonly fileName: string;
  readonly width: number;
  readonly height: number;
  /** The texture directory inside `textures/`, e.g. `e1u1`. */
  readonly directory: string;
  /** Names already present in that directory, lowercase without `.wal`. */
  readonly existing: readonly string[];
}

export interface ImportPlan {
  /** The texture name inside the wal: `directory/stem`, lowercase. */
  readonly textureName: string;
  /** The vfs path of the wal: `textures/directory/stem.wal`. */
  readonly vfsPath: string;
  readonly resize: {
    readonly width: number;
    readonly height: number;
    readonly rule: ImportResizeRule;
  } | null;
  readonly collision: boolean;
}

export class ImportNameError extends Error {
  constructor(public readonly reason: 'empty' | 'too-long' | 'bad-characters' | 'bad-directory') {
    super(reason);
    this.name = 'ImportNameError';
  }
}

/**
 * The texture stem from a file name: no extension, lowercase, spaces and
 * unusual characters to underscores. The wal name field is 32 bytes and
 * holds `directory/stem`, so the pair is length-checked together.
 */
export function textureStem(fileName: string): string {
  const base = fileName.replace(/\.[^.]*$/, '').toLowerCase();
  return base.replace(/[^a-z0-9_+-]/g, '_').replace(/^_+|_+$/g, '');
}

function validateDirectory(directory: string): void {
  if (!/^[a-z0-9_+-]+$/i.test(directory)) throw new ImportNameError('bad-directory');
}

function nextPowerOf16Up(size: number): number {
  return Math.ceil(size / 16) * 16;
}

function nextPowerOf16Down(size: number): number {
  return Math.max(16, Math.floor(size / 16) * 16);
}

/**
 * Plans one import. Sizes that are not multiples of 16 are resized by the
 * rule: pad extends with edge pixels, crop cuts, stretch resamples — the
 * actual pixel work happens in the dialog, the plan only decides the target
 * size so collisions are checked against what will be written.
 */
export function planImport(input: ImportPlanInput, resizeRule: ImportResizeRule): ImportPlan {
  const stem = textureStem(input.fileName);
  validateDirectory(input.directory);
  if (!stem || !/[a-z0-9]/.test(stem)) throw new ImportNameError('empty');
  const directory = input.directory.toLowerCase();
  const textureName = `${directory}/${stem}`;
  if (textureName.length > 31) throw new ImportNameError('too-long');

  let resize: ImportPlan['resize'] = null;
  if (input.width % 16 !== 0 || input.height % 16 !== 0) {
    if (resizeRule === 'crop') {
      resize = {
        width: nextPowerOf16Down(input.width),
        height: nextPowerOf16Down(input.height),
        rule: resizeRule,
      };
    } else {
      resize = {
        width: nextPowerOf16Up(input.width),
        height: nextPowerOf16Up(input.height),
        rule: resizeRule,
      };
    }
  }
  return {
    textureName,
    vfsPath: `textures/${textureName}.wal`,
    resize,
    collision: input.existing.includes(stem),
  };
}

/** Resizes rgba8 by the planned rule; pure pixel work, no DOM. */
export function resizeRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
  rule: ImportResizeRule,
): Uint8Array {
  if (rule === 'crop') {
    const out = new Uint8Array(targetWidth * targetHeight * 4);
    for (let y = 0; y < targetHeight; y++) {
      const sourceStart = y * width * 4;
      out.set(rgba.subarray(sourceStart, sourceStart + targetWidth * 4), y * targetWidth * 4);
    }
    return out;
  }
  if (rule === 'pad') {
    const out = new Uint8Array(targetWidth * targetHeight * 4);
    for (let y = 0; y < targetHeight; y++) {
      const sourceY = Math.min(y, height - 1);
      for (let x = 0; x < targetWidth; x++) {
        const sourceX = Math.min(x, width - 1);
        out.set(
          rgba.subarray((sourceY * width + sourceX) * 4, (sourceY * width + sourceX) * 4 + 4),
          (y * targetWidth + x) * 4,
        );
      }
    }
    return out;
  }
  // stretch: nearest-neighbour resampling.
  const out = new Uint8Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    const sourceY = Math.min(height - 1, Math.floor((y * height) / targetHeight));
    for (let x = 0; x < targetWidth; x++) {
      const sourceX = Math.min(width - 1, Math.floor((x * width) / targetWidth));
      out.set(
        rgba.subarray((sourceY * width + sourceX) * 4, (sourceY * width + sourceX) * 4 + 4),
        (y * targetWidth + x) * 4,
      );
    }
  }
  return out;
}
