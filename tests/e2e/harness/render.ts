/**
 * The renderer's E2E harness, served by the dev server: it renders the
 * fixture map tests/fixtures/room.map in the four views without the UI
 * shell (which is P1.11).
 *
 * Query parameters: map (a fixture name, room by default), mode (wireframe,
 * flat or textured), max (a view to maximise), select (node ids to select,
 * comma-separated), toolfaces (dim or hide) and theme.
 * The texture e2u1/mine10_1 goes through the real pipeline (fetch, the
 * texture worker, upload); every other texture stays the checker.
 * When everything is drawn, html gets data-render-ready="true".
 */
import '../../../docs/design-system/tokens.css';
import './harness.css';
import { applyPatch, invertPatch } from '@core/doc/index';
import { parseMap, readPcxPalette } from '@core/formats/index';
import type { MapDocument, Patch } from '@core/types/index';
import { TextureClient } from '@platform/index';
import {
  DEFAULT_FAR,
  DEFAULT_NEAR,
  frameOrtho,
  framePerspective,
  Renderer,
  VIEW_AXES,
  type Camera,
  type Mode3d,
  type ToolFaceMode,
  type ViewId,
} from '@render/index';
import walUrl from '../../fixtures/harness.wal?url';
import pcxUrl from '../../fixtures/colormap.pcx?url';

const DEFAULT_PERSPECTIVE = { kind: 'perspective', near: DEFAULT_NEAR, far: DEFAULT_FAR } as const;

const params = new URLSearchParams(location.search);
const theme = params.get('theme');
if (theme) {
  document.documentElement.dataset.theme = theme;
}

const client = new TextureClient();
async function fetchBytes(url: string): Promise<ArrayBuffer> {
  return (await fetch(url)).arrayBuffer();
}
async function loadTexture(name: string) {
  // T6.6i: model skins and sky env images decode through the worker, the
  // same path the app uses.
  if (/\.(pcx|tga)$/i.test(name)) {
    try {
      const bytes = await fetchBytes(`/tests/fixtures/game-browser/baseq2/${name}`);
      return await client.decode(bytes, 'pcx');
    } catch {
      return null;
    }
  }
  if (name !== 'e2u1/mine10_1') {
    return null;
  }
  const [wal, pcx] = await Promise.all([fetchBytes(walUrl), fetchBytes(pcxUrl)]);
  const palette = readPcxPalette(new Uint8Array(pcx)).slice();
  return client.convert(wal, palette.buffer);
}

const canvas = document.querySelector<HTMLCanvasElement>('#views')!;
// T6.6i: with ?model=1 the harness parses the fixture soldier md2 once and
// serves it to every monster entity, like the app's entityModelMesh.
let harnessModel: {
  positions: Float32Array;
  uvs: Float32Array;
  numTris: number;
  skin: string;
} | null = null;
if (params.get('model')) {
  const { parseMd2Mesh } = await import('@core/formats/index');
  const md2 = await fetchBytes(
    '/tests/fixtures/game-browser/baseq2/models/monsters/soldier/tris.md2',
  );
  const mesh = parseMd2Mesh(md2);
  harnessModel = {
    positions: mesh.positions,
    uvs: mesh.uvs,
    numTris: mesh.numTris,
    skin: 'models/monsters/soldier/skin.pcx',
  };
}
const renderer = new Renderer(canvas, {
  loadTexture,
  entityModelOf: (node) => {
    if (!harnessModel || node.kind !== 'entity') return null;
    const cls = node.props.find(([key]) => key === 'classname')?.[1];
    return cls?.startsWith('monster_') ? harnessModel : null;
  },
});
// A plain path, not an import or new URL(): Vite treats .map modules as source maps.
const mapName = params.get('map') ?? 'room';
const mapText = await (await fetch(`/tests/fixtures/${mapName}.map`)).text();
let doc: MapDocument = parseMap(mapText);
// T6.6i: ?model=1 drops a monster_soldier into the scene, ?sky=unit1_ sets
// the worldspawn sky key — both through the normal document path.
if (params.get('model') || params.get('sky')) {
  const { addNodePatch, applyPatch: applyDoc, replaceNodePatch } = await import('@core/doc/index');
  if (params.get('model')) {
    const entity = {
      id: 'harness-soldier',
      kind: 'entity' as const,
      props: [
        ['classname', 'monster_soldier'],
        ['origin', '-64 -64 24'],
      ] as [string, string][],
      children: [],
      hidden: false,
      locked: false,
    };
    doc = applyDoc(doc, addNodePatch(doc, doc.worldspawn, entity as never));
  }
  const skyName = params.get('sky');
  if (skyName) {
    const world = doc.nodes.get(doc.worldspawn);
    if (world?.kind === 'entity') {
      const patched = {
        ...world,
        props: [...world.props, ['sky', skyName] as [string, string]],
      };
      doc = applyDoc(doc, replaceNodePatch(doc, doc.worldspawn, patched as never));
    }
  }
}
// The worldspawn sky key drives the skybox, the same rule main.ts wires (T6.6i).
const worldNode = doc.nodes.get(doc.worldspawn);
if (worldNode?.kind === 'entity') {
  const skyKey = worldNode.props.find(([key]) => key === 'sky')?.[1]?.trim();
  if (skyKey) renderer.setSky(skyKey);
}
renderer.setDocument(doc);
renderer.setToolFaces((params.get('toolfaces') as ToolFaceMode | null) ?? 'dim');
renderer.setMode3d((params.get('mode') as Mode3d | null) ?? 'textured');
if (params.get('mode') === 'lit') {
  // A fixed preview light above the ramp, so the lit baseline is stable.
  renderer.setPreviewLights({
    lights: [
      {
        kind: 'point',
        origin: [128, 128, 192],
        color: [1, 1, 1],
        intensity: 300,
        normal: [0, 0, -1],
        stopdot: 0,
      },
    ],
  });
}
renderer.setMaximized((params.get('max') as ViewId | null) ?? null);
const select = params.get('select');
if (select) {
  renderer.setSelection(select.split(','));
}

const faceHighlight = params.get('faces');
if (faceHighlight) {
  // The first brush's first derived polygon: real geometry, visible in every view.
  const { analyzeBrush } = await import('@core/geom/index');
  for (const node of doc.nodes.values()) {
    if (node.kind === 'brush') {
      const analysis = analyzeBrush(node);
      const polygon = analysis.polygons[0] ?? [];
      if (polygon.length >= 3) {
        renderer.setFaceHighlight([polygon]);
        if (faceHighlight === 'selected') {
          renderer.setSelection([node.id]);
        }
      }
      break;
    }
  }
}

const bounds = renderer.bounds();
// The room is closed, so the 3D view looks in from a corner inside it;
// other maps are framed from outside.
const interiorCamera: Camera =
  mapName === 'room'
    ? { ...DEFAULT_PERSPECTIVE, position: [-232, -232, 168], yaw: 40, pitch: -22, fovY: 75 }
    : framePerspective(bounds, 16 / 9);
for (const [view, rect] of renderer.viewRects()) {
  renderer.setCamera(
    view,
    view === '3d' ? interiorCamera : frameOrtho(VIEW_AXES[view], bounds, rect.width, rect.height),
  );
}

declare global {
  interface Window {
    jooleRender?: {
      stats: () => ReturnType<Renderer['stats']>;
      invalidate: () => void;
      whenIdle: () => Promise<void>;
      removeFirstBrush: (groupId: string) => Promise<void>;
      undo: () => Promise<void>;
      refreshFirstBrush: () => Promise<void>;
    };
  }
}
/** A patch that removes the first brush of a group, as a delete command would. */
function removeFirstBrushPatch(groupId: string): Patch {
  const group = doc.nodes.get(groupId);
  if (group?.kind !== 'group') {
    throw new Error(`no group ${groupId}`);
  }
  const brushId = group.children[0]!;
  return {
    before: new Map([
      [brushId, doc.nodes.get(brushId)!],
      [groupId, group],
    ]),
    after: new Map([
      [brushId, null],
      [groupId, { ...group, children: group.children.slice(1) }],
    ]),
    parentBefore: new Map([[brushId, groupId]]),
    parentAfter: new Map([[brushId, null]]),
  };
}

function apply(patch: Patch): void {
  doc = applyPatch(doc, patch);
  renderer.applyPatch(doc, patch);
}

let lastPatch: Patch | null = null;
window.jooleRender = {
  stats: () => renderer.stats(),
  invalidate: () => renderer.invalidate(),
  whenIdle: () => renderer.whenIdle(),
  removeFirstBrush: async (groupId: string) => {
    lastPatch = removeFirstBrushPatch(groupId);
    apply(lastPatch);
    await renderer.whenIdle();
  },
  undo: async () => {
    apply(invertPatch(lastPatch!));
    await renderer.whenIdle();
  },
  refreshFirstBrush: async () => {
    for (const node of doc.nodes.values()) {
      if (node.kind === 'brush') {
        renderer.refreshNode(node.id);
        await renderer.whenIdle();
        return;
      }
    }
  },
};

await renderer.whenIdle();
document.documentElement.dataset.renderReady = 'true';
