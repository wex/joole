import { dot } from '@core/geom/index';
import type { Mat4 } from '@core/geom/index';
import type { BrushNode, MapNode, Id, MapDocument, Patch, Vec3 } from '@core/types/index';
import type { FaceClass } from './brushMesh';
import {
  aabbInFrustum,
  framePerspective,
  frustumPlanes,
  orthoBasis,
  toGlMatrix,
  viewProjection,
  type Aabb,
  type Camera,
  type OrthoCamera,
} from './camera';
import { readViewportColors, type Rgba, type ViewportColors } from './colors';
import { GeometryCache, type FaceBatch } from './geometryCache';
import { createProgram, uniformLocations, type Uniforms } from './gl';
import { buildLitBrushMesh, type LitShadeOptions } from './litMesh';
import type { PreviewLight } from '@core/geom/lightPreview';
import { glRect, layoutViews, VIEW_ORDER, type ViewId, type ViewRect } from './layout';
import { TextureManager, type TextureLoader } from './textures';
import faceFragment from './shaders/face.frag.glsl?raw';
import faceVertex from './shaders/face.vert.glsl?raw';
import gridFragment from './shaders/grid.frag.glsl?raw';
import gridVertex from './shaders/grid.vert.glsl?raw';
import skyFragment from './shaders/sky.frag.glsl?raw';
import skyVertex from './shaders/sky.vert.glsl?raw';
import lineFragment from './shaders/line.frag.glsl?raw';
import lineVertex from './shaders/line.vert.glsl?raw';
import handleVertex from './shaders/handle.vert.glsl?raw';
import handleFragment from './shaders/handle.frag.glsl?raw';
import litVertex from './shaders/lit.vert.glsl?raw';
import litFragment from './shaders/lit.frag.glsl?raw';

/** The draw modes of the 3D view. */
export type Mode3d = 'wireframe' | 'flat' | 'textured' | 'lit';

/** Whether nodraw, clip, hint and skip faces are dimmed or hidden in 3D. */
export type ToolFaceMode = 'dim' | 'hide';

export interface RendererOptions {
  /** Loads textures for the textured mode; without it, faces show the checker. */
  readonly loadTexture?: TextureLoader;
  /** The element whose computed style holds the design tokens. */
  readonly colorSource?: Element;
  /** The wireframe line width in CSS pixels. */
  readonly lineWidth?: number;
  /** The gap between the four views in CSS pixels: the splitter size. */
  readonly gap?: number;
  /** Class colour lookup for point entities (0..1 rgb). */
  readonly entityColorOf?: (node: MapNode) => readonly [number, number, number] | null;
  readonly entityWireframeOf?: (
    node: MapNode,
  ) =>
    | readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[]
    | null;
  /** Entity-local visible bounds for point entities (T3.1). */
  readonly entityLocalBoundsOf?: (
    node: MapNode,
  ) => { readonly min: Vec3; readonly max: Vec3 } | null;
  readonly entityModelOf?: (node: MapNode) => {
    readonly positions: Float32Array;
    readonly uvs: Float32Array;
    readonly numTris: number;
    readonly skin: string;
  } | null;
}

export interface RendererStats {
  readonly frames: number;
  readonly nodes: number;
  readonly batches: number;
  readonly pendingTextures: number;
  readonly textures: readonly { name: string; width: number; height: number }[];
}

/** The 2D view axes: Top is XY, Front is XZ and Side is YZ. */
export const VIEW_AXES = { top: 'xy', front: 'xz', side: 'yz' } as const;

/** The design system's size-splitter. */
const DEFAULT_GAP = 4;
const STATE_UNIT = 1;
const TOOL_FACE_OPACITY = 0.35;
const FACE_OPACITY: Readonly<Record<FaceClass, number>> = {
  opaque: 1,
  sky: 1,
  trans33: 0.33,
  trans66: 0.66,
  tool: TOOL_FACE_OPACITY,
};

const FACE_UNIFORMS = [
  'uViewProjection',
  'uTextureSize',
  'uState',
  'uTexture',
  'uColor',
  'uTextured',
  'uShaded',
  'uSelectColor',
] as const;
const LIT_UNIFORMS = ['uViewProjection', 'uTextureSize', 'uTexture'] as const;
const SKY_UNIFORMS = ['uViewProjection', 'uCenter', 'uScale', 'uTexture'] as const;
const LINE_UNIFORMS = [
  'uViewProjection',
  'uViewportSize',
  'uWidth',
  'uPass',
  'uEntitiesOnly',
  'uSelectedOnly',
  'uState',
  'uBrushColor',
  'uEntityColor',
  'uSelectColor',
  'uInvalidColor',
  'uLeakColor',
  'uPortalColor',
  'uHandleColor',
  'uFaceColor',
] as const;
const HANDLE_UNIFORMS = [
  'uViewProjection',
  'uViewportSize',
  'uScale',
  'uSize',
  'uIdleColor',
  'uHoverColor',
  'uBorderColor',
] as const;

const GRID_UNIFORMS = [
  'uViewportOrigin',
  'uWorldOrigin',
  'uUnitsPerPixel',
  'uGridSize',
  'uMajorA',
  'uMajorB',
  'uBackground',
  'uMinorColor',
  'uMajorColor',
  'uAxisColor',
] as const;

interface Program<T extends string> {
  readonly program: WebGLProgram;
  readonly uniforms: Uniforms<T>;
}

function defaultCamera(view: ViewId): Camera {
  if (view === '3d') {
    return framePerspective(null, 1);
  }
  return { kind: 'ortho', axis: VIEW_AXES[view], center: [0, 0, 0], zoom: 1 };
}

/**
 * Draws the document in four views from one WebGL2 context and one canvas,
 * with gl.scissor and gl.viewport (spec, Rendering with WebGL2). It accepts
 * only core types and camera data, and draws only on demand: every change
 * calls invalidate(), which schedules a single frame.
 */

/**
 * The skybox cube of the worldspawn sky environment (T6.6i), built with the
 * face mapping of `ref_gl/gl_warp.c` (verified 09.12.2026): st_to_vec per
 * face, the quad corners (-1,-1) (-1,1) (1,1) (1,-1), uv u=(s+1)/2, v=1-(t+1)/2
 * and the texture permutation skytexorder — face i binds image rt/bk/lf/ft/up/dn
 * index [0,2,1,3,4,5][i]. Positions are the unit cube; the shader scales and
 * centres them on the camera.
 */
const SKY_ST_TO_VEC = [
  [3, -1, 2],
  [-3, 1, 2],
  [1, 3, 2],
  [-1, -3, 2],
  [-2, -1, 3],
  [2, -1, -3],
] as const;
/** Face i uses the env image with this suffix index (rt bk lf ft up dn). */
const SKY_TEX_ORDER = [0, 2, 1, 3, 4, 5] as const;
const SKY_SUFFIXES = ['rt', 'bk', 'lf', 'ft', 'up', 'dn'] as const;

function buildSkyboxData(): Float32Array {
  const out = new Float32Array(6 * 6 * 5);
  let at = 0;
  for (let face = 0; face < 6; face++) {
    const corners: [number, number][] = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ];
    const verts = corners.map(([sc, tc]) => {
      const b = [sc, tc, 1];
      const pos = [0, 0, 0];
      for (let j = 0; j < 3; j++) {
        const k = SKY_ST_TO_VEC[face]![j]!;
        pos[j] = k < 0 ? -b[-k - 1]! : b[k - 1]!;
      }
      return { pos, uv: [(sc + 1) / 2, 1 - (tc + 1) / 2] };
    });
    for (const tri of [
      [0, 1, 2],
      [0, 2, 3],
    ]) {
      for (const c of tri) {
        const v = verts[c]!;
        out[at++] = v.pos[0]!;
        out[at++] = v.pos[1]!;
        out[at++] = v.pos[2]!;
        out[at++] = v.uv[0]!;
        out[at++] = v.uv[1]!;
      }
    }
  }
  return out;
}

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly cache: GeometryCache;
  private readonly textures: TextureManager;
  /** Texture animation chain links: name → next frame's name (T375.11). */
  private animChains: ReadonlyMap<string, string> = new Map();
  /** The global animation step; the Q2 engine animates texture chains at 2 fps. */
  private animFrame = 0;
  /** Chain resolution cache for the current frame, invalidated on frame changes. */
  private animResolved = new Map<string, string>();
  private readonly face: Program<(typeof FACE_UNIFORMS)[number]>;
  private readonly line: Program<(typeof LINE_UNIFORMS)[number]>;
  private readonly handle: Program<(typeof HANDLE_UNIFORMS)[number]>;
  private readonly lit: Program<(typeof LIT_UNIFORMS)[number]>;
  private readonly sky: Program<(typeof SKY_UNIFORMS)[number]>;
  private skyVao: WebGLVertexArrayObject | null = null;
  private skyName: string | null = null;
  private readonly grid: Program<(typeof GRID_UNIFORMS)[number]>;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly multiDraw: WEBGL_multi_draw | null;
  private readonly resizeObserver: ResizeObserver;
  private readonly colorSource: Element;
  private readonly lineWidth: number;
  private readonly gap: number;
  private readonly matrix = new Float32Array(16);
  private readonly cameras = new Map<ViewId, Camera>(
    VIEW_ORDER.map((view) => [view, defaultCamera(view)]),
  );
  private colors: ViewportColors;
  private handleSize = 14;
  private doc: Readonly<MapDocument> | null = null;
  private mode3d: Mode3d = 'textured';
  // T6.19: the lit style's tessellated meshes, built lazily on entry and
  // rebuilt on any document or light change while the style is active.
  private litOptions: LitShadeOptions = {
    lights: [],
    grid: 64,
    ambient: 0.06,
    brightness: 0.004,
  };
  private litDirty = true;
  private litMeshes = new Map<
    string,
    { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; texture: string; vertexCount: number }[]
  >();
  private litBuilt = false;
  private toolFaces: ToolFaceMode = 'dim';
  private maximized: ViewId | null = null;
  private gridSize = 8;
  private gridVisible = true;
  private gridMajorEvery = 8;
  private frameRequest: number | null = null;
  private frames = 0;
  private idleWaiters: (() => void)[] = [];
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    options: RendererOptions = {},
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: true,
      premultipliedAlpha: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is not available');
    }
    this.gl = gl;
    this.colorSource = options.colorSource ?? document.documentElement;
    this.lineWidth = options.lineWidth ?? 1;
    this.gap = options.gap ?? DEFAULT_GAP;
    this.colors = readViewportColors(getComputedStyle(this.colorSource));
    this.multiDraw = gl.getExtension('WEBGL_multi_draw');

    const face = createProgram(gl, faceVertex, faceFragment);
    const line = createProgram(gl, lineVertex, lineFragment);
    const grid = createProgram(gl, gridVertex, gridFragment);
    const handle = createProgram(gl, handleVertex, handleFragment);
    this.face = { program: face, uniforms: uniformLocations(gl, face, FACE_UNIFORMS) };
    this.line = { program: line, uniforms: uniformLocations(gl, line, LINE_UNIFORMS) };
    this.grid = { program: grid, uniforms: uniformLocations(gl, grid, GRID_UNIFORMS) };
    this.handle = { program: handle, uniforms: uniformLocations(gl, handle, HANDLE_UNIFORMS) };
    const lit = createProgram(gl, litVertex, litFragment);
    this.lit = { program: lit, uniforms: uniformLocations(gl, lit, LIT_UNIFORMS) };
    const skyProgram = createProgram(gl, skyVertex, skyFragment);
    this.sky = { program: skyProgram, uniforms: uniformLocations(gl, skyProgram, SKY_UNIFORMS) };
    this.emptyVao = gl.createVertexArray();

    this.cache = new GeometryCache(
      gl,
      options.entityColorOf,
      options.entityWireframeOf,
      options.entityLocalBoundsOf,
      options.entityModelOf,
    );
    this.textures = new TextureManager(
      gl,
      options.loadTexture ?? null,
      () => this.invalidate(),
      this.placeholderColors(),
    );

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) {
        return;
      }
      const box = entry.devicePixelContentBoxSize?.[0];
      const ratio = window.devicePixelRatio || 1;
      const width = box ? box.inlineSize : Math.round(entry.contentRect.width * ratio);
      const height = box ? box.blockSize : Math.round(entry.contentRect.height * ratio);
      this.resize(width, height);
    });
    this.resizeObserver.observe(canvas);
    const ratio = window.devicePixelRatio || 1;
    this.resize(Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio));
  }

  /** Sets the texture animation chain links (T375.11). */
  setAnimChains(chains: ReadonlyMap<string, string>): void {
    this.animChains = chains;
    this.animResolved.clear();
    this.invalidate();
  }

  /** Advances the texture animation frame; zero disables animation (T375.11). */
  setAnimFrame(frame: number): void {
    if (frame === this.animFrame) return;
    this.animFrame = frame;
    this.animResolved.clear();
    this.invalidate();
  }

  /**
   * Resolves a texture name through its animation chain at the current frame,
   * walking frame % chain-length steps with cycle protection.
   */
  private resolveAnimated(name: string): string {
    if (this.animFrame === 0 || !this.animChains.has(name)) return name;
    const cached = this.animResolved.get(name);
    if (cached !== undefined) return cached;
    // Measure the chain length from this entry point.
    let length = 0;
    let cursor: string | undefined = name;
    const seen = new Set<string>();
    while (cursor !== undefined && !seen.has(cursor)) {
      seen.add(cursor);
      length++;
      cursor = this.animChains.get(cursor);
    }
    // A chain that leaves the map or never cycles back to this name animates
    // only within its known links.
    const step = this.animFrame % Math.max(1, length);
    let resolved = name;
    for (let i = 0; i < step; i++) {
      resolved = this.animChains.get(resolved) ?? resolved;
    }
    this.animResolved.set(name, resolved);
    return resolved;
  }

  /** Toggles point-entity wireframe rendering (T375.7) and resyncs the cache. */
  setShowEntities(show: boolean): void {
    if (this.cache.showEntities === show) return;
    this.cache.showEntities = show;
    if (this.lastDocument) this.setDocument(this.lastDocument);
  }

  private lastDocument: Readonly<MapDocument> | null = null;

  setDocument(doc: Readonly<MapDocument>): void {
    this.lastDocument = doc;
    this.doc = doc;
    this.cache.setDocument(doc);
    if (this.mode3d === 'lit') this.litDirty = true;
    this.invalidate();
  }

  /** Updates only the nodes a patch reports; doc is the state after it. */
  applyPatch(doc: Readonly<MapDocument>, patch: Patch): void {
    this.doc = doc;
    this.cache.applyPatch(doc, patch);
    if (this.mode3d === 'lit') this.litDirty = true;
    this.invalidate();
  }

  setSelection(ids: Iterable<Id>): void {
    if (this.doc) {
      this.cache.setSelection(this.doc, ids);
      this.invalidate();
    }
  }

  /** Draws the qbsp3 leak polyline in the leak colour (empty clears it). */
  setLeakPath(segments: readonly (readonly [Vec3, Vec3])[]): void {
    this.cache.setLeakPath(segments);
  }

  /** The compile portals overlay (T5.46): empty hides it. */
  setPortalLines(segments: readonly (readonly [Vec3, Vec3])[]): void {
    this.cache.setPortalLines(segments);
  }

  /** Rebuilds one node's geometry, e.g. when its model finished loading. */
  refreshNode(id: string): void {
    if (!this.doc) return;
    this.cache.refreshNode(this.doc, id);
  }

  /** Dims everything outside the entered scope (null clears the scope). */
  /** T5.35: optional tint for all-detail brushes in the 2D views. */
  setDetailTint(enabled: boolean): void {
    if (!this.doc) return;
    this.cache.setDetailTint(this.doc, enabled);
    this.invalidate();
  }

  /** T6.5: per-brush layer tint, null clears it. */
  setBrushTint(fn: ((node: BrushNode) => readonly [number, number, number] | null) | null): void {
    if (!this.doc) return;
    this.cache.setBrushTint(this.doc, fn);
    this.invalidate();
  }

  /** T5.26: display-filter predicates; null clears a category. */
  setDisplayFilter(
    face: ((tex: { flags: number; contents: number }) => boolean) | null,
    node: ((node: MapNode) => boolean) | null,
  ): void {
    if (!this.doc) return;
    this.cache.setDisplayFilter(this.doc, face, node);
    this.invalidate();
  }

  /** T5.25: hide instead of dim everything outside the scope. */
  setScopeHidden(value: boolean): void {
    if (!this.doc) return;
    this.cache.setScopeHidden(this.doc, value);
    this.invalidate();
  }

  setScope(scopeId: string | null): void {
    if (!this.doc) return;
    this.cache.setScope(this.doc, scopeId);
  }

  /** Transient editing lines: ghost previews and drag rectangles. */
  setToolPreview(
    segments: readonly (readonly [Vec3, Vec3])[],
    invalid: readonly (readonly [Vec3, Vec3])[] = [],
  ): void {
    if (this.cache.setToolPreview(segments, invalid)) {
      this.invalidate();
    }
  }

  /** The orbit-pivot crosshair (T5.10), null hides it. */
  setCrosshair(point: Vec3 | null): void {
    if (this.cache.setCrosshair(point)) {
      this.invalidate();
    }
  }

  /** The snapped-cursor cross of the creation tools (null hides it). */
  setCursor(point: Vec3 | null): void {
    if (this.cache.setCursor(point)) {
      this.invalidate();
    }
  }

  /** The brushes a drag is currently editing, drawn in the selection style. */
  setEditing(ids: ReadonlySet<Id>): void {
    if (this.cache.setEditing(ids)) {
      this.invalidate();
    }
  }

  /** The idle handle dot diameter in CSS px; hover and active are 9/7 of it (T15.3). */
  setHandleSize(size: number): void {
    if (size !== this.handleSize) {
      this.handleSize = size;
      this.invalidate();
    }
  }

  /** The handle dots being drawn (for tests). */
  handleDots(): readonly { point: Vec3; state: 0 | 1 | 2 }[] {
    return this.cache.handleList;
  }

  /** The vertex/edge/face handle dots, drawn as screen-space squares. */
  setHandles(handles: readonly { point: Vec3; state: 0 | 1 | 2 }[]): void {
    if (this.cache.setHandles(handles)) {
      this.invalidate();
    }
  }

  /** The texture tool's picked faces: a translucent fill in 3D, outlines in 2D. */
  setFaceHighlight(polygons: readonly (readonly Vec3[])[]): void {
    if (this.cache.setFaceHighlight(polygons)) {
      this.invalidate();
    }
  }

  /** Persistent target–targetname link lines in the 2D views. */
  setTargetLinks(segments: readonly (readonly [Vec3, Vec3])[]): void {
    this.cache.setTargetLinks(segments);
  }

  /** Group-pick mode overlay boxes (T1.13). */
  setGroupOverlay(
    segments: readonly (readonly [Vec3, Vec3])[],
    hover: readonly (readonly [Vec3, Vec3])[],
  ): void {
    this.cache.setGroupOverlay(segments, hover);
  }

  setCamera(view: ViewId, camera: Camera): void {
    this.cameras.set(view, camera);
    this.invalidate();
  }

  getCamera(view: ViewId): Camera {
    return this.cameras.get(view)!;
  }

  /**
   * Captures one view as RGBA pixels (T6.11): draws synchronously and
   * reads the view's rectangle back in the same task, so
   * `preserveDrawingBuffer` stays off. The rows are flipped to top-down
   * image order. Returns null for a view smaller than one pixel.
   */
  captureView(view: ViewId): { width: number; height: number; pixels: Uint8Array } | null {
    const rect = this.viewRects().get(view);
    if (!rect || rect.width < 1 || rect.height < 1) return null;
    if (this.frameRequest !== null) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
    }
    this.draw();
    const [x, y, w, h] = glRect(rect, this.canvas.height);
    const raw = new Uint8Array(w * h * 4);
    this.gl.readPixels(x, y, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, raw);
    const pixels = new Uint8Array(w * h * 4);
    const row = w * 4;
    for (let i = 0; i < h; i++) {
      pixels.set(raw.subarray((h - 1 - i) * row, (h - i) * row), i * row);
    }
    return { width: w, height: h, pixels };
  }

  /** The worldspawn sky environment name, or null for no skybox (T6.6i). */
  setSky(name: string | null): void {
    if (this.skyName === name) return;
    this.skyName = name;
    this.invalidate();
  }

  setMode3d(mode: Mode3d): void {
    this.mode3d = mode;
    if (mode !== 'lit') {
      // T6.19/D10: the tessellated meshes exist only while the style is
      // active; leaving it frees them.
      this.freeLitMeshes();
    }
    this.invalidate();
  }

  /** The lights and shading controls of the Lit style (T6.19). */
  setPreviewLights(options: {
    lights: readonly PreviewLight[];
    grid?: number;
    ambient?: number;
    brightness?: number;
  }): void {
    this.litOptions = {
      lights: options.lights,
      grid: options.grid ?? this.litOptions.grid,
      ambient: options.ambient ?? this.litOptions.ambient,
      brightness: options.brightness ?? this.litOptions.brightness,
    };
    if (this.mode3d === 'lit') {
      this.litDirty = true;
      this.invalidate();
    }
  }

  private freeLitMeshes(): void {
    const gl = this.gl;
    for (const parts of this.litMeshes.values()) {
      for (const part of parts) {
        gl.deleteVertexArray(part.vao);
        gl.deleteBuffer(part.buffer);
      }
    }
    this.litMeshes.clear();
    this.litBuilt = false;
    this.litDirty = true;
  }

  /**
   * Builds the tessellated lit meshes of every brush in the document.
   * Deliberately simple: a full rebuild on entry and on change while the
   * style is active — the preview is meant for editing feedback, not for
   * per-frame updates, and the tessellation is pure javascript so a full
   * rebuild of even a large map stays interactive.
   */
  private buildLitMeshes(): void {
    if (!this.doc) return;
    const gl = this.gl;
    this.freeLitMeshes();
    const options = this.litOptions;
    for (const node of this.doc.nodes.values()) {
      if (node.kind !== 'brush' || node.hidden) continue;
      const built = buildLitBrushMesh(node, options);
      const parts: {
        vao: WebGLVertexArrayObject;
        buffer: WebGLBuffer;
        texture: string;
        vertexCount: number;
      }[] = [];
      for (const part of built) {
        if (part.vertexCount === 0) continue;
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, part.data, gl.STATIC_DRAW);
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, true, 24, 20);
        gl.bindVertexArray(null);
        parts.push({ vao, buffer, texture: part.texture, vertexCount: part.vertexCount });
      }
      if (parts.length > 0) {
        this.litMeshes.set(node.id, parts);
      }
    }
    this.litDirty = false;
    this.litBuilt = true;
  }

  setToolFaces(mode: ToolFaceMode): void {
    this.toolFaces = mode;
    this.invalidate();
  }

  /** Maximises one view to the whole canvas, or restores the 2 × 2 grid. */
  setMaximized(view: ViewId | null): void {
    this.maximized = view;
    this.invalidate();
  }

  /** The grid size of the 2D views in units: a power of two from 1 to 256. */
  /** Grid display options (T5.15): lines on/off and a thick line every N lines. */
  setGridOptions(visible: boolean, majorEvery: number): void {
    if (this.gridVisible === visible && this.gridMajorEvery === majorEvery) return;
    this.gridVisible = visible;
    this.gridMajorEvery = Math.max(1, majorEvery);
    this.invalidate();
  }

  setGridSize(size: number): void {
    this.gridSize = size;
    this.invalidate();
  }

  /** Re-requests every texture, used when game data becomes available. */
  reloadTextures(): void {
    this.textures.reset();
    this.invalidate();
  }

  /** Re-reads the design tokens; call it whenever the theme changes. */
  refreshColors(): void {
    this.colors = readViewportColors(getComputedStyle(this.colorSource));
    this.textures.setPlaceholderColors(this.placeholderColors());
    this.invalidate();
  }

  /**
   * The ratio of canvas backing-store pixels to CSS pixels. This is not
   * necessarily window.devicePixelRatio: the backing store is sized from
   * devicePixelContentBoxSize, and the two disagree wherever the browser
   * rasterises the canvas 1:1 despite a higher devicePixelRatio. Input
   * conversion must use this ratio so the picking maths always matches what
   * is actually on screen.
   */
  backingRatio(): number {
    const css = this.canvas.getBoundingClientRect().width;
    return css > 0 && this.canvas.width > 0 ? this.canvas.width / css : 1;
  }

  /** The view rectangles in device pixels with a top-left origin. */
  viewRects(): Map<ViewId, ViewRect> {
    const ratio = window.devicePixelRatio || 1;
    return layoutViews(this.canvas.width, this.canvas.height, this.maximized, this.gap * ratio);
  }

  /** The bounds of everything drawn, for framing the cameras. */
  bounds(): Aabb | null {
    return this.cache.bounds();
  }

  stats(): RendererStats {
    return {
      frames: this.frames,
      nodes: this.cache.records.size,
      batches: this.cache.batches.size,
      pendingTextures: this.textures.pending,
      textures: this.textures.loadedTextures(),
    };
  }

  /** Schedules one frame. Nothing is drawn without a change. */
  invalidate(): void {
    if (this.frameRequest === null && !this.disposed) {
      this.frameRequest = requestAnimationFrame(() => this.draw());
    }
  }

  /** Resolves after a frame when no frame is scheduled and no texture is loading. */
  whenIdle(): Promise<void> {
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve);
      if (this.frames > 0) {
        this.settleIdle();
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    if (this.frameRequest !== null) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
    }
    this.resizeObserver.disconnect();
    this.cache.dispose();
    this.textures.dispose();
    const gl = this.gl;
    this.freeLitMeshes();
    gl.deleteProgram(this.face.program);
    gl.deleteProgram(this.line.program);
    gl.deleteProgram(this.handle.program);
    gl.deleteProgram(this.grid.program);
    gl.deleteProgram(this.lit.program);
    gl.deleteVertexArray(this.emptyVao);
  }

  private placeholderColors(): readonly [Rgba, Rgba] {
    return [this.colors['vp-scope-dim'], this.colors['vp-label']];
  }

  private resize(width: number, height: number): void {
    if (width > 0 && height > 0 && (this.canvas.width !== width || this.canvas.height !== height)) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.invalidate();
  }

  private settleIdle(): void {
    if (this.frameRequest === null && this.textures.pending === 0) {
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  }

  private draw(): void {
    this.frameRequest = null;
    const gl = this.gl;
    const { width, height } = this.canvas;
    const surface = this.colors['surface-0'];
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, width, height);
    gl.clearColor(surface[0], surface[1], surface[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    this.cache.bindState(STATE_UNIT);

    const background = this.colors['vp-bg'];
    for (const [view, rect] of this.viewRects()) {
      if (rect.width < 1 || rect.height < 1) {
        continue;
      }
      const [x, y, w, h] = glRect(rect, height);
      gl.viewport(x, y, w, h);
      gl.scissor(x, y, w, h);
      gl.clearColor(background[0], background[1], background[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const camera = this.cameras.get(view)!;
      const vp = viewProjection(camera, w, h);
      if (camera.kind === 'ortho') {
        if (this.gridVisible) this.drawGrid(camera, x, y, w, h);
        this.drawLines(vp, w, h, false);
        this.drawFaceLines(vp, w, h);
        this.drawHandles(vp, w, h);
      } else {
        this.draw3d(vp, w, h);
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    this.frames++;
    this.settleIdle();
  }

  private drawGrid(camera: OrthoCamera, x: number, y: number, w: number, h: number): void {
    const gl = this.gl;
    const { program, uniforms: u } = this.grid;
    const { right, up } = orthoBasis(camera.axis);
    const unitsPerPixel = 1 / camera.zoom;
    const grid = this.gridSize;
    gl.useProgram(program);
    gl.uniform2f(u.uViewportOrigin, x, y);
    gl.uniform2f(
      u.uWorldOrigin,
      dot(camera.center, right) - (w / 2) * unitsPerPixel,
      dot(camera.center, up) - (h / 2) * unitsPerPixel,
    );
    gl.uniform1f(u.uUnitsPerPixel, unitsPerPixel);
    gl.uniform1f(u.uGridSize, grid);
    gl.uniform1f(u.uMajorA, grid * this.gridMajorEvery);
    gl.uniform1f(u.uMajorB, grid < 64 ? 64 : grid * 8);
    gl.uniform4fv(u.uBackground, this.colors['vp-bg']);
    gl.uniform4fv(u.uMinorColor, this.colors['vp-grid-minor']);
    gl.uniform4fv(u.uMajorColor, this.colors['vp-grid-major']);
    gl.uniform4fv(u.uAxisColor, this.colors['vp-axis']);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawHandles(vp: Mat4, w: number, h: number): void {
    const count = this.cache.handles.drawCount;
    if (count === 0) {
      return;
    }
    const gl = this.gl;
    const { program, uniforms: u } = this.handle;
    gl.useProgram(program);
    gl.uniformMatrix4fv(u.uViewProjection, false, toGlMatrix(vp, this.matrix));
    gl.uniform2f(u.uViewportSize, w, h);
    gl.uniform1f(u.uScale, this.backingRatio());
    gl.uniform1f(u.uSize, this.handleSize);
    gl.uniform4fv(u.uIdleColor, this.colors['vp-handle']);
    gl.uniform4fv(u.uHoverColor, this.colors['vp-select']);
    gl.uniform4fv(u.uBorderColor, this.colors['vp-bg']);
    gl.bindVertexArray(this.cache.handles.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  private drawLines(
    vp: Mat4,
    w: number,
    h: number,
    entitiesOnly: boolean,
    selectedOnly = false,
    lines = this.cache.lines,
    passes: readonly number[] = [0, 1],
  ): void {
    const count = lines.drawCount;
    if (count === 0) {
      return;
    }
    const gl = this.gl;
    const { program, uniforms: u } = this.line;
    gl.useProgram(program);
    gl.uniformMatrix4fv(u.uViewProjection, false, toGlMatrix(vp, this.matrix));
    gl.uniform2f(u.uViewportSize, w, h);
    gl.uniform1f(u.uWidth, this.lineWidth * this.backingRatio());
    gl.uniform1i(u.uEntitiesOnly, entitiesOnly ? 1 : 0);
    gl.uniform1i(u.uSelectedOnly, selectedOnly ? 1 : 0);
    gl.uniform1i(u.uState, STATE_UNIT);
    gl.uniform4fv(u.uBrushColor, this.colors['vp-brush']);
    gl.uniform4fv(u.uEntityColor, this.colors['vp-entity']);
    gl.uniform4fv(u.uSelectColor, this.colors['vp-select']);
    gl.uniform4fv(u.uInvalidColor, this.colors['vp-invalid']);
    gl.uniform4fv(u.uHandleColor, this.colors['vp-handle']);
    gl.uniform4fv(u.uLeakColor, this.colors['vp-leak']);
    gl.uniform4fv(u.uPortalColor, this.colors['vp-portal']);
    gl.uniform4fv(u.uFaceColor, this.colors['vp-face']);
    gl.bindVertexArray(lines.vao);
    for (const pass of passes) {
      gl.uniform1i(u.uPass, pass);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
  }

  /** The texture-tool face outlines always draw after the ordinary line passes. */
  private drawFaceLines(vp: Mat4, w: number, h: number): void {
    this.drawLines(vp, w, h, false, false, this.cache.faceLines, [1]);
  }

  private draw3dLit(vp: Mat4, w: number, h: number): void {
    if (this.litDirty || !this.litBuilt) {
      this.buildLitMeshes();
    }
    const gl = this.gl;
    const { program, uniforms: u } = this.lit;
    gl.useProgram(program);
    gl.uniformMatrix4fv(u.uViewProjection, false, toGlMatrix(vp, this.matrix));
    gl.uniform1i(u.uTexture, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.activeTexture(gl.TEXTURE0);
    for (const parts of this.litMeshes.values()) {
      for (const part of parts) {
        const texture = this.textures.get(this.resolveAnimated(part.texture));
        gl.bindTexture(gl.TEXTURE_2D, texture.texture);
        gl.uniform2f(u.uTextureSize, texture.width, texture.height);
        gl.bindVertexArray(part.vao);
        gl.drawArrays(gl.TRIANGLES, 0, part.vertexCount);
      }
    }
    gl.disable(gl.CULL_FACE);
    this.drawLines(vp, w, h, false, true);
    this.drawFaceLines(vp, w, h);
    gl.disable(gl.DEPTH_TEST);
    this.drawHandles(vp, w, h);
  }

  /**
   * The worldspawn sky environment (T6.6i): a cube centred on the camera,
   * drawn before everything without writing depth, so the world covers it.
   * Faces whose env image is missing are skipped; the geometry and texture
   * order follow ref_gl/gl_warp.c. Textured mode only.
   */
  private drawSkybox(vp: Mat4): void {
    if (!this.skyName) return;
    const camera = this.cameras.get('3d');
    if (!camera || camera.kind !== 'perspective') return;
    const gl = this.gl;
    const faces: { texture: WebGLTexture; face: number }[] = [];
    for (let face = 0; face < 6; face++) {
      const suffix = SKY_SUFFIXES[SKY_TEX_ORDER[face]!]!;
      const bound = this.textures.get(`env/${this.skyName}${suffix}.pcx`);
      if (bound.loaded) faces.push({ texture: bound.texture, face });
    }
    if (faces.length === 0) return;
    if (!this.skyVao) {
      const vao = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, buildSkyboxData(), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
      gl.bindVertexArray(null);
      this.skyVao = vao;
    }
    const { program, uniforms: u } = this.sky;
    gl.useProgram(program);
    gl.uniformMatrix4fv(u.uViewProjection, false, toGlMatrix(vp, this.matrix));
    gl.uniform3f(u.uCenter, camera.position[0], camera.position[1], camera.position[2]);
    gl.uniform1f(u.uScale, 2300);
    gl.uniform1i(u.uTexture, 0);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.skyVao);
    for (const face of faces) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, face.texture);
      gl.drawArrays(gl.TRIANGLES, face.face * 6, 6);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
    // The batch pass keeps using the face program's uniforms afterwards, so
    // the binding must be restored — WebGL uniforms belong to the program.
    gl.useProgram(this.face.program);
  }

  private draw3d(vp: Mat4, w: number, h: number): void {
    if (this.mode3d === 'lit') {
      this.draw3dLit(vp, w, h);
      return;
    }
    if (this.mode3d === 'wireframe') {
      this.drawLines(vp, w, h, false);
      this.drawFaceLines(vp, w, h);
      return;
    }
    const gl = this.gl;
    const planes = frustumPlanes(vp);
    const visible = new Set<Id>();
    for (const [id, record] of this.cache.records) {
      // T6.6i: entities carry batch geometry once their model is loaded.
      if (record.aabb && aabbInFrustum(planes, record.aabb)) {
        if (record.kind === 'brush' || record.batchKeys.length > 0) visible.add(id);
      }
    }
    const { program, uniforms: u } = this.face;
    gl.useProgram(program);
    gl.uniformMatrix4fv(u.uViewProjection, false, toGlMatrix(vp, this.matrix));
    gl.uniform1i(u.uState, STATE_UNIT);
    gl.uniform1i(u.uTexture, 0);
    gl.uniform4fv(u.uSelectColor, this.colors['vp-select']);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);

    if (this.mode3d === 'textured') this.drawSkybox(vp);

    // Opaque faces and sky first, then the transparent and tool faces last,
    // blended over them without writing depth.
    const batches = [...this.cache.batches.values()];
    for (const batch of batches) {
      if (batch.cls === 'opaque' || batch.cls === 'sky') {
        this.drawBatch(batch, visible);
      }
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (const batch of batches) {
      const transparent = batch.cls === 'trans33' || batch.cls === 'trans66';
      if (transparent || (batch.cls === 'tool' && this.toolFaces === 'dim')) {
        this.drawBatch(batch, visible);
      }
    }
    // The texture tool's picked faces: a translucent vp-face fill over
    // the faces themselves, depth-tested but not writing depth.
    const highlightCount = this.cache.faceHighlight.drawCount;
    if (highlightCount > 0) {
      const face = this.colors['vp-face'];
      gl.uniform1i(u.uTextured, 0);
      gl.uniform1i(u.uShaded, 0);
      gl.uniform4f(u.uColor, face[0], face[1], face[2], 0.35);
      // The highlight is an overlay: double-sided, because brush windings
      // are clockwise viewed from outside and the fill must show from the
      // side the face was picked on (T15.7).
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(this.cache.faceHighlight.vao);
      gl.drawArrays(gl.TRIANGLES, 0, highlightCount);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    // Lines in the textured view: pass 0 keeps only the point entity boxes,
    // pass 1 draws every selected line — selected and editing brush
    // outlines, the paint ghost, the clip line, handles and the cursor —
    // depth-tested so walls in front still hide them.
    this.drawLines(vp, w, h, false, true);
    this.drawFaceLines(vp, w, h);
    gl.disable(gl.DEPTH_TEST);
    // The handle dots float over everything, in the textured view too.
    this.drawHandles(vp, w, h);
  }

  private drawBatch(batch: FaceBatch, visible: ReadonlySet<Id>): void {
    const ranges: [number, number][] = [];
    for (const [id, range] of batch.store.ranges) {
      if (visible.has(id)) {
        ranges.push([range.offset, range.count]);
      }
    }
    if (ranges.length === 0) {
      return;
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const firsts: number[] = [];
    const counts: number[] = [];
    for (const [offset, count] of ranges) {
      const last = firsts.length - 1;
      if (last >= 0 && firsts[last]! + counts[last]! === offset) {
        counts[last]! += count;
      } else {
        firsts.push(offset);
        counts.push(count);
      }
    }

    const gl = this.gl;
    const u = this.face.uniforms;
    const opacity = FACE_OPACITY[batch.cls];
    const skyTexture =
      batch.cls === 'sky' && this.mode3d === 'textured'
        ? this.textures.get(this.resolveAnimated(batch.texture))
        : null;
    if (batch.cls === 'sky' && skyTexture?.loaded) {
      // T5.42: sky faces show their texture in the textured view — the world
      // sky preview — instead of the flat sky colour.
      const texture = skyTexture;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture.texture);
      gl.uniform2f(u.uTextureSize, texture.width, texture.height);
      gl.uniform1i(u.uTextured, 1);
      gl.uniform1i(u.uShaded, 1);
      gl.uniform4f(u.uColor, 1, 1, 1, opacity);
    } else if (batch.cls === 'sky' || batch.cls === 'tool') {
      const color = this.colors[batch.cls === 'sky' ? 'vp-sky' : 'vp-toolface'];
      gl.uniform1i(u.uTextured, 0);
      gl.uniform1i(u.uShaded, batch.cls === 'tool' ? 1 : 0);
      gl.uniform4f(u.uColor, color[0], color[1], color[2], opacity);
    } else if (this.mode3d === 'textured') {
      const texture = this.textures.get(this.resolveAnimated(batch.texture));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture.texture);
      gl.uniform2f(u.uTextureSize, texture.width, texture.height);
      gl.uniform1i(u.uTextured, 1);
      gl.uniform1i(u.uShaded, 1);
      gl.uniform4f(u.uColor, 1, 1, 1, opacity);
    } else {
      const color = this.colors['vp-brush'];
      gl.uniform1i(u.uTextured, 0);
      gl.uniform1i(u.uShaded, 1);
      gl.uniform4f(u.uColor, color[0], color[1], color[2], opacity);
    }
    gl.bindVertexArray(batch.store.vao);
    if (this.multiDraw) {
      this.multiDraw.multiDrawArraysWEBGL(gl.TRIANGLES, firsts, 0, counts, 0, firsts.length);
    } else {
      for (let i = 0; i < firsts.length; i++) {
        gl.drawArrays(gl.TRIANGLES, firsts[i]!, counts[i]!);
      }
    }
  }
}
