import { describe, expect, it } from 'vitest';
import { parseQle, qleToDocument } from './qle';
import type { BrushNode, EntityNode, GroupNode } from '@core/types/index';

// A minimal but complete .qle scene: a cube brush under a scaled group,
// a point entity with a stored origin, and a brush entity.
const FIXTURE = `// QOOLE
// Brushes: 2
// Entities: 2
// Objects: 5

{ // Brush 0
  ( 0 0 0 ) ( 0 64 0 ) ( 0 64 64 ) wizwood1 1 2 3 4 5
  ( 64 0 0 ) ( 64 64 0 ) ( 64 64 64 ) wizmet1_2 8 16 45 2.0000 0.0000
  ( 0 0 0 ) ( 64 0 0 ) ( 64 0 64 ) wizmet1_2 0 0 0 1.0000 1.0000 7 3 0
  ( 0 64 0 ) ( 64 64 0 ) ( 64 64 64 ) wizmet1_2 0 0 0 1.0000 1.0000 QLE_TexLock
  ( 0 0 0 ) ( 0 64 0 ) ( 64 64 0 ) wizmet1_2 0 0 0 1.0000 1.0000
  ( 0 0 64 ) ( 0 64 64 ) ( 64 64 64 ) wizmet1_2 0 0 0 1.0000 1.0000
} // Brush 0
{ // Brush 1
  ( 0 0 0 ) ( 0 64 0 ) ( 0 64 64 ) wizmet1_2 0 0 0 1.0000 1.0000
  ( 64 0 0 ) ( 64 64 0 ) ( 64 64 64 ) wizmet1_2 0 0 0 1.0000 1.0000
  ( 0 0 0 ) ( 64 0 0 ) ( 64 0 64 ) wizmet1_2 0 0 0 1.0000 1.0000
  ( 0 64 0 ) ( 64 64 0 ) ( 64 64 64 ) wizmet1_2 0 0 0 1.0000 1.0000
  ( 0 0 0 ) ( 0 64 0 ) ( 64 64 0 ) wizmet1_2 0 0 0 1.0000 1.0000
  ( 0 0 64 ) ( 0 64 64 ) ( 64 64 64 ) wizmet1_2 0 0 0 1.0000 1.0000
} // Brush 1

{ // Entity 0
  "classname" "worldspawn"
  "wad" "qoole.wad"
} // Entity 0
{ // Entity 1
  "classname" "light_torch"
  "origin" "100 200 300"
  "angle" "90"
} // Entity 1

{ // Object 0 :
  Position: (0.000000, 0.000000, 0.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 1.000000)
  Objects: 1, 2, 3
  Entity: 0
} // Object 0
{ // Object 1 :hall
  Position: (10.000000, 0.000000, 0.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 2.000000)
  Objects: 4
} // Object 1
{ // Object 2 :
  Position: (216.000000, 76.000000, -80.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 1.000000)
  Entity: 1
} // Object 2
{ // Object 3 :
  Position: (0.000000, 0.000000, 0.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 1.000000)
  Brush: 1
  Entity: 1
} // Object 3
{ // Object 4 :
  Position: (5.000000, 0.000000, 0.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 1.000000)
  Brush: 0
} // Object 4
`;

describe('parseQle', () => {
  it('parses the header counts and blocks', () => {
    const result = parseQle(FIXTURE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.brushes).toHaveLength(2);
    expect(result.file.entities).toHaveLength(2);
    expect(result.file.objects).toHaveLength(5);
  });

  it('reads texture fields and converts zero scale to one', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const face = result.file.brushes[0]!.faces[1]!;
    expect(face.texture).toBe('wizmet1_2');
    expect(face.offset).toEqual([8, 16]);
    expect(face.rotation).toBe(45);
    expect(face.scale).toEqual([2, 1]); // 0.0000 → unscaled
  });

  it('reads optional surface attributes and skips QLE_TexLock', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const withAttribs = result.file.brushes[0]!.faces[2]!;
    expect(withAttribs.contents).toBe(7);
    expect(withAttribs.flags).toBe(3);
    expect(withAttribs.value).toBe(0);
    const withLock = result.file.brushes[0]!.faces[3]!;
    expect(withLock.contents).toBe(0);
  });

  it('accumulates children across repeated Objects lines and reads names', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const root = result.file.objects[0]!;
    expect(root.children).toEqual([1, 2, 3]);
    expect(result.file.objects[1]!.name).toBe('hall');
  });

  it('reports errors without throwing', () => {
    expect(parseQle('not a qle file').ok).toBe(false);
    expect(parseQle(FIXTURE.replace('// Objects: 5', '// Objects: 6')).ok).toBe(false);
  });
});

describe('qleToDocument', () => {
  it('keeps worldspawn keys and creates a document', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const doc = qleToDocument(result.file);
    const world = doc.nodes.get(doc.worldspawn) as EntityNode;
    expect(world.kind).toBe('entity');
    expect(world.props).toContainEqual(['wad', 'qoole.wad']);
  });

  it('mirrors the object tree as nested groups', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const doc = qleToDocument(result.file);
    const groups = [...doc.nodes.values()].filter((n) => n.kind === 'group') as GroupNode[];
    expect(groups).toHaveLength(1);
    expect(groups[0]!.name).toBe('hall');
  });

  it('bakes object transforms into world-space brush planes', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const doc = qleToDocument(result.file);
    // Brush 0 sits in object 4 (pos 5,0,0) inside object 1 (pos 10,0,0, scale z 2).
    // World x of the local origin: 10 + 5 = 15; z scaled by 2.
    const hall = [...doc.nodes.values()].find((n) => n.kind === 'group') as GroupNode;
    const brush = doc.nodes.get(hall.children[0]!) as BrushNode;
    expect(brush.kind).toBe('brush');
    const zFace = brush.faces[5]!; // the z=64 plane
    for (const point of zFace.points) {
      expect(point[0]).toBeCloseTo(point[0]); // sanity, real assertions below
    }
    // x translation: 10 + 5 = 15 applied to all points
    const xValues = brush.faces.flatMap((f) => f.points.map((p) => p[0]));
    expect(Math.min(...xValues)).toBeCloseTo(15);
    expect(Math.max(...xValues)).toBeCloseTo(15 + 64);
    // z scaling by 2: original 64 → 128
    const zValues = brush.faces.flatMap((f) => f.points.map((p) => p[2]));
    expect(Math.max(...zValues)).toBeCloseTo(128);
  });

  it('keeps the stored entity origin verbatim', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const doc = qleToDocument(result.file);
    const torch = [...doc.nodes.values()].find(
      (n) =>
        n.kind === 'entity' && n.props.some(([k, v]) => k === 'classname' && v === 'light_torch'),
    ) as EntityNode;
    // Object 3 is a brush entity (has Brush: 1 + Entity: 1), so the torch
    // becomes a brush entity — object 2 is a separate point entity instance.
    expect(torch.props).toContainEqual(['origin', '100 200 300']);
    expect(torch.props).toContainEqual(['angle', '90']);
  });

  it('converts entity objects with brush descendants into brush entities', () => {
    const result = parseQle(FIXTURE);
    if (!result.ok) throw new Error('parse failed');
    const doc = qleToDocument(result.file);
    // Two objects reference the torch class here: object 2 as a point entity
    // and object 3 as a brush entity. The brush entity carries the brush.
    const torches = [...doc.nodes.values()].filter(
      (n) =>
        n.kind === 'entity' && n.props.some(([k, v]) => k === 'classname' && v === 'light_torch'),
    ) as EntityNode[];
    expect(torches).toHaveLength(2);
    const brushEntity = torches.find((t) => t.children.length > 0);
    const pointEntity = torches.find((t) => t.children.length === 0);
    expect(pointEntity).toBeDefined();
    expect(brushEntity).toBeDefined();
    expect(brushEntity!.children).toHaveLength(1);
    const brush = doc.nodes.get(brushEntity!.children[0]!) as BrushNode;
    expect(brush.kind).toBe('brush');
  });
});
