import { describe, expect, it } from 'vitest';
import { clampToViewport, parseWindowRect, resizeRect } from './windowGeometry';

describe('windowGeometry (T6.7)', () => {
  it('clamps a window so its grip stays inside the viewport', () => {
    const clamped = clampToViewport(
      { x: 900, y: -50, width: 300, height: 200 },
      { width: 800, height: 600 },
    );
    expect(clamped.x).toBeLessThanOrEqual(800 - 32);
    expect(clamped.y).toBe(0);
  });

  it('shrinks windows larger than the viewport', () => {
    const clamped = clampToViewport(
      { x: 0, y: 0, width: 2000, height: 900 },
      { width: 800, height: 600 },
    );
    expect(clamped.width).toBe(800);
    expect(clamped.height).toBe(600);
  });

  it('resizes from the east edge keeping the west edge anchored', () => {
    const r = resizeRect({ x: 100, y: 100, width: 300, height: 200 }, 'e', 50, 0);
    expect(r).toEqual({ x: 100, y: 100, width: 350, height: 200 });
  });

  it('resizes from the north-west corner moving the corner', () => {
    const r = resizeRect({ x: 100, y: 100, width: 300, height: 200 }, 'nw', -20, -30);
    expect(r).toEqual({ x: 80, y: 70, width: 320, height: 230 });
  });

  it('never shrinks below the minimum size', () => {
    const r = resizeRect({ x: 100, y: 100, width: 300, height: 200 }, 'e', -500, 0);
    expect(r.width).toBe(280);
    const w = resizeRect({ x: 100, y: 100, width: 300, height: 200 }, 'w', 500, 0);
    expect(w.width).toBe(280);
    expect(w.x).toBe(120);
  });

  it('parses a persisted rectangle and rejects junk', () => {
    expect(parseWindowRect({ x: 1, y: 2, width: 300, height: 200 })).toEqual({
      x: 1,
      y: 2,
      width: 300,
      height: 200,
    });
    expect(parseWindowRect({ x: 1, y: 2, width: 10, height: 200 })).toBeNull();
    expect(parseWindowRect('junk')).toBeNull();
    expect(parseWindowRect(null)).toBeNull();
  });
});
