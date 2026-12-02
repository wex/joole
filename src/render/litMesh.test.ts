import { describe, expect, it } from 'vitest';
import { tessellateLitPolygon, type LitShadeOptions } from './litMesh';
import type { PreviewLight } from '@core/geom/lightPreview';
import type { Vec3 } from '@core/types/index';

const noLights: LitShadeOptions = { lights: [], grid: 64, ambient: 0.2, brightness: 1 };

/** A square floor polygon at z=0, 128×128, CCW seen from above. */
function floor(size: number): { polygon: Vec3[]; normal: Vec3 } {
  return {
    polygon: [
      [0, 0, 0],
      [size, 0, 0],
      [size, size, 0],
      [0, size, 0],
    ],
    normal: [0, 0, 1],
  };
}

const uvIdentity = (p: Vec3): [number, number] => [p[0], p[1]];

describe('tessellateLitPolygon (T6.19)', () => {
  it('a 128-unit face on a 64 grid tessellates into 4 cells × 2 triangles', () => {
    const { polygon, normal } = floor(128);
    const vertices = tessellateLitPolygon(polygon, normal, 0, uvIdentity, noLights);
    // 4 cells, 2 triangles each, 3 vertices per triangle.
    expect(vertices.length).toBe(4 * 2 * 3);
  });

  it('a 32-unit face inside one cell still produces its polygon', () => {
    const { polygon, normal } = floor(32);
    const vertices = tessellateLitPolygon(polygon, normal, 0, uvIdentity, noLights);
    // One cell, clipped to the 32×32 square: 2 triangles.
    expect(vertices.length).toBe(2 * 3);
    // Every vertex is inside the original face.
    for (const vertex of vertices) {
      expect(vertex.position[0]).toBeGreaterThanOrEqual(-1e-6);
      expect(vertex.position[0]).toBeLessThanOrEqual(32 + 1e-6);
      expect(vertex.position[2]).toBeCloseTo(0, 6);
    }
  });

  it('vertex positions lie on the plane of a tilted face', () => {
    // Plane x + z = 64: a quad extruded in y.
    const polygon: Vec3[] = [
      [64, 0, 0],
      [0, 0, 64],
      [0, 64, 64],
      [64, 64, 0],
    ];
    const normal: Vec3 = [Math.SQRT1_2, 0, Math.SQRT1_2];
    const d = 64 * Math.SQRT1_2;
    const vertices = tessellateLitPolygon(polygon, normal, d, uvIdentity, noLights);
    expect(vertices.length).toBeGreaterThan(0);
    for (const vertex of vertices) {
      const dot =
        vertex.position[0] * normal[0] +
        vertex.position[1] * normal[1] +
        vertex.position[2] * normal[2];
      expect(dot).toBeCloseTo(d, 4);
    }
  });

  it('without lights every vertex is the ambient level', () => {
    const { polygon, normal } = floor(64);
    const vertices = tessellateLitPolygon(polygon, normal, 0, uvIdentity, noLights);
    expect(vertices[0]!.rgb).toEqual([51, 51, 51]); // 0.2 * 255
  });

  it('a point light brightens the vertices closest to it', () => {
    const light: PreviewLight = {
      kind: 'point',
      origin: [20, 10, 64],
      color: [1, 1, 1],
      intensity: 300,
      normal: [0, 0, -1],
      stopdot: 0,
    };
    const { polygon, normal } = floor(128);
    const vertices = tessellateLitPolygon(polygon, normal, 0, uvIdentity, {
      ...noLights,
      lights: [light],
      ambient: 0,
      // qrad units are large; a small scale keeps the test out of the
      // 255 clamp so the falloff stays visible.
      brightness: 0.002,
    });
    // The brightest vertex is closer to the light's xy than the dimmest.
    let brightest = vertices[0]!;
    let dimmest = vertices[0]!;
    for (const vertex of vertices) {
      if (vertex.rgb[0] > brightest.rgb[0]) brightest = vertex;
      if (vertex.rgb[0] < dimmest.rgb[0]) dimmest = vertex;
    }
    const distTo = (p: Vec3) => Math.hypot(p[0] - 20, p[1] - 10);
    expect(distTo(brightest.position)).toBeLessThan(distTo(dimmest.position));
    expect(brightest.rgb[0]).toBeGreaterThan(dimmest.rgb[0]);
  });
});
