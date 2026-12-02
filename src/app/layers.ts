/**
 * Layers (T5.28): named visibility groups independent of the group tree.
 * Membership is a node attribute (`layer`, the layer id) serialized with the
 * project like name/hidden/locked; the layer definitions live in the
 * project's editor data. Nothing layer-related is exported to `.map` — the
 * format has no concept for it, so the export rule is: strip on export.
 */
import type { Id, MapDocument, MapNode } from '@core/types/index';

/** One layer row in the project's editor data. */
export interface LayerRow {
  readonly id: string;
  readonly name: string;
  /** Wireframe tint in the views, as a CSS colour. */
  readonly color?: string;
  readonly hidden?: boolean;
  readonly locked?: boolean;
}

/** Parses the layers array out of project editor data, tolerating junk. */
export function parseLayers(editor: Record<string, unknown> | undefined): LayerRow[] {
  const raw = editor?.['layers'];
  if (!Array.isArray(raw)) return [];
  const out: LayerRow[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || typeof row['name'] !== 'string') continue;
    out.push({
      id: row['id'],
      name: row['name'],
      ...(typeof row['color'] === 'string' ? { color: row['color'] } : {}),
      ...(row['hidden'] === true ? { hidden: true } : {}),
      ...(row['locked'] === true ? { locked: true } : {}),
    });
  }
  return out;
}

/** The layer a node belongs to, or null. */
export function nodeLayer(node: MapNode): string | null {
  const value = (node as { layer?: string }).layer;
  return typeof value === 'string' && value ? value : null;
}

/**
 * Layer state of a node: hidden or locked when its layer is. Layers do not
 * nest, so unlike group state there is no chain walk — membership on the
 * node itself is all there is.
 */
export function layerState(
  node: MapNode,
  layers: readonly LayerRow[],
): { hidden: boolean; locked: boolean } {
  const id = nodeLayer(node);
  if (!id) return { hidden: false, locked: false };
  const layer = layers.find((row) => row.id === id);
  if (!layer) return { hidden: false, locked: false };
  return { hidden: !!layer.hidden, locked: !!layer.locked };
}

/** Combines layer state with the inherited group-chain state. */
export function effectiveNodeState(
  doc: Readonly<MapDocument>,
  id: Id,
  layers: readonly LayerRow[],
  groupState: (doc: Readonly<MapDocument>, id: Id) => { hidden: boolean; locked: boolean },
): { hidden: boolean; locked: boolean } {
  const chain = groupState(doc, id);
  const node = doc.nodes.get(id);
  if (!node) return chain;
  const layer = layerState(node, layers);
  return { hidden: chain.hidden || layer.hidden, locked: chain.locked || layer.locked };
}
