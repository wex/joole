import { describe, expect, it } from 'vitest';
import { snap, snapGrid, snapWith } from './snap';

describe('snap policy (T5.13)', () => {
  it('snaps with the grid when enabled and Alt is up', () => {
    expect(snapGrid(8, false, true)).toBe(8);
    expect(snapWith(13, snapGrid(8, false, true))).toBe(16);
  });
  it('does not snap when disabled', () => {
    expect(snapGrid(8, false, false)).toBe(0);
    expect(snapWith(13, snapGrid(8, false, false))).toBe(13);
  });
  it('Alt suppresses snapping even when enabled', () => {
    expect(snapGrid(8, true, true)).toBe(0);
    expect(snapWith(13, snapGrid(8, true, true))).toBe(13);
  });
  it('matches the plain snap when the policy passes the grid through', () => {
    expect(snapWith(13, 8)).toBe(snap(13, 8));
  });
});
