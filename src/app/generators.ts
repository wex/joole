/**
 * Parametric brush generators (T5.50): room-from-box, straight stairs,
 * spiral stairs and a segmented arch. The shapes reuse the conventions of
 * the starter library in `prefabLibrary.ts` but are generated from dialog
 * parameters instead of static snippets. Everything here is pure: a
 * generator returns validated brush nodes, and `brushesToMapText` turns
 * them into `.map` text so insertion can reuse the prefab paste pipeline.
 */
import type { BrushNode, FaceTexture, Vec3 } from '@core/types/index';
import { createPrimitiveBrush } from '@core/geom/primitives';
import { hollowBrush } from '@core/geom/csg';
import { transformBrush } from '@core/geom/transform';
import { mat4Multiply, mat4RotationZ, mat4Translation, mat4RotationY } from '@core/geom/mat4';
import { analyzeBrush, validateBrush } from '@core/geom/brush';
import { formatNumber } from '@core/formats/mapWrite';

export type GeneratorKind = 'room' | 'stairs' | 'spiral-stairs' | 'arch';

export interface GeneratorField {
  readonly key: string;
  readonly label: string;
  readonly default: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export interface GeneratorDefinition {
  readonly kind: GeneratorKind;
  readonly title: string;
  readonly fields: readonly GeneratorField[];
}

export type GeneratorParams = Readonly<Record<string, number>>;

export const GENERATOR_DEFINITIONS: readonly GeneratorDefinition[] = [
  {
    kind: 'room',
    title: 'Room from Box',
    fields: [
      { key: 'width', label: 'Width', default: 256, min: 32, max: 4096, step: 8 },
      { key: 'depth', label: 'Depth', default: 256, min: 32, max: 4096, step: 8 },
      { key: 'height', label: 'Height', default: 128, min: 32, max: 2048, step: 8 },
      { key: 'thickness', label: 'Wall thickness', default: 16, min: 4, max: 128, step: 4 },
    ],
  },
  {
    kind: 'stairs',
    title: 'Straight Stairs',
    fields: [
      { key: 'steps', label: 'Steps', default: 8, min: 2, max: 64, step: 1 },
      { key: 'rise', label: 'Step rise', default: 8, min: 2, max: 64, step: 2 },
      { key: 'run', label: 'Step run', default: 16, min: 4, max: 128, step: 4 },
      { key: 'width', label: 'Width', default: 64, min: 16, max: 512, step: 8 },
    ],
  },
  {
    kind: 'spiral-stairs',
    title: 'Spiral Stairs',
    fields: [
      { key: 'steps', label: 'Steps', default: 12, min: 3, max: 64, step: 1 },
      { key: 'rise', label: 'Step rise', default: 8, min: 2, max: 64, step: 2 },
      { key: 'radius', label: 'Radius', default: 64, min: 16, max: 512, step: 8 },
      { key: 'width', label: 'Step width', default: 48, min: 16, max: 256, step: 8 },
      { key: 'angle', label: 'Angle per step', default: 30, min: 5, max: 90, step: 5 },
    ],
  },
  {
    kind: 'arch',
    title: 'Arch',
    fields: [
      { key: 'width', label: 'Opening width', default: 128, min: 32, max: 1024, step: 8 },
      { key: 'height', label: 'Opening height', default: 96, min: 32, max: 1024, step: 8 },
      { key: 'depth', label: 'Wall depth', default: 16, min: 4, max: 128, step: 4 },
      { key: 'thickness', label: 'Arch thickness', default: 16, min: 4, max: 128, step: 4 },
      { key: 'segments', label: 'Arc segments', default: 8, min: 3, max: 32, step: 1 },
    ],
  },
];

function faceTexture(name: string): FaceTexture {
  return {
    name,
    offset: [0, 0],
    rotation: 0,
    scale: [1, 1],
    contents: 0,
    flags: 0,
    value: 0,
    attribsInFile: false,
  };
}

function box(id: string, min: Vec3, max: Vec3, texture: FaceTexture): BrushNode {
  const made = createPrimitiveBrush('box', { id, min, max, texture, sides: 4 });
  if (!made.ok) throw new Error(`generator box invalid: ${min} ${max}`);
  return made.value;
}

/** A hollow rectangular room sitting on z=0, centered on x/y. */
export function generateRoom(params: GeneratorParams, texture: string): BrushNode[] {
  const { width = 256, depth = 256, height = 128, thickness = 16 } = params;
  const tex = faceTexture(texture);
  const outer = box('g0', [-width / 2, -depth / 2, 0], [width / 2, depth / 2, height], tex);
  const hollowed = hollowBrush(outer, thickness, 'inward');
  if (!hollowed.ok) throw new Error('room hollowing failed');
  return hollowed.value;
}

/** Full-height ascending steps along +x, `width` wide along y, first step on z=0. */
export function generateStairs(params: GeneratorParams, texture: string): BrushNode[] {
  const { steps = 8, rise = 8, run = 16, width = 64 } = params;
  const tex = faceTexture(texture);
  const brushes: BrushNode[] = [];
  for (let i = 0; i < steps; i++) {
    brushes.push(
      box(`g${i}`, [i * run, -width / 2, 0], [(i + 1) * run, width / 2, (i + 1) * rise], tex),
    );
  }
  return brushes;
}

/** Steps winding around the z axis; each step is a box rotated about the center. */
export function generateSpiralStairs(params: GeneratorParams, texture: string): BrushNode[] {
  const { steps = 12, rise = 8, radius = 64, width = 48, angle = 30 } = params;
  const tex = faceTexture(texture);
  const depth = radius / 2;
  const brushes: BrushNode[] = [];
  for (let i = 0; i < steps; i++) {
    const step = box(
      `g${i}`,
      [radius - width / 2, -depth / 2, i * rise],
      [radius + width / 2, depth / 2, (i + 1) * rise],
      tex,
    );
    const rotated = transformBrush(step, mat4RotationZ(angle * i));
    if (!rotated.ok) throw new Error('spiral step rotation failed');
    brushes.push(rotated.value);
  }
  return brushes;
}

/**
 * A doorway arch in the x/z plane, `depth` deep along y: two pillars from
 * z=0 to the springline at `height - width/2`, and a semicircular arc of
 * rotated boxes on top, each spanning `thickness` radially.
 */
export function generateArch(params: GeneratorParams, texture: string): BrushNode[] {
  const { width = 128, height = 96, depth = 16, thickness = 16, segments = 8 } = params;
  const tex = faceTexture(texture);
  const radius = width / 2;
  const spring = Math.max(height - radius, 8);
  const brushes: BrushNode[] = [];
  const pillarTop = spring;
  brushes.push(
    box('g-p0', [-radius - thickness, -depth / 2, 0], [-radius, depth / 2, pillarTop], tex),
  );
  brushes.push(
    box('g-p1', [radius, -depth / 2, 0], [radius + thickness, depth / 2, pillarTop], tex),
  );
  for (let i = 0; i < segments; i++) {
    const mid = ((i + 0.5) / segments) * Math.PI;
    const cx = Math.cos(mid) * (radius + thickness / 2);
    const cz = spring + Math.sin(mid) * (radius + thickness / 2);
    const chord = (Math.PI / segments) * (radius + thickness / 2);
    // A box aligned with the arc tangent: thickness radial, chord tangential.
    const segment = box(
      `g${i}`,
      [-chord / 2, -depth / 2, -thickness / 2],
      [chord / 2, depth / 2, thickness / 2],
      tex,
    );
    const degrees = (mid * 180) / Math.PI - 90;
    const matrix = mat4Multiply(mat4Translation([cx, 0, cz]), mat4RotationY(-degrees));
    const rotated = transformBrush(segment, matrix);
    if (!rotated.ok) throw new Error('arch segment rotation failed');
    brushes.push(rotated.value);
  }
  return brushes;
}

export function generateBrushes(
  kind: GeneratorKind,
  params: GeneratorParams,
  texture: string,
): BrushNode[] {
  const generated =
    kind === 'room'
      ? generateRoom(params, texture)
      : kind === 'stairs'
        ? generateStairs(params, texture)
        : kind === 'spiral-stairs'
          ? generateSpiralStairs(params, texture)
          : generateArch(params, texture);
  for (const brush of generated) {
    const analyzed = analyzeBrush(brush);
    if (!validateBrush(analyzed).valid) throw new Error(`${kind} produced an invalid brush`);
  }
  return generated;
}

/** Serializes generated brushes into `.map` text for the paste pipeline. */
export function brushesToMapText(brushes: readonly BrushNode[]): string {
  const lines: string[] = ['{', '"classname" "worldspawn"'];
  for (const brush of brushes) {
    lines.push('{');
    for (const face of brush.faces) {
      const pts = face.points
        .map((p) => `( ${formatNumber(p[0])} ${formatNumber(p[1])} ${formatNumber(p[2])} )`)
        .join(' ');
      const t = face.tex;
      lines.push(
        `${pts} ${t.name} ${formatNumber(t.offset[0])} ${formatNumber(t.offset[1])} ${formatNumber(t.rotation)} ${formatNumber(t.scale[0])} ${formatNumber(t.scale[1])}`,
      );
    }
    lines.push('}');
  }
  lines.push('}');
  return lines.join('\n') + '\n';
}
