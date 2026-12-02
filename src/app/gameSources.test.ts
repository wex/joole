import { describe, expect, it } from 'vitest';
import type { ByteSource } from '@core/types/index';
import {
  addSource,
  isStockSource,
  moveSource,
  removeSource,
  replaceGameFolder,
  sourceFingerprint,
  sourceVfsInputs,
  type GameSource,
} from './gameSources';

function mem(content: string): ByteSource {
  const bytes = new TextEncoder().encode(content);
  return { size: bytes.byteLength, read: (o, l) => Promise.resolve(bytes.slice(o, o + l)) };
}

let seq = 0;
function source(partial: Partial<GameSource> & { kind: GameSource['kind'] }): GameSource {
  seq += 1;
  return {
    id: `s${seq}`,
    name: `source${seq}`,
    enabled: true,
    mount: '',
    loose: new Map(),
    packs: new Map(),
    mode: 'cached' as const,
    ...partial,
  };
}

describe('source list operations', () => {
  it('addSource puts the newest source on top', () => {
    const a = source({ kind: 'pack' });
    const b = source({ kind: 'pack' });
    const list = addSource(addSource([], a), b);
    expect(list.map((s) => s.id)).toEqual([b.id, a.id]);
  });

  it('removeSource drops only the named source', () => {
    const a = source({ kind: 'pack' });
    const b = source({ kind: 'pack' });
    const list = removeSource(addSource(addSource([], a), b), a.id);
    expect(list.map((s) => s.id)).toEqual([b.id]);
  });

  it('moveSource reorders within the list and clamps at the ends', () => {
    const a = source({ kind: 'pack' });
    const b = source({ kind: 'pack' });
    const c = source({ kind: 'pack' });
    const list = [c, b, a];
    const ids = (l: GameSource[]) => l.map((s) => s.id);
    expect(ids(moveSource(list, a.id, -1))).toEqual([c.id, a.id, b.id]);
    expect(ids(moveSource(list, c.id, 1))).toEqual([b.id, c.id, a.id]);
    expect(ids(moveSource(list, c.id, -1))).toEqual([c.id, b.id, a.id]);
    expect(ids(moveSource(list, a.id, 1))).toEqual([c.id, b.id, a.id]);
  });

  it('replaceGameFolder replaces in place, keeping position and other sources', () => {
    const packA = source({ kind: 'pack' });
    const folder1 = source({ kind: 'game-folder' });
    const packB = source({ kind: 'pack' });
    const list = [packB, folder1, packA];
    const folder2 = source({ kind: 'game-folder' });
    const out = replaceGameFolder(list, folder2);
    expect(out.map((s) => s.id)).toEqual([packB.id, folder2.id, packA.id]);
  });

  it('replaceGameFolder appends when no game folder exists yet', () => {
    const packA = source({ kind: 'pack' });
    const folder = source({ kind: 'game-folder' });
    const out = replaceGameFolder([packA], folder);
    expect(out).toHaveLength(2);
    expect(out.some((s) => s.id === folder.id)).toBe(true);
  });
});

describe('isStockSource', () => {
  it('game folders are stock', () => {
    expect(isStockSource(source({ kind: 'game-folder' }))).toBe(true);
  });

  it('packs named pak0 to pak9 are stock, anything else is custom', () => {
    expect(isStockSource(source({ kind: 'pack', name: 'pak0.pak' }))).toBe(true);
    expect(isStockSource(source({ kind: 'pack', name: 'PAK9.PKZ' }))).toBe(true);
    expect(isStockSource(source({ kind: 'pack', name: 'pak10.pak' }))).toBe(false);
    expect(isStockSource(source({ kind: 'pack', name: 'textures.pak' }))).toBe(false);
    expect(isStockSource(source({ kind: 'directory' }))).toBe(false);
  });
});

describe('sourceVfsInputs', () => {
  it('lists enabled sources in list order with their ids as keys', () => {
    const a = source({ kind: 'pack', packs: new Map([['x.pak', mem('x')]]) });
    const b = source({ kind: 'pack', enabled: false });
    const c = source({ kind: 'directory' });
    const inputs = sourceVfsInputs([c, b, a]);
    expect(inputs.map((i) => i.key)).toEqual([c.id, a.id]);
  });

  it('applies the mount point to loose paths', () => {
    const dir = source({
      kind: 'directory',
      mount: 'textures/',
      loose: new Map([['e2u1/x.wal', mem('x')]]),
    });
    const inputs = sourceVfsInputs([dir]);
    expect([...inputs[0]!.loose.keys()]).toEqual(['textures/e2u1/x.wal']);
  });
});

describe('sourceFingerprint', () => {
  it('changes when a pack changes size and is stable otherwise', () => {
    const a = source({ kind: 'pack', packs: new Map([['pak0.pak', mem('1234')]]) });
    const b = source({ kind: 'pack', packs: new Map([['pak0.pak', mem('12345')]]) });
    expect(sourceFingerprint(a)).toBe(sourceFingerprint(a));
    expect(sourceFingerprint(a)).not.toBe(sourceFingerprint(b));
  });
});
