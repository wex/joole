import type {
  BrushNode,
  Command,
  EntityNode,
  Id,
  MapDocument,
  MapNode,
  Patch,
  Vec3,
} from '@core/types/index';
import { applyPatch, createId, replaceNodePatch } from '@core/doc/index';
import {
  analyzeBrush,
  dot,
  flipBrush,
  normalize,
  reflectBrush,
  rotate90Brush,
  sub,
  type Aabb,
} from '@core/geom/index';
import { brushTargets } from './transformCommands';

function emptyPatch(): Patch {
  return {
    before: new Map(),
    after: new Map(),
    parentBefore: new Map(),
    parentAfter: new Map(),
  };
}

function mergeIndependent(into: Patch, patch: Patch): void {
  for (const [id, node] of patch.before) into.before.set(id, node);
  for (const [id, node] of patch.after) into.after.set(id, node);
  for (const [id, node] of patch.parentBefore) into.parentBefore.set(id, node);
  for (const [id, node] of patch.parentAfter) into.parentAfter.set(id, node);
}

function boundsOf(brushes: readonly BrushNode[]): Aabb | null {
  let out: Aabb | null = null;
  for (const brush of brushes) {
    const box = analyzeBrush(brush).aabb;
    if (!box) continue;
    out = out
      ? {
          min: [
            Math.min(out.min[0], box.min[0]),
            Math.min(out.min[1], box.min[1]),
            Math.min(out.min[2], box.min[2]),
          ],
          max: [
            Math.max(out.max[0], box.max[0]),
            Math.max(out.max[1], box.max[1]),
            Math.max(out.max[2], box.max[2]),
          ],
        }
      : box;
  }
  return out;
}

const axisNames = ['X', 'Y', 'Z'] as const;

/**
 * Flips the selected brushes in place across the axis-aligned plane through
 * the selection's center on that axis, so the operation is its own inverse.
 */
export function createFlipCommand(ids: readonly Id[], axis: 0 | 1 | 2): Command {
  const label = `Flip ${axisNames[axis]}`;
  return {
    label,
    run(doc) {
      const targets = brushTargets(doc, ids);
      const bounds = boundsOf(targets);
      if (!bounds) throw new Error('nothing to flip');
      const center = (bounds.min[axis]! + bounds.max[axis]!) / 2;
      const patch = emptyPatch();
      for (const brush of targets) {
        const result = flipBrush(brush, axis, center);
        if (!result.ok) throw new Error(`${label} would make brush ${brush.id} invalid`);
        mergeIndependent(patch, replaceNodePatch(doc, brush.id, result.value));
      }
      return patch;
    },
  };
}

/** Rotates the selection exactly 90° counterclockwise about Z through its center. */
export function createRotate90Command(ids: readonly Id[]): Command {
  return {
    label: 'Rotate 90°',
    run(doc) {
      const targets = brushTargets(doc, ids);
      const bounds = boundsOf(targets);
      if (!bounds) throw new Error('nothing to rotate');
      const center: readonly [number, number] = [
        (bounds.min[0] + bounds.max[0]) / 2,
        (bounds.min[1] + bounds.max[1]) / 2,
      ];
      const patch = emptyPatch();
      for (const brush of targets) {
        const result = rotate90Brush(brush, center);
        if (!result.ok) throw new Error(`Rotate 90° would make brush ${brush.id} invalid`);
        mergeIndependent(patch, replaceNodePatch(doc, brush.id, result.value));
      }
      return patch;
    },
  };
}

export interface MirrorResult {
  readonly patch: Patch;
  readonly ids: Id[];
  readonly targets: number;
}

function record(patch: Patch, id: Id, before: MapNode | null, after: MapNode | null): void {
  patch.before.set(id, before);
  patch.after.set(id, after);
}

/**
 * Qoole's mirror semantics: the selected brushes are duplicated and the
 * copies are flipped across the axis plane through the selection center. The
 * originals stay untouched; the copies become the new selection.
 */
export function mirrorSelectionPatch(
  doc: Readonly<MapDocument>,
  selection: ReadonlySet<Id>,
  axis: 0 | 1 | 2,
): MirrorResult | null {
  const targets = brushTargets(doc, [...selection]);
  if (targets.length === 0) return null;
  const bounds = boundsOf(targets);
  if (!bounds) return null;
  const center = (bounds.min[axis]! + bounds.max[axis]!) / 2;

  let patch: Patch | null = null;
  let working = doc;
  const copyIds: Id[] = [];
  for (const target of targets) {
    const flipped = flipBrush({ ...target, id: createId() }, axis, center);
    if (!flipped.ok) throw new Error(`Mirror would make brush ${target.id} invalid`);
    const copy = flipped.value;
    const parentId = working.parent.get(target.id);
    const parent = parentId ? working.nodes.get(parentId) : undefined;
    if (!parentId || !parent || parent.kind === 'brush') {
      throw new Error('mirrored brush has no container parent');
    }
    const effective = emptyPatch();
    record(effective, copy.id, null, copy);
    effective.parentBefore.set(copy.id, null);
    effective.parentAfter.set(copy.id, parentId);
    const index = parent.children.indexOf(target.id);
    const children = [...parent.children];
    children.splice(index + 1, 0, copy.id);
    record(effective, parentId, parent, { ...parent, children });
    patch = patch ? mergePatches(patch, effective) : effective;
    working = applyPatch(working, effective);
    copyIds.push(copy.id);
  }
  return patch ? { patch, ids: copyIds, targets: targets.length } : null;
}

function mergePatches(a: Patch, b: Patch): Patch {
  const out = emptyPatch();
  mergeIndependent(out, a);
  mergeIndependent(out, b);
  return out;
}

/** Collects the point entities within the selection, recursing into groups. */
function entityTargets(doc: Readonly<MapDocument>, ids: readonly Id[]): EntityNode[] {
  const out: EntityNode[] = [];
  const seen = new Set<Id>();
  const visit = (id: Id): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = doc.nodes.get(id);
    if (!node) return;
    if (node.kind === 'brush') return;
    if (node.kind === 'entity' && node.children.length === 0) {
      out.push(node);
    }
    for (const child of node.children) visit(child);
  };
  for (const id of ids) visit(id);
  return out;
}

/** Parses a point entity's origin key, or null when missing or malformed. */
function entityOrigin(entity: EntityNode): Vec3 | null {
  const raw = entity.props.find(([key]) => key === 'origin')?.[1];
  if (!raw) return null;
  const parts = raw.trim().split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((value) => !Number.isFinite(value))) return null;
  return [parts[0]!, parts[1]!, parts[2]!];
}

/**
 * Reflects a point entity across the plane: the origin mirrors exactly. The
 * yaw angle mirrors across the plane's horizontal trace when the plane is
 * vertical — the common case — and is otherwise left unchanged, since Quake
 * cannot represent a mirrored model and pitch/roll mirroring has no useful
 * meaning for point entities (documented approximation).
 */
function reflectEntity(
  entity: EntityNode,
  planePoint: Vec3,
  n: Vec3,
  newId?: Id,
): EntityNode | null {
  const origin = entityOrigin(entity);
  if (!origin) return null;
  const d = dot(sub(origin, planePoint), n);
  const mirrored: Vec3 = [
    origin[0] - 2 * d * n[0],
    origin[1] - 2 * d * n[1],
    origin[2] - 2 * d * n[2],
  ];
  const originValue = mirrored.map((value) => String(Math.round(value * 1000) / 1000)).join(' ');
  const vertical = Math.abs(n[2]) < 1e-9;
  const rawYaw = entity.props.find(([key]) => key === 'angle')?.[1];
  let angleValue: string | null = null;
  if (vertical && rawYaw !== undefined) {
    const yaw = Number(rawYaw);
    if (Number.isFinite(yaw)) {
      const phi = (Math.atan2(n[1], n[0]) * 180) / Math.PI + 90;
      angleValue = String(Math.round(((((2 * phi - yaw) % 360) + 360) % 360) * 100) / 100);
    }
  }
  const props: [string, string][] = entity.props.map(([key, value]) =>
    key === 'origin'
      ? [key, originValue]
      : key === 'angle' && angleValue !== null
        ? [key, angleValue]
        : [key, value],
  );
  return { ...entity, id: newId ?? entity.id, props };
}

/**
 * The plane mirror (T375.9): reflects the selected brushes across an
 * arbitrary plane. `copy` duplicates like the axis mirror — originals stay,
 * the copies become the selection — while in-place flipping moves the
 * originals. Point entities mirror their origins, with the yaw angle
 * adjusted for vertical planes.
 */
export function planeMirrorPatch(
  doc: Readonly<MapDocument>,
  selection: ReadonlySet<Id>,
  planePoint: Vec3,
  planeNormal: Vec3,
  copy: boolean,
): MirrorResult | null {
  const targets = brushTargets(doc, [...selection]);
  const entities = entityTargets(doc, [...selection]);
  if (targets.length === 0 && entities.length === 0) return null;
  const n = normalize(planeNormal);

  let patch: Patch | null = null;
  let working = doc;
  const resultIds: Id[] = [];
  for (const target of targets) {
    const reflected = reflectBrush(copy ? { ...target, id: createId() } : target, planePoint, n);
    if (!reflected.ok) throw new Error(`Mirror would make brush ${target.id} invalid`);
    const node = reflected.value;
    if (!copy) {
      const effective = emptyPatch();
      mergeIndependent(effective, replaceNodePatch(working, target.id, node));
      patch = patch ? mergePatches(patch, effective) : effective;
      working = applyPatch(working, effective);
      resultIds.push(target.id);
      continue;
    }
    const parentId = working.parent.get(target.id);
    const parent = parentId ? working.nodes.get(parentId) : undefined;
    if (!parentId || !parent || parent.kind === 'brush') {
      throw new Error('mirrored brush has no container parent');
    }
    const effective = emptyPatch();
    record(effective, node.id, null, node);
    effective.parentBefore.set(node.id, null);
    effective.parentAfter.set(node.id, parentId);
    const index = parent.children.indexOf(target.id);
    const children = [...parent.children];
    children.splice(index + 1, 0, node.id);
    record(effective, parentId, parent, { ...parent, children });
    patch = patch ? mergePatches(patch, effective) : effective;
    working = applyPatch(working, effective);
    resultIds.push(node.id);
  }
  for (const entity of entities) {
    const mirrored = reflectEntity(entity, planePoint, n, copy ? createId() : undefined);
    if (!mirrored) continue;
    if (!copy) {
      const effective = emptyPatch();
      mergeIndependent(effective, replaceNodePatch(working, entity.id, mirrored));
      patch = patch ? mergePatches(patch, effective) : effective;
      working = applyPatch(working, effective);
      resultIds.push(entity.id);
      continue;
    }
    const parentId = working.parent.get(entity.id);
    const parent = parentId ? working.nodes.get(parentId) : undefined;
    if (!parentId || !parent || parent.kind === 'brush') continue;
    const effective = emptyPatch();
    record(effective, mirrored.id, null, mirrored);
    effective.parentBefore.set(mirrored.id, null);
    effective.parentAfter.set(mirrored.id, parentId);
    const index = parent.children.indexOf(entity.id);
    const children = [...parent.children];
    children.splice(index + 1, 0, mirrored.id);
    record(effective, parentId, parent, { ...parent, children });
    patch = patch ? mergePatches(patch, effective) : effective;
    working = applyPatch(working, effective);
    resultIds.push(mirrored.id);
  }
  return patch ? { patch, ids: resultIds, targets: targets.length + entities.length } : null;
}
