import type { BrushNode, EntityNode, MapDocument, MapNode } from '@core/types/index';

/**
 * Map problem checker (T5.47): pure document analysis for the Problems tab.
 * Every problem names the node it concerns so the UI can select and frame it.
 */
export interface MapProblem {
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly nodeId: string | null;
}

function* walk(doc: MapDocument): Generator<MapNode> {
  const seen = new Set<string>();
  const stack: MapNode[] = [...doc.nodes.values()].filter((node) => !seen.has(node.id));
  // Children are ids into the same map; walk depth-first from the roots.
  const roots = [...doc.nodes.values()].filter((node) => {
    for (const other of doc.nodes.values()) {
      if ((other.kind === 'entity' || other.kind === 'group') && other.children.includes(node.id)) {
        return false;
      }
    }
    return true;
  });
  const pending = [...roots];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    yield node;
    if (node.kind === 'entity' || node.kind === 'group') {
      for (const id of node.children) {
        const child = doc.nodes.get(id);
        if (child) pending.push(child);
      }
    }
  }
  void stack;
}

function brushExtent(brush: BrushNode): number {
  // The bounding extent across every face point: zero or near-zero means the
  // brush collapsed to a sliver.
  let min = Infinity;
  let max = -Infinity;
  for (const face of brush.faces) {
    for (const point of face.points) {
      for (const component of point) {
        min = Math.min(min, component);
        max = Math.max(max, component);
      }
    }
  }
  return max - min;
}

/**
 * Checks the document for the classic mapping mistakes. `textureExists` is
 * the lookup the app layer injects, so the checker stays pure in core/.
 */
export function checkMapProblems(
  doc: MapDocument,
  textureExists: (name: string) => boolean,
): MapProblem[] {
  const problems: MapProblem[] = [];
  const all = [...walk(doc)];

  // Player start.
  if (
    !all.some(
      (n) => n.kind === 'entity' && prop(n as EntityNode, 'classname') === 'info_player_start',
    )
  ) {
    problems.push({
      severity: 'error',
      message: 'No info_player_start entity — the map cannot be played.',
      nodeId: null,
    });
  }

  // Unmatched target / targetname pairs.
  const targets = new Map<string, EntityNode>();
  const wanted = new Map<string, EntityNode>();
  for (const node of all) {
    if (node.kind !== 'entity') continue;
    const entity = node as EntityNode;
    const targetname = prop(entity, 'targetname');
    if (targetname) targets.set(targetname, entity);
    const target = prop(entity, 'target');
    if (target) wanted.set(target, entity);
  }
  for (const [name, entity] of wanted) {
    if (!targets.has(name)) {
      problems.push({
        severity: 'warning',
        message: `target "${name}" has no matching targetname.`,
        nodeId: entity.id,
      });
    }
  }

  // Missing textures, tiny and degenerate brushes.
  for (const node of all) {
    if (node.kind !== 'brush') continue;
    const brush = node as BrushNode;
    if (brush.faces.length < 4) {
      problems.push({
        severity: 'error',
        message: `Brush with ${brush.faces.length} planes — degenerate, qbsp3 will drop it.`,
        nodeId: brush.id,
      });
      continue;
    }
    for (const face of brush.faces) {
      const texture = face.tex?.name;
      if (texture && texture !== '' && !textureExists(texture)) {
        problems.push({
          severity: 'warning',
          message: `Texture "${texture}" is not in the loaded game data.`,
          nodeId: brush.id,
        });
        break;
      }
    }
    if (brushExtent(brush) < 1) {
      problems.push({
        severity: 'error',
        message: 'Brush collapsed to under one unit — degenerate.',
        nodeId: brush.id,
      });
    }
  }

  // Q2 limits, coarse: brush and entity counts.
  const brushCount = all.filter((n) => n.kind === 'brush').length;
  if (brushCount > 8192) {
    problems.push({
      severity: 'error',
      message: `${brushCount} brushes exceeds the qbsp3 map limit of 8192.`,
      nodeId: null,
    });
  }
  return problems;
}

function prop(entity: EntityNode, key: string): string | null {
  const hit = entity.props.find(([k]) => k === key);
  return hit ? hit[1] : null;
}
