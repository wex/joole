import { nanoid } from 'nanoid';
import type {
  BrushNode,
  EntityNode,
  GroupNode,
  MapDocument,
  MapNode,
  Vec3,
} from '@core/types/index';

/**
 * Qoole's `.qle` scene format (T35.5), characterized from the Qoole source
 * in `ext/qoole/source` (29.11.2026): a `// QOOLE` header with counts,
 * brushes in the plane-point form with integer offsets and float
 * rotation/scales, entities as key-value blocks, and a hierarchical object
 * tree whose nodes carry Position/Orientation/Scale transforms. Texture
 * scale `0` means unscaled (FaceTex only applies nonzero scales). The
 * orientation is yaw/pitch/roll in radians or degrees composing as
 * Rz(-yaw) x Rx(pitch) x Ry(roll); the object transform is T x R x S,
 * composed parent x child down the tree.
 */

export interface QleFace {
  readonly points: [Vec3, Vec3, Vec3];
  readonly texture: string;
  readonly offset: [number, number];
  readonly rotation: number;
  readonly scale: [number, number];
  readonly contents: number;
  readonly flags: number;
  readonly value: number;
}

export interface QleBrush {
  readonly index: number;
  readonly faces: QleFace[];
}

export interface QleEntity {
  readonly index: number;
  readonly props: [string, string][];
}

export interface QleObject {
  readonly index: number;
  readonly name: string;
  readonly position: Vec3;
  /** yaw, pitch, roll in radians. */
  readonly orientation: Vec3;
  readonly scale: Vec3;
  readonly brush: number | null;
  readonly entity: number | null;
  readonly children: number[];
}

export interface QleFile {
  readonly brushes: QleBrush[];
  readonly entities: QleEntity[];
  readonly objects: QleObject[];
}

export type QleResult = { ok: true; file: QleFile } | { ok: false; error: string; line: number };

function parseVec3(text: string): Vec3 | null {
  const match = /^\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*\)/.exec(text);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

const POINT = /\(\s*([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s*\)/g;

/** Parses a `.qle` file. Never throws: malformed input produces an error result. */
export function parseQle(text: string): QleResult {
  const lines = text.split(/\r?\n/);
  let brushCount = -1;
  let entityCount = -1;
  let objectCount = -1;
  let pos = 0;
  for (; pos < lines.length; pos++) {
    const line = lines[pos]!;
    let match = /^\/\/\s*Brushes:\s*(\d+)/.exec(line);
    if (match) {
      brushCount = Number(match[1]);
      continue;
    }
    match = /^\/\/\s*Entities:\s*(\d+)/.exec(line);
    if (match) {
      entityCount = Number(match[1]);
      continue;
    }
    match = /^\/\/\s*Objects:\s*(\d+)/.exec(line);
    if (match) {
      objectCount = Number(match[1]);
      break;
    }
  }
  if (brushCount < 0 || entityCount < 0 || objectCount < 0) {
    return { ok: false, error: 'missing // Brushes/Entities/Objects counts', line: 1 };
  }

  const fail = (error: string, line: number): QleResult => ({ ok: false, error, line });
  const brushes: QleBrush[] = [];
  const entities: QleEntity[] = [];
  const objects: QleObject[] = [];

  // Brushes: `{ // Brush N` … `} // Brush N`, faces starting with `(`.
  for (let index = 0; index < brushCount; index++) {
    let start = -1;
    for (; pos < lines.length; pos++) {
      if (lines[pos]!.includes(`{ // Brush ${index}`)) {
        start = pos;
        break;
      }
    }
    if (start < 0) return fail(`missing brush ${index}`, pos + 1);
    const faces: QleFace[] = [];
    let closed = false;
    for (pos = start + 1; pos < lines.length; pos++) {
      const line = lines[pos]!.trim();
      if (line.startsWith('}')) {
        closed = true;
        break;
      }
      if (!line.startsWith('(')) continue;
      POINT.lastIndex = 0;
      const points: Vec3[] = [];
      for (let p = 0; p < 3; p++) {
        const match = POINT.exec(line);
        if (!match) return fail(`malformed plane points`, pos + 1);
        points.push([Number(match[1]), Number(match[2]), Number(match[3])]);
      }
      const rest = line.slice(POINT.lastIndex).trim().split(/\s+/);
      if (rest.length < 6) return fail(`malformed texture fields`, pos + 1);
      const [texture, xo, yo, rot, xs, ys, ...extra] = rest;
      const numbers = [xo, yo, rot, xs, ys].map(Number);
      if (numbers.some((n) => !Number.isFinite(n))) {
        return fail(`non-numeric texture fields`, pos + 1);
      }
      // Surface attributes are the optional trailing three integers before
      // any QLE_TexLock marker; Quake 1 files carry none.
      const attribs = extra.filter((field) => field !== 'QLE_TexLock').map(Number);
      faces.push({
        points: points as [Vec3, Vec3, Vec3],
        texture: texture!,
        offset: [Math.round(numbers[0]!), Math.round(numbers[1]!)],
        rotation: numbers[2]!,
        // A zero scale is qoole's unset value: the texture stays unscaled.
        scale: [numbers[3]! === 0 ? 1 : numbers[3]!, numbers[4]! === 0 ? 1 : numbers[4]!],
        contents: attribs[0] ?? 0,
        flags: attribs[1] ?? 0,
        value: attribs[2] ?? 0,
      });
    }
    if (!closed) return fail(`unterminated brush ${index}`, pos + 1);
    if (faces.length < 4) return fail(`brush ${index} has fewer than 4 faces`, start + 1);
    brushes.push({ index, faces });
    pos++;
  }

  // Entities: `{ // Entity N` … quoted key-value pairs.
  for (let index = 0; index < entityCount; index++) {
    let start = -1;
    for (; pos < lines.length; pos++) {
      if (lines[pos]!.includes(`{ // Entity ${index}`)) {
        start = pos;
        break;
      }
    }
    if (start < 0) return fail(`missing entity ${index}`, pos + 1);
    const props: [string, string][] = [];
    let closed = false;
    for (pos = start + 1; pos < lines.length; pos++) {
      const line = lines[pos]!.trim();
      if (line.startsWith('}')) {
        closed = true;
        break;
      }
      const match = /^"([^"]*)"\s+"([^"]*)"/.exec(line);
      if (match) props.push([match[1]!, match[2]!]);
    }
    if (!closed) return fail(`unterminated entity ${index}`, pos + 1);
    entities.push({ index, props });
    pos++;
  }

  // Objects: `{ // Object N :` blocks with transform lines and references.
  for (let index = 0; index < objectCount; index++) {
    let start = -1;
    for (; pos < lines.length; pos++) {
      if (lines[pos]!.includes(`{ // Object ${index}`)) {
        start = pos;
        break;
      }
    }
    if (start < 0) return fail(`missing object ${index}`, pos + 1);
    const header = lines[start]!;
    const colon = header.indexOf(':', header.indexOf('//'));
    const name = colon >= 0 ? header.slice(colon + 1).trim() : '';
    let position: Vec3 = [0, 0, 0];
    let orientation: Vec3 = [0, 0, 0];
    let scale: Vec3 = [1, 1, 1];
    let brush: number | null = null;
    let entity: number | null = null;
    const children: number[] = [];
    let closed = false;
    for (pos = start + 1; pos < lines.length; pos++) {
      const line = lines[pos]!.trim();
      if (line.startsWith('}')) {
        closed = true;
        break;
      }
      if (line.startsWith('Position:')) {
        position = parseVec3(line.slice(9)) ?? position;
      } else if (line.startsWith('Orientation (rad):')) {
        orientation = parseVec3(line.slice('Orientation (rad):'.length)) ?? orientation;
      } else if (line.startsWith('Orientation (deg):')) {
        const deg = parseVec3(line.slice('Orientation (deg):'.length));
        if (deg) orientation = deg.map((v) => (v * Math.PI) / 180) as Vec3;
      } else if (line.startsWith('Scale:')) {
        scale = parseVec3(line.slice(6)) ?? scale;
      } else if (line.startsWith('Brush:')) {
        brush = Number(line.slice(6).trim());
      } else if (line.startsWith('Entity:')) {
        entity = Number(line.slice(7).trim());
      } else if (line.startsWith('Objects:')) {
        // Repeated Objects lines accumulate children.
        for (const part of line.slice(8).split(',')) {
          const child = Number(part.trim());
          if (Number.isInteger(child)) children.push(child);
        }
      }
    }
    if (!closed) return fail(`unterminated object ${index}`, pos + 1);
    objects.push({ index, name, position, orientation, scale, brush, entity, children });
    pos++;
  }

  return { ok: true, file: { brushes, entities, objects } };
}

// Row-major 4x4 matrices, column-vector application: out = a x b.
type Mat4 = number[];

function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out: Mat4 = new Array(16).fill(0);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[row * 4 + k]! * b[k * 4 + col]!;
      out[row * 4 + col] = sum;
    }
  }
  return out;
}

function mat4Translation([x, y, z]: Vec3): Mat4 {
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
}

function mat4Scale([x, y, z]: Vec3): Mat4 {
  return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
}

function mat4RotateX(theta: number): Mat4 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1];
}

function mat4RotateY(theta: number): Mat4 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1];
}

function mat4RotateZ(theta: number): Mat4 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mat4TransformPoint(m: Mat4, [x, y, z]: Vec3): Vec3 {
  return [
    m[0]! * x + m[1]! * y + m[2]! * z + m[3]!,
    m[4]! * x + m[5]! * y + m[6]! * z + m[7]!,
    m[8]! * x + m[9]! * y + m[10]! * z + m[11]!,
  ];
}

/** The qoole object rotation: Rz(-yaw) x Rx(pitch) x Ry(roll). */
function qleRotation([yaw, pitch, roll]: Vec3): Mat4 {
  return mat4Multiply(mat4Multiply(mat4RotateZ(-yaw), mat4RotateX(pitch)), mat4RotateY(roll));
}

/** The local object transform T x R x S. */
function qleLocalMatrix(object: QleObject): Mat4 {
  return mat4Multiply(
    mat4Multiply(mat4Translation(object.position), qleRotation(object.orientation)),
    mat4Scale(object.scale),
  );
}

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function propOf(props: readonly [string, string][], key: string): string | undefined {
  return props.find(([k]) => k === key)?.[1];
}

/**
 * Converts a parsed `.qle` file into a Joole document. Object transforms are
 * baked into world-space brush planes because Joole uses no local transform
 * matrices. The object tree becomes nested groups; an entity-bearing object
 * with brush descendants becomes a brush entity. Entities keep their stored
 * keys verbatim — including origin — because the qoole pivot adjustment
 * needs game-specific bbox data; an entity without a stored origin is
 * placed at its object's transformed pivot (documented approximation).
 */
export function qleToDocument(file: QleFile): MapDocument {
  const nodes = new Map<string, MapNode>();
  const parentOf = new Map<string, string>();
  const link = (node: MapNode, parentId: string, children: string[]): void => {
    nodes.set(node.id, node);
    parentOf.set(node.id, parentId);
    children.push(node.id);
  };

  // The worldspawn comes from entity 0 when it is one, otherwise fresh.
  const entityByIndex = new Map(file.entities.map((entity) => [entity.index, entity]));
  const rootEntity = entityByIndex.get(0);
  const worldspawn: EntityNode = {
    kind: 'entity',
    id: nanoid(),
    props: rootEntity ? [...rootEntity.props] : [['classname', 'worldspawn']],
    children: [],
  };
  if (!propOf(worldspawn.props, 'classname')) {
    worldspawn.props.unshift(['classname', 'worldspawn']);
  }
  nodes.set(worldspawn.id, worldspawn);

  const objectByIndex = new Map(file.objects.map((object) => [object.index, object]));
  const absMatrices = new Map<number, Mat4>();
  const computeAbs = (object: QleObject, parentAbs: Mat4): Mat4 => {
    const abs = mat4Multiply(parentAbs, qleLocalMatrix(object));
    absMatrices.set(object.index, abs);
    return abs;
  };

  const bakeBrush = (brushIndex: number, abs: Mat4): BrushNode | null => {
    const brush = file.brushes.find((b) => b.index === brushIndex);
    if (!brush) return null;
    return {
      kind: 'brush',
      id: nanoid(),
      faces: brush.faces.map((face) => ({
        points: face.points.map((point) => mat4TransformPoint(abs, point)) as [Vec3, Vec3, Vec3],
        tex: {
          name: face.texture,
          offset: [...face.offset] as [number, number],
          rotation: face.rotation,
          scale: [...face.scale] as [number, number],
          contents: face.contents,
          flags: face.flags,
          value: face.value,
          attribsInFile: face.contents !== 0 || face.flags !== 0 || face.value !== 0,
        },
      })),
    };
  };

  /** Collects the descendant brush-object indices of an object subtree. */
  const brushDescendants = (object: QleObject): number[] => {
    const out: number[] = [];
    const walk = (index: number): void => {
      const node = objectByIndex.get(index);
      if (!node) return;
      if (node.brush !== null) out.push(node.index);
      for (const child of node.children) walk(child);
    };
    walk(object.index);
    return out;
  };

  const entityNode = (object: QleObject, abs: Mat4): EntityNode | null => {
    if (object.entity === null) return null;
    const source = entityByIndex.get(object.entity);
    if (!source) return null;
    const props = [...source.props] as [string, string][];
    // An entity without a stored origin is placed at the object pivot; the
    // stored origin otherwise wins (the qoole pivot adjustment needs
    // game-specific bbox data — documented approximation).
    if (!propOf(props, 'origin')) {
      const pivot = mat4TransformPoint(abs, [0, 0, 0]);
      const rounded = pivot.map((v) => Math.round(v * 1000) / 1000);
      props.push(['origin', rounded.map((v) => String(v === 0 ? 0 : v)).join(' ')]);
    }
    return { kind: 'entity', id: nanoid(), props, children: [] };
  };

  /**
   * Recursively converts an object subtree into the parent node's children.
   * Returns nothing; nodes are linked as created.
   */
  const convert = (
    objectIndex: number,
    parentNode: EntityNode | GroupNode,
    parentAbs: Mat4,
  ): void => {
    const object = objectByIndex.get(objectIndex);
    if (!object) return;
    const abs = computeAbs(object, parentAbs);

    // A leaf object referencing a brush.
    if (object.brush !== null && object.children.length === 0 && object.entity === null) {
      const brush = bakeBrush(object.brush, abs);
      if (brush) link(brush, parentNode.id, parentNode.children);
      return;
    }

    const descendants = brushDescendants(object);
    const source = object.entity !== null ? entityByIndex.get(object.entity) : undefined;
    const isWorldspawn = propOf(source?.props ?? [], 'classname') === 'worldspawn';
    // A worldspawn-bearing object is never a model node: its subtree keeps
    // its structure and world brushes land in their groups. Other entities
    // with brush descendants are brush entities and collect all descendant
    // brushes, matching qoole's WriteBrushes2Map export semantics.
    const isModelNode = object.entity !== null && !isWorldspawn && descendants.length > 0;

    let container: EntityNode | GroupNode = parentNode;
    if (object.entity !== null) {
      if (!isWorldspawn) {
        const entity = entityNode(object, abs);
        if (entity) {
          link(entity, parentNode.id, parentNode.children);
          container = entity;
        }
      } else {
        container = worldspawn;
      }
    }

    if (object.entity === null && object.children.length > 0) {
      // A pure grouping object becomes a group.
      const group: GroupNode = {
        kind: 'group',
        id: nanoid(),
        name: object.name,
        props: [],
        children: [],
      };
      link(group, parentNode.id, parentNode.children);
      container = group;
    }

    if (isModelNode) {
      // Brush entity: all descendant brushes bake with their own absolute
      // transforms and become direct children of the entity.
      for (const leafIndex of descendants) {
        const leaf = objectByIndex.get(leafIndex);
        if (!leaf || leaf.brush === null) continue;
        const brush = bakeBrush(leaf.brush, absMatrices.get(leafIndex) ?? abs);
        if (brush) link(brush, container.id, container.children);
      }
      // Non-brush children (nested entities/groups) are unusual in model
      // nodes; they are still walked so nothing is lost.
      for (const child of object.children) {
        const childObject = objectByIndex.get(child);
        if (childObject && childObject.brush === null) {
          convert(child, parentNode, abs);
        }
      }
      return;
    }

    for (const child of object.children) {
      convert(child, container, abs);
    }
  };

  // The root object is index 0 when present; otherwise every top-level object.
  const root = objectByIndex.get(0);
  if (root) {
    convert(0, worldspawn, IDENTITY);
  } else {
    for (const object of file.objects) {
      if (object.index !== 0) convert(object.index, worldspawn, IDENTITY);
    }
  }

  // Empty groups collapse, iterating because nested empties cascade.
  for (;;) {
    const empty = [...nodes].find(
      ([, node]) => node.kind === 'group' && node.children.length === 0,
    );
    if (!empty) break;
    const [id] = empty;
    nodes.delete(id);
    const parentId = parentOf.get(id);
    const parentNode = parentId ? nodes.get(parentId) : undefined;
    if (parentNode && 'children' in parentNode) {
      const at = parentNode.children.indexOf(id);
      if (at >= 0) parentNode.children.splice(at, 1);
    }
  }

  return { nodes, parent: parentOf, worldspawn: worldspawn.id };
}
