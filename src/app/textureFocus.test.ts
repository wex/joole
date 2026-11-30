import { describe, expect, it } from 'vitest';
import { createEmptyDocument, applyPatch, addNodePatch } from '@core/doc/index';
import { makeBox } from '@core/geom/__tests__/helpers';
import type { MapDocument } from '@core/types/index';
import { stepTextureFocus, textureFocus } from './textureFocus';

function docWithBox(): { doc: MapDocument; id: string } {
  const doc = createEmptyDocument();
  const brush = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'b1' };
  const patch = addNodePatch(doc, doc.worldspawn, brush);
  return { doc: applyPatch(doc, patch), id: 'b1' };
}

describe('textureFocus (T1.6)', () => {
  it('anchors on the single selected brush, starting at the brush', () => {
    const { doc, id } = docWithBox();
    const focus = textureFocus(doc, new Set([id]), []);
    expect(focus.brush).toBe(id);
    expect(focus.length).toBe(7);
    expect(focus.position).toBe(0);
  });

  it('anchors on the face pick brush and tracks the picked face', () => {
    const { doc, id } = docWithBox();
    const focus = textureFocus(doc, new Set(), [{ brush: id, face: 2 }]);
    expect(focus.position).toBe(3);
  });

  it('is unavailable for several brushes or several pick brushes', () => {
    const { doc, id } = docWithBox();
    expect(textureFocus(doc, new Set([id, 'other']), []).brush).toBeNull();
    expect(
      textureFocus(doc, new Set(), [
        { brush: id, face: 0 },
        { brush: 'other', face: 0 },
      ]).brush,
    ).toBeNull();
  });

  it('steps from the brush enter the face cycle at the first or last face', () => {
    const { doc, id } = docWithBox();
    const atBrush = textureFocus(doc, new Set([id]), []);
    expect(stepTextureFocus(atBrush, 1)).toBe(0);
    expect(stepTextureFocus(atBrush, -1)).toBe(5);
  });

  it('steps from a single face cycle face-to-face forever (T35.3)', () => {
    const { doc, id } = docWithBox();
    // The cycle starting at face 0 visits every face and returns to face 0
    // without ever stopping at the whole brush (-1).
    let picks = [{ brush: id, face: 0 }];
    const forward: number[] = [];
    for (let i = 0; i < 6; i++) {
      const focus = textureFocus(doc, new Set([id]), picks);
      const target = stepTextureFocus(focus, 1);
      forward.push(target);
      picks = [{ brush: id, face: target }];
    }
    expect(forward).toEqual([1, 2, 3, 4, 5, 0]);
    // Backwards from face 0 the next stop is face 5, not the brush.
    const atFace0 = textureFocus(doc, new Set([id]), [{ brush: id, face: 0 }]);
    expect(stepTextureFocus(atFace0, -1)).toBe(5);
    // And backwards from face 5 continues to face 4.
    const atFace5 = textureFocus(doc, new Set([id]), [{ brush: id, face: 5 }]);
    expect(stepTextureFocus(atFace5, -1)).toBe(4);
  });

  it('steps never return the brush mid-cycle (T35.3)', () => {
    const { doc, id } = docWithBox();
    // Six steps in either direction from any face must complete the full
    // face cycle without a single -1.
    for (const direction of [1, -1] as const) {
      let picks = [{ brush: id, face: 2 }];
      const seen: number[] = [];
      for (let i = 0; i < 6; i++) {
        const focus = textureFocus(doc, new Set([id]), picks);
        const target = stepTextureFocus(focus, direction);
        expect(target).not.toBe(-1);
        seen.push(target);
        picks = [{ brush: id, face: target }];
      }
      expect(new Set(seen).size).toBe(6);
    }
  });

  it('returns -1 without an anchor', () => {
    const { doc } = docWithBox();
    const focus = textureFocus(doc, new Set(), []);
    expect(stepTextureFocus(focus, 1)).toBe(-1);
  });
});
