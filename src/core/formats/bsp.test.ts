import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importBsp, invertTexinfo, parseBsp, BspFormatError } from './bsp';
import { analyzeBrush } from '@core/geom/index';
import { writeMap } from './mapWrite';
import { texAxes } from '@core/geom/texAxes';
import { runQbsp3Oracle } from '../../../tests/compiler/runQbsp3';

function cubeBrush(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): string {
  const tex = 'e2u1/mine10_1';
  return `{
( ${x1} ${y0} ${z0} ) ( ${x1} ${y0} ${z1} ) ( ${x1} ${y1} ${z0} ) ${tex} 0 0 0 1 1
( ${x0} ${y0} ${z0} ) ( ${x0} ${y1} ${z0} ) ( ${x0} ${y0} ${z1} ) ${tex} 0 0 0 1 1
( ${x0} ${y1} ${z0} ) ( ${x1} ${y1} ${z0} ) ( ${x0} ${y1} ${z1} ) ${tex} 0 0 0 1 1
( ${x0} ${y0} ${z0} ) ( ${x0} ${y0} ${z1} ) ( ${x1} ${y0} ${z0} ) ${tex} 0 0 0 1 1
( ${x0} ${y0} ${z1} ) ( ${x0} ${y1} ${z1} ) ( ${x1} ${y0} ${z1} ) ${tex} 0 0 0 1 1
( ${x0} ${y0} ${z0} ) ( ${x1} ${y0} ${z0} ) ( ${x0} ${y1} ${z0} ) ${tex} 0 0 0 1 1
}`;
}

describe('BSP38 parser', () => {
  it('rejects truncated and wrong-version input', () => {
    expect(() => parseBsp(new Uint8Array(20))).toThrow(BspFormatError);
    const header = new Uint8Array(160);
    const view = new DataView(header.buffer);
    view.setInt32(0, 0x50534249, true);
    view.setInt32(4, 37, true);
    expect(() => parseBsp(header)).toThrow(/version 37/);
    view.setInt32(4, 38, true);
    view.setInt32(8 + 1 * 8 + 4, 3, true);
    expect(() => parseBsp(header)).toThrow(/planes lump length/);
    view.setInt32(8 + 1 * 8 + 4, 0, true);
    view.setInt32(0, 0, true);
    expect(() => parseBsp(header)).toThrow(/IBSP/);
  });

  it('imports a qbsp3-produced BSP as valid editable brushes and recompiles its export', async () => {
    const mapText = readFileSync('tests/fixtures/uvparity.map', 'utf8');
    const qbsp = await runQbsp3Oracle(mapText, 'bspimport', ['e2u1/mine10_1']);
    const imported = importBsp(qbsp.bsp);
    expect(imported.stats.importedBrushes).toBe(5);
    expect(imported.stats.skippedBrushes).toBe(0);
    expect(imported.document.nodes.size).toBeGreaterThan(imported.stats.importedBrushes);
    const firstBrush = [...imported.document.nodes.values()].find((node) => node.kind === 'brush');
    if (!firstBrush || firstBrush.kind !== 'brush') throw new Error('missing imported brush');
    expect(firstBrush.faces.map((face) => face.tex.rotation)).toEqual([45, 45, 45, 45, 45, 45]);
    expect(firstBrush.faces.map((face) => face.tex.offset)).toEqual([
      [8, -4],
      [8, -4],
      [8, -4],
      [8, -4],
      [8, -4],
      [8, -4],
    ]);

    const exported = writeMap(imported.document, { mode: 'export' });
    expect(exported.warnings).toEqual([]);
    const recompiled = await runQbsp3Oracle(exported.text, 'bspimport-roundtrip', [
      'e2u1/mine10_1',
    ]);
    expect(recompiled.bsp.byteLength).toBeGreaterThan(1024);
  }, 30000);

  it('recovers a brush entity as a child of its entity node', async () => {
    const mapText = readFileSync('tests/fixtures/room.map', 'utf8');
    const qbsp = await runQbsp3Oracle(mapText, 'bspimport-room', [
      'e2u1/mine10_1',
      'e2u1/mine10_2',
    ]);
    const imported = importBsp(qbsp.bsp);
    const entities = [...imported.document.nodes.values()].filter((n) => n.kind === 'entity');
    const door = entities.find(
      (n) =>
        n.kind === 'entity' && n.props.some(([k, v]) => k === 'classname' && v === 'func_door'),
    );
    expect(door).toBeDefined();
    expect(door!.kind).toBe('entity');
    if (door!.kind !== 'entity') throw new Error('unreachable');
    expect(door!.children.length).toBeGreaterThan(0);
    expect(door!.props.some(([k]) => k === 'model')).toBe(false);
    expect(door!.props.some(([k]) => k === 'origin')).toBe(false);
    expect(imported.stats.skippedBrushes).toBe(0);
  }, 30000);

  it('converts origin-entity geometry back to world/editor coordinates', async () => {
    const originBrush = `
{
( 4 204 52 ) ( 4 204 60 ) ( 4 212 52 ) e2u1/mine10_1 0 0 0 1 1 16777216 0 0
( -4 204 52 ) ( -4 212 52 ) ( -4 204 60 ) e2u1/mine10_1 0 0 0 1 1 16777216 0 0
( -4 212 52 ) ( 4 212 52 ) ( -4 212 60 ) e2u1/mine10_1 0 0 0 1 1 16777216 0 0
( -4 204 52 ) ( -4 204 60 ) ( 4 204 52 ) e2u1/mine10_1 0 0 0 1 1 16777216 0 0
( -4 204 60 ) ( -4 212 60 ) ( 4 204 60 ) e2u1/mine10_1 0 0 0 1 1 16777216 0 0
( -4 204 52 ) ( 4 204 52 ) ( -4 212 52 ) e2u1/mine10_1 0 0 0 1 1 16777216 0 0
}`;
    const mapText = readFileSync('tests/fixtures/room.map', 'utf8').replace(
      '\n}\n}\n{\n"classname" "info_player_start"',
      `\n}${originBrush}\n}\n{\n"classname" "info_player_start"`,
    );
    expect(mapText).toContain('16777216');
    const qbsp = await runQbsp3Oracle(mapText, 'bspimport-origin', [
      'e2u1/mine10_1',
      'e2u1/mine10_2',
    ]);
    expect(qbsp.output).not.toContain('plane with no normal');
    const imported = importBsp(qbsp.bsp);
    const door = [...imported.document.nodes.values()].find(
      (n) =>
        n.kind === 'entity' && n.props.some(([k, v]) => k === 'classname' && v === 'func_door'),
    );
    expect(door).toBeDefined();
    if (!door || door.kind !== 'entity') throw new Error('missing door');
    expect(door.props.find(([k]) => k === 'origin')?.[1]).toBe('0 208 56');
    expect(door.children).toHaveLength(1);
    const brush = imported.document.nodes.get(door.children[0]!);
    if (!brush || brush.kind !== 'brush') throw new Error('missing door brush');
    const aabb = analyzeBrush(brush).aabb;
    expect(aabb).not.toBeNull();
    expect(aabb!.min[0]).toBeCloseTo(-48, 1);
    expect(aabb!.max[0]).toBeCloseTo(48, 1);
    expect(aabb!.min[1]).toBeCloseTo(200, 1);
    expect(aabb!.max[1]).toBeCloseTo(216, 1);
    const exported = writeMap(imported.document, { mode: 'export' });
    const recompiled = await runQbsp3Oracle(exported.text, 'bspimport-origin-roundtrip', [
      'e2u1/mine10_1',
      'e2u1/mine10_2',
    ]);
    expect(recompiled.bsp.byteLength).toBeGreaterThan(1024);
  }, 30000);

  it('rewires an unambiguous func_areaportal brush and removes its generated style key', async () => {
    const mapText = readFileSync('tests/fixtures/room.map', 'utf8').replace(
      '\n{\n"classname" "info_player_start"',
      `\n{\n"classname" "func_areaportal"\n${cubeBrush(-8, 100, -8, 8, 116, 8)}\n}\n{\n"classname" "info_player_start"`,
    );
    const qbsp = await runQbsp3Oracle(mapText, 'bspimport-areaportal', [
      'e2u1/mine10_1',
      'e2u1/mine10_2',
      'e1u1/sky1',
      'e2u1/glass',
      'e1u1/clip',
    ]);
    const imported = importBsp(qbsp.bsp);
    const portal = [...imported.document.nodes.values()].find(
      (n) =>
        n.kind === 'entity' &&
        n.props.some(([k, v]) => k === 'classname' && v === 'func_areaportal'),
    );
    expect(portal).toBeDefined();
    if (!portal || portal.kind !== 'entity') throw new Error('missing portal');
    expect(portal.children).toHaveLength(1);
    expect(portal.props.some(([k]) => k === 'style')).toBe(false);
  }, 30000);

  it('inverts qbsp texture axes for representative rotations and scales', () => {
    const axes = texAxes(
      { n: [1, 0, 0], d: 0 },
      { offset: [8.9, -4.2], rotation: 45, scale: [0.5, 2] },
    );
    const texinfo = {
      vecs: [
        [axes.s[0], axes.s[1], axes.s[2], axes.shiftS],
        [axes.t[0], axes.t[1], axes.t[2], axes.shiftT],
      ] as const,
      flags: 0,
      value: 0,
      texture: 'e2u1/mine10_1',
      next: -1,
    };
    const inverse = invertTexinfo([1, 0, 0], texinfo);
    expect(inverse.scale[0]).toBeCloseTo(0.5, 5);
    expect(inverse.scale[1]).toBeCloseTo(2, 5);
    expect(inverse.rotation).toBe(45);
    expect(inverse.offset).toEqual([8, -4]);
  });

  it('inverts texture axes to compile-equivalent matrices across orientations and sign combinations', () => {
    const normals = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0.70710678, 0.70710678, 0],
      [0.3, -0.5, 0.8124],
    ] as const;
    const rotations = [0, 1, 45, 90, 135, 180, 270, 359, -45];
    const scales = [
      [1, 1],
      [0.5, 2],
      [1.5, 0.75],
      [-1, 1],
      [1, -1],
      [-0.5, 2],
    ] as const;
    for (const n of normals)
      for (const rotation of rotations)
        for (const scale of scales) {
          const source = {
            offset: [8.9, -4.2] as [number, number],
            rotation,
            scale: [...scale] as [number, number],
          };
          const axes = texAxes({ n: [...n] as [number, number, number], d: 0 }, source);
          const inverse = invertTexinfo([...n] as [number, number, number], {
            vecs: [
              [axes.s[0], axes.s[1], axes.s[2], axes.shiftS],
              [axes.t[0], axes.t[1], axes.t[2], axes.shiftT],
            ],
            flags: 0,
            value: 0,
            texture: 'e2u1/mine10_1',
            next: -1,
          });
          const roundTrip = texAxes(
            { n: [...n] as [number, number, number], d: 0 },
            { offset: inverse.offset, rotation: inverse.rotation, scale: inverse.scale },
          );
          for (let axis = 0; axis < 3; axis++) {
            expect(Math.abs(roundTrip.s[axis]! - axes.s[axis]!)).toBeLessThan(1e-9);
            expect(Math.abs(roundTrip.t[axis]! - axes.t[axis]!)).toBeLessThan(1e-9);
          }
          expect(roundTrip.shiftS).toBe(axes.shiftS);
          expect(roundTrip.shiftT).toBe(axes.shiftT);
        }
  });

  it('subtracts entity-origin texture shifts with the unrotated qbsp base axes', () => {
    const normal = [1, 0, 0] as [number, number, number];
    const source = {
      offset: [8, -4] as [number, number],
      rotation: 45,
      scale: [0.5, 2] as [number, number],
    };
    const axes = texAxes({ n: normal, d: 0 }, source);
    const origin = [10, 20, 30] as [number, number, number];
    // For the west-wall base frame bs is +Y and bt is -Z.
    const storedS = axes.shiftS + 20;
    const storedT = axes.shiftT - 30;
    const inverse = invertTexinfo(
      normal,
      {
        vecs: [
          [axes.s[0], axes.s[1], axes.s[2], storedS],
          [axes.t[0], axes.t[1], axes.t[2], storedT],
        ],
        flags: 0,
        value: 0,
        texture: 'e2u1/mine10_1',
        next: -1,
      },
      origin,
    );
    expect(inverse.offset).toEqual(source.offset);
    expect(inverse.rotation).toBe(45);
    expect(inverse.scale).toEqual(source.scale);
  });
});
