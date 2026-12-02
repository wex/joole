import { describe, expect, it } from 'vitest';
import { makeBox } from './__tests__/helpers';
import { analyzeBrush, validateBrush } from './brush';
import { mergeBrushesConvex, mergeBrushPairConvex } from './merge';

describe('mergeBrushPairConvex', () => {
  it('merges two cubes sharing a face into the combined cuboid', () => {
    const a = makeBox([0, 0, 0], [64, 64, 64]);
    const b = makeBox([64, 0, 0], [128, 64, 64]);
    const result = mergeBrushPairConvex(a, b);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const analysis = analyzeBrush(result.value);
    expect(validateBrush(analysis).valid).toBe(true);
    expect(analysis.volume).toBeCloseTo(128 * 64 * 64, 1);
    expect(result.value.faces.length).toBe(6);
  });

  it('merges overlapping cubes', () => {
    const a = makeBox([0, 0, 0], [64, 64, 64]);
    const b = makeBox([32, 0, 0], [96, 64, 64]);
    const result = mergeBrushPairConvex(a, b);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(analyzeBrush(result.value).volume).toBeCloseTo(96 * 64 * 64, 1);
  });

  it('rejects an L-shaped union', () => {
    const a = makeBox([0, 0, 0], [64, 64, 64]);
    const b = makeBox([64, 64, 0], [128, 128, 64]);
    const result = mergeBrushPairConvex(a, b);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('not-convex-union');
  });

  it('rejects disjoint cubes whose hull spans empty space', () => {
    const a = makeBox([0, 0, 0], [64, 64, 64]);
    const b = makeBox([128, 0, 0], [192, 64, 64]);
    expect(mergeBrushPairConvex(a, b).ok).toBe(false);
  });

  it('keeps the texture of the face the hull plane came from', () => {
    const a = makeBox([0, 0, 0], [64, 64, 64]);
    const b = makeBox([64, 0, 0], [128, 64, 64]);
    b.faces[0]!.tex = { ...b.faces[0]!.tex, name: 'e2u1/own' };
    const result = mergeBrushPairConvex(a, b);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The +x hull face of the merged cuboid comes from b's +x face.
    const px = result.value.faces.find((f) => f.tex.name === 'e2u1/own');
    expect(px).toBeDefined();
  });
});

describe('mergeBrushesConvex', () => {
  it('merges a row of three cubes into one cuboid', () => {
    const boxes = [
      makeBox([0, 0, 0], [64, 64, 64]),
      makeBox([64, 0, 0], [128, 64, 64]),
      makeBox([128, 0, 0], [192, 64, 64]),
    ];
    const result = mergeBrushesConvex(boxes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(analyzeBrush(result.value).volume).toBeCloseTo(192 * 64 * 64, 1);
  });

  it('rejects fewer than two brushes', () => {
    expect(mergeBrushesConvex([makeBox([0, 0, 0], [64, 64, 64])])).toEqual({
      ok: false,
      error: 'too-few-brushes',
    });
  });

  it('rejects a selection whose union is not convex', () => {
    const boxes = [
      makeBox([0, 0, 0], [64, 64, 64]),
      makeBox([64, 0, 0], [128, 64, 64]),
      makeBox([192, 0, 0], [256, 64, 64]),
    ];
    expect(mergeBrushesConvex(boxes).ok).toBe(false);
  });
});
