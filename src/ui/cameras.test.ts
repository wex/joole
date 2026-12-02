import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@core/types/index';
import { VIEW_ORDER, type Camera, type OrthoCamera, type ViewId } from '@render/index';
import {
  orbitPerspective,
  dollyPerspective,
  CameraController,
  flyKey,
  lookPerspective,
  MAX_ORTHO_ZOOM_CSS,
  movePerspective,
  orthoCoordinates,
  panOrtho,
  zoomOrthoAt,
  type PerspectiveCameraState,
} from './cameras';

function expectVecClose(actual: Vec3, expected: Vec3, precision = 6): void {
  for (let i = 0; i < 3; i++) {
    expect(actual[i]).toBeCloseTo(expected[i]!, precision);
  }
}

describe('orthographic camera navigation', () => {
  it('pans the world with the cursor', () => {
    const camera: OrthoCamera = { kind: 'ortho', axis: 'xy', center: [0, 0, 0], zoom: 2 };
    const panned = panOrtho(camera, 20, 10, 1);
    expectVecClose(panned.center, [-10, 5, 0]);
  });

  it('zooms around the cursor instead of the view centre', () => {
    const camera: OrthoCamera = { kind: 'ortho', axis: 'xy', center: [10, 20, 0], zoom: 2 };
    const viewport = { width: 200, height: 100 };
    const cursor = { x: 160, y: 20 };
    const before = orthoCoordinates(camera, cursor, viewport, 1).values;
    const zoomed = zoomOrthoAt(camera, cursor, viewport, 1, 1.5);
    const after = orthoCoordinates(zoomed, cursor, viewport, 1).values;

    expect(zoomed.zoom).toBeCloseTo(3);
    expect(after[0]).toBeCloseTo(before[0]!);
    expect(after[1]).toBeCloseTo(before[1]!);
    expectVecClose(zoomed.center, [20, 25, 0]);
  });

  it('clamps the zoom in device-independent units', () => {
    const camera: OrthoCamera = { kind: 'ortho', axis: 'xz', center: [0, 0, 0], zoom: 19 };
    const zoomed = zoomOrthoAt(camera, { x: 50, y: 50 }, { width: 100, height: 100 }, 2, 2);
    expect(zoomed.zoom).toBe(MAX_ORTHO_ZOOM_CSS * 2);
  });

  it('reports the axis coordinates of each 2D view', () => {
    const camera: OrthoCamera = { kind: 'ortho', axis: 'yz', center: [1, 2, 3], zoom: 2 };
    const coords = orthoCoordinates(camera, { x: 60, y: 40 }, { width: 100, height: 100 }, 1);
    expect(coords.labels).toEqual(['Y', 'Z']);
    expect(coords.values[0]).toBeCloseTo(7);
    expect(coords.values[1]).toBeCloseTo(8);
  });
});

describe('perspective camera navigation', () => {
  const camera: PerspectiveCameraState = {
    kind: 'perspective',
    position: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    fovY: 60,
    near: 1,
    far: 65536,
  };

  it('turns right with the mouse and clamps pitch', () => {
    const turned = lookPerspective(camera, 100, -1000, 0.15);
    expect(turned.yaw).toBeCloseTo(-15);
    expect(turned.pitch).toBe(89);
    const down = lookPerspective(camera, -100, 1000, 0.15);
    expect(down.yaw).toBeCloseTo(15);
    expect(down.pitch).toBe(-89);
  });

  it('moves forward and right in the view directions', () => {
    const forward = movePerspective(camera, new Set(['w']), 0.5, 256);
    expectVecClose(forward.position, [128, 0, 0]);
    const right = movePerspective(camera, new Set(['d']), 0.5, 256);
    expectVecClose(right.position, [0, -128, 0]);
  });

  it('normalises diagonal movement so it is not faster', () => {
    const moved = movePerspective(camera, new Set(['w', 'd']), 1, 256);
    expect(Math.hypot(...moved.position)).toBeCloseTo(256);
  });
});

describe('CameraController', () => {
  it('passes camera state to the renderer as data', () => {
    const changes: [ViewId, Camera][] = [];
    const controller = new CameraController((view, camera) => changes.push([view, camera]));
    changes.length = 0;
    const camera = controller.get('top');
    if (camera.kind !== 'ortho') {
      throw new Error('top is not ortho');
    }
    controller.setCamera('top', { ...camera, zoom: 4 });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.[0]).toBe('top');
    expect(controller.get('top')).toMatchObject({ zoom: 4 });
  });

  it('frames every visible view', () => {
    const changes: ViewId[] = [];
    const controller = new CameraController((view) => changes.push(view));
    changes.length = 0;
    controller.frame(
      { min: [-64, -64, 0], max: [64, 64, 128] },
      new Map([
        ['3d', { x: 0, y: 0, width: 400, height: 300 }],
        ['top', { x: 0, y: 0, width: 400, height: 300 }],
        ['front', { x: 0, y: 0, width: 400, height: 300 }],
        ['side', { x: 0, y: 0, width: 400, height: 300 }],
      ]),
    );
    expect(changes).toEqual([...VIEW_ORDER]);
    expect(controller.get('top').kind).toBe('ortho');
    expect(controller.get('3d').kind).toBe('perspective');
  });
});

describe('dollyPerspective (T1.5)', () => {
  it('moves along the forward axis, positive forward', () => {
    const camera = {
      kind: 'perspective' as const,
      position: [0, 0, 0] as Vec3,
      yaw: 0,
      pitch: 0,
      fovY: 90,
      near: 1,
      far: 65536,
    };
    const moved = dollyPerspective(camera, 64);
    const d = Math.hypot(moved.position[0], moved.position[1], moved.position[2]);
    expect(d).toBeCloseTo(64, 6);
    const back = dollyPerspective(camera, -64);
    expect(back.position[0]).toBeCloseTo(-moved.position[0], 6);
    expect(dollyPerspective(camera, 0)).toBe(camera);
  });
});

describe('fly keys (T15.2)', () => {
  it('claims W, A, S and D in either case while the pointer is locked', () => {
    for (const key of ['w', 'a', 's', 'd', 'W', 'A', 'S', 'D']) {
      expect(flyKey(key, true)).toBe(key.toLowerCase());
    }
    expect(flyKey('e', true)).toBeNull();
  });

  it('leaves every key to the shortcuts without pointer lock', () => {
    expect(flyKey('s', false)).toBeNull();
    expect(flyKey('w', false)).toBeNull();
  });
});

describe('fly-mode vertical movement (T3.7)', () => {
  const camera: PerspectiveCameraState = {
    kind: 'perspective',
    position: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    fovY: 60,
    near: 1,
    far: 65536,
  };

  it('Space and Control map to fly keys only when pointer-locked', () => {
    expect(flyKey(' ', true)).toBe(' ');
    expect(flyKey('Control', true)).toBe('control');
    expect(flyKey(' ', false)).toBeNull();
    expect(flyKey('Control', false)).toBeNull();
  });

  it('Space moves up and Ctrl down in world Z, independent of pitch', () => {
    const tilted = { ...camera, pitch: -0.7 };
    const up = movePerspective(tilted, new Set([' ']), 1, 100);
    expect(up.position[2]).toBeCloseTo(100, 6);
    expect(up.position[0]).toBeCloseTo(0, 6);
    const down = movePerspective(tilted, new Set(['control']), 1, 100);
    expect(down.position[2]).toBeCloseTo(-100, 6);
  });

  it('vertical movement normalizes with horizontal movement', () => {
    const moved = movePerspective(camera, new Set(['w', ' ']), 1, 100);
    // Combined diagonal movement has the same total speed.
    const length = Math.hypot(moved.position[0]!, moved.position[1]!, moved.position[2]!);
    expect(length).toBeCloseTo(100, 6);
    expect(moved.position[2]).toBeGreaterThan(0);
  });
});

describe('view depth adjustment (T375.8)', () => {
  it('halves and doubles the slab in powers of two, clamped to [32, 65536]', () => {
    const controller = new CameraController(() => {});
    expect(controller.adjustDepth('top', -1)).toBe(32768);
    expect(controller.adjustDepth('top', -1)).toBe(16384);
    for (let i = 0; i < 20; i++) controller.adjustDepth('top', -1);
    expect(controller.depthOf('top')).toBe(32);
    for (let i = 0; i < 30; i++) controller.adjustDepth('top', 1);
    expect(controller.depthOf('top')).toBe(65536);
  });

  it('ignores the 3D view and reports unlimited depth as null', () => {
    const controller = new CameraController(() => {});
    expect(controller.adjustDepth('3d', -1)).toBeNull();
    expect(controller.depthOf('front')).toBeNull();
    controller.adjustDepth('front', -1);
    expect(controller.depthOf('front')).toBe(32768);
  });

  it('framing preserves the depth slab', () => {
    const controller = new CameraController(() => {});
    controller.adjustDepth('top', -1);
    controller.adjustDepth('top', -1);
    const rects: never = new Map([['top', { x: 0, y: 0, width: 100, height: 100 }]]) as never;
    controller.frame({ min: [0, 0, 0], max: [64, 64, 64] }, rects);
    expect(controller.depthOf('top')).toBe(16384);
  });
});

describe('orbitPerspective (T375.12)', () => {
  it('keeps the pivot distance while swinging the camera around', () => {
    const controller = new CameraController(() => {});
    void controller;
    const camera = {
      kind: 'perspective' as const,
      position: [100, 0, 0] as [number, number, number],
      yaw: 180,
      pitch: 0,
      fovY: 60,
      near: 1,
      far: 65536,
    };
    const orbited = orbitPerspective(camera, [0, 0, 0], 100, 90, 0, 1);
    // Yaw changed by 90 degrees: the camera keeps the distance from the pivot.
    expect(orbited.yaw).toBeCloseTo(270, 5);
    const distance = Math.hypot(orbited.position[0], orbited.position[1], orbited.position[2]);
    expect(distance).toBeCloseTo(100, 4);
  });

  it('clamps the pitch and the minimum distance', () => {
    const camera = {
      kind: 'perspective' as const,
      position: [100, 0, 0] as [number, number, number],
      yaw: 180,
      pitch: 80,
      fovY: 60,
      near: 1,
      far: 65536,
    };
    const orbited = orbitPerspective(camera, [0, 0, 0], 4, 0, -1000, 1);
    expect(orbited.pitch).toBeLessThanOrEqual(89);
    const distance = Math.hypot(orbited.position[0], orbited.position[1], orbited.position[2]);
    expect(distance).toBeCloseTo(32, 4);
  });
});

describe('linked views (T6.10)', () => {
  it('lockPerspectiveToFocus keeps yaw, pitch and distance', async () => {
    const { lockPerspectiveToFocus } = await import('./cameras');
    const camera = {
      kind: 'perspective' as const,
      position: [100, 200, 300] as [number, number, number],
      yaw: 45,
      pitch: -20,
      fovY: 60,
      near: 4,
      far: 8192,
    };
    const focus: [number, number, number] = [100, 200, 100];
    const locked = lockPerspectiveToFocus(camera, focus);
    expect(locked.yaw).toBe(45);
    expect(locked.pitch).toBe(-20);
    // The focus sits on the view ray at the same forward distance as before.
    const { forwardFromAngles } = await import('@render/index');
    const forward = forwardFromAngles(45, -20);
    const distBefore =
      (focus[0] - camera.position[0]) * forward[0] +
      (focus[1] - camera.position[1]) * forward[1] +
      (focus[2] - camera.position[2]) * forward[2];
    const distAfter =
      (focus[0] - locked.position[0]) * forward[0] +
      (focus[1] - locked.position[1]) * forward[1] +
      (focus[2] - locked.position[2]) * forward[2];
    expect(distAfter).toBeCloseTo(Math.max(32, distBefore), 5);
  });

  it('lockPerspectiveToFocus enforces the minimum distance', async () => {
    const { lockPerspectiveToFocus } = await import('./cameras');
    const camera = {
      kind: 'perspective' as const,
      position: [0, 0, 0] as [number, number, number],
      yaw: 0,
      pitch: 0,
      fovY: 60,
      near: 4,
      far: 8192,
    };
    const locked = lockPerspectiveToFocus(camera, [1, 0, 0]);
    const dist = Math.hypot(locked.position[0] - 1, locked.position[1], locked.position[2]);
    expect(dist).toBeCloseTo(32, 5);
  });

  it('lockOrthoToFocus copies centre and zoom exactly', async () => {
    const { lockOrthoToFocus } = await import('./cameras');
    const camera = {
      kind: 'ortho' as const,
      axis: 'xy' as const,
      center: [1, 2, 3] as [number, number, number],
      zoom: 2,
    };
    const locked = lockOrthoToFocus(camera, [10, 20, 30], 4);
    expect(locked.center).toEqual([10, 20, 30]);
    expect(locked.zoom).toBe(4);
    expect(locked.axis).toBe('xy');
  });
});
