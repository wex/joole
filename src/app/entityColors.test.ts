import { describe, expect, it } from 'vitest';
import { parseQuakedBlocks } from '@core/formats/index';
import q2defText from '../game/q2/q2.def?raw';
import { sanitizeEntityColor } from './entityColors';

const VANILLA_ENTITY_DEFS = parseQuakedBlocks(q2defText);

function hueOf(rgb: readonly [number, number, number]): number {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta < 1e-9) return 0;
  let hue: number;
  if (max === r) hue = 60 * (((g - b) / delta) % 6);
  else if (max === g) hue = 60 * ((b - r) / delta + 2);
  else hue = 60 * ((r - g) / delta + 4);
  return ((hue % 360) + 360) % 360;
}

function saturationOf(rgb: readonly [number, number, number]): number {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta < 1e-9) return 0;
  const lightness = (max + min) / 2;
  return lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
}

function isRedRange(rgb: readonly [number, number, number]): boolean {
  // Achromatic colors (black, greys, white) have no meaningful hue and are
  // not red; neither are low-saturation tints.
  if (saturationOf(rgb) < 0.2) return false;
  const hue = hueOf(rgb);
  return hue <= 30 || hue >= 330;
}

describe('sanitizeEntityColor (T3.2)', () => {
  it('remaps pure red out of the red hue range', () => {
    const out = sanitizeEntityColor([1, 0, 0]);
    expect(isRedRange(out)).toBe(false);
    // Pure red rotated by +150 degrees lands at hue 150: green-cyan.
    expect(hueOf(out)).toBeCloseTo(150, 5);
    // Saturation and lightness are preserved: still a fully saturated color.
    expect(Math.max(...out)).toBeCloseTo(1, 9);
    expect(Math.min(...out)).toBeCloseTo(0, 9);
  });

  it('remaps red-orange and magenta-red out of the red range', () => {
    for (const color of [
      [1, 0.25, 0],
      [1, 0, 0.4],
      [0.6, 0.1, 0.05],
    ] as const) {
      expect(isRedRange(sanitizeEntityColor(color))).toBe(false);
    }
  });

  it('keeps non-red saturated colors unchanged', () => {
    for (const color of [
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0.6, 0],
      [0.5, 0, 1],
    ] as const) {
      const out = sanitizeEntityColor(color);
      expect(out[0]).toBeCloseTo(color[0], 9);
      expect(out[1]).toBeCloseTo(color[1], 9);
      expect(out[2]).toBeCloseTo(color[2], 9);
    }
  });

  it('keeps white, black and greys unchanged', () => {
    for (const color of [
      [1, 1, 1],
      [0, 0, 0],
      [0.5, 0.5, 0.5],
    ] as const) {
      const out = sanitizeEntityColor(color);
      expect(out[0]).toBeCloseTo(color[0], 9);
      expect(out[1]).toBeCloseTo(color[1], 9);
      expect(out[2]).toBeCloseTo(color[2], 9);
    }
  });

  it('orange at exactly hue 30 is remapped but hue 31 is not', () => {
    // hue 30 ≈ (1, 0.5, 0); hue 31 slightly greener.
    expect(isRedRange(sanitizeEntityColor([1, 0.5, 0]))).toBe(false);
    const barelyOut = sanitizeEntityColor([1, 0.55, 0]);
    expect(barelyOut[1]).toBeCloseTo(0.55, 9);
  });
});

describe('sanitizeEntityColor with vanilla definitions (T3.2)', () => {
  it('info_player_start keeps its parsed red definition but displays non-red', () => {
    const def = VANILLA_ENTITY_DEFS.find((d) => d.className === 'info_player_start');
    expect(def).toBeTruthy();
    // The QUAKED data itself stays faithful: pure red.
    expect([...def!.color]).toEqual([1, 0, 0]);
    expect(isRedRange(sanitizeEntityColor(def!.color))).toBe(false);
  });

  it('no vanilla definition displays in the red hue range', () => {
    for (const def of VANILLA_ENTITY_DEFS) {
      expect(isRedRange(sanitizeEntityColor(def.color))).toBe(false);
    }
  });
});
