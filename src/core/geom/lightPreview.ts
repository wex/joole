/**
 * The preview light model (T6.18): core types and the pure shading
 * function. The formulas are verified against the qrad3 source in
 * `tools/qrad3/qrad3src/lightmap.c` (`CreateDirectLights`,
 * `GatherSampleLight`) on 02.12.2026:
 *
 * - point: scale = (intensity − distance) · dot — linear falloff;
 * - spot: the same linear falloff, zero outside the cone whose stopdot is
 *   cos(_cone degrees), default cone 10°;
 * - surface: scale = (intensity / distance²) · dot · dot2.
 *
 * dot is the cosine towards the light, dot2 the cosine of the light's own
 * normal towards the sample. What D6 leaves out: shadows (no TestLine),
 * bounced light and style tables.
 */

export type PreviewLightKind = 'point' | 'spot' | 'surface';

export interface PreviewLight {
  readonly kind: PreviewLightKind;
  /** World position: the entity origin or the patch centre. */
  readonly origin: readonly [number, number, number];
  /** Linear RGB colour, normalized so the largest channel is 1. */
  readonly color: readonly [number, number, number];
  /** The `light` value, qrad3 default 300. */
  readonly intensity: number;
  /** The light's own normal: the spot direction or the surface normal. */
  readonly normal: readonly [number, number, number];
  /** Spotlight cone cutoff as a cosine (stopdot in qrad3). */
  readonly stopdot: number;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Shades one point with the direct light of every light in the list, no
 * occlusion. Returns linear RGB; the caller adds ambient and scales.
 */
export function shadePoint(
  point: readonly [number, number, number],
  normal: readonly [number, number, number],
  lights: readonly PreviewLight[],
): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const light of lights) {
    const delta: [number, number, number] = [
      light.origin[0] - point[0],
      light.origin[1] - point[1],
      light.origin[2] - point[2],
    ];
    const dist = Math.hypot(delta[0], delta[1], delta[2]);
    if (dist <= 0) continue;
    delta[0] /= dist;
    delta[1] /= dist;
    delta[2] /= dist;
    const dot = dot3(delta, normal);
    if (dot <= 0.001) continue;

    let scale: number;
    if (light.kind === 'surface') {
      const dot2 = -dot3(delta, light.normal);
      if (dot2 <= 0.001) continue;
      scale = (light.intensity / (dist * dist)) * dot * dot2;
    } else {
      if (light.kind === 'spot') {
        const dot2 = -dot3(delta, light.normal);
        if (dot2 <= light.stopdot) continue;
      }
      scale = (light.intensity - dist) * dot;
    }
    if (scale <= 0) continue;
    r += scale * light.color[0];
    g += scale * light.color[1];
    b += scale * light.color[2];
  }
  return [r, g, b];
}
