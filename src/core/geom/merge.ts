import type { BrushNode, FaceTexture, Plane, Result, Vec3 } from '@core/types/index';
import { analyzeBrush, validateBrush } from './brush';
import { baseWindingForPlane } from './winding';
import { intersectBrushes } from './csg';
import { PLANE_EPS, POINT_EPS } from './constants';
import { dot } from './vec3';

export type MergeError = 'too-few-brushes' | 'invalid-input' | 'not-convex-union';

function samePlane(a: Plane, b: Plane): boolean {
  return (
    Math.abs(a.n[0] - b.n[0]) <= PLANE_EPS &&
    Math.abs(a.n[1] - b.n[1]) <= PLANE_EPS &&
    Math.abs(a.n[2] - b.n[2]) <= PLANE_EPS &&
    Math.abs(a.d - b.d) <= PLANE_EPS
  );
}

interface KeptPlane {
  plane: Plane;
  tex: FaceTexture;
}

/**
 * The planes of the convex hull of the input brushes: exactly those input
 * planes whose half-space contains every vertex of every brush. Interior is
 * the negative side, matching analyzeBrush. Plane texture parameters are
 * inherited from the input face the plane came from.
 */
function hullPlanes(brushes: readonly BrushNode[]): KeptPlane[] {
  const vertices: Vec3[] = [];
  const keyed = new Map<string, Vec3>();
  for (const brush of brushes) {
    for (const polygon of analyzeBrush(brush).polygons) {
      if (!polygon) continue;
      for (const v of polygon) {
        const key = `${Math.round(v[0] / POINT_EPS)}:${Math.round(v[1] / POINT_EPS)}:${Math.round(v[2] / POINT_EPS)}`;
        if (!keyed.has(key)) {
          keyed.set(key, v);
          vertices.push(v);
        }
      }
    }
  }
  const kept: KeptPlane[] = [];
  for (const brush of brushes) {
    const planes = analyzeBrush(brush).planes;
    for (let i = 0; i < planes.length; i++) {
      const plane = planes[i];
      if (!plane) continue;
      if (kept.some((existing) => samePlane(existing.plane, plane))) continue;
      const containsAll = vertices.every((v) => dot(v, plane.n) - plane.d <= POINT_EPS);
      if (containsAll) kept.push({ plane, tex: { ...brush.faces[i]!.tex } });
    }
  }
  return kept;
}

function brushFromKept(template: BrushNode, kept: readonly KeptPlane[]): BrushNode {
  return {
    ...template,
    faces: kept.map(({ plane, tex }) => {
      const winding = baseWindingForPlane(plane);
      return { points: [winding[0]!, winding[1]!, winding[2]!], tex };
    }),
  };
}

function volumeOf(brush: BrushNode): number {
  return analyzeBrush(brush).volume;
}

function intersectionVolume(a: BrushNode, b: BrushNode): number {
  const result = intersectBrushes([a, b]);
  return result.ok ? volumeOf(result.value) : 0;
}

/**
 * Merges two valid convex brushes when their union is exactly convex. The
 * candidate hull is built from the containing input planes; exactness is
 * decided by the volume identity vol(hull) = vol(a) + vol(b) − vol(a ∩ b).
 */
export function mergeBrushPairConvex(a: BrushNode, b: BrushNode): Result<BrushNode, MergeError> {
  if (!validateBrush(analyzeBrush(a)).valid || !validateBrush(analyzeBrush(b)).valid) {
    return { ok: false, error: 'invalid-input' };
  }
  const kept = hullPlanes([a, b]);
  if (kept.length < 4) return { ok: false, error: 'not-convex-union' };
  const candidate = brushFromKept(a, kept);
  const analysis = analyzeBrush(candidate);
  if (!validateBrush(analysis).valid) return { ok: false, error: 'not-convex-union' };
  const expected = volumeOf(a) + volumeOf(b) - intersectionVolume(a, b);
  const tolerance = Math.max(analysis.volume, expected) * 1e-4 + PLANE_EPS;
  if (Math.abs(analysis.volume - expected) > tolerance) {
    return { ok: false, error: 'not-convex-union' };
  }
  return { ok: true, value: candidate };
}

/**
 * Iteratively merges the selection into one brush. Any exact pairwise merge
 * order converges to the same union when the union is convex; when no pair
 * merges before one brush remains, the union is reported as not convex.
 */
export function mergeBrushesConvex(brushes: readonly BrushNode[]): Result<BrushNode, MergeError> {
  if (brushes.length < 2) return { ok: false, error: 'too-few-brushes' };
  let remaining = [...brushes];
  let progress = true;
  while (remaining.length > 1 && progress) {
    progress = false;
    outer: for (let i = 0; i < remaining.length; i++) {
      for (let j = i + 1; j < remaining.length; j++) {
        const merged = mergeBrushPairConvex(remaining[i]!, remaining[j]!);
        if (merged.ok) {
          remaining = [merged.value, ...remaining.filter((_, k) => k !== i && k !== j)];
          progress = true;
          break outer;
        }
      }
    }
  }
  if (remaining.length !== 1) return { ok: false, error: 'not-convex-union' };
  return { ok: true, value: remaining[0]! };
}
