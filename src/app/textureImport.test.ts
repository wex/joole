import { describe, expect, it } from 'vitest';
import { planImport, resizeRgba, textureStem } from './textureImport';

describe('textureStem (T6.16)', () => {
  it('lowercases, strips the extension and cleans characters', () => {
    expect(textureStem('My Brick.PNG')).toBe('my_brick');
    expect(textureStem('e1u1wall+2.tga')).toBe('e1u1wall+2');
  });
});

describe('planImport (T6.16)', () => {
  it('plans a clean 16-multiple import with no resize', () => {
    const plan = planImport(
      { fileName: 'brick.png', width: 64, height: 64, directory: 'e1u1', existing: [] },
      'pad',
    );
    expect(plan.textureName).toBe('e1u1/brick');
    expect(plan.vfsPath).toBe('textures/e1u1/brick.wal');
    expect(plan.resize).toBe(null);
    expect(plan.collision).toBe(false);
  });

  it('pads up by default and crops down', () => {
    const input = { fileName: 'b.png', width: 50, height: 70, directory: 'e1u1', existing: [] };
    expect(planImport(input, 'pad').resize).toEqual({ width: 64, height: 80, rule: 'pad' });
    expect(planImport(input, 'crop').resize).toEqual({ width: 48, height: 64, rule: 'crop' });
    expect(planImport(input, 'stretch').resize).toEqual({ width: 64, height: 80, rule: 'stretch' });
  });

  it('flags a collision with an existing texture', () => {
    const plan = planImport(
      { fileName: 'brick.png', width: 64, height: 64, directory: 'e1u1', existing: ['brick'] },
      'pad',
    );
    expect(plan.collision).toBe(true);
  });

  it('rejects names that overflow the 32-byte wal field', () => {
    expect(() =>
      planImport(
        {
          fileName: 'averyveryverylongtexturename.png',
          width: 64,
          height: 64,
          directory: 'e1u1',
          existing: [],
        },
        'pad',
      ),
    ).toThrow('too-long');
  });

  it('rejects empty stems and bad directories', () => {
    expect(() =>
      planImport(
        { fileName: '---.png', width: 64, height: 64, directory: 'e1u1', existing: [] },
        'pad',
      ),
    ).toThrow('empty');
    expect(() =>
      planImport(
        { fileName: 'ok.png', width: 64, height: 64, directory: 'a/b', existing: [] },
        'pad',
      ),
    ).toThrow('bad-directory');
  });
});

describe('resizeRgba (T6.16)', () => {
  const rgba = new Uint8Array([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255]);

  it('crops the top-left region', () => {
    const out = resizeRgba(rgba, 2, 2, 1, 1, 'crop');
    expect([...out]).toEqual([1, 0, 0, 255]);
  });

  it('pads by repeating the edge pixels', () => {
    const out = resizeRgba(rgba, 2, 2, 4, 4, 'pad');
    expect(out[0]).toBe(1);
    expect(out[(3 + 3 * 4) * 4]).toBe(4);
    expect(out[1 * 4 * 4]).toBe(3); // row 2 clamps to source row 1
  });

  it('stretches with nearest-neighbour sampling', () => {
    const out = resizeRgba(rgba, 2, 2, 4, 4, 'stretch');
    expect(out[0]).toBe(1);
    expect(out[(1 + 1 * 4) * 4]).toBe(1);
    expect(out[(2 + 2 * 4) * 4]).toBe(4);
  });
});
