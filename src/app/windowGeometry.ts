/**
 * T6.7: pure geometry maths for floating windows — clamping inside the
 * viewport and resizing with a minimum size. No DOM here, so the core
 * behaviour is testable in Node.
 */

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The minimum window size; smaller windows are useless and hard to grab. */
export const MIN_WINDOW_SIZE: Size = { width: 280, height: 160 };

/**
 * Clamps a window rectangle so its title bar stays grabbable inside the
 * viewport: at least `grip` pixels of the window stay inside on every side.
 */
export function clampToViewport(rect: WindowRect, viewport: Size, grip = 32): WindowRect {
  const width = Math.min(rect.width, viewport.width);
  const height = Math.min(rect.height, viewport.height);
  const x = Math.min(Math.max(rect.x, grip - width), viewport.width - grip);
  const y = Math.min(Math.max(rect.y, 0), viewport.height - grip);
  return { x, y, width, height };
}

/**
 * Applies a resize drag to a rectangle. `edges` names the grabbed edges
 * (e.g. 'e', 'sw'); the opposite edges stay anchored and the size never
 * drops below the minimum.
 */
export function resizeRect(
  start: WindowRect,
  edges: string,
  dx: number,
  dy: number,
  min: Size = MIN_WINDOW_SIZE,
): WindowRect {
  let { x, y, width, height } = start;
  if (edges.includes('e')) width = Math.max(min.width, start.width + dx);
  if (edges.includes('s')) height = Math.max(min.height, start.height + dy);
  if (edges.includes('w')) {
    width = Math.max(min.width, start.width - dx);
    x = start.x + (start.width - width);
  }
  if (edges.includes('n')) {
    height = Math.max(min.height, start.height - dy);
    y = start.y + (start.height - height);
  }
  return { x, y, width, height };
}

/** Parses a persisted geometry string, tolerating junk. */
export function parseWindowRect(raw: unknown): WindowRect | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const nums = ['x', 'y', 'width', 'height'].map((k) => r[k]);
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [x, y, width, height] = nums as number[];
  if (width! < MIN_WINDOW_SIZE.width || height! < MIN_WINDOW_SIZE.height) return null;
  return { x: x!, y: y!, width: width!, height: height! };
}
