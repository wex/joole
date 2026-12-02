/**
 * Extracts the preview light list from the document (T6.18): point and
 * spot lights from entities, surface lights from faces whose texture
 * carries SURF_LIGHT — the texture's `value` is the intensity, as qrad3
 * treats it.
 */
import type { PreviewLight } from '@core/geom/lightPreview';
import type { MapDocument, EntityNode, BrushNode, Face } from '@core/types/index';
import { previewLightOfEntity } from '@game/q2/lights';
import { planeFromPoints } from '@core/geom/plane';
import { SURF_LIGHT } from '@game/q2/constants';

function propsToRecord(entity: EntityNode): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of entity.props) out[key] = value;
  return out;
}

function vec3Of(raw: string | undefined): [number, number, number] | null {
  if (!raw) return null;
  const parts = raw.trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return [parts[0]!, parts[1]!, parts[2]!];
}

function faceCentre(face: Face): [number, number, number] {
  const [a, b, c] = face.points;
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
}

export interface SurfaceLightInfo {
  /** Texture name to its surface flags and light value. */
  readonly attributes: ReadonlyMap<string, { flags: number; value: number }>;
}

/**
 * The light list of the document. Entity lights come first; a face whose
 * texture has SURF_LIGHT contributes one patch light at its plane centre,
 * intensity the texture value (qrad3 uses the value directly, verified in
 * `tools/qrad3/qrad3src/lightmap.c` and patches.c on 02.12.2026).
 */
export function extractPreviewLights(
  document: MapDocument,
  textures: SurfaceLightInfo['attributes'],
): PreviewLight[] {
  const out: PreviewLight[] = [];
  const entities: EntityNode[] = [];
  const brushes: BrushNode[] = [];
  for (const node of document.nodes.values()) {
    if (node.kind === 'entity') entities.push(node);
    if (node.kind === 'brush') brushes.push(node);
  }
  // Target lookup for spotlights: targetname to origin.
  const targetOrigins = new Map<string, [number, number, number]>();
  for (const entity of entities) {
    const keys = propsToRecord(entity);
    const targetname = keys['targetname'];
    const origin = vec3Of(keys['origin']);
    if (targetname && origin) targetOrigins.set(targetname, origin);
  }
  for (const entity of entities) {
    const keys = propsToRecord(entity);
    const classname = keys['classname'] ?? '';
    const origin = vec3Of(keys['origin']) ?? [0, 0, 0];
    const target = keys['target'];
    const light = previewLightOfEntity(
      { classname, keys, origin },
      target ? (targetOrigins.get(target) ?? null) : null,
    );
    if (light) out.push(light);
  }
  for (const brush of brushes) {
    for (const face of brush.faces) {
      const texture = face.tex.name.toLowerCase();
      const attributes = textures.get(texture);
      if (!attributes || (attributes.flags & SURF_LIGHT) === 0 || attributes.value <= 0) continue;
      const plane = planeFromPoints(face.points[0], face.points[1], face.points[2]);
      if (!plane) continue;
      // The face plane can face either way; qrad3 uses the surface's own
      // outward normal, which for a convex brush face is the plane normal.
      out.push({
        kind: 'surface',
        origin: faceCentre(face),
        color: [1, 1, 1],
        intensity: attributes.value,
        normal: [plane.n[0], plane.n[1], plane.n[2]],
        stopdot: 0,
      });
    }
  }
  return out;
}
