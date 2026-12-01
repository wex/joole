import { describe, expect, it } from 'vitest';
import { collectResourcePaths } from './resourceCollector';

const base = {
  textures: new Set<string>(),
  animNext: new Map<string, string>(),
  sky: null as string | null,
  noises: [] as string[],
  bspPath: null as string | null,
};

describe('collectResourcePaths (T4.10)', () => {
  it('collects textures in use as textures/<name>.wal, sorted', () => {
    const paths = collectResourcePaths({ ...base, textures: new Set(['e2u1/b', 'e1u1/a']) });
    expect(paths).toEqual(['textures/e1u1/a.wal', 'textures/e2u1/b.wal']);
  });

  it('walks animation chains to their end, cycle-safe', () => {
    const paths = collectResourcePaths({
      ...base,
      textures: new Set(['e2u1/mine10_1']),
      animNext: new Map([
        ['e2u1/mine10_1', 'e2u1/mine10_2'],
        ['e2u1/mine10_2', 'e2u1/mine10_3'],
        ['e2u1/mine10_3', 'e2u1/mine10_1'],
      ]),
    });
    expect(paths).toEqual([
      'textures/e2u1/mine10_1.wal',
      'textures/e2u1/mine10_2.wal',
      'textures/e2u1/mine10_3.wal',
    ]);
  });

  it('collects the six sky images in both pcx and tga', () => {
    const paths = collectResourcePaths({ ...base, sky: 'unit1_' });
    expect(paths).toContain('env/unit1_rt.pcx');
    expect(paths).toContain('env/unit1_dn.tga');
    expect(paths.filter((p) => p.startsWith('env/'))).toHaveLength(12);
  });

  it('appends .wav when missing and prepends sound/', () => {
    const paths = collectResourcePaths({ ...base, noises: ['world/klaxon', 'misc/alarm.wav'] });
    expect(paths).toEqual(['sound/world/klaxon.wav', 'sound/misc/alarm.wav']);
  });

  it('skips # and * noise values and includes the bsp when asked', () => {
    const paths = collectResourcePaths({
      ...base,
      noises: ['#player/pain.wav', '*step.wav'],
      bspPath: 'maps/room.bsp',
    });
    expect(paths).toEqual(['maps/room.bsp']);
  });
});
