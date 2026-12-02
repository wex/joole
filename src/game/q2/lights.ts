/**
 * The Quake 2 specifics of the light model (T6.18): which classnames are
 * lights, the key defaults and the angle conventions, all verified against
 * `tools/qrad3/qrad3src/lightmap.c` `CreateDirectLights` on 02.12.2026.
 */
import type { PreviewLight } from '@core/geom/lightPreview';

/** Entity classnames qrad3 reads as lights. `light` covers the spotlight too. */
export const LIGHT_CLASSNAMES = new Set(['light', 'light_spot']);

export const DEFAULT_LIGHT_INTENSITY = 300;

/** Parses the light value: `light` first, then `_light`, default 300. */
export function lightIntensity(keys: Readonly<Record<string, string>>): number {
  const raw = keys['light'] ?? keys['_light'];
  const value = raw !== undefined ? Number(raw) : 0;
  return value || DEFAULT_LIGHT_INTENSITY;
}

/**
 * Parses `_color` and normalizes like qrad3's ColorNormalize: scaled so the
 * largest channel is 1. White when missing.
 */
export function lightColor(keys: Readonly<Record<string, string>>): [number, number, number] {
  const raw = keys['_color'];
  if (!raw) return [1, 1, 1];
  const parts = raw.trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some((p) => !Number.isFinite(p))) return [1, 1, 1];
  const max = Math.max(parts[0]!, parts[1]!, parts[2]!);
  if (max <= 0) return [1, 1, 1];
  return [parts[0]! / max, parts[1]! / max, parts[2]! / max];
}

/** The cone cosine: `_cone` degrees, default 10, as in CreateDirectLights. */
export function lightStopdot(keys: Readonly<Record<string, string>>): number {
  const cone = Number(keys['_cone']) || 10;
  return Math.cos((cone / 180) * Math.PI);
}

// Quake angle conventions: -1 is straight up, -2 straight down, anything
// else a yaw in the xy plane.
const ANGLE_UP = -1;
const ANGLE_DOWN = -2;

/** The spot direction for a light without a target, from its `angle` key. */
export function angleDirection(keys: Readonly<Record<string, string>>): [number, number, number] {
  const angle = Number(keys['angle'] ?? '0');
  if (angle === ANGLE_UP) return [0, 0, 1];
  if (angle === ANGLE_DOWN) return [0, 0, -1];
  const radians = (angle / 180) * Math.PI;
  return [Math.cos(radians), Math.sin(radians), 0];
}

function normalize(v: [number, number, number]): [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]);
  if (length <= 0) return [0, 0, -1];
  return [v[0] / length, v[1] / length, v[2] / length];
}

export interface LightEntityInput {
  readonly classname: string;
  readonly keys: Readonly<Record<string, string>>;
  readonly origin: readonly [number, number, number];
}

/**
 * Builds the preview light of one entity, or null when the entity is not
 * a light. A `light` with a target or the `light_spot` classname becomes
 * a spot, as in qrad3.
 */
export function previewLightOfEntity(
  entity: LightEntityInput,
  targetOrigin: readonly [number, number, number] | null,
): PreviewLight | null {
  if (!LIGHT_CLASSNAMES.has(entity.classname)) return null;
  const intensity = lightIntensity(entity.keys);
  const color = lightColor(entity.keys);
  const spot = entity.classname === 'light_spot' || Boolean(entity.keys['target']);
  if (!spot) {
    return {
      kind: 'point',
      origin: entity.origin,
      color,
      intensity,
      normal: [0, 0, -1],
      stopdot: 0,
    };
  }
  let normal: [number, number, number];
  if (targetOrigin) {
    normal = normalize([
      targetOrigin[0] - entity.origin[0],
      targetOrigin[1] - entity.origin[1],
      targetOrigin[2] - entity.origin[2],
    ]);
  } else {
    normal = angleDirection(entity.keys);
  }
  return {
    kind: 'spot',
    origin: entity.origin,
    color,
    intensity,
    normal,
    stopdot: lightStopdot(entity.keys),
  };
}
