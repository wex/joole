import { describe, expect, it } from 'vitest';
import { addNodePatch, applyPatch, createEmptyDocument } from '@core/doc/index';
import { makeBox } from '../geom/__tests__/helpers';
import { migrateProject, PROJECT_VERSION, readProject, writeProject } from './project';

describe('Joole project format', () => {
  it('round-trips a document with exact float64 values', () => {
    let doc = createEmptyDocument();
    const brush = { ...makeBox([0.1, 0, 0], [64.123456789, 64, 64]), id: 'b' };
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush));
    const parsed = readProject(writeProject(doc));
    expect(parsed.worldspawn).toBe(doc.worldspawn);
    const copy = parsed.nodes.get('b');
    expect(copy).toEqual(brush);
    if (copy?.kind === 'brush') {
      expect(copy.faces[0]!.points[0]![0]).toBe(brush.faces[0]!.points[0]![0]);
    }
  });

  it('rejects other formats and future versions', () => {
    expect(() => readProject('{"format":"x","version":1}')).toThrow('not a Joole project');
    expect(() => readProject('{"format":"joole-project","version":3}')).toThrow('unsupported');
  });
});

describe('project version 2 (T5.5)', () => {
  it('migrates a v1 project unchanged except the version', () => {
    const v1 = {
      format: 'joole-project',
      version: 1,
      game: { baseDir: 'baseq2' },
      document: { worldspawn: 'ws', nodes: [] },
    };
    const migrated = migrateProject(JSON.parse(JSON.stringify(v1)) as Record<string, unknown>);
    expect(migrated.version).toBe(2);
    expect(migrated.document).toEqual(v1.document);
  });

  it('round-trips node editor metadata', () => {
    let doc = createEmptyDocument();
    const brush = {
      ...makeBox([0, 0, 0], [64, 64, 64]),
      id: 'b1',
      name: 'staircase' as const,
      hidden: true,
      locked: true,
    };
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush));
    const text = writeProject(doc);
    expect(text).toContain('"staircase"');
    const reread = readProject(text);
    const node = reread.nodes.get('b1');
    expect(node?.kind).toBe('brush');
    if (node?.kind === 'brush') {
      expect(node.name).toBe('staircase');
      expect(node.hidden).toBe(true);
      expect(node.locked).toBe(true);
    }
  });

  it('rejects projects newer than the reader', () => {
    expect(() =>
      migrateProject({
        format: 'joole-project',
        version: PROJECT_VERSION + 1,
        game: {},
        document: {},
      }),
    ).toThrow('unsupported project version');
  });
});
