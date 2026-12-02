import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { makeBox } from './__tests__/helpers';
import { analyzeBrush, validateBrush } from './brush';
import { mergeBrushPairConvex } from './merge';

const extent = fc.integer({ min: 8, max: 512 });
const coord = fc.integer({ min: -256, max: 256 });

describe('convex merge property (T5.48)', () => {
  it('boxes sharing the y/z extents with x overlap always merge into the span box', () => {
    fc.assert(
      fc.property(coord, extent, extent, extent, extent, (x0, w1, w2, hy, hz) => {
        // a spans [x0, x0+w1], b starts inside a's x-range and extends past it.
        const a = makeBox([x0, 0, 0], [x0 + w1, hy, hz]);
        const overlapStart = x0 + Math.max(1, Math.floor(w1 / 2));
        const b = makeBox([overlapStart, 0, 0], [overlapStart + w2, hy, hz]);
        const result = mergeBrushPairConvex(a, b);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const analysis = analyzeBrush(result.value);
        expect(validateBrush(analysis).valid).toBe(true);
        const span = x0 + w1 > overlapStart + w2 ? x0 + w1 - x0 : overlapStart + w2 - x0;
        expect(analysis.volume).toBeCloseTo(span * hy * hz, 0);
      }),
      { numRuns: 40 },
    );
  });
});
