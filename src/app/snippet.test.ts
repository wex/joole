import { describe, expect, it } from 'vitest';
import { selectionToSnippetText, snippetToPastePatch, isSnippetText } from './snippet';
import { createEmptyDocument, addNodePatch, applyPatch, createId } from '@core/doc/index';
import { makeBox } from '@core/geom/__tests__/helpers';
import type { GroupNode, EntityNode } from '@core/types/index';

function docWithSubtree() {
  let doc = createEmptyDocument();
  const brush = { ...makeBox([0, 0, 0], [64, 64, 64]), id: createId() };
  const entity: EntityNode = {
    kind: 'entity',
    id: createId(),
    children: [],
    props: [
      ['classname', 'func_door'],
      ['origin', '10 20 30'],
    ],
  } as EntityNode;
  doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, entity));
  doc = applyPatch(doc, addNodePatch(doc, entity.id, brush));
  return { doc, entity, brush };
}

describe('subtree snippets (T5.37)', () => {
  it('round-trips an entity with its brush subtree and fresh ids', () => {
    const { doc, entity, brush } = docWithSubtree();
    const text = selectionToSnippetText(doc, new Set([entity.id]));
    expect(text).toBeTruthy();
    expect(isSnippetText(text!)).toBe(true);
    const target = createEmptyDocument();
    const { patch, ids } = snippetToPastePatch(target, text!);
    expect(patch).toBeTruthy();
    const pasted = applyPatch(target, patch!);
    expect(ids.length).toBe(1);
    const pastedEntity = pasted.nodes.get(ids[0]!) as EntityNode;
    expect(pastedEntity.kind).toBe('entity');
    expect(pastedEntity.id).not.toBe(entity.id);
    expect(pastedEntity.props.find(([k]) => k === 'classname')?.[1]).toBe('func_door');
    expect(pastedEntity.children.length).toBe(1);
    const pastedBrush = pasted.nodes.get(pastedEntity.children[0]!);
    expect(pastedBrush?.kind).toBe('brush');
    expect(pastedBrush?.id).not.toBe(brush.id);
    expect(pasted.parent.get(pastedBrush!.id)).toBe(pastedEntity.id);
  });

  it('groups round-trip with attributes', () => {
    let doc = createEmptyDocument();
    const group = {
      kind: 'group',
      id: createId(),
      children: [],
      name: 'Hallway',
      hidden: true,
    } as unknown as GroupNode;
    const brush = { ...makeBox([0, 0, 0], [64, 64, 64]), id: createId() };
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, group));
    doc = applyPatch(doc, addNodePatch(doc, group.id, brush));
    const text = selectionToSnippetText(doc, new Set([group.id]))!;
    const target = createEmptyDocument();
    const { patch, ids } = snippetToPastePatch(target, text);
    const pasted = applyPatch(target, patch!);
    const pastedGroup = pasted.nodes.get(ids[0]!) as GroupNode;
    expect(pastedGroup.name).toBe('Hallway');
    expect(pastedGroup.hidden).toBe(true);
    expect(pastedGroup.children.length).toBe(1);
  });
});
