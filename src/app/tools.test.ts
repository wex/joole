import { describe, expect, it } from 'vitest';
import { createEmptyDocument, addNodePatch, applyPatch, buildDocument } from '@core/doc/index';
import { analyzeBrush, extractWireframe, validateBrush } from '@core/geom/index';
import { moveVertices } from '@core/geom/vertexEdit';
import type { BrushNode, Command, EntityNode, MapDocument } from '@core/types/index';
import { makeBox } from '../core/geom/__tests__/helpers';
import { convertBrushesToEntityPatch, createPointEntityPatch, entityProp } from './entities';
import {
  BrushTool,
  ClipTool,
  MeasureTool,
  MirrorTool,
  resizeToCommand,
  selectionBounds,
  SelectTool,
  VertexTool,
  type ToolPointerEvent,
  TextureTool,
} from './tools';

function brush(
  id: string,
  min: [number, number, number],
  max: [number, number, number],
): BrushNode {
  return { ...makeBox(min, max), id };
}

function documentWithBrushes(): MapDocument {
  let doc = createEmptyDocument();
  for (const b of [brush('a', [0, 0, 0], [64, 64, 64]), brush('b', [128, 0, 0], [192, 64, 64])]) {
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, b));
  }
  return doc;
}

function runScript(
  tool: { pointer(event: ToolPointerEvent): { commands: Command[] } },
  events: ToolPointerEvent[],
): Command[] {
  const commands: Command[] = [];
  for (const event of events) {
    const out = tool.pointer(event);
    commands.push(...out.commands);
  }
  return commands;
}

const down = (x: number, y: number, extra: Partial<ToolPointerEvent> = {}): ToolPointerEvent => ({
  type: 'down',
  button: 0,
  view: 'xy',
  point: [x, y, 0],
  tolerance: 4,
  shift: false,
  ctrl: false,
  ...extra,
});
const move = (x: number, y: number): ToolPointerEvent => ({ ...down(x, y), type: 'move' });
const up = (x: number, y: number): ToolPointerEvent => ({ ...down(x, y), type: 'up' });

describe('SelectTool event scripts', () => {
  it('click selects and Shift adds without producing a command', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    expect(tool.pointer(down(32, 32)).selection?.has('a')).toBe(true);
    expect(tool.pointer({ ...down(160, 32), shift: true }).selection?.has('b')).toBe(true);
    expect(tool.pointer(up(160, 32)).commands).toHaveLength(0);
  });

  it('prefers the already selected overlapping brush when a drag starts', () => {
    let doc = createEmptyDocument();
    for (const b of [brush('a', [0, 0, 0], [64, 64, 64]), brush('b', [0, 0, 0], [64, 64, 64])]) {
      doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, b));
    }
    const tool = new SelectTool(() => doc, 8);
    const firstHit = tool.pointer(down(32, 32)).selection;
    expect(firstHit?.size).toBe(1);
    const selected = [...firstHit!][0]!;
    const commands = runScript(tool, [move(48, 32), up(48, 32)]);
    expect(commands.length).toBeGreaterThan(0);
    let moved = doc;
    for (const command of commands) moved = applyPatch(moved, command.run(moved));
    const box = analyzeBrush(moved.nodes.get(selected) as BrushNode).aabb;
    expect(box?.min[0]).toBe(16);
    const other = [...moved.nodes.values()].find(
      (node) => node.kind === 'brush' && node.id !== selected,
    );
    expect(analyzeBrush(other as BrushNode).aabb?.min[0]).toBe(0);
  });

  it('repeated plain clicks cycle overlapping 2D brushes closest-first without breaking drags', () => {
    let doc = createEmptyDocument();
    for (const b of [
      brush('low', [0, 0, 0], [64, 64, 64]),
      brush('high', [0, 0, 64], [64, 64, 128]),
    ]) {
      doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, b));
    }
    const tool = new SelectTool(() => doc, 8);

    expect([...(tool.pointer(down(32, 32)).selection ?? [])]).toEqual(['high']);
    tool.pointer(up(32, 32));

    tool.pointer(down(32, 32));
    expect([...(tool.pointer(up(32, 32)).selection ?? [])]).toEqual(['low']);
    tool.pointer(down(32, 32));
    expect([...(tool.pointer(up(32, 32)).selection ?? [])]).toEqual(['high']);

    // Once the mouse actually moves, the click is a drag of the current hit
    // rather than a selection-cycle click.
    const commands = runScript(tool, [down(32, 32), move(48, 32), up(48, 32)]);
    expect(commands.length).toBeGreaterThan(0);
  });

  it('dragging a selected brush produces merged translation commands snapped to the grid', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.pointer(down(32, 32));
    const commands = runScript(tool, [move(41, 32), move(49, 40), up(49, 40)]);
    expect(commands.length).toBe(2);
    expect(commands.every((command) => command.mergeKey === commands[0]!.mergeKey)).toBe(true);
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    const moved = next.nodes.get('a');
    expect(moved?.kind).toBe('brush');
    if (moved?.kind === 'brush') {
      expect(analyzeBrush(moved).aabb!.min.map((x) => x + 0)).toEqual([16, 8, 0]);
    }
  });

  it('point entities can be selected in 2D and dragged by their origin', () => {
    let doc = createEmptyDocument();
    const placed = createPointEntityPatch(doc, 'light', [32, 32, 32], doc.worldspawn);
    doc = applyPatch(doc, placed.patch);
    const tool = new SelectTool(() => doc, 8);

    expect([...(tool.pointer(down(32, 32)).selection ?? [])]).toEqual([placed.id]);
    const commands = runScript(tool, [move(48, 32), up(48, 32)]);
    expect(commands.length).toBeGreaterThan(0);
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    const entity = next.nodes.get(placed.id);
    expect(entity?.kind).toBe('entity');
    if (entity?.kind === 'entity') expect(entityProp(entity, 'origin')).toBe('48 32 32');
  });

  it('point entities can be selected by a 3D picking ray', () => {
    let doc = createEmptyDocument();
    const placed = createPointEntityPatch(doc, 'light', [32, 32, 32], doc.worldspawn);
    doc = applyPatch(doc, placed.patch);
    const tool = new SelectTool(() => doc, 8);
    const event: ToolPointerEvent = {
      type: 'down',
      button: 0,
      view: '3d',
      point: [-64, 32, 32],
      direction: [1, 0, 0],
      tolerance: 4,
      shift: false,
      ctrl: false,
    };
    expect([...(tool.pointer(event).selection ?? [])]).toEqual([placed.id]);
  });

  it('clicks on a brush entity child escalate brush, entity, brush and entity drags move children', () => {
    let doc = createEmptyDocument();
    const child = brush('child', [0, 0, 0], [64, 64, 64]);
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, child));
    const converted = convertBrushesToEntityPatch(doc, 'func_door', ['child'], () => 'door1');
    doc = applyPatch(doc, converted.patch);
    const tool = new SelectTool(() => doc, 8);

    expect([...(tool.pointer(down(32, 32)).selection ?? [])]).toEqual(['child']);
    tool.pointer(up(32, 32));
    tool.pointer(down(32, 32));
    expect([...(tool.pointer(up(32, 32)).selection ?? [])]).toEqual(['door1']);
    tool.pointer(down(32, 32));
    expect([...(tool.pointer(up(32, 32)).selection ?? [])]).toEqual(['child']);

    // Re-select the entity and drag it: the child brush planes move.
    tool.pointer(down(32, 32));
    tool.pointer(up(32, 32));
    expect(tool.selection.has('door1')).toBe(true);
    const commands = runScript(tool, [down(32, 32), move(48, 32), up(48, 32)]);
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    const moved = next.nodes.get('child');
    expect(moved?.kind).toBe('brush');
    if (moved?.kind === 'brush') expect(analyzeBrush(moved).aabb?.min[0]).toBe(16);
  });

  it('empty drag box-selects overlapping brushes', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.pointer(down(-10, -10));
    tool.pointer(move(200, 80));
    const out = tool.pointer(up(200, 80));
    expect([...(out.selection ?? [])].sort()).toEqual(['a', 'b']);
  });

  it('corner drag scales the selection', () => {
    const doc = documentWithBrushes();
    const scaleTool = new SelectTool(() => doc, 8);
    scaleTool.setSelection(['a']);
    scaleTool.pointer(down(64, 64));
    const scaleCommands = runScript(scaleTool, [move(128, 128), up(128, 128)]);
    expect(scaleCommands.length).toBe(1);
    expect(scaleCommands[0]!.label).toBe('Scale selection');

    let scaled = doc;
    for (const command of scaleCommands) scaled = applyPatch(scaled, command.run(scaled));
    const scaledBrush = scaled.nodes.get('a');
    expect(scaledBrush?.kind).toBe('brush');
    if (scaledBrush?.kind === 'brush') {
      expect(analyzeBrush(scaledBrush).aabb!.max.map((x) => x + 0)).toEqual([128, 128, 64]);
    }
  });
});

describe('BrushTool', () => {
  function makeBrushDoc(): MapDocument {
    return createEmptyDocument();
  }

  it('drags a grid-snapped box in a 2D view with a 64-unit default depth', () => {
    const doc = makeBrushDoc();
    const tool = new BrushTool(
      () => doc,
      () => 8,
    );
    const commands = runScript(tool, [down(0, 0), move(65, 65), up(65, 65)]);
    expect(commands).toHaveLength(1);
    expect(commands[0]!.label).toBe('Add box');
    const patched = applyPatch(doc, commands[0]!.run(doc));
    const brushes = [...patched.nodes.values()].filter((node) => node.kind === 'brush');
    expect(brushes).toHaveLength(1);
    const brush = brushes[0]!;
    expect(brush.kind).toBe('brush');
    if (brush.kind === 'brush') {
      const box = analyzeBrush(brush).aabb;
      expect(box?.min.map((x) => x + 0)).toEqual([0, 0, -32]);
      expect(box?.max.map((x) => x + 0)).toEqual([64, 64, 32]);
      expect(validateBrush(analyzeBrush(brush)).valid).toBe(true);
    }
  });

  it('creates every primitive kind and rejects a zero-size drag', () => {
    for (const kind of ['box', 'wedge', 'cylinder', 'cone', 'sphere'] as const) {
      const doc = makeBrushDoc();
      const tool = new BrushTool(
        () => doc,
        () => 8,
      );
      tool.primitive = kind;
      const commands = runScript(tool, [down(0, 0), move(64, 64), up(64, 64)]);
      expect(commands).toHaveLength(1);
      const patched = applyPatch(doc, commands[0]!.run(doc));
      const brush = [...patched.nodes.values()].find((node) => node.kind === 'brush');
      expect(brush?.kind).toBe('brush');
      if (brush?.kind === 'brush') {
        expect(validateBrush(analyzeBrush(brush))).toEqual({ valid: true, reasons: [] });
      }
    }

    const doc = makeBrushDoc();
    const tool = new BrushTool(
      () => doc,
      () => 8,
    );
    expect(runScript(tool, [down(0, 0), up(0, 0)])).toEqual([]);
  });

  it('uses the depth axis of front and side views', () => {
    const doc = makeBrushDoc();
    const frontTool = new BrushTool(
      () => doc,
      () => 8,
    );
    const front = runScript(frontTool, [
      down(0, 0, { view: 'xz' }),
      { ...move(64, 64), view: 'xz', point: [64, 0, 64] },
      { ...up(64, 64), view: 'xz', point: [64, 0, 64] },
    ]);
    const frontPatch = applyPatch(doc, front[0]!.run(doc));
    const frontBrush = [...frontPatch.nodes.values()].find((node) => node.kind === 'brush');
    if (frontBrush?.kind === 'brush') {
      expect(analyzeBrush(frontBrush).aabb?.min.map((x) => x + 0)).toEqual([0, -32, 0]);
      expect(analyzeBrush(frontBrush).aabb?.max.map((x) => x + 0)).toEqual([64, 32, 64]);
    }
  });
});

describe('typed brush size (T15.4)', () => {
  it('a click without extent asks for a size at the snapped point', () => {
    const doc = createEmptyDocument();
    const tool = new BrushTool(
      () => doc,
      () => 8,
    );
    tool.pointer(down(3, 13));
    const out = tool.pointer(up(3, 13));
    expect(out.commands).toEqual([]);
    expect(out.sizePrompt).toEqual({ view: 'xy', point: [0, 16, 0] });
    // A real drag still creates a brush and asks nothing.
    tool.pointer(down(0, 0));
    tool.pointer(move(64, 64));
    const drag = tool.pointer(up(64, 64));
    expect(drag.commands).toHaveLength(1);
    expect(drag.sizePrompt).toBeUndefined();
  });

  it('creates a brush centred on the point in the view orientation', () => {
    const doc = createEmptyDocument();
    const tool = new BrushTool(
      () => doc,
      () => 8,
    );
    // Front view: width is x, height is z, depth is y around the working plane.
    const out = tool.createAt('xz', [100, 0, 50], [128, 64, 32]);
    expect(out.commands).toHaveLength(1);
    const patched = applyPatch(doc, out.commands[0]!.run(doc));
    const brush = [...patched.nodes.values()].find((node) => node.kind === 'brush');
    expect(brush?.kind).toBe('brush');
    if (brush?.kind === 'brush') {
      const box = analyzeBrush(brush).aabb!;
      expect(box.min.map((x) => x + 0)).toEqual([36, -16, 18]);
      expect(box.max.map((x) => x + 0)).toEqual([164, 16, 82]);
      expect(out.selection).toEqual(new Set([brush.id]));
    }
  });

  it('resizes the selection about its centre and keeps flat axes', () => {
    let doc = createEmptyDocument();
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush('a', [0, 0, 0], [64, 64, 64])));
    const bounds = selectionBounds(doc, new Set(['a']))!;
    expect(bounds.min.map((x) => x + 0)).toEqual([0, 0, 0]);
    expect(bounds.max.map((x) => x + 0)).toEqual([64, 64, 64]);
    const command = resizeToCommand(doc, new Set(['a']), [128, 32, 64])!;
    const resized = applyPatch(doc, command.run(doc));
    const box = analyzeBrush(resized.nodes.get('a') as BrushNode).aabb!;
    expect(box.min.map((x) => x + 0)).toEqual([-32, 16, 0]);
    expect(box.max.map((x) => x + 0)).toEqual([96, 48, 64]);
    expect(resizeToCommand(doc, new Set(), [8, 8, 8])).toBeNull();
  });

  it('frames a selected group by its member brushes (T16.2)', () => {
    const nodes = new Map();
    const world: EntityNode = {
      kind: 'entity',
      id: 'world',
      props: [['classname', 'worldspawn']],
      children: ['g1', 'g3'],
    };
    nodes.set('world', world);
    nodes.set('a', { ...makeBox([0, 0, 0], [64, 64, 64]), id: 'a' });
    nodes.set('b', { ...makeBox([128, 0, 0], [192, 64, 64]), id: 'b' });
    nodes.set('g1', { kind: 'group', id: 'g1', name: 'group', props: [], children: ['a', 'b'] });
    nodes.set('g3', { kind: 'group', id: 'g3', name: 'empty', props: [], children: [] });
    const doc = buildDocument('world', nodes);

    // The group's bounds span both member brushes.
    const bounds = selectionBounds(doc, new Set(['g1']))!;
    expect(bounds).not.toBeNull();
    expect(bounds.min.map((x) => x + 0)).toEqual([0, 0, 0]);
    expect(bounds.max.map((x) => x + 0)).toEqual([192, 64, 64]);
    // An empty group has no bounds.
    expect(selectionBounds(doc, new Set(['g3']))).toBeNull();
  });
});

describe('MirrorTool event scripts (T375.9)', () => {
  function mirroredDocument(): MapDocument {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('target', [0, 0, 0], [64, 32, 16])),
    );
    return doc;
  }

  it('two clicks define the plane and Enter flips the selection in place', () => {
    const doc = mirroredDocument();
    const tool = new MirrorTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    expect(tool.pointer(down(80, 0)).preview).toHaveLength(1);
    const defined = tool.pointer(down(80, 64));
    expect(defined.preview).toHaveLength(1);
    const output = tool.key('Enter');
    expect(output.commands).toHaveLength(1);
    let edited = doc;
    for (const command of output.commands) edited = applyPatch(edited, command.run(edited));
    const mirrored = edited.nodes.get('target') as BrushNode;
    expect(validateBrush(analyzeBrush(mirrored)).valid).toBe(true);
    // The plane x=80 (vertical line in the xy view) mirrors x to 160-x:
    // the box 0..64 maps to 96..160.
    const aabb = analyzeBrush(mirrored).aabb!;
    expect(aabb.min[0]).toBeCloseTo(96, 4);
    expect(aabb.max[0]).toBeCloseTo(160, 4);
    expect(output.selection?.has('target')).toBe(true);
  });

  it('Tab switches to copy mode: the original stays and a mirrored copy appears', () => {
    const doc = mirroredDocument();
    const tool = new MirrorTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    tool.pointer(down(80, 0));
    tool.pointer(down(80, 64));
    tool.key('Tab');
    const output = tool.key('Enter');
    expect(output.commands).toHaveLength(1);
    let edited = doc;
    for (const command of output.commands) edited = applyPatch(edited, command.run(edited));
    const original = edited.nodes.get('target') as BrushNode;
    expect(analyzeBrush(original).aabb?.min[0]).toBeCloseTo(0, 5);
    const copyId = [...output.selection!].find((id) => id !== 'target')!;
    expect(copyId).toBeTruthy();
    const copy = edited.nodes.get(copyId) as BrushNode;
    expect(copy).toBeTruthy();
    expect(analyzeBrush(copy).aabb?.min[0]).toBeCloseTo(96, 4);
  });

  it('Escape cancels without a command', () => {
    const doc = mirroredDocument();
    const tool = new MirrorTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    tool.pointer(down(80, 0));
    tool.pointer(down(80, 64));
    const output = tool.key('Escape');
    expect(output.commands).toHaveLength(0);
  });
});

describe('MeasureTool (T5.50)', () => {
  const make = () => new MeasureTool(() => 8);

  it('measures the snapped distance between two clicks', () => {
    const tool = make();
    const first = tool.pointer(down(16, 16));
    expect(first.preview).toEqual([]);
    expect(first.guide).toContain('second');
    const live = tool.pointer(move(80, 16));
    expect(live.preview).toHaveLength(1);
    expect(live.guide).toBe('Measure: 64.0 units');
    const done = tool.pointer(down(80, 16));
    expect(done.measured).toEqual([
      [16, 16, 0],
      [80, 16, 0],
    ]);
    expect(done.guide).toContain('64.0');
    expect(done.preview).toHaveLength(1);
  });

  it('snaps both endpoints to the grid', () => {
    const tool = make();
    tool.pointer(down(10, 10));
    const done = tool.pointer(down(30, 10));
    expect(done.measured).toEqual([
      [8, 8, 0],
      [32, 8, 0],
    ]);
  });

  it('keeps the measured line visible until the next measurement starts', () => {
    const tool = make();
    tool.pointer(down(0, 0));
    tool.pointer(down(64, 0));
    const idleMove = tool.pointer(move(200, 200));
    expect(idleMove.preview).toHaveLength(1);
    const restart = tool.pointer(down(200, 200));
    expect(restart.preview).toEqual([]);
    expect(restart.measured).toBeUndefined();
  });

  it('ignores the 3d view and says so', () => {
    const tool = make();
    const out = tool.pointer({ ...down(0, 0), view: '3d' });
    expect(out.guide).toContain('2D');
    expect(out.measured).toBeUndefined();
  });

  it('cancel resets to the first-point state', () => {
    const tool = make();
    tool.pointer(down(0, 0));
    tool.cancel();
    expect(tool.guideText()).toBe('Measure: click the first point');
  });
});

describe('ClipTool event scripts', () => {
  function clippedDocument(): MapDocument {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('target', [0, 0, 0], [64, 64, 64])),
    );
    return doc;
  }

  it('two clicks define a clip plane and Enter clips the selection', () => {
    const doc = clippedDocument();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    expect(tool.pointer(down(32, 0)).preview).toHaveLength(1);
    expect(tool.pointer(move(32, 64)).preview).toHaveLength(1);
    const defined = tool.pointer(down(32, 64));
    // The line plus the direction arrow added in T3.6.
    expect(defined.preview!.length).toBeGreaterThan(1);
    const output = tool.key('Enter');
    expect(output.commands).toHaveLength(1);
    expect(output.preview).toEqual([]);
    let edited = doc;
    for (const command of output.commands) edited = applyPatch(edited, command.run(edited));
    const clipped = edited.nodes.get('target') as BrushNode;
    expect(validateBrush(analyzeBrush(clipped)).valid).toBe(true);
    expect(analyzeBrush(clipped).aabb?.min[0]).toBeCloseTo(32, 5);
    expect(output.selection?.has('target')).toBe(true);
  });

  it('clips in the xz and yz views with the view depth axis', () => {
    for (const view of ['xz', 'yz'] as const) {
      const doc = clippedDocument();
      const tool = new ClipTool(
        () => doc,
        () => 8,
      );
      tool.setSelection(['target']);
      const at = (a: number, b: number): ToolPointerEvent => ({
        ...down(0, 0),
        view,
        point: view === 'xz' ? [a, 32, b] : [32, a, b],
      });
      // A vertical line through the middle of the view: x = 32 in xz, y = 32 in yz.
      tool.pointer(at(32, 0));
      tool.pointer(at(32, 64));
      const output = tool.key('Enter');
      expect(output.commands).toHaveLength(1);
      let edited = doc;
      for (const command of output.commands) edited = applyPatch(edited, command.run(edited));
      const clipped = edited.nodes.get('target') as BrushNode;
      const analysis = analyzeBrush(clipped);
      expect(validateBrush(analysis).valid).toBe(true);
      expect(analysis.volume).toBeCloseTo(32 * 64 * 64, 4);
    }
  });

  it('Tab cycles front, back and both, and Escape cancels without a command', () => {
    const doc = clippedDocument();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    tool.pointer(down(32, 0));
    tool.pointer(down(32, 64));
    expect(tool.side).toBe('front');
    tool.key('Tab');
    expect(tool.side).toBe('back');
    tool.key('Tab');
    expect(tool.side).toBe('both');
    const cancelled = tool.key('Escape');
    expect(cancelled.commands).toEqual([]);
    expect(cancelled.preview).toEqual([]);
    expect(tool.key('Enter').commands).toEqual([]);
  });
});

describe('VertexTool event scripts', () => {
  function vertexDocument(): MapDocument {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('target', [0, 0, 0], [64, 64, 64])),
    );
    return doc;
  }

  function makeVertexTool(doc: MapDocument) {
    return new VertexTool(
      () => doc,
      () => 8,
      () => new Set(['target']),
    );
  }

  it('vertex snapping lands a dragged vertex exactly on another brush vertex (T5.49)', () => {
    let doc = vertexDocument();
    // A second brush whose corner sits off-grid near the drag path, in the
    // inward direction — outward vertex moves cannot extend a plane-first brush.
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('other', [50, 50, 0], [114, 114, 64])),
    );
    const tool = makeVertexTool(doc);
    // Grab the target's [64,64,z] corner region: nearest corner to (62,62).
    // Drag toward the other brush's [50,50] corner: the grid target (48,48) is
    // within tolerance of it, so the vertex must land exactly on 50,50.
    tool.pointer(down(62, 62));
    const moved = tool.pointer(move(46, 46));
    expect(moved.commands.length).toBeGreaterThan(0);
    let edited = doc;
    for (const command of moved.commands) edited = applyPatch(edited, command.run(edited));
    const analysis = analyzeBrush(edited.nodes.get('target') as BrushNode);
    const verts = extractWireframe(analysis.polygons).vertices;
    // The grabbed corner was near [64,64,*]: after the snap one vertex sits
    // exactly on x=50, y=50 — off the grid-8 lines the drag would otherwise follow.
    expect(verts.some((v) => Math.abs(v[0] - 50) < 1e-6 && Math.abs(v[1] - 50) < 1e-6)).toBe(true);
  });

  it('ctrl+click removes a vertex through an undoable command (T5.49)', () => {
    // Truncate the [0,0,0] corner first so removal has a plane to drop.
    const base = brush('target', [0, 0, 0], [64, 64, 64]);
    const truncatedBase = moveVertices(base, [[0, 0, 0]], [8, 8, 8]);
    if (!truncatedBase.ok) throw new Error('truncation setup failed');
    let doc = createEmptyDocument();
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, truncatedBase.value));
    const tool = makeVertexTool(doc);
    const edited = doc;
    // Ctrl+click the moved vertex: it sits near (10-ish, 10-ish) in xy.
    const before = analyzeBrush(edited.nodes.get('target') as BrushNode);
    const corner = extractWireframe(before.polygons).vertices.find(
      (v) => v[0] > 2 && v[0] < 32 && v[1] > 2 && v[1] < 32,
    );
    expect(corner).toBeDefined();
    const removal = tool.pointer({ ...down(corner![0], corner![1]), ctrl: true });
    expect(removal.commands).toHaveLength(1);
    let removedDoc = edited;
    for (const command of removal.commands)
      removedDoc = applyPatch(removedDoc, command.run(removedDoc));
    const after = analyzeBrush(removedDoc.nodes.get('target') as BrushNode);
    expect(validateBrush(after).valid).toBe(true);
    expect(after.volume).toBeGreaterThan(before.volume);
  });

  it('ctrl+click on a plain cube vertex is rejected as a degenerate edit (T5.49)', () => {
    const doc = vertexDocument();
    const tool = makeVertexTool(doc);
    const removal = tool.pointer({ ...down(2, 2), ctrl: true });
    expect(removal.commands).toHaveLength(0);
    expect(removal.invalid?.length).toBeGreaterThan(0);
  });

  it('vertex snapping ignores vertices of hidden brushes (T5.49)', () => {
    let doc = vertexDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('other', [50, 50, 0], [114, 114, 64])),
    );
    const tool = new VertexTool(
      () => doc,
      () => 8,
      () => new Set(['target']),
      undefined,
      undefined,
      undefined,
      (id) => ({ hidden: id === 'other', locked: false }),
    );
    tool.pointer(down(62, 62));
    const moved = tool.pointer(move(46, 46));
    if (moved.commands.length === 0) return;
    let edited = doc;
    for (const command of moved.commands) edited = applyPatch(edited, command.run(edited));
    const analysis = analyzeBrush(edited.nodes.get('target') as BrushNode);
    const verts = extractWireframe(analysis.polygons).vertices;
    // The hidden brush no longer attracts: the drag lands on the grid (48,48)
    // instead of the hidden vertex at (50,50).
    expect(verts.some((v) => Math.abs(v[0] - 50) < 1e-6 && Math.abs(v[1] - 50) < 1e-6)).toBe(false);
  });

  it('vertex snapping does not engage far from any vertex (T5.49)', () => {
    const doc = vertexDocument();
    const tool = makeVertexTool(doc);
    tool.pointer(down(2, 2));
    const moved = tool.pointer(move(20, 20));
    if (moved.commands.length === 0) return;
    let edited = doc;
    for (const command of moved.commands) edited = applyPatch(edited, command.run(edited));
    const analysis = analyzeBrush(edited.nodes.get('target') as BrushNode);
    const verts = extractWireframe(analysis.polygons).vertices;
    // Grid-only: x and y of every moved vertex stay multiples of 8.
    expect(verts.every((v) => v[0] % 8 === 0 && v[1] % 8 === 0)).toBe(true);
  });

  it('dragging near a corner moves the vertex with an undoable command', () => {
    const doc = vertexDocument();
    const tool = makeVertexTool(doc);
    const down1 = tool.pointer(down(2, 2));
    expect(down1.commands).toHaveLength(0);
    const moved = tool.pointer(move(10, 10));
    expect(moved.commands).toHaveLength(1);
    let edited = doc;
    for (const command of moved.commands) edited = applyPatch(edited, command.run(edited));
    const analysis = analyzeBrush(edited.nodes.get('target') as BrushNode);
    expect(validateBrush(analysis).valid).toBe(true);
    expect(analysis.volume).toBeLessThan(analyzeBrush(doc.nodes.get('target') as BrushNode).volume);
    tool.pointer(up(10, 10));
  });

  it('shows handle dots while idle and marks the hovered one (T1.8)', () => {
    const doc = vertexDocument();
    const tool = makeVertexTool(doc);
    // Far from every handle: all dots are idle.
    const idle = tool.pointer(move(200, 200));
    expect(idle.handles!.length).toBe(8);
    expect(idle.handles!.every((h) => h.state === 0)).toBe(true);
    // Near the corner vertex at (0, 0, 64)-ish in the top view: one hover dot.
    const hovered = tool.pointer({ ...move(2, 2), tolerance: 4 });
    expect(hovered.handles!.filter((h) => h.state === 1)).toHaveLength(1);
    // In edge mode the hovered edge is also a vp-select preview segment.
    tool.toggleVertexEdge();
    const edge = tool.pointer({ ...move(32, 0), point: [32, 0, 64], tolerance: 4 });
    expect(edge.handles!.length).toBe(12);
    if (edge.handles!.some((h) => h.state === 1)) {
      expect(edge.preview!.length).toBe(1);
    }
  });

  it('a rejected drag produces no command and dashed invalid segments', () => {
    const doc = vertexDocument();
    const tool = makeVertexTool(doc);
    tool.pointer(down(2, 2));
    const output = tool.pointer(move(200, 200));
    expect(output.commands).toHaveLength(0);
    expect(output.invalid!.length).toBeGreaterThan(0);
  });

  it('V toggles between vertex and edge submodes and edge drag moves both endpoints', () => {
    const doc = vertexDocument();
    const tool = makeVertexTool(doc);
    expect(tool.submode).toBe('vertex');
    tool.toggleVertexEdge();
    expect(tool.submode).toBe('edge');
    // The front-top edge runs along x at y=0, z=64: grab its midpoint.
    tool.pointer({ ...down(32, 0), point: [32, 0, 64] });
    const moved = tool.pointer({ ...move(32, 8), point: [32, 8, 64] });
    expect(moved.commands).toHaveLength(1);
  });
});

describe('BrushTool grid lock and feedback (T1.2)', () => {
  function makeTool(grid: number) {
    const doc = createEmptyDocument();
    return {
      doc,
      tool: new BrushTool(
        () => doc,
        () => grid,
      ),
    };
  }

  it('reports the snapped cursor on idle moves in a 2D view', () => {
    const { tool } = makeTool(8);
    const out = tool.pointer({ ...move(5, 13), point: [5, 13, 0] });
    expect(out.cursor).toEqual([8, 16, 0]);
  });

  it('reports no cursor in the 3D view', () => {
    const { tool } = makeTool(8);
    const out = tool.pointer({ ...move(5, 13), view: '3d', point: [5, 13, 0] });
    expect(out.cursor ?? null).toBeNull();
  });

  it('reports the measure box while drawing', () => {
    const { tool } = makeTool(8);
    tool.pointer(down(0, 0));
    const out = tool.pointer({ ...move(70, 40), point: [70, 40, 0] });
    expect(out.measure).toEqual({ min: [0, 0, -32], max: [72, 40, 32] });
  });

  it('every bound of a painted brush is a grid multiple at large grid sizes', () => {
    for (const grid of [8, 64, 128]) {
      const { doc, tool } = makeTool(grid);
      // Deliberately off-grid pointer positions.
      const commands = runScript(tool, [
        { ...down(3, 3), point: [3, 3, 0] },
        { ...move(101, 69), point: [101, 69, 0] },
        { ...up(101, 69), point: [101, 69, 0] },
      ]);
      expect(commands).toHaveLength(1);
      const patched = applyPatch(doc, commands[0]!.run(doc));
      const created = [...patched.nodes.values()].find((node) => node.kind === 'brush');
      expect(created?.kind).toBe('brush');
      if (created?.kind === 'brush') {
        const box = analyzeBrush(created).aabb!;
        for (const axis of [0, 1, 2] as const) {
          expect((box.min[axis]! / grid) % 1, `min axis ${axis} grid ${grid}`).toBeCloseTo(0, 9);
          expect((box.max[axis]! / grid) % 1, `max axis ${axis} grid ${grid}`).toBeCloseTo(0, 9);
        }
        // The depth is at least 64 even at large grids.
        expect(box.max[2]! - box.min[2]!).toBeGreaterThanOrEqual(64);
      }
    }
  });

  it('clears cursor and measure when the tool is cancelled', () => {
    const { tool } = makeTool(8);
    tool.pointer(down(0, 0));
    tool.pointer({ ...move(64, 64), point: [64, 64, 0] });
    tool.cancel();
    const out = tool.pointer({ ...move(64, 64), view: '3d', point: [64, 64, 0] });
    expect(out.measure ?? null).toBeNull();
  });
});

describe('editing feedback (T1.7)', () => {
  it('a select move drag reports the dragged brushes from down to up', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    const downOut = tool.pointer(down(32, 32));
    expect(downOut.editing?.has('a')).toBe(true);
    const upOut = tool.pointer(up(32, 32));
    expect(upOut.editing?.size).toBe(0);
  });

  function applyCommandsLocal(doc: MapDocument, commands: Command[]): MapDocument {
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    return next;
  }

  it('Shift during a move drag constrains to the dominant axis (T375.4)', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.setSelection(['a']);
    // Drag mostly in x with a smaller y component, Shift held: only x applies.
    const commands = runScript(tool, [
      down(32, 32),
      { ...move(96, 48), shift: true },
      { ...up(96, 48), shift: true },
    ]);
    const next = applyCommandsLocal(doc, commands);
    const box = analyzeBrush(next.nodes.get('a') as BrushNode).aabb!;
    expect(box.min[0]).toBe(64);
    expect(box.min[1] ?? 0 + 0).toBeCloseTo(0, 9);
  });

  it('the constraint follows the dominant axis when it flips (T375.4)', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.setSelection(['a']);
    // The drag ends dominantly vertical: y applies, x does not.
    const commands = runScript(tool, [
      down(32, 32),
      { ...move(48, 112), shift: true },
      { ...up(48, 112), shift: true },
    ]);
    const next = applyCommandsLocal(doc, commands);
    const box = analyzeBrush(next.nodes.get('a') as BrushNode).aabb!;
    expect(box.min[0] ?? 0 + 0).toBeCloseTo(0, 9);
    expect(box.min[1]).toBe(80);
  });

  it('without Shift the same drag moves in both axes (T375.4)', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.setSelection(['a']);
    const commands = runScript(tool, [down(32, 32), move(96, 48), up(96, 48)]);
    const next = applyCommandsLocal(doc, commands);
    const box = analyzeBrush(next.nodes.get('a') as BrushNode).aabb!;
    expect(box.min[0]).toBe(64);
    expect(box.min[1]).toBe(16);
  });

  it('a scale drag reports the selection and clears on up', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.setSelection(['a']);
    const downOut = tool.pointer(down(64, 64));
    expect(downOut.editing?.has('a')).toBe(true);
    expect(tool.pointer(up(64, 64)).editing?.size).toBe(0);
  });

  it('a box-select drag reports no editing', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    const downOut = tool.pointer(down(-10, -10));
    expect(downOut.editing).toBeUndefined();
  });

  it('a vertex drag reports the edited brush and clears on up', () => {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('target', [0, 0, 0], [64, 64, 64])),
    );
    const tool = new VertexTool(
      () => doc,
      () => 8,
      () => new Set(['target']),
    );
    const downOut = tool.pointer(down(2, 2));
    expect(downOut.editing?.has('target')).toBe(true);
    const upOut = tool.pointer(up(2, 2));
    expect(upOut.editing?.size).toBe(0);
  });

  it('a vertex down on empty space reports no editing', () => {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('target', [0, 0, 0], [64, 64, 64])),
    );
    const tool = new VertexTool(
      () => doc,
      () => 8,
      () => new Set(['target']),
    );
    const downOut = tool.pointer(down(400, 400));
    expect(downOut.editing).toBeUndefined();
  });
});

describe('resize grid snapping (T1.10)', () => {
  function scaleDrag(grid: number, from: [number, number], to: [number, number], steps = 1) {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, grid);
    tool.setSelection(['a']);
    tool.pointer(down(64, 64));
    const commands: Command[] = [];
    for (let i = 1; i <= steps; i++) {
      const x = from[0] + ((to[0] - from[0]) * i) / steps;
      const y = from[1] + ((to[1] - from[1]) * i) / steps;
      const out = tool.pointer(move(x, y));
      commands.push(...out.commands);
    }
    tool.pointer(up(to[0], to[1]));
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    return analyzeBrush(next.nodes.get('a') as BrushNode).aabb!;
  }

  it('the moved corner lands on grid multiples for several grid sizes', () => {
    for (const grid of [1, 8, 32, 64]) {
      // Dragging off-grid snaps: (100, 100) at grid 64 becomes (128, 128)
      // only if 100 rounds to 128 — snap rounds to nearest, so 64 or 128.
      const box = scaleDrag(grid, [64, 64], [100, 100]);
      const onGrid = (x: number) => {
        const rest = Math.abs(x % grid);
        return rest < 1e-6 || grid - rest < 1e-6;
      };
      expect(onGrid(box.max[0]!)).toBe(true);
      expect(onGrid(box.max[1]!)).toBe(true);
      // The anchored corner never moves.
      expect(box.min[0]! + 0).toBe(0);
      expect(box.min[1]! + 0).toBe(0);
    }
  });

  it('the size never shrinks below one grid step and never crosses the anchor', () => {
    const box = scaleDrag(32, [64, 64], [-500, -500]);
    expect(box.max[0]! - box.min[0]!).toBeGreaterThanOrEqual(32);
    expect(box.max[1]! - box.min[1]!).toBeGreaterThanOrEqual(32);
    expect(box.min[0]! + 0).toBe(0);
    expect(box.min[1]! + 0).toBe(0);
  });

  it('a long drag ends within a tolerance of the direct step', () => {
    const direct = scaleDrag(8, [64, 64], [128, 128], 1);
    const long = scaleDrag(8, [64, 64], [128, 128], 16);
    for (const axis of [0, 1, 2]) {
      expect(Math.abs(long.max[axis]! - direct.max[axis]!)).toBeLessThan(1e-6);
      expect(Math.abs(long.min[axis]! - direct.min[axis]!)).toBeLessThan(1e-6);
    }
  });
});

describe('vertex/edge/face absolute grid snapping (T1.11)', () => {
  function vertexDocAt(min: [number, number, number], max: [number, number, number]) {
    let doc = createEmptyDocument();
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush('target', min, max)));
    return doc;
  }

  // The editor executes each command right away, so the document the tool
  // reads stays in sync with the drag; the harness does the same.
  function makeToolHolder(start: MapDocument, handleSize = 14) {
    const holder = { doc: start };
    const tool = new VertexTool(
      () => holder.doc,
      () => 8,
      () => new Set(['target']),
      () => handleSize,
    );
    const apply = (commands: readonly Command[]) => {
      for (const command of commands) {
        holder.doc = applyPatch(holder.doc, command.run(holder.doc));
      }
    };
    return { tool, apply, holder };
  }

  it('an off-grid vertex lands on the grid with its first step', () => {
    // The box corner (3, 5) is off the grid-8 lines. Dragging it toward
    // x = 11 snaps the reference point to x = 8, not x = 11.
    const { tool, apply, holder } = makeToolHolder(vertexDocAt([3, 5, 0], [67, 69, 64]));
    const downOut = tool.pointer({ ...down(3, 5), tolerance: 4 });
    expect(downOut.editing?.has('target')).toBe(true);
    // The snapped cursor sits on the grid line x = 8.
    const moved = tool.pointer(move(11, 5));
    expect(moved.cursor![0]).toBe(8);
    expect(moved.commands).toHaveLength(1);
    apply(moved.commands);
    const analysis = analyzeBrush(holder.doc.nodes.get('target') as BrushNode);
    const xs = extractWireframe(analysis.polygons).vertices.map((v) => v[0]!);
    // The grabbed vertex joined the grid at x = 8; nothing sits at x = 11.
    expect(xs.some((x) => Math.abs(x - 8) < 1e-6)).toBe(true);
    expect(xs.every((x) => Math.abs(x - 11) > 1e-6)).toBe(true);
  });

  it('reports the snapped cursor and the measure box during a drag', () => {
    const { tool } = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]));
    // Face mode: the whole x = 0 face moves, so the size box follows.
    tool.submode = 'face';
    tool.pointer({ ...down(2, 32), tolerance: 6 });
    const moved = tool.pointer(move(18, 32));
    expect(moved.cursor).toBeDefined();
    // The face vertex nearest the cursor dragged towards x=18 snaps to x=16.
    expect(moved.cursor![0]).toBe(16);
    expect(moved.measure).not.toBeNull();
    expect(moved.measure!.min[0]!).toBeCloseTo(16, 4);
    expect(moved.measure!.max[0]! - moved.measure!.min[0]!).toBeCloseTo(64 - 16, 4);
  });

  it('the active dot sits on the moved vertex during the drag (T15.3)', () => {
    const { tool, apply, holder } = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]));
    tool.pointer(down(0, 0));
    const moved = tool.pointer(move(16, 16));
    const active = moved.handles!.filter((h) => h.state === 2);
    expect(active).toHaveLength(1);
    // The dot is at the vertex's new position, not where it was before the
    // step's command ran.
    expect(active[0]!.point[0]).toBeCloseTo(16, 6);
    expect(active[0]!.point[1]).toBeCloseTo(16, 6);
    // After the command runs, the document's dots agree with the output.
    apply(moved.commands);
    const fromDocument = tool.handleDots().filter((h) => h.state === 2);
    expect(fromDocument[0]!.point).toEqual(active[0]!.point);
    void holder;
  });

  it('the edge dot follows the moved edge midpoint (T15.3)', () => {
    const { tool } = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]));
    tool.toggleVertexEdge();
    // The edge x = 0 along y in the top view has its midpoint at (0, 32).
    tool.pointer(down(0, 32));
    const moved = tool.pointer(move(-16, 32));
    const active = moved.handles!.filter((h) => h.state === 2);
    expect(active).toHaveLength(1);
    expect(active[0]!.point[0]).toBeCloseTo(-16, 6);
    expect(active[0]!.point[1]).toBeCloseTo(32, 6);
  });

  it('the hit radius is half the handle size (T15.3)', () => {
    // Tolerance 4 means 1 world unit per CSS px; the default 14 px dot has
    // a 7 px radius.
    const near = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]));
    expect(near.tool.pointer(down(6, 0)).editing?.has('target')).toBe(true);
    const far = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]));
    expect(far.tool.pointer(down(9, 0)).editing).toBeUndefined();
    // Doubling the handle size doubles the radius.
    const large = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]), 28);
    expect(large.tool.pointer(down(12, 0)).editing?.has('target')).toBe(true);
  });

  it('a rejected step keeps the last valid measure and up clears both', () => {
    const { tool, apply } = makeToolHolder(vertexDocAt([0, 0, 0], [64, 64, 64]));
    tool.pointer(down(2, 2));
    const valid = tool.pointer(move(10, 10));
    expect(valid.measure).not.toBeNull();
    apply(valid.commands);
    const rejected = tool.pointer(move(200, 200));
    expect(rejected.invalid!.length).toBeGreaterThan(0);
    expect(rejected.measure).toEqual(valid.measure);
    const upOut = tool.pointer(up(200, 200));
    expect(upOut.cursor).toBeNull();
    expect(upOut.measure).toBeNull();
  });
});

describe('SelectTool entity hit volumes (T3.1)', () => {
  const LARGE_BOUNDS = {
    min: [-16, -16, -24] as [number, number, number],
    max: [16, 16, 32] as [number, number, number],
  };

  function docWithEntity(): { doc: MapDocument; entityId: string } {
    let doc = createEmptyDocument();
    const { patch, id } = createPointEntityPatch(
      doc,
      'info_player_start',
      [100, 0, 0],
      doc.worldspawn,
    );
    doc = applyPatch(doc, patch);
    return { doc, entityId: id };
  }

  function docWithBrushAndEntity(): { doc: MapDocument; entityId: string } {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('wall', [0, 0, 0], [128, 64, 64])),
    );
    const { patch, id } = createPointEntityPatch(
      doc,
      'info_player_start',
      [100, 32, 32],
      doc.worldspawn,
    );
    doc = applyPatch(doc, patch);
    return { doc, entityId: id };
  }

  const bigBounds = () => LARGE_BOUNDS;

  it('2D picking uses the provided entity bounds instead of a fixed +/-8 box', () => {
    const { doc, entityId } = docWithEntity();
    const tool = new SelectTool(
      () => doc,
      8,
      undefined,
      undefined,
      undefined,
      undefined,
      bigBounds,
    );
    // x = 112 is 12 units from the origin: outside the old +/-8 box, inside
    // the +/-16 definition box.
    expect([...(tool.pointer(down(112, 0)).selection ?? [])]).toEqual([entityId]);
  });

  it('2D picking falls back to the +/-8 box without a provider', () => {
    const { doc, entityId } = docWithEntity();
    const tool = new SelectTool(() => doc, 8);
    // x = 113 is outside center +/- (8 + tolerance 4) = 112.
    expect(tool.pointer(down(113, 0)).selection ?? null).toBeNull();
    expect([...(tool.pointer(down(104, 0)).selection ?? [])]).toEqual([entityId]);
  });

  it('3D ray picking uses the provided entity bounds', () => {
    const { doc, entityId } = docWithEntity();
    const tool = new SelectTool(
      () => doc,
      8,
      undefined,
      undefined,
      undefined,
      undefined,
      bigBounds,
    );
    // A ray along -x through y=0 z=20 hits the +/-16 x box at z<=32 but not
    // the old +/-8 box (z=20 > 8).
    const hit = tool.pointer({
      ...down(0, 0),
      view: '3d',
      point: [200, 0, 20] as [number, number, number],
      direction: [-1, 0, 0] as [number, number, number],
    });
    expect([...(hit.selection ?? [])]).toEqual([entityId]);
  });

  it('repeated plain clicks cycle overlapping brush and entity hits in 3D', () => {
    const { doc, entityId } = docWithBrushAndEntity();
    const tool = new SelectTool(
      () => doc,
      8,
      undefined,
      undefined,
      undefined,
      undefined,
      bigBounds,
    );
    // Ray along -x through the brush (z=32 is inside the brush z 0..64 and
    // inside the entity z 32-24=8..64) hits both.
    const click = () => ({
      ...down(0, 0),
      view: '3d' as const,
      point: [200, 32, 32] as [number, number, number],
      direction: [-1, 0, 0] as [number, number, number],
    });
    const first = [...(tool.pointer(click()).selection ?? [])];
    expect(first).toEqual(['wall']);
    tool.pointer({ ...click(), type: 'up' });
    tool.pointer(click());
    const second = [...(tool.pointer({ ...click(), type: 'up' }).selection ?? [])];
    expect(second).toEqual([entityId]);
    tool.pointer(click());
    const third = [...(tool.pointer({ ...click(), type: 'up' }).selection ?? [])];
    expect(third).toEqual(['wall']);
  });

  it('2D edge-first ordering keeps overlapped entities reachable by cycling', () => {
    // The entity sits right on the brush's right edge: a click at x=124 is
    // within tolerance 4 of the edge at x=128 and inside the entity box
    // x 112..144. The brush edge wins the first click, but the entity stays
    // in the candidate list instead of being suppressed (T3.1).
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('wall', [0, 0, 0], [128, 64, 64])),
    );
    const { patch, id: entityId } = createPointEntityPatch(
      doc,
      'info_player_start',
      [128, 32, 32],
      doc.worldspawn,
    );
    doc = applyPatch(doc, patch);
    const tool = new SelectTool(
      () => doc,
      8,
      undefined,
      undefined,
      undefined,
      undefined,
      bigBounds,
    );
    expect([...(tool.pointer(down(124, 32)).selection ?? [])]).toEqual(['wall']);
    tool.pointer(up(124, 32));
    tool.pointer(down(124, 32));
    expect([...(tool.pointer(up(124, 32)).selection ?? [])]).toEqual([entityId]);
  });

  it('selection bounds use the provided entity bounds', () => {
    const { doc, entityId } = docWithEntity();
    const box = selectionBounds(doc, new Set([entityId]), bigBounds);
    expect(box?.min[0]).toBe(84);
    expect(box?.max[2]).toBe(32);
    const fallback = selectionBounds(doc, new Set([entityId]));
    expect(fallback?.min[0]).toBe(92);
  });

  it('marquee box selection uses the provided entity bounds', () => {
    const { doc, entityId } = docWithEntity();
    const tool = new SelectTool(
      () => doc,
      8,
      undefined,
      undefined,
      undefined,
      undefined,
      bigBounds,
    );
    // Drag a box covering x 70..90, y -30..4: overlaps the +/-16 entity box
    // (x 84..116) but not the old +/-8 box (x 92..108). The start point is
    // outside the entity pick box so the drag becomes a marquee.
    tool.pointer(down(70, -30));
    tool.pointer(move(90, 4));
    const selection = tool.pointer(up(90, 4)).selection;
    expect([...(selection ?? [])]).toEqual([entityId]);
  });
});

describe('SelectTool rotate behavior (T3.3)', () => {
  function docWithRect(): MapDocument {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('rect', [0, 0, 0], [128, 64, 64])),
    );
    return doc;
  }

  function applyCommands(doc: MapDocument, commands: Command[]): MapDocument {
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    return next;
  }

  /** The xy aabb extents of a [0,0]x[128,64] rectangle rotated by degrees about (64,32). */
  function rotatedExtents(degrees: number): [number, number] {
    const rad = (degrees * Math.PI) / 180;
    const hx = 64 * Math.abs(Math.cos(rad)) + 32 * Math.abs(Math.sin(rad));
    const hy = 64 * Math.abs(Math.sin(rad)) + 32 * Math.abs(Math.cos(rad));
    return [2 * hx, 2 * hy];
  }

  /** A point at the given angle (degrees) and radius from the selection centre (64,32). */
  function atAngle(degrees: number, radius = 32): [number, number] {
    const rad = (degrees * Math.PI) / 180;
    return [64 + radius * Math.cos(rad), 32 + radius * Math.sin(rad)];
  }

  function selectRect(tool: SelectTool): void {
    tool.pointer(down(64, 32));
    tool.pointer(up(64, 32));
  }

  it('rotate behavior drags rotate immediately and snap to 15 degrees', () => {
    const doc = docWithRect();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'rotate';
    selectRect(tool);
    // Drag from angle 0 to angle 20: the applied rotation snaps to 15.
    const [x0, y0] = atAngle(0);
    const [x1, y1] = atAngle(20);
    const commands = runScript(tool, [down(x0, y0), move(x1, y1), up(x1, y1)]);
    expect(commands.length).toBeGreaterThan(0);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('rect') as BrushNode).aabb!;
    const [expectX, expectY] = rotatedExtents(15);
    const [wrongX] = rotatedExtents(20);
    expect(box.max[0]! - box.min[0]!).toBeCloseTo(expectX, 1);
    expect(box.max[1]! - box.min[1]!).toBeCloseTo(expectY, 1);
    expect(Math.abs(box.max[0]! - box.min[0]! - wrongX)).toBeGreaterThan(1);
  });

  it('small drags accumulate raw angle instead of snapping each step to zero', () => {
    const doc = docWithRect();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'rotate';
    selectRect(tool);
    const [x0, y0] = atAngle(0);
    const events: ToolPointerEvent[] = [down(x0, y0)];
    // Three moves of 6 degrees each: raw total 18, snapped 15. Per-step
    // snapping would keep resetting to zero and rotate nothing.
    for (const angle of [6, 12, 18]) {
      const [x, y] = atAngle(angle);
      events.push(move(x, y));
    }
    const [xe, ye] = atAngle(18);
    events.push(up(xe, ye));
    const commands = runScript(tool, events);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('rect') as BrushNode).aabb!;
    const [expectX] = rotatedExtents(15);
    expect(box.max[0]! - box.min[0]!).toBeCloseTo(expectX, 1);
  });

  it('a configured snap angle applies instead of 15 degrees (T375.3)', () => {
    const doc = docWithRect();
    const tool = new SelectTool(
      () => doc,
      8,
      () => false,
      () => {},
      () => false,
      () => null,
      undefined,
      () => 45,
    );
    tool.behavior = 'rotate';
    selectRect(tool);
    const [x0, y0] = atAngle(0);
    const [x1, y1] = atAngle(20);
    // 20 degrees rounds to 0 at a 45-degree snap: nothing rotates.
    const commands = runScript(tool, [down(x0, y0), move(x1, y1), up(x1, y1)]);
    expect(commands).toHaveLength(0);
    // Dragging to 40 rounds to 45.
    const [x2, y2] = atAngle(40);
    const commands2 = runScript(tool, [down(x0, y0), move(x2, y2), up(x2, y2)]);
    const next = applyCommands(doc, commands2);
    const box = analyzeBrush(next.nodes.get('rect') as BrushNode).aabb!;
    const [expectX] = rotatedExtents(45);
    expect(box.max[0]! - box.min[0]!).toBeCloseTo(expectX, 1);
  });

  it('a zero snap angle disables snapping entirely (T375.3)', () => {
    const doc = docWithRect();
    const tool = new SelectTool(
      () => doc,
      8,
      () => false,
      () => {},
      () => false,
      () => null,
      undefined,
      () => 0,
    );
    tool.behavior = 'rotate';
    selectRect(tool);
    const [x0, y0] = atAngle(0);
    const [x1, y1] = atAngle(20);
    const commands = runScript(tool, [down(x0, y0), move(x1, y1), up(x1, y1)]);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('rect') as BrushNode).aabb!;
    const [expectX] = rotatedExtents(20);
    expect(box.max[0]! - box.min[0]!).toBeCloseTo(expectX, 1);
  });

  it('Alt disables snapping for the drag', () => {
    const doc = docWithRect();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'rotate';
    selectRect(tool);
    const [x0, y0] = atAngle(0);
    const [x1, y1] = atAngle(20);
    const commands = runScript(tool, [
      down(x0, y0),
      { ...move(x1, y1), alt: true },
      { ...up(x1, y1), alt: true },
    ]);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('rect') as BrushNode).aabb!;
    const [expectX] = rotatedExtents(20);
    expect(box.max[0]! - box.min[0]!).toBeCloseTo(expectX, 1);
  });

  it('one drag merges into one undo step', () => {
    const doc = docWithRect();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'rotate';
    selectRect(tool);
    const [x0, y0] = atAngle(0);
    const [x1, y1] = atAngle(30);
    const [x2, y2] = atAngle(45);
    const commands = runScript(tool, [down(x0, y0), move(x1, y1), move(x2, y2), up(x2, y2)]);
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.every((command) => command.mergeKey === commands[0]!.mergeKey)).toBe(true);
  });

  it('rotate behavior does not rotate in the 3D view', () => {
    const doc = docWithRect();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'rotate';
    selectRect(tool);
    const commands = runScript(tool, [
      {
        ...down(0, 0),
        view: '3d',
        point: [200, 32, 32] as [number, number, number],
        direction: [-1, 0, 0] as [number, number, number],
      },
      {
        ...move(0, 0),
        view: '3d',
        point: [190, 40, 32] as [number, number, number],
        direction: [-1, 0, 0] as [number, number, number],
      },
      {
        ...up(0, 0),
        view: '3d',
        point: [190, 40, 32] as [number, number, number],
        direction: [-1, 0, 0] as [number, number, number],
      },
    ]);
    expect(commands).toHaveLength(0);
  });

  it('rotate behavior drags do not move the selection', () => {
    const doc = docWithRect();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'rotate';
    selectRect(tool);
    // A drag straight along +x rotates around the center instead of moving;
    // a pure move would only translate. Verify the center stays put.
    const commands = runScript(tool, [down(64, 32), move(112, 32), up(112, 32)]);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('rect') as BrushNode).aabb!;
    const cx = (box.min[0]! + box.max[0]!) / 2;
    const cy = (box.min[1]! + box.max[1]!) / 2;
    expect(cx).toBeCloseTo(64, 6);
    expect(cy).toBeCloseTo(32, 6);
  });
});

describe('SelectTool scale behavior (T3.4)', () => {
  function docWithBox(): MapDocument {
    let doc = createEmptyDocument();
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush('box', [0, 0, 0], [64, 64, 64])));
    return doc;
  }

  function applyCommands(doc: MapDocument, commands: Command[]): MapDocument {
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    return next;
  }

  function selectBox(tool: SelectTool): void {
    tool.pointer(down(32, 32));
    tool.pointer(up(32, 32));
  }

  it('emits bounding-box handle dots in scale behavior', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    const out = tool.pointer(move(200, 200));
    // 8 corners + 12 edge centres of the bounding box.
    expect(out.handles).toHaveLength(20);
  });

  it('corner handles scale both in-plane axes around the opposite corner', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    // Drag the corner at (64,64) halfway towards the opposite corner (0,0):
    // snapped to grid positions, (64,64) -> (32,32) halves both axes.
    const commands = runScript(tool, [down(64, 64), move(32, 32), up(32, 32)]);
    expect(commands.length).toBeGreaterThan(0);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('box') as BrushNode).aabb!;
    expect(box.min[0]).toBeCloseTo(0, 6);
    expect(box.min[1]).toBeCloseTo(0, 6);
    expect(box.max[0]).toBeCloseTo(32, 6);
    expect(box.max[1]).toBeCloseTo(32, 6);
    // The z axis is not in the xy view plane: unchanged.
    expect(box.max[2]).toBeCloseTo(64, 6);
  });

  it('edge handles scale one axis around the opposite edge', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    // The right edge centre in the xy view is at (64, 32). Dragging it to
    // (32, 32) halves x; y stays 64.
    const commands = runScript(tool, [down(64, 32), move(32, 32), up(32, 32)]);
    expect(commands.length).toBeGreaterThan(0);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('box') as BrushNode).aabb!;
    expect(box.max[0]).toBeCloseTo(32, 6);
    expect(box.min[0]).toBeCloseTo(0, 6);
    expect(box.max[1]).toBeCloseTo(64, 6);
  });

  it('prevents scaling across the anchor or below one grid step', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    // Dragging the corner past the opposite corner clamps to one grid step.
    const commands = runScript(tool, [down(64, 64), move(-64, -64), up(-64, -64)]);
    const next = applyCommands(doc, commands);
    const box = analyzeBrush(next.nodes.get('box') as BrushNode).aabb!;
    expect(box.max[0]! - box.min[0]!).toBeGreaterThanOrEqual(8);
    expect(box.max[0]).toBeCloseTo(8, 6);
  });

  it('texture lock ON leaves texture parameters unchanged when scaling', () => {
    const doc = docWithBox();
    const tool = new SelectTool(
      () => doc,
      8,
      () => true,
    );
    tool.behavior = 'scale';
    selectBox(tool);
    const commands = runScript(tool, [down(64, 64), move(32, 32), up(32, 32)]);
    const next = applyCommands(doc, commands);
    const scaled = next.nodes.get('box') as BrushNode;
    for (const face of scaled.faces) {
      expect([...face.tex.scale]).toEqual([1, 1]);
    }
  });

  it('texture lock OFF stretches texture parameters with the geometry', () => {
    const doc = docWithBox();
    const tool = new SelectTool(
      () => doc,
      8,
      () => false,
    );
    tool.behavior = 'scale';
    selectBox(tool);
    const commands = runScript(tool, [down(64, 64), move(32, 32), up(32, 32)]);
    const next = applyCommands(doc, commands);
    const scaled = next.nodes.get('box') as BrushNode;
    // Halving the brush in x and y stretches the texture: the solved scales
    // become smaller on faces whose texture axes involve x or y. At least
    // one face must have a halved scale component.
    const halved = scaled.faces.some(
      (face) =>
        Math.abs(face.tex.scale[0] - 0.5) < 0.05 || Math.abs(face.tex.scale[1] - 0.5) < 0.05,
    );
    expect(halved).toBe(true);
  });

  it('mid-drag handle dots reflect the drag-preview bounds, not the pre-drag document (T35.1)', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    tool.pointer(down(64, 64));
    const out = tool.pointer(move(32, 32));
    // The move emits a command halving the box in x/y. The handles in the
    // same output must describe the box the command produces: a corner at
    // the drag target (32,32) and no corner left at (64,64). Emitting the
    // pre-command document bounds is the T15.3-class lag.
    expect(out.commands.length).toBeGreaterThan(0);
    expect(out.handles).toBeDefined();
    const atTarget = out.handles!.filter(
      (h) => Math.abs(h.point[0]! - 32) < 1e-6 && Math.abs(h.point[1]! - 32) < 1e-6,
    );
    const atOriginal = out.handles!.filter(
      (h) => Math.abs(h.point[0]! - 64) < 1e-6 && Math.abs(h.point[1]! - 64) < 1e-6,
    );
    expect(atTarget.length).toBeGreaterThan(0);
    expect(atOriginal).toHaveLength(0);
  });

  it('the dragged scale handle stays active at its moving position (T35.1)', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    tool.pointer(down(64, 64));
    const out = tool.pointer(move(32, 32));
    const active = out.handles!.filter((h) => h.state === 2);
    expect(active.length).toBeGreaterThan(0);
    for (const dot of active) {
      expect(Math.abs(dot.point[0]! - 32)).toBeLessThan(1e-6);
      expect(Math.abs(dot.point[1]! - 32)).toBeLessThan(1e-6);
    }
  });

  it('handles track the document across a multi-step drag (T35.1)', () => {
    // Simulates the application loop: every emitted command is applied and
    // the patch fed back to the tool before the next event.
    let doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    tool.pointer(down(64, 64));
    for (const [x, y] of [
      [48, 48],
      [32, 32],
    ] as const) {
      const out = tool.pointer(move(x, y));
      for (const command of out.commands) {
        const patch = command.run(doc);
        doc = applyPatch(doc, patch);
        tool.applyPatch(doc, patch);
      }
      // Every emitted handle must sit inside or on the bounds the document
      // will have after this step's commands — never outside them.
      const box = analyzeBrush(doc.nodes.get('box') as BrushNode).aabb!;
      for (const h of out.handles!) {
        expect(h.point[0]!).toBeGreaterThanOrEqual(box.min[0]! - 1e-6);
        expect(h.point[0]!).toBeLessThanOrEqual(box.max[0]! + 1e-6);
        expect(h.point[1]!).toBeGreaterThanOrEqual(box.min[1]! - 1e-6);
        expect(h.point[1]!).toBeLessThanOrEqual(box.max[1]! + 1e-6);
      }
      // The corner opposite the anchor is exactly the drag target.
      const corner = out.handles!.find(
        (h) => Math.abs(h.point[0]! - x) < 1e-6 && Math.abs(h.point[1]! - y) < 1e-6,
      );
      expect(corner).toBeDefined();
    }
  });

  it('scale behavior drags on the object body do not move it', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    // A drag starting in the middle of the brush — not on a handle — must
    // not produce a move command.
    const commands = runScript(tool, [down(32, 32), move(96, 96), up(96, 96)]);
    expect(commands.filter((command) => !command.mergeKey || true)).toHaveLength(0);
  });

  it('scale drags merge into one undo step', () => {
    const doc = docWithBox();
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    selectBox(tool);
    const commands = runScript(tool, [down(64, 64), move(48, 48), move(32, 32), up(32, 32)]);
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.every((command) => command.mergeKey === commands[0]!.mergeKey)).toBe(true);
  });

  it('scales point entity origins as positions', () => {
    let doc = createEmptyDocument();
    doc = applyPatch(doc, addNodePatch(doc, doc.worldspawn, brush('box', [0, 0, 0], [64, 64, 64])));
    // The entity sits inside the brush so the selection bounds are exactly
    // the brush box even with the fallback entity box.
    const { patch, id } = createPointEntityPatch(doc, 'light', [32, 32, 32], doc.worldspawn);
    doc = applyPatch(doc, patch);
    const tool = new SelectTool(() => doc, 8);
    tool.behavior = 'scale';
    tool.setSelection(['box', id]);
    // Halve x and y from the (64,64) corner towards the anchor (0,0): the
    // entity origin scales as a position — the entity helper itself does not.
    const commands = runScript(tool, [down(64, 64), move(32, 32), up(32, 32)]);
    const next = applyCommands(doc, commands);
    const entity = next.nodes.get(id);
    const origin =
      entity?.kind === 'entity' ? entity.props.find(([k]) => k === 'origin')?.[1] : null;
    expect(origin).toBeTruthy();
    const [ox, oy] = origin!.split(/\s+/).map(Number);
    expect(ox).toBeCloseTo(16, 4);
    expect(oy).toBeCloseTo(16, 4);
  });
});

describe('ClipTool characterization and feedback (T3.6)', () => {
  function docWithClipBox(): MapDocument {
    let doc = createEmptyDocument();
    doc = applyPatch(
      doc,
      addNodePatch(doc, doc.worldspawn, brush('target', [0, 0, 0], [64, 64, 64])),
    );
    return doc;
  }

  function applyCommands(doc: MapDocument, commands: Command[]): MapDocument {
    let next = doc;
    for (const command of commands) next = applyPatch(next, command.run(next));
    return next;
  }

  function clipPlane(tool: ClipTool): void {
    // A vertical clip line at x = 32 along the y axis in the xy view.
    tool.pointer(down(32, -16));
    tool.pointer(up(32, -16));
    tool.pointer(down(32, 80));
    tool.pointer(up(32, 80));
  }

  it('front and back keep opposite halves and Escape cancels without edits', () => {
    const doc = docWithClipBox();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    clipPlane(tool);
    const front = tool.key('Enter');
    expect(front.commands).toHaveLength(1);
    const next = applyCommands(doc, front.commands);
    const node = next.nodes.get('target') as BrushNode;
    const box = analyzeBrush(node).aabb!;
    // Verified characterization (T3.6): the plane normal is
    // cross(line-direction, view-depth) — here cross(+y, +z) = +x — and
    // 'front' keeps the positive side of the plane, x > 32.
    expect(box.min[0]!).toBeCloseTo(32, 6);
    expect(box.max[0]!).toBeCloseTo(64, 6);

    const tool2 = new ClipTool(
      () => doc,
      () => 8,
    );
    tool2.setSelection(['target']);
    clipPlane(tool2);
    tool2.key('Tab'); // back
    const back = tool2.key('Enter');
    const next2 = applyCommands(doc, back.commands);
    const box2 = analyzeBrush(next2.nodes.get('target') as BrushNode).aabb!;
    expect(box2.min[0]!).toBeCloseTo(0, 6);
    expect(box2.max[0]!).toBeCloseTo(32, 6);

    const tool3 = new ClipTool(
      () => doc,
      () => 8,
    );
    tool3.setSelection(['target']);
    clipPlane(tool3);
    const escaped = tool3.key('Escape');
    expect(escaped.commands).toHaveLength(0);
    expect(escaped.preview).toEqual([]);
  });

  it('both creates two brushes where the plane cuts through', () => {
    const doc = docWithClipBox();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    clipPlane(tool);
    tool.key('Tab');
    tool.key('Tab'); // both
    const out = tool.key('Enter');
    expect(out.commands).toHaveLength(1);
    const next = applyCommands(doc, out.commands);
    const brushes = [...next.nodes.values()].filter((node) => node.kind === 'brush');
    expect(brushes).toHaveLength(2);
    const xs = brushes.map((node) => analyzeBrush(node as BrushNode).aabb!);
    expect(Math.min(...xs.map((box) => box.min[0]!))).toBeCloseTo(0, 6);
    expect(Math.max(...xs.map((box) => box.max[0]!))).toBeCloseTo(64, 6);
  });

  it('the preview gains a direction arrow once the plane is defined', () => {
    const doc = docWithClipBox();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    tool.pointer(down(32, -16));
    // Only the line before the second point.
    const first = tool.pointer(move(32, 40));
    expect(first.preview).toHaveLength(1);
    tool.pointer(up(32, -16));
    tool.pointer(down(32, 80));
    const defined = tool.pointer(up(32, 80));
    // The line plus arrowhead segments.
    expect(defined.preview!.length).toBeGreaterThan(1);
  });

  it('the arrow reverses for back and doubles for both', () => {
    const doc = docWithClipBox();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    clipPlane(tool);
    const frontCount = tool.key('Tab').preview!.length; // back now
    const backCount = tool.key('Tab').preview!.length; // both now
    expect(backCount).toBeGreaterThan(frontCount);
  });

  it('reports guide text for every state', () => {
    const doc = docWithClipBox();
    const tool = new ClipTool(
      () => doc,
      () => 8,
    );
    tool.setSelection(['target']);
    const idle = tool.pointer(move(0, 0));
    expect(idle.guide).toMatch(/first/i);
    tool.pointer(down(32, -16));
    const firstOut = tool.pointer(up(32, -16));
    expect(firstOut.guide).toMatch(/second/i);
    tool.pointer(down(32, 80));
    const defined = tool.pointer(up(32, 80));
    expect(defined.guide).toMatch(/arrow/i);
    expect(tool.key('Tab').guide).toMatch(/opposite/i);
    expect(tool.key('Tab').guide).toMatch(/both|split/i);
    expect(tool.key('Escape').guide).toMatch(/first/i);
  });
});

describe('Ctrl+drag copy-and-move (T5.17)', () => {
  it('duplicates the selection and moves the copies in one merge-key chain', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.syncDocument(doc);
    tool.setSelection(['a']);
    // press on the selected brush with Ctrl held, then drag
    const downOut = tool.pointer(down(32, 32, { ctrl: true }));
    expect(downOut.commands).toHaveLength(1);
    expect(downOut.commands[0]!.label).toBe('Copy and move');
    // the selection switched to the copy
    const newSelection = [...(downOut.selection ?? [])];
    expect(newSelection).toHaveLength(1);
    expect(newSelection[0]).not.toBe('a');
    // the copy command and the move commands share the drag's merge key
    const key = downOut.commands[0]!.mergeKey;
    expect(key).toBeTruthy();
    const moveOut = tool.pointer({ ...down(48, 32), type: 'move', ctrl: true });
    expect(moveOut.commands.length).toBeGreaterThan(0);
    expect(moveOut.commands[0]!.mergeKey).toBe(key);
    // apply everything: the original survives and the copy moved
    let working = doc;
    for (const command of [...downOut.commands, ...moveOut.commands]) {
      working = applyPatch(working, command.run(working));
    }
    expect(working.nodes.has('a')).toBe(true);
    expect(working.nodes.has(newSelection[0]!)).toBe(true);
  });

  it('Ctrl+drag no longer rotates', () => {
    const doc = documentWithBrushes();
    const tool = new SelectTool(() => doc, 8);
    tool.syncDocument(doc);
    tool.setSelection(['a']);
    const downOut = tool.pointer(down(32, 32, { ctrl: true }));
    // a rotate would produce no command at down and rotate later; the copy
    // command is the tell that the rotate gesture is gone
    expect(downOut.commands[0]?.label).not.toBe('Rotate selection');
  });
});

describe('texture tool 2D face picking (T5.32)', () => {
  it('picks faces in ortho views along the depth axis with cycling', () => {
    const doc = documentWithBrushes();
    const tool = new TextureTool(
      () => doc,
      () => 8,
    );
    const down = (x: number, y: number) =>
      tool.pointer({
        type: 'down',
        button: 0,
        view: 'xy',
        point: [x, y, 0],
        shift: false,
        ctrl: false,
        alt: false,
        tolerance: 4,
      });
    const hit = down(32, 32);
    expect(hit.faces?.length ?? 0).toBeGreaterThan(0);
    // clicking the same spot again cycles to the same or another overlapping face without error
    const again = down(32, 32);
    expect(again.faces).toBeDefined();
  });
});
