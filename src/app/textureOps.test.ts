import { describe, expect, it } from 'vitest';
import { addNodePatch, applyPatch, createEmptyDocument, invertPatch } from '@core/doc/index';
import type { BrushNode, MapDocument } from '@core/types/index';
import { makeBox } from '../core/geom/__tests__/helpers';
import {
  allFacesOf,
  applyTexturePatch,
  fitTexturePatch,
  justifyTexturePatch,
  resetTexturePatch,
  shiftTexturePatch,
  rotateTexturePatch,
  setTexturePropertiesPatch,
  readTextureProperties,
} from './textureOps';

function documentWithBox(): { doc: MapDocument; brush: BrushNode } {
  const brush = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
  let doc = createEmptyDocument();
  doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush));
  return { doc, brush };
}

describe('texture operations', () => {
  it('applyTexture sets the name on the target faces only and undo restores', () => {
    const { doc, brush } = documentWithBox();
    const patch = applyTexturePatch(doc, [{ brush: 'target', face: 0 }], 'e1u1/test')!;
    const edited = applyPatch(doc, patch);
    const after = edited.nodes.get('target') as BrushNode;
    expect(after.faces[0]!.tex.name).toBe('e1u1/test');
    expect(after.faces[1]!.tex.name).toBe(brush.faces[1]!.tex.name);
    const undone = applyPatch(edited, invertPatch(patch));
    expect(undone.nodes.get('target')).toEqual(brush);
  });

  it('shift and rotate stay integral', () => {
    const { doc } = documentWithBox();
    const faces = allFacesOf(doc, ['target']);
    const shifted = applyPatch(doc, shiftTexturePatch(doc, faces, 8, -8)!);
    const edited = applyPatch(shifted, rotateTexturePatch(shifted, faces, 90)!);
    for (const face of (edited.nodes.get('target') as BrushNode).faces) {
      expect(face.tex.offset).toEqual([8, -8]);
      expect(face.tex.rotation).toBe(90);
    }
  });

  it('reset restores defaults but keeps the texture name', () => {
    const { doc } = documentWithBox();
    const faces = allFacesOf(doc, ['target']);
    let edited = applyPatch(doc, shiftTexturePatch(doc, faces, 16, 16)!);
    edited = applyPatch(edited, applyTexturePatch(edited, faces, 'e1u1/x')!);
    const reset = resetTexturePatch(edited, faces)!;
    const after = applyPatch(edited, reset);
    for (const face of (after.nodes.get('target') as BrushNode).faces) {
      expect(face.tex.offset).toEqual([0, 0]);
      expect(face.tex.rotation).toBe(0);
      expect(face.tex.scale).toEqual([1, 1]);
      expect(face.tex.name).toBe('e1u1/x');
    }
  });

  it('fit scales the texture to cover the face once', () => {
    const { doc } = documentWithBox();
    const faces = allFacesOf(doc, ['target']);
    const patch = fitTexturePatch(doc, faces, 64, 64)!;
    const edited = applyPatch(doc, patch);
    for (const face of (edited.nodes.get('target') as BrushNode).faces) {
      // A 64-unit face with a 64 texel texture fits at scale 1.
      expect(face.tex.scale[0]).toBeCloseTo(1, 5);
      expect(face.tex.scale[1]).toBeCloseTo(1, 5);
      expect(Number.isInteger(face.tex.offset[0])).toBe(true);
    }
  });

  it('justify aligns the chosen edge in texture space', () => {
    const { doc } = documentWithBox();
    const faces = allFacesOf(doc, ['target']);
    let edited = applyPatch(doc, shiftTexturePatch(doc, faces, 13, 7)!);
    const patch = justifyTexturePatch(edited, faces, 'left', 64, 64)!;
    edited = applyPatch(edited, patch);
    for (const face of (edited.nodes.get('target') as BrushNode).faces) {
      expect(Number.isInteger(face.tex.offset[0])).toBe(true);
    }
  });

  it('returns null for unknown faces', () => {
    const { doc } = documentWithBox();
    expect(applyTexturePatch(doc, [{ brush: 'missing', face: 0 }], 'x')).toBeNull();
    expect(applyTexturePatch(doc, [{ brush: 'target', face: 99 }], 'x')).toBeNull();
  });
});

describe('setTexturePropertiesPatch (T3.5)', () => {
  it('writes all five values to every target face and preserves the rest', () => {
    const { doc } = documentWithBox();
    const faces = [
      { brush: 'target', face: 0 },
      { brush: 'target', face: 1 },
    ];
    const patch = setTexturePropertiesPatch(doc, faces, {
      offsetX: 12,
      offsetY: -4,
      rotation: 45,
      scaleX: 0.5,
      scaleY: 2,
    });
    expect(patch).toBeTruthy();
    const next = applyPatch(doc, patch!);
    const node = next.nodes.get('target') as BrushNode;
    for (const index of [0, 1]) {
      expect([...node.faces[index]!.tex.offset]).toEqual([12, -4]);
      expect(node.faces[index]!.tex.rotation).toBe(45);
      expect([...node.faces[index]!.tex.scale]).toEqual([0.5, 2]);
    }
    // Untouched faces keep the defaults, and the texture name is preserved.
    expect([...node.faces[2]!.tex.offset]).toEqual([0, 0]);
    expect(node.faces[0]!.tex.name).toBe(node.faces[2]!.tex.name);
    // Undo restores the exact prior values.
    const undone = applyPatch(next, invertPatch(patch!));
    expect([...(undone.nodes.get('target') as BrushNode).faces[0]!.tex.scale]).toEqual([1, 1]);
  });

  it('quantizes offsets and rotation to integers', () => {
    const { doc } = documentWithBox();
    const patch = setTexturePropertiesPatch(doc, [{ brush: 'target', face: 0 }], {
      offsetX: 12.4,
      offsetY: 3.6,
      rotation: 44.4,
      scaleX: 1,
      scaleY: 1,
    });
    const next = applyPatch(doc, patch!);
    const tex = (next.nodes.get('target') as BrushNode).faces[0]!.tex;
    expect([...tex.offset]).toEqual([12, 4]);
    expect(tex.rotation).toBe(44);
  });

  it('rejects zero, NaN and infinite scales', () => {
    const { doc } = documentWithBox();
    for (const scale of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const [scaleX, scaleY] of [
        [scale, 1],
        [1, scale],
      ] as const) {
        expect(
          setTexturePropertiesPatch(doc, [{ brush: 'target', face: 0 }], {
            offsetX: 0,
            offsetY: 0,
            rotation: 0,
            scaleX,
            scaleY,
          }),
        ).toBeNull();
      }
    }
  });

  it('reads the properties of a face back', () => {
    const { doc } = documentWithBox();
    expect(readTextureProperties(doc, { brush: 'target', face: 0 })).toEqual({
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
    });
    expect(readTextureProperties(doc, { brush: 'target', face: 99 })).toBeNull();
    expect(readTextureProperties(doc, { brush: 'missing', face: 0 })).toBeNull();
  });
});
