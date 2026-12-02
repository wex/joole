/**
 * Subtree snippets (T5.37): a JSON serialization of whole node subtrees —
 * brushes, point and brush entities, groups — with every node attribute.
 * Paste assigns fresh ids throughout. The JSON carries a magic prefix so the
 * clipboard can tell it apart from a legacy brush-only `.map` snippet.
 */
import { addNodePatch, applyPatch, createId, mergePatches } from '@core/doc/index';
import type {
  BrushNode,
  EntityNode,
  GroupNode,
  Id,
  MapDocument,
  MapNode,
  Patch,
  Vec3,
} from '@core/types/index';

export const SNIPPET_MAGIC = 'joole-snippet-v1:';

interface SnippetNode {
  readonly kind: 'brush' | 'entity' | 'group';
  readonly data: Record<string, unknown>;
  readonly children: readonly SnippetNode[];
}

/** Serialises one subtree — the node and everything below it. */
export function subtreeToSnippetData(doc: Readonly<MapDocument>, id: Id): SnippetNode | null {
  const node = doc.nodes.get(id);
  if (!node || node.id === doc.worldspawn) return null;
  const { id: _drop, ...data } = node as MapNode & { children?: readonly Id[] };
  void _drop;
  const children: SnippetNode[] = [];
  if (node.kind === 'entity' || node.kind === 'group') {
    for (const child of node.children) {
      const serialised = subtreeToSnippetData(doc, child);
      if (serialised) children.push(serialised);
    }
  }
  const { children: _children, ...rest } = data as Record<string, unknown> & { children?: unknown };
  void _children;
  return { kind: node.kind, data: rest as Record<string, unknown>, children };
}

/** Serialises the selection as one JSON snippet text, or null when empty. */
export function selectionToSnippetText(
  doc: Readonly<MapDocument>,
  selection: ReadonlySet<Id>,
): string | null {
  const roots: SnippetNode[] = [];
  for (const id of selection) {
    const serialised = subtreeToSnippetData(doc, id);
    if (serialised) roots.push(serialised);
  }
  if (roots.length === 0) return null;
  return SNIPPET_MAGIC + JSON.stringify({ roots });
}

/** True when the clipboard text is a JSON snippet rather than a .map one. */
export function isSnippetText(text: string): boolean {
  return text.trimStart().startsWith(SNIPPET_MAGIC);
}

function freshNode(data: Record<string, unknown>, kind: SnippetNode['kind']): MapNode {
  const base = { ...data, id: createId() } as Record<string, unknown>;
  if (kind === 'entity') {
    return {
      ...base,
      kind,
      children: [],
      props: (base['props'] as EntityNode['props']) ?? [],
    } as unknown as EntityNode;
  }
  if (kind === 'group') {
    return { ...base, kind, children: [] } as unknown as GroupNode;
  }
  return {
    ...base,
    kind,
    faces: (base['faces'] as BrushNode['faces']) ?? [],
  } as unknown as BrushNode;
}

export interface SnippetPasteResult {
  readonly patch: Patch | null;
  readonly ids: Id[];
}

/** Pastes a JSON snippet under the parent with fresh ids throughout. */
export function snippetToPastePatch(
  doc: Readonly<MapDocument>,
  text: string,
  parent: Id | null = null,
): SnippetPasteResult {
  const payload = JSON.parse(text.trimStart().slice(SNIPPET_MAGIC.length)) as {
    roots?: SnippetNode[];
  };
  const roots = payload.roots ?? [];
  let patch: Patch | null = null;
  let working = doc;
  const ids: Id[] = [];
  const target = parent ?? doc.worldspawn;

  const insert = (data: SnippetNode, into: Id): Id | null => {
    const node = freshNode(data.data, data.kind);
    // Containers insert empty and fill afterwards, so the parent chain is
    // valid for every child insert.
    const effective = addNodePatch(working, into, node);
    patch = patch ? mergePatches(patch, effective) : effective;
    working = applyPatch(working, effective);
    for (const child of data.children) insert(child, node.id);
    return node.id;
  };

  for (const root of roots) {
    const id = insert(root, target);
    if (id) ids.push(id);
  }
  return { patch, ids };
}

/** Moves every brush in a snippet text by the delta — used for paste offsets. */
export function offsetSnippetText(text: string, offset: Vec3): string {
  if (!isSnippetText(text)) return text;
  const payload = JSON.parse(text.trimStart().slice(SNIPPET_MAGIC.length)) as {
    roots?: SnippetNode[];
  };
  const move = (node: SnippetNode): void => {
    if (node.kind === 'brush') {
      const faces = node.data['faces'] as BrushNode['faces'] | undefined;
      if (faces) {
        for (const face of faces) {
          for (const point of face.points) {
            point[0] += offset[0];
            point[1] += offset[1];
            point[2] += offset[2];
          }
        }
      }
    } else {
      const props = node.data['props'] as EntityNode['props'] | undefined;
      const origin = props?.find(([key]) => key === 'origin');
      if (origin) {
        const parts = origin[1].split(/\s+/).map(Number);
        if (parts.length === 3 && parts.every((v) => Number.isFinite(v))) {
          origin[1] = `${parts[0]! + offset[0]} ${parts[1]! + offset[1]} ${parts[2]! + offset[2]}`;
        }
      }
    }
    for (const child of node.children) move(child);
  };
  for (const root of payload.roots ?? []) move(root);
  return SNIPPET_MAGIC + JSON.stringify(payload);
}
