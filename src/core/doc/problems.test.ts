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
