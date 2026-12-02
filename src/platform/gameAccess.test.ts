import { describe, expect, it } from 'vitest';
import { collectFromHandle } from './gameAccess';

interface FakeFile {
  kind: 'file';
  data: Uint8Array;
  getFile(): Promise<{ size: number } & Blob>;
}
interface FakeDir {
  kind: 'directory';
  children: Map<string, FakeDir | FakeFile>;
  entries(): AsyncIterableIterator<[string, FakeDir | FakeFile]>;
}

function fakeFile(text: string): FakeFile {
  const data = new TextEncoder().encode(text);
  return {
    kind: 'file',
    data,
    getFile: () => Promise.resolve(new Blob([data.buffer as ArrayBuffer]) as never),
  };
}

function fakeDir(children: Record<string, FakeDir | FakeFile>): FakeDir {
  return {
    kind: 'directory',
    children: new Map(Object.entries(children)),
    async *entries() {
      for (const entry of this.children) {
        yield entry;
      }
    },
  };
}

async function pathsOf(dir: FakeDir): Promise<string[]> {
  const entries = await collectFromHandle(dir as unknown as FileSystemDirectoryHandle);
  return entries.map((e) => e.path).sort();
}

describe('collectFromHandle', () => {
  it('walks only baseq2 when the picked root is a game folder', async () => {
    const root = fakeDir({
      'quake2.exe': fakeFile('exe'),
      baseq2: fakeDir({
        'pak0.pak': fakeFile('pak'),
        textures: fakeDir({ 'x.wal': fakeFile('wal') }),
      }),
      rogue: fakeDir({ 'pak0.pak': fakeFile('rogue pak') }),
      docs: fakeDir({ 'readme.txt': fakeFile('txt') }),
    });
    expect(await pathsOf(root)).toEqual(['baseq2/pak0.pak', 'baseq2/textures/x.wal']);
  });

  it('matches the baseq2 directory case-insensitively', async () => {
    const root = fakeDir({
      BaseQ2: fakeDir({ 'pak0.pak': fakeFile('pak') }),
      other: fakeDir({ 'x.txt': fakeFile('x') }),
    });
    expect(await pathsOf(root)).toEqual(['BaseQ2/pak0.pak']);
  });

  it('walks everything when the root has no baseq2 directory', async () => {
    const root = fakeDir({
      pics: fakeDir({ 'colormap.pcx': fakeFile('pcx') }),
      textures: fakeDir({ e2u1: fakeDir({ 'mine10_1.wal': fakeFile('wal') }) }),
    });
    expect(await pathsOf(root)).toEqual(['pics/colormap.pcx', 'textures/e2u1/mine10_1.wal']);
  });

  it('collects file bytes lazily readable through the byte source', async () => {
    const root = fakeDir({ 'x.txt': fakeFile('content') });
    const entries = await collectFromHandle(root as unknown as FileSystemDirectoryHandle);
    const bytes = await entries[0]!.source.read(0, entries[0]!.source.size);
    expect(new TextDecoder().decode(bytes)).toBe('content');
  });
});
