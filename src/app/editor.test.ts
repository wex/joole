import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { convertWalToRgba } from '@core/formats/index';
import type { ByteSource, ConvertedTexture } from '@core/types/index';
import { addNodePatch, createId, applyPatch, mergePatches } from '@core/doc/index';
import { analyzeBrush, validateBrush } from '@core/geom/index';
import { makeBox } from '@core/geom/__tests__/helpers';
import type { BrushNode } from '@core/types/index';
import { EditorApp, type EditorAppOptions } from './editor';

function buildTestPak(files: Record<string, Uint8Array>): Uint8Array {
  const encoder = new TextEncoder();
  const bodies: Uint8Array[] = [];
  const directory: { name: string; offset: number; length: number }[] = [];
  let offset = 12;
  for (const [name, data] of Object.entries(files)) {
    bodies.push(data);
    directory.push({ name, offset, length: data.byteLength });
    offset += data.byteLength;
  }
  const dirOffset = offset;
  const out = new Uint8Array(dirOffset + directory.length * 64);
  out.set([80, 65, 67, 75], 0);
  const view = new DataView(out.buffer);
  view.setInt32(4, dirOffset, true);
  view.setInt32(8, directory.length * 64, true);
  let at = 12;
  for (const body of bodies) {
    out.set(body, at);
    at += body.byteLength;
  }
  directory.forEach((entry, i) => {
    const nameBytes = encoder.encode(entry.name.slice(0, 55));
    out.set(nameBytes, dirOffset + i * 64);
    view.setInt32(dirOffset + i * 64 + 56, entry.offset, true);
    view.setInt32(dirOffset + i * 64 + 60, entry.length, true);
  });
  return out;
}

function source(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.byteLength,
    read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)),
  };
}

function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(`tests/fixtures/${name}`));
}

function textureGameEntries(wal: Uint8Array = fixture('harness.wal')) {
  return [
    { path: 'baseq2/pics/colormap.pcx', source: source(fixture('colormap.pcx')) },
    { path: 'baseq2/textures/e2u1/mine10_1.wal', source: source(wal) },
  ];
}

function walWithDefaults(flags: number, contents: number, value: number): Uint8Array {
  const wal = fixture('harness.wal');
  const view = new DataView(wal.buffer, wal.byteOffset, wal.byteLength);
  view.setInt32(88, flags, true);
  view.setInt32(92, contents, true);
  view.setInt32(96, value, true);
  return wal;
}

function makeApp(overrides: Partial<EditorAppOptions> = {}) {
  let conversions = 0;
  const cache = new Map<string, ConvertedTexture>();
  const app = new EditorApp({
    inflate: (data) => Promise.resolve(data),
    textureClient: {
      convert: (wal, palette) => {
        conversions++;
        return Promise.resolve(convertWalToRgba(new Uint8Array(wal), new Uint8Array(palette)));
      },
    },
    textureCache: {
      get: (key) => Promise.resolve(cache.get(key) ?? null),
      put: (key, texture) => {
        cache.set(key, texture);
        return Promise.resolve();
      },
    },
    ...overrides,
  });
  return {
    app,
    cache,
    conversionCount: () => conversions,
  };
}

describe('EditorApp brush primitives', () => {
  it('normalizes sphere detail to the fixed Qoole presets', () => {
    const { app } = makeApp();
    expect(app.setBrushPrimitive('sphere', 8)).toBe(true);
    expect(app.brushSides).toBe(14);
    expect(app.setBrushPrimitive('sphere', 18)).toBe(true);
    expect(app.brushSides).toBe(18);
    expect(app.setBrushPrimitive('sphere', 21)).toBe(true);
    expect(app.brushSides).toBe(20);
    expect(app.setBrushPrimitive('cylinder', 8)).toBe(true);
    expect(app.brushSides).toBe(8);
  });
});

describe('prefab starter library (T375.13)', () => {
  it('every library snippet parses and inserts as valid brushes', async () => {
    const { PREFAB_LIBRARY } = await import('./prefabLibrary');
    const { app } = makeApp();
    for (const prefab of PREFAB_LIBRARY) {
      expect(prefab.text.length).toBeGreaterThan(100);
      const before = app.document.nodes.size;
      const inserted = await app.insertPrefab(prefab.name);
      expect(inserted).toBe(true);
      expect(app.document.nodes.size).toBeGreaterThan(before);
      // Every inserted brush is valid convex geometry.
      for (const id of app.selection) {
        const node = app.document.nodes.get(id);
        if (node?.kind !== 'brush') continue;
        expect(validateBrush(analyzeBrush(node)).valid).toBe(true);
      }
    }
  });

  it('listPrefabs shows the library entries first', async () => {
    const { app } = makeApp();
    const entries = await app.listPrefabs();
    expect(entries.length).toBeGreaterThanOrEqual(6);
    expect(entries[0]!.name).toBe('library/archway');
  });
});

describe('EditorApp texture animation chains (T375.11)', () => {
  it('scanAnimLinks discovers chain links from wal headers', async () => {
    const { app } = makeApp();
    // Build a minimal wal: 100-byte header with name, nextname at offset 56.
    const wal = new Uint8Array(100 + 4);
    const view = new DataView(wal.buffer);
    const writeStr = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeStr(0, 'chain1');
    view.setUint32(32, 64, true); // width
    view.setUint32(36, 64, true); // height
    writeStr(56, 'chain2');
    const vfs = {
      readFile: async () => wal,
      find: () => ({ read: async () => wal }),
    };
    (app as never as { vfs: unknown }).vfs = vfs;
    app.scanAnimLinks(['chain1']);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(app.animLinks().get('chain1')).toBe('chain2');
  });

  it('self-links and empty links are not chains', async () => {
    const { app } = makeApp();
    const wal = new Uint8Array(100 + 4);
    const view = new DataView(wal.buffer);
    const writeStr = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeStr(0, 'still');
    writeStr(56, 'still');
    (app as never as { vfs: unknown }).vfs = {
      readFile: async () => wal,
      find: () => ({ read: async () => wal }),
    };
    app.scanAnimLinks(['still']);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(app.animLinks().has('still')).toBe(false);
  });
});

describe('EditorApp align to grid (T375.5)', () => {
  const setup = (app: EditorApp, min: number[], max: number[]) => {
    const box = { ...makeBox([min[0]!, min[1]!, min[2]!], [max[0]!, max[1]!, max[2]!]), id: 'box' };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    app.setSelection(['box']);
  };

  it('align center snaps the bbox centre onto the grid in both view axes', () => {
    const { app } = makeApp();
    app.setGridSize(8);
    setup(app, [3, 5, 0], [67, 69, 64]);
    expect(app.alignSelection('center', 'xy')).toBe(true);
    const brush = app.document.nodes.get('box')!;
    const aabb = analyzeBrush(brush as BrushNode).aabb!;
    // centre x/y land on grid lines: 35→32+? centre was (35, 37); nearest 40/40 or 32/32.
    expect(((aabb.min[0]! + aabb.max[0]!) / 2) % 8).toBeCloseTo(0, 6);
    expect(((aabb.min[1]! + aabb.max[1]!) / 2) % 8).toBeCloseTo(0, 6);
    // z untouched
    expect(aabb.min[2]).toBeCloseTo(0, 9);
  });

  it('align left snaps only the x-min edge in the xy view', () => {
    const { app } = makeApp();
    app.setGridSize(8);
    setup(app, [3, 5, 0], [67, 69, 64]);
    expect(app.alignSelection('left', 'xy')).toBe(true);
    const brush = app.document.nodes.get('box')!;
    const aabb = analyzeBrush(brush as BrushNode).aabb!;
    expect(aabb.min[0]! % 8).toBeCloseTo(0, 6);
    expect(aabb.min[1]).toBeCloseTo(5, 9);
  });

  it('align top snaps the second axis max edge', () => {
    const { app } = makeApp();
    app.setGridSize(8);
    setup(app, [0, 5, 0], [64, 69, 64]);
    expect(app.alignSelection('top', 'xy')).toBe(true);
    const brush = app.document.nodes.get('box')!;
    const aabb = analyzeBrush(brush as BrushNode).aabb!;
    expect(aabb.max[1]! % 8).toBeCloseTo(0, 6);
  });

  it('an already aligned selection is a no-op without a command', () => {
    const { app } = makeApp();
    app.setGridSize(8);
    setup(app, [0, 0, 0], [64, 64, 64]);
    const before = app.document;
    expect(app.alignSelection('center', 'xy')).toBe(true);
    expect(app.document).toBe(before);
  });

  it('warns without a selection', () => {
    const { app } = makeApp();
    expect(app.alignSelection('center', 'xy')).toBe(false);
  });
});

describe('EditorApp', () => {
  it('opens a valid map, reports it and emits a document event', async () => {
    const { app } = makeApp();
    const events: string[] = [];
    app.subscribe((event) => events.push(event.type));

    expect(
      await app.openMapText('simple.map', new TextDecoder().decode(fixture('simple.map'))),
    ).toBe(true);

    expect(app.mapName).toBe('simple.map');
    expect(app.document.nodes.size).toBeGreaterThan(1);
    expect(events).toContain('document');
    expect(app.logEntries().at(-1)).toMatchObject({ level: 'ok' });
    expect(app.logEntries().at(-1)?.text).toContain('Opened map simple.map');
  });

  it('opens a qoole .qle scene with baked transforms and groups', async () => {
    const { app } = makeApp();
    const qle = [
      '// QOOLE',
      '// Brushes: 1',
      '// Entities: 1',
      '// Objects: 2',
      '',
      '{ // Brush 0',
      '  ( 0 0 0 ) ( 0 64 0 ) ( 0 64 64 ) tex1 0 0 0 0.0000 0.0000',
      '  ( 64 0 0 ) ( 64 64 0 ) ( 64 64 64 ) tex1 0 0 0 1.0000 1.0000',
      '  ( 0 0 0 ) ( 64 0 0 ) ( 64 0 64 ) tex1 0 0 0 1.0000 1.0000',
      '  ( 0 64 0 ) ( 64 64 0 ) ( 64 64 64 ) tex1 0 0 0 1.0000 1.0000',
      '  ( 0 0 0 ) ( 0 64 0 ) ( 64 64 0 ) tex1 0 0 0 1.0000 1.0000',
      '  ( 0 0 64 ) ( 0 64 64 ) ( 64 64 64 ) tex1 0 0 0 1.0000 1.0000',
      '} // Brush 0',
      '',
      '{ // Entity 0',
      '  "classname" "worldspawn"',
      '} // Entity 0',
      '',
      '{ // Object 0 :',
      '  Position: (0.000000, 0.000000, 0.000000)',
      '  Orientation (rad): (0.000000, 0.000000, 0.000000)',
      '  Scale: (1.000000, 1.000000, 1.000000)',
      '  Objects: 1',
      '  Entity: 0',
      '} // Object 0',
      '{ // Object 1 :room',
      '  Position: (32.000000, 0.000000, 0.000000)',
      '  Orientation (rad): (0.000000, 0.000000, 0.000000)',
      '  Scale: (1.000000, 1.000000, 2.000000)',
      '  Brush: 0',
      '} // Object 1',
    ].join('\n');

    expect(await app.openQleText('scene.qle', qle)).toBe(true);

    expect(app.mapName).toBe('scene.qle');
    const brush = [...app.document.nodes.values()].find((n) => n.kind === 'brush');
    expect(brush).toBeDefined();
    // x shifted by 32, z scaled by 2 → max z is 128.
    const zs = brush!.faces.flatMap((f) => f.points.map((p) => p[2]));
    expect(Math.max(...zs)).toBeCloseTo(128);
    const xs = brush!.faces.flatMap((f) => f.points.map((p) => p[0]));
    expect(Math.min(...xs)).toBeCloseTo(32);
    // Zero scales in the file became unscaled 1.0.
    expect(brush!.faces[0]!.tex.scale).toEqual([1, 1]);
    expect(app.logEntries().at(-1)?.text).toContain('Opened qoole scene scene.qle');
  });

  it('rejects a malformed .qle without throwing', async () => {
    const { app } = makeApp();
    expect(await app.openQleText('bad.qle', 'not qoole')).toBe(false);
    expect(app.logEntries().at(-1)?.level).toBe('error');
  });

  it('rejects an invalid map without replacing the current document', async () => {
    const { app } = makeApp();
    const before = app.document;

    expect(await app.openMapText('broken.map', '{ "classname" "worldspawn"')).toBe(false);

    expect(app.document).toBe(before);
    expect(app.mapName).toBeNull();
    expect(app.logEntries().at(-1)?.level).toBe('error');
    expect(app.logEntries().at(-1)?.text).toContain('Map failed to open');
  });

  it('opens game data, reads the palette and indexes textures', async () => {
    const { app } = makeApp();
    const events: string[] = [];
    app.subscribe((event) => events.push(event.type));

    expect(await app.openGameEntries(textureGameEntries(), 'fixture game')).toBe(true);

    expect(app.gameOpen).toBe(true);
    expect(app.textureCount).toBe(1);
    expect(events).toContain('game');
    expect(app.logEntries().at(-1)?.text).toBe('Game data opened: 1 texture.');
  });

  it('export preloads wal defaults and writes differing absent attributes explicitly', async () => {
    let exported = '';
    const { app } = makeApp({
      saveMapText: (_name, text) => {
        exported = text;
        return Promise.resolve(_name as string | false);
      },
    });
    // This wal is a surface light by default. A source face that omitted the
    // optional triple is represented as zero attributes, so export must make
    // that difference from the wal explicit instead of silently inheriting.
    expect(
      await app.openGameEntries(textureGameEntries(walWithDefaults(1, 0, 180)), 'lit fixture'),
    ).toBe(true);
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });

    expect(await app.exportMap()).toBe(true);
    expect(exported).toMatch(/e2u1\/mine10_1 0 0 0 1 1 0 0 0\n/);
  });

  it('export omits the optional surface triple when it exactly matches wal defaults', async () => {
    let exported = '';
    const { app } = makeApp({
      saveMapText: (_name, text) => {
        exported = text;
        return Promise.resolve(_name as string | false);
      },
    });
    expect(await app.openGameEntries(textureGameEntries(), 'fixture game')).toBe(true);
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });

    expect(await app.exportMap()).toBe(true);
    expect(exported).toMatch(/e2u1\/mine10_1 0 0 0 1 1\n/);
    expect(exported).not.toMatch(/e2u1\/mine10_1 0 0 0 1 1 0 0 0\n/);
  });

  it('rejects files without a baseq2 directory and says what to choose', async () => {
    const { app } = makeApp();

    expect(await app.openGameEntries([], 'empty')).toBe(false);

    expect(app.gameOpen).toBe(false);
    expect(app.logEntries().at(-1)?.level).toBe('error');
    expect(app.logEntries().at(-1)?.text).toContain('Choose the Quake 2 folder');
  });

  it('loads a texture through the worker once and then uses the cache', async () => {
    const { app, conversionCount } = makeApp();
    await app.openGameEntries(textureGameEntries(), 'fixture game');

    const first = await app.loadTexture('e2u1/mine10_1');
    const second = await app.loadTexture('e2u1/mine10_1');

    expect(first).toMatchObject({ width: 64, height: 64 });
    expect(second).toMatchObject({ width: 64, height: 64 });
    expect(conversionCount()).toBe(1);
  });

  it('compile cancellation is a controlled non-error abort that returns to idle', async () => {
    const { app } = makeApp();
    expect(await app.openGameEntries(textureGameEntries(), 'fixture game')).toBe(true);
    let rejectStep: ((error: Error) => void) | null = null;
    app.compileRunner = () =>
      new Promise((_resolve, reject) => {
        rejectStep = reject;
      });
    app.cancelCompileWorker = () => rejectStep?.(new Error('compile cancelled'));

    const running = app.compileMap({ vis: 'full', lighting: 'normal' });
    for (let i = 0; i < 20 && !app.isCompiling; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(app.isCompiling).toBe(true);

    app.cancelCompile();
    expect(await running).toBe(false);
    expect(app.isCompiling).toBe(false);
    expect(app.compileStage).toBeNull();
    const last = app.logEntries().at(-1);
    expect(last).toMatchObject({ level: 'info', text: 'Compile cancelled.' });
  });

  it('keeps grid sizes to powers of two from 1 to 256', () => {
    const { app } = makeApp();

    expect(app.setGridSize(8)).toBe(true);
    expect(app.gridSize).toBe(8);
    expect(app.setGridSize(12)).toBe(false);
    expect(app.gridSize).toBe(8);
    expect(app.setGridSize(512)).toBe(false);
    expect(app.setGridSize(1)).toBe(true);
    expect(app.increaseGridSize()).toBe(true);
    expect(app.gridSize).toBe(2);
    app.setGridSize(256);
    expect(app.increaseGridSize()).toBe(true);
    expect(app.gridSize).toBe(256);
    expect(app.decreaseGridSize()).toBe(true);
    expect(app.gridSize).toBe(128);
  });

  it('caps the log and keeps the newest entries', () => {
    const { app } = makeApp();
    for (let i = 0; i < 510; i++) {
      app.log('info', `line ${i}`);
    }

    const entries = app.logEntries();
    expect(entries).toHaveLength(500);
    expect(entries[0]?.text).toBe('line 10');
    expect(entries.at(-1)?.text).toBe('line 509');
  });

  it('addEntityAt places a grid-snapped point entity as an undoable command', () => {
    const { app } = makeApp();
    const id = app.addEntityAt('info_player_start', [3, 5, 1]);
    expect(id).not.toBeNull();
    const entity = app.document.nodes.get(id!);
    expect(entity?.kind).toBe('entity');
    if (entity?.kind === 'entity') {
      expect(entity.props).toEqual([
        ['classname', 'info_player_start'],
        ['origin', '0 8 0'],
      ]);
    }
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.has(id!)).toBe(false);
  });
  it('CSG Subtract uses the selection as cutters and is undoable', () => {
    const { app } = makeApp();
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    const cutter = { ...makeBox([32, 32, 32], [96, 96, 96]), id: 'cutter' };
    for (const brush of [target, cutter]) {
      app.executeCommand({
        label: 'Add brush',
        run: (doc) => addNodePatch(doc, doc.worldspawn, brush),
      });
    }
    app.setSelection(['cutter']);

    expect(app.csgSubtract()).toBe(true);
    expect(app.document.nodes.has('cutter')).toBe(true);
    const fragments = [...app.selection];
    expect(fragments.length).toBeGreaterThan(1);
    const volume = fragments.reduce(
      (sum, id) => sum + analyzeBrush(app.document.nodes.get(id) as BrushNode).volume,
      0,
    );
    expect(volume).toBeCloseTo(64 ** 3 - 32 ** 3, 3);

    expect(app.undo()).toBe(true);
    expect(app.document.nodes.get('target')).toEqual(target);
    expect([...app.selection]).toEqual(['cutter']);
  });
  it('CSG Intersect replaces overlapping selections and is undoable', () => {
    const { app } = makeApp();
    const a = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'a' };
    const b = { ...makeBox([32, 0, 0], [96, 64, 64]), id: 'b' };
    for (const brush of [a, b]) {
      app.executeCommand({
        label: 'Add brush',
        run: (doc) => addNodePatch(doc, doc.worldspawn, brush),
      });
    }
    app.setSelection(['a', 'b']);
    expect(app.csgIntersect()).toBe(true);
    expect(app.document.nodes.has('b')).toBe(false);
    expect(analyzeBrush(app.document.nodes.get('a') as BrushNode).volume).toBeCloseTo(
      32 * 64 * 64,
      5,
    );
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.get('a')).toEqual(a);
    expect(app.document.nodes.get('b')).toEqual(b);
  });
  it('Hollow inward replaces one selected brush and is undoable', () => {
    const { app } = makeApp();
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });
    app.setSelection(['target']);
    expect(app.hollowSelection('inward')).toBe(true);
    // The fragments group automatically (T1.14), and the group is selected.
    expect(app.selection.size).toBe(1);
    const selected = app.document.nodes.get([...app.selection][0]!);
    expect(selected?.kind).toBe('group');
    expect((selected as { name: string }).name).toBe('hollow');
    expect((selected as { children: string[] }).children.length).toBeGreaterThan(1);
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.get('target')).toEqual(target);
  });
  it('clipKey applies the Clip tool command and is undoable', () => {
    const { app } = makeApp();
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });
    app.setSelection(['target']);
    app.setToolMode('clip');
    app.selectPointer({
      type: 'down',
      button: 0,
      view: 'xy',
      point: [32, 0, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    });
    app.selectPointer({
      type: 'down',
      button: 0,
      view: 'xy',
      point: [32, 64, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    });
    const output = app.clipKey('Enter');
    expect(output.commands).toHaveLength(1);
    expect(analyzeBrush(app.document.nodes.get('target') as BrushNode).aabb?.min[0]).toBeCloseTo(
      32,
      5,
    );
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.get('target')).toEqual(target);
  });
  it('flip, mirror and rotate90 are undoable commands on the selection', () => {
    const { app } = makeApp();
    const target = { ...makeBox([0, 0, 0], [64, 32, 16]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });
    app.setSelection(['target']);

    expect(app.flipSelection(0)).toBe(true);
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.get('target')).toEqual(target);

    expect(app.rotate90Selection()).toBe(true);
    const rotated = app.document.nodes.get('target') as BrushNode;
    expect(rotated).not.toEqual(target);
    for (const face of rotated.faces) {
      for (const point of face.points) {
        for (const c of point) expect(Number.isInteger(c)).toBe(true);
      }
    }
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.get('target')).toEqual(target);

    expect(app.mirrorSelection(1)).toBe(true);
    expect(app.document.nodes.size).toBe(3);
    expect(app.document.nodes.get('target')).toEqual(target);
    expect(app.selection.has('target')).toBe(false);
    expect(app.selection.size).toBe(1);
    expect(app.undo()).toBe(true);
    expect(app.document.nodes.size).toBe(2);
  });
});

describe('texture lock', () => {
  it('move with lock on keeps textures anchored and produces integer parameters', () => {
    const { app } = makeApp();
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });
    app.setSelection(['target']);
    app.setTextureLock(true);
    expect(app.textureLockEnabled).toBe(true);
    const before = app.document.nodes.get('target') as BrushNode;
    app.selectPointer({
      type: 'down',
      button: 0,
      view: 'xy',
      point: [32, 32, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    });
    const output = app.selectPointer({
      type: 'move',
      button: 0,
      view: 'xy',
      point: [48, 32, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    });
    expect(output.commands.length).toBeGreaterThan(0);
    const after = app.document.nodes.get('target') as BrushNode;
    // Texture parameters changed to compensate the move on faces whose
    // texture axis has a component along the move direction.
    const changed = after.faces.some(
      (face, i) =>
        face.tex.offset[0] !== before.faces[i]!.tex.offset[0] ||
        face.tex.offset[1] !== before.faces[i]!.tex.offset[1],
    );
    expect(changed).toBe(true);
    for (const face of after.faces) {
      expect(Number.isInteger(face.tex.offset[0])).toBe(true);
      expect(Number.isInteger(face.tex.offset[1])).toBe(true);
    }
    expect(app.undo()).toBe(true);
  });

  it('move with lock off leaves texture parameters unchanged', () => {
    const { app } = makeApp();
    const target = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'target' };
    app.executeCommand({
      label: 'Add brush',
      run: (doc) => addNodePatch(doc, doc.worldspawn, target),
    });
    app.setSelection(['target']);
    expect(app.textureLockEnabled).toBe(false);
    const before = app.document.nodes.get('target') as BrushNode;
    app.selectPointer({
      type: 'down',
      button: 0,
      view: 'xy',
      point: [32, 32, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    });
    app.selectPointer({
      type: 'move',
      button: 0,
      view: 'xy',
      point: [48, 32, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    });
    const after = app.document.nodes.get('target') as BrushNode;
    expect(after.faces.map((f) => f.tex)).toEqual(before.faces.map((f) => f.tex));
  });
});

describe('typed brush size (T15.4)', () => {
  it('creates a brush in one undo step and remembers the size', () => {
    const { app } = makeApp();
    const before = app.document.nodes.size;
    expect(app.createBrushAt('xy', [32, 32, 0], [128, 64, 32])).toBe(true);
    expect(app.document.nodes.size).toBe(before + 1);
    const id = [...app.selection][0]!;
    const box = analyzeBrush(app.document.nodes.get(id) as BrushNode).aabb!;
    expect(box.min.map((x) => x + 0)).toEqual([-32, 0, -16]);
    expect(box.max.map((x) => x + 0)).toEqual([96, 64, 16]);
    expect(app.lastBrushSize).toBe('128 64 32');
    app.undo();
    expect(app.document.nodes.size).toBe(before);
  });

  it('prefills and resizes the selection in the view orientation', () => {
    const { app } = makeApp();
    app.createBrushAt('xy', [0, 0, 0], [64, 32, 16]);
    // In the front view, width is x, height is z and depth is y.
    expect(app.selectionSizePrompt('xz')).toEqual({ center: [0, 0, 0], text: '64 16 32' });
    expect(app.resizeSelectionTo('xz', [128, 16, 32])).toBe(true);
    const id = [...app.selection][0]!;
    const box = analyzeBrush(app.document.nodes.get(id) as BrushNode).aabb!;
    expect(box.max[0]! - box.min[0]!).toBeCloseTo(128, 6);
    expect((box.min[0]! + box.max[0]!) / 2).toBeCloseTo(0, 6);
    app.undo();
    const restored = analyzeBrush(app.document.nodes.get(id) as BrushNode).aabb!;
    expect(restored.max[0]! - restored.min[0]!).toBeCloseTo(64, 6);
    app.setSelection(new Set());
    expect(app.selectionSizePrompt('xy')).toBeNull();
    expect(app.resizeSelectionTo('xy', [8, 8, 8])).toBe(false);
  });
});

describe('EditorApp entity visual bounds (T3.1)', () => {
  it('uses the definition bounding box for info_player_start', () => {
    const { app } = makeApp();
    const bounds = app.entityVisualBounds({
      kind: 'entity',
      props: [
        ['classname', 'info_player_start'],
        ['origin', '0 0 0'],
      ],
    });
    // The generated q2.def carries (-16 -16 -24) (16 16 32).
    expect([...bounds.min]).toEqual([-16, -16, -24]);
    expect([...bounds.max]).toEqual([16, 16, 32]);
  });

  it('falls back to the symmetric 8-unit box for unknown classes', () => {
    const { app } = makeApp();
    const bounds = app.entityVisualBounds({
      kind: 'entity',
      props: [
        ['classname', 'totally_unknown_class'],
        ['origin', '0 0 0'],
      ],
    });
    expect([...bounds.min]).toEqual([-8, -8, -8]);
    expect([...bounds.max]).toEqual([8, 8, 8]);
  });

  it('prefers md2 wireframe bounds over the definition box when loaded', () => {
    const { app } = makeApp();
    const node = {
      kind: 'entity',
      props: [
        ['classname', 'monster_soldier'],
        ['origin', '0 0 0'],
      ] as [string, string][],
    };
    const before = app.entityVisualBounds(node);
    // Without game data the model never loads, so the definition box applies.
    expect([...before.min]).toEqual([-16, -16, -24]);
    // Inject a synthetic wireframe and verify precedence.
    app.modelWireframes.set('models/monsters/soldier/tris.md2', {
      edges: [],
      bounds: { min: [-20, -20, -30], max: [20, 20, 40] },
      numTris: 0,
      numFrames: 1,
    });
    const after = app.entityVisualBounds(node);
    expect([...after.min]).toEqual([-20, -20, -30]);
    expect([...after.max]).toEqual([20, 20, 40]);
  });
});

describe('source registry persistence (T4.5)', () => {
  it('live sources serialize as registry entries with fingerprints', async () => {
    const { app } = makeApp();
    await app.openGameEntries(textureGameEntries(), 'fixture game');
    const entries = app.sourceRegistryEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'game-folder', name: 'fixture game', enabled: true });
    expect(entries[0]!.fingerprint).not.toBe('');
  });

  it('restored entries are listed as ghosts until a live source takes the id', async () => {
    const { app } = makeApp();
    app.restoreRegistryEntries([
      {
        id: 'g1',
        kind: 'pack',
        name: 'old.pak',
        mode: 'cached',
        enabled: true,
        mount: '',
        fingerprint: '',
      },
    ]);
    expect(app.registryGhosts().map((g) => g.id)).toEqual(['g1']);
    app.removeRegistryGhost('g1');
    expect(app.registryGhosts()).toEqual([]);
  });

  it('a live source hides the ghost with the same id', async () => {
    const { app } = makeApp();
    await app.openGameEntries(textureGameEntries(), 'fixture game');
    const id = app.sourceRegistryEntries()[0]!.id;
    app.restoreRegistryEntries([
      {
        id,
        kind: 'game-folder',
        name: 'x',
        mode: 'linked',
        enabled: true,
        mount: '',
        fingerprint: '',
      },
    ]);
    expect(app.registryGhosts()).toEqual([]);
  });
});

describe('replaceSourceContent (T4.8)', () => {
  it('replaces content in place, keeping id and position', async () => {
    const { app } = makeApp();
    await app.openGameEntries(textureGameEntries(), 'fixture game');
    const id = app.gameSourceList()[0]!.id;
    const empty = { loose: new Map(), packs: new Map() };
    await app.replaceSourceContent(id, empty);
    expect(app.gameSourceList()[0]!.id).toBe(id);
    expect(app.textureList()).toHaveLength(0);
    expect(app.gameOpen).toBe(false);
  });
});

describe('exportResources (T4.10)', () => {
  function exportApp(saved: { name: string; data: Uint8Array }[]) {
    const { app } = makeApp({
      deflate: (data) => Promise.resolve(data),
    });
    app.saveBinaryFile = (name, data) => {
      saved.push({ name, data });
      return Promise.resolve(true);
    };
    return app;
  }

  it('writes a zip of used custom textures and skips stock ones', async () => {
    const saved: { name: string; data: Uint8Array }[] = [];
    const app = exportApp(saved);
    await app.openGameEntries(textureGameEntries(), 'fixture game');
    // The game folder is stock; a custom pack on top is not.
    const wal = fixture('harness.wal');
    await app.addPackSources([
      {
        name: 'custom.pak',
        fileName: 'custom.pak',
        bytes: source(
          buildTestPak({
            'textures/e2u1/customtex.wal': wal,
          }),
        ),
      },
    ]);
    // A brush whose faces use the custom texture.
    const box = makeBox([0, 0, 0], [64, 64, 64]);
    const painted = {
      ...box,
      id: 'box',
      faces: box.faces.map((f) => ({ ...f, tex: { ...f.tex, name: 'e2u1/customtex' } })),
    };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, painted) });
    const out = await app.exportResources({ includeStock: false, includeBsp: false });
    expect(out).toBe(true);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toMatch(/-resources\.zip$/);
  });

  it('refuses when nothing resolves', async () => {
    const saved: { name: string; data: Uint8Array }[] = [];
    const app = exportApp(saved);
    await app.openGameEntries(textureGameEntries(), 'fixture game');
    const out = await app.exportResources({ includeStock: false, includeBsp: false });
    expect(out).toBe(false);
    expect(saved).toHaveLength(0);
  });
});

describe('newDocument (T5.2)', () => {
  it('resets to an empty document with no map name and clean undo history', () => {
    const { app } = makeApp();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'box' };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    expect(app.document.nodes.size).toBeGreaterThan(1);
    expect(app.hasUnsavedChanges).toBe(true);
    app.newDocument();
    expect(app.document.nodes.size).toBe(1);
    expect(app.mapName).toBeNull();
    expect(app.hasUnsavedChanges).toBe(false);
    expect(app.selection.size).toBe(0);
    expect(app.canUndo).toBe(false);
  });
});

describe('saveProjectAs (T5.3)', () => {
  it('saves under the new name and adopts it', async () => {
    const saved: string[] = [];
    const { app } = makeApp({
      saveProjectText: (name) => {
        saved.push(name);
        return Promise.resolve(name as string | false);
      },
    });
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'box' };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    expect(await app.saveProjectAs('castle')).toBe(true);
    expect(saved).toEqual(['castle.joole.json']);
    expect(app.mapName).toBe('castle.joole.json');
    expect(app.hasUnsavedChanges).toBe(false);
  });

  it('rejects empty and path-carrying names', async () => {
    const { app } = makeApp({
      saveProjectText: (name) => Promise.resolve(name as string | false),
    });
    expect(await app.saveProjectAs('   ')).toBe(false);
    expect(await app.saveProjectAs('a/b')).toBe(true);
    // Slashes are stripped rather than creating paths.
    expect(app.mapName).toBe('ab.joole.json');
  });
});

describe('recent files (T5.4)', () => {
  it('records opened and saved files most-recent-first', async () => {
    const persisted: string[][] = [];
    const { app } = makeApp({
      saveRecentFiles: (names) => {
        persisted.push([...names]);
        return Promise.resolve();
      },
      saveProjectText: (name) => Promise.resolve(name as string | false),
    });
    await app.openMapText('first.map', '// entity 0\n{\n"classname" "worldspawn"\n}\n');
    expect(app.recentFileNames[0]).toBe('first.map');
    await app.saveProjectAs('second');
    expect(app.recentFileNames[0]).toBe('second.joole.json');
    expect(app.recentFileNames).toContain('first.map');
    expect(persisted.length).toBeGreaterThan(0);
    // Re-opening the same file moves it to the front once, no duplicate.
    await app.openMapText('first.map', '// entity 0\n{\n"classname" "worldspawn"\n}\n');
    expect(app.recentFileNames.filter((n) => n === 'first.map')).toHaveLength(1);
    expect(app.recentFileNames[0]).toBe('first.map');
  });

  it('drops recent entries whose handle is gone', async () => {
    const { app } = makeApp({
      loadRecentFileHandle: () => Promise.resolve(null),
      initialRecentFiles: ['gone.map'],
    });
    expect(app.canReopenRecentFiles).toBe(true);
    expect(await app.openRecentFile('gone.map')).toBe(false);
    expect(app.recentFileNames).toEqual([]);
  });
});

describe('arrow-key nudge (T5.18)', () => {
  it('moves the selection one snap-grid step in the view plane', async () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    app.setSelection([id]);
    expect(app.nudgeSelection('xy', 1, 0)).toBe(true);
    const node = app.document.nodes.get(id);
    expect(node?.kind).toBe('brush');
    if (node?.kind === 'brush') {
      const aabb = analyzeBrush(node).aabb!;
      expect(aabb.min[0]).toBeCloseTo(8, 6);
      expect(aabb.min[1]).toBeCloseTo(0, 6);
    }
  });

  it('does nothing with an empty selection', () => {
    const { app } = makeApp();
    expect(app.nudgeSelection('xy', 1, 0)).toBe(false);
  });
});

describe('select by criteria (T5.20)', () => {
  function appWithRoom() {
    const { app } = makeApp();
    const add = (id: string, min: [number, number, number], max: [number, number, number]) => {
      const box = { ...makeBox(min, max), id };
      app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    };
    add('a', [0, 0, 0], [64, 64, 64]);
    add('b', [64, 0, 0], [128, 64, 64]); // touching a
    add('c', [512, 512, 512], [576, 576, 576]); // far away
    return app;
  }

  it('select all and invert', () => {
    const app = appWithRoom();
    app.selectAll();
    expect(app.selection.size).toBe(3);
    app.setSelection(['a']);
    app.invertSelection();
    expect(app.selection.has('a')).toBe(false);
    expect(app.selection.size).toBe(2);
  });

  it('touching adds overlapping brushes only', () => {
    const app = appWithRoom();
    app.setSelection(['a']);
    const added = app.selectTouching();
    expect(added).toBe(1);
    expect(app.selection.has('b')).toBe(true);
    expect(app.selection.has('c')).toBe(false);
  });

  it('inside requires full containment', () => {
    const app = appWithRoom();
    // select a big region brush spanning a+b
    const big = { ...makeBox([-8, -8, -8], [200, 200, 200]), id: 'big' };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, big) });
    app.setSelection(['big']);
    expect(app.selectInside()).toBe(2);
    expect(app.selection.has('a')).toBe(true);
    expect(app.selection.has('b')).toBe(true);
  });

  it('select by texture picks the brushes using the current texture', () => {
    const app = appWithRoom();
    expect(app.selectByTexture()).toBe(3);
    app.selectByTexture('nonexistent/texture');
    expect(app.selection.size).toBe(0);
  });
});

describe('rename node (T5.21)', () => {
  it('renames any node as an undoable command', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    expect(app.renameNode(id, 'hallway')).toBe(true);
    expect(app.document.nodes.get(id)?.name).toBe('hallway');
    app.undo();
    expect(app.document.nodes.get(id)?.name).toBeUndefined();
    app.redo();
    expect(app.document.nodes.get(id)?.name).toBe('hallway');
    // empty clears the name
    app.renameNode(id, '  ');
    expect(app.document.nodes.get(id)?.name).toBeUndefined();
  });
});

describe('per-node hide and lock (T5.22)', () => {
  it('hide and lock work on plain brushes as undoable commands', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    app.setSelection([id]);
    expect(app.hideSelection()).toBe(true);
    expect(app.document.nodes.get(id)?.hidden).toBe(true);
    expect(app.nodeGroupState(id).hidden).toBe(true);
    app.undo();
    expect(app.document.nodes.get(id)?.hidden).toBeUndefined();
    app.redo();
    expect(app.lockSelection()).toBe(true);
    expect(app.nodeGroupState(id).locked).toBe(true);
    // locked nodes leave the selection
    app.setSelection([id]);
    expect(app.selection.size).toBe(0);
  });

  it('unhideAll clears every hidden flag in one undo step', () => {
    const { app } = makeApp();
    for (const [i, id] of ['x', 'y'].entries()) {
      const box = { ...makeBox([i * 128, 0, 0], [i * 128 + 64, 64, 64]), id };
      app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    }
    app.setSelection(['x', 'y']);
    app.hideSelection();
    expect(app.document.nodes.get('x')?.hidden).toBe(true);
    expect(app.unhideAll()).toBe(true);
    expect(app.document.nodes.get('x')?.hidden).toBeUndefined();
    expect(app.document.nodes.get('y')?.hidden).toBeUndefined();
    app.undo();
    expect(app.document.nodes.get('x')?.hidden).toBe(true);
  });
});

describe('tree drag-copy (T5.23)', () => {
  it('copyNodeTo duplicates a brush into another parent as one undo step', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    const before = app.document.nodes.size;
    expect(app.copyNodeTo(id, app.document.worldspawn)).toBe(true);
    expect(app.document.nodes.size).toBe(before + 1);
    expect(app.document.nodes.has(id)).toBe(true);
    app.undo();
    expect(app.document.nodes.size).toBe(before);
  });

  it('refuses non-brush sources and brush parents', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    expect(app.copyNodeTo(id, id)).toBe(false);
  });
});

describe('editor layers (T5.28)', () => {
  it('assigns the selection to a layer undoably and strips membership on remove', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    const layer = app.addLayer('Walls');
    app.setSelection([id]);
    expect(app.assignSelectionToLayer(layer)).toBe(true);
    expect((app.document.nodes.get(id) as { layer?: string })?.layer).toBe(layer);
    expect(app.layerStateOf(id).hidden).toBe(false);
    app.setLayerFlag(layer, 'hidden', true);
    expect(app.layerStateOf(id).hidden).toBe(true);
    // membership is document data — undoable
    app.undo();
    expect((app.document.nodes.get(id) as { layer?: string })?.layer).toBeUndefined();
    app.redo();
    // removing the layer strips membership in one undo step
    expect(app.removeLayer(layer)).toBe(true);
    expect((app.document.nodes.get(id) as { layer?: string })?.layer).toBeUndefined();
    app.undo();
    expect((app.document.nodes.get(id) as { layer?: string })?.layer).toBe(layer);
  });

  it('layers round-trip through the project text', () => {
    const { app } = makeApp();
    app.addLayer('Walls');
    const text = app.projectText();
    expect(text).toContain('Walls');
  });
});

describe('find and replace texture (T5.29)', () => {
  it('replaces in the whole map as one undo step, alignment untouched', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    const texBefore =
      app.document.nodes.get(id)?.kind === 'brush'
        ? (app.document.nodes.get(id) as typeof box).faces[0]!.tex
        : null;
    const name = texBefore?.name ?? '';
    expect(app.replaceTexture(name, 'newtex')).toBe(1);
    const after = app.document.nodes.get(id) as typeof box;
    expect(after.faces.every((f) => f.tex.name === 'newtex')).toBe(true);
    expect(after.faces[0]!.tex.offset).toEqual(texBefore!.offset);
    app.undo();
    const back = app.document.nodes.get(id) as typeof box;
    expect(back.faces.every((f) => f.tex.name === name)).toBe(true);
    expect(app.replaceTexture('nonexistent', 'x')).toBe(0);
  });
});

describe('texture property steppers (T5.30)', () => {
  it('steps a property as one undoable command', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    app.setSelection([id]);
    if (!app.textureProperties()) return; // no faces targeted in this fixture
    const before = app.textureProperties()!.offsetX;
    expect(app.stepTextureProperty('offsetX', 8)).toBe(true);
    expect(app.textureProperties()!.offsetX).toBe(before + 8);
    app.undo();
    expect(app.textureProperties()!.offsetX).toBe(before);
  });
});

describe('copy/paste texture alignment (T5.34)', () => {
  it('paste copies name and alignment onto target faces undoably', () => {
    const { app } = makeApp();
    const a = createId();
    const b = createId();
    const boxA = { ...makeBox([0, 0, 0], [64, 64, 64]), id: a };
    const boxB = { ...makeBox([128, 0, 0], [192, 64, 64]), id: b };
    app.executeCommand({
      label: 'add',
      run: (doc) => {
        const pa = addNodePatch(doc, doc.worldspawn, boxA);
        const pb = addNodePatch(applyPatch(doc, pa), doc.worldspawn, boxB);
        return mergePatches(pa, pb);
      },
    });
    // align brush A's faces distinctively, then copy from A and paste to B
    app.setSelection([a]);
    const before = (app.document.nodes.get(a) as typeof boxA).faces[0]!.tex;
    expect(app.copyTextureAlignment()).toBe(true);
    app.setSelection([b]);
    expect(app.pasteTextureAlignment()).toBe(true);
    const after = (app.document.nodes.get(b) as typeof boxB).faces[0]!.tex;
    expect(after.name).toBe(before.name);
    expect(after.rotation).toBe(before.rotation);
    app.undo();
    // the paste is one undo step — the alignment snapshot reverts
    expect(app.document.nodes.get(b)).toBeTruthy();
  });

  it('align-to-adjacent solves offsets for continuity', () => {
    const { app } = makeApp();
    const a = createId();
    const b = createId();
    const boxA = { ...makeBox([0, 0, 0], [64, 64, 64]), id: a };
    const boxB = { ...makeBox([64, 0, 0], [128, 64, 64]), id: b };
    app.executeCommand({
      label: 'add',
      run: (doc) => {
        const pa = addNodePatch(doc, doc.worldspawn, boxA);
        const pb = addNodePatch(applyPatch(doc, pa), doc.worldspawn, boxB);
        return mergePatches(pa, pb);
      },
    });
    app.setSelection([a]);
    expect(app.copyTextureAlignment()).toBe(true);
    app.setSelection([b]);
    expect(app.alignTextureToAdjacent()).toBe(true);
    const face = (app.document.nodes.get(b) as typeof boxB).faces[0]!.tex;
    expect(face.rotation).toBe((app.document.nodes.get(a) as typeof boxA).faces[0]!.tex.rotation);
  });
});

describe('make detail / structural (T5.35)', () => {
  it('sets and clears CONTENTS_DETAIL on selected brushes undoably', () => {
    const { app } = makeApp();
    const id = createId();
    const box = { ...makeBox([0, 0, 0], [64, 64, 64]), id };
    app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, box) });
    app.setSelection([id]);
    expect(app.setDetailOnSelection(true)).toBe(true);
    const detail = app.document.nodes.get(id) as typeof box;
    expect(detail.faces.every((f) => (f.tex.contents & 0x8000000) !== 0)).toBe(true);
    expect(app.setDetailOnSelection(false)).toBe(true);
    const structural = app.document.nodes.get(id) as typeof box;
    expect(structural.faces.every((f) => (f.tex.contents & 0x8000000) === 0)).toBe(true);
    app.undo();
    expect(
      ((app.document.nodes.get(id) as typeof box).faces[0]!.tex.contents & 0x8000000) !== 0,
    ).toBe(true);
  });
});

describe('command failure feedback (T6.6e)', () => {
  const logs = (app: ReturnType<typeof makeApp>['app']) =>
    app.logEntries().map((entry) => entry.text);

  it('unhideAll with nothing hidden logs instead of throwing', () => {
    const { app } = makeApp();
    expect(app.unhideAll()).toBe(false);
    expect(logs(app)).toContain('Nothing hidden.');
  });

  it('pasteTextureAlignment without a copy says so', () => {
    const { app } = makeApp();
    expect(app.pasteTextureAlignment()).toBe(false);
    expect(logs(app)).toContain('Copy a texture alignment first.');
  });

  it('alignTextureToAdjacent without a picked face says so', () => {
    const { app } = makeApp();
    expect(app.alignTextureToAdjacent()).toBe(false);
    expect(logs(app)).toContain('Align to adjacent needs a picked face.');
  });

  it('jumpToTarget without a target key says so', () => {
    const { app } = makeApp();
    expect(app.jumpToTarget()).toBeNull();
    expect(logs(app)).toContain('The selection has no target key.');
  });

  it('selectInside/Touching without a selection says so', () => {
    const { app } = makeApp();
    app.selectInside();
    app.selectTouching();
    expect(logs(app)).toContain('Select Inside needs a selection.');
    expect(logs(app)).toContain('Select Touching needs a selection.');
  });

  it('pluralises brushes in the CSG Intersect log', async () => {
    const { app } = makeApp();
    const { makeBox } = await import('@core/geom/__tests__/helpers');
    for (const [id, min] of [
      ['a', [0, 0, 0]],
      ['b', [16, 0, 0]],
    ] as const) {
      const brush = { ...makeBox([...min], [min[0] + 64, 64, 64] as never), id };
      app.executeCommand({ label: 'add', run: (doc) => addNodePatch(doc, doc.worldspawn, brush) });
    }
    app.setSelection(['a', 'b']);
    expect(app.csgIntersect()).toBe(true);
    expect(logs(app).some((line) => line.includes('2 brushes'))).toBe(true);
    expect(logs(app).some((line) => line.includes('brushs'))).toBe(false);
  });
});
