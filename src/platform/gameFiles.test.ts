import { describe, expect, it } from 'vitest';
import type { ByteSource } from '@core/types/index';
import { groupGameFiles } from './gameFiles';

function mem(): ByteSource {
  return { size: 0, read: () => Promise.resolve(new Uint8Array()) };
}

function entry(path: string) {
  return { path, source: mem() };
}

describe('groupGameFiles', () => {
  it('separates packs and loose files per game directory', () => {
    const groups = groupGameFiles(
      [
        entry('baseq2/pak0.pak'),
        entry('baseq2/textures/e2u1/mine10_1.wal'),
        entry('mymod/pak0.pkz'),
        entry('mymod/maps/x.map'),
        entry('unrelated/readme.txt'),
      ],
      'mymod',
    );
    const base = groups.get('baseq2')!;
    expect([...base.packs.keys()]).toEqual(['pak0.pak']);
    expect([...base.loose.keys()]).toEqual(['textures/e2u1/mine10_1.wal']);
    const mod = groups.get('mod')!;
    expect([...mod.packs.keys()]).toEqual(['pak0.pkz']);
    expect([...mod.loose.keys()]).toEqual(['maps/x.map']);
  });

  it('normalises case and backslashes', () => {
    const groups = groupGameFiles([entry('BaseQ2\\PAK0.PAK')], null);
    expect([...groups.get('baseq2')!.packs.keys()]).toEqual(['pak0.pak']);
  });

  it('works without a mod', () => {
    const groups = groupGameFiles([entry('baseq2/pak0.pak')], null);
    expect(groups.has('mod')).toBe(false);
  });

  it('nested .pak files are loose content, not packs', () => {
    const groups = groupGameFiles([entry('baseq2/subdir/pak0.pak')], null);
    expect(groups.get('baseq2')!.packs.size).toBe(0);
    expect(groups.get('baseq2')!.loose.size).toBe(1);
  });
});

describe('detectPickedRoot', () => {
  it('a tree containing baseq2/ is a game folder', async () => {
    const { detectPickedRoot } = await import('./gameFiles');
    expect(detectPickedRoot(['baseq2/pak0.pak', 'quake2.exe'])).toBe('game-folder');
    expect(detectPickedRoot(['BaseQ2\\pics\\colormap.pcx'])).toBe('game-folder');
  });

  it('game content at the root means the root itself is a game directory', async () => {
    const { detectPickedRoot } = await import('./gameFiles');
    expect(detectPickedRoot(['pics/colormap.pcx', 'textures/e2u1/mine10_1.wal'])).toBe('game-dir');
    expect(detectPickedRoot(['pak0.pak'])).toBe('game-dir');
    expect(detectPickedRoot(['models/tris.md2'])).toBe('game-dir');
    expect(detectPickedRoot(['env/unit1_rt.pcx'])).toBe('game-dir');
    expect(detectPickedRoot(['sound/misc/water1.wav'])).toBe('game-dir');
  });

  it('unrelated content is unknown', async () => {
    const { detectPickedRoot } = await import('./gameFiles');
    expect(detectPickedRoot(['readme.txt', 'e2u1/mine10_1.wal'])).toBe('unknown');
    expect(detectPickedRoot([])).toBe('unknown');
  });
});

describe('normalizePickedEntries', () => {
  it('rebases a picked game directory under baseq2/', async () => {
    const { normalizePickedEntries } = await import('./gameFiles');
    const out = normalizePickedEntries([entry('pics/colormap.pcx'), entry('pak0.pak')]);
    expect(out.map((e) => e.path)).toEqual(['baseq2/pics/colormap.pcx', 'baseq2/pak0.pak']);
  });

  it('leaves a game folder tree unchanged', async () => {
    const { normalizePickedEntries } = await import('./gameFiles');
    const out = normalizePickedEntries([entry('baseq2/pak0.pak'), entry('quake2.exe')]);
    expect(out.map((e) => e.path)).toEqual(['baseq2/pak0.pak', 'quake2.exe']);
  });

  it('leaves unknown trees unchanged', async () => {
    const { normalizePickedEntries } = await import('./gameFiles');
    const out = normalizePickedEntries([entry('readme.txt')]);
    expect(out.map((e) => e.path)).toEqual(['readme.txt']);
  });

  it('a rebased baseq2 pick opens as game data', async () => {
    const { normalizePickedEntries, groupGameFiles } = await import('./gameFiles');
    const entries = normalizePickedEntries([
      entry('pics/colormap.pcx'),
      entry('textures/e2u1/mine10_1.wal'),
    ]);
    const groups = groupGameFiles(entries, null);
    expect([...groups.get('baseq2')!.loose.keys()].sort()).toEqual([
      'pics/colormap.pcx',
      'textures/e2u1/mine10_1.wal',
    ]);
  });
});
