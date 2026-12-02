import { analyzeBrush, mat4Translation, SPHERE_SIDE_PRESETS, texAxes } from '@core/geom/index';
import { stepTextureFocus as stepFocus, textureFocus as resolveFocus } from './textureFocus';
import {
  reparentNodePatch,
  addNodePatch,
  createEmptyDocument,
  createId,
  applyPatch,
  mergePatches,
  replaceNodePatch,
  checkBrushGeometry,
  checkMapProblems,
  type MapProblem,
} from '@core/doc/index';
import {
  mergeEntityDefs,
  parseQuakedBlocks,
  parseMap,
  parseMd2Mesh,
  type Md2Mesh,
  parseQle,
  qleToDocument,
  importBsp,
  readPcxPalette,
  readProject,
  readWalHeader,
  writePak,
  writeZip,
  writeMap,
  writeProject,
} from '@core/formats/index';
import q2defText from '../game/q2/q2.def?raw';
import { addRecentFile, removeRecentFile } from './recentFiles';
import { noDisplayFilter, type DisplayFilter } from './displayFilter';
import {
  isSnippetText,
  offsetSnippetText,
  selectionToSnippetText,
  snippetToPastePatch,
} from './snippet';
import { layerState, nodeLayer, parseLayers, type LayerRow } from './layers';
import { convertBrushesToEntityPatch, entityProp } from './entities';
import { createTransformCommand } from './transformCommands';
import { PREFAB_LIBRARY } from './prefabLibrary';
import {
  brushesToMapText,
  generateBrushes,
  type GeneratorKind,
  type GeneratorParams,
} from './generators';
import {
  entityPanelState,
  renameEntityPropPatch,
  setEntityClassPatch,
  setEntityPropPatch,
  targetLinks,
  toggleSpawnflagPatch,
} from './entityPanel';
import {
  effectiveGroupState,
  groupNodesPatch,
  setGroupFlagPatch,
  setNodeFlagPatch,
  subtreeIds,
  ungroupNodesPatch,
} from './groups';
import { boxSegments, dashedSegment } from './tools';
import { runCompilePipeline, type CompileOptions, type CompileRunner } from './compile';
import type { EntityClassDef } from '@core/formats/index';
import type {
  ByteSource,
  Command,
  ConvertedTexture,
  FaceTexture,
  Deflate,
  Inflate,
  MapDocument,
  Patch,
  Vec3,
} from '@core/types/index';
import {
  CONTENT_FLAG_BITS,
  CONTENTS_DETAIL,
  DEFAULT_TEXTURE,
  PALETTE_PATH,
  SURFACE_FLAG_BITS,
  entityCreationDefaults,
  withQ2EntityMetadata,
} from '@game/q2/index';
import type { GameFileEntry } from '@platform/index';
import { CommandBus } from './commandBus';
import { SelectionManager } from './selection';
import type { PrefabStore } from '@platform/index';
import { parseMd2, parsePrt, parsePts, type Md2Wireframe } from '@core/formats/index';
import { CLASS_MODELS } from '@game/q2/models';
import {
  mapTextToPastePatch,
  removeSelectionPatch,
  selectionToMapText,
  snippetCentre,
} from './clipboard';
import {
  hollowSelectionPatch,
  intersectSelectionPatch,
  mergeSelectionPatch,
  subtractSelectionPatch,
  withCsgGrouping,
} from './csg';
import {
  readSurfaceState,
  toggleBitPatch,
  editSurfacePatch,
  type SurfaceState,
} from './surfaceProps';
import {
  setTexturePropertiesPatch,
  readTextureProperties,
  type TexturePropertyValues,
  allFacesOf,
  applyTexturePatch,
  expandBrushIds,
  fitTexturePatch,
  justifyTexturePatch,
  resetTexturePatch,
  rotateTexturePatch,
  shiftTexturePatch,
  type FaceRef,
  type JustifyEdge,
} from './textureOps';
import { createFlipCommand, createRotate90Command, mirrorSelectionPatch } from './mirrorCommands';
import {
  BrushTool,
  ClipTool,
  MeasureTool,
  MirrorTool,
  SelectTool,
  TextureTool,
  VertexTool,
  DEFAULT_HANDLE_SIZE,
  resizeToCommand,
  selectionBounds,
  type ToolOutput,
  type ToolPointerEvent,
  EntityTool,
} from './tools';
import type { Aabb, PickAxis, PrimitiveKind } from '@core/geom/index';
import { formatSize, sizeAxes } from './sizeInput';
import {
  baseq2Content,
  blobByteSource,
  entriesFromFileList,
  VirtualFileSystem,
  type VfsSource,
} from '@platform/index';
import {
  collectGameDirectory,
  detectPickedRoot,
  normalizePickedEntries,
  detectDirectoryMount,
} from '@platform/gameFiles';
import {
  isStockSource,
  addSource,
  createSource,
  moveSource,
  removeSource,
  replaceGameFolder,
  setSourceEnabled,
  sourceFingerprint,
  sourceVfsInputs,
  type GameSource,
} from './gameSources';
import type { RegistryEntry } from './sourceRegistry';
import { collectResourcePaths } from './resourceCollector';

export type LogLevel = 'info' | 'ok' | 'warning' | 'error';

export interface LogEntry {
  readonly id: number;
  readonly level: LogLevel;
  readonly text: string;
}

export interface GameSelection {
  readonly entries: GameFileEntry[];
  readonly label: string;
  /** The picked handle in Chromium: the source becomes linked (T4.5). */
  readonly handle?: FileSystemHandle;
}

export interface TextureWorkerLike {
  convert(wal: ArrayBuffer, palette: ArrayBuffer): Promise<ConvertedTexture>;
  decode?(image: ArrayBuffer, format: 'pcx' | 'tga'): Promise<ConvertedTexture>;
  importTexture?(input: {
    rgba: ArrayBuffer;
    width: number;
    height: number;
    palette: ArrayBuffer;
    name: string;
    dither?: boolean;
    animname?: string;
    flags?: number;
    contents?: number;
    value?: number;
  }): Promise<ArrayBuffer>;
}

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
  readText(): Promise<string>;
}

export interface TextureCacheLike {
  get(key: string): Promise<ConvertedTexture | null>;
  put(key: string, texture: ConvertedTexture): Promise<void>;
}

export interface AutosaveStoreLike {
  saveAutosave(project: string, dirty: boolean): Promise<void>;
  clearAutosave(): Promise<void>;
}

const VANILLA_ENTITY_DEFS = withQ2EntityMetadata(parseQuakedBlocks(q2defText));

/** A new document gets only source-verified worldspawn defaults; opening files never backfills keys. */
function createInitialDocument(): MapDocument {
  const empty = createEmptyDocument();
  const world = empty.nodes.get(empty.worldspawn);
  if (!world || world.kind !== 'entity') return empty;
  const props = [...world.props];
  for (const [key, value] of entityCreationDefaults(VANILLA_ENTITY_DEFS, 'worldspawn')) {
    if (!props.some(([existing]) => existing === key)) props.push([key, value]);
  }
  const nodes = new Map(empty.nodes);
  nodes.set(empty.worldspawn, { ...world, props });
  return { nodes, parent: new Map(empty.parent), worldspawn: empty.worldspawn };
}

export interface EditorAppOptions {
  readonly inflate: Inflate;
  readonly deflate?: Deflate;
  readonly textureClient: TextureWorkerLike;
  readonly textureCache?: TextureCacheLike | null;
  /** The Chromium directory-picker path, wired in main.ts. */
  readonly pickGameEntries?: () => Promise<GameSelection | null>;
  /** Chromium linked pickers (T4.6): paks and directories with handles. */
  readonly pickPakSelections?: () => Promise<
    readonly { name: string; file: File; handle: FileSystemFileHandle }[] | null
  >;
  readonly pickDirectorySelection?: () => Promise<GameSelection | null>;
  /** Requests permission for the pending linked sources and opens them. */
  readonly reconnectGameData?: () => Promise<void>;
  /** Called after a cached-mode source joins the list: copy it (T4.7). */
  readonly cacheSourceCopy?: (source: GameSource) => void;
  /** Browser-owned sources (T6.16) are stored without asking: they are the user's own data, written by the editor itself. */
  readonly cacheSourceSilent?: (source: GameSource) => void;
  /** Called when a cached source leaves the list: delete its copy. */
  readonly cacheSourceDrop?: (id: string) => void;
  /** Clears every cached copy (T4.7); the live session is unaffected. */
  readonly clearCachedGameData?: () => Promise<void>;
  /** Re-reads a linked source from its handle on demand (T4.8). */
  readonly refreshSource?: (id: string) => Promise<void>;
  /** Persists a linked source's handle under its id; drops it on removal. */
  readonly saveSourceHandle?: (id: string, handle: FileSystemHandle) => Promise<void>;
  readonly deleteSourceHandle?: (id: string) => Promise<void>;
  /** The Chromium file-picker path, wired in main.ts. */
  readonly pickMapFile?: () => Promise<File | null>;
  readonly clipboard?: ClipboardLike;
  /** Saves project text; main.ts uses a file handle or a download. */
  readonly saveProjectText?: (name: string, text: string) => Promise<string | false>;
  /** Persists the recent-files list (T5.4). */
  readonly saveRecentFiles?: (names: readonly string[]) => Promise<void>;
  /** Loads a stored file handle for a recent file, or null (T5.4). */
  readonly loadRecentFileHandle?: (name: string) => Promise<FileSystemHandle | null>;
  /** Drops the stored handle of an unreadable recent file (T5.4). */
  readonly deleteRecentFileHandle?: (name: string) => Promise<void>;
  /** The startup recent-files list (T5.4). */
  readonly initialRecentFiles?: readonly string[];
  readonly saveMapText?: (name: string, text: string) => Promise<string | false>;
  readonly autosaveStore?: AutosaveStoreLike;
}

export type EditorEvent =
  | { readonly type: 'document'; readonly patch?: Patch }
  | { readonly type: 'game' }
  | { readonly type: 'layers' }
  | { readonly type: 'log' }
  | { readonly type: 'grid' }
  | { readonly type: 'selection' }
  | { readonly type: 'tool'; readonly source?: 'user' | 'internal' }
  | { readonly type: 'recovery' }
  | { readonly type: 'recent' };

export type EditorListener = (event: EditorEvent) => void;
export type EditorToolMode =
  | 'select'
  | 'brush'
  | 'clip'
  | 'mirror'
  | 'vertex'
  | 'face'
  | 'texture'
  | 'entity'
  | 'rotate'
  | 'scale'
  | 'measure';

const MAX_LOG_ENTRIES = 500;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

function plural(count: number, word: string): string {
  // T6.6e: 'brushs' is not a word.
  const es = count !== 1 && /(sh|ch|s|x|z)$/.test(word);
  return `${count} ${word}${count === 1 ? '' : es ? 'es' : 's'}`;
}

/**
 * The browser-independent application object of the phase-1 viewer: the open
 * document, the game data connection, the log and editor-wide settings. It
 * has no Solid or DOM-view dependencies; main.ts wires the platform pickers,
 * texture worker and renderer to it, and the UI subscribes to its events.
 */
export class EditorApp {
  private readonly listeners = new Set<EditorListener>();
  private readonly inflate: Inflate;
  private readonly deflate?: Deflate;
  private readonly textureClient: TextureWorkerLike;
  private readonly textureCache: TextureCacheLike | null;
  private readonly pickGameEntries?: () => Promise<GameSelection | null>;
  private readonly saveSourceHandleCb?: (id: string, handle: FileSystemHandle) => Promise<void>;
  private readonly deleteSourceHandleCb?: (id: string) => Promise<void>;
  private pickPakSelectionsOpt?: () => Promise<
    readonly { name: string; file: File; handle: FileSystemFileHandle }[] | null
  >;
  private pickDirectorySelectionOpt?: () => Promise<GameSelection | null>;
  private reconnectGameDataOpt?: () => Promise<void>;
  private cacheSourceCopy?: (source: GameSource) => void;
  private cacheSourceSilent?: (source: GameSource) => void;
  private cacheSourceDrop?: (id: string) => void;
  private clearCachedGameDataCb?: () => Promise<void>;
  private refreshSourceCb?: (id: string) => Promise<void>;
  private readonly pickMapFile?: () => Promise<File | null>;
  private readonly clipboard?: ClipboardLike;
  private readonly saveProjectText?: (name: string, text: string) => Promise<string | false>;
  private saveRecentFilesCb?: (names: readonly string[]) => Promise<void>;
  private loadRecentFileHandleCb?: (name: string) => Promise<FileSystemHandle | null>;
  private deleteRecentFileHandleCb?: (name: string) => Promise<void>;
  private readonly saveMapText?: (name: string, text: string) => Promise<string | false>;
  private readonly autosaveStore?: AutosaveStoreLike;
  private dirty = false;

  /** Persistent grid snapping on/off (T5.13). */
  snapEnabled = true;
  private recentFiles: readonly string[] = [];
  private recovery: string | null = null;
  private entries: LogEntry[] = [];
  private nextLogId = 1;
  private readonly bus: CommandBus;
  private readonly selectionManager: SelectionManager;
  private readonly selectTool: SelectTool;
  private readonly brushTool: BrushTool;
  private readonly clipTool: ClipTool;
  private readonly measureTool: MeasureTool;
  private readonly mirrorTool: MirrorTool;
  private readonly vertexTool: VertexTool;
  private readonly textureTool: TextureTool;
  private readonly entityTool: EntityTool;
  private toolMode: EditorToolMode = 'select';
  private map: string | null = null;
  private vfs: VirtualFileSystem | null = null;
  private gameSources: GameSource[] = [];
  private readonly sourceSalts = new Map<string, string>();
  private lastCompiledBsp: { name: string; bytes: Uint8Array } | null = null;
  private registryGhostsList: RegistryEntry[] = [];
  private palette: Uint8Array | null = null;
  private textures = 0;
  private grid = 8;
  private textureLock = false;
  private currentTexture = DEFAULT_TEXTURE;
  private textureDims = new Map<string, readonly [number, number]>();
  private walAttribs = new Map<string, { flags: number; contents: number; value: number }>();
  private walAttribsPending = new Set<string>();

  constructor(options: EditorAppOptions) {
    this.inflate = options.inflate;
    this.deflate = options.deflate;
    this.textureClient = options.textureClient;
    this.textureCache = options.textureCache ?? null;
    this.pickGameEntries = options.pickGameEntries;
    this.saveSourceHandleCb = options.saveSourceHandle;
    this.pickPakSelectionsOpt = options.pickPakSelections;
    this.pickDirectorySelectionOpt = options.pickDirectorySelection;
    this.reconnectGameDataOpt = options.reconnectGameData;
    this.cacheSourceCopy = options.cacheSourceCopy;
    this.cacheSourceSilent = options.cacheSourceSilent;
    this.cacheSourceDrop = options.cacheSourceDrop;
    this.clearCachedGameDataCb = options.clearCachedGameData;
    this.refreshSourceCb = options.refreshSource;
    this.deleteSourceHandleCb = options.deleteSourceHandle;
    this.pickMapFile = options.pickMapFile;
    this.clipboard = options.clipboard;
    this.saveProjectText = options.saveProjectText;
    this.saveRecentFilesCb = options.saveRecentFiles;
    this.loadRecentFileHandleCb = options.loadRecentFileHandle;
    this.deleteRecentFileHandleCb = options.deleteRecentFileHandle;
    this.recentFiles = options.initialRecentFiles ?? [];
    this.saveMapText = options.saveMapText;
    this.autosaveStore = options.autosaveStore;
    this.bus = new CommandBus(createInitialDocument());
    this.selectionManager = new SelectionManager(this.bus);
    this.selectTool = new SelectTool(
      () => this.document,
      () => this.snapGridSize,
      () => this.textureLock,
      (errorTexels) =>
        this.log(
          'warning',
          `Texture lock error ${errorTexels.toFixed(2)} texels exceeds the 0.5-texel limit on a face.`,
        ),
      () => this.groupPick,
      () => this.scopeId,
      (node) => this.entityVisualBounds(node),
      () => this.rotationSnapDegrees,
      () => this.snapEnabled,
      () => this.displayFilterValue,
      (id) => this.layerStateOf(id),
    );
    this.brushTool = new BrushTool(
      () => this.document,
      () => this.snapGridSize,
      undefined,
      () => this.insertionParent,
    );
    this.clipTool = new ClipTool(
      () => this.document,
      () => this.snapGridSize,
    );
    this.measureTool = new MeasureTool(() => this.gridSize);
    this.mirrorTool = new MirrorTool(
      () => this.document,
      () => this.snapGridSize,
    );
    this.vertexTool = new VertexTool(
      () => this.document,
      () => this.snapGridSize,
      () => this.selection,
      () => this.handleSizePx,
      () => this.snapEnabled,
      () => this.displayFilterValue,
      (id) => this.layerStateOf(id),
    );
    this.textureTool = new TextureTool(
      () => this.document,
      () => this.snapGridSize,
    );
    this.entityTool = new EntityTool(
      () => this.document,
      () => this.currentEntityClassValue,
      () => this.document.worldspawn,
      () => this.gridSize,
      (classname) => this.creationDefaultsFor(classname),
    );
    this.bus.subscribe((event) => {
      if (event.type !== 'history') {
        this.dirty = true;
        this.selectTool.applyPatch(event.document, event.patch);
        this.textureTool.applyPatch(event.document, event.patch);
        this.emit({ type: 'document', patch: event.patch });
      }
    });
    this.selectionManager.subscribe(() => {
      this.selectTool.setSelection(this.selectionManager.selection);
      this.clipTool.setSelection(this.selectionManager.selection);
      this.mirrorTool.setSelection(this.selectionManager.selection);
      this.emit({ type: 'selection' });
    });
    this.log('info', 'Joole ready. Open a game folder and a map.');
  }

  get document(): MapDocument {
    return this.bus.document;
  }

  get selection(): ReadonlySet<string> {
    return this.selectionManager.selection;
  }

  get activeTool(): EditorToolMode {
    return this.toolMode;
  }

  get brushPrimitive(): PrimitiveKind {
    return this.brushTool.primitive;
  }

  get brushSides(): number {
    return this.brushTool.sides;
  }

  get vertexSubmode(): 'vertex' | 'edge' | 'face' {
    return this.vertexTool.submode;
  }

  get mapName(): string | null {
    return this.map;
  }

  get gameOpen(): boolean {
    return this.palette !== null;
  }

  get textureCount(): number {
    return this.textures;
  }

  /** The rotation snap angle in degrees (T375.3); zero disables snapping. */
  rotationSnapDegrees = 15;

  get gridSize(): number {
    return this.grid;
  }

  /** The snap step (T5.14): the explicit snap size, or the display grid while tied. */
  get snapGridSize(): number {
    return this.snapSizeValue > 0 ? this.snapSizeValue : this.grid;
  }

  /** The explicit snap step; zero keeps it tied to the display grid. */
  snapSizeValue = 0;

  setSnapSize(value: number): void {
    this.snapSizeValue = value;
  }

  get canPickGameFolder(): boolean {
    return this.pickGameEntries !== undefined;
  }

  get canPickMapFile(): boolean {
    return this.pickMapFile !== undefined;
  }

  /** Clears the log (T5.44). */
  clearLog(): void {
    this.entries = [];
    this.emit({ type: 'log' });
  }

  logEntries(): readonly LogEntry[] {
    return this.entries;
  }

  subscribe(listener: EditorListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  log(level: LogLevel, text: string): void {
    const last = this.entries[this.entries.length - 1];
    if (last && last.level === level && last.text === text) {
      return;
    }
    this.entries = [...this.entries, { id: this.nextLogId++, level, text }].slice(-MAX_LOG_ENTRIES);
    this.emit({ type: 'log' });
  }

  /** The grid size in units: a power of two from 1 to 256. */
  setGridSize(size: number): boolean {
    if (!Number.isInteger(size) || size < 1 || size > 256 || (size & (size - 1)) !== 0) {
      return false;
    }
    if (size !== this.grid) {
      this.grid = size;
      this.emit({ type: 'grid' });
    }
    return true;
  }

  get textureLockEnabled(): boolean {
    return this.textureLock;
  }

  /** Texture lock toggle: textures stick to surfaces on move and rotate when on. */
  /** The merged entity definitions: vanilla plus any mod overrides. */
  entityDefs(): readonly EntityClassDef[] {
    return this.entityDefsValue;
  }

  /** Replaces the mod definition layer; an empty list returns to vanilla. */
  setModEntityDefs(texts: readonly string[]): void {
    const mod = texts.flatMap((text) => parseQuakedBlocks(text));
    this.entityDefsValue =
      mod.length > 0 ? mergeEntityDefs(VANILLA_ENTITY_DEFS, mod) : VANILLA_ENTITY_DEFS;
    this.modEntityDefTexts = [...texts];
  }

  private creationDefaultsFor(classname: string): [string, string][] {
    return entityCreationDefaults(this.entityDefsValue, classname);
  }

  /** The class the entity tool places, 'light' until one is chosen. */
  get currentEntityClass(): string {
    return this.currentEntityClassValue;
  }

  setCurrentEntityClass(classname: string): void {
    this.currentEntityClassValue = classname;
  }

  private currentEntityClassValue = 'light';

  /**
   * Turns the selected brushes into a brush entity of the given class
   * (func_*, trigger_*). Returns false with a log line when the selection
   * cannot form one.
   */
  convertSelectionToEntity(classname: string): boolean {
    const brushIds = [...this.selection].filter(
      (id) => this.document.nodes.get(id)?.kind === 'brush',
    );
    try {
      const { patch, id } = convertBrushesToEntityPatch(
        this.document,
        classname,
        brushIds,
        createId,
        this.creationDefaultsFor(classname),
      );
      this.executeCommand({ label: `Convert to ${classname}`, run: () => patch });
      this.setSelection([id]);
      this.log('ok', `Converted ${plural(brushIds.length, 'brush')} to ${classname}.`);
      return true;
    } catch (error) {
      this.log('warning', `Convert to entity failed: ${errorText(error)}`);
      return false;
    }
  }

  /** The group the editor is scoped into, or null for the whole map. */
  get scope(): string | null {
    return this.scopeId;
  }

  /** Group-pick mode (T1.13): clicks in the views select whole groups. */
  get groupPick(): boolean {
    return this.groupPickMode;
  }

  private groupPickMode = false;

  /** Toggles group-pick mode. It is session state and is not persisted. */
  toggleGroupPick(): boolean {
    this.groupPickMode = !this.groupPickMode;
    this.emit({ type: 'selection' });
    return this.groupPickMode;
  }

  /** The group under the cursor in group-pick mode, reported by the Select tool. */
  setGroupHover(id: string | null): void {
    if (this.groupHoverId === id) return;
    this.groupHoverId = id;
    this.emit({ type: 'tool' });
  }

  private groupHoverId: string | null = null;

  /**
   * The group-pick overlay (T1.13): the dashed bounding box of every visible
   * group in scope, plus the hovered group's box undashed. Empty when the
   * mode is off.
   */
  groupOverlay(): {
    segments: (readonly [[number, number, number], [number, number, number]])[];
    hover: (readonly [[number, number, number], [number, number, number]])[];
  } {
    const segments: (readonly [[number, number, number], [number, number, number]])[] = [];
    const hover: (readonly [[number, number, number], [number, number, number]])[] = [];
    if (!this.groupPickMode) return { segments, hover };
    for (const node of this.document.nodes.values()) {
      if (node.kind !== 'group') continue;
      if (!this.inScope(node.id)) continue;
      const state = effectiveGroupState(this.document, node.id);
      if (state.hidden) continue;
      // The union of the descendant brushes' bounds.
      let min: [number, number, number] | null = null;
      let max: [number, number, number] | null = null;
      for (const id of subtreeIds(this.document, node.id)) {
        const child = this.document.nodes.get(id);
        if (child?.kind !== 'brush') continue;
        const box = analyzeBrush(child).aabb;
        if (!box) continue;
        if (!min) {
          min = [...box.min] as [number, number, number];
          max = [...box.max] as [number, number, number];
        } else {
          for (let axis = 0; axis < 3; axis++) {
            min[axis] = Math.min(min[axis]!, box.min[axis]!);
            max![axis] = Math.max(max![axis]!, box.max[axis]!);
          }
        }
      }
      if (!min || !max) continue;
      const edges = boxSegments(min, max);
      if (node.id === this.groupHoverId) {
        hover.push(...edges);
      } else {
        for (const [a, b] of edges) segments.push(...dashedSegment(a, b));
      }
    }
    return { segments, hover };
  }

  private scopeId: string | null = null;

  /** A node is inside the scope when it is the scope or one of its descendants. */
  inScope(id: string): boolean {
    if (!this.scopeId) return true;
    let at: string | undefined = id;
    while (at !== undefined) {
      if (at === this.scopeId) return true;
      at = this.document.parent.get(at);
    }
    return false;
  }

  /**
   * Enters a group: selection and new brushes are limited to it and the rest
   * of the map is dimmed (Qoole's scope, OpScopeChange).
   */
  enterScope(id: string): boolean {
    const node = this.document.nodes.get(id);
    if (!node || node.kind !== 'group') {
      this.log('warning', 'Only a group can be entered.');
      return false;
    }
    this.scopeId = id;
    this.selectionManager.setSelection([...this.selection].filter((sel) => this.inScope(sel)));
    this.emit({ type: 'document' });
    this.log('info', `Entered group ${node.name}; the rest of the map is dimmed.`);
    return true;
  }

  /** Leaves the scope back to the whole map. */
  exitScope(): void {
    if (!this.scopeId) return;
    this.scopeId = null;
    this.emit({ type: 'document' });
    this.log('info', 'Left the group scope.');
  }

  /** The parent new top-level content goes to: the scope group or worldspawn. */
  get insertionParent(): string {
    return this.scopeId ?? this.document.worldspawn;
  }

  /** Groups the selected nodes under a new group (one undo step). */
  groupSelection(name?: string): boolean {
    const ids = [...this.selection].filter((id) => id !== this.document.worldspawn);
    try {
      const { patch, id } = groupNodesPatch(this.document, ids, createId, name);
      this.executeCommand({ label: 'Group', run: () => patch });
      this.setSelection([id]);
      this.log('ok', `Grouped ${plural(ids.length, 'node')}.`);
      return true;
    } catch (error) {
      this.log('warning', `Group failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Dissolves every selected group in one undo step (T1.13), deepest first. */
  ungroupSelection(): boolean {
    const groupIds = [...this.selection].filter(
      (id) => this.document.nodes.get(id)?.kind === 'group',
    );
    if (groupIds.length === 0) {
      this.log('warning', 'Ungroup needs a selected group.');
      return false;
    }
    try {
      // Deepest groups first, so a nested selection dissolves inside-out.
      const depth = (id: string): number => {
        let n = 0;
        let at: string | undefined = id;
        while ((at = this.document.parent.get(at)) !== undefined) n++;
        return n;
      };
      const ordered = [...groupIds].sort((a, b) => depth(b) - depth(a));
      const children: string[] = [];
      let patch: Patch | null = null;
      let doc = this.document;
      for (const groupId of ordered) {
        if (!doc.nodes.has(groupId)) continue;
        const next = ungroupNodesPatch(doc, groupId);
        children.push(...(doc.nodes.get(groupId) as { children: string[] }).children);
        patch = patch ? mergePatches(patch, next) : next;
        doc = applyPatch(doc, next);
      }
      this.executeCommand({ label: 'Ungroup', run: () => patch! });
      this.setSelection(children.filter((id) => this.document.nodes.has(id)));
      this.log('ok', ordered.length > 1 ? `Ungrouped ${ordered.length} groups.` : 'Ungrouped.');
      return true;
    } catch (error) {
      this.log('warning', `Ungroup failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Toggles a flag on every selected node as one undoable command (T5.22). */
  private setSelectionFlag(flag: 'hidden' | 'locked', value: boolean): boolean {
    const ids = [...this.selection];
    if (ids.length === 0) return false;
    this.executeCommand({
      label: value ? `${flag} selection` : `un${flag} selection`,
      run(doc) {
        let patch: Patch | null = null;
        let working = doc;
        for (const id of ids) {
          if (!working.nodes.has(id) || id === working.worldspawn) continue;
          const effective = setNodeFlagPatch(working, id, flag, value);
          patch = patch ? mergePatches(patch, effective) : effective;
          working = applyPatch(working, effective);
        }
        if (!patch) throw new Error('nothing to change');
        return patch;
      },
    });
    return true;
  }

  hideSelection(): boolean {
    return this.setSelectionFlag('hidden', true);
  }

  lockSelection(): boolean {
    return this.setSelectionFlag('locked', true);
  }

  unlockSelection(): boolean {
    return this.setSelectionFlag('locked', false);
  }

  /** Unhides every hidden node in the map as one undoable command (T5.22). */
  unhideAll(): boolean {
    if (![...this.document.nodes.values()].some((node) => node.hidden)) {
      // T6.6e: report instead of throwing an uncaught 'nothing hidden'.
      this.log('info', 'Nothing hidden.');
      return false;
    }
    this.executeCommand({
      label: 'Unhide all',
      run(doc) {
        let patch: Patch | null = null;
        let working = doc;
        for (const node of doc.nodes.values()) {
          if (!node.hidden) continue;
          const effective = setNodeFlagPatch(working, node.id, 'hidden', false);
          patch = patch ? mergePatches(patch, effective) : effective;
          working = applyPatch(working, effective);
        }
        if (!patch) throw new Error('nothing hidden');
        return patch;
      },
    });
    return true;
  }

  /** Sets or clears the hidden or locked flag of a group. */
  setGroupFlag(groupId: string, flag: 'hidden' | 'locked', value: boolean): boolean {
    try {
      const patch = setGroupFlagPatch(this.document, groupId, flag, value);
      this.executeCommand({ label: value ? `${flag} group` : `un${flag} group`, run: () => patch });
      return true;
    } catch (error) {
      this.log('warning', errorText(error));
      return false;
    }
  }

  /**
   * Copies a brush node into another parent as one undoable command (T5.23
   * drag-copy). Brushes copy today; entities and groups arrive with T5.37.
   */
  copyNodeTo(id: string, parentId: string): boolean {
    // T5.37: any node kind copies through the subtree snippet machinery.
    const parent = this.document.nodes.get(parentId);
    if (!parent || parent.kind === 'brush') return false;
    const text = selectionToSnippetText(this.document, new Set([id]));
    if (!text) return false;
    const pasted = snippetToPastePatch(this.document, text, parentId);
    if (!pasted.patch) return false;
    this.executeCommand({ label: 'Copy node', run: () => pasted.patch! });
    return true;
  }

  /** Reparents a node in the tree, as one undoable command. */
  reparentNode(id: string, newParentId: string): boolean {
    try {
      const patch = reparentNodePatch(this.document, id, newParentId);
      this.executeCommand({ label: 'Reparent', run: () => patch });
      return true;
    } catch (error) {
      this.log('warning', `Reparent failed: ${errorText(error)}`);
      return false;
    }
  }

  /**
   * Make detail / make structural (T5.35): sets or clears CONTENTS_DETAIL on
   * every face of the selected brushes as one undo step.
   */
  setDetailOnSelection(detail: boolean): boolean {
    const ids = [...this.selection];
    if (ids.length === 0) return false;
    let changed = 0;
    try {
      this.executeCommand({
        label: detail ? 'Make detail' : 'Make structural',
        run(doc) {
          let patch: Patch | null = null;
          let working = doc;
          const walk = (id: string) => {
            const node = working.nodes.get(id);
            if (!node) return;
            if (node.kind === 'brush') {
              const faces = node.faces.map((face) => {
                const has = (face.tex.contents & CONTENTS_DETAIL) !== 0;
                if (has === detail) return face;
                changed++;
                return {
                  ...face,
                  tex: {
                    ...face.tex,
                    contents: detail
                      ? face.tex.contents | CONTENTS_DETAIL
                      : face.tex.contents & ~CONTENTS_DETAIL,
                  },
                };
              });
              const effective = replaceNodePatch(working, id, { ...node, faces });
              patch = patch ? mergePatches(patch, effective) : effective;
              working = applyPatch(working, effective);
            } else if (node.kind === 'entity' || node.kind === 'group') {
              for (const child of node.children) walk(child);
            }
          };
          for (const id of ids) walk(id);
          if (!patch) throw new Error('nothing to change');
          return patch;
        },
      });
    } catch {
      return false;
    }
    this.log(
      'info',
      detail
        ? `Made ${plural(changed, 'face')} detail.`
        : `Made ${plural(changed, 'face')} structural.`,
    );
    return true;
  }

  /** T5.34: the copied texture alignment, kept outside the document. */
  private alignmentClipboard: {
    name: string;
    offset: [number, number];
    rotation: number;
    scale: [number, number];
  } | null = null;

  /** The active face reference: the texture focus face or the first target. */
  private activeFaceRef(): { brush: string; face: number } | null {
    const focus = this.textureFocus();
    if (focus?.brush && focus.position > 0) {
      return { brush: focus.brush, face: focus.faces[focus.position - 1]! };
    }
    const targets = this.textureTargets();
    return targets.length > 0 ? targets[0]! : null;
  }

  /** Copies the active face's texture and alignment (T5.34). */
  copyTextureAlignment(): boolean {
    const ref = this.activeFaceRef();
    if (!ref) return false;
    const node = this.document.nodes.get(ref.brush);
    if (node?.kind !== 'brush') return false;
    const tex = node.faces[ref.face]?.tex;
    if (!tex) return false;
    this.alignmentClipboard = {
      name: tex.name,
      offset: [...tex.offset],
      rotation: tex.rotation,
      scale: [...tex.scale],
    };
    this.log('info', `Copied the alignment of ${tex.name}.`);
    return true;
  }

  /** Pastes the copied alignment onto every target face, one undo step. */
  pasteTextureAlignment(): boolean {
    const clip = this.alignmentClipboard;
    if (!clip) {
      // T6.6e: say why nothing happened.
      this.log('info', 'Copy a texture alignment first.');
      return false;
    }
    return this.applyAlignmentToTargets((tex) => ({
      ...tex,
      name: clip.name,
      offset: [...clip.offset] as [number, number],
      rotation: clip.rotation,
      scale: [...clip.scale] as [number, number],
    }));
  }

  /**
   * Align to adjacent face (T5.34): copies the copied face's texture,
   * rotation and scale, and solves each target face's offset so the texture
   * is continuous with the source at the target face's centroid — exact
   * along a shared edge when the orientations are compatible.
   */
  alignTextureToAdjacent(): boolean {
    const clip = this.alignmentClipboard;
    const sourceRef = this.activeFaceRef();
    if (!clip || !sourceRef) {
      // T6.6e: say why nothing happened.
      this.log(
        'info',
        sourceRef ? 'Copy a texture alignment first.' : 'Align to adjacent needs a picked face.',
      );
      return false;
    }
    const sourceNode = this.document.nodes.get(sourceRef.brush);
    if (sourceNode?.kind !== 'brush') return false;
    const sourceAnalysis = analyzeBrush(sourceNode);
    const sourcePlane = sourceAnalysis.planes[sourceRef.face];
    if (!sourcePlane) return false;
    const sourceAxes = texAxes(sourcePlane, {
      offset: clip.offset,
      rotation: clip.rotation,
      scale: clip.scale,
    });
    return this.applyAlignmentToTargets((tex, facePlane, centroid) => {
      // Solve the target offset so uv matches the source at the centroid.
      // Width/height cancel because both faces share the copied texture.
      const targetAxes = texAxes(facePlane, {
        offset: [0, 0],
        rotation: clip.rotation,
        scale: clip.scale,
      });
      const dotSrc =
        centroid[0] * sourceAxes.s[0] +
        centroid[1] * sourceAxes.s[1] +
        centroid[2] * sourceAxes.s[2];
      const dotTgt =
        centroid[0] * targetAxes.s[0] +
        centroid[1] * targetAxes.s[1] +
        centroid[2] * targetAxes.s[2];
      const dotSrcT =
        centroid[0] * sourceAxes.t[0] +
        centroid[1] * sourceAxes.t[1] +
        centroid[2] * sourceAxes.t[2];
      const dotTgtT =
        centroid[0] * targetAxes.t[0] +
        centroid[1] * targetAxes.t[1] +
        centroid[2] * targetAxes.t[2];
      return {
        ...tex,
        name: clip.name,
        rotation: clip.rotation,
        scale: [...clip.scale] as [number, number],
        offset: [
          Math.round(dotSrc + sourceAxes.shiftS - dotTgt),
          Math.round(dotSrcT + sourceAxes.shiftT - dotTgtT),
        ],
      };
    });
  }

  /** Applies a per-face texture transform to every target face in one undo step. */
  private applyAlignmentToTargets(
    transform: (tex: FaceTexture, plane: { n: Vec3; d: number }, centroid: Vec3) => FaceTexture,
  ): boolean {
    const targets = this.textureTargets();
    if (targets.length === 0) {
      this.log('warning', 'No faces targeted.');
      return false;
    }
    this.executeCommand({
      label: 'Paste texture alignment',
      run: (doc) => {
        let patch: Patch | null = null;
        let working = doc;
        const byBrush = new Map<string, Set<number>>();
        for (const ref of targets) {
          if (!byBrush.has(ref.brush)) byBrush.set(ref.brush, new Set());
          byBrush.get(ref.brush)!.add(ref.face);
        }
        for (const [brushId, faceSet] of byBrush) {
          const node = working.nodes.get(brushId);
          if (node?.kind !== 'brush') continue;
          const analysis = analyzeBrush(node);
          const faces = node.faces.map((face, index) => {
            if (!faceSet.has(index)) return face;
            const plane = analysis.planes[index];
            const polygon = analysis.polygons[index];
            if (!plane || !polygon || polygon.length === 0) return face;
            const centroid: Vec3 = [0, 0, 0];
            for (const point of polygon) {
              centroid[0] += point[0] / polygon.length;
              centroid[1] += point[1] / polygon.length;
              centroid[2] += point[2] / polygon.length;
            }
            return { ...face, tex: transform(face.tex, plane, centroid) };
          });
          const effective = replaceNodePatch(working, brushId, { ...node, faces });
          patch = patch ? mergePatches(patch, effective) : effective;
          working = applyPatch(working, effective);
        }
        if (!patch) throw new Error('no faces to align');
        return patch;
      },
    });
    return true;
  }

  /**
   * Find and replace texture (T5.29): swaps one texture name for another on
   * every face in the selection — or the whole map when nothing is selected —
   * as one undo step. Alignment and surface attributes are untouched.
   */
  replaceTexture(find: string, replace: string): number {
    const from = find.trim().toLowerCase();
    const to = replace.trim();
    if (!from || !to || from === to.toLowerCase()) return 0;
    const scope = this.selection.size > 0 ? this.selection : new Set(this.document.nodes.keys());
    let count = 0;
    try {
      this.executeCommand({
        label: 'Replace texture',
        run(doc) {
          let patch: Patch | null = null;
          let working = doc;
          const counted = new Set<string>();
          const walk = (id: string) => {
            const node = working.nodes.get(id);
            if (!node) return;
            if (node.kind === 'brush') {
              let changed = false;
              const faces = node.faces.map((face) => {
                if (face.tex.name.toLowerCase() !== from) return face;
                changed = true;
                counted.add(id);
                return { ...face, tex: { ...face.tex, name: to } };
              });
              if (changed) {
                const effective = replaceNodePatch(working, id, { ...node, faces });
                patch = patch ? mergePatches(patch, effective) : effective;
                working = applyPatch(working, effective);
              }
            } else if (node.kind === 'entity' || node.kind === 'group') {
              for (const child of node.children) walk(child);
            }
          };
          for (const id of scope) walk(id);
          count = counted.size;
          if (!patch) throw new Error(`texture ${from} not found`);
          return patch;
        },
      });
    } catch {
      return 0;
    }
    if (count > 0) this.log('info', `Replaced ${from} with ${to} on ${plural(count, 'brush')}.`);
    return count;
  }

  /** T5.28: layers — definitions live in the project's editor data. */
  private layerRows: LayerRow[] = [];

  get layers(): readonly LayerRow[] {
    return this.layerRows;
  }

  layerStateOf(id: string): { hidden: boolean; locked: boolean } {
    const node = this.document.nodes.get(id);
    if (!node) return { hidden: false, locked: false };
    return layerState(node, this.layerRows);
  }

  /** T6.5: the layer row a node belongs to, or null. */
  layerOf(id: string): LayerRow | null {
    const node = this.document.nodes.get(id);
    if (!node) return null;
    const layerId = nodeLayer(node);
    return this.layerRows.find((row) => row.id === layerId) ?? null;
  }

  /** Whether a node is hidden or locked by its layer (T5.28). */
  nodeLayerState(id: string): { hidden: boolean; locked: boolean } {
    return this.layerStateOf(id);
  }

  addLayer(name: string, color?: string): string {
    const id = createId();
    this.layerRows = [
      ...this.layerRows,
      { id, name: name || `Layer ${this.layerRows.length + 1}`, ...(color ? { color } : {}) },
    ];
    this.emit({ type: 'layers' });
    return id;
  }

  removeLayer(id: string): boolean {
    const before = this.layerRows.length;
    this.layerRows = this.layerRows.filter((row) => row.id !== id);
    if (this.layerRows.length === before) return false;
    // Membership strips with the layer, as one undoable patch series.
    this.executeCommand({
      label: 'Remove layer',
      run(doc) {
        let patch: Patch | null = null;
        let working = doc;
        for (const node of doc.nodes.values()) {
          if ((node as { layer?: string }).layer !== id) continue;
          const next = { ...node } as typeof node;
          delete (next as { layer?: string }).layer;
          const effective = replaceNodePatch(working, node.id, next);
          patch = patch ? mergePatches(patch, effective) : effective;
          working = applyPatch(working, effective);
        }
        if (!patch) throw new Error('layer has no members');
        return patch;
      },
    });
    this.emit({ type: 'layers' });
    return true;
  }

  setLayerFlag(id: string, flag: 'hidden' | 'locked', value: boolean): void {
    this.layerRows = this.layerRows.map((row) => {
      if (row.id !== id) return row;
      const next = { ...row };
      if (value) next[flag] = true;
      else delete next[flag];
      return next;
    });
    this.emit({ type: 'layers' });
  }

  renameLayerColor(id: string, color: string): void {
    this.layerRows = this.layerRows.map((row) => (row.id === id ? { ...row, color } : row));
    this.emit({ type: 'layers' });
  }

  renameLayer(id: string, name: string): void {
    this.layerRows = this.layerRows.map((row) => (row.id === id ? { ...row, name } : row));
    this.emit({ type: 'layers' });
  }

  /** Assigns the selection to a layer — or clears membership with null. */
  assignSelectionToLayer(layerId: string | null): boolean {
    const ids = [...this.selection].filter((id) => id !== this.document.worldspawn);
    if (ids.length === 0) return false;
    this.executeCommand({
      label: layerId ? 'Assign to layer' : 'Clear layer',
      run(doc) {
        let patch: Patch | null = null;
        let working = doc;
        for (const id of ids) {
          const node = working.nodes.get(id);
          if (!node) continue;
          const next = { ...node } as typeof node;
          if (layerId) (next as { layer?: string }).layer = layerId;
          else delete (next as { layer?: string }).layer;
          const effective = replaceNodePatch(working, id, next);
          patch = patch ? mergePatches(patch, effective) : effective;
          working = applyPatch(working, effective);
        }
        if (!patch) throw new Error('nothing to assign');
        return patch;
      },
    });
    return true;
  }

  /** T5.27: selection counts and bounds for the status bar. */
  selectionInfo(): {
    count: number;
    brushes: number;
    entities: number;
    bounds: { min: Vec3; max: Vec3 } | null;
  } {
    let brushes = 0;
    let entities = 0;
    for (const id of this.selection) {
      const node = this.document.nodes.get(id);
      if (node?.kind === 'brush') brushes++;
      else if (node?.kind === 'entity') entities++;
    }
    const box = selectionBounds(this.document, this.selection, (node) =>
      this.entityVisualBounds(node),
    );
    return {
      count: this.selection.size,
      brushes,
      entities,
      bounds: box ? { min: [...box.min] as Vec3, max: [...box.max] as Vec3 } : null,
    };
  }

  /** T5.27: file name and last-saved time for the file status section. */
  private lastSavedAtValue: number | null = null;

  get lastSavedAt(): number | null {
    return this.lastSavedAtValue;
  }

  fileInfo(): { name: string; savedAt: number | null; dirty: boolean } {
    return {
      name: this.map ?? 'untitled',
      savedAt: this.lastSavedAtValue,
      dirty: this.hasUnsavedChanges,
    };
  }

  /** T5.26: display filters — view state, never in the document. */
  private displayFilterValue = { ...noDisplayFilter };

  get displayFilter(): DisplayFilter {
    return this.displayFilterValue;
  }

  /** Toggles one display-filter category; the shell resyncs the renderer. */
  toggleDisplayFilter(key: keyof DisplayFilter): boolean {
    this.displayFilterValue = {
      ...this.displayFilterValue,
      [key]: !this.displayFilterValue[key],
    };
    this.emit({ type: 'document' });
    return this.displayFilterValue[key];
  }

  /** Hidden/locked inherited state of a node. */
  nodeGroupState(id: string): { hidden: boolean; locked: boolean } {
    return effectiveGroupState(this.document, id);
  }

  /** The entity panel state of the current selection. */
  entityPanel() {
    return entityPanelState(this.document, this.selection, this.entityDefsValue);
  }

  /** Undoable entity key edit; empty value removes the key. */
  setEntityProp(id: string, key: string, value: string): boolean {
    return this.runEntityPatch(`Edit ${key}`, () =>
      setEntityPropPatch(this.document, id, key, value),
    );
  }

  renameEntityProp(id: string, oldKey: string, newKey: string): boolean {
    return this.runEntityPatch(`Rename ${oldKey}`, () =>
      renameEntityPropPatch(this.document, id, oldKey, newKey),
    );
  }

  toggleSpawnflag(id: string, bit: number): boolean {
    return this.runEntityPatch('Toggle spawnflag', () =>
      toggleSpawnflagPatch(this.document, id, bit),
    );
  }

  /** Changes the class of a point entity. For brush classes on a brush selection use convertSelectionToEntity. */
  setEntityClass(id: string, classname: string): boolean {
    return this.runEntityPatch(`Class ${classname}`, () =>
      setEntityClassPatch(this.document, id, classname, this.creationDefaultsFor(classname)),
    );
  }

  /** Target–targetname link pairs for the 2D link lines. */
  /**
   * Jump to target (T5.40): selects the entity named by the selection's
   * `target` key. Returns the target id, or null when there is none.
   */
  jumpToTarget(): string | null {
    const selected = [...this.selection]
      .map((id) => this.document.nodes.get(id))
      .filter((node) => node?.kind === 'entity');
    for (const entity of selected) {
      const target = entity?.props.find(([key]) => key === 'target')?.[1];
      if (!target) continue;
      for (const node of this.document.nodes.values()) {
        if (node.kind !== 'entity') continue;
        if (node.props.find(([key]) => key === 'targetname')?.[1] === target) {
          this.setSelection([node.id]);
          return node.id;
        }
      }
    }
    // T6.6e: say why nothing happened — either no target key or no target.
    this.log(
      'info',
      selected.some((entity) => entity?.props.find(([key]) => key === 'target'))
        ? 'No entity with that targetname.'
        : 'The selection has no target key.',
    );
    return null;
  }

  targetLinks() {
    return targetLinks(this.document);
  }

  private runEntityPatch(label: string, build: () => Patch): boolean {
    try {
      const patch = build();
      this.executeCommand({ label, run: () => patch });
      return true;
    } catch (error) {
      this.log('warning', errorText(error));
      return false;
    }
  }

  /** Whether the class is a brush entity (func_*, trigger_* and the ? form). */
  isBrushClass(classname: string): boolean {
    const def = this.entityDefsValue.find((d) => d.className === classname);
    return def ? def.bbox === 'brush' : /^(func|trigger|path|multi)_/.test(classname);
  }

  private entityDefsValue: readonly EntityClassDef[] = VANILLA_ENTITY_DEFS;
  private modEntityDefTexts: string[] = [];

  setTextureLock(enabled: boolean): void {
    if (enabled !== this.textureLock) {
      this.textureLock = enabled;
      this.log('info', `Texture lock ${enabled ? 'on' : 'off'}.`);
      this.emit({ type: 'tool' });
    }
  }

  /** The `[` key behaviour: halve the grid, down to 1. */
  decreaseGridSize(): boolean {
    return this.setGridSize(Math.max(1, this.grid / 2));
  }

  /** The `]` key behaviour: double the grid, up to 256. */
  increaseGridSize(): boolean {
    return this.setGridSize(Math.min(256, this.grid * 2));
  }

  /** The native directory-picker path. Returns false when the user cancels. */
  async openGameFolder(): Promise<boolean> {
    if (!this.pickGameEntries) {
      return false;
    }
    const selection = await this.pickGameEntries();
    return selection
      ? this.openGameEntries(selection.entries, selection.label, selection.handle)
      : false;
  }

  get canPickLinkedPaks(): boolean {
    return this.pickPakSelectionsOpt !== undefined;
  }

  /** Chromium path: multi-pak picking with handles as linked sources (T4.6). */
  async openPakPicker(): Promise<boolean> {
    if (!this.pickPakSelectionsOpt) {
      return false;
    }
    const picked = await this.pickPakSelectionsOpt();
    if (!picked || picked.length === 0) {
      return false;
    }
    for (const file of picked) {
      const source = createSource({
        kind: 'pack',
        name: file.name,
        loose: new Map(),
        packs: new Map([[file.name.toLowerCase(), blobByteSource(file.file)]]),
        mode: 'linked',
      });
      if (this.saveSourceHandleCb) {
        void this.saveSourceHandleCb(source.id, file.handle).catch(() => undefined);
      }
      this.gameSources = addSource(this.gameSources, source);
    }
    await this.rebuildGameData();
    return true;
  }

  get canPickLinkedDirectory(): boolean {
    return this.pickDirectorySelectionOpt !== undefined;
  }

  /** Chromium path: a directory source with a handle, linked (T4.6). */
  async openDirectoryPicker(): Promise<boolean> {
    if (!this.pickDirectorySelectionOpt) {
      return false;
    }
    const selection = await this.pickDirectorySelectionOpt();
    if (!selection) {
      return false;
    }
    const added = await this.addDirectoryEntries(selection.entries, selection.label);
    if (added && selection.handle) {
      const source = this.gameSources.find(
        (s) => s.name === selection.label && s.kind === 'directory',
      );
      if (source) {
        this.gameSources = this.gameSources.map((s) =>
          s.id === source.id ? { ...s, mode: 'linked' as const } : s,
        );
        if (this.saveSourceHandleCb) {
          void this.saveSourceHandleCb(source.id, selection.handle).catch(() => undefined);
        }
      }
    }
    return added;
  }

  /** Refresh button for linked rows in the dialog (T4.8). */
  async refreshGameSource(id: string): Promise<void> {
    await this.refreshSourceCb?.(id);
  }

  get hasRefresh(): boolean {
    return this.refreshSourceCb !== undefined;
  }

  /**
   * Replaces a live source's content in place, keeping its id and
   * position — the target of Refresh and Reconnect (T4.8).
   */
  async replaceSourceContent(
    id: string,
    content: { loose: Map<string, ByteSource>; packs: Map<string, ByteSource> },
  ): Promise<void> {
    this.gameSources = this.gameSources.map((s) =>
      s.id === id ? { ...s, loose: content.loose, packs: content.packs } : s,
    );
    await this.rebuildGameData();
  }

  /**
   * Imports quantised .wal textures into the browser-owned Imported
   * textures source (T6.16, D5): the source is created on first import,
   * mounts at textures/ and sits at the top of the list. The quantised
   * wals arrive ready-made; this method owns only the storage decision.
   */
  async storeImportedTextures(files: readonly { path: string; wal: ArrayBuffer }[]): Promise<void> {
    const IMPORTED_ID = 'imported-textures';
    let source = this.gameSources.find((s) => s.id === IMPORTED_ID);
    const loose = new Map(source?.loose ?? []);
    for (const file of files) {
      const copy = file.wal.slice(0);
      // The loose keys are relative to the mount point: the vfs prepends
      // textures/ itself (sourceVfsInputs).
      const key = file.path.startsWith('textures/')
        ? file.path.slice('textures/'.length)
        : file.path;
      loose.set(key, {
        size: copy.byteLength,
        read: (offset: number, length: number) =>
          Promise.resolve(new Uint8Array(copy, offset, length)),
      });
    }
    if (!source) {
      source = {
        ...createSource({
          kind: 'directory',
          name: 'Imported textures',
          loose,
          packs: new Map(),
          mount: 'textures/',
          mode: 'cached',
        }),
        id: IMPORTED_ID,
      };
      this.gameSources = [source, ...this.gameSources];
    } else {
      this.gameSources = this.gameSources.map((s) => (s.id === IMPORTED_ID ? { ...s, loose } : s));
    }
    this.cacheSourceSilent?.(this.gameSources.find((s) => s.id === IMPORTED_ID)!);
    await this.rebuildGameData();
    this.log('ok', `Imported ${plural(files.length, 'texture')} into Imported textures.`);
  }

  /**
   * Quantises one image to a .wal through the texture worker (T6.17).
   * The palette copy is made here so the transferable stays inside the
   * app layer.
   */
  async quantiseImportedTexture(input: {
    rgba: ArrayBuffer;
    width: number;
    height: number;
    name: string;
    dither?: boolean;
    flags?: number;
    contents?: number;
    value?: number;
  }): Promise<ArrayBuffer> {
    if (!this.palette || !this.textureClient.importTexture) {
      throw new Error('texture import needs open game data');
    }
    const palette = this.palette.slice().buffer as ArrayBuffer;
    return this.textureClient.importTexture({ ...input, palette });
  }

  /** Whether a texture name already exists anywhere in the vfs. */
  hasTexture(name: string): boolean {
    return this.vfs?.find(`textures/${name}.wal`) != null;
  }

  /** All texture stems in one directory of the vfs. */
  textureNamesIn(directory: string): string[] {
    if (!this.vfs) return [];
    const prefix = `${directory}/`;
    const out: string[] = [];
    for (const name of this.vfs.textureIndex().keys()) {
      if (name.startsWith(prefix) && !name.slice(prefix.length).includes('/')) {
        out.push(name.slice(prefix.length));
      }
    }
    return out;
  }

  /** The 768-byte palette for the import preview and quantising. */
  get paletteBytes(): Uint8Array | null {
    return this.palette;
  }

  /** Clear cached game data button in the dialog (T4.7). */
  async clearCachedGameData(): Promise<void> {
    await this.clearCachedGameDataCb?.();
  }

  get hasClearCached(): boolean {
    return this.clearCachedGameDataCb !== undefined;
  }

  /** The Reconnect action for linked sources waiting on permission (T4.6). */
  async reconnectGameData(): Promise<void> {
    await this.reconnectGameDataOpt?.();
  }

  get hasReconnect(): boolean {
    return this.reconnectGameDataOpt !== undefined;
  }

  /**
   * Opens restored linked sources in one batch at start-up (T4.6): the
   * array is in registry order and becomes the live list order.
   */
  async addRestoredSources(sources: readonly GameSource[]): Promise<void> {
    for (const source of [...sources].reverse()) {
      this.gameSources = [source, ...this.gameSources.filter((s) => s.id !== source.id)];
    }
    await this.rebuildGameData();
  }

  /** The webkitdirectory fallback path. */
  async openGameFiles(files: FileList): Promise<boolean> {
    const first = files[0] as File & { webkitRelativePath?: string };
    const root = first?.webkitRelativePath?.split('/')[0];
    return this.openGameEntries(entriesFromFileList(files), root ?? 'game folder');
  }

  /** The single-pak fallback path: adds the pak as a pack source (T4.2). */
  async openSinglePak(file: File): Promise<boolean> {
    return this.openPakFiles([file]);
  }

  /** Adds picked pak/pkz files as pack sources (T4.3). */
  async openPakFiles(files: Iterable<File>): Promise<boolean> {
    const picked = [...files].map((file) => ({
      name: file.name,
      fileName: file.name.toLowerCase(),
      bytes: blobByteSource(file),
    }));
    if (picked.length === 0) {
      return false;
    }
    return this.addPackSources(picked);
  }

  /** Adds picked pak/pkz files as pack sources, newest on top (T4.2). */
  async addPackSources(
    files: readonly {
      name: string;
      fileName: string;
      bytes: ByteSource;
    }[],
  ): Promise<boolean> {
    for (const file of files) {
      const source = createSource({
        kind: 'pack',
        name: file.name,
        loose: new Map(),
        packs: new Map([[file.fileName, file.bytes]]),
      });
      this.gameSources = addSource(this.gameSources, source);
      if (source.mode === 'cached') {
        this.cacheSourceCopy?.(source);
      }
    }
    await this.rebuildGameData();
    return true;
  }

  async openGameEntries(
    entries: GameFileEntry[],
    label: string,
    handle?: FileSystemHandle,
  ): Promise<boolean> {
    this.log('info', `Opening game data from ${label}…`);
    if (detectPickedRoot(entries.map((e) => e.path)) === 'unknown') {
      this.log(
        'error',
        `No game data found in ${label}. Choose the Quake 2 folder or its baseq2 folder.`,
      );
      return false;
    }
    const content = baseq2Content(entries);
    // The source is named after the picked directory: the common root
    // segment of the picked paths, or the picker's label as a fallback.
    const name = label;
    const source = createSource({
      kind: 'game-folder',
      name,
      loose: content.loose,
      packs: content.packs,
      mode: handle ? 'linked' : 'cached',
    });
    if (handle && this.saveSourceHandleCb) {
      void this.saveSourceHandleCb(source.id, handle).catch(() => undefined);
    }
    // A linked game folder replaces the old one's handle as well.
    const replaced = this.gameSources.find((s) => s.kind === 'game-folder');
    if (replaced && this.deleteSourceHandleCb) {
      void this.deleteSourceHandleCb(replaced.id).catch(() => undefined);
    }
    this.gameSources = replaceGameFolder(this.gameSources, source);
    if (source.mode === 'cached') {
      this.cacheSourceCopy?.(source);
    }
    this.offerModDirectories(entries);
    await this.rebuildGameData();
    return true;
  }

  /**
   * Mod directories found next to baseq2 are offered as disabled sources
   * (owner decision D7): the user ticks them on in the Game Data dialog.
   */
  private offerModDirectories(entries: GameFileEntry[]): void {
    const normalized = normalizePickedEntries(entries);
    const mods = new Map<string, { packs: boolean; textures: boolean }>();
    for (const entry of normalized) {
      const parts = entry.path.split('/');
      if (parts.length < 2 || parts[0] === 'baseq2') {
        continue;
      }
      const dir = parts[0]!;
      const rest = parts.slice(1).join('/');
      const state = mods.get(dir) ?? { packs: false, textures: false };
      if (!rest.includes('/') && /\.(pak|pkz)$/.test(rest)) {
        state.packs = true;
      }
      if (rest.startsWith('textures/') || rest === 'pics/colormap.pcx') {
        state.textures = true;
      }
      mods.set(dir, state);
    }
    for (const [dir, state] of mods) {
      if (!state.packs && !state.textures) {
        continue;
      }
      if (this.gameSources.some((s) => s.name === dir)) {
        continue;
      }
      const content = collectGameDirectory(normalized, dir);
      const modSource = createSource({
        kind: 'directory',
        name: dir,
        loose: content.loose,
        packs: content.packs,
        enabled: false,
      });
      this.gameSources = [...this.gameSources, modSource];
    }
  }

  /**
   * Adds a picked directory of loose files as a directory source (T4.4).
   * The mount point is detected by content (build order 3.2): game
   * directories mount at the root, bare texture trees at `textures/`.
   */
  async addDirectoryFiles(files: FileList): Promise<boolean> {
    const first = files[0] as File & { webkitRelativePath?: string };
    const root = first?.webkitRelativePath?.split('/')[0];
    return this.addDirectoryEntries(entriesFromFileList(files), root ?? 'directory');
  }

  async addDirectoryEntries(entries: GameFileEntry[], label: string): Promise<boolean> {
    if (entries.length === 0) {
      return false;
    }
    const relative = entries;
    const decision = detectDirectoryMount(relative.map((e) => e.path));
    if ('error' in decision) {
      this.log('error', `${label}: ${decision.error}`);
      return false;
    }
    const loose = new Map<string, ByteSource>();
    for (const entry of relative) {
      if (entry.path) {
        loose.set(entry.path.toLowerCase(), entry.source);
      }
    }
    const name = label;
    const source = createSource({
      kind: 'directory',
      name,
      mount: decision.mount,
      loose,
      packs: new Map(),
    });
    this.gameSources = addSource(this.gameSources, source);
    if (source.mode === 'cached') {
      this.cacheSourceCopy?.(source);
    }
    await this.rebuildGameData();
    this.log(
      'ok',
      `Added ${name}${decision.mount ? ' mounted at textures/' : ''}: ${plural(loose.size, 'file')}.`,
    );
    return true;
  }

  /** Edits the mount point of a directory source (T4.4). */
  async setGameSourceMount(id: string, mount: string): Promise<void> {
    this.gameSources = this.gameSources.map((s) => (s.id === id ? { ...s, mount } : s));
    await this.rebuildGameData();
  }

  /** Source-list operations for the Game Data dialog (T4.3). */
  async moveGameSource(id: string, direction: -1 | 1): Promise<void> {
    this.gameSources = moveSource(this.gameSources, id, direction);
    await this.rebuildGameData();
  }

  async removeGameSource(id: string): Promise<void> {
    const removed = this.gameSources.find((s) => s.id === id);
    this.gameSources = removeSource(this.gameSources, id);
    if (this.deleteSourceHandleCb) {
      void this.deleteSourceHandleCb(id).catch(() => undefined);
    }
    if (removed?.mode === 'cached') {
      this.cacheSourceDrop?.(id);
    }
    await this.rebuildGameData();
  }

  async setGameSourceEnabled(id: string, enabled: boolean): Promise<void> {
    this.gameSources = setSourceEnabled(this.gameSources, id, enabled);
    await this.rebuildGameData();
  }

  /** The ordered source list, for the game-data UI (T4.2). */
  gameSourceList(): readonly GameSource[] {
    return this.gameSources;
  }

  /** The live sources as registry entries, for persistence (T4.5). */
  sourceRegistryEntries(): RegistryEntry[] {
    return this.gameSources.map((s) => ({
      id: s.id,
      kind: s.kind,
      name: s.name,
      mode: s.mode,
      enabled: s.enabled,
      mount: s.mount,
      fingerprint: sourceFingerprint(s),
    }));
  }

  /**
   * Last session's registry entries that have no live source yet (T4.5).
   * They are listed in the dialog as not loaded; a live source with the
   * same id replaces its ghost.
   */
  registryGhosts(): readonly RegistryEntry[] {
    const live = new Set(this.gameSources.map((s) => s.id));
    return this.registryGhostsList.filter((g) => !live.has(g.id));
  }

  restoreRegistryEntries(entries: readonly RegistryEntry[]): void {
    this.registryGhostsList = [...entries];
    this.emit({ type: 'game' });
  }

  removeRegistryGhost(id: string): void {
    this.registryGhostsList = this.registryGhostsList.filter((g) => g.id !== id);
    this.emit({ type: 'game' });
  }

  /**
   * Rebuilds the virtual filesystem from the enabled sources and drops
   * everything derived from it (T4.2). Game data counts as open once some
   * source provides the palette; sources without one are kept and the log
   * says what is missing.
   */
  private async rebuildGameData(): Promise<void> {
    const inputs = sourceVfsInputs(this.gameSources);
    this.sourceSalts.clear();
    for (const source of this.gameSources) {
      this.sourceSalts.set(source.id, sourceFingerprint(source));
    }
    this.vfs = inputs.length > 0 ? await VirtualFileSystem.open(inputs, this.inflate) : null;
    this.textureDims.clear();
    this.walAttribs.clear();
    this.animLinksMap.clear();
    this.modelWireframes.clear();
    this.palette = null;
    this.textures = 0;
    if (this.vfs) {
      const paletteBytes = await this.vfs.readFile(PALETTE_PATH);
      if (paletteBytes) {
        this.palette = readPcxPalette(paletteBytes).slice();
        this.textures = this.vfs.textureIndex().size;
        this.log('ok', `Game data opened: ${plural(this.textures, 'texture')}.`);
      } else {
        this.log('warning', `Game data has no ${PALETTE_PATH}; textures are unavailable.`);
      }
    }
    this.emit({ type: 'game' });
  }

  /** The native open-file-picker path. Returns false when the user cancels. */
  /** The recent-files list, most recent first (T5.4). */
  get recentFileNames(): readonly string[] {
    return this.recentFiles;
  }

  /** Records a successfully opened or saved file at the front of the list. */
  private recordRecent(name: string): void {
    const next = addRecentFile(this.recentFiles, name);
    if (
      next.length === this.recentFiles.length &&
      next.every((n, i) => n === this.recentFiles[i])
    ) {
      return;
    }
    this.recentFiles = next;
    void this.saveRecentFilesCb?.(next);
    this.emit({ type: 'recent' });
  }

  /** Drops a recent entry whose file can no longer be opened. */
  private dropRecent(name: string): void {
    this.recentFiles = removeRecentFile(this.recentFiles, name);
    void this.saveRecentFilesCb?.(this.recentFiles);
    void this.deleteRecentFileHandleCb?.(name);
    this.emit({ type: 'recent' });
  }

  /** True when stored handles let recent files reopen without a picker. */
  get canReopenRecentFiles(): boolean {
    return this.loadRecentFileHandleCb !== undefined;
  }

  /**
   * Reopens a recent file through its stored handle (T5.4). The click
   * that calls this is the user gesture the permission request needs.
   * Entries that cannot be read any more are dropped with a log line.
   */
  async openRecentFile(name: string): Promise<boolean> {
    if (!this.loadRecentFileHandleCb) {
      return false;
    }
    try {
      const handle = await this.loadRecentFileHandleCb(name);
      if (!handle) {
        this.dropRecent(name);
        this.log('warning', `Recent file ${name} is no longer available and was removed.`);
        return false;
      }
      const permissionApi = handle as FileSystemHandle & {
        queryPermission?: (desc: { mode: string }) => Promise<string>;
        requestPermission?: (desc: { mode: string }) => Promise<string>;
      };
      if (permissionApi.queryPermission && permissionApi.requestPermission) {
        let permission = await permissionApi.queryPermission({ mode: 'read' });
        if (permission === 'prompt') {
          permission = await permissionApi.requestPermission({ mode: 'read' });
        }
        if (permission !== 'granted') {
          this.log('warning', `Permission to read ${name} was not granted.`);
          return false;
        }
      }
      const file = await (handle as FileSystemFileHandle).getFile();
      return await this.openMapFile(file);
    } catch {
      this.dropRecent(name);
      this.log('warning', `Recent file ${name} is no longer available and was removed.`);
      return false;
    }
  }

  /**
   * Returns to an empty document (T5.2): File → New and Close both end
   * here, because the editor always holds exactly one document.
   */
  newDocument(): void {
    this.layerRows = [];
    const doc = createInitialDocument();
    this.bus.reset(doc);
    this.selectionManager.clear();
    this.selectTool.syncDocument(doc);
    this.textureTool.syncDocument(doc);
    this.map = null;
    this.dirty = false;
    this.emit({ type: 'document' });
    this.log('ok', 'New empty document.');
  }

  async openMapPicker(): Promise<boolean> {
    if (!this.pickMapFile) {
      return false;
    }
    const file = await this.pickMapFile();
    return file ? this.openMapFile(file) : false;
  }

  async openMapFile(file: File): Promise<boolean> {
    try {
      if (/\.bsp$/i.test(file.name))
        return await this.openBspBytes(file.name, new Uint8Array(await file.arrayBuffer()));
      const text = await file.text();
      if (/\.joole\.json$/i.test(file.name)) return await this.openProjectText(file.name, text);
      if (/\.qle$/i.test(file.name)) return await this.openQleText(file.name, text);
      return await this.openMapText(file.name, text);
    } catch (error) {
      this.log('error', `Map failed to open: ${errorText(error)}`);
      return false;
    }
  }

  async openMapText(name: string, text: string): Promise<boolean> {
    try {
      const doc = parseMap(text);
      // A plain .map has no layer data — membership attributes would be
      // stripped on export anyway, so reset the definitions.
      this.layerRows = [];
      this.bus.reset(doc);
      this.selectionManager.clear();
      this.selectTool.syncDocument(doc);
      this.textureTool.syncDocument(doc);
      this.map = name;
      this.dirty = false;
      this.recordRecent(name);
      this.emit({ type: 'document' });
      this.log('ok', `Opened map ${name} (${plural(doc.nodes.size, 'node')}).`);
      return true;
    } catch (error) {
      this.log('error', `Map failed to open: ${errorText(error)}`);
      return false;
    }
  }

  /**
   * Opens a qoole `.qle` scene. Object transforms bake into world geometry,
   * the object tree becomes nested groups and parse problems surface as log
   * errors instead of throws.
   */
  async openQleText(name: string, text: string): Promise<boolean> {
    const result = parseQle(text);
    if (!result.ok) {
      this.log('error', `Map failed to open: ${result.error} (line ${result.line})`);
      return false;
    }
    try {
      const doc = qleToDocument(result.file);
      this.bus.reset(doc);
      this.selectionManager.clear();
      this.selectTool.syncDocument(doc);
      this.textureTool.syncDocument(doc);
      this.map = name;
      this.dirty = false;
      this.recordRecent(name);
      this.emit({ type: 'document' });
      this.log('ok', `Opened qoole scene ${name} (${plural(doc.nodes.size, 'node')}).`);
      return true;
    } catch (error) {
      this.log('error', `Map failed to open: ${errorText(error)}`);
      return false;
    }
  }

  /**
   * Opens a Quake 2 BSP38 as a recovered editable document. Recovery is
   * deliberately transactional: the current document is replaced only after
   * parsing and conversion have both succeeded.
   */
  async openBspBytes(name: string, bytes: Uint8Array): Promise<boolean> {
    try {
      const result = importBsp(bytes);
      const doc = result.document;
      this.bus.reset(doc);
      this.selectionManager.clear();
      this.selectTool.syncDocument(doc);
      this.textureTool.syncDocument(doc);
      this.map = name;
      this.dirty = false;
      this.recordRecent(name);
      this.emit({ type: 'document' });
      this.log(
        'ok',
        `Opened BSP ${name} as recovered map (${plural(result.stats.importedBrushes, 'brush')}, ${plural(result.stats.entities, 'entity')}).`,
      );
      for (const warning of result.warnings.slice(0, 12)) this.log('warning', warning);
      if (result.warnings.length > 12)
        this.log(
          'warning',
          `${result.warnings.length - 12} further BSP recovery warnings omitted.`,
        );
      return true;
    } catch (error) {
      this.log('error', `Map failed to open: ${errorText(error)}`);
      return false;
    }
  }

  /** Executes one document command through the central bus and selection history. */
  executeCommand(command: Command): Patch {
    return this.selectionManager.execute(command);
  }

  /** Updates the undo entry cap live (T5.6); 0 is unlimited. */
  setUndoLevels(levels: number): void {
    this.bus.setEntryLimit(levels);
    this.emit({ type: 'document' });
  }

  get canUndo(): boolean {
    return this.bus.canUndo;
  }

  get canRedo(): boolean {
    return this.bus.canRedo;
  }

  undo(): boolean {
    return this.selectionManager.undo();
  }

  redo(): boolean {
    return this.selectionManager.redo();
  }

  /** The selectable nodes (T5.20): in scope, not hidden or locked. */
  private selectableIds(): string[] {
    return [...this.document.nodes.keys()].filter((id) => {
      if (id === this.document.worldspawn || !this.inScope(id)) return false;
      const state = effectiveGroupState(this.document, id);
      const layer = this.layerStateOf(id);
      return !state.hidden && !state.locked && !layer.hidden && !layer.locked;
    });
  }

  /** Selects every selectable node (T5.20). */
  selectAll(): void {
    this.setSelection(this.selectableIds());
  }

  /** Inverts the selection inside the selectable set (T5.20). */
  invertSelection(): void {
    this.setSelection(this.selectableIds().filter((id) => !this.selection.has(id)));
  }

  /** Selects the brushes using the given — or the current — texture (T5.20). */
  selectByTexture(name?: string): number {
    const texture = name ?? this.currentTextureName;
    const ids = this.selectableIds().filter((id) => {
      const node = this.document.nodes.get(id);
      return node?.kind === 'brush' && node.faces.some((face) => face.tex.name === texture);
    });
    this.setSelection(ids);
    return ids.length;
  }

  /** Selects the entities of the given classname, or the brushes inside them (T5.20). */
  selectByClassname(classname: string): number {
    const ids = this.selectableIds().filter((id) => {
      const node = this.document.nodes.get(id);
      if (!node) return false;
      if (node.kind === 'entity' && entityProp(node, 'classname') === classname) return true;
      const parent = this.document.parent.get(id);
      const owner = parent ? this.document.nodes.get(parent) : undefined;
      return owner?.kind === 'entity' && entityProp(owner, 'classname') === classname;
    });
    this.setSelection(ids);
    return ids.length;
  }

  /**
   * Selects the brushes touching the current selection's bounds (T5.20) —
   * any overlap counts — or fully inside them for the inside variant.
   */
  private selectByBounds(mode: 'touching' | 'inside'): number {
    const box = this.selectionBounds();
    if (!box) {
      // T6.6e: say why nothing happened.
      this.log('info', `Select ${mode === 'inside' ? 'Inside' : 'Touching'} needs a selection.`);
      return 0;
    }
    const ids = this.selectableIds().filter((id) => {
      if (this.selection.has(id)) return false;
      const node = this.document.nodes.get(id);
      if (node?.kind !== 'brush') return false;
      const aabb = analyzeBrush(node).aabb;
      if (!aabb) return false;
      if (mode === 'inside') {
        return [0, 1, 2].every(
          (axis) => aabb.min[axis]! >= box.min[axis]! && aabb.max[axis]! <= box.max[axis]!,
        );
      }
      // Face contact counts as touching, hence the inclusive comparison.
      return [0, 1, 2].every(
        (axis) => aabb.min[axis]! <= box.max[axis]! && aabb.max[axis]! >= box.min[axis]!,
      );
    });
    this.setSelection([...this.selection, ...ids]);
    // T6.6e: zero matches are a result worth reporting.
    this.log(
      'info',
      ids.length === 0
        ? `No brushes ${mode} the selection.`
        : `Selected ${plural(ids.length, 'brush')}.`,
    );
    return ids.length;
  }

  selectTouching(): number {
    return this.selectByBounds('touching');
  }

  selectInside(): number {
    return this.selectByBounds('inside');
  }

  setSelection(ids: Iterable<string>): void {
    // Locked groups lock their whole subtree out of the selection.
    const filtered = [...ids].filter(
      (id) => !effectiveGroupState(this.document, id).locked && this.inScope(id),
    );
    this.selectionManager.setSelection(filtered);
  }

  /** Renames any node as an undoable command (T5.21); empty clears the name. */
  renameNode(id: string, name: string): boolean {
    const node = this.document.nodes.get(id);
    if (!node) return false;
    const trimmed = name.trim();
    const next = { ...node } as typeof node;
    if (trimmed) {
      next.name = trimmed;
    } else {
      delete next.name;
    }
    this.executeCommand({ label: 'Rename', run: (doc) => replaceNodePatch(doc, id, next) });
    return true;
  }

  /** Minimal entity placement for Gate 2; the full class-aware entity tool is P4.4. */
  addEntityAt(classname: string, point: Vec3): string | null {
    if (!/^[A-Za-z0-9_]+$/.test(classname)) return null;
    const grid = this.gridSize;
    const snapped = point.map((value) => Math.round(value / grid) * grid) as Vec3;
    const entity = {
      kind: 'entity' as const,
      id: createId(),
      props: [
        ['classname', classname] as [string, string],
        ['origin', snapped.map((value) => String(value === 0 ? 0 : value)).join(' ')] as [
          string,
          string,
        ],
        ...this.creationDefaultsFor(classname)
          .filter(([key]) => key !== 'classname' && key !== 'origin')
          .map(([key, value]) => [key, value] as [string, string]),
      ],
      children: [],
    };
    try {
      this.executeCommand({
        label: `Add ${classname}`,
        run: (doc) => addNodePatch(doc, this.insertionParent, entity),
      });
      this.setSelection([entity.id]);
      this.log('ok', `Added ${classname} at ${entity.props[1]![1]}.`);
      return entity.id;
    } catch (error) {
      this.log('warning', errorText(error));
      return null;
    }
  }

  /** Qoole semantics: selected brushes are cutters; overlapping unselected brushes are targets. */
  /** Whether Hollow and Subtract group their fragments (T1.14/T1.15). */
  get csgGrouping(): boolean {
    return this.csgGroupingEnabled;
  }

  private csgGroupingEnabled = true;
  private handleSizePx = DEFAULT_HANDLE_SIZE;
  private lastBrushSizeText = '';

  setCsgGrouping(value: boolean): void {
    this.csgGroupingEnabled = value;
  }

  /** The last typed brush size of the session, as text (T15.4). */
  get lastBrushSize(): string {
    return this.lastBrushSizeText;
  }

  /**
   * Creates a brush of a typed size centred on a point (T15.4): the size is
   * width, height and depth of the view. One undo step; the brush is
   * selected.
   */
  createBrushAt(view: PickAxis, center: Vec3, size: readonly [number, number, number]): boolean {
    const output = this.brushTool.createAt(view, center, size);
    if (output.commands.length === 0) return false;
    for (const command of output.commands) this.executeCommand(command);
    if (output.selection) this.setSelection(output.selection);
    this.lastBrushSizeText = formatSize(size);
    return true;
  }

  /**
   * The size input for the selection in a view (T15.4): its centre and its
   * current size as width, height and depth of the view. Null when nothing
   * resizable is selected.
   */
  selectionSizePrompt(view: PickAxis): { center: Vec3; text: string } | null {
    const box = selectionBounds(this.document, this.selection, (node) =>
      this.entityVisualBounds(node),
    );
    if (!box) return null;
    const center: Vec3 = [
      (box.min[0] + box.max[0]) / 2,
      (box.min[1] + box.max[1]) / 2,
      (box.min[2] + box.max[2]) / 2,
    ];
    const text = formatSize(sizeAxes(view).map((axis) => box.max[axis]! - box.min[axis]!));
    return { center, text };
  }

  /** Resizes the selection to a typed size about its centre, in one undo step (T15.4). */
  resizeSelectionTo(view: PickAxis, size: readonly [number, number, number]): boolean {
    const world: [number, number, number] = [0, 0, 0];
    sizeAxes(view).forEach((axis, i) => (world[axis] = size[i]!));
    const command = resizeToCommand(
      this.document,
      this.selection,
      world,
      (node) => this.entityVisualBounds(node),
      // Scaling shares the owner-approved inversion (T3.4): lock ON keeps the
      // fixed world texture, lock OFF stretches the texture with the geometry.
      !this.textureLock,
      (errorTexels) =>
        this.log(
          'warning',
          `Texture lock error ${errorTexels.toFixed(2)} texels exceeds the 0.5-texel limit on a face.`,
        ),
    );
    if (!command) return false;
    this.executeCommand(command);
    return true;
  }

  /** The bounding box of the selected brushes, or null when nothing is selected (T15.5). */
  selectionBounds(): { min: Vec3; max: Vec3 } | null {
    const box = selectionBounds(this.document, this.selection, (node) =>
      this.entityVisualBounds(node),
    );
    return box ? { min: [...box.min] as Vec3, max: [...box.max] as Vec3 } : null;
  }

  /** The bounding box of one node, descending into containers (T5.24). */
  nodeBounds(id: string): { min: Vec3; max: Vec3 } | null {
    const box = selectionBounds(this.document, new Set(subtreeIds(this.document, id)), (node) =>
      this.entityVisualBounds(node),
    );
    return box ? { min: [...box.min] as Vec3, max: [...box.max] as Vec3 } : null;
  }

  /** The bounding box of everything inside the current scope (T5.8). */
  scopeBounds(): { min: Vec3; max: Vec3 } | null {
    if (!this.scopeId) return null;
    const ids = new Set([...this.document.nodes.keys()].filter((id) => this.inScope(id)));
    if (ids.size === 0) return null;
    const box = selectionBounds(this.document, ids, (node) => this.entityVisualBounds(node));
    return box ? { min: [...box.min] as Vec3, max: [...box.max] as Vec3 } : null;
  }

  /** The idle handle dot diameter in CSS px; the hit radius follows it (T15.3). */
  setHandleSize(value: number): void {
    this.handleSizePx = value;
    this.selectTool.handleSize = value;
  }

  /**
   * The vertex/edge/face handle dots of the current document and selection
   * (T15.3), so the views can refresh them after undo, redo or a tool change
   * without waiting for a pointer event. Empty outside the vertex and face
   * tools.
   */
  handleDots(): readonly { point: Vec3; state: 0 | 1 | 2 }[] {
    if (this.toolMode === 'scale') {
      return this.selectTool.scaleHandleDots();
    }
    return this.toolMode === 'vertex' || this.toolMode === 'face'
      ? this.vertexTool.handleDots()
      : [];
  }

  csgSubtract(): boolean {
    // T5.19: inside a scope the subtraction touches only the scope's brushes;
    // outside a scope the behaviour is unchanged.
    const result = subtractSelectionPatch(
      this.document,
      this.selection,
      this.scopeId ? (id) => this.inScope(id) : undefined,
    );
    if (!result) {
      this.log('warning', 'CSG Subtract needs a selected cutter overlapping another brush.');
      return false;
    }
    try {
      const grouped = this.csgGroupingEnabled
        ? withCsgGrouping(this.document, result, 'subtract')
        : { ...result, groups: [] as string[] };
      this.executeCommand({ label: 'CSG Subtract', run: () => grouped.patch });
      // With group-pick mode on, the new groups are the natural selection.
      this.setSelection(
        this.groupPickMode && grouped.groups.length > 0 ? grouped.groups : result.ids,
      );
      this.log(
        'ok',
        `CSG Subtract cut ${plural(result.targets, 'target')} into ${plural(result.ids.length, 'fragment')}${grouped.groups.length > 0 ? ' (grouped)' : ''}.`,
      );
      return true;
    } catch (error) {
      this.log('warning', `CSG Subtract failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Flips the selected brushes in place across the axis plane through their center. */
  flipSelection(axis: 0 | 1 | 2): boolean {
    if (this.selection.size === 0) {
      this.log('warning', 'Flip needs a selection.');
      return false;
    }
    try {
      this.executeCommand(createFlipCommand([...this.selection], axis));
      this.log('ok', `Flipped the selection on ${'XYZ'[axis]}.`);
      return true;
    } catch (error) {
      this.log('warning', `Flip failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Duplicates the selection and flips the copies; the copies become selected. */
  mirrorSelection(axis: 0 | 1 | 2): boolean {
    const result = mirrorSelectionPatch(this.document, this.selection, axis);
    if (!result) {
      this.log('warning', 'Mirror needs a selected brush.');
      return false;
    }
    try {
      this.executeCommand({ label: `Mirror ${'XYZ'[axis]}`, run: () => result.patch });
      this.setSelection(result.ids);
      this.log('ok', `Mirrored ${plural(result.targets, 'brush')} on ${'XYZ'[axis]}.`);
      return true;
    } catch (error) {
      this.log('warning', `Mirror failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Rotates the selection exactly 90° counterclockwise about Z through its center. */
  rotate90Selection(): boolean {
    if (this.selection.size === 0) {
      this.log('warning', 'Rotate 90° needs a selection.');
      return false;
    }
    try {
      this.executeCommand(createRotate90Command([...this.selection]));
      this.log('ok', 'Rotated the selection 90°.');
      return true;
    } catch (error) {
      this.log('warning', `Rotate 90° failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Replaces two or more selected brushes by their convex intersection. */
  csgIntersect(): boolean {
    const result = intersectSelectionPatch(this.document, this.selection);
    if (!result) {
      this.log('warning', 'CSG Intersect needs overlapping selected brushes with one parent.');
      return false;
    }
    try {
      this.executeCommand({ label: 'CSG Intersect', run: () => result.patch });
      this.setSelection(result.ids);
      this.log('ok', `CSG Intersect merged ${plural(result.targets, 'brush')}.`);
      return true;
    } catch (error) {
      this.log('warning', `CSG Intersect failed: ${errorText(error)}`);
      return false;
    }
  }

  /**
   * Merges the selected brushes when their union is convex (T5.48). One
   * undo step, the merged brush keeps the first selection's id; the log
   * says why not otherwise.
   */
  csgMerge(): boolean {
    const result = mergeSelectionPatch(this.document, this.selection);
    if (!result) {
      this.log('warning', 'CSG Merge needs same-parent selected brushes whose union is convex.');
      return false;
    }
    try {
      this.executeCommand({ label: 'CSG Merge', run: () => result.patch });
      this.setSelection(result.ids);
      this.log('ok', `CSG Merge combined ${plural(result.targets, 'brush')}.`);
      return true;
    } catch (error) {
      this.log('warning', `CSG Merge failed: ${errorText(error)}`);
      return false;
    }
  }

  /**
   * Snaps the selection bounding box onto the nearest grid line (T375.5):
   * `center` aligns the bbox centre in both of the view's axes, the edge
   * modes align just that edge in its axis. The 3D view uses the top-view
   * axes. One undo step; a no-op when already aligned.
   */
  alignSelection(
    mode: 'center' | 'left' | 'right' | 'bottom' | 'top',
    view: 'xy' | 'xz' | 'yz' | '3d' = 'xy',
  ): boolean {
    if (this.selection.size === 0) {
      this.log('warning', 'Align needs a selection.');
      return false;
    }
    const box = this.selectionBounds();
    if (!box) return false;
    const axes: [number, number] = view === 'xz' ? [0, 2] : view === 'yz' ? [1, 2] : [0, 1];
    const grid = this.gridSize;
    const delta: [number, number, number] = [0, 0, 0];
    const snapDelta = (value: number): number => Math.round(value / grid) * grid - value;
    if (mode === 'center') {
      for (const axis of axes) {
        const centre = (box.min[axis]! + box.max[axis]!) / 2;
        delta[axis] = snapDelta(centre);
      }
    } else {
      // left/bottom are the smaller edge of the first/second plane axis,
      // right/top the larger — matching the screen orientation of the views.
      const horizontal = mode === 'left' || mode === 'right';
      const axis = horizontal ? axes[0]! : axes[1]!;
      const useMax = mode === 'right' || mode === 'top';
      const edge = useMax ? box.max[axis]! : box.min[axis]!;
      delta[axis] = snapDelta(edge);
    }
    if (delta.every((v) => v === 0)) {
      this.log('info', 'Selection is already aligned to the grid.');
      return true;
    }
    this.executeCommand(
      createTransformCommand(`Align ${mode}`, [...this.selection], mat4Translation(delta), {
        textureLock: this.textureLock,
      }),
    );
    this.log('ok', `Aligned the selection ${mode} to the grid.`);
    return true;
  }

  /**
   * Arrow-key nudge (T5.18): the selection moves one snap-grid step in the
   * plane of the view under the pointer, with the texture-lock rule of the
   * move drag.
   */
  nudgeSelection(view: 'xy' | 'xz' | 'yz', dx: number, dy: number): boolean {
    if (this.selection.size === 0) return false;
    const axes = view === 'xy' ? [0, 1] : view === 'xz' ? [0, 2] : [1, 2];
    const grid = this.snapGridSize;
    const delta: [number, number, number] = [0, 0, 0];
    delta[axes[0]!] = dx * grid;
    delta[axes[1]!] = dy * grid;
    this.executeCommand(
      createTransformCommand('Nudge selection', [...this.selection], mat4Translation(delta), {
        textureLock: this.textureLock,
      }),
    );
    return true;
  }

  hollowSelection(direction: 'inward' | 'outward', thickness = 8): boolean {
    const result = hollowSelectionPatch(this.document, this.selection, direction, thickness);
    if (!result) {
      this.log('warning', 'Hollow needs exactly one selected brush.');
      return false;
    }
    try {
      const grouped = this.csgGroupingEnabled
        ? withCsgGrouping(this.document, result, 'hollow')
        : { ...result, groups: [] as string[] };
      this.executeCommand({ label: `Hollow ${direction}`, run: () => grouped.patch });
      // Hollow selects the new group so the shell can move as one piece.
      this.setSelection(grouped.groups.length > 0 ? grouped.groups : result.ids);
      this.log(
        'ok',
        `Hollowed one brush ${direction} into ${plural(result.ids.length, 'fragment')}${grouped.groups.length > 0 ? ' (grouped)' : ''}.`,
      );
      return true;
    } catch (error) {
      this.log('warning', `Hollow failed: ${errorText(error)}`);
      return false;
    }
  }

  copySelectionText(): string | null {
    // T5.37/D3: entities and groups copy as JSON subtrees with all their
    // attributes; pure brush selections keep the interoperable .map text.
    const hasContainers = [...this.selection].some((id) => {
      const node = this.document.nodes.get(id);
      return node?.kind === 'entity' || node?.kind === 'group';
    });
    if (hasContainers) return selectionToSnippetText(this.document, this.selection);
    return selectionToMapText(this.document, this.selection);
  }

  private clipboardMirror: string | null = null;

  async copySelection(): Promise<boolean> {
    const text = this.copySelectionText();
    if (!text) return false;
    // The in-app mirror is the guarantee: the system clipboard may deny
    // access (WebKit does not grant clipboard permissions at all), but
    // copy/paste inside the editor must still work.
    this.clipboardMirror = text;
    if (this.clipboard) {
      await this.clipboard.writeText(text).catch(() => undefined);
    }
    this.log('ok', 'Selection copied as .map text.');
    return true;
  }

  async cutSelection(): Promise<boolean> {
    if (!(await this.copySelection())) return false;
    const patch = removeSelectionPatch(this.document, this.selection);
    if (!patch) return false;
    this.executeCommand({ label: 'Cut selection', run: () => patch });
    this.setSelection([]);
    return true;
  }

  /**
   * Deletes the whole selection in one undoable step, with no confirmation:
   * brushes, point entities, groups and brush entities, together with their
   * subtrees (T1.9). Returns false when there is nothing to delete — faces
   * picked in the texture tool are not nodes and are left alone.
   */
  deleteSelection(): boolean {
    if (this.selection.size === 0) return false;
    const patch = removeSelectionPatch(this.document, this.selection);
    if (!patch) return false;
    this.executeCommand({ label: 'Delete', run: () => patch });
    this.setSelection([]);
    return true;
  }

  pasteMapText(text: string, offset: [number, number, number] = [0, 0, 0]): boolean {
    try {
      const pasted = isSnippetText(text)
        ? snippetToPastePatch(this.document, offsetSnippetText(text, offset))
        : mapTextToPastePatch(this.document, text, offset);
      if (!pasted.patch) return false;
      this.executeCommand({ label: 'Paste selection', run: () => pasted.patch! });
      this.setSelection(pasted.ids);
      return true;
    } catch (error) {
      this.log('warning', `Paste failed: ${errorText(error)}`);
      return false;
    }
  }

  /**
   * Pastes the clipboard (T5.16): the snippet's bounds centre lands at the
   * given view centre — the centre of the view under the pointer — snapped
   * to the snap grid. Without a centre the paste is in place.
   */
  async pasteClipboard(centre?: readonly [number, number, number]): Promise<boolean> {
    const paste = (text: string): boolean => {
      let offset: [number, number, number] = [0, 0, 0];
      if (centre) {
        const snippet = snippetCentre(text);
        if (snippet) {
          const grid = this.snapGridSize;
          offset = [0, 1, 2].map((axis) => {
            const target = grid > 0 ? Math.round(centre[axis]! / grid) * grid : centre[axis]!;
            return target - snippet[axis]!;
          }) as [number, number, number];
        }
      }
      return this.pasteMapText(text, offset);
    };
    if (this.clipboard) {
      const text = await this.clipboard.readText().catch(() => null);
      if (text !== null) return paste(text);
    }
    return this.clipboardMirror !== null ? paste(this.clipboardMirror) : false;
  }

  /** Saves the current selection as a named prefab snippet in OPFS. */
  async savePrefab(name: string): Promise<boolean> {
    const text = this.copySelectionText();
    if (!text) {
      this.log('warning', 'Nothing selected for the prefab.');
      return false;
    }
    if (!this.prefabStore) {
      this.log('warning', 'Prefab storage is unavailable.');
      return false;
    }
    await this.prefabStore.save(name, text);
    this.emit({ type: 'game' });
    this.log('ok', `Prefab ${name} saved.`);
    return true;
  }

  /**
   * Imports an external `.map` or `.qle` file into the prefab library
   * (T5.38): the content round-trips through the existing parsers, so a qle
   * becomes plain map text in the store.
   */
  async importPrefab(fileName: string, text: string): Promise<boolean> {
    if (!this.prefabStore) {
      this.log('warning', 'Prefab storage is unavailable.');
      return false;
    }
    const base = fileName.replace(/\.(map|qle)$/i, '').replace(/[^a-zA-Z0-9_\/-]/g, '_');
    if (!base) return false;
    try {
      let mapText: string;
      if (/\.qle$/i.test(fileName)) {
        const parsed = parseQle(text);
        if (!parsed.ok) {
          this.log('warning', `Prefab import failed: not a readable .qle file.`);
          return false;
        }
        mapText = writeMap(qleToDocument(parsed.file), { mode: 'clipboard' }).text;
      } else {
        parseMap(text);
        mapText = text;
      }
      await this.prefabStore.save(base, mapText);
      this.emit({ type: 'game' });
      this.log('ok', `Prefab ${base} imported.`);
      return true;
    } catch (error) {
      this.log('warning', `Prefab import failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Lists the stored prefabs, newest first, after the built-in library (T375.13). */
  async listPrefabs(): Promise<readonly { name: string; savedAt: number }[]> {
    const library = PREFAB_LIBRARY.map(({ name }) => ({ name, savedAt: 0 }));
    if (!this.prefabStore) return library;
    const entries = await this.prefabStore.list();
    return [...library, ...entries.map(({ name, savedAt }) => ({ name, savedAt }))];
  }

  /** The stored or library text of a prefab, for the preview (T5.39). */
  async prefabText(name: string): Promise<string | null> {
    const libraryText = PREFAB_LIBRARY.find((prefab) => prefab.name === name)?.text ?? null;
    return libraryText ?? (this.prefabStore ? await this.prefabStore.load(name) : null);
  }

  /** Inserts a prefab at the given world offset, as one undoable command. */
  async insertPrefab(name: string, offset: [number, number, number] = [0, 0, 0]): Promise<boolean> {
    const libraryText = PREFAB_LIBRARY.find((prefab) => prefab.name === name)?.text ?? null;
    const text = libraryText ?? (this.prefabStore ? await this.prefabStore.load(name) : null);
    if (!text) {
      this.log('warning', `Prefab ${name} is missing.`);
      return false;
    }
    try {
      const pasted = isSnippetText(text)
        ? snippetToPastePatch(this.document, offsetSnippetText(text, offset), this.insertionParent)
        : mapTextToPastePatch(this.document, text, offset, this.insertionParent);
      if (!pasted.patch) return false;
      this.executeCommand({ label: `Insert prefab ${name}`, run: () => pasted.patch! });
      this.setSelection(pasted.ids);
      this.log('ok', `Prefab ${name} placed.`);
      return true;
    } catch (error) {
      this.log('warning', `Prefab insert failed: ${errorText(error)}`);
      return false;
    }
  }

  /** Inserts a parametrically generated shape (T5.50) through the prefab paste pipeline. */
  insertGenerated(
    kind: GeneratorKind,
    params: GeneratorParams,
    offset: [number, number, number] = [0, 0, 0],
  ): boolean {
    let brushes;
    try {
      brushes = generateBrushes(kind, params, this.currentTexture);
    } catch (error) {
      this.log('warning', error instanceof Error ? error.message : String(error));
      return false;
    }
    try {
      const text = brushesToMapText(brushes);
      const pasted = mapTextToPastePatch(this.document, text, offset, this.insertionParent);
      if (!pasted.patch) return false;
      this.executeCommand({ label: `Generate ${kind}`, run: () => pasted.patch! });
      this.setSelection(pasted.ids);
      this.log('ok', `Generated ${kind} (${brushes.length} brushes).`);
      return true;
    } catch (error) {
      this.log('warning', `Generate failed: ${errorText(error)}`);
      return false;
    }
  }

  async deletePrefab(name: string): Promise<void> {
    await this.prefabStore?.remove(name);
    this.emit({ type: 'game' });
  }

  /** Renames or moves a prefab, keeping its text and save time (T6.21). */
  async renamePrefab(name: string, next: string): Promise<void> {
    await this.prefabStore?.rename(name, next);
    this.emit({ type: 'game' });
  }

  private prefabStore: PrefabStore | null = null;

  /** Attaches the OPFS prefab store after start-up. */
  setPrefabStore(store: PrefabStore): void {
    this.prefabStore = store;
  }

  duplicateSelection(): boolean {
    const text = this.copySelectionText();
    return text ? this.pasteMapText(text, [this.gridSize, this.gridSize, 0]) : false;
  }

  setToolMode(mode: EditorToolMode, source: 'user' | 'internal' = 'user'): void {
    if (mode === this.toolMode) {
      // Pressing V again in vertex mode switches between vertex and edge editing.
      if (mode === 'vertex') {
        this.vertexTool.toggleVertexEdge();
        this.emit({ type: 'tool', source });
      }
      return;
    }
    if (mode === 'face') {
      this.vertexTool.submode = 'face';
    } else if (mode === 'vertex' && this.vertexTool.submode === 'face') {
      this.vertexTool.submode = 'vertex';
    }
    this.selectTool.cancel();
    // The Select/Rotate/Scale modes share the one SelectTool state machine;
    // it is only active in those modes, so the behavior follows the mode.
    this.selectTool.behavior = mode === 'rotate' ? 'rotate' : mode === 'scale' ? 'scale' : 'select';
    this.brushTool.cancel();
    this.clipTool.cancel();
    this.measureTool.cancel();
    this.mirrorTool.cancel();
    this.vertexTool.cancel();
    this.textureTool.cancel();
    this.entityTool.cancel();
    this.toolMode = mode;
    if (mode !== 'texture') {
      // Face picks belong to the texture tool; outside it the texture
      // operations target whole brushes.
      this.textureTool.clearFaceSelection();
    }
    this.emit({ type: 'tool', source });
  }

  setBrushPrimitive(kind: PrimitiveKind, sides = this.brushTool.sides): boolean {
    if (!Number.isInteger(sides) || sides < 3 || sides > 64) {
      return false;
    }
    if (
      kind === 'sphere' &&
      !SPHERE_SIDE_PRESETS.includes(sides as (typeof SPHERE_SIDE_PRESETS)[number])
    ) {
      // Sphere detail is a fixed preset picker rather than a free numeric
      // field. Normalize stale cylinder/cone values instead of rejecting the
      // primitive switch outright.
      sides = SPHERE_SIDE_PRESETS.reduce((best, preset) =>
        Math.abs(preset - sides) < Math.abs(best - sides) ? preset : best,
      );
    }
    this.brushTool.primitive = kind;
    this.brushTool.sides = sides;
    this.emit({ type: 'tool' });
    return true;
  }

  /** Feeding a neutral pointer event through the active tool and applying its effects. */
  selectPointer(event: ToolPointerEvent): ToolOutput {
    const tool =
      this.toolMode === 'brush'
        ? this.brushTool
        : this.toolMode === 'clip'
          ? this.clipTool
          : this.toolMode === 'mirror'
            ? this.mirrorTool
            : this.toolMode === 'vertex' || this.toolMode === 'face'
              ? this.vertexTool
              : this.toolMode === 'measure'
                ? this.measureTool
                : this.toolMode === 'texture'
                  ? this.textureTool
                  : this.toolMode === 'entity'
                    ? this.entityTool
                    : this.selectTool;
    const output = tool.pointer(event);
    for (const command of output.commands) {
      try {
        this.executeCommand(command);
      } catch (error) {
        this.log('warning', error instanceof Error ? error.message : String(error));
        break;
      }
    }
    if (output.selection) {
      this.setSelection(output.selection);
    }
    if (output.faces) {
      this.emit({ type: 'tool' });
    }
    if (output.pickedTexture) {
      this.currentTexture = output.pickedTexture;
      this.log('info', `Picked texture ${output.pickedTexture}.`);
      this.emit({ type: 'tool' });
    }
    if (output.measured) {
      this.measure(output.measured[0], output.measured[1]);
    }
    return output;
  }

  /** The Clip tool's persistent guide text for the viewport (T3.6). */
  clipGuideText(): string {
    return this.toolMode === 'mirror' ? this.mirrorTool.guideText() : this.clipTool.guideText();
  }

  /** Feeds Enter, Tab and Escape to the Clip tool without intercepting ordinary shortcuts. */
  clipKey(key: string): ToolOutput {
    const output = this.clipTool.key(key);
    for (const command of output.commands) {
      try {
        this.executeCommand(command);
      } catch (error) {
        this.log('warning', error instanceof Error ? error.message : String(error));
        break;
      }
    }
    if (output.selection) {
      this.setSelection(output.selection);
    }
    return output;
  }

  /** The Mirror tool's persistent guide text for the viewport (T375.9). */
  mirrorGuideText(): string {
    return this.mirrorTool.guideText();
  }

  /** Feeds Enter, Tab and Escape to the Mirror tool (T375.9). */
  mirrorKey(key: string): ToolOutput {
    const output = this.mirrorTool.key(key);
    for (const command of output.commands) {
      try {
        this.executeCommand(command);
      } catch (error) {
        this.log('warning', error instanceof Error ? error.message : String(error));
        break;
      }
    }
    if (output.selection) {
      this.setSelection(output.selection);
    }
    return output;
  }

  get hasUnsavedChanges(): boolean {
    return this.dirty;
  }

  get recoveryProject(): string | null {
    return this.recovery;
  }

  offerRecovery(project: string): void {
    this.recovery = project;
    this.emit({ type: 'recovery' });
  }

  async acceptRecovery(): Promise<boolean> {
    if (!this.recovery) return false;
    const text = this.recovery;
    this.recovery = null;
    this.emit({ type: 'recovery' });
    const opened = await this.openProjectText('recovered.joole.json', text);
    if (opened) {
      this.dirty = true;
      await this.autosaveStore?.clearAutosave();
    }
    return opened;
  }

  async discardRecovery(): Promise<void> {
    this.recovery = null;
    this.emit({ type: 'recovery' });
    await this.autosaveStore?.clearAutosave();
  }

  async autosave(): Promise<boolean> {
    if (!this.dirty || !this.autosaveStore) return false;
    await this.autosaveStore.saveAutosave(this.projectText(), true);
    return true;
  }

  projectText(): string {
    return writeProject(this.document, {
      gridSize: this.gridSize,
      ...(this.modEntityDefTexts.length > 0 ? { modEntityDefs: this.modEntityDefTexts } : {}),
      ...(this.layerRows.length > 0 ? { layers: this.layerRows.map((row) => ({ ...row })) } : {}),
      ...(this.cameraBookmarkList.length > 0
        ? {
            cameraBookmarks: this.cameraBookmarkList.map((b) => ({
              ...b,
              position: [...b.position],
            })),
          }
        : {}),
    });
  }

  /** Named 3D camera positions (T5.12), stored in the project file only. */
  get cameraBookmarks(): readonly {
    name: string;
    position: readonly number[];
    yaw: number;
    pitch: number;
  }[] {
    return this.cameraBookmarkList;
  }

  private cameraBookmarkList: {
    name: string;
    position: readonly number[];
    yaw: number;
    pitch: number;
  }[] = [];

  addCameraBookmark(
    name: string,
    position: readonly number[],
    yaw: number,
    pitch: number,
  ): boolean {
    const trimmed = name.trim();
    if (!trimmed || this.cameraBookmarkList.some((b) => b.name === trimmed)) return false;
    this.cameraBookmarkList = [
      ...this.cameraBookmarkList,
      { name: trimmed, position: [...position], yaw, pitch },
    ];
    this.dirty = true;
    this.emit({ type: 'document' });
    return true;
  }

  renameCameraBookmark(name: string, next: string): boolean {
    const trimmed = next.trim();
    const index = this.cameraBookmarkList.findIndex((b) => b.name === name);
    if (index < 0 || !trimmed || this.cameraBookmarkList.some((b) => b.name === trimmed))
      return false;
    this.cameraBookmarkList = this.cameraBookmarkList.map((b) =>
      b.name === name ? { ...b, name: trimmed } : b,
    );
    this.dirty = true;
    this.emit({ type: 'document' });
    return true;
  }

  removeCameraBookmark(name: string): boolean {
    if (!this.cameraBookmarkList.some((b) => b.name === name)) return false;
    this.cameraBookmarkList = this.cameraBookmarkList.filter((b) => b.name !== name);
    this.dirty = true;
    this.emit({ type: 'document' });
    return true;
  }

  private loadCameraBookmarks(value: unknown): void {
    if (!Array.isArray(value)) return;
    this.cameraBookmarkList = value
      .filter(
        (b): b is { name: string; position: number[]; yaw: number; pitch: number } =>
          typeof b === 'object' &&
          b !== null &&
          typeof (b as { name?: unknown }).name === 'string' &&
          Array.isArray((b as { position?: unknown }).position) &&
          (b as { position: unknown[] }).position.length === 3 &&
          typeof (b as { yaw?: unknown }).yaw === 'number' &&
          typeof (b as { pitch?: unknown }).pitch === 'number',
      )
      .map((b) => ({ name: b.name, position: [...b.position], yaw: b.yaw, pitch: b.pitch }));
  }

  /** Injected by main.ts: runs one compile step in a worker. */
  compileRunner: CompileRunner | null = null;

  /** Injected by main.ts: saves binary output (the compiled .bsp). */
  saveBinaryFile: ((name: string, data: Uint8Array) => Promise<boolean>) | null = null;

  /** Injected by main.ts: cancels the running compile. */
  cancelCompileWorker: (() => void) | null = null;

  private compiling = false;
  private compileStageValue: string | null = null;

  /** The parsed leak path of the last compile, or null when there is none. */
  leakPath: readonly [number, number, number][] | null = null;
  /** The portal polygons of the last compile, drawn when toggled on (T5.46). */
  portalPolygons: readonly (readonly [number, number, number][])[] = [];
  portalsVisible = false;
  /** The measure tool's two world points, null while measuring is off (T5.50). */
  measurePoints:
    readonly [readonly [number, number, number], readonly [number, number, number]] | null = null;
  /** Sets the measure endpoints and reports the distance in units (T5.50). */
  measure(a: readonly [number, number, number], b: readonly [number, number, number]): number {
    this.measurePoints = [a, b];
    this.emit({ type: 'document' });
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.log('info', `Measure: ${d.toFixed(1)} units (${Math.round(d / 8)} units in eighths).`);
    return d;
  }
  /** Clears the measure overlay (T5.50). */
  clearMeasure(): void {
    this.measurePoints = null;
    this.emit({ type: 'document' });
  }

  /** The current map problems for the Problems tab (T5.47). */
  mapProblems(): MapProblem[] {
    const doc = this.bus.document;
    if (!doc) return [];
    const names = new Set(this.textureDims.keys());
    return [...checkMapProblems(doc, (name) => names.has(name)), ...checkBrushGeometry(doc)];
  }

  /** Toggles the portal overlay and reports the new state (T5.46). */
  togglePortals(): boolean {
    this.portalsVisible = !this.portalsVisible;
    this.emit({ type: 'document' });
    return this.portalsVisible;
  }
  private leakIndex = 0;

  /** Loads a leak path from a `.lin`/`.pts` pointfile (T6.13). */
  loadLeakPoints(points: readonly [number, number, number][]): void {
    this.leakPath = points;
    this.leakIndex = 0;
    this.emit({ type: 'document' });
  }

  /** Clears the leak display (T6.13). */
  clearLeakDisplay(): void {
    this.leakPath = null;
    this.leakIndex = 0;
    this.emit({ type: 'document' });
  }

  /** The next leak point for the camera stepping command (N), advancing each time. */
  nextLeakPoint(): [number, number, number] | null {
    if (!this.leakPath || this.leakPath.length === 0) return null;
    const point = this.leakPath[this.leakIndex % this.leakPath.length]!;
    this.leakIndex++;
    return [point[0], point[1], point[2]];
  }

  /** True while a compile runs; the UI shows the cancel action. */
  get isCompiling(): boolean {
    return this.compiling;
  }

  /** The active compile tool while compiling, or null when idle. */
  get compileStage(): string | null {
    return this.compileStageValue;
  }

  /** Cancels the running compile, if any. */
  cancelCompile(): void {
    this.cancelCompileWorker?.();
  }

  /**
   * Compiles the current map with the chosen profile: exports in export
   * mode (warnings first), feeds the used textures' .wal headers and the
   * colormap from the game data into the tools, streams the output into
   * the log and saves the .bsp. A leak stops the chain and keeps the
   * pointfile for the leak display.
   */
  async compileMap(options: CompileOptions): Promise<boolean> {
    if (!this.compileRunner || !this.vfs) {
      this.log('warning', 'Open a game folder before compiling.');
      return false;
    }
    if (this.compiling) {
      this.log('warning', 'A compile is already running.');
      return false;
    }
    const mapName = (this.map?.replace(/\.(map|qle|bsp|joole\.json)$/i, '') || 'untitled') + '.map';
    // The .wal headers of every texture the map uses. Loading them before
    // export lets the writer emit edited surface flags and light values.
    await this.loadWalAttribs([...this.texturesInUse()]);
    const exported = this.exportMapText();
    for (const warning of exported.warnings) {
      this.log('warning', warning);
    }
    const wals: { name: string; data: Uint8Array }[] = [];
    const missing: string[] = [];
    for (const name of this.texturesInUse()) {
      const bytes = await this.vfs.readFile(`textures/${name}.wal`);
      if (bytes) {
        wals.push({ name, data: bytes });
      } else {
        missing.push(name);
      }
    }
    if (missing.length > 0) {
      this.log('warning', `Textures missing from the game data: ${missing.join(', ')}`);
    }
    const colormap = await this.vfs.readFile('pics/colormap.pcx');
    this.compiling = true;
    this.log('info', `Compiling ${mapName} (VIS ${options.vis}, lighting ${options.lighting})…`);
    this.emit({ type: 'document' });
    try {
      const result = await runCompilePipeline(
        this.compileRunner,
        options,
        mapName,
        exported.text,
        wals,
        colormap ?? null,
        (tool) => {
          this.compileStageValue = tool;
          this.emit({ type: 'document' });
        },
      );
      if (result.leaked) {
        this.leakPath = result.pts ? parsePts(new TextDecoder().decode(result.pts)) : null;
        try {
          this.portalPolygons = result.prt ? parsePrt(new TextDecoder().decode(result.prt)) : [];
        } catch {
          this.portalPolygons = [];
        }
        this.log(
          'error',
          `The map leaks; the path is drawn in the views. N steps the camera along it.`,
        );
        return false;
      }
      this.leakPath = null;
      this.leakIndex = 0;
      const bspName = mapName.replace(/\.map$/i, '.bsp');
      this.lastCompiledBsp = { name: bspName, bytes: result.bsp.slice() };
      const saved = this.saveBinaryFile ? await this.saveBinaryFile(bspName, result.bsp) : false;
      this.log('ok', `Compiled ${bspName} (${result.bsp.byteLength} bytes).`);
      return saved;
    } catch (error) {
      if (errorText(error) === 'compile cancelled') {
        this.log('info', 'Compile cancelled.');
      } else {
        this.log('error', `Compile failed: ${errorText(error)}`);
      }
      return false;
    } finally {
      this.compiling = false;
      this.compileStageValue = null;
      this.emit({ type: 'document' });
    }
  }

  exportMapText(): { text: string; warnings: string[] } {
    return writeMap(this.document, {
      mode: 'export',
      writeAttribs: (face) => this.shouldWriteFaceAttribs(face),
    });
  }

  async saveProject(): Promise<boolean> {
    if (!this.saveProjectText) return false;
    const name =
      (this.map?.replace(/\.(map|qle|bsp|joole\.json)$/i, '') ?? 'untitled') + '.joole.json';
    const saved = await this.saveProjectText(name, this.projectText());
    if (saved) {
      this.map = typeof saved === 'string' ? saved : name;
      this.dirty = false;
      this.lastSavedAtValue = Date.now();
      this.lastSavedAtValue = Date.now();
      this.recordRecent(this.map);
      void this.autosaveStore?.clearAutosave();
      this.log('ok', `Project saved as ${this.map}.`);
    }
    return saved !== false;
  }

  /**
   * Save As (T5.3): saves under the given name and adopts it as the
   * document's name. The `.joole.json` extension is added when missing.
   */
  async saveProjectAs(name: string): Promise<boolean> {
    if (!this.saveProjectText) return false;
    const trimmed = name.trim().replace(/[/\\]/g, '');
    if (!trimmed) return false;
    const fileName = /\.joole\.json$/i.test(trimmed) ? trimmed : `${trimmed}.joole.json`;
    const saved = await this.saveProjectText(fileName, this.projectText());
    if (saved) {
      this.map = typeof saved === 'string' ? saved : fileName;
      this.dirty = false;
      this.recordRecent(this.map);
      void this.autosaveStore?.clearAutosave();
      this.log('ok', `Project saved as ${this.map}.`);
    }
    return saved !== false;
  }

  /** The surface-attribute bit tables for the properties panel. */
  readonly surfaceFlagBits = SURFACE_FLAG_BITS;
  readonly contentFlagBits = CONTENT_FLAG_BITS;

  /** The combined surface state of the texture tool's target faces, or null. */
  surfaceState(): SurfaceState | null {
    const faces = this.textureTargets();
    if (faces.length === 0) return null;
    return readSurfaceState(
      this.document,
      faces,
      SURFACE_FLAG_BITS.map(([bit]) => bit),
      CONTENT_FLAG_BITS.map(([bit]) => bit),
    );
  }

  /** The distinct texture names of the target faces, for the ObjectPreview. */
  selectionTextureNames(): readonly string[] {
    const names = new Set<string>();
    for (const ref of this.textureTargets()) {
      const node = this.document.nodes.get(ref.brush);
      if (node?.kind === 'brush') {
        const face = node.faces[ref.face];
        if (face) names.add(face.tex.name);
      }
    }
    return [...names].sort();
  }

  private async loadWalAttribs(names: readonly string[]): Promise<void> {
    if (!this.vfs) return;
    for (const name of names) {
      if (this.walAttribs.has(name)) continue;
      const bytes = await this.vfs.readFile(`textures/${name}.wal`);
      if (!bytes) continue;
      try {
        const header = readWalHeader(new Uint8Array(bytes));
        this.walAttribs.set(name, {
          flags: header.flags,
          contents: header.contents,
          value: header.value,
        });
        this.recordAnimLink(name, header.animname);
      } catch {
        // An unreadable wal is treated as missing for attribute purposes.
      }
    }
  }

  private shouldWriteFaceAttribs(face: { tex: FaceTexture }): boolean {
    const t = face.tex;
    if (t.attribsInFile) return true;
    const defaults = this.walAttribs.get(t.name);
    if (!defaults) return true;
    return (
      t.contents !== defaults.contents || t.flags !== defaults.flags || t.value !== defaults.value
    );
  }

  /** Texture animation chain links discovered from wal headers (T375.11). */
  private readonly animLinksMap = new Map<string, string>();
  private readonly animScanPending = new Set<string>();

  private recordAnimLink(name: string, animname: string): void {
    const next = animname.trim();
    if (next && next !== name) {
      this.animLinksMap.set(name, next);
    }
  }

  /**
   * The discovered texture animation chain links: name → next frame's name
   * (T375.11). Chains build lazily as the in-use textures' headers are read;
   * a partially discovered chain animates within its known links and
   * converges as the rest arrive.
   */
  animLinks(): ReadonlyMap<string, string> {
    return this.animLinksMap;
  }

  /**
   * Starts loading the wal headers of the given textures for animation chain
   * discovery, unless already known. Cheap no-op when everything is scanned.
   */
  scanAnimLinks(names: readonly string[]): void {
    if (!this.vfs) return;
    for (const name of names) {
      if (this.animLinksMap.has(name) || this.animScanPending.has(name)) continue;
      const hit = this.vfs.find(`textures/${name}.wal`);
      if (!hit) continue;
      this.animScanPending.add(name);
      void hit.read().then((bytes) => {
        try {
          const header = readWalHeader(new Uint8Array(bytes));
          this.recordAnimLink(name, header.animname);
          if (this.animLinksMap.has(name)) {
            this.emit({ type: 'game' });
          }
        } catch {
          // Unreadable wal: no chain information.
        }
      });
    }
  }

  /**
   * The wal default attributes of a texture, or null when unknown. The first
   * call starts loading; a 'game' event is emitted when they arrive.
   */
  walDefaultAttribs(name: string): { flags: number; contents: number; value: number } | null {
    const cached = this.walAttribs.get(name);
    if (cached) return cached;
    if (!this.vfs || this.walAttribsPending.has(name)) return null;
    this.walAttribsPending.add(name);
    const hit = this.vfs.find(`textures/${name}.wal`);
    if (!hit) return null;
    void hit.read().then((bytes) => {
      try {
        const header = readWalHeader(new Uint8Array(bytes));
        this.walAttribs.set(name, {
          flags: header.flags,
          contents: header.contents,
          value: header.value,
        });
        this.recordAnimLink(name, header.animname);
        this.emit({ type: 'game' });
      } catch {
        // An unreadable wal has no usable defaults; the panel hides the marker.
      }
    });
    return null;
  }

  /** Every wal attribute cached so far (T6.18): the light extraction reads these synchronously. */
  get textureAttributes(): ReadonlyMap<string, { flags: number; contents: number; value: number }> {
    return this.walAttribs;
  }

  /** Toggles one surface or contents bit on the target faces, undoably. */
  toggleSurfaceBit(field: 'flags' | 'contents', bit: number): boolean {
    const faces = this.textureTargets();
    if (faces.length === 0) {
      this.log('info', 'No faces or brushes selected.');
      return false;
    }
    const patch = toggleBitPatch(this.document, faces, field, bit);
    if (!patch) return false;
    this.executeCommand({
      label: field === 'flags' ? 'Surface Flag' : 'Contents Flag',
      run: () => patch,
    });
    return true;
  }

  /** Sets the light value of the target faces, undoably. */
  setSurfaceValue(value: number): boolean {
    if (!Number.isFinite(value)) return false;
    const faces = this.textureTargets();
    if (faces.length === 0) {
      this.log('info', 'No faces or brushes selected.');
      return false;
    }
    const patch = editSurfacePatch(this.document, faces, (tex) => ({
      ...tex,
      value: Math.round(value),
    }));
    if (!patch) return false;
    this.executeCommand({ label: 'Surface Value', run: () => patch });
    return true;
  }

  /** The face targets of the texture tools: picked faces, or whole selected brushes. */
  textureTargets(): FaceRef[] {
    const picked = this.textureTool.faceSelection;
    if (picked.length > 0) {
      return [...picked];
    }
    return allFacesOf(this.document, expandBrushIds(this.document, this.selection));
  }

  get faceSelectionCount(): number {
    return this.textureTool.faceSelection.length;
  }

  /**
   * The texture properties of the active target face for the numeric editor
   * (T3.5): the texture tool's focused face when one exists, otherwise the
   * first target face in stable order. Null when there are no targets.
   */
  textureProperties(): TexturePropertyValues | null {
    const faces = this.textureTargets();
    if (faces.length === 0) return null;
    const focus = this.textureFocus();
    const active =
      focus?.brush && focus.position > 0
        ? { brush: focus.brush, face: focus.faces[focus.position - 1]! }
        : faces[0]!;
    return readTextureProperties(this.document, active);
  }

  /**
   * Live-per-keystroke texture-property editing (T35.2): the numeric inputs
   * apply every valid input immediately. The complete five-value set is
   * copied to every target face — the edited field takes the typed value,
   * the other fields come from the active face's current document state, so
   * a stale invalid intermediate left in another input can never block the
   * edit. Invalid input (non-finite numbers, zero scales) is a silent
   * no-op: while typing, states like `-` or a `0` scale on the way to `0.5`
   * simply do not apply. Continuous editing of one field on the same target
   * set coalesces into a single undo step through the mergeKey.
   */
  /** Steps one texture property by a delta as one undoable command (T5.30). */
  stepTextureProperty(field: keyof TexturePropertyValues, delta: number): boolean {
    const values = this.textureProperties();
    if (!values) return false;
    return this.applyTexturePropertyLive(field, values[field] + delta);
  }

  applyTexturePropertyLive(field: keyof TexturePropertyValues, rawValue: number): boolean {
    if (!Number.isFinite(rawValue)) return false;
    const faces = this.textureTargets();
    if (faces.length === 0) return false;
    const base = this.textureProperties();
    if (!base) return false;
    const values = { ...base, [field]: rawValue };
    const patch = setTexturePropertiesPatch(this.document, faces, values);
    if (!patch) return false;
    const key = `texprops:${field}:${faces
      .map((face) => `${face.brush}/${face.face}`)
      .sort()
      .join(',')}`;
    try {
      this.executeCommand({ label: 'Edit Texture Properties', run: () => patch, mergeKey: key });
    } catch {
      return false;
    }
    return true;
  }

  get currentTextureName(): string {
    return this.currentTexture;
  }

  setCurrentTexture(name: string): void {
    if (!name) return;
    this.currentTexture = name;
    this.emit({ type: 'tool' });
  }

  /**
   * The texture browser's click: sets the current texture and applies it to
   * the targets — the picked faces in the texture tool, or every face of the
   * selected brushes including groups and brush entities. Targets that
   * already carry the texture are skipped, so clicking the active texture
   * again adds no undo step.
   */
  chooseTexture(name: string): void {
    if (!name) return;
    this.currentTexture = name;
    const faces = this.textureTargets().filter((ref) => {
      const node = this.document.nodes.get(ref.brush);
      return node?.kind === 'brush' && node.faces[ref.face]?.tex.name !== name;
    });
    if (faces.length > 0) {
      const patch = applyTexturePatch(this.document, faces, name);
      if (patch) {
        try {
          this.executeCommand({ label: 'Apply Texture', run: () => patch });
        } catch (error) {
          this.log('warning', errorText(error));
        }
      }
    }
    this.emit({ type: 'tool' });
  }

  /** The texture tool's focus navigation state (T1.6), for the Properties row. */
  textureFocus() {
    return resolveFocus(
      this.document,
      this.selection,
      this.textureTool.faceSelection.map((ref) => ({ brush: ref.brush, face: ref.face })),
    );
  }

  /** Steps the texture focus one face forward or back, wrapping around. */
  stepTextureFocus(direction: 1 | -1): void {
    const focus = this.textureFocus();
    if (!focus.brush) {
      return;
    }
    const target = stepFocus(focus, direction);
    this.textureTool.setFaceSelection(target === -1 ? [] : [{ brush: focus.brush, face: target }]);
    this.emit({ type: 'tool' });
  }

  /** The polygons of the texture tool's picked faces, for the renderer highlight. */
  faceHighlightPolygons(): readonly (readonly Vec3[])[] {
    if (this.toolMode !== 'texture') {
      return [];
    }
    const out: (readonly Vec3[])[] = [];
    for (const ref of this.textureTool.faceSelection) {
      const node = this.document.nodes.get(ref.brush);
      if (node?.kind !== 'brush') continue;
      const polygon = analyzeBrush(node).polygons[ref.face];
      if (polygon && polygon.length >= 3) {
        out.push(polygon);
      }
    }
    return out;
  }

  clearFaceSelection(): void {
    this.textureTool.clearFaceSelection();
    this.emit({ type: 'tool' });
  }

  private textureSize(name: string): readonly [number, number] {
    // Fit and justify need real texel dimensions; unloaded textures use the
    // wal default of 64x64 until the renderer has converted them.
    return this.textureDims.get(name) ?? [64, 64];
  }

  private editTextures(label: string, build: (faces: readonly FaceRef[]) => Patch | null): boolean {
    const faces = this.textureTargets();
    if (faces.length === 0) {
      this.log('info', 'No faces or brushes selected.');
      return false;
    }
    const patch = build(faces);
    if (!patch) {
      this.log('warning', 'Texture edit did not apply to the selection.');
      return false;
    }
    this.executeCommand({ label, run: () => patch });
    return true;
  }

  /** Applies the current texture to the selected faces or brushes. */
  applyCurrentTexture(): boolean {
    return this.editTextures('Apply Texture', (faces) =>
      applyTexturePatch(this.document, faces, this.currentTexture),
    );
  }

  /** Arrow-key texture shift: offsets move by the grid step in integer texels. */
  shiftTextures(ds: number, dt: number): boolean {
    return this.editTextures('Shift Texture', (faces) =>
      shiftTexturePatch(this.document, faces, ds, dt),
    );
  }

  rotateTextures(degrees: number): boolean {
    return this.editTextures('Rotate Texture', (faces) =>
      rotateTexturePatch(this.document, faces, degrees),
    );
  }

  fitTextures(): boolean {
    return this.editTextures('Fit Texture', (faces) => {
      const [w, h] = this.textureSize(this.currentTexture);
      return fitTexturePatch(this.document, faces, w, h);
    });
  }

  justifyTextures(edge: JustifyEdge): boolean {
    return this.editTextures('Justify Texture', (faces) => {
      const [w, h] = this.textureSize(this.currentTexture);
      return justifyTexturePatch(this.document, faces, edge, w, h);
    });
  }

  resetTextures(): boolean {
    return this.editTextures('Reset Texture', (faces) => resetTexturePatch(this.document, faces));
  }

  /**
   * Arrow keys with the texture tool active. Plain arrows shift the texture
   * by the grid step in the arrow direction (the texture follows the arrow);
   * Shift+Left/Right rotates by the grid step in degrees.
   */
  textureArrow(key: string, shift: boolean): boolean {
    const grid = this.gridSize;
    if (shift && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      return this.rotateTextures(key === 'ArrowLeft' ? -grid : grid);
    }
    if (shift) return false;
    // A positive shift moves the sampled texel forward, so the texture moves
    // against the offset direction: right/up subtract the grid step.
    if (key === 'ArrowLeft') return this.shiftTextures(grid, 0);
    if (key === 'ArrowRight') return this.shiftTextures(-grid, 0);
    if (key === 'ArrowUp') return this.shiftTextures(0, grid);
    if (key === 'ArrowDown') return this.shiftTextures(0, -grid);
    return false;
  }

  async exportMap(): Promise<boolean> {
    if (!this.saveMapText) return false;
    await this.loadWalAttribs([...this.texturesInUse()]);
    const result = this.exportMapText();
    for (const warning of result.warnings) this.log('warning', warning);
    const name = (this.map?.replace(/\.(map|qle|bsp|joole\.json)$/i, '') ?? 'untitled') + '.map';
    return (await this.saveMapText(name, result.text)) !== false;
  }

  async openProjectText(name: string, text: string): Promise<boolean> {
    try {
      const doc = readProject(text);
      const editorField = (JSON.parse(text) as { editor?: { modEntityDefs?: unknown } }).editor;
      if (Array.isArray(editorField?.modEntityDefs)) {
        this.setModEntityDefs(editorField.modEntityDefs.filter((t) => typeof t === 'string'));
      }
      this.loadCameraBookmarks(
        (editorField as { cameraBookmarks?: unknown } | undefined)?.cameraBookmarks,
      );
      // T5.28: layer definitions ride in the same editor object.
      this.layerRows = parseLayers(editorField as Record<string, unknown> | undefined);
      this.bus.reset(doc);
      this.selectionManager.clear();
      this.selectTool.syncDocument(doc);
      this.textureTool.syncDocument(doc);
      this.map = name;
      this.dirty = false;
      this.recordRecent(name);
      this.emit({ type: 'document' });
      this.log('ok', `Opened project ${name} (${plural(doc.nodes.size, 'node')}).`);
      return true;
    } catch (error) {
      this.log('error', `Project failed to open: ${errorText(error)}`);
      return false;
    }
  }

  /** The indexed textures with their source label, for the texture browser. */
  /** Display label of a VFS source: the source name, plus the pack file. */
  private sourceLabel(source: VfsSource): string {
    const owner = this.gameSources.find((s) => s.id === source.layer);
    const base = owner?.name ?? source.layer;
    return source.kind === 'pack' ? `${base}/${source.packFile}` : base;
  }

  textureList(): readonly { name: string; source: string }[] {
    if (!this.vfs) return [];
    const out: { name: string; source: string }[] = [];
    for (const [name, source] of this.vfs.textureIndex()) {
      out.push({
        name,
        source: this.sourceLabel(source),
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  /** Texture names used by the document's brushes, for the in-use filter. */
  texturesInUse(): ReadonlySet<string> {
    const used = new Set<string>();
    for (const node of this.document.nodes.values()) {
      if (node.kind !== 'brush') continue;
      for (const face of node.faces) used.add(face.tex.name);
    }
    return used;
  }

  /** The renderer's lazy texture loader, over the open VFS, worker and cache. */
  /** The parsed frame-0 wireframe of a model path, once loaded. */
  readonly modelWireframes = new Map<string, Md2Wireframe | null>();
  private readonly modelMeshes = new Map<string, Md2Mesh | null>();

  /** The worldspawn sky environment name, or null when unset (T6.6i). */
  skyName(): string | null {
    const world = this.document.nodes.get(this.document.worldspawn);
    if (!world || world.kind !== 'entity') return null;
    const sky = world.props.find(([key]) => key === 'sky')?.[1]?.trim();
    return sky ? sky : null;
  }

  /**
   * Loads an md2 model through the virtual filesystem and parses its frame-0
   * wireframe. null entries mark failed lookups so they are not retried.
   */
  async loadModel(path: string): Promise<Md2Wireframe | null> {
    if (this.modelWireframes.has(path)) return this.modelWireframes.get(path) ?? null;
    if (!this.vfs) return null;
    const hit = this.vfs.find(path);
    if (!hit) {
      this.modelWireframes.set(path, null);
      return null;
    }
    try {
      const bytes = await hit.read();
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const wire = parseMd2(buffer);
      this.modelWireframes.set(path, wire);
      try {
        this.modelMeshes.set(path, parseMd2Mesh(buffer));
      } catch {
        this.modelMeshes.set(path, null);
      }
      return wire;
    } catch {
      this.modelWireframes.set(path, null);
      return null;
    }
  }

  /** The textured mesh of a class model, triggering the lazy load (T5.42). */
  entityModelMesh(node: { readonly kind: string; readonly props?: [string, string][] }): {
    mesh: Md2Mesh;
    skin: string;
  } | null {
    const classname = node.props?.find(([k]) => k === 'classname')?.[1];
    if (!classname) return null;
    const model = CLASS_MODELS[classname];
    if (!model) return null;
    const mesh = this.modelMeshes.get(model);
    if (!mesh) {
      void this.loadModel(model).then((loaded) => {
        if (loaded) this.emit({ type: 'document' });
      });
      return null;
    }
    // Models without an embedded skin use the conventional skin.pcx of their
    // own directory, the layout of the retail monster models (T6.6i).
    const dir = model.slice(0, model.lastIndexOf('/'));
    return { mesh, skin: mesh.skins[0] || `${dir}/skin.pcx` };
  }

  /**
   * The entity-local visible bounds of a point entity (T3.1): the md2
   * wireframe bounds when the model is loaded, otherwise the definition
   * bounding box, otherwise the symmetric 8-unit fallback. Picking, framing,
   * marquee selection and the renderer's fallback box all share this helper,
   * so the hit volume always matches the visible representation. Triggering
   * the lazy model load mirrors entityWireframe.
   */
  entityVisualBounds(node: { readonly kind: string; readonly props?: [string, string][] }): Aabb {
    const classname = node.props?.find(([k]) => k === 'classname')?.[1];
    if (classname) {
      const model = CLASS_MODELS[classname];
      if (model) {
        const wire = this.modelWireframes.get(model);
        if (wire) {
          return {
            min: [...wire.bounds.min] as Vec3,
            max: [...wire.bounds.max] as Vec3,
          };
        }
        if (wire === undefined) {
          void this.loadModel(model).then((loaded) => {
            if (loaded) this.emit({ type: 'document' });
          });
        }
      }
      const def = this.entityDefsValue.find((d) => d.className === classname);
      if (def && def.bbox !== 'brush') {
        return { min: [...def.bbox.mins] as Vec3, max: [...def.bbox.maxs] as Vec3 };
      }
    }
    return { min: [-8, -8, -8], max: [8, 8, 8] };
  }

  /** The wireframe edges of a point entity's model, when one is loaded. */
  entityWireframe(node: {
    readonly kind: string;
    readonly props?: [string, string][];
  }):
    | readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[]
    | null {
    const classname = node.props?.find(([k]) => k === 'classname')?.[1];
    if (!classname) return null;
    const model = CLASS_MODELS[classname];
    if (!model) return null;
    const wire = this.modelWireframes.get(model);
    if (!wire) {
      // Trigger the asynchronous load; the caller re-asks when it arrives.
      void this.loadModel(model).then((loaded) => {
        if (loaded) this.emit({ type: 'document' });
      });
      return null;
    }
    return wire.edges;
  }

  /** A cheap pre-write summary for the export dialog (T4.11). */
  resourceSummary(): { textures: number; sounds: number; sky: boolean; bspBytes: number | null } {
    let sounds = 0;
    for (const node of this.document.nodes.values()) {
      if (node.kind !== 'entity') {
        continue;
      }
      if (
        node.props.find(([k]) => k === 'classname')?.[1] === 'target_speaker' &&
        node.props.find(([k]) => k === 'noise')?.[1]
      ) {
        sounds++;
      }
    }
    let sky = false;
    for (const node of this.document.nodes.values()) {
      if (node.kind !== 'entity') {
        continue;
      }
      if (
        node.props.find(([k]) => k === 'classname')?.[1] === 'worldspawn' &&
        node.props.find(([k]) => k === 'sky')?.[1]?.trim()
      ) {
        sky = true;
        break;
      }
    }
    return {
      textures: this.texturesInUse().size,
      sounds,
      sky,
      bspBytes: this.lastCompiledBsp ? this.lastCompiledBsp.bytes.byteLength : null,
    };
  }

  /**
   * Exports the resources the document uses as one ZIP (T4.10). By
   * default only custom resources are written: anything resolving from a
   * stock source is skipped, unless includeStock overrides it (D5).
   */
  async exportResources(options: {
    includeStock: boolean;
    includeBsp: boolean;
    format?: 'zip' | 'pak';
  }): Promise<boolean> {
    if (!this.vfs) {
      this.log('error', 'No game data is open.');
      return false;
    }
    const format = options.format ?? 'zip';
    if (format === 'zip' && !this.deflate) {
      this.log('error', 'ZIP compression is unavailable.');
      return false;
    }
    // Resolve the animation chains of the used textures at export time,
    // reading wal headers directly rather than trusting the lazy cache.
    const animNext = new Map<string, string>();
    const used = this.texturesInUse();
    for (const name of used) {
      const hit = this.vfs.find(`textures/${name}.wal`);
      if (!hit) {
        continue;
      }
      try {
        const header = readWalHeader(new Uint8Array(await hit.read()));
        if (header.animname && header.animname !== name) {
          animNext.set(name, header.animname);
        }
      } catch {
        // unreadable wal: no chain
      }
    }
    let sky: string | null = null;
    for (const node of this.document.nodes.values()) {
      if (node.kind !== 'entity') {
        continue;
      }
      const cls = node.props.find(([k]) => k === 'classname')?.[1];
      if (cls === 'worldspawn') {
        sky = node.props.find(([k]) => k === 'sky')?.[1]?.trim() || null;
        break;
      }
    }
    const noises: string[] = [];
    for (const node of this.document.nodes.values()) {
      if (node.kind !== 'entity') {
        continue;
      }
      const cls = node.props.find(([k]) => k === 'classname')?.[1];
      if (cls !== 'target_speaker') {
        continue;
      }
      const noise = node.props.find(([k]) => k === 'noise')?.[1];
      if (noise) {
        noises.push(noise);
      }
    }
    const bspPath =
      options.includeBsp && this.lastCompiledBsp ? `maps/${this.lastCompiledBsp.name}` : null;
    const paths = collectResourcePaths({
      textures: used,
      animNext,
      sky,
      noises,
      bspPath,
    });

    const entries: { path: string; data: Uint8Array }[] = [];
    const skipped: string[] = [];
    const missing: string[] = [];
    for (const path of paths) {
      if (bspPath && path === bspPath) {
        entries.push({ path, data: this.lastCompiledBsp!.bytes });
        continue;
      }
      const hit = this.vfs.find(path);
      if (!hit) {
        missing.push(path);
        continue;
      }
      const owner = this.gameSources.find((src) => src.id === hit.source.layer);
      if (!options.includeStock && owner && isStockSource(owner)) {
        skipped.push(path);
        continue;
      }
      entries.push({ path, data: new Uint8Array(await hit.read()) });
    }
    if (entries.length === 0) {
      this.log('warning', 'Nothing to export: no custom resources resolved.');
      return false;
    }
    // T5.36: the pak format is uncompressed, the zip stays the default (D6).
    const archive =
      format === 'pak'
        ? writePak(entries.map((entry) => ({ name: entry.path, bytes: entry.data })))
        : await writeZip(entries, this.deflate!);
    const mapBase = (this.map ?? 'map').replace(/\.(map|bsp|qle|joole\.json)$/i, '');
    const fileName = `${mapBase}-resources.${format}`;
    const saved = this.saveBinaryFile ? await this.saveBinaryFile(fileName, archive) : false;
    if (!saved) {
      return false;
    }
    this.log(
      'ok',
      `Exported ${plural(entries.length, 'resource')} to ${fileName}` +
        (skipped.length > 0 ? `, skipped ${skipped.length} stock` : '') +
        (missing.length > 0 ? `, ${missing.length} missing` : '') +
        '.',
    );
    for (const path of missing) {
      this.log('warning', `Missing resource: ${path}`);
    }
    return true;
  }

  /** Loads a pcx or tga image through the VFS and the texture worker (T6.6i). */
  private async loadImageTexture(path: string): Promise<ConvertedTexture | null> {
    if (!this.vfs) return null;
    const hit = this.vfs.find(path);
    if (!hit) return null;
    try {
      const bytes = await hit.read();
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const format = path.toLowerCase().endsWith('.tga') ? 'tga' : 'pcx';
      if (!this.textureClient.decode) return null;
      const converted = await this.textureClient.decode(buffer, format);
      this.textureDims.set(path, [converted.width, converted.height]);
      return converted;
    } catch {
      return null;
    }
  }

  async loadTexture(name: string): Promise<ConvertedTexture | null> {
    if (!this.vfs || !this.palette) {
      return null;
    }
    // T6.6i: model skins and sky faces are image files at full game paths,
    // decoded by the texture worker instead of the .wal pipeline.
    if (/\.(pcx|tga)$/i.test(name)) {
      return this.loadImageTexture(name);
    }
    const path = `textures/${name}.wal`;
    const hit = this.vfs.find(path);
    if (!hit) {
      return null;
    }
    const source =
      hit.source.kind === 'pack'
        ? `${hit.source.layer}/${hit.source.packFile}`
        : `${hit.source.layer}/loose`;
    const salt = this.sourceSalts.get(hit.source.layer) ?? '';
    const key = `${source}:${salt}:${path}:${hit.size}`;
    const cached = await this.textureCache?.get(key);
    if (cached) {
      this.textureDims.set(name, [cached.width, cached.height]);
      return cached;
    }
    const wal = await hit.read();
    const converted = await this.textureClient.convert(copyBuffer(wal), copyBuffer(this.palette));
    this.textureDims.set(name, [converted.width, converted.height]);
    if (this.textureCache) {
      void this.textureCache.put(key, converted).catch(() => {
        // A cache write failure only means the next open converts the texture again.
      });
    }
    return converted;
  }

  private emit(event: EditorEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
