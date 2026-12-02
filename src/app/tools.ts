import type {
  Face,
  BrushNode,
  Command,
  EntityNode,
  FaceTexture,
  Id,
  MapDocument,
  Patch,
  Vec3,
} from '@core/types/index';
import {
  analyzeBrush,
  BrushBvh,
  mat4Multiply,
  mat4RotationX,
  mat4RotationY,
  mat4RotationZ,
  mat4Scaling,
  mat4Translation,
  OverlapCycler,
  type Aabb,
  type Mat4,
  type PickAxis,
  createPrimitiveBrush,
  type PrimitiveKind,
} from '@core/geom/index';
import { applyPatch, createId, mergePatches } from '@core/doc/index';
import { addNodePatch, replaceNodePatch } from '@core/doc/commands';
import { DEFAULT_TEXTURE } from '@game/q2/index';
import { createTransformCommand } from './transformCommands';
import { sizeAxes } from './sizeInput';
import { clipSelectionPatch } from './csg';
import { outermostGroupInScope, effectiveGroupState } from './groups';
import {
  brushFullyFiltered,
  entityFiltered,
  noDisplayFilter,
  type DisplayFilter,
} from './displayFilter';
import { clipPlaneFromPoints } from '@core/geom/csg';
import { planeMirrorPatch } from './mirrorCommands';
import { moveVertices, removeVertex as removeVertexEdit } from '@core/geom/vertexEdit';
import { createPointEntityPatch, entityOrigin } from './entities';
import { extractWireframe } from '@core/geom/brush';
import { POINT_EPS } from '@core/geom/constants';
import { distance } from '@core/geom/vec3';
import { snap, snapAxes, snapDepthExtent, snapGrid, snapWith } from './snap';

export type ToolView = PickAxis | '3d';

export interface ToolPointerEvent {
  readonly type: 'down' | 'move' | 'up';
  readonly button: number;
  readonly view: ToolView;
  /** The world point on the 2D view plane, or the camera position in 3D. */
  readonly point: Vec3;
  /** A perspective picking ray direction in 3D. */
  readonly direction?: Vec3;
  /** Edge/handle tolerance in world units. */
  readonly tolerance: number;
  readonly shift: boolean;
  readonly ctrl: boolean;
  /** Alt temporarily disables rotation snapping (T3.3). Optional for backwards compatibility. */
  readonly alt?: boolean;
}

export type PreviewSegment = readonly [Vec3, Vec3];

export interface ToolOutput {
  readonly commands: Command[];
  /** A click without extent in Brush mode asks for a typed size here (T15.4). */
  readonly sizePrompt?: { readonly view: PickAxis; readonly point: Vec3 };
  readonly selection?: ReadonlySet<Id>;
  readonly preview?: readonly PreviewSegment[];
  /** Rejected-edit segments, drawn dashed in `vp-invalid`. */
  readonly invalid?: readonly PreviewSegment[];
  /** Face selection reported by the texture tool (application state). */
  readonly faces?: readonly { brush: Id; face: number }[];
  /** Texture name picked by the eyedropper. */
  readonly pickedTexture?: string;
  /** The snapped world point under the cursor, when the tool tracks it. */
  readonly cursor?: Vec3 | null;
  /** The brushes this drag is editing (T1.7), drawn in the selection style. */
  readonly editing?: ReadonlySet<Id>;
  /** The vertex/edge/face handle dots (T1.8): state 0 idle, 1 hover, 2 active. */
  readonly handles?: readonly { point: Vec3; state: 0 | 1 | 2 }[];
  /** The size box of the in-progress edit, when the tool has one. */
  readonly measure?: { readonly min: Vec3; readonly max: Vec3 } | null;
  /** The group under the cursor in group-pick mode (T1.13), null when none. */
  readonly hover?: Id | null;
  /** Persistent state guide text for the viewport (T3.6); null clears it. */
  readonly guide?: string | null;
  /** A finished two-point measurement (T5.50); the editor logs and stores it. */
  readonly measured?: readonly [Vec3, Vec3];
}

export function boxSegments(min: Vec3, max: Vec3): PreviewSegment[] {
  const v: Vec3[] = [];
  for (const x of [min[0], max[0]])
    for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) v.push([x, y, z]);
  const at = (x: number, y: number, z: number) => (x * 2 + y) * 2 + z;
  const out: PreviewSegment[] = [];
  for (const x of [0, 1]) for (const y of [0, 1]) out.push([v[at(x, y, 0)]!, v[at(x, y, 1)]!]);
  for (const x of [0, 1]) for (const z of [0, 1]) out.push([v[at(x, 0, z)]!, v[at(x, 1, z)]!]);
  for (const y of [0, 1]) for (const z of [0, 1]) out.push([v[at(0, y, z)]!, v[at(1, y, z)]!]);
  return out;
}

/** The four edges of a 2D drag rectangle in its view plane. */
function rectSegments(start: Vec3, current: Vec3, view: ToolView): PreviewSegment[] {
  const [axis0, axis1] = planeAxes(view);
  const depth = depthAxis(view);
  const at = (a: number, b: number): Vec3 => {
    const point = [...start] as Vec3;
    point[axis0] = a;
    point[axis1] = b;
    point[depth] = start[depth]!;
    return point;
  };
  const x0 = Math.min(start[axis0]!, current[axis0]!);
  const x1 = Math.max(start[axis0]!, current[axis0]!);
  const y0 = Math.min(start[axis1]!, current[axis1]!);
  const y1 = Math.max(start[axis1]!, current[axis1]!);
  return [
    [at(x0, y0), at(x1, y0)],
    [at(x1, y0), at(x1, y1)],
    [at(x1, y1), at(x0, y1)],
    [at(x0, y1), at(x0, y0)],
  ];
}

export interface BoxPreview {
  readonly kind: 'box';
  readonly view: PickAxis;
  readonly start: Vec3;
  readonly current: Vec3;
}

export type ToolPreview = BoxPreview;

type Mode =
  | { kind: 'idle' }
  | { kind: 'box'; start: Vec3; view: PickAxis }
  | { kind: 'move'; last: Vec3; start: Vec3; view: ToolView; key: string }
  | {
      kind: 'rotate';
      last: Vec3;
      center: Vec3;
      view: ToolView;
      key: string;
      /** The accumulated unsnapped drag angle in degrees. */
      raw: number;
      /** The angle actually applied so far in degrees. */
      applied: number;
    }
  | {
      kind: 'scale';
      anchor: Vec3;
      start: Vec3;
      current: Vec3;
      view: ToolView;
      key: string;
      /** The world axes this handle scales; the compatibility corner gesture uses both plane axes. */
      axes: readonly (0 | 1 | 2)[];
    };

function planeAxes(view: ToolView): [0 | 1 | 2, 0 | 1 | 2] {
  return view === 'xy' ? [0, 1] : view === 'xz' ? [0, 2] : view === 'yz' ? [1, 2] : [0, 1];
}

function depthAxis(view: ToolView): 0 | 1 | 2 {
  return view === 'xy' ? 2 : view === 'xz' ? 1 : view === 'yz' ? 0 : 2;
}

/** Entity-local picking/visible bounds, injected from the app layer (T3.1). */
export type EntityLocalBoundsProvider = (node: EntityNode) => Aabb;

/** The symmetric fallback box used when no definition or model is known. */
export const ENTITY_FALLBACK_LOCAL_BOX: Aabb = { min: [-8, -8, -8], max: [8, 8, 8] };

const defaultEntityLocalBounds: EntityLocalBoundsProvider = () => ENTITY_FALLBACK_LOCAL_BOX;

function boundsOf(
  doc: Readonly<MapDocument>,
  ids: ReadonlySet<Id>,
  entityLocalBounds: EntityLocalBoundsProvider = defaultEntityLocalBounds,
): Aabb | null {
  let out: Aabb | null = null;
  const include = (box: Aabb | null) => {
    if (!box) return;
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
  };
  // Groups and brush entities carry their geometry in their children, so the
  // lookup descends: selecting a group frames its member brushes (T16.2).
  const visit = (id: Id, depth: number): void => {
    if (depth > 32) return;
    const node = doc.nodes.get(id);
    if (!node) return;
    if (node.kind === 'brush') {
      include(analyzeBrush(node).aabb);
      return;
    }
    if (node.kind === 'entity' && node.id !== doc.worldspawn && node.children.length === 0) {
      const origin = entityOrigin(node);
      if (origin) {
        const local = entityLocalBounds(node);
        include({
          min: [origin[0] + local.min[0], origin[1] + local.min[1], origin[2] + local.min[2]],
          max: [origin[0] + local.max[0], origin[1] + local.max[1], origin[2] + local.max[2]],
        });
      }
    }
    for (const child of node.children) visit(child, depth + 1);
  };
  for (const id of ids) visit(id, 0);
  return out;
}

function centerOf(box: Aabb): Vec3 {
  return [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ];
}

function around(point: Vec3, linear: Mat4): Mat4 {
  return mat4Multiply(
    mat4Translation(point),
    mat4Multiply(linear, mat4Translation([-point[0], -point[1], -point[2]])),
  );
}

function rotationFor(view: ToolView, degrees: number): Mat4 {
  return view === 'xz'
    ? mat4RotationY(degrees)
    : view === 'yz'
      ? mat4RotationX(degrees)
      : mat4RotationZ(degrees);
}

const DEFAULT_FACE_TEXTURE: FaceTexture = {
  name: DEFAULT_TEXTURE,
  offset: [0, 0],
  rotation: 0,
  scale: [1, 1],
  contents: 0,
  flags: 0,
  value: 0,
  attribsInFile: false,
};

type BrushMode = { kind: 'idle' } | { kind: 'draw'; start: Vec3; view: PickAxis };

/**
 * The Brush tool state machine. Dragging a rectangle in a 2D view creates the
 * selected primitive; the dimension perpendicular to that view defaults to 64
 * units centred on the view plane until the multi-view height workflow arrives.
 */
export class BrushTool {
  primitive: PrimitiveKind = 'box';
  sides = 8;
  private mode: BrushMode = { kind: 'idle' };

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    private readonly getGridSize: () => number,
    private readonly texture: FaceTexture = DEFAULT_FACE_TEXTURE,
    private readonly getInsertParent?: () => string,
  ) {}

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.view === '3d') {
      return { commands: [], cursor: null };
    }
    // Move events carry button -1 in the browser; the drag state lives in
    // this.mode, so only the down event is filtered by button.
    if (event.type === 'down' && event.button !== 0) {
      return { commands: [] };
    }
    const grid = this.getGridSize();
    const [axis0, axis1] = planeAxes(event.view);
    const point = [...event.point] as Vec3;
    point[axis0] = snap(point[axis0], grid);
    point[axis1] = snap(point[axis1], grid);

    if (event.type === 'down') {
      this.mode = { kind: 'draw', start: point, view: event.view };
      return { commands: [], cursor: point };
    }
    if (event.type === 'move') {
      if (this.mode.kind !== 'draw') return { commands: [], cursor: point, measure: null };
      const [min, max] = this.box(point);
      return {
        commands: [],
        preview: boxSegments(min, max),
        measure: { min, max },
        cursor: point,
      };
    }
    if (event.type !== 'up' || this.mode.kind !== 'draw') {
      return { commands: [] };
    }

    const [min, max] = this.box(point);
    const view = this.mode.view;
    this.mode = { kind: 'idle' };
    for (const axis of [axis0, axis1]) {
      if (min[axis] === max[axis]) {
        // A click: the size is typed instead, centred on the snapped point.
        return {
          commands: [],
          measure: null,
          cursor: point,
          sizePrompt: { view, point },
        };
      }
    }

    const result = createPrimitiveBrush(this.primitive, {
      id: createId(),
      min,
      max,
      texture: this.texture,
      sides: this.sides,
    });
    if (!result.ok) {
      return { commands: [] };
    }
    const brush = result.value;
    return {
      commands: [
        {
          label: `Add ${this.primitive}`,
          run: (doc) => addNodePatch(doc, this.getInsertParent?.() ?? doc.worldspawn, brush),
        },
      ],
      selection: new Set([brush.id]),
      measure: null,
      cursor: point,
    };
  }

  /** The box of the in-progress draw: in-plane snapped, depth on the grid. */
  private box(point: Vec3): [Vec3, Vec3] {
    if (this.mode.kind !== 'draw') return [point, point];
    const grid = this.getGridSize();
    const start = this.mode.start;
    const [axis0, axis1] = planeAxes(this.mode.view);
    const depth = depthAxis(this.mode.view);
    const min: Vec3 = [...point] as Vec3;
    const max: Vec3 = [...point] as Vec3;
    for (const axis of [axis0, axis1]) {
      min[axis] = Math.min(start[axis], point[axis]);
      max[axis] = Math.max(start[axis], point[axis]);
    }
    const [depthMin, depthMax] = snapDepthExtent(snap(start[depth], grid), grid);
    min[depth] = depthMin;
    max[depth] = depthMax;
    return [min, max];
  }

  /**
   * A brush of a typed size (T15.4), centred on the point on the view's two
   * axes and on the working plane along the depth — the same plane as a
   * drag-painted brush. The size is width, height and depth of the view.
   */
  createAt(view: PickAxis, center: Vec3, size: readonly [number, number, number]): ToolOutput {
    const grid = this.getGridSize();
    const axes = sizeAxes(view);
    const [depthMin, depthMax] = snapDepthExtent(snap(center[axes[2]], grid), grid);
    const middle: Vec3 = [...center] as Vec3;
    middle[axes[2]] = (depthMin + depthMax) / 2;
    const min: Vec3 = [...middle] as Vec3;
    const max: Vec3 = [...middle] as Vec3;
    axes.forEach((axis, i) => {
      min[axis] = middle[axis] - size[i]! / 2;
      max[axis] = middle[axis] + size[i]! / 2;
    });
    const result = createPrimitiveBrush(this.primitive, {
      id: createId(),
      min,
      max,
      texture: this.texture,
      sides: this.sides,
    });
    if (!result.ok) return { commands: [] };
    const brush = result.value;
    return {
      commands: [
        {
          label: `Add ${this.primitive}`,
          run: (doc) => addNodePatch(doc, this.getInsertParent?.() ?? doc.worldspawn, brush),
        },
      ],
      selection: new Set([brush.id]),
    };
  }

  cancel(): void {
    this.mode = { kind: 'idle' };
  }
}

/** The bounding box of the selected brushes, as the resize handles use it. */
export function selectionBounds(
  doc: Readonly<MapDocument>,
  ids: ReadonlySet<Id>,
  entityLocalBounds?: EntityLocalBoundsProvider,
): Aabb | null {
  return boundsOf(doc, ids, entityLocalBounds);
}

/**
 * Resizes the selection's bounding box to a world-axis size about its
 * centre (T15.4), with the transform command of the resize drag. An axis on
 * which the selection is flat keeps its size. Null when nothing resizable is
 * selected.
 */
export function resizeToCommand(
  doc: Readonly<MapDocument>,
  ids: ReadonlySet<Id>,
  size: readonly [number, number, number],
  entityLocalBounds?: EntityLocalBoundsProvider,
  textureLock?: boolean,
  onLockWarning?: (errorTexels: number) => void,
): Command | null {
  const box = boundsOf(doc, ids, entityLocalBounds);
  if (!box) return null;
  const factors: Vec3 = [1, 1, 1];
  for (let axis = 0; axis < 3; axis++) {
    const extent = box.max[axis]! - box.min[axis]!;
    if (extent > 1e-9) factors[axis] = size[axis]! / extent;
  }
  return createTransformCommand(
    'Resize selection',
    [...ids],
    around(centerOf(box), mat4Scaling(factors)),
    { textureLock, onLockWarning },
  );
}

type ClipMode =
  | { kind: 'idle' }
  | { kind: 'first'; first: Vec3; current: Vec3; view: PickAxis }
  | { kind: 'defined'; first: Vec3; second: Vec3; view: PickAxis; side: 'front' | 'back' | 'both' };

type MeasureMode =
  | { kind: 'idle' }
  | { kind: 'first'; first: Vec3; current: Vec3 }
  | { kind: 'done'; first: Vec3; second: Vec3 };

const EMPTY_OUTPUT: ToolOutput = { commands: [] };

/**
 * The Measure tool (T5.50): two clicks in a 2D view measure the distance
 * between the snapped points. The line and the live distance are previewed
 * while measuring; the second click reports the measurement through the
 * output's `measured` field so the editor can log and remember it. Clicks
 * in the 3D view are ignored — the picking ray has no depth there.
 */
export class MeasureTool {
  private mode: MeasureMode = { kind: 'idle' };

  constructor(private readonly gridSize: () => number) {}

  cancel(): void {
    this.mode = { kind: 'idle' };
  }

  guideText(): string {
    if (this.mode.kind === 'first') return 'Measure: click the second point';
    if (this.mode.kind === 'done') return 'Measure: click to measure again';
    return 'Measure: click the first point';
  }

  private snapped(point: Vec3, view: PickAxis): Vec3 {
    return snapAxes(point, planeAxes(view), this.gridSize());
  }

  private distanceText(a: Vec3, b: Vec3): string {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    return `Measure: ${d.toFixed(1)} units`;
  }

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.view === '3d') {
      return { ...EMPTY_OUTPUT, guide: 'Measure: use a 2D view', preview: [] };
    }
    if (event.type === 'down' && event.button === 0) {
      const point = this.snapped(event.point, event.view);
      if (this.mode.kind === 'first') {
        const first = this.mode.first;
        this.mode = { kind: 'done', first, second: point };
        return {
          ...EMPTY_OUTPUT,
          preview: [[first, point]],
          guide: `${this.distanceText(first, point)} — click to measure again`,
          measured: [first, point],
        };
      }
      this.mode = { kind: 'first', first: point, current: point };
      return { ...EMPTY_OUTPUT, preview: [], guide: 'Measure: click the second point' };
    }
    if (event.type === 'move' && this.mode.kind === 'first') {
      const current = this.snapped(event.point, event.view);
      const first = this.mode.first;
      this.mode = { kind: 'first', first, current };
      return {
        ...EMPTY_OUTPUT,
        preview: [[first, current]],
        guide: this.distanceText(first, current),
        cursor: current,
      };
    }
    if (this.mode.kind === 'done') {
      return {
        ...EMPTY_OUTPUT,
        preview: [[this.mode.first, this.mode.second]],
        guide: `${this.distanceText(this.mode.first, this.mode.second)} — click to measure again`,
      };
    }
    return { ...EMPTY_OUTPUT, preview: [], guide: 'Measure: click the first point' };
  }
}

/** The plane Clip tool: two clicks define the plane, Tab cycles the kept side and Enter applies. */
export class ClipTool {
  private mode: ClipMode = { kind: 'idle' };
  private selected = new Set<Id>();

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    private readonly gridSize: () => number,
  ) {}

  setSelection(ids: Iterable<Id>): void {
    this.selected = new Set(ids);
  }

  cancel(): void {
    this.mode = { kind: 'idle' };
  }

  get side(): 'front' | 'back' | 'both' | null {
    return this.mode.kind === 'defined' ? this.mode.side : null;
  }

  private snapped(point: Vec3, view: PickAxis): Vec3 {
    return snapAxes(point, planeAxes(view), this.gridSize());
  }

  private previewSegments(): PreviewSegment[] {
    if (this.mode.kind === 'first') return [[this.mode.first, this.mode.current]];
    if (this.mode.kind !== 'defined') return [];
    const segments: PreviewSegment[] = [[this.mode.first, this.mode.second]];
    // The direction arrow (T3.6): it points to the side Enter keeps, so the
    // user can see what happens before applying. 'both' is double-headed.
    const plane = clipPlaneFromPoints(this.mode.first, this.mode.second, this.mode.view);
    if (!plane) return segments;
    const axes = planeAxes(this.mode.view);
    const mid: Vec3 = [
      (this.mode.first[0] + this.mode.second[0]) / 2,
      (this.mode.first[1] + this.mode.second[1]) / 2,
      (this.mode.first[2] + this.mode.second[2]) / 2,
    ];
    const length = Math.max(2 * this.gridSize(), 16);
    const barb = length / 3;
    const directions =
      this.mode.side === 'both'
        ? ([1, -1] as const)
        : this.mode.side === 'front'
          ? ([1] as const)
          : ([-1] as const);
    for (const sign of directions) {
      const dir: Vec3 = [plane.n[0] * sign, plane.n[1] * sign, plane.n[2] * sign];
      const tip: Vec3 = [
        mid[0] + dir[0] * length,
        mid[1] + dir[1] * length,
        mid[2] + dir[2] * length,
      ];
      segments.push([mid, tip]);
      // The barbs rotate the reverse direction by +/-30 degrees in the view plane.
      for (const angle of [150, -150]) {
        const rad = (angle * Math.PI) / 180;
        const [a0, a1] = axes;
        const u = dir[a0]!;
        const v = dir[a1]!;
        const bu = (u * Math.cos(rad) - v * Math.sin(rad)) * barb;
        const bv = (u * Math.sin(rad) + v * Math.cos(rad)) * barb;
        const end: Vec3 = [...tip] as Vec3;
        end[a0] = tip[a0]! + bu;
        end[a1] = tip[a1]! + bv;
        segments.push([tip, end]);
      }
    }
    return segments;
  }

  /** The persistent guide text of the current state (T3.6), in arrow-side language. */
  guideText(): string {
    if (this.mode.kind === 'idle') {
      return 'Clip: click the first plane point';
    }
    if (this.mode.kind === 'first') {
      return 'Clip: click the second plane point';
    }
    if (this.mode.side === 'front') {
      return 'Enter keeps the arrow side · Tab switches · Esc cancels';
    }
    if (this.mode.side === 'back') {
      return 'Enter keeps the opposite side · Tab switches · Esc cancels';
    }
    return 'Enter splits into both sides · Tab switches · Esc cancels';
  }

  private withGuide(out: ToolOutput): ToolOutput {
    return { ...out, guide: this.guideText() };
  }

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.view === '3d' || (event.type === 'down' && event.button !== 0)) {
      return this.withGuide({ commands: [] });
    }
    const point = this.snapped(event.point, event.view);
    if (event.type === 'down') {
      if (this.mode.kind === 'first') {
        const axes = planeAxes(this.mode.view);
        const sameView = event.view === this.mode.view;
        const separated =
          sameView &&
          Math.hypot(
            point[axes[0]]! - this.mode.first[axes[0]]!,
            point[axes[1]]! - this.mode.first[axes[1]]!,
          ) > 0;
        if (separated) {
          this.mode = {
            kind: 'defined',
            first: this.mode.first,
            second: point,
            view: this.mode.view,
            side: 'front',
          };
        }
      } else {
        this.mode = { kind: 'first', first: point, current: point, view: event.view };
      }
    } else if (
      event.type === 'move' &&
      this.mode.kind === 'first' &&
      event.view === this.mode.view
    ) {
      this.mode = { ...this.mode, current: point };
    } else if (event.type === 'up') {
      // The tool is click-click rather than drag-based; mouse-up only preserves state.
    }
    return this.withGuide({ commands: [], preview: this.previewSegments() });
  }

  key(key: string): ToolOutput {
    if (key === 'Escape') {
      this.cancel();
      return this.withGuide({ commands: [], preview: [] });
    }
    if (this.mode.kind !== 'defined') {
      return this.withGuide({ commands: [], preview: this.previewSegments() });
    }
    if (key === 'Tab') {
      const side =
        this.mode.side === 'front' ? 'back' : this.mode.side === 'back' ? 'both' : 'front';
      this.mode = { ...this.mode, side };
      return this.withGuide({ commands: [], preview: this.previewSegments() });
    }
    if (key !== 'Enter') {
      return this.withGuide({ commands: [], preview: this.previewSegments() });
    }
    const plane = clipPlaneFromPoints(this.mode.first, this.mode.second, this.mode.view);
    if (!plane) return this.withGuide({ commands: [], preview: this.previewSegments() });
    const result = clipSelectionPatch(this.getDocument(), this.selected, plane, this.mode.side);
    if (!result) return this.withGuide({ commands: [], preview: this.previewSegments() });
    this.cancel();
    return this.withGuide({
      commands: [{ label: 'Clip selection', run: () => result.patch }],
      selection: new Set(result.ids),
      preview: [],
    });
  }
}

type MirrorMode =
  | { kind: 'idle' }
  | { kind: 'first'; first: Vec3; current: Vec3; view: PickAxis }
  | { kind: 'defined'; first: Vec3; second: Vec3; view: PickAxis; copy: boolean };

/**
 * The plane Mirror tool (T375.9): like the Clip tool, two clicks define the
 * plane in a 2D view. Enter flips the selection across it in place, and Tab
 * toggles the copy mode where the originals stay and mirrored copies appear.
 */
export class MirrorTool {
  private mode: MirrorMode = { kind: 'idle' };
  private selected = new Set<Id>();

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    private readonly gridSize: () => number,
  ) {}

  setSelection(ids: Iterable<Id>): void {
    this.selected = new Set(ids);
  }

  cancel(): void {
    this.mode = { kind: 'idle' };
  }

  get copy(): boolean | null {
    return this.mode.kind === 'defined' ? this.mode.copy : null;
  }

  private snapped(point: Vec3, view: PickAxis): Vec3 {
    return snapAxes(point, planeAxes(view), this.gridSize());
  }

  private previewSegments(): PreviewSegment[] {
    if (this.mode.kind === 'first') return [[this.mode.first, this.mode.current]];
    if (this.mode.kind !== 'defined') return [];
    // Mirroring is direction-agnostic, so the plane line alone is the preview.
    return [[this.mode.first, this.mode.second]];
  }

  /** The persistent guide text of the current state, mirroring the Clip tool. */
  guideText(): string {
    if (this.mode.kind === 'idle') {
      return 'Mirror: click the first plane point';
    }
    if (this.mode.kind === 'first') {
      return 'Mirror: click the second plane point';
    }
    return this.mode.copy
      ? 'Enter mirrors a copy across the plane · Tab flips in place · Esc cancels'
      : 'Enter flips the selection across the plane · Tab mirrors a copy · Esc cancels';
  }

  private withGuide(out: ToolOutput): ToolOutput {
    return { ...out, guide: this.guideText() };
  }

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.view === '3d' || (event.type === 'down' && event.button !== 0)) {
      return this.withGuide({ commands: [] });
    }
    const point = this.snapped(event.point, event.view);
    if (event.type === 'down') {
      if (this.mode.kind === 'first') {
        const axes = planeAxes(this.mode.view);
        const sameView = event.view === this.mode.view;
        const separated =
          sameView &&
          Math.hypot(
            point[axes[0]]! - this.mode.first[axes[0]]!,
            point[axes[1]]! - this.mode.first[axes[1]]!,
          ) > 0;
        if (separated) {
          this.mode = {
            kind: 'defined',
            first: this.mode.first,
            second: point,
            view: this.mode.view,
            copy: false,
          };
        }
      } else {
        this.mode = { kind: 'first', first: point, current: point, view: event.view };
      }
    } else if (
      event.type === 'move' &&
      this.mode.kind === 'first' &&
      event.view === this.mode.view
    ) {
      this.mode = { ...this.mode, current: point };
    } else if (event.type === 'up') {
      // Click-click like the Clip tool; mouse-up only preserves state.
    }
    return this.withGuide({ commands: [], preview: this.previewSegments() });
  }

  key(key: string): ToolOutput {
    if (key === 'Escape') {
      this.cancel();
      return this.withGuide({ commands: [], preview: [] });
    }
    if (this.mode.kind !== 'defined') {
      return this.withGuide({ commands: [], preview: this.previewSegments() });
    }
    if (key === 'Tab') {
      this.mode = { ...this.mode, copy: !this.mode.copy };
      return this.withGuide({ commands: [], preview: this.previewSegments() });
    }
    if (key !== 'Enter') {
      return this.withGuide({ commands: [], preview: this.previewSegments() });
    }
    const plane = clipPlaneFromPoints(this.mode.first, this.mode.second, this.mode.view);
    if (!plane) return this.withGuide({ commands: [], preview: this.previewSegments() });
    // A point on the plane: n is unit and d = dot(point, n), so first works directly.
    const copy = this.mode.copy;
    const result = planeMirrorPatch(
      this.getDocument(),
      this.selected,
      this.mode.first,
      plane.n,
      copy,
    );
    if (!result) return this.withGuide({ commands: [], preview: this.previewSegments() });
    this.cancel();
    return this.withGuide({
      commands: [{ label: copy ? 'Mirror copy' : 'Mirror flip', run: () => result.patch }],
      selection: new Set(result.ids),
      preview: [],
    });
  }
}

export type VertexSubmode = 'vertex' | 'edge' | 'face';

type VertexDrag = {
  readonly brush: Id;
  positions: Vec3[];
  readonly kind: VertexSubmode;
  readonly key: string;
  last: Vec3;
  view: ToolView;
  /** The grabbed point: the vertex, or the edge/face point nearest the cursor. */
  readonly reference: Vec3;
  /** The pointer position where the drag started. */
  readonly down: Vec3;
  /** The total snapped step applied so far, so each move is absolute. */
  applied: Vec3;
  /** The edited brush's AABB after the last valid step, for the size overlay. */
  measure: { min: Vec3; max: Vec3 } | null;
  /** Vertices of the other visible brushes captured at drag start, for vertex snapping (T5.49). */
  snapTargets?: readonly Vec3[];
};

/** Splits a segment into dash-length pieces for the invalid-edit preview. */
export function dashedSegment(a: Vec3, b: Vec3, dash = 4): PreviewSegment[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  if (length <= 1e-9) return [];
  const count = Math.max(1, Math.floor(length / (dash * 2)));
  const out: PreviewSegment[] = [];
  for (let i = 0; i < count; i++) {
    const t0 = (i * 2) / (count * 2);
    const t1 = Math.min(1, (i * 2 + 1) / (count * 2));
    out.push([
      [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0],
      [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1],
    ]);
  }
  return out;
}

/** The dot position of a vertex/edge/face handle (T1.8): the vertex itself, the edge midpoint or the face centroid. */
function handlePoint(handle: { positions: Vec3[] }): Vec3 {
  if (handle.positions.length === 1) {
    return handle.positions[0]!;
  }
  const center: Vec3 = [0, 0, 0];
  for (const p of handle.positions) {
    center[0] += p[0] / handle.positions.length;
    center[1] += p[1] / handle.positions.length;
    center[2] += p[2] / handle.positions.length;
  }
  return center;
}

/**
 * The vertex/edge/face editing tool. V toggles between vertex and edge
 * submodes; F is the face submode. Dragging a handle of a selected brush
 * recomputes the touching planes through `moveVertices`; a rejected edit
 * applies nothing and shows the drag as dashed `vp-invalid` segments.
 */
/** The default idle handle dot diameter in CSS px (T15.3). */
export const DEFAULT_HANDLE_SIZE = 14;

export class VertexTool {
  submode: VertexSubmode = 'vertex';
  private drag: VertexDrag | null = null;
  private serial = 0;

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    private readonly gridSize: () => number,
    private readonly getSelection: () => ReadonlySet<Id>,
    /** The idle dot diameter in CSS px (T15.3); the hit radius is half of it. */
    private readonly handleSize: () => number = () => DEFAULT_HANDLE_SIZE,
    /** Persistent snapping on/off (T5.13); Alt suppresses per event either way. */
    private readonly snapEnabled: () => boolean = () => true,
    private readonly displayFilterAt: () => DisplayFilter = () => noDisplayFilter,
    private readonly layerStateAt: (id: Id) => { hidden: boolean; locked: boolean } = () => ({
      hidden: false,
      locked: false,
    }),
  ) {}

  toggleVertexEdge(): void {
    this.submode = this.submode === 'edge' ? 'vertex' : 'edge';
  }

  cancel(): void {
    this.drag = null;
  }

  private brushAt(id: Id) {
    const node = this.getDocument().nodes.get(id);
    return node?.kind === 'brush' ? node : null;
  }

  /**
   * Handle positions of the selected brushes for the current submode. A
   * moved brush replaces its document version: a drag step's dots come from
   * the brush the step produces, not from the document before the step's
   * command runs (T15.3).
   */
  handles(moved: BrushNode | null = null): { brush: Id; positions: Vec3[]; kind: VertexSubmode }[] {
    const out: { brush: Id; positions: Vec3[]; kind: VertexSubmode }[] = [];
    for (const id of this.getSelection()) {
      const brush = moved?.id === id ? moved : this.brushAt(id);
      if (!brush) continue;
      const analysis = analyzeBrush(brush);
      if (this.submode === 'vertex') {
        for (const v of extractWireframe(analysis.polygons).vertices) {
          out.push({ brush: id, positions: [v], kind: 'vertex' });
        }
      } else if (this.submode === 'edge') {
        const wire = extractWireframe(analysis.polygons);
        for (const [a, b] of wire.edges) {
          out.push({ brush: id, positions: [wire.vertices[a]!, wire.vertices[b]!], kind: 'edge' });
        }
      } else {
        for (const polygon of analysis.polygons) {
          if (!polygon) continue;
          const center: Vec3 = [0, 0, 0];
          for (const p of polygon) {
            center[0] += p[0] / polygon.length;
            center[1] += p[1] / polygon.length;
            center[2] += p[2] / polygon.length;
          }
          out.push({ brush: id, positions: [...polygon], kind: 'face' });
        }
      }
    }
    return out;
  }

  /**
   * The handle dots for the renderer (T1.8): every handle of the selection,
   * with the hovered or dragged one marked. The drag's positions track the
   * same delta the commands apply, so they still match the recomputed
   * handles of the moved brush.
   */
  handleDots(
    hover: { brush: Id; positions: Vec3[]; kind: VertexSubmode } | null = null,
    moved: BrushNode | null = null,
  ): readonly {
    point: Vec3;
    state: 0 | 1 | 2;
  }[] {
    const sameHandle = (
      a: { brush: Id; positions: Vec3[]; kind: VertexSubmode },
      b: { brush: Id; positions: Vec3[]; kind: VertexSubmode },
    ) =>
      a.brush === b.brush &&
      a.kind === b.kind &&
      a.positions.length === b.positions.length &&
      a.positions.every((p) =>
        b.positions.some(
          (q) =>
            Math.abs(q[0] - p[0]) < 1e-6 &&
            Math.abs(q[1] - p[1]) < 1e-6 &&
            Math.abs(q[2] - p[2]) < 1e-6,
        ),
      );
    return this.handles(moved).map((handle) => {
      let state: 0 | 1 | 2 = 0;
      if (
        this.drag &&
        sameHandle(
          { brush: this.drag.brush, positions: this.drag.positions, kind: this.drag.kind },
          handle,
        )
      ) {
        state = 2;
      } else if (hover && sameHandle(hover, handle)) {
        state = 1;
      }
      return { point: handlePoint(handle), state };
    });
  }

  /**
   * The vertex-snap candidates for a drag (T5.49): corners of every visible
   * brush except the positions being moved. Collected once at drag start —
   * the other brushes do not change during the gesture.
   */
  private collectSnapTargets(dragged: Id, moving: readonly Vec3[]): Vec3[] {
    const targets: Vec3[] = [];
    const filter = this.displayFilterAt();
    for (const node of this.getDocument().nodes.values()) {
      if (node.kind !== 'brush') continue;
      // The same gates as picking: group-hidden or -locked, layer-hidden or
      // -locked and fully display-filtered brushes are invisible, and
      // snapping onto geometry the user cannot see would be a surprise.
      const group = effectiveGroupState(this.getDocument(), node.id);
      if (group.hidden || group.locked) continue;
      const layer = this.layerStateAt(node.id);
      if (layer.hidden || layer.locked) continue;
      if (brushFullyFiltered(node, filter)) continue;
      const analysis = analyzeBrush(node);
      for (const v of extractWireframe(analysis.polygons).vertices) {
        if (node.id === dragged && moving.some((p) => distance(p, v) <= POINT_EPS)) continue;
        targets.push(v);
      }
    }
    return targets;
  }

  private pickHandle(
    event: ToolPointerEvent,
  ): { brush: Id; positions: Vec3[]; kind: VertexSubmode } | null {
    if (event.view === '3d') return null;
    const axes = planeAxes(event.view) as readonly [number, number];
    let best: { brush: Id; positions: Vec3[]; kind: VertexSubmode } | null = null;
    let bestDistance = Infinity;
    // The hit radius is half the visible dot (T15.3). The event tolerance
    // is 4 CSS px in world units, which gives the world size of a pixel.
    const radius = (event.tolerance / 4) * (this.handleSize() / 2);
    for (const handle of this.handles()) {
      // Every hit target is the fixed-size dot (T1.8): the vertex itself,
      // the edge midpoint or the face centroid.
      const dot = handlePoint(handle);
      const d = Math.hypot(
        dot[axes[0]]! - event.point[axes[0]]!,
        dot[axes[1]]! - event.point[axes[1]]!,
      );
      if (d < bestDistance) {
        bestDistance = d;
        best = handle;
      }
    }
    return bestDistance <= radius ? best : null;
  }

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.button !== 0 && event.type === 'down') return { commands: [] };
    if (event.type === 'down') {
      const handle = this.pickHandle(event);
      if (!handle) return { commands: [], handles: this.handleDots() };
      // Ctrl+click removes the vertex (T5.49): the plane-first meaning is
      // dropping the faces that degenerate without it, validated convex.
      if (event.ctrl && handle.kind === 'vertex') {
        const target = this.brushAt(handle.brush);
        if (!target) return { commands: [] };
        const removed = removeVertexEdit(target, handle.positions[0]!);
        if (!removed.ok) {
          const point = handlePoint(handle);
          return {
            commands: [],
            invalid: dashedSegment(point, [point[0] + 1, point[1] + 1, point[2]]),
            handles: this.handleDots(),
          };
        }
        return {
          commands: [
            {
              label: 'Remove vertex',
              run: (doc) => replaceNodePatch(doc, handle.brush, removed.value),
            },
          ],
          handles: this.handleDots(null, removed.value),
        };
      }
      // The reference point (T1.11): the vertex itself in vertex mode, the
      // edge endpoint or face vertex nearest the cursor otherwise. It is the
      // point that lands on grid lines.
      const axes2 = planeAxes(event.view) as readonly [number, number];
      let reference: Vec3 = handle.positions[0]!;
      let bestD = Infinity;
      for (const p of handle.positions) {
        const d = Math.hypot(
          p[axes2[0]]! - event.point[axes2[0]]!,
          p[axes2[1]]! - event.point[axes2[1]]!,
        );
        if (d < bestD) {
          bestD = d;
          reference = p;
        }
      }
      this.drag = {
        brush: handle.brush,
        positions: handle.positions.map((p) => [...p] as Vec3),
        kind: handle.kind,
        key: `vertex-${++this.serial}`,
        last: event.point,
        view: event.view,
        reference: [...reference] as Vec3,
        down: [...event.point] as Vec3,
        applied: [0, 0, 0],
        measure: null,
        snapTargets: this.collectSnapTargets(handle.brush, handle.positions),
      };
      return { commands: [], editing: new Set([handle.brush]), handles: this.handleDots() };
    }
    if (event.type === 'move') {
      if (!this.drag) {
        // Idle hover: the dot under the cursor is marked, and in edge mode
        // the edge itself is highlighted as a vp-select segment.
        const hover = this.pickHandle(event);
        const preview: PreviewSegment[] = [];
        if (hover && hover.kind === 'edge') {
          preview.push([hover.positions[0]!, hover.positions[1]!]);
        }
        const cursor: Vec3 = [...event.point] as Vec3;
        const policy = snapGrid(this.gridSize(), event.alt ?? false, this.snapEnabled());
        for (const axis of planeAxes(event.view) as readonly [number, number]) {
          cursor[axis] = snapWith(cursor[axis]!, policy);
        }
        return { commands: [], handles: this.handleDots(hover), preview, cursor };
      }
      if (event.view !== this.drag.view) return { commands: [] };
      const axes = planeAxes(this.drag.view);
      const grid = this.gridSize();
      // Absolute snapping (T1.11): the total step snaps the reference point
      // onto a grid line, so an off-grid element joins the grid with its
      // first step instead of keeping its offset forever.
      const total: Vec3 = [0, 0, 0];
      const policy = snapGrid(grid, event.alt ?? false, this.snapEnabled());
      for (const axis of axes) {
        const raw = this.drag.reference[axis]! + (event.point[axis]! - this.drag.down[axis]!);
        total[axis] = snapWith(raw, policy) - this.drag.reference[axis]!;
      }
      // Vertex snapping (T5.49): when the snapped target lands within the hit
      // tolerance of an existing vertex, it lands on the vertex exactly. The
      // vertex snap wins over the grid; Alt suppresses both through the policy.
      if (policy > 0 && this.drag.snapTargets?.length) {
        let nearest: Vec3 | null = null;
        let nearestD = Infinity;
        for (const target of this.drag.snapTargets) {
          const d = Math.hypot(
            target[axes[0]]! - (this.drag.reference[axes[0]]! + total[axes[0]]!),
            target[axes[1]]! - (this.drag.reference[axes[1]]! + total[axes[1]]!),
          );
          if (d < nearestD) {
            nearestD = d;
            nearest = target;
          }
        }
        if (nearest && nearestD <= event.tolerance) {
          for (const axis of axes) {
            total[axis] = nearest[axis]! - this.drag.reference[axis]!;
          }
        }
      }
      const cursor: Vec3 = [...event.point] as Vec3;
      for (const axis of axes) {
        cursor[axis] = this.drag.reference[axis]! + total[axis]!;
      }
      const delta: Vec3 = [0, 0, 0];
      let nonzero = false;
      for (const axis of axes) {
        delta[axis] = total[axis]! - this.drag.applied[axis]!;
        nonzero ||= delta[axis] !== 0;
      }
      if (!nonzero) return { commands: [], cursor };
      const brush = this.brushAt(this.drag.brush);
      if (!brush) {
        this.drag = null;
        return { commands: [] };
      }
      const result = moveVertices(brush, this.drag.positions, delta);
      if (!result.ok) {
        // Rejected: nothing is applied; the drag is shown dashed instead,
        // with the last valid size next to it.
        const preview: PreviewSegment[] = [];
        for (const pos of this.drag.positions) {
          preview.push(
            ...dashedSegment(pos, [pos[0] + delta[0], pos[1] + delta[1], pos[2] + delta[2]]),
          );
        }
        return { commands: [], invalid: preview, cursor, measure: this.drag.measure };
      }
      this.drag.applied = [...total] as Vec3;
      this.drag.last = [
        this.drag.last[0] + delta[0],
        this.drag.last[1] + delta[1],
        this.drag.last[2] + delta[2],
      ];
      this.drag.positions = this.drag.positions.map(
        (p) => [p[0] + delta[0], p[1] + delta[1], p[2] + delta[2]] as Vec3,
      );
      const positions = this.drag.positions.map((p) => [...p] as Vec3);
      const before = positions.map(
        (p) => [p[0] - delta[0], p[1] - delta[1], p[2] - delta[2]] as Vec3,
      );
      const measure = analyzeBrush(result.value).aabb;
      this.drag.measure = measure
        ? { min: [...measure.min] as Vec3, max: [...measure.max] as Vec3 }
        : null;
      return {
        invalid: [],
        handles: this.handleDots(null, result.value),
        cursor,
        measure: this.drag.measure,
        commands: [
          {
            label: `Move ${this.drag.kind}`,
            mergeKey: this.drag.key,
            run: (doc) => {
              const node = doc.nodes.get(this.drag!.brush);
              if (node?.kind !== 'brush') throw new Error('edited brush is gone');
              const applied = moveVertices(node, before, delta);
              if (!applied.ok) throw new Error(`Move ${this.drag!.kind} was rejected`);
              const patch = {
                before: new Map([[node.id, node]]),
                after: new Map([[node.id, applied.value]]),
                parentBefore: new Map(),
                parentAfter: new Map(),
              };
              return patch;
            },
          },
        ],
      };
    }
    const hadDrag = this.drag !== null;
    this.drag = null;
    return hadDrag
      ? {
          commands: [],
          invalid: [],
          editing: new Set(),
          handles: this.handleDots(),
          cursor: null,
          measure: null,
        }
      : { commands: [] };
  }
}

interface SelectHit {
  readonly id: Id;
  readonly closeness: number;
  readonly distance: number;
  readonly t: number;
}

function rayBox(origin: Vec3, direction: Vec3, min: Vec3, max: Vec3): number | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis]!;
    const d = direction[axis]!;
    if (Math.abs(d) < 1e-15) {
      if (o < min[axis]! || o > max[axis]!) return null;
      continue;
    }
    let t1 = (min[axis]! - o) / d;
    let t2 = (max[axis]! - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmax >= 0 ? Math.max(0, tmin) : null;
}

function compareSelectHits(a: SelectHit, b: SelectHit): number {
  return (
    a.t - b.t ||
    b.closeness - a.closeness ||
    a.distance - b.distance ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/**
 * The Select tool state machine. It is DOM-free: views provide world-space
 * points/rays and execute the returned commands through the SelectionManager.
 */
export class SelectTool {
  /**
   * The interaction behavior (T3.3): 'select' moves with drags and keeps the
   * hidden Ctrl-rotate/corner-scale gestures, 'rotate' rotates the selection
   * with plain drags in the orthographic views, 'scale' manipulates bounding
   * box handles instead of moving (T3.4). The Select, Rotate and Scale tool
   * modes share this one state machine so picking, cycling and transforms
   * cannot diverge.
   */
  behavior: 'select' | 'rotate' | 'scale' = 'select';
  /** The handle dot diameter in CSS px, shared with the vertex handles (T15.3). */
  handleSize = 14;
  private readonly bvh = new BrushBvh();
  private readonly cycler = new OverlapCycler();
  private selected = new Set<Id>();
  private doc: Readonly<MapDocument>;
  private mode: Mode = { kind: 'idle' };
  private dragSerial = 0;
  private preview: ToolPreview | null = null;
  private dragChanged = false;
  private pendingCycle: { hits: readonly Id[]; selected: Id } | null = null;
  /** The canonical plane position of the hovered or dragged scale handle (T3.4). */
  private scaleHover: Vec3 | null = null;
  private scaleDragHandle: Vec3 | null = null;
  private scaleDragView: ToolView = 'xy';

  private readonly gridSize: () => number;

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    gridSize: number | (() => number) = 8,
    private readonly textureLock: () => boolean = () => false,
    private readonly onLockWarning: (errorTexels: number) => void = () => {},
    private readonly groupPick: () => boolean = () => false,
    private readonly scope: () => Id | null = () => null,
    private readonly entityLocalBounds: EntityLocalBoundsProvider = defaultEntityLocalBounds,
    private readonly rotationSnap: () => number = () => 15,
    /** Persistent snapping on/off (T5.13); Alt suppresses per event either way. */
    private readonly snapEnabled: () => boolean = () => true,
    private readonly displayFilterAt: () => DisplayFilter = () => noDisplayFilter,
    private readonly layerStateAt: (id: Id) => { hidden: boolean; locked: boolean } = () => ({
      hidden: false,
      locked: false,
    }),
  ) {
    this.gridSize = typeof gridSize === 'function' ? gridSize : () => gridSize;
    this.doc = getDocument();
    this.rebuild();
  }

  /**
   * In group-pick mode (T1.13) a brush hit resolves to the outermost group
   * below the scope. Locked or hidden groups make the hit unselectable, and
   * several brushes of one group resolve to the same id.
   */
  private resolveHit(id: Id): Id | null {
    // T5.22: hidden or locked nodes — own flag or inherited — are unpickable
    // in every mode.
    const state = effectiveGroupState(this.doc, id);
    if (state.hidden || state.locked) return null;
    // T5.28: layer-hidden or layer-locked nodes are unpickable too.
    const layer = this.layerStateAt(id);
    if (layer.hidden || layer.locked) return null;
    // T5.26: nodes hidden by the display filters are unpickable — a brush
    // when every face is filtered, an entity by its class category.
    const filter = this.displayFilterAt();
    const node = this.doc.nodes.get(id);
    if (node?.kind === 'brush' && brushFullyFiltered(node, filter)) return null;
    if (node && entityFiltered(node, filter)) return null;
    if (!this.groupPick()) return id;
    const resolved = outermostGroupInScope(this.doc, id, this.scope());
    if (resolved === 'locked') return null;
    return resolved ?? id;
  }

  /** Rebuilds after a wholesale document open. */
  syncDocument(doc: Readonly<MapDocument>): void {
    this.doc = doc;
    this.rebuild();
  }

  /** Incrementally updates picking after a command patch. */
  applyPatch(doc: Readonly<MapDocument>, patch: Patch): void {
    this.doc = doc;
    this.bvh.applyPatch(patch);
  }

  setSelection(ids: Iterable<Id>): void {
    this.selected = new Set(ids);
  }

  get selection(): ReadonlySet<Id> {
    return this.selected;
  }

  get currentPreview(): ToolPreview | null {
    return this.preview;
  }

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.button !== 0 && event.type === 'down') {
      return { commands: [] };
    }
    if (event.type === 'down') {
      return this.pointerDown(event);
    }
    if (event.type === 'move') {
      return this.pointerMove(event);
    }
    return this.pointerUp(event);
  }

  cancel(): void {
    this.mode = { kind: 'idle' };
    this.preview = null;
    this.dragChanged = false;
    this.pendingCycle = null;
    this.scaleDragHandle = null;
    this.scaleHover = null;
  }

  private rebuild(): void {
    this.bvh.clear();
    for (const node of this.doc.nodes.values()) {
      if (node.kind === 'brush') {
        this.bvh.insert(node.id, node);
      }
    }
  }

  private pointEntities(): EntityNode[] {
    const out: EntityNode[] = [];
    for (const node of this.doc.nodes.values()) {
      if (
        node.kind === 'entity' &&
        node.id !== this.doc.worldspawn &&
        node.children.length === 0 &&
        entityOrigin(node)
      ) {
        out.push(node);
      }
    }
    return out;
  }

  /** The entity's visible bounds in world space: local box plus origin (T3.1). */
  private entityWorldBox(entity: EntityNode): Aabb | null {
    const origin = entityOrigin(entity);
    if (!origin) return null;
    const local = this.entityLocalBounds(entity);
    return {
      min: [origin[0] + local.min[0], origin[1] + local.min[1], origin[2] + local.min[2]],
      max: [origin[0] + local.max[0], origin[1] + local.max[1], origin[2] + local.max[2]],
    };
  }

  private entityHits2D(event: ToolPointerEvent): SelectHit[] {
    if (event.view === '3d') return [];
    const axes = planeAxes(event.view);
    const depth = depthAxis(event.view);
    const out: SelectHit[] = [];
    for (const entity of this.pointEntities()) {
      const box = this.entityWorldBox(entity);
      if (!box) continue;
      const inside = axes.every((axis) => {
        const point = event.point[axis]!;
        return (
          point >= box.min[axis]! - event.tolerance && point <= box.max[axis]! + event.tolerance
        );
      });
      if (!inside) continue;
      // Project the visible pick box onto the hidden axis and use the face
      // nearest the viewer, exactly like brush closest-first ordering.
      const nearest = event.view === 'xz' ? -box.min[depth]! : box.max[depth]!;
      out.push({ id: entity.id, closeness: nearest, distance: 0, t: 0 });
    }
    return out;
  }

  private entityHits3D(event: ToolPointerEvent): SelectHit[] {
    const direction = event.direction ?? [1, 0, 0];
    const out: SelectHit[] = [];
    for (const entity of this.pointEntities()) {
      const box = this.entityWorldBox(entity);
      if (!box) continue;
      const t = rayBox(event.point, direction, box.min, box.max);
      if (t !== null) out.push({ id: entity.id, closeness: 0, distance: 0, t });
    }
    return out;
  }

  private hit(event: ToolPointerEvent, trackClick = false): Id | null {
    let hits: SelectHit[];
    if (event.view === '3d') {
      hits = [
        ...this.bvh
          .rayHits(event.point, event.direction ?? [1, 0, 0])
          .map((hit) => ({ id: hit.id, closeness: 0, distance: 0, t: hit.t })),
        ...this.entityHits3D(event),
      ].sort(compareSelectHits);
    } else {
      const brushHits = this.bvh.pick2D(event.point, event.view, event.tolerance);
      // Brush edges keep their priority over all interior-like candidates.
      // Entities count as interior candidates because their visible box is a
      // small helper rather than geometry with selectable edge faces.
      hits =
        brushHits[0]?.kind === 'edge'
          ? // Edge candidates keep their priority, but entities stay in the
            // candidate list after them instead of being suppressed, so an
            // entity overlapping an edge remains reachable by cycling (T3.1).
            [...brushHits.map((hit) => ({ ...hit, t: 0 })), ...this.entityHits2D(event)]
          : [...brushHits.map((hit) => ({ ...hit, t: 0 })), ...this.entityHits2D(event)].sort(
              compareSelectHits,
            );
    }
    const resolved: Id[] = [];
    const push = (id: Id) => {
      const mapped = this.resolveHit(id);
      if (mapped !== null && !resolved.includes(mapped)) resolved.push(mapped);
    };
    for (const hit of hits) {
      push(hit.id);
      // A plain click on a brush entity's child is brush-first. Repeating
      // the click escalates to the containing entity, so the entity can be
      // moved in the view without losing direct brush editing.
      if (!this.groupPick()) {
        const parent = this.doc.parent.get(hit.id);
        const node = parent === undefined ? undefined : this.doc.nodes.get(parent);
        if (
          node?.kind === 'entity' &&
          node.id !== this.doc.worldspawn &&
          node.children.length > 0
        ) {
          push(node.id);
        }
      }
    }
    const selectedHit = resolved.find((id) => this.selected.has(id));
    if (selectedHit !== undefined) {
      // A drag must keep operating on the already selected object. For a
      // plain 2D click the advance is therefore deferred until pointer-up,
      // when we know that no drag happened.
      this.pendingCycle =
        trackClick && !event.shift && !event.ctrl && this.selected.size === 1 && resolved.length > 1
          ? { hits: resolved, selected: selectedHit }
          : null;
      return selectedHit;
    }
    this.pendingCycle = null;
    const key = event.point.map((x) => Math.round(x / Math.max(1, this.gridSize()))).join(':');
    return this.cycler.choose(resolved, `${event.view}:${key}`, event.alt ?? false);
  }

  private pointerDown(event: ToolPointerEvent): ToolOutput {
    this.doc = this.getDocument();
    this.dragChanged = false;
    const hit = this.hit(event, true);
    const key = `drag-${++this.dragSerial}`;
    const bounds = boundsOf(this.doc, this.selected, this.entityLocalBounds);
    if (this.behavior === 'scale' && bounds && event.view !== '3d') {
      const handle = this.pickScaleHandle(event, bounds);
      if (handle) {
        this.scaleDragHandle = handle.point;
        this.scaleDragView = event.view;
        this.mode = {
          kind: 'scale',
          anchor: handle.anchor,
          start: handle.point,
          current: handle.point,
          view: event.view,
          key,
          axes: handle.axes,
        };
        return {
          commands: [],
          editing: new Set(this.selected),
          handles: this.scaleHandleDots(),
        };
      }
    }
    if (this.behavior === 'select' && bounds && this.nearCorner(event, bounds)) {
      const corner = this.nearCorner(event, bounds)!;
      const anchor: Vec3 = [
        corner[0] === bounds.min[0] ? bounds.max[0] : bounds.min[0],
        corner[1] === bounds.min[1] ? bounds.max[1] : bounds.min[1],
        corner[2] === bounds.min[2] ? bounds.max[2] : bounds.min[2],
      ];
      this.mode = {
        kind: 'scale',
        anchor,
        start: corner,
        current: corner,
        view: event.view,
        key,
        axes: planeAxes(event.view),
      };
      return { commands: [], editing: new Set(this.selected) };
    }
    if (!hit) {
      if (event.view !== '3d') {
        this.mode = { kind: 'box', start: event.point, view: event.view };
        this.preview = { kind: 'box', view: event.view, start: event.point, current: event.point };
      }
      if (!event.shift && this.selected.size > 0) {
        this.selected = new Set();
        return { commands: [], selection: this.selected };
      }
      return { commands: [] };
    }

    let selectionChanged = false;
    if (event.shift) {
      this.selected = new Set(this.selected);
      if (this.selected.has(hit)) {
        this.selected.delete(hit);
      } else {
        this.selected.add(hit);
      }
      selectionChanged = true;
    } else if (!this.selected.has(hit)) {
      this.selected = new Set([hit]);
      selectionChanged = true;
    }
    if (this.selected.has(hit)) {
      const rotateBox = () => {
        const box = boundsOf(this.doc, this.selected, this.entityLocalBounds);
        this.mode = {
          kind: 'rotate',
          last: event.point,
          center: box ? centerOf(box) : event.point,
          view: event.view,
          key,
          raw: 0,
          applied: 0,
        };
      };
      if (this.behavior === 'rotate') {
        // The Rotate tool rotates with plain drags in the orthographic views
        // (T3.3); the 3D view selects but offers no manipulator.
        if (event.view !== '3d') rotateBox();
      } else if (this.behavior === 'scale') {
        // The Scale tool manipulates bounding-box handles instead of moving
        // (T3.4); plain drags on the object do nothing.
      } else if (event.ctrl) {
        // Ctrl+drag copies and moves (T5.17, D1): the copy command goes out
        // with the drag's merge key, so copy and move merge into one undo
        // step, and the copies become the selection the drag operates on.
        // Brushes copy today; entities and groups arrive with T5.37 — a
        // selection without brushes falls back to a plain move. The retired
        // Ctrl+drag rotate lives on in the Rotate tool (R).
        const copies: { source: Id; id: Id }[] = [];
        if (event.view !== '3d') {
          for (const id of this.selected) {
            if (this.doc.nodes.get(id)?.kind === 'brush')
              copies.push({ source: id, id: createId() });
          }
        }
        if (copies.length > 0) {
          this.mode = {
            kind: 'move',
            last: event.point,
            start: event.point,
            view: event.view,
            key,
          };
          this.selected = new Set(copies.map((copy) => copy.id));
          selectionChanged = true;
          const copyCommand: Command = {
            label: 'Copy and move',
            mergeKey: key,
            run(doc) {
              let patch: Patch | null = null;
              let working = doc;
              for (const copy of copies) {
                const source = working.nodes.get(copy.source);
                if (source?.kind !== 'brush') continue;
                const brush: BrushNode = {
                  ...source,
                  id: copy.id,
                  faces: source.faces.map((face) => ({
                    ...face,
                    points: face.points.map((point) => [...point] as Vec3) as Face['points'],
                  })),
                };
                const effective = addNodePatch(
                  working,
                  working.parent.get(copy.source) ?? working.worldspawn,
                  brush,
                );
                patch = patch ? mergePatches(patch, effective) : effective;
                working = applyPatch(working, effective);
              }
              if (!patch) throw new Error('nothing copied');
              return patch;
            },
          };
          return {
            commands: [copyCommand],
            selection: this.selected,
            editing: new Set(this.selected),
          };
        }
        this.mode = { kind: 'move', last: event.point, start: event.point, view: event.view, key };
      } else {
        this.mode = { kind: 'move', last: event.point, start: event.point, view: event.view, key };
      }
    }
    return {
      commands: [],
      ...(selectionChanged ? { selection: this.selected } : {}),
      editing: new Set(this.selected),
    };
  }

  /**
   * The canonical scale handles of the selection bounds in one view plane
   * (T3.4): corners control both plane axes from the opposite corner, edge
   * centres control one axis from the opposite edge.
   */
  private scaleHandles(
    bounds: Aabb,
    view: ToolView,
  ): { point: Vec3; anchor: Vec3; axes: readonly (0 | 1 | 2)[] }[] {
    if (view === '3d') return [];
    const [a0, a1] = planeAxes(view);
    const depth = depthAxis(view);
    const out: { point: Vec3; anchor: Vec3; axes: readonly (0 | 1 | 2)[] }[] = [];
    const at = (v0: number, v1: number): Vec3 => {
      const point: Vec3 = [0, 0, 0];
      point[a0] = v0;
      point[a1] = v1;
      point[depth] = (bounds.min[depth]! + bounds.max[depth]!) / 2;
      return point;
    };
    for (const x of [bounds.min[a0]!, bounds.max[a0]!]) {
      for (const y of [bounds.min[a1]!, bounds.max[a1]!]) {
        const anchor = at(
          x === bounds.min[a0] ? bounds.max[a0]! : bounds.min[a0]!,
          y === bounds.min[a1] ? bounds.max[a1]! : bounds.min[a1]!,
        );
        out.push({ point: at(x, y), anchor, axes: [a0, a1] });
      }
    }
    const mid0 = (bounds.min[a0]! + bounds.max[a0]!) / 2;
    const mid1 = (bounds.min[a1]! + bounds.max[a1]!) / 2;
    // Edge centres: dragging scales the axis the edge is perpendicular to.
    for (const y of [bounds.min[a1]!, bounds.max[a1]!]) {
      const anchor = at(mid0, y === bounds.min[a1] ? bounds.max[a1]! : bounds.min[a1]!);
      out.push({ point: at(mid0, y), anchor, axes: [a1] });
    }
    for (const x of [bounds.min[a0]!, bounds.max[a0]!]) {
      const anchor = at(x === bounds.min[a0] ? bounds.max[a0]! : bounds.min[a0]!, mid1);
      out.push({ point: at(x, mid1), anchor, axes: [a0] });
    }
    return out;
  }

  private pickScaleHandle(
    event: ToolPointerEvent,
    bounds: Aabb,
  ): { point: Vec3; anchor: Vec3; axes: readonly (0 | 1 | 2)[] } | null {
    const axes = planeAxes(event.view) as readonly [number, number];
    const radius = (event.tolerance / 4) * (this.handleSize / 2);
    let best: { point: Vec3; anchor: Vec3; axes: readonly (0 | 1 | 2)[] } | null = null;
    let bestDistance = Infinity;
    for (const handle of this.scaleHandles(bounds, event.view)) {
      const d = Math.hypot(
        handle.point[axes[0]]! - event.point[axes[0]]!,
        handle.point[axes[1]]! - event.point[axes[1]]!,
      );
      if (d < bestDistance) {
        bestDistance = d;
        best = handle;
      }
    }
    return bestDistance <= radius ? best : null;
  }

  /**
   * The scale handle dots for the renderer (T3.4): the full 3D bounding-box
   * corners and edge centres, which project onto the canonical corners and
   * edge midpoints in every orthographic view. The hovered or dragged handle
   * is marked by its plane-axes coordinates.
   */
  scaleHandleDots(boundsOverride?: Aabb): readonly { point: Vec3; state: 0 | 1 | 2 }[] {
    if (this.behavior !== 'scale' || this.selected.size === 0) return [];
    const bounds = boundsOverride ?? boundsOf(this.doc, this.selected, this.entityLocalBounds);
    if (!bounds) return [];
    const out: { point: Vec3; state: 0 | 1 | 2 }[] = [];
    const marked = this.scaleDragHandle ?? this.scaleHover;
    const markedView = this.scaleDragView;
    const axes = markedView === '3d' ? null : (planeAxes(markedView) as readonly [number, number]);
    const push = (point: Vec3) => {
      let state: 0 | 1 | 2 = 0;
      if (marked && axes) {
        const same =
          Math.abs(point[axes[0]]! - marked[axes[0]]!) < 1e-6 &&
          Math.abs(point[axes[1]]! - marked[axes[1]]!) < 1e-6;
        if (same) state = this.scaleDragHandle ? 2 : 1;
      }
      out.push({ point, state });
    };
    for (const x of [bounds.min[0], bounds.max[0]])
      for (const y of [bounds.min[1], bounds.max[1]])
        for (const z of [bounds.min[2], bounds.max[2]]) push([x, y, z]);
    // The twelve edge centres: two coordinates at their bounds, one at mid.
    const mid: Vec3 = [
      (bounds.min[0]! + bounds.max[0]!) / 2,
      (bounds.min[1]! + bounds.max[1]!) / 2,
      (bounds.min[2]! + bounds.max[2]!) / 2,
    ];
    for (const axis of [0, 1, 2] as const) {
      const others = ([0, 1, 2] as const).filter((a) => a !== axis);
      for (const u of [bounds.min[others[0]!]!, bounds.max[others[0]!]!]) {
        for (const v of [bounds.min[others[1]!]!, bounds.max[others[1]!]!]) {
          const point = [...mid] as Vec3;
          point[others[0]!] = u;
          point[others[1]!] = v;
          push(point);
        }
      }
    }
    return out;
  }

  private nearCorner(event: ToolPointerEvent, bounds: Aabb): Vec3 | null {
    if (event.view === '3d') {
      return null;
    }
    const axes = planeAxes(event.view);
    let best: Vec3 | null = null;
    let bestDistance = Infinity;
    for (const a of [bounds.min[axes[0]]!, bounds.max[axes[0]]!]) {
      for (const b of [bounds.min[axes[1]]!, bounds.max[axes[1]]!]) {
        const corner: Vec3 = [event.point[0], event.point[1], event.point[2]];
        corner[axes[0]] = a;
        corner[axes[1]] = b;
        corner[depthAxis(event.view)] = event.point[depthAxis(event.view)]!;
        const d = Math.hypot(
          corner[axes[0]]! - event.point[axes[0]]!,
          corner[axes[1]]! - event.point[axes[1]]!,
        );
        if (d < bestDistance) {
          bestDistance = d;
          best = corner;
        }
      }
    }
    return bestDistance <= event.tolerance ? best : null;
  }

  private pointerMove(event: ToolPointerEvent): ToolOutput {
    if (this.mode.kind === 'box') {
      this.preview = {
        kind: 'box',
        view: this.mode.view,
        start: this.mode.start,
        current: event.point,
      };
      return { commands: [], preview: rectSegments(this.mode.start, event.point, this.mode.view) };
    }
    if (this.mode.kind === 'move') {
      const axes = planeAxes(this.mode.view);
      const grid = this.gridSize();
      // Shift constrains the drag to the dominant axis of the total
      // displacement from the drag origin (T375.4): the axis of larger
      // movement wins and the other contributes nothing while Shift is held.
      let constrained: (typeof axes)[number] | null = null;
      if (event.shift) {
        const [a, b] = axes;
        const da = Math.abs(event.point[a]! - this.mode.start[a]!);
        const db = Math.abs(event.point[b]! - this.mode.start[b]!);
        constrained = da >= db ? a : b;
      }
      const delta: Vec3 = [0, 0, 0];
      let nonzero = false;
      const policy = snapGrid(grid, event.alt ?? false, this.snapEnabled());
      for (const axis of axes) {
        if (constrained !== null && axis !== constrained) continue;
        const amount =
          policy > 0
            ? snap(event.point[axis]! - this.mode.last[axis]!, policy)
            : event.point[axis]! - this.mode.last[axis]!;
        delta[axis] = amount;
        nonzero ||= amount !== 0;
      }
      if (!nonzero) {
        return { commands: [] };
      }
      this.mode.last = [
        this.mode.last[0] + delta[0],
        this.mode.last[1] + delta[1],
        this.mode.last[2] + delta[2],
      ];
      this.dragChanged = true;
      return {
        commands: [
          createTransformCommand('Move selection', [...this.selected], mat4Translation(delta), {
            mergeKey: this.mode.key,
            textureLock: this.textureLock(),
            onLockWarning: this.onLockWarning,
          }),
        ],
      };
    }
    if (this.mode.kind === 'rotate') {
      const axes = planeAxes(this.mode.view);
      const c = this.mode.center;
      const before = Math.atan2(
        this.mode.last[axes[1]]! - c[axes[1]]!,
        this.mode.last[axes[0]]! - c[axes[0]]!,
      );
      const after = Math.atan2(
        event.point[axes[1]]! - c[axes[1]]!,
        event.point[axes[0]]! - c[axes[0]]!,
      );
      const frame = ((after - before) * 180) / Math.PI;
      if (Math.abs(frame) < 1e-9) {
        return { commands: [] };
      }
      this.mode.last = event.point;
      // Qoole-like snapping (T3.3): the raw drag angle accumulates and the
      // delta of the snapped absolute angle is applied, so small movements
      // add up instead of snapping back to zero and long drags do not drift.
      // Alt disables snapping for the event.
      this.mode.raw += frame;
      // The snap angle is configurable (T375.3); zero disables snapping.
      const snap = this.rotationSnap();
      const target =
        event.alt || snap <= 0 ? this.mode.raw : Math.round(this.mode.raw / snap) * snap;
      const degrees = target - this.mode.applied;
      if (Math.abs(degrees) < 1e-9) {
        return { commands: [] };
      }
      this.mode.applied = target;
      this.dragChanged = true;
      return {
        commands: [
          createTransformCommand(
            'Rotate selection',
            [...this.selected],
            around(c, rotationFor(this.mode.view, degrees)),
            {
              mergeKey: this.mode.key,
              textureLock: this.textureLock(),
              onLockWarning: this.onLockWarning,
            },
          ),
        ],
      };
    }
    if (this.mode.kind === 'scale') {
      // The dragged corner moves only to grid positions (T1.10): the target
      // is computed from the original corner every step, and the command
      // scales from the current corner to the target, so float error does
      // not build up over a long drag. The corner can neither cross the
      // anchor nor come closer to it than one grid step.
      const grid = this.gridSize();
      const anchor = this.mode.anchor;
      const target: Vec3 = [...this.mode.start] as Vec3;
      // T5.13: the snapping policy — with snapping off the corner follows
      // the raw pointer and only the degenerate-range guard stays.
      const policy = snapGrid(grid, event.alt ?? false, this.snapEnabled());
      const minimumStep = policy > 0 ? policy : 1;
      for (const axis of this.mode.axes) {
        const snapped = snapWith(event.point[axis]!, policy);
        const sign = this.mode.start[axis]! >= anchor[axis]! ? 1 : -1;
        const minimum = anchor[axis]! + sign * minimumStep;
        target[axis] = sign > 0 ? Math.max(snapped, minimum) : Math.min(snapped, minimum);
      }
      const factors: Vec3 = [1, 1, 1];
      let valid = false;
      for (const axis of this.mode.axes) {
        const current = this.mode.current[axis]! - anchor[axis]!;
        const next = target[axis]! - anchor[axis]!;
        factors[axis] = Math.abs(current) < 1e-9 ? 1 : next / current;
        valid ||= Math.abs(target[axis]! - this.mode.current[axis]!) > 1e-9;
      }
      if (!valid || factors.some((factor) => !Number.isFinite(factor) || Math.abs(factor) < 1e-9)) {
        return { commands: [] };
      }
      this.mode.current = target;
      this.dragChanged = true;
      // The handle dots must describe the bounds this step's command
      // produces, not the document before the command runs — otherwise they
      // lag one drag step behind the scaling geometry (T35.1, the same
      // class T15.3 fixed for vertex dots). Scaling is axis-aligned around
      // the anchor with positive factors, so the scaled bounds are exact.
      // The dragged handle sits at the target after the step, so the active
      // highlight follows it there.
      let handles: readonly { point: Vec3; state: 0 | 1 | 2 }[] | undefined;
      if (this.behavior === 'scale') {
        const before = boundsOf(this.doc, this.selected, this.entityLocalBounds);
        if (before) {
          const scaled: Aabb = { min: [...before.min] as Vec3, max: [...before.max] as Vec3 };
          for (const axis of this.mode.axes) {
            scaled.min[axis] = anchor[axis]! + (before.min[axis]! - anchor[axis]!) * factors[axis]!;
            scaled.max[axis] = anchor[axis]! + (before.max[axis]! - anchor[axis]!) * factors[axis]!;
          }
          this.scaleDragHandle = target;
          handles = this.scaleHandleDots(scaled);
        }
      }
      return {
        ...(handles ? { handles } : {}),
        commands: [
          createTransformCommand(
            'Scale selection',
            [...this.selected],
            around(anchor, mat4Scaling(factors)),
            {
              mergeKey: this.mode.key,
              // The owner-approved inversion (T3.4): with Texture lock ON the
              // texture keeps its fixed world scale, so the plain transform
              // runs; with the lock OFF the inverse-transpose solver stretches
              // the texture with the geometry.
              textureLock: !this.textureLock(),
              onLockWarning: this.onLockWarning,
            },
          ),
        ],
      };
    }
    if (this.mode.kind === 'idle' && this.groupPick()) {
      // Group-pick hover (T1.13): the box of the group under the cursor is
      // drawn in the selection colour.
      this.doc = this.getDocument();
      return { commands: [], hover: this.hit(event) };
    }
    if (this.mode.kind === 'idle' && this.behavior === 'scale' && event.view !== '3d') {
      const bounds = boundsOf(this.doc, this.selected, this.entityLocalBounds);
      const hover = bounds ? this.pickScaleHandle(event, bounds) : null;
      const next = hover?.point ?? null;
      const changed =
        (next === null) !== (this.scaleHover === null) ||
        (next !== null &&
          this.scaleHover !== null &&
          (Math.abs(next[0]! - this.scaleHover[0]!) > 1e-9 ||
            Math.abs(next[1]! - this.scaleHover[1]!) > 1e-9 ||
            Math.abs(next[2]! - this.scaleHover[2]!) > 1e-9));
      if (changed) {
        this.scaleHover = next;
        this.scaleDragView = event.view;
      }
      return { commands: [], handles: this.scaleHandleDots() };
    }
    return { commands: [] };
  }

  private pointerUp(event: ToolPointerEvent): ToolOutput {
    if (this.mode.kind === 'box') {
      const selection = this.boxSelection(this.mode.start, event.point, this.mode.view);
      this.selected = selection;
      this.mode = { kind: 'idle' };
      this.preview = null;
      this.pendingCycle = null;
      return { commands: [], selection, preview: [] };
    }
    this.mode = { kind: 'idle' };
    const cycle = this.pendingCycle;
    const changed = this.dragChanged;
    this.pendingCycle = null;
    this.dragChanged = false;
    this.scaleDragHandle = null;
    if (cycle && !changed) {
      const index = cycle.hits.indexOf(cycle.selected);
      const next = cycle.hits[(index + 1) % cycle.hits.length]!;
      this.selected = new Set([next]);
      return { commands: [], selection: this.selected, editing: new Set(this.selected) };
    }
    return {
      commands: [],
      editing: new Set(),
      ...(this.behavior === 'scale' ? { handles: this.scaleHandleDots() } : {}),
    };
  }

  private boxSelection(start: Vec3, end: Vec3, view: PickAxis): Set<Id> {
    const axes = planeAxes(view);
    const minA = Math.min(start[axes[0]]!, end[axes[0]]!);
    const maxA = Math.max(start[axes[0]]!, end[axes[0]]!);
    const minB = Math.min(start[axes[1]]!, end[axes[1]]!);
    const maxB = Math.max(start[axes[1]]!, end[axes[1]]!);
    const out = new Set<Id>();
    for (const node of this.doc.nodes.values()) {
      let box: Aabb | null = null;
      if (node.kind === 'brush') {
        box = analyzeBrush(node).aabb;
      } else if (
        node.kind === 'entity' &&
        node.id !== this.doc.worldspawn &&
        node.children.length === 0
      ) {
        const origin = entityOrigin(node);
        if (origin) {
          const local = this.entityLocalBounds(node);
          box = {
            min: [origin[0] + local.min[0], origin[1] + local.min[1], origin[2] + local.min[2]],
            max: [origin[0] + local.max[0], origin[1] + local.max[1], origin[2] + local.max[2]],
          };
        }
      }
      if (
        box &&
        box.max[axes[0]]! >= minA &&
        box.min[axes[0]]! <= maxA &&
        box.max[axes[1]]! >= minB &&
        box.min[axes[1]]! <= maxB
      ) {
        const mapped = this.resolveHit(node.id);
        if (mapped !== null) out.add(mapped);
      }
    }
    return out;
  }
}

/**
 * Texture tool (T): picks faces in the 3D view. A plain click replaces the
 * face selection, Shift adds or removes, and Ctrl is the eyedropper: it
 * reports the clicked face's texture instead of changing the selection.
 * The face selection itself is application state; the tool only reports it.
 */
export class TextureTool {
  private readonly bvh = new BrushBvh();
  private doc: Readonly<MapDocument>;
  private faces: FacePick[] = [];
  private readonly cycler = new OverlapCycler();

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    private readonly gridSize: () => number = () => 8,
  ) {
    this.doc = getDocument();
    this.rebuild();
  }

  syncDocument(doc: Readonly<MapDocument>): void {
    this.doc = doc;
    this.rebuild();
    this.faces = this.faces.filter((ref) => this.valid(ref));
  }

  applyPatch(doc: Readonly<MapDocument>, patch: Patch): void {
    this.doc = doc;
    this.bvh.applyPatch(patch);
    this.faces = this.faces.filter((ref) => this.valid(ref));
  }

  get faceSelection(): readonly FacePick[] {
    return this.faces;
  }

  /** Replaces the face selection from the application side, validating it. */
  setFaceSelection(faces: readonly FacePick[]): void {
    this.faces = faces.filter((ref) => this.valid(ref));
  }

  clearFaceSelection(): void {
    this.faces = [];
  }

  cancel(): void {
    // The texture tool has no drag state; face picking happens on click.
  }

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.type !== 'down' || event.button !== 0) {
      return { commands: [] };
    }
    this.doc = this.getDocument();
    // T5.32: faces are picked in the 2D views too — the ray runs along the
    // view's depth axis, and the same overlap cycling as in 3D applies.
    let pickEvent = event;
    if (event.view !== '3d') {
      const axes = planeAxes(event.view);
      const depthAxis = ([0, 1, 2] as const).find((axis) => !axes.includes(axis)) ?? 2;
      const direction: Vec3 = [0, 0, 0];
      direction[depthAxis] = 1;
      const origin = [...event.point] as Vec3;
      origin[depthAxis] = -65536;
      pickEvent = { ...event, point: origin, direction };
    }
    const hit = this.hitFace(pickEvent);
    if (!hit) {
      if (!event.shift && !event.ctrl) {
        this.faces = [];
        return { commands: [], faces: [] };
      }
      return { commands: [] };
    }
    const node = this.doc.nodes.get(hit.brush);
    const face = node?.kind === 'brush' ? node.faces[hit.face] : undefined;
    if (event.ctrl) {
      return face ? { commands: [], pickedTexture: face.tex.name } : { commands: [] };
    }
    const existing = this.faces.findIndex(
      (ref) => ref.brush === hit.brush && ref.face === hit.face,
    );
    if (event.shift) {
      this.faces =
        existing >= 0 ? this.faces.filter((_, i) => i !== existing) : [...this.faces, hit];
    } else {
      this.faces = existing >= 0 && this.faces.length === 1 ? [] : [hit];
    }
    return { commands: [], faces: [...this.faces] };
  }

  private rebuild(): void {
    this.bvh.clear();
    for (const node of this.doc.nodes.values()) {
      if (node.kind === 'brush') {
        this.bvh.insert(node.id, node);
      }
    }
  }

  private valid(ref: FacePick): boolean {
    const node = this.doc.nodes.get(ref.brush);
    return node?.kind === 'brush' && ref.face >= 0 && ref.face < node.faces.length;
  }

  private hitFace(event: ToolPointerEvent): FacePick | null {
    const hits = this.bvh.rayHits(event.point, event.direction ?? [1, 0, 0]);
    const usable = hits.filter((hit) => hit.faceIndex !== null);
    if (usable.length === 0) {
      return null;
    }
    const key = event.point.map((x) => Math.round(x / Math.max(1, this.gridSize()))).join(':');
    const chosen = this.cycler.choose(
      usable.map((hit) => hit.id),
      `tex:${event.view}:${key}`,
    );
    const hit = usable.find((candidate) => candidate.id === chosen) ?? usable[0]!;
    return { brush: hit.id, face: hit.faceIndex ?? 0 };
  }
}

/** A face picked by the texture tool: the brush and its face index. */
export interface FacePick {
  readonly brush: Id;
  readonly face: number;
}

/**
 * The entity tool (E): a click places a point entity of the current class at
 * the clicked world point, snapped to the grid, in every view. Brush entity
 * classes are not placed — they are made by converting selected brushes.
 */
export class EntityTool {
  private readonly gridSize: () => number;

  constructor(
    private readonly getDocument: () => Readonly<MapDocument>,
    private readonly currentClass: () => string,
    private readonly scopeParent: () => Id,
    gridSize: number | (() => number) = 8,
    private readonly creationDefaults: (
      classname: string,
    ) => readonly (readonly [string, string])[] = () => [],
  ) {
    this.gridSize = typeof gridSize === 'function' ? gridSize : () => gridSize;
    void this.getDocument;
  }

  syncDocument(doc: Readonly<MapDocument>): void {
    void doc;
  }

  applyPatch(doc: Readonly<MapDocument>, patch: Patch): void {
    void doc;
    void patch;
  }

  setSelection(ids: Iterable<Id>): void {
    void ids;
  }
  cancel(): void {}

  pointer(event: ToolPointerEvent): ToolOutput {
    if (event.type !== 'down' || event.button !== 0) return { commands: [] };
    const classname = this.currentClass();
    if (!classname) return { commands: [] };
    const grid = this.gridSize();
    const snapped = event.point.map((value) => snap(value, grid)) as Vec3;
    const doc = this.getDocument();
    let placement: { patch: Patch; id: Id };
    try {
      placement = createPointEntityPatch(
        doc,
        classname,
        snapped,
        this.scopeParent(),
        this.creationDefaults(classname),
      );
    } catch {
      return { commands: [] };
    }
    const id = placement.id;
    return {
      commands: [
        {
          label: `Add ${classname}`,
          run: () => placement.patch,
        },
      ],
      selection: new Set([id]),
    };
  }
}
