import type { BrushNode, EntityNode, MapDocument, MapNode } from '@core/types/index';
import { analyzeBrush } from '@core/geom/brush';
import { planeFromPoints } from '@core/geom/plane';
import { POINT_EPS } from '@core/geom/constants';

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

  // Q2 limits, verified against `common/qfiles.h` and qbsp3's `map.c` on
  // 02.12.2026 (T6.5): brushes 8192, entities 2048, texinfo 8192, planes
  // 65536. The texinfo count is the editor-side distinct-face-attribute
  // count, an upper estimate of what qbsp3 writes.
  const brushCount = all.filter((n) => n.kind === 'brush').length;
  if (brushCount > 8192) {
    problems.push({
      severity: 'error',
      message: `${brushCount} brushes exceeds the qbsp3 map limit of 8192.`,
      nodeId: null,
    });
  }
  const entityCount = all.filter((n) => n.kind === 'entity').length;
  if (entityCount > 2048) {
    problems.push({
      severity: 'error',
      message: `${entityCount} entities exceeds the qbsp3 map limit of 2048.`,
      nodeId: null,
    });
  }
  const texinfo = new Set<string>();
  let planeCount = 0;
  for (const node of all) {
    if (node.kind !== 'brush') continue;
    const brush = node as BrushNode;
    planeCount += brush.faces.length;
    for (const face of brush.faces) {
      texinfo.add(
        `${face.tex.name}|${face.tex.offset.join(',')}|${face.tex.rotation}|` +
          `${face.tex.scale.join(',')}|${face.tex.flags}|${face.tex.contents}|${face.tex.value}`,
      );
    }
  }
  if (texinfo.size > 8192) {
    problems.push({
      severity: 'error',
      message: `${texinfo.size} distinct face attribute sets exceeds the qbsp3 texinfo limit of 8192.`,
      nodeId: null,
    });
  }
  if (planeCount > 65536) {
    problems.push({
      severity: 'error',
      message: `${planeCount} planes exceeds the qbsp3 plane limit of 65536.`,
      nodeId: null,
    });
  }
  return problems;
}

/**
 * A plane signature of a brush: its face planes in canonical order, so two
 * brushes built as copies compare equal regardless of face order (T6.5).
 */
function brushSignature(brush: BrushNode): string | null {
  const planes: string[] = [];
  for (const face of brush.faces) {
    const plane = planeFromPoints(...face.points);
    if (!plane) return null;
    planes.push([plane.n[0], plane.n[1], plane.n[2], plane.d].map((v) => v.toFixed(4)).join(','));
  }
  planes.sort();
  return planes.join('|');
}

/**
 * Duplicate and off-grid brushes (T6.5). Duplicates share their whole plane
 * set and position; off-grid brushes have a derived vertex more than
 * POINT_EPS away from the integer grid, which qbsp3's edge arithmetic
 * rounds and cracks.
 */
export function checkBrushGeometry(doc: MapDocument): MapProblem[] {
  const problems: MapProblem[] = [];
  const seen = new Map<string, BrushNode>();
  const all = [...walk(doc)];
  for (const node of all) {
    if (node.kind !== 'brush') continue;
    const brush = node as BrushNode;
    const signature = brushSignature(brush);
    if (signature !== null) {
      const first = seen.get(signature);
      if (first) {
        problems.push({
          severity: 'warning',
          message: 'Duplicate brush — same planes as another brush.',
          nodeId: brush.id,
        });
      } else {
        seen.set(signature, brush);
      }
    }
    const analysis = analyzeBrush(brush);
    let offGrid = false;
    for (const polygon of analysis.polygons) {
      if (!polygon) continue;
      for (const point of polygon) {
        if (point.some((v) => Math.abs(v - Math.round(v)) > POINT_EPS)) {
          offGrid = true;
          break;
        }
      }
      if (offGrid) break;
    }
    if (offGrid) {
      problems.push({
        severity: 'warning',
        message: 'Brush has off-grid vertices — qbsp3 rounds them and the seams can crack.',
        nodeId: brush.id,
      });
    }
  }
  return problems;
}

function prop(entity: EntityNode, key: string): string | null {
  const hit = entity.props.find(([k]) => k === key);
  return hit ? hit[1] : null;
}
