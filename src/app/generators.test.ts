import { describe, expect, it } from 'vitest';
import { analyzeBrush, validateBrush } from '@core/geom/brush';
import {
  brushesToMapText,
  generateArch,
  generateBrushes,
  generateRoom,
  generateSpiralStairs,
  generateStairs,
} from './generators';

const TEX = 'e1u1/metal1_1';

function expectValid(brushes: ReturnType<typeof generateStairs>) {
  expect(brushes.length).toBeGreaterThan(0);
  for (const brush of brushes) {
    const analyzed = analyzeBrush(brush);
    expect(validateBrush(analyzed).valid, `brush ${brush.id}`).toBe(true);
  }
}

describe('parametric generators (T5.50)', () => {
  it('generates a hollow room with the requested outer dimensions', () => {
    const brushes = generateRoom({ width: 256, depth: 256, height: 128, thickness: 16 }, TEX);
    expectValid(brushes);
    let minX = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity;
    for (const brush of brushes) {
      const aabb = analyzeBrush(brush).aabb!;
      minX = Math.min(minX, aabb.min[0]);
      maxX = Math.max(maxX, aabb.max[0]);
      maxZ = Math.max(maxZ, aabb.max[2]);
    }
    expect(maxX - minX).toBe(256);
    expect(maxZ).toBe(128);
  });

  it('generates ascending full-height steps', () => {
    const brushes = generateStairs({ steps: 4, rise: 8, run: 16, width: 64 }, TEX);
    expectValid(brushes);
    expect(brushes).toHaveLength(4);
    const tops = brushes.map((b) => analyzeBrush(b).aabb!.max[2]);
    expect(tops).toEqual([8, 16, 24, 32]);
    const first = analyzeBrush(brushes[0]!).aabb!;
    expect(first.min[1]).toBe(-32);
    expect(first.max[1]).toBe(32);
  });

  it('generates spiral steps rotated about the center', () => {
    const brushes = generateSpiralStairs(
      { steps: 8, rise: 8, radius: 64, width: 48, angle: 30 },
      TEX,
    );
    expectValid(brushes);
    expect(brushes).toHaveLength(8);
    // Steps rotate: the second step is no longer axis-aligned in x.
    const aabb0 = analyzeBrush(brushes[0]!).aabb!;
    const aabb1 = analyzeBrush(brushes[1]!).aabb!;
    expect(aabb1.min[1]).not.toBeCloseTo(aabb0.min[1], 5);
    // Heights still ascend.
    expect(analyzeBrush(brushes[7]!).aabb!.max[2]).toBeCloseTo(64, 3);
  });

  it('generates a segmented arch with pillars and a rounded top', () => {
    const brushes = generateArch(
      { width: 128, height: 96, depth: 16, thickness: 16, segments: 8 },
      TEX,
    );
    expectValid(brushes);
    expect(brushes).toHaveLength(10);
    // The arc rises above the springline.
    const maxZ = Math.max(...brushes.map((b) => analyzeBrush(b).aabb!.max[2]));
    expect(maxZ).toBeGreaterThan(96 - 64);
  });

  it('serializes to .map text that round-trips through the parser', async () => {
    const brushes = generateStairs({ steps: 3, rise: 8, run: 16, width: 64 }, TEX);
    const text = brushesToMapText(brushes);
    expect(text).toContain('"classname" "worldspawn"');
    expect(text).toContain('e1u1/metal1_1');
    const { parseMap } = await import('@core/formats/mapParse');
    const parsed = parseMap(text);
    const nodes = [...parsed.nodes.values()].filter((n) => n.kind === 'brush');
    expect(nodes).toHaveLength(3);
  });

  it('generateBrushes rejects nothing on valid input and covers all kinds', () => {
    for (const [kind, params] of [
      ['room', { width: 128, depth: 128, height: 96, thickness: 16 }],
      ['stairs', { steps: 4, rise: 8, run: 16, width: 64 }],
      ['spiral-stairs', { steps: 6, rise: 8, radius: 64, width: 48, angle: 30 }],
      ['arch', { width: 128, height: 96, depth: 16, thickness: 16, segments: 6 }],
    ] as const) {
      expectValid(generateBrushes(kind, params, TEX));
    }
  });
});
