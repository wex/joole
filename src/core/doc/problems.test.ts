import { describe, expect, it } from 'vitest';
import { checkMapProblems } from './problems';
import { createEmptyDocument } from './document';
import type { BrushNode, EntityNode } from '@core/types/index';

function brush(id: string): BrushNode {
  return {
    kind: 'brush',
    id,
    faces: [
      {
        points: [
          [0, 0, 0],
          [0, 64, 0],
          [0, 64, 64],
        ],
        tex: tex(),
      },
      {
        points: [
          [64, 0, 0],
          [64, 64, 0],
          [64, 64, 64],
        ],
        tex: tex(),
      },
      {
        points: [
          [0, 0, 0],
          [64, 0, 0],
          [64, 0, 64],
        ],
        tex: tex(),
      },
      {
        points: [
          [0, 64, 0],
          [64, 64, 0],
          [64, 64, 64],
        ],
        tex: tex(),
      },
    ],
  };
}
function tex() {
  return {
    name: 'e1u1/floor1_3',
    offset: [0, 0] as [number, number],
    rotation: 0,
    scale: [1, 1] as [number, number],
    contents: 0,
    flags: 0,
    value: 0,
    attribsInFile: false,
  };
}

describe('checkMapProblems', () => {
  it('reports a missing player start and unmatched targets', () => {
    const doc = createEmptyDocument();
    const entity: EntityNode = {
      kind: 'entity',
      id: 'e1',
      props: [
        ['classname', 'trigger_once'],
        ['target', 'nowhere'],
      ],
      children: [],
    };
    const world = doc.nodes.get(doc.worldspawn)!;
    if (world.kind === 'entity') {
      world.children.push('e1', 'b1');
    }
    doc.nodes.set('e1', entity);
    doc.nodes.set('b1', brush('b1'));
    const problems = checkMapProblems(doc, () => true);
    expect(problems.some((p) => p.message.includes('info_player_start'))).toBe(true);
    expect(problems.some((p) => p.message.includes('nowhere'))).toBe(true);
  });

  it('reports textures missing from the game data', () => {
    const doc = createEmptyDocument();
    const world = doc.nodes.get(doc.worldspawn)!;
    if (world.kind === 'entity') {
      world.children.push('b1');
    }
    doc.nodes.set('b1', brush('b1'));
    const problems = checkMapProblems(doc, () => false);
    expect(problems.some((p) => p.message.includes('e1u1/floor1_3'))).toBe(true);
  });
});

describe('checkBrushGeometry (T6.5)', () => {
  it('flags duplicate brushes but not merely touching ones', async () => {
    const { checkBrushGeometry } = await import('./problems');
    const doc = createEmptyDocument();
    const world = doc.nodes.get(doc.worldspawn)!;
    if (world.kind === 'entity') world.children.push('b1', 'b2', 'b3');
    doc.nodes.set('b1', brush('b1'));
    doc.nodes.set('b2', brush('b2'));
    // b3 is offset: same shape, different position.
    const moved = brush('b3');
    for (const face of moved.faces) {
      face.points = face.points.map((p) => [p[0] + 128, p[1], p[2]]) as typeof face.points;
    }
    doc.nodes.set('b3', moved);
    const problems = checkBrushGeometry(doc);
    const duplicates = problems.filter((p) => p.message.includes('Duplicate'));
    expect(duplicates.length).toBe(1);
    expect(['b1', 'b2']).toContain(duplicates[0]!.nodeId);
  });

  it('flags off-grid vertices', async () => {
    const { checkBrushGeometry } = await import('./problems');
    const doc = createEmptyDocument();
    const world = doc.nodes.get(doc.worldspawn)!;
    if (world.kind === 'entity') world.children.push('b1');
    const shifted = brush('b1');
    for (const face of shifted.faces) {
      face.points = face.points.map((p) => [p[0] + 0.5, p[1], p[2]]) as typeof face.points;
    }
    doc.nodes.set('b1', shifted);
    const problems = checkBrushGeometry(doc);
    expect(problems.some((p) => p.message.includes('off-grid'))).toBe(true);
  });

  it('accepts a clean grid-aligned brush', async () => {
    const { checkBrushGeometry } = await import('./problems');
    const doc = createEmptyDocument();
    const world = doc.nodes.get(doc.worldspawn)!;
    if (world.kind === 'entity') world.children.push('b1');
    doc.nodes.set('b1', brush('b1'));
    expect(checkBrushGeometry(doc)).toEqual([]);
  });
});
