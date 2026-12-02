import { describe, expect, it } from 'vitest';
import {
  copySourceToStore,
  deleteSourceFromStore,
  isSourceCached,
  readSourceFromStore,
  type BlobStore,
} from './sourceCache';

function memStore(): BlobStore & { blobs: Map<string, Blob> } {
  const blobs = new Map<string, Blob>();
  return {
    blobs,
    put: (key, blob) => {
      blobs.set(key, blob);
      return Promise.resolve();
    },
    get: (key) => Promise.resolve(blobs.get(key) ?? null),
    delete: (key) => {
      blobs.delete(key);
      return Promise.resolve();
    },
    keys: (prefix = '') => Promise.resolve([...blobs.keys()].filter((k) => k.startsWith(prefix))),
    deletePrefix: (prefix) => {
      for (const key of [...blobs.keys()]) {
        if (key.startsWith(prefix)) blobs.delete(key);
      }
      return Promise.resolve();
    },
  };
}

function bytes(text: string) {
  const u8 = new TextEncoder().encode(text);
  return {
    size: u8.byteLength,
    read: (o: number, l: number) => Promise.resolve(u8.slice(o, o + l)),
  };
}

const source = {
  id: 's1',
  packs: new Map([['tex.pak', bytes('x'.repeat(3 * 1024 * 1024))]]),
  loose: new Map([['textures/e2u1/x.wal', bytes('waldata')]]),
};

describe('sourceCache (T4.7)', () => {
  it('round-trips packs and loose files with range reads', async () => {
    const store = memStore();
    await copySourceToStore(source, store);
    expect(await isSourceCached(source, store)).toBe(true);
    const restored = await readSourceFromStore('s1', store);
    expect(restored).not.toBeNull();
    expect(restored!.packs.has('tex.pak')).toBe(true);
    expect(restored!.loose.has('textures/e2u1/x.wal')).toBe(true);
    const range = await restored!.loose.get('textures/e2u1/x.wal')!.read(1, 3);
    expect(new TextDecoder().decode(range)).toBe('ald');
    const big = await restored!.packs.get('tex.pak')!.read(3 * 1024 * 1024 - 2, 2);
    expect(big.byteLength).toBe(2);
  });

  it('a cancelled copy leaves no partial entries', async () => {
    const store = memStore();
    const controller = new AbortController();
    const slow = {
      id: 's2',
      packs: new Map(),
      loose: new Map([
        ['a.txt', bytes('aaaa')],
        ['b.txt', bytes('bbbb')],
      ]),
    };
    await expect(
      copySourceToStore(slow, store, () => controller.abort(), controller.signal),
    ).rejects.toThrow();
    expect((await store.keys()).length).toBe(0);
  });

  it('reports progress and deletes by prefix', async () => {
    const store = memStore();
    const progress: number[] = [];
    await copySourceToStore(source, store, (p) => progress.push(p.done));
    expect(progress[progress.length - 1]).toBe(3 * 1024 * 1024 + 7);
    await deleteSourceFromStore('s1', store);
    expect(await readSourceFromStore('s1', store)).toBeNull();
  });
});
