import { nanoid } from 'nanoid';
import type { BrushNode, EntityNode, MapDocument, MapNode, Plane, Vec3 } from '@core/types/index';
import {
  analyzeBrush,
  baseOrientationForNormal,
  baseWindingForPlane,
  planeFromPoints,
  splitWinding,
  validateBrush,
} from '@core/geom/index';
import { add, cross, distance, dot, length, normalize, scale, sub } from '@core/geom/vec3';

/** Quake 2 BSP (`IBSP` version 38) recovery. The import is forensic and lossy by design. */

const VERSION = 38;
const LUMPS = {
  entities: 0,
  planes: 1,
  vertices: 2,
  visibility: 3,
  nodes: 4,
  texinfo: 5,
  faces: 6,
  lighting: 7,
  leafs: 8,
  leaffaces: 9,
  leafbrushes: 10,
  edges: 11,
  surfedges: 12,
  models: 13,
  brushes: 14,
  brushsides: 15,
  pop: 16,
  areas: 17,
  areaportals: 18,
} as const;

// Format-level constants from qcommon/qfiles.h; core cannot import game/q2.
const CONTENTS_AREAPORTAL = 0x8000;
const CONTENTS_PLAYERCLIP = 0x10000;
const CONTENTS_MONSTERCLIP = 0x20000;
const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_BRUSHES = 256_000;
const MAX_BRUSHSIDES = 1_000_000;
const MAX_NODES = 1_000_000;
const MAX_PLANES = 1_000_000;
const MAX_CLIPPING_OPERATIONS = 20_000_000;
const MAX_TRAVERSAL_DEPTH = 4096;

export class BspFormatError extends Error {}

export interface BspPlane extends Plane {
  readonly type: number;
}
export interface BspTexinfo {
  readonly vecs: readonly [
    readonly [number, number, number, number],
    readonly [number, number, number, number],
  ];
  readonly flags: number;
  readonly value: number;
  readonly texture: string;
  readonly next: number;
}
export interface BspNode {
  readonly plane: number;
  readonly children: readonly [number, number];
}
export interface BspLeaf {
  readonly contents: number;
  readonly firstLeafBrush: number;
  readonly leafBrushCount: number;
}
export interface BspFace {
  readonly plane: number;
  readonly side: number;
  readonly firstEdge: number;
  readonly edgeCount: number;
  readonly texinfo: number;
  readonly points: Vec3[];
}
export interface BspModel {
  readonly mins: Vec3;
  readonly maxs: Vec3;
  readonly origin: Vec3;
  readonly headnode: number;
  readonly firstFace: number;
  readonly faceCount: number;
}
export interface BspBrush {
  readonly firstSide: number;
  readonly sideCount: number;
  readonly contents: number;
}
export interface BspBrushside {
  readonly plane: number;
  readonly texinfo: number;
}
export interface BspEntity {
  readonly props: [string, string][];
}
export interface BspFile {
  readonly entities: BspEntity[];
  readonly planes: BspPlane[];
  readonly vertices: Vec3[];
  readonly nodes: BspNode[];
  readonly texinfo: BspTexinfo[];
  readonly faces: BspFace[];
  readonly leafs: BspLeaf[];
  readonly leafbrushes: number[];
  readonly models: BspModel[];
  readonly brushes: BspBrush[];
  readonly brushsides: BspBrushside[];
}
export interface BspImportStats {
  readonly brushes: number;
  readonly importedBrushes: number;
  readonly skippedBrushes: number;
  readonly entities: number;
  readonly fallbackTextureSides: number;
  readonly textureResidualWarnings: number;
}
export interface BspImportResult {
  readonly document: MapDocument;
  readonly warnings: string[];
  readonly stats: BspImportStats;
}

function fail(message: string): never {
  throw new BspFormatError(message);
}
function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
function lump(view: DataView, index: number): { offset: number; length: number } {
  const at = 8 + index * 8;
  const offset = view.getInt32(at, true);
  const length = view.getInt32(at + 4, true);
  if (offset < 0 || length < 0 || offset + length > view.byteLength) {
    fail(`BSP lump ${index} has invalid offset ${offset} or length ${length}.`);
  }
  return { offset, length };
}
function records<T>(
  view: DataView,
  lumpInfo: { offset: number; length: number },
  stride: number,
  name: string,
  read: (at: number) => T,
): T[] {
  if (lumpInfo.length % stride !== 0)
    fail(`BSP ${name} lump length ${lumpInfo.length} is not a multiple of ${stride}.`);
  const count = lumpInfo.length / stride;
  const out: T[] = [];
  for (let i = 0; i < count; i++) out.push(read(lumpInfo.offset + i * stride));
  return out;
}
function vec(view: DataView, at: number): Vec3 {
  return [view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true)];
}
function latin1(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]!);
  return out;
}
function cstring(bytes: Uint8Array, view: DataView, at: number, max: number): string {
  const end = Math.min(at + max, view.byteLength);
  let n = at;
  while (n < end && bytes[n] !== 0) n++;
  return latin1(bytes, at, n);
}
function parseEntities(text: string): BspEntity[] {
  const entities: BspEntity[] = [];
  let pos = 0;
  const skipSpace = () => {
    while (pos < text.length && /\s/.test(text[pos]!)) pos++;
  };
  const quoted = (): string | null => {
    skipSpace();
    if (text[pos] !== '"') return null;
    pos++;
    let out = '';
    while (pos < text.length) {
      const ch = text[pos++]!;
      if (ch === '"') return out;
      if (ch === '\\' && pos < text.length) out += text[pos++]!;
      else out += ch;
    }
    return null;
  };
  while (true) {
    skipSpace();
    if (pos >= text.length) break;
    if (text[pos] !== '{') fail(`Malformed BSP entity lump at byte ${pos}.`);
    pos++;
    const props: [string, string][] = [];
    while (true) {
      skipSpace();
      if (pos >= text.length) fail('Unterminated BSP entity.');
      if (text[pos] === '}') {
        pos++;
        break;
      }
      const key = quoted();
      const value = key === null ? null : quoted();
      if (key === null || value === null) fail(`Malformed BSP entity key at byte ${pos}.`);
      props.push([key, value]);
    }
    entities.push({ props });
  }
  return entities;
}

/** Parses and structurally validates a standard Quake 2 IBSP version-38 file. */
export function parseBsp(input: Uint8Array | ArrayBuffer): BspFile {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = viewOf(bytes);
  if (view.byteLength > MAX_FILE_BYTES)
    fail(
      `BSP file size ${view.byteLength} exceeds the ${MAX_FILE_BYTES}-byte importer safety limit.`,
    );
  if (view.byteLength < 160) fail('Not a Quake 2 BSP38 file: the header is truncated.');
  if (view.getInt32(0, true) !== 0x50534249) fail('Not a Quake 2 BSP file: missing IBSP magic.');
  if (view.getInt32(4, true) !== VERSION)
    fail(`Unsupported BSP version ${view.getInt32(4, true)}; expected Quake 2 version 38.`);
  const ls = Object.fromEntries(Object.values(LUMPS).map((i) => [i, lump(view, i)])) as Record<
    number,
    { offset: number; length: number }
  >;
  const get = (i: number) => ls[i]!;
  const planes = records(view, get(LUMPS.planes), 20, 'planes', (at) => ({
    n: vec(view, at),
    d: view.getFloat32(at + 12, true),
    type: view.getInt32(at + 16, true),
  }));
  if (planes.length > MAX_PLANES)
    fail(`BSP plane count ${planes.length} exceeds the importer safety limit.`);
  const vertices = records(view, get(LUMPS.vertices), 12, 'vertices', (at) => vec(view, at));
  const nodes = records(view, get(LUMPS.nodes), 28, 'nodes', (at) => ({
    plane: view.getInt32(at, true),
    children: [view.getInt32(at + 4, true), view.getInt32(at + 8, true)] as [number, number],
  }));
  if (nodes.length > MAX_NODES)
    fail(`BSP node count ${nodes.length} exceeds the importer safety limit.`);
  const texinfo = records(view, get(LUMPS.texinfo), 76, 'texinfo', (at) => ({
    vecs: [
      [
        view.getFloat32(at, true),
        view.getFloat32(at + 4, true),
        view.getFloat32(at + 8, true),
        view.getFloat32(at + 12, true),
      ],
      [
        view.getFloat32(at + 16, true),
        view.getFloat32(at + 20, true),
        view.getFloat32(at + 24, true),
        view.getFloat32(at + 28, true),
      ],
    ] as const,
    flags: view.getInt32(at + 32, true),
    value: view.getInt32(at + 36, true),
    texture: cstring(bytes, view, at + 40, 32),
    next: view.getInt32(at + 72, true),
  }));
  const edges = records(
    view,
    get(LUMPS.edges),
    4,
    'edges',
    (at) => [view.getUint16(at, true), view.getUint16(at + 2, true)] as [number, number],
  );
  const surfedges = records(view, get(LUMPS.surfedges), 4, 'surfedges', (at) =>
    view.getInt32(at, true),
  );
  const faces = records(view, get(LUMPS.faces), 20, 'faces', (at) => ({
    plane: view.getUint16(at, true),
    side: view.getInt16(at + 2, true),
    firstEdge: view.getInt32(at + 4, true),
    edgeCount: view.getInt16(at + 8, true),
    texinfo: view.getInt16(at + 10, true),
    points: [] as Vec3[],
  }));
  const leafs = records(view, get(LUMPS.leafs), 28, 'leafs', (at) => ({
    contents: view.getInt32(at, true),
    firstLeafBrush: view.getUint16(at + 24, true),
    leafBrushCount: view.getUint16(at + 26, true),
  }));
  const leafbrushes = records(view, get(LUMPS.leafbrushes), 2, 'leafbrushes', (at) =>
    view.getUint16(at, true),
  );
  const models = records(view, get(LUMPS.models), 48, 'models', (at) => ({
    mins: vec(view, at),
    maxs: vec(view, at + 12),
    origin: vec(view, at + 24),
    headnode: view.getInt32(at + 36, true),
    firstFace: view.getInt32(at + 40, true),
    faceCount: view.getInt32(at + 44, true),
  }));
  const brushes = records(view, get(LUMPS.brushes), 12, 'brushes', (at) => ({
    firstSide: view.getInt32(at, true),
    sideCount: view.getInt32(at + 4, true),
    contents: view.getInt32(at + 8, true),
  }));
  if (brushes.length > MAX_BRUSHES)
    fail(`BSP brush count ${brushes.length} exceeds the importer safety limit.`);
  const brushsides = records(view, get(LUMPS.brushsides), 4, 'brushsides', (at) => ({
    plane: view.getUint16(at, true),
    texinfo: view.getInt16(at + 2, true),
  }));
  if (brushsides.length > MAX_BRUSHSIDES)
    fail(`BSP brushside count ${brushsides.length} exceeds the importer safety limit.`);
  const entityText = latin1(
    bytes,
    get(LUMPS.entities).offset,
    get(LUMPS.entities).offset + get(LUMPS.entities).length,
  ).replace(/\0+$/u, '');
  const entities = parseEntities(entityText);

  for (const [i, face] of faces.entries()) {
    if (face.plane >= planes.length) fail(`Face ${i} references invalid plane ${face.plane}.`);
    if (
      face.firstEdge < 0 ||
      face.edgeCount < 0 ||
      face.firstEdge + face.edgeCount > surfedges.length
    )
      fail(`Face ${i} references surfedges outside the surfedge lump.`);
    const points: Vec3[] = [];
    for (let j = 0; j < face.edgeCount; j++) {
      const se = surfedges[face.firstEdge + j]!;
      const edge = edges[Math.abs(se)];
      if (!edge) fail(`Face ${i} references invalid edge ${Math.abs(se)}.`);
      const vi = se >= 0 ? edge[0] : edge[1];
      if (vi >= vertices.length) fail(`Face ${i} references invalid vertex ${vi}.`);
      const p = vertices[vi]!;
      if (!points.length || distance(points[points.length - 1]!, p) > 0.001) points.push([...p]);
    }
    if (points.length > 1 && distance(points[0]!, points[points.length - 1]!) <= 0.001)
      points.pop();
    face.points.push(...points);
  }
  for (const [i, brush] of brushes.entries()) {
    if (
      brush.firstSide < 0 ||
      brush.sideCount < 0 ||
      brush.firstSide + brush.sideCount > brushsides.length
    )
      fail(`Brush ${i} references brushsides outside the brushside lump.`);
  }
  for (const [i, side] of brushsides.entries()) {
    if (side.plane >= planes.length) fail(`Brushside ${i} references invalid plane ${side.plane}.`);
    if (side.texinfo < -1 || side.texinfo >= texinfo.length)
      fail(`Brushside ${i} references invalid texinfo ${side.texinfo}.`);
  }
  for (const [i, node] of nodes.entries()) {
    if (node.plane < 0 || node.plane >= planes.length)
      fail(`Node ${i} references invalid plane ${node.plane}.`);
    for (const child of node.children) {
      if (child >= nodes.length) fail(`Node ${i} references invalid child node ${child}.`);
      if (child < 0 && -child - 1 >= leafs.length)
        fail(`Node ${i} references invalid child leaf ${-child - 1}.`);
    }
  }
  for (const [i, model] of models.entries()) {
    if (
      model.headnode >= nodes.length ||
      (model.headnode < 0 && -model.headnode - 1 >= leafs.length)
    )
      fail(`Model ${i} references invalid headnode ${model.headnode}.`);
    if (
      model.firstFace < 0 ||
      model.faceCount < 0 ||
      model.firstFace + model.faceCount > faces.length
    )
      fail(`Model ${i} references faces outside the face lump.`);
  }
  let clippingOperations = 0;
  for (const brush of brushes) clippingOperations += brush.sideCount * brush.sideCount;
  if (clippingOperations > MAX_CLIPPING_OPERATIONS)
    fail(`BSP brush complexity ${clippingOperations} exceeds the importer safety limit.`);
  return {
    entities,
    planes,
    vertices,
    nodes,
    texinfo,
    faces,
    leafs,
    leafbrushes,
    models,
    brushes,
    brushsides,
  };
}

function polygonArea(poly: Vec3[]): number {
  if (poly.length < 3) return 0;
  let total: Vec3 = [0, 0, 0];
  for (let i = 2; i < poly.length; i++) {
    const c = cross(sub(poly[i - 1]!, poly[0]!), sub(poly[i]!, poly[0]!));
    total = add(total, c);
  }
  return length(total) / 2;
}
function clipPolygons(planes: Plane[]): (Vec3[] | null)[] {
  return planes.map((plane, i) => {
    let winding: Vec3[] | null = baseWindingForPlane(plane);
    for (let j = 0; j < planes.length; j++) {
      if (i === j || winding === null) continue;
      winding = splitWinding(winding, planes[j]!).back;
    }
    return winding && winding.length >= 3 && polygonArea(winding) > 0.001 ? winding : null;
  });
}
function stableTriple(poly: Vec3[], plane: Plane, offset: Vec3): [Vec3, Vec3, Vec3] {
  let a = 0,
    b = 1,
    widest = 0;
  for (let i = 0; i < poly.length; i++)
    for (let j = i + 1; j < poly.length; j++) {
      const d = distance(poly[i]!, poly[j]!);
      if (d > widest) {
        widest = d;
        a = i;
        b = j;
      }
    }
  let c = -1,
    best = 0;
  const base = sub(poly[b]!, poly[a]!);
  for (let i = 0; i < poly.length; i++) {
    if (i === a || i === b) continue;
    const area = length(cross(base, sub(poly[i]!, poly[a]!)));
    if (area > best) {
      best = area;
      c = i;
    }
  }
  if (c < 0 || best <= 1e-7) {
    const center = scale(plane.n, plane.d);
    const up = Math.abs(plane.n[2]) < 0.9 ? ([0, 0, 1] as Vec3) : ([1, 0, 0] as Vec3);
    const t = normalize(cross(up, plane.n));
    const bt = normalize(cross(plane.n, t));
    return [
      add(center, offset),
      add(add(center, scale(bt, 64)), offset),
      add(add(center, scale(t, 64)), offset),
    ];
  }
  const result = [poly[a]!, poly[b]!, poly[c]!] as [Vec3, Vec3, Vec3];
  const made = planeFromPoints(...result);
  if (made && dot(made.n, plane.n) < 0) [result[1], result[2]] = [result[2], result[1]];
  return result.map((p) => add(p, offset)) as [Vec3, Vec3, Vec3];
}

function snapNumber(v: number): number {
  const rounded = Math.round(v * 1000000) / 1000000;
  return Object.is(rounded, -0) ? 0 : rounded;
}
function normalizeDegrees(v: number): number {
  let out = Math.round(v) % 360;
  if (out < 0) out += 360;
  return out;
}

interface InvertedTexture {
  offset: [number, number];
  rotation: number;
  scale: [number, number];
  residual: number;
}
export function invertTexinfo(
  planeNormal: Vec3,
  texinfo: BspTexinfo,
  entityOrigin: Vec3 = [0, 0, 0],
): InvertedTexture {
  const base = baseOrientationForNormal(planeNormal);
  const sv = base.bs[0] !== 0 ? 0 : base.bs[1] !== 0 ? 1 : 2;
  const tv = base.bt[0] !== 0 ? 0 : base.bt[1] !== 0 ? 1 : 2;
  const rs = texinfo.vecs[0],
    rt = texinfo.vecs[1];
  const rowS = [rs[0], rs[1], rs[2]] as Vec3;
  const rowT = [rt[0], rt[1], rt[2]] as Vec3;
  const lenS = length(rowS),
    lenT = length(rowT);
  const magS = lenS > 1e-12 ? 1 / lenS : 1;
  const magT = lenT > 1e-12 ? 1 / lenT : 1;
  const a = base.bs[sv]!,
    b = base.bt[tv]!;
  let best: InvertedTexture = { offset: [0, 0], rotation: 0, scale: [1, 1], residual: Infinity };
  for (const sx of [1, -1])
    for (const sy of [1, -1]) {
      const c = (rowS[sv]! * sx * magS) / a;
      const s = (rowS[tv]! * sx * magS) / a;
      const radians = Math.atan2(s, c);
      const scaleX = sx * magS,
        scaleY = sy * magT;
      const predTsv = (-b * Math.sin(radians)) / scaleY;
      const predTtv = (b * Math.cos(radians)) / scaleY;
      const residual = Math.abs(predTsv - rowT[sv]!) + Math.abs(predTtv - rowT[tv]!);
      const preference = sx === 1 && sy === 1 ? 0 : sx === 1 || sy === 1 ? 0.0001 : 0.0002;
      if (residual + preference < best.residual) {
        best = {
          offset: [
            Math.round(rs[3] - dot(entityOrigin, base.bs)),
            Math.round(rt[3] - dot(entityOrigin, base.bt)),
          ],
          rotation: normalizeDegrees((radians * 180) / Math.PI),
          scale: [snapNumber(scaleX), snapNumber(scaleY)],
          residual: residual + preference,
        };
      }
    }
  return best;
}

function fallbackTexture(contents: number): string {
  if (contents & (CONTENTS_PLAYERCLIP | CONTENTS_MONSTERCLIP)) return 'e1u1/clip';
  if (contents & CONTENTS_AREAPORTAL) return 'e1u1/trigger';
  return 'e1u1/skip';
}

function convertBrush(
  bsp: BspFile,
  brushIndex: number,
  entityOrigin: Vec3,
  warnings: string[],
  counters: { fallbackTextureSides: number; textureResidualWarnings: number },
): BrushNode | null {
  const source = bsp.brushes[brushIndex]!;
  const raw: { plane: Plane; texinfo: number }[] = [];
  for (let i = 0; i < source.sideCount; i++) {
    const side = bsp.brushsides[source.firstSide + i]!;
    const p = bsp.planes[side.plane]!;
    const normalLength = length(p.n);
    if (!Number.isFinite(normalLength + p.d) || normalLength < 1e-6) return null;
    const n = scale(p.n, 1 / normalLength);
    raw.push({ plane: { n, d: p.d / normalLength }, texinfo: side.texinfo });
  }
  const sides: typeof raw = [];
  for (const candidate of raw) {
    if (
      !sides.some(
        (s) =>
          distance(s.plane.n, candidate.plane.n) <= 0.0001 &&
          Math.abs(s.plane.d - candidate.plane.d) <= 0.01,
      )
    )
      sides.push(candidate);
  }
  if (sides.length < 4) return null;
  const planes = sides.map((s) => s.plane);
  const polygons = clipPolygons(planes);
  const faces: BrushNode['faces'] = [];
  for (let i = 0; i < sides.length; i++) {
    const poly = polygons[i];
    if (!poly) continue; // compiler-added bevels and redundant planes have no boundary area
    const side = sides[i]!;
    const info = side.texinfo >= 0 ? bsp.texinfo[side.texinfo] : undefined;
    if (!info) counters.fallbackTextureSides++;
    const inverse = info ? invertTexinfo(side.plane.n, info, entityOrigin) : null;
    if (inverse && inverse.residual > 0.01) counters.textureResidualWarnings++;
    faces.push({
      points: stableTriple(poly, side.plane, entityOrigin),
      tex: {
        name: info?.texture || fallbackTexture(source.contents),
        offset: inverse?.offset ?? [0, 0],
        rotation: inverse?.rotation ?? 0,
        scale: inverse?.scale ?? [1, 1],
        contents: source.contents,
        flags: info?.flags ?? 0,
        value: info?.value ?? 0,
        attribsInFile: true,
      },
    });
  }
  if (faces.length < 4) return null;
  const brush: BrushNode = { kind: 'brush', id: nanoid(), faces };
  const validation = validateBrush(analyzeBrush(brush));
  if (!validation.valid) return null;
  return brush;
}

function prop(entity: BspEntity, key: string): string | undefined {
  return entity.props.find(([k]) => k === key)?.[1];
}
function parseOriginText(text: string | undefined): Vec3 {
  if (!text) return [0, 0, 0];
  const parts = text.trim().split(/\s+/).slice(0, 3).map(Number);
  return parts.length === 3 && parts.every(Number.isFinite) ? (parts as Vec3) : [0, 0, 0];
}
function collectModelBrushes(bsp: BspFile, modelIndex: number): Set<number> {
  const model = bsp.models[modelIndex];
  if (!model) fail(`BSP entity references missing model *${modelIndex}.`);
  const out = new Set<number>();
  const visitLeaf = (leafIndex: number) => {
    const leaf = bsp.leafs[leafIndex];
    if (!leaf) fail(`Model ${modelIndex} references invalid leaf ${leafIndex}.`);
    if (leaf.firstLeafBrush + leaf.leafBrushCount > bsp.leafbrushes.length)
      fail(`Leaf ${leafIndex} references leafbrushes outside the leafbrush lump.`);
    for (let i = 0; i < leaf.leafBrushCount; i++) {
      const brush = bsp.leafbrushes[leaf.firstLeafBrush + i]!;
      if (brush >= bsp.brushes.length) fail(`Leaf ${leafIndex} references invalid brush ${brush}.`);
      out.add(brush);
    }
  };
  if (model.headnode < 0) {
    visitLeaf(-model.headnode - 1);
    return out;
  }
  if (model.headnode >= bsp.nodes.length)
    fail(`Model ${modelIndex} references invalid node ${model.headnode}.`);
  const stack = [{ index: model.headnode, depth: 0 }];
  const seen = new Set<number>();
  while (stack.length) {
    const entry = stack.pop()!;
    if (seen.has(entry.index))
      fail(`Model ${modelIndex} BSP traversal revisits node ${entry.index}.`);
    seen.add(entry.index);
    if (entry.depth > MAX_TRAVERSAL_DEPTH)
      fail(`Model ${modelIndex} BSP tree exceeds the importer depth limit.`);
    const node = bsp.nodes[entry.index];
    if (!node) fail(`Model ${modelIndex} traversal reaches invalid node ${entry.index}.`);
    for (const child of node.children) {
      if (child < 0) visitLeaf(-child - 1);
      else stack.push({ index: child, depth: entry.depth + 1 });
    }
  }
  return out;
}

function cleanProps(
  entity: BspEntity,
  modelAttached: boolean,
  areaportalAttached: boolean,
): [string, string][] {
  const reversed = [...entity.props].reverse();
  return reversed.filter(([key, value]) => {
    if (modelAttached && key === 'model' && value.startsWith('*')) return false;
    if (
      modelAttached &&
      key === 'origin' &&
      value.trim() !== '' &&
      parseOriginText(value).every((part) => part === 0)
    )
      return false;
    if (areaportalAttached && key === 'style') return false;
    const classname = prop(entity, 'classname') ?? '';
    const style = Number(key === 'style' ? value : NaN);
    if (classname.startsWith('light') && key === 'style' && Number.isInteger(style) && style >= 32)
      return false;
    return true;
  });
}

/** Converts a parsed or binary BSP38 into an editable document. */
export function bspToDocument(input: BspFile | Uint8Array | ArrayBuffer): BspImportResult {
  const bsp = input instanceof Uint8Array || input instanceof ArrayBuffer ? parseBsp(input) : input;
  if (!bsp.entities.length || !bsp.models.length) fail('BSP has no entities or models to import.');
  const warnings: string[] = [];
  const counters = { fallbackTextureSides: 0, textureResidualWarnings: 0 };
  const claimsByModel = new Map<number, Set<number>>();
  const claimCounts = new Map<number, number>();
  for (let i = 0; i < bsp.models.length; i++) {
    const set = collectModelBrushes(bsp, i);
    claimsByModel.set(i, set);
    for (const brush of set) claimCounts.set(brush, (claimCounts.get(brush) ?? 0) + 1);
  }
  const ambiguousClaims = [...claimCounts.values()].filter((count) => count > 1).length;
  if (ambiguousClaims)
    warnings.push(
      `${ambiguousClaims} brush${ambiguousClaims === 1 ? '' : 'es'} were claimed by multiple model BSP trees; the first attached model uses them and duplicate attachments are skipped.`,
    );
  const areaportalBrushes = bsp.brushes
    .map((b, i) => (b.contents & CONTENTS_AREAPORTAL ? i : -1))
    .filter((i) => i >= 0);
  const nodes = new Map<string, MapNode>();
  const worldEntity = bsp.entities[0]!;
  const worldspawn: EntityNode = {
    kind: 'entity',
    id: nanoid(),
    props: cleanProps(worldEntity, false, false),
    children: [],
  };
  if (!prop({ props: worldspawn.props }, 'classname'))
    worldspawn.props.unshift(['classname', 'worldspawn']);
  nodes.set(worldspawn.id, worldspawn);
  let importedBrushes = 0,
    skippedBrushes = 0;
  const makeBrush = (index: number, origin: Vec3, parent: EntityNode): void => {
    const brush = convertBrush(bsp, index, origin, warnings, counters);
    if (!brush) {
      skippedBrushes++;
      return;
    }
    nodes.set(brush.id, brush);
    parent.children.push(brush.id);
    importedBrushes++;
  };

  const modelEntities = new Map<number, { entity: BspEntity; node: EntityNode; origin: Vec3 }>();
  const areaportalEntities: { entity: BspEntity; node: EntityNode; style: number }[] = [];
  for (let entityIndex = 1; entityIndex < bsp.entities.length; entityIndex++) {
    const entity = bsp.entities[entityIndex]!;
    const classname = prop(entity, 'classname') ?? '';
    const modelText = prop(entity, 'model');
    const modelMatch = modelText ? /^\*(\d+)$/.exec(modelText) : null;
    const modelNumber = modelMatch ? Number(modelMatch[1]) : -1;
    const node: EntityNode = { kind: 'entity', id: nanoid(), props: [], children: [] };
    nodes.set(node.id, node);
    worldspawn.children.push(node.id);
    const origin = parseOriginText(prop(entity, 'origin'));
    if (classname === 'func_areaportal') {
      const style = Number(prop(entity, 'style'));
      areaportalEntities.push({ entity, node, style });
    } else if (modelNumber > 0 && modelNumber < bsp.models.length) {
      modelEntities.set(entityIndex, { entity, node, origin });
    }
    node.props = cleanProps(entity, modelNumber > 0 && modelNumber < bsp.models.length, false);
  }

  // Non-world models first; world brushes are the world model claim minus submodel claims.
  const nonWorldClaimed = new Set<number>();
  const attachedBrushes = new Set<number>();
  for (const { node, origin, entity } of modelEntities.values()) {
    const modelText = prop(entity, 'model')!;
    const modelNumber = Number(modelText.slice(1));
    for (const brushIndex of [...claimsByModel.get(modelNumber)!].sort((a, b) => a - b)) {
      nonWorldClaimed.add(brushIndex);
      if (attachedBrushes.has(brushIndex)) continue;
      attachedBrushes.add(brushIndex);
      makeBrush(brushIndex, origin, node);
    }
  }

  // Areaportal matching uses qbsp3's generated one-based style order.
  const attachedAreaportals = new Set<number>();
  for (const item of areaportalEntities) {
    const brushIndex = item.style >= 1 ? areaportalBrushes[item.style - 1] : undefined;
    if (brushIndex !== undefined) {
      makeBrush(brushIndex, [0, 0, 0], item.node);
      attachedAreaportals.add(brushIndex);
      item.node.props = cleanProps(item.entity, false, true);
    } else {
      warnings.push(
        `A func_areaportal with style ${item.style} did not match an areaportal brush.`,
      );
    }
  }

  for (const brushIndex of [...claimsByModel.get(0)!].sort((a, b) => a - b)) {
    if (nonWorldClaimed.has(brushIndex) || attachedAreaportals.has(brushIndex)) continue;
    // qbsp moves areaportal brushes into worldspawn; unmatched ones stay there as a safe fallback.
    makeBrush(brushIndex, [0, 0, 0], worldspawn);
  }

  if (!worldspawn.children.length && importedBrushes === 0)
    fail('BSP import recovered no usable brushes.');
  if (skippedBrushes)
    warnings.push(
      `${skippedBrushes} BSP brush${skippedBrushes === 1 ? '' : 'es'} could not be reconstructed as valid editable geometry.`,
    );
  if (counters.fallbackTextureSides)
    warnings.push(
      `${counters.fallbackTextureSides} brush side${counters.fallbackTextureSides === 1 ? '' : 's'} had no usable texinfo; fallback textures were used.`,
    );
  if (counters.textureResidualWarnings)
    warnings.push(
      `${counters.textureResidualWarnings} brush side${counters.textureResidualWarnings === 1 ? '' : 's'} had approximate texture parameter recovery.`,
    );
  warnings.push(
    'BSP recovery is lossy: original grouping, CSG order, per-face contents, origin brushes and exact source formatting cannot be reconstructed.',
  );

  const parent = new Map<string, string>();
  for (const node of nodes.values()) {
    if (node.kind === 'brush') continue;
    for (const child of node.children) parent.set(child, node.id);
  }
  return {
    document: { nodes, parent, worldspawn: worldspawn.id },
    warnings,
    stats: {
      brushes: bsp.brushes.length,
      importedBrushes,
      skippedBrushes,
      entities: bsp.entities.length,
      fallbackTextureSides: counters.fallbackTextureSides,
      textureResidualWarnings: counters.textureResidualWarnings,
    },
  };
}

/** Parses and converts a BSP38 file in one step. */
export function importBsp(input: Uint8Array | ArrayBuffer): BspImportResult {
  return bspToDocument(parseBsp(input));
}
