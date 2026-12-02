import { cross, dot, length, ma, normalize, scale } from '@core/geom/index';
import type { Vec3 } from '@core/types/index';
import {
  forwardFromAngles,
  frameOrtho,
  framePerspective,
  MAX_PITCH,
  orthoBasis,
  VIEW_AXES,
  VIEW_ORDER,
  type Aabb,
  type Camera,
  type OrthoCamera,
  type PerspectiveCamera,
  type ViewId,
  type ViewRect,
} from '@render/index';

export type OrthoCameraState = OrthoCamera;
export type PerspectiveCameraState = PerspectiveCamera;

export interface ViewportPoint {
  readonly x: number;
  readonly y: number;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

/** Qoole's zoom limits, interpreted as CSS pixels per world unit. */
export const MIN_ORTHO_ZOOM_CSS = 0.025;
export const MAX_ORTHO_ZOOM_CSS = 10;
/** Qoole's one-notch wheel step: zoom × 1.32. */
export const WHEEL_ZOOM_STEP = 1.32;
export const FLY_SPEED_UNITS_PER_SECOND = 256;
export const MOUSE_LOOK_DEGREES_PER_PIXEL = 0.15;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function axisCoordinates(
  axis: OrthoCamera['axis'],
  horizontal: number,
  vertical: number,
): [number, number] {
  switch (axis) {
    case 'xy':
      return [horizontal, vertical];
    case 'xz':
      return [horizontal, vertical];
    case 'yz':
      return [horizontal, vertical];
  }
}

/** Pan a 2D view by a pointer delta in CSS pixels, grabbing the world. */
export function panOrtho(
  camera: OrthoCamera,
  dxCss: number,
  dyCss: number,
  devicePixelRatio: number,
): OrthoCamera {
  const { right, up } = orthoBasis(camera.axis);
  const dx = (dxCss * devicePixelRatio) / camera.zoom;
  const dy = (dyCss * devicePixelRatio) / camera.zoom;
  return {
    ...camera,
    center: ma(ma(camera.center, right, -dx), up, dy),
  };
}

/**
 * Zoom a 2D view around the cursor. point and viewport are in CSS pixels;
 * OrthoCamera.zoom is in device pixels per world unit, as the renderer
 * expects. The limits are device-independent so high-DPI displays keep the
 * same usable range.
 */
export function zoomOrthoAt(
  camera: OrthoCamera,
  point: ViewportPoint,
  viewport: ViewportSize,
  devicePixelRatio: number,
  factor: number,
): OrthoCamera {
  const zoom = clamp(
    camera.zoom * factor,
    MIN_ORTHO_ZOOM_CSS * devicePixelRatio,
    MAX_ORTHO_ZOOM_CSS * devicePixelRatio,
  );
  const { right, up } = orthoBasis(camera.axis);
  const beforeX = ((point.x - viewport.width / 2) * devicePixelRatio) / camera.zoom;
  const beforeY = (-(point.y - viewport.height / 2) * devicePixelRatio) / camera.zoom;
  const afterX = ((point.x - viewport.width / 2) * devicePixelRatio) / zoom;
  const afterY = (-(point.y - viewport.height / 2) * devicePixelRatio) / zoom;
  return {
    ...camera,
    zoom,
    center: ma(ma(camera.center, right, beforeX - afterX), up, beforeY - afterY),
  };
}

/** The world coordinates under the cursor in a 2D view. */
export function orthoCoordinates(
  camera: OrthoCamera,
  point: ViewportPoint,
  viewport: ViewportSize,
  devicePixelRatio: number,
): { labels: readonly [string, string]; values: readonly [number, number] } {
  const { right, up } = orthoBasis(camera.axis);
  const horizontal =
    dot(camera.center, right) + ((point.x - viewport.width / 2) * devicePixelRatio) / camera.zoom;
  const vertical =
    dot(camera.center, up) - ((point.y - viewport.height / 2) * devicePixelRatio) / camera.zoom;
  const labels = (
    camera.axis === 'xy' ? ['X', 'Y'] : camera.axis === 'xz' ? ['X', 'Z'] : ['Y', 'Z']
  ) as readonly [string, string];
  return { labels, values: axisCoordinates(camera.axis, horizontal, vertical) };
}

/** The world point on the camera-centred plane of a 2D view. */
export function orthoWorldPoint(
  camera: OrthoCamera,
  point: ViewportPoint,
  viewport: ViewportSize,
  devicePixelRatio: number,
): Vec3 {
  const { right, up } = orthoBasis(camera.axis);
  const horizontal =
    dot(camera.center, right) + ((point.x - viewport.width / 2) * devicePixelRatio) / camera.zoom;
  const vertical =
    dot(camera.center, up) - ((point.y - viewport.height / 2) * devicePixelRatio) / camera.zoom;
  return ma(
    ma(camera.center, right, horizontal - dot(camera.center, right)),
    up,
    vertical - dot(camera.center, up),
  );
}

/** The world-space picking ray direction through a point of the perspective view. */
export function perspectiveRayDirection(
  camera: PerspectiveCamera,
  point: ViewportPoint,
  viewport: ViewportSize,
): Vec3 {
  const forward = forwardFromAngles(camera.yaw, camera.pitch);
  const right = normalize(cross(forward, [0, 0, 1]));
  const up = cross(right, forward);
  const aspect = viewport.width / Math.max(1, viewport.height);
  const x = (point.x / Math.max(1, viewport.width)) * 2 - 1;
  const y = 1 - (point.y / Math.max(1, viewport.height)) * 2;
  const tanY = Math.tan(((camera.fovY * Math.PI) / 180) * 0.5);
  return normalize(ma(ma(ma(forward, right, x * tanY * aspect), up, y * tanY), [0, 0, 0], 0));
}

/** Mouse look for the fly camera. Positive movementX turns right. */
export function lookPerspective(
  camera: PerspectiveCamera,
  movementX: number,
  movementY: number,
  sensitivity = MOUSE_LOOK_DEGREES_PER_PIXEL,
): PerspectiveCamera {
  return {
    ...camera,
    yaw: camera.yaw - movementX * sensitivity,
    pitch: clamp(camera.pitch - movementY * sensitivity, -MAX_PITCH, MAX_PITCH),
  };
}

/**
 * The mouse wheel moves the fly camera along its forward axis, in steps
 * that follow the zoom step of the orthographic views. Positive distance
 * moves forward.
 */
export function dollyPerspective(camera: PerspectiveCamera, distance: number): PerspectiveCamera {
  if (distance === 0) {
    return camera;
  }
  const forward = forwardFromAngles(camera.yaw, camera.pitch);
  return { ...camera, position: ma(camera.position, forward, distance) };
}

/**
 * Orbits the camera around a pivot (T375.12): yaw and pitch change by the
 * drag deltas at the mouse-look sensitivity, and the position swings to keep
 * the pivot-centred distance. The pivot itself is chosen by the caller —
 * the selection centre, or the framed content.
 */
export function orbitPerspective(
  camera: PerspectiveCamera,
  pivot: Vec3,
  distance: number,
  dx: number,
  dy: number,
  sensitivity: number,
): PerspectiveCamera {
  const yaw = camera.yaw + dx * sensitivity;
  const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch - dy * sensitivity));
  const forward = forwardFromAngles(yaw, pitch);
  const d = Math.max(32, distance);
  const position: Vec3 = [
    pivot[0] - forward[0] * d,
    pivot[1] - forward[1] * d,
    pivot[2] - forward[2] * d,
  ];
  return { ...camera, position, yaw, pitch };
}

/**
 * Locks the 3D camera onto the shared focus point (T6.10): yaw, pitch and
 * the distance along the view direction stay, only the position moves so
 * the focus sits on the view ray at that distance. A minimum distance of
 * 32 units keeps the camera out of the focus.
 */
export function lockPerspectiveToFocus(camera: PerspectiveCamera, focus: Vec3): PerspectiveCamera {
  const forward = forwardFromAngles(camera.yaw, camera.pitch);
  const along =
    (focus[0] - camera.position[0]) * forward[0] +
    (focus[1] - camera.position[1]) * forward[1] +
    (focus[2] - camera.position[2]) * forward[2];
  const distance = Math.max(32, along);
  return {
    ...camera,
    position: [
      focus[0] - forward[0] * distance,
      focus[1] - forward[1] * distance,
      focus[2] - forward[2] * distance,
    ],
  };
}

/**
 * Applies a locked-2D focus change to another ortho view (T6.10): centre
 * and zoom follow exactly, including the depth coordinate, because one
 * shared 3D point is what the lock means.
 */
export function lockOrthoToFocus(camera: OrthoCamera, focus: Vec3, zoom: number): OrthoCamera {
  return { ...camera, center: [...focus], zoom };
}

/** Fly movement for one frame, with diagonal movement normalised. */
export function movePerspective(
  camera: PerspectiveCamera,
  keys: ReadonlySet<string>,
  seconds: number,
  speed = FLY_SPEED_UNITS_PER_SECOND,
  bindings: FlyBindings = DEFAULT_FLY_BINDINGS,
): PerspectiveCamera {
  if (keys.size === 0 || seconds <= 0) {
    return camera;
  }
  const forward = forwardFromAngles(camera.yaw, camera.pitch);
  const right = normalize(cross(forward, [0, 0, 1]));
  let direction: Vec3 = [0, 0, 0];
  if (keys.has(bindings.forward)) {
    direction = ma(direction, forward, 1);
  }
  if (keys.has(bindings.back)) {
    direction = ma(direction, forward, -1);
  }
  if (keys.has(bindings.right)) {
    direction = ma(direction, right, 1);
  }
  if (keys.has(bindings.left)) {
    direction = ma(direction, right, -1);
  }
  // Space/Ctrl move along world Z, independent of the camera pitch (T3.7),
  // and take part in the same diagonal normalization.
  if (keys.has(bindings.up)) {
    direction = ma(direction, [0, 0, 1], 1);
  }
  if (keys.has(bindings.down)) {
    direction = ma(direction, [0, 0, 1], -1);
  }
  if (length(direction) === 0) {
    return camera;
  }
  const step = scale(normalize(direction), speed * seconds);
  return { ...camera, position: ma(camera.position, step, 1) };
}

function defaultCameras(): Record<ViewId, Camera> {
  return {
    '3d': framePerspective(null, 1),
    top: frameOrtho('xy', null, 1, 1),
    front: frameOrtho('xz', null, 1, 1),
    side: frameOrtho('yz', null, 1, 1),
  };
}

/**
 * The camera state owner. It lives in the UI layer and emits immutable camera
 * data; main.ts connects the callback to Renderer.setCamera. No Solid state is
 * needed for the high-frequency pointer path, so a drag cannot lose movement
 * to queued reactive flushes.
 */
export class CameraController {
  private readonly cameras: Record<ViewId, Camera> = defaultCameras();

  constructor(private readonly onChange: (view: ViewId, camera: Camera) => void) {
    for (const view of VIEW_ORDER) {
      this.onChange(view, this.cameras[view]);
    }
  }

  get(view: ViewId): Camera {
    return this.cameras[view];
  }

  setCamera(view: ViewId, camera: Camera): void {
    this.cameras[view] = camera;
    this.onChange(view, camera);
  }

  /** Steps the 2D view depth slab by a power of two in [32, 65536] (T375.8). */
  adjustDepth(view: ViewId, direction: -1 | 1): number | null {
    const camera = this.cameras[view];
    if (camera.kind !== 'ortho') return null;
    const current = camera.depth ?? 65536;
    const power = Math.max(5, Math.min(16, Math.round(Math.log2(current)) + direction));
    const depth = 2 ** power;
    this.setCamera(view, { ...camera, depth });
    return depth;
  }

  /** The view depth of a 2D view, or null for unlimited/3D (T375.8). */
  depthOf(view: ViewId): number | null {
    const camera = this.cameras[view];
    return camera.kind === 'ortho' ? (camera.depth ?? null) : null;
  }

  /** Frames the document bounds in every visible view. */
  frame(bounds: Aabb | null, rects: ReadonlyMap<ViewId, ViewRect>): void {
    for (const view of VIEW_ORDER) {
      const rect = rects.get(view);
      if (!rect) {
        continue;
      }
      if (view === '3d') {
        this.setCamera(view, framePerspective(bounds, rect.width / Math.max(1, rect.height)));
      } else {
        const previous = this.cameras[view];
        const framed = frameOrtho(VIEW_AXES[view], bounds, rect.width, rect.height);
        const depth = previous.kind === 'ortho' ? previous.depth : undefined;
        this.setCamera(view, depth !== undefined ? { ...framed, depth } : framed);
      }
    }
  }
}

/** The fly-mode key bindings as lowercased KeyboardEvent.key values (T375.10). */
export interface FlyBindings {
  readonly forward: string;
  readonly back: string;
  readonly left: string;
  readonly right: string;
  readonly up: string;
  readonly down: string;
}

export const DEFAULT_FLY_BINDINGS: FlyBindings = {
  forward: 'w',
  back: 's',
  left: 'a',
  right: 'd',
  up: ' ',
  down: 'control',
};

/**
 * The key an event means in fly mode, or null. The check runs before every
 * shortcut while the pointer is locked, so a movement key can coincide with
 * a tool shortcut — the classic case being S and the Select tool (T15.2).
 */
export function flyKeyBinding(
  key: string,
  pointerLocked: boolean,
  bindings: FlyBindings = DEFAULT_FLY_BINDINGS,
): string | null {
  if (!pointerLocked) return null;
  const lower = key.toLowerCase();
  return Object.values(bindings).includes(lower) ? lower : null;
}

/** The fly-movement keys of pointer-lock mode. */
export type FlyKey = 'w' | 'a' | 's' | 'd' | ' ' | 'control';

/**
 * The fly key an event means, or null. In pointer-lock fly mode W, A, S and
 * D belong to the camera and are checked before any shortcut, so S moves
 * backwards instead of being taken by the Select tool (T15.2).
 */
export function flyKey(key: string, pointerLocked: boolean): FlyKey | null {
  if (!pointerLocked) return null;
  const lower = key.toLowerCase();
  return lower === 'w' ||
    lower === 'a' ||
    lower === 's' ||
    lower === 'd' ||
    lower === ' ' ||
    lower === 'control'
    ? (lower as FlyKey)
    : null;
}
