import { describe, expect, it } from 'vitest';
import type { ByteSource } from '@core/types/index';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { VirtualFileSystem, normalizeVfsPath } from './vfs';

function mem(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.byteLength,
    read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)),
  };
}

function fixture(name: string): ByteSource {
  return mem(new Uint8Array(readFileSync(`tests/fixtures/${name}`)));
}

function text(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

const inflate = (data: Uint8Array) => Promise.resolve(new Uint8Array(inflateRawSync(data)));

function baseInput() {
  return {
    key: 'base',
    loose: new Map([['textures/e2u1/looseonly.wal', mem(new TextEncoder().encode('loose base'))]]),
    packs: new Map([['pak0.pak', fixture('textures.pak')]]),
  };
}

function modInput() {
  return {
    key: 'mod',
    loose: new Map<string, ByteSource>(),
    packs: new Map([['pak0.pkz', fixture('modtex.pkz')]]),
  };
}

describe('VirtualFileSystem', () => {
  it('a mod texture shadows the baseq2 texture', async () => {
    const vfs = await VirtualFileSystem.open([modInput(), baseInput()], inflate);
    const hit = vfs.find('textures/e2u1/mine10_1.wal');
    expect(hit).not.toBeNull();
    expect(text(await hit!.read())).toBe('mod texture');
    expect(hit!.source).toEqual({ kind: 'pack', layer: 'mod', packFile: 'pak0.pkz' });
  });

  it('baseq2 textures resolve when the mod does not have them', async () => {
    const vfs = await VirtualFileSystem.open([modInput(), baseInput()], inflate);
    const hit = vfs.find('textures/e2u1/mine10_2.wal');
    expect(text(await hit!.read())).toBe('another base texture');
    expect(hit!.source).toEqual({ kind: 'pack', layer: 'base', packFile: 'pak0.pak' });
  });

  it('pack files beat loose files of the same game directory', async () => {
    const input = baseInput();
    input.loose.set('textures/e2u1/mine10_1.wal', mem(new TextEncoder().encode('loose shadowed')));
    const vfs = await VirtualFileSystem.open([input], inflate);
    const hit = vfs.find('textures/e2u1/mine10_1.wal');
    expect(text(await hit!.read())).toBe('base texture');
  });

  it('loose files resolve when no pack has them', async () => {
    const vfs = await VirtualFileSystem.open([baseInput()], inflate);
    const hit = vfs.find('textures/e2u1/looseonly.wal');
    expect(hit!.source.kind).toBe('loose');
    expect(text(await hit!.read())).toBe('loose base');
  });

  it('lookups are case-insensitive and accept backslashes', async () => {
    const vfs = await VirtualFileSystem.open([baseInput()], inflate);
    expect(vfs.find('Textures\\E2U1\\MINE10_1.WAL')).not.toBeNull();
    expect(normalizeVfsPath('/A\\b/C')).toBe('a/b/c');
  });

  it('a later-numbered pak shadows an earlier one', async () => {
    const input = baseInput();
    input.packs = new Map([
      ['pak0.pak', fixture('textures.pak')],
      ['pak1.pak', fixture('tiny.pak')],
    ]);
    const vfs = await VirtualFileSystem.open([input], inflate);
    // tiny.pak has test/hello.txt and pak1 is searched first
    const hit = vfs.find('test/hello.txt');
    expect(hit!.source).toEqual({ kind: 'pack', layer: 'base', packFile: 'pak1.pak' });
    expect(text(await hit!.read())).toBe('hello pak\n');
  });

  it('the texture index points shadowed textures at their winning source', async () => {
    const vfs = await VirtualFileSystem.open([modInput(), baseInput()], inflate);
    const index = vfs.textureIndex();
    expect(index.get('e2u1/mine10_1')).toEqual({
      kind: 'pack',
      layer: 'mod',
      packFile: 'pak0.pkz',
    });
    expect(index.get('e2u1/mine10_2')).toEqual({
      kind: 'pack',
      layer: 'base',
      packFile: 'pak0.pak',
    });
    expect(index.get('e2u1/looseonly')).toEqual({ kind: 'loose', layer: 'base' });
  });

  it('returns null for missing files', async () => {
    const vfs = await VirtualFileSystem.open([baseInput()], inflate);
    expect(vfs.find('textures/nope.wal')).toBeNull();
    expect(await vfs.readFile('textures/nope.wal')).toBeNull();
  });
});

describe('search order characterization (T4.1)', () => {
  /** Builds a minimal valid .pak in memory. */
  function makePak(files: Record<string, string>): ByteSource {
    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    const entries: { name: string; offset: number; length: number }[] = [];
    let offset = 12;
    const chunks: Uint8Array[] = [];
    for (const [name, content] of Object.entries(files)) {
      const data = encoder.encode(content);
      entries.push({ name, offset, length: data.byteLength });
      chunks.push(data);
      offset += data.byteLength;
    }
    const dirOfs = offset;
    const dirLen = entries.length * 64;
    const total = dirOfs + dirLen;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    out.set(encoder.encode('PACK'), 0);
    view.setInt32(4, dirOfs, true);
    view.setInt32(8, dirLen, true);
    let cursor = 12;
    for (const chunk of chunks) {
      out.set(chunk, cursor);
      cursor += chunk.byteLength;
    }
    entries.forEach((entry, i) => {
      const base = dirOfs + i * 64;
      const nameBytes = encoder.encode(entry.name);
      out.set(nameBytes.slice(0, 55), base);
      view.setInt32(base + 56, entry.offset, true);
      view.setInt32(base + 60, entry.length, true);
    });
    void parts;
    return mem(out);
  }

  it('the chain is later pak, then earlier pak, then loose files', async () => {
    const input = {
      key: 'base',
      loose: new Map([
        ['test/chain.txt', mem(new TextEncoder().encode('loose'))],
        ['test/looseonly.txt', mem(new TextEncoder().encode('loose only'))],
      ]),
      packs: new Map([
        ['pak0.pak', makePak({ 'test/chain.txt': 'pak0', 'test/pak0only.txt': 'pak0 only' })],
        ['pak1.pak', makePak({ 'test/chain.txt': 'pak1' })],
      ]),
    };
    const vfs = await VirtualFileSystem.open([input], inflate);
    expect(text(await vfs.find('test/chain.txt')!.read())).toBe('pak1');
    expect(vfs.find('test/chain.txt')!.source).toEqual({
      kind: 'pack',
      layer: 'base',
      packFile: 'pak1.pak',
    });
    expect(text(await vfs.find('test/pak0only.txt')!.read())).toBe('pak0 only');
    expect(text(await vfs.find('test/looseonly.txt')!.read())).toBe('loose only');
  });

  it('a pkz sorts alphabetically after the numbered paks and is searched first', async () => {
    const input = {
      key: 'base',
      loose: new Map<string, ByteSource>(),
      packs: new Map([
        ['pak0.pak', makePak({ 'test/chain.txt': 'pak0' })],
        ['pak9.pak', makePak({ 'test/chain.txt': 'pak9' })],
      ]),
    };
    const vfs = await VirtualFileSystem.open([input], inflate);
    expect(text(await vfs.find('test/chain.txt')!.read())).toBe('pak9');
  });
});

describe('N-layer ordering (T4.2)', () => {
  function layer(key: string, files: Record<string, string>) {
    return {
      key,
      loose: new Map(
        Object.entries(files).map(([path, content]) => [
          path,
          mem(new TextEncoder().encode(content)),
        ]),
      ),
      packs: new Map<string, ByteSource>(),
    };
  }

  it('the first input layer wins over later layers', async () => {
    const vfs = await VirtualFileSystem.open(
      [layer('top', { 'test/x.txt': 'top' }), layer('bottom', { 'test/x.txt': 'bottom' })],
      inflate,
    );
    expect(text(await vfs.find('test/x.txt')!.read())).toBe('top');
    expect(vfs.find('test/x.txt')!.source).toEqual({ kind: 'loose', layer: 'top' });
  });

  it('a user source can sit below the game folder', async () => {
    const vfs = await VirtualFileSystem.open(
      [layer('base', { 'test/x.txt': 'base' }), layer('extra', { 'test/x.txt': 'extra' })],
      inflate,
    );
    expect(text(await vfs.find('test/x.txt')!.read())).toBe('base');
    // and files unique to the lower layer still resolve
    const vfs2 = await VirtualFileSystem.open(
      [layer('base', { 'test/x.txt': 'base' }), layer('extra', { 'test/y.txt': 'extra' })],
      inflate,
    );
    expect(text(await vfs2.find('test/y.txt')!.read())).toBe('extra');
  });

  it('adding a layer below the others changes nothing above it', async () => {
    const a = layer('a', { 'test/shared.txt': 'a' });
    const b = layer('b', { 'test/shared.txt': 'b' });
    const c = layer('c', { 'test/shared.txt': 'c', 'test/conly.txt': 'c only' });
    for (const layers of [
      [a, b],
      [a, b, c],
    ]) {
      const vfs = await VirtualFileSystem.open(layers, inflate);
      expect(text(await vfs.find('test/shared.txt')!.read())).toBe('a');
    }
    const vfs = await VirtualFileSystem.open([a, b, c], inflate);
    expect(text(await vfs.find('test/conly.txt')!.read())).toBe('c only');
    // and a layer added on top shadows, as the manual order dictates
    const top = await VirtualFileSystem.open([c, a, b], inflate);
    expect(text(await top.find('test/shared.txt')!.read())).toBe('c');
  });

  it('opens without any baseq2 layer', async () => {
    const vfs = await VirtualFileSystem.open([layer('only', { 'test/x.txt': 'x' })], inflate);
    expect(text(await vfs.find('test/x.txt')!.read())).toBe('x');
  });
});
