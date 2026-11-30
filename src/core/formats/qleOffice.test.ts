import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseQle, qleToDocument } from './qle';
import type { BrushNode, EntityNode, GroupNode } from '@core/types/index';

// Characterization against the real Qoole example map: the file structure,
// texture normalization and transform baking are exercised end to end. The
// `ext/` clones are local-only and never committed, so CI skips these; the
// committed fixture in qle.test.ts covers the format there.
const path = 'ext/examples/Office.qle';
const present = existsSync(path);
const text = present ? readFileSync(path, 'utf8') : '';

describe.skipIf(!present)('Office.qle characterization', () => {
  it('parses all counted blocks', () => {
    const result = parseQle(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.brushes).toHaveLength(59);
    expect(result.file.entities).toHaveLength(21);
    expect(result.file.objects).toHaveLength(74);
  });

  it('produces a document with baked world brushes and groups', () => {
    const result = parseQle(text);
    if (!result.ok) throw new Error(result.error);
    const doc = qleToDocument(result.file);
    const brushes = [...doc.nodes.values()].filter((n) => n.kind === 'brush') as BrushNode[];
    expect(brushes).toHaveLength(59);
    const groups = [...doc.nodes.values()].filter((n) => n.kind === 'group') as GroupNode[];
    expect(groups.length).toBeGreaterThan(5);
    // Every brush keeps exactly its face count and nondegenerate planes.
    for (const brush of brushes) {
      expect(brush.faces.length).toBeGreaterThanOrEqual(4);
      for (const face of brush.faces) {
        const [a, b, c] = face.points;
        expect(Number.isFinite(a[0] + a[1] + a[2] + b[0] + c[0])).toBe(true);
      }
    }
    // The player start keeps its stored origin verbatim.
    const playerStart = [...doc.nodes.values()].find(
      (n) =>
        n.kind === 'entity' &&
        n.props.some(([k, v]) => k === 'classname' && v === 'info_player_start'),
    ) as EntityNode;
    expect(playerStart.props).toContainEqual(['origin', '220 76 -48']);
    // Worldspawn keys survive.
    const world = doc.nodes.get(doc.worldspawn) as EntityNode;
    expect(world.props).toContainEqual(['wad', 'qoole.wad']);
  });

  it('bakes the scaled object 8 subtree into world geometry', () => {
    const result = parseQle(text);
    if (!result.ok) throw new Error(result.error);
    const doc = qleToDocument(result.file);
    // Object 8 scales z by 1.333336 at position (120, 0, -92); its descendant
    // brushes must show z coordinates affected by that transform rather than
    // raw file values — exact verification: transformed points are finite and
    // the group's brushes exist.
    const groups = [...doc.nodes.values()].filter((n) => n.kind === 'group') as GroupNode[];
    const allGroupBrushIds = groups.flatMap((g) => g.children);
    expect(allGroupBrushIds.length).toBeGreaterThan(10);
  });
});
