/**
 * The tessellated lit mesh of the Lit render style (T6.19, D10): every
 * face polygon is subdivided on a world-aligned grid and each vertex
 * carries the RGB8 light of shadePoint, so the per-vertex light is sampled
 * across the face rather than only at its corners.
 *
 * Tessellation: the polygon is projected onto the plane of its two
 * dominant axes. Every grid cell of the projection's bounding box is
 * clipped against the polygon's edge half-planes (Sutherland–Hodgman; the
 * winding is convex), and the clipped piece is un-projected onto the face
 * plane. The result is exact for convex brush windings.
 */
import type { Vec3 } from '@core/types/index';
import { shadePoint, type PreviewLight } from '@core/geom/lightPreview';

export interface LitShadeOptions {
  readonly lights: readonly PreviewLight[];
  /** Tessellation grid size in world units. */
  readonly grid: number;
  /** Ambient light added everywhere, 0–1. */
  readonly ambient: number;
  /** Scale of the direct light before the 0–255 mapping. */
  readonly brightness: number;
}

/** position 3×f32, uv 2×f32, rgb 3×u8, pad 3×u8 — stride 24 bytes. */
export const LIT_STRIDE = 24;

export interface LitVertex {
  readonly position: Vec3;
  readonly uv: [number, number];
  readonly rgb: [number, number, number];
}

type Vec2 = [number, number];

/**
 * Picks the two axes the polygon is most upright in: the plane normal's
 * dominant axis is the one dropped.
 */
function dominantAxes(normal: Vec3): [number, number, number] {
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  if (ax >= ay && ax >= az) return [1, 2, 0];
  if (ay >= ax && ay >= az) return [0, 2, 1];
  return [0, 1, 2];
}

interface HalfPlane {
  readonly nu: number;
  readonly nv: number;
  readonly au: number;
  readonly av: number;
}

/** Clips a convex 2D polygon by the half-plane (p − a)·n >= 0. */
function clipHalfPlane(poly: Vec2[], hp: HalfPlane): Vec2[] {
  const out: Vec2[] = [];
  const side = (p: Vec2) => (p[0] - hp.au) * hp.nu + (p[1] - hp.av) * hp.nv;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const sa = side(a);
    const sb = side(b);
    if (sa >= -1e-9) out.push(a);
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

/**
 * Tessellates one convex polygon on the world grid and shades every
 * vertex. `uvOf` maps world positions to texture texels. Returns triangles
 * as a flat vertex list (fans per clipped cell).
 */
export function tessellateLitPolygon(
  polygon: readonly Vec3[],
  normal: Vec3,
  planeD: number,
  uvOf: (p: Vec3) => [number, number],
  options: LitShadeOptions,
): LitVertex[] {
  const grid = Math.max(4, options.grid);
  const [u, v, dropped] = dominantAxes(normal);
  const ui = u as 0 | 1 | 2;
  const vi = v as 0 | 1 | 2;
  const di = dropped as 0 | 1 | 2;
  const project = (p: Vec3): Vec2 => [p[ui], p[vi]];
  const unproject = (uv: Vec2): Vec3 => {
    const out = [0, 0, 0] as unknown as Vec3;
    out[ui] = uv[0];
    out[vi] = uv[1];
    const rest = normal[ui] * uv[0] + normal[vi] * uv[1];
    out[di] = (planeD - rest) / normal[di];
    return out;
  };

  const poly2 = polygon.map(project);
  // The inward half-planes of the winding's edges. The inward direction is
  // decided against the centroid, so winding order does not matter.
  let cu = 0;
  let cv = 0;
  for (const [pu, pv] of poly2) {
    cu += pu;
    cv += pv;
  }
  cu /= poly2.length;
  cv /= poly2.length;
  const halfPlanes: HalfPlane[] = [];
  for (let i = 0; i < poly2.length; i++) {
    const a = poly2[i]!;
    const b = poly2[(i + 1) % poly2.length]!;
    const du = b[0] - a[0];
    const dv = b[1] - a[1];
    let nu = -dv;
    let nv = du;
    if (nu * (cu - a[0]) + nv * (cv - a[1]) < 0) {
      nu = -nu;
      nv = -nv;
    }
    halfPlanes.push({ nu, nv, au: a[0], av: a[1] });
  }

  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;
  for (const [pu, pv] of poly2) {
    minU = Math.min(minU, pu);
    maxU = Math.max(maxU, pu);
    minV = Math.min(minV, pv);
    maxV = Math.max(maxV, pv);
  }
  const startU = Math.floor(minU / grid) * grid;
  const startV = Math.floor(minV / grid) * grid;

  const shade = (p: Vec3): [number, number, number] => {
    const [r, g, b] = shadePoint(p, normal, options.lights);
    const map = (x: number) =>
      Math.max(0, Math.min(255, Math.round((options.ambient + x * options.brightness) * 255)));
    return [map(r), map(g), map(b)];
  };

  const vertices: LitVertex[] = [];
  for (let cellU = startU; cellU < maxU; cellU += grid) {
    for (let cellV = startV; cellV < maxV; cellV += grid) {
      let piece: Vec2[] = [
        [cellU, cellV],
        [cellU + grid, cellV],
        [cellU + grid, cellV + grid],
        [cellU, cellV + grid],
      ];
      for (const hp of halfPlanes) {
        piece = clipHalfPlane(piece, hp);
        if (piece.length < 3) break;
      }
      if (piece.length < 3) continue;
      const shaded = piece.map((uv) => {
        const position = unproject(uv);
        return { position, uv: uvOf(position), rgb: shade(position) };
      });
      for (let i = 1; i + 1 < shaded.length; i++) {
        vertices.push(shaded[0]!, shaded[i]!, shaded[i + 1]!);
      }
    }
  }
  return vertices;
}

// ---- Brush-level mesh building ----

import { analyzeBrush } from '@core/geom/brush';
import { texAxes } from '@core/geom/texAxes';
import type { BrushNode } from '@core/types/index';

export interface LitBrushPart {
  readonly texture: string;
  /** Interleaved position 3×f32, uv 2×f32, rgb 3×u8 + 3 pad: stride 24. */
  readonly data: ArrayBuffer;
  readonly vertexCount: number;
}

export type LitBrushMesh = LitBrushPart[];

/**
 * Builds the tessellated, per-vertex-lit mesh of one brush (T6.19). The
 * texture uv uses the same texAxes math as the ordinary mesh, so the lit
 * view keeps the texture under the light.
 */
export function buildLitBrushMesh(brush: BrushNode, options: LitShadeOptions): LitBrushMesh {
  const analysis = analyzeBrush(brush);
  const byTexture = new Map<string, LitVertex[]>();
  brush.faces.forEach((face, i) => {
    const polygon = analysis.polygons[i];
    const plane = analysis.planes[i];
    if (!polygon || !plane || polygon.length < 3) return;
    // Windings can be inverted; orient like buildBrushMesh so the normal
    // the shading uses is the outward one.
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let k = 0; k < polygon.length; k++) {
      const a = polygon[k]!;
      const b = polygon[(k + 1) % polygon.length]!;
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const flip = nx * plane.n[0] + ny * plane.n[1] + nz * plane.n[2] < 0;
    const oriented = flip ? [...polygon].reverse() : polygon;
    const normal: Vec3 = flip
      ? [-plane.n[0], -plane.n[1], -plane.n[2]]
      : [plane.n[0], plane.n[1], plane.n[2]];
    const d =
      normal[0] * oriented[0]![0] + normal[1] * oriented[0]![1] + normal[2] * oriented[0]![2];
    const axes = texAxes(plane, face.tex);
    const uvOf = (p: Vec3): [number, number] => [
      p[0] * axes.s[0] + p[1] * axes.s[1] + p[2] * axes.s[2] + axes.shiftS,
      p[0] * axes.t[0] + p[1] * axes.t[1] + p[2] * axes.t[2] + axes.shiftT,
    ];
    const tessellated = tessellateLitPolygon(oriented, normal, d, uvOf, options);
    const list = byTexture.get(face.tex.name) ?? [];
    list.push(...tessellated);
    byTexture.set(face.tex.name, list);
  });

  const parts: LitBrushPart[] = [];
  for (const [texture, vertices] of byTexture) {
    const data = new ArrayBuffer(vertices.length * LIT_STRIDE);
    const floats = new Float32Array(data);
    const bytes = new Uint8Array(data);
    vertices.forEach((vertex, i) => {
      const base = i * LIT_STRIDE;
      const f = base / 4;
      floats[f] = vertex.position[0];
      floats[f + 1] = vertex.position[1];
      floats[f + 2] = vertex.position[2];
      floats[f + 3] = vertex.uv[0];
      floats[f + 4] = vertex.uv[1];
      bytes[base + 20] = vertex.rgb[0];
      bytes[base + 21] = vertex.rgb[1];
      bytes[base + 22] = vertex.rgb[2];
    });
    parts.push({ texture, data, vertexCount: vertices.length });
  }
  return parts;
}
