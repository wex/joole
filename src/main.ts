import '@ui/fonts.css';
import type { ByteSource, Vec3 } from '@core/types/index';
import '../docs/design-system/tokens.css';
import '@ui/global.css';
import { nanoid } from 'nanoid';
import { EditorApp } from '@app/index';
import { sanitizeEntityColor } from '@app/entityColors';
import { parseSettings, updateSettings } from '@app/settings';
import { parseRegistry, serializeRegistry, type SourceRegistry } from '@app/sourceRegistry';
import { planLinkedRestore } from '@app/linkedRestore';
import { openBlobStore } from '@platform/blobStores';
import {
  copySourceToStore,
  deleteSourceFromStore,
  readSourceFromStore,
} from '@platform/sourceCache';
import { createSource, sourceFingerprint, type GameSource } from '@app/gameSources';
import {
  baseq2Content,
  blobByteSource,
  browserDeflate,
  browserInflate,
  collectFromHandle,
  deleteLegacyGameDirectoryHandle,
  deleteSourceHandle,
  hasDirectoryPicker,
  hasFilePicker,
  loadLegacyGameDirectoryHandle,
  loadSourceHandle,
  pickDirectory,
  pickGameDirectory,
  pickPakFiles,
  queryReadPermission,
  requestReadPermission,
  saveSourceHandle,
  TextureCache,
  TextureClient,
  CompileClient,
  PrefabStore,
  ProjectStore,
} from '@platform/index';
import { bootDone, bootFailure, bootStatus } from '@platform/bootScreen';
import { Renderer } from '@render/index';
import { mountEditorShell } from '@ui/index';

document.documentElement.dataset.theme = 'dark';

const rootElement = document.querySelector<HTMLDivElement>('#app');
if (!rootElement) {
  throw new Error('missing #app element');
}
const root: HTMLElement = rootElement;

declare global {
  interface Window {
    joole?: {
      whenIdle: () => Promise<void>;
      stats: () => ReturnType<Renderer['stats']>;
      selection: () => string[];
      autosave: () => Promise<boolean>;
      camera: (view: '3d' | 'top' | 'front' | 'side') => ReturnType<Renderer['getCamera']>;
      viewRects: () => Record<string, { x: number; y: number; width: number; height: number }>;
      project: () => string;
      leakPath: () => readonly (readonly number[])[] | null;
      texture: (name?: string) => string;
      faces: () => number;
      faceHighlight: () => number;
      handles: () => { point: number[]; state: number }[];
    };
  }
}

async function boot(): Promise<void> {
  bootStatus('Opening local storage…');

  const textureCache = await TextureCache.openLocal().catch(() => null);
  const projectStore = await ProjectStore.openLocal().catch(() => null);
  const prefabStore = await PrefabStore.openLocal().catch(() => null);
  let settings = parseSettings(await projectStore?.loadSettings());
  // Settings writes are debounced and merge into the stored object, so one
  // change never overwrites the rest (T1.12).
  let settingsSaveTimer: ReturnType<typeof setTimeout> | null = null;
  function queueSettingsSave(partial: Record<string, unknown>): void {
    settings = updateSettings(settings, partial);
    if (settingsSaveTimer !== null) clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(() => {
      settingsSaveTimer = null;
      void projectStore?.saveSettings({ ...settings });
    }, 500);
  }
  const textureClient = new TextureClient();

  async function pickMapFile(): Promise<File | null> {
    if (!('showOpenFilePicker' in window)) {
      return null;
    }
    try {
      const handles = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Quake maps',
            accept: {
              'text/plain': ['.map', '.qle', '.json'],
              'application/octet-stream': ['.bsp'],
            },
          },
        ],
      });
      if (!handles[0]) {
        return null;
      }
      const file = await handles[0].getFile();
      // Retain the handle so the Recent Files menu can reopen the file
      // without a picker (T5.4).
      void saveSourceHandle(`recent-file:${file.name}`, handles[0]);
      return file;
    } catch {
      return null;
    }
  }

  function downloadText(name: string, text: string): boolean {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  async function saveTextFile(name: string, text: string): Promise<string | false> {
    const picker = (
      window as unknown as {
        showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
      }
    ).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({ suggestedName: name });
        const writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        return handle.name;
      } catch {
        return false;
      }
    }
    return (await downloadText(name, text)) ? name : false;
  }

  async function saveBinaryFile(name: string, data: Uint8Array): Promise<boolean> {
    const picker = (
      window as unknown as {
        showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
      }
    ).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({ suggestedName: name });
        const writable = await handle.createWritable();
        await writable.write(data.slice(0));
        await writable.close();
        return true;
      } catch {
        return false;
      }
    }
    // Fallback for browsers without the picker: a download of the bytes.
    const blob = new Blob([data.slice(0).buffer as ArrayBuffer], {
      type: 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }

  const app = new EditorApp({
    inflate: browserInflate,
    deflate: browserDeflate,
    textureClient,
    textureCache,
    pickGameEntries: hasDirectoryPicker()
      ? async () => {
          const handle = await pickGameDirectory();
          if (!handle) {
            return null;
          }
          const entries = await collectFromHandle(handle);
          return { entries, label: handle.name };
        }
      : undefined,
    pickMapFile: 'showOpenFilePicker' in window ? pickMapFile : undefined,
    clipboard: navigator.clipboard,
    saveProjectText: saveTextFile,
    saveRecentFiles: (names) =>
      projectStore ? projectStore.saveRecentFiles(names) : Promise.resolve(),
    loadRecentFileHandle: (name) => loadSourceHandle(`recent-file:${name}`),
    deleteRecentFileHandle: (name) => deleteSourceHandle(`recent-file:${name}`),
    initialRecentFiles: projectStore ? await projectStore.loadRecentFiles() : [],
    saveMapText: saveTextFile,
    autosaveStore: projectStore ?? undefined,
    saveSourceHandle,
    deleteSourceHandle,
    reconnectGameData: () => reconnectGameData(),
    cacheSourceCopy: (source) => void cacheSource(source),
    cacheSourceDrop: (id) => void dropCachedSource(id),
    refreshSource: async (id) => {
      const entries = parseRegistry(localStorage.getItem(REGISTRY_KEY) ?? '').sources;
      const entry = entries.find((e) => e.id === id);
      if (!entry) {
        return;
      }
      try {
        const source = await openLinkedEntry(entry);
        if (source !== 'prompt' && source !== 'missing') {
          await app.replaceSourceContent(id, {
            loose: new Map(source.loose),
            packs: new Map(source.packs),
          });
          app.log('ok', `${entry.name} refreshed.`);
        } else {
          app.log('warning', `${entry.name}: not available for refresh.`);
        }
      } catch {
        app.log('error', `${entry.name}: refresh failed.`);
      }
    },
    clearCachedGameData: async () => {
      for (const controller of copyControllers.values()) {
        controller.abort();
      }
      const store = await blobStorePromise;
      if (store) {
        for (const key of await store.keys()) {
          await store.delete(key);
        }
      }
      app.log('ok', 'Cached game data cleared.');
    },
    pickPakSelections: hasFilePicker() ? pickPakFiles : undefined,
    pickDirectorySelection: hasDirectoryPicker()
      ? async () => {
          const handle = await pickDirectory();
          if (!handle) {
            return null;
          }
          const entries = await collectFromHandle(handle);
          return { entries, label: handle.name, handle };
        }
      : undefined,
  });

  const blobStorePromise = openBlobStore().catch(() => null);
  const copyControllers = new Map<string, AbortController>();
  let persistRequested = false;

  /**
   * Copies a cached source into local storage (T4.7): asks first with the
   * size and the remaining quota (owner decision D2), refuses clearly when
   * the quota cannot hold it, and triggers the persist request once.
   */
  async function cacheSource(source: GameSource): Promise<void> {
    const store = await blobStorePromise;
    if (!store) {
      app.log(
        'warning',
        `${source.name}: browser storage is unavailable; the source is session-only.`,
      );
      return;
    }
    let total = 0;
    for (const bytes of source.packs.values()) total += bytes.size;
    for (const bytes of source.loose.values()) total += bytes.size;
    const estimate = await navigator.storage.estimate?.().catch(() => undefined);
    const free =
      estimate?.quota !== undefined && estimate?.usage !== undefined
        ? estimate.quota - estimate.usage
        : undefined;
    const mib = (n: number) => `${Math.round(n / 1024 / 1024)} MiB`;
    const question =
      free !== undefined
        ? `Copy ${mib(total)} of game data (${source.name}) into browser storage? ${mib(free)} free.`
        : `Copy ${mib(total)} of game data (${source.name}) into browser storage?`;
    if (!window.confirm(question)) {
      app.log('info', `${source.name}: not cached; the source is session-only.`);
      return;
    }
    if (free !== undefined && total > free) {
      app.log(
        'error',
        `${source.name}: ${mib(total)} does not fit into the ${mib(free)} of free storage.`,
      );
      return;
    }
    if (!persistRequested) {
      persistRequested = true;
      void navigator.storage.persist?.().catch(() => undefined);
    }
    const controller = new AbortController();
    copyControllers.set(source.id, controller);
    app.log('info', `Caching ${source.name} (${mib(total)})…`);
    try {
      await copySourceToStore(source, store, undefined, controller.signal);
      app.log('ok', `${source.name} is cached and will reload at start-up.`);
      persistRegistry();
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') {
        app.log('info', `${source.name}: caching cancelled.`);
      } else {
        app.log('error', `${source.name}: caching failed; the source is session-only.`);
      }
    } finally {
      copyControllers.delete(source.id);
    }
  }

  async function dropCachedSource(id: string): Promise<void> {
    copyControllers.get(id)?.abort();
    const store = await blobStorePromise;
    if (store) {
      await deleteSourceFromStore(id, store).catch(() => undefined);
    }
  }

  /** Start-up restore for cached sources (T4.7): bytes come back with no prompt. */
  async function restoreCachedSources(): Promise<GameSource[]> {
    const store = await blobStorePromise;
    if (!store) {
      return [];
    }
    const entries = parseRegistry(localStorage.getItem(REGISTRY_KEY) ?? '').sources;
    const restored: GameSource[] = [];
    for (const entry of entries) {
      if (entry.mode !== 'cached') {
        continue;
      }
      try {
        const content = await readSourceFromStore(entry.id, store);
        if (!content) {
          continue;
        }
        restored.push({
          ...createSource({
            kind: entry.kind,
            name: entry.name,
            loose: content.loose,
            packs: content.packs,
            mode: 'cached',
            mount: entry.mount,
            enabled: entry.enabled,
          }),
          id: entry.id,
        });
      } catch {
        // an unreadable copy never blocks start-up
      }
    }
    return restored;
  }

  /**
   * Opens one linked registry entry from its stored handle (T4.6): collects
   * the bytes and builds the live source with the registry id preserved.
   */
  async function openLinkedEntry(entry: {
    id: string;
    kind: string;
    name: string;
    mount: string;
    enabled: boolean;
  }): Promise<GameSource | 'prompt' | 'missing'> {
    const handle = await loadSourceHandle(entry.id);
    if (!handle) {
      return 'missing';
    }
    const permission = await queryReadPermission(handle);
    if (permission !== 'granted') {
      return permission === 'prompt' ? 'prompt' : 'missing';
    }
    if (handle.kind === 'file') {
      const file = await (handle as FileSystemFileHandle).getFile();
      const source = {
        ...createSource({
          kind: 'pack' as const,
          name: entry.name,
          loose: new Map(),
          packs: new Map([[entry.name.toLowerCase(), blobByteSource(file)]]),
          mode: 'linked' as const,
          mount: entry.mount,
          enabled: entry.enabled,
        }),
        id: entry.id,
      };
      return source;
    }
    const entries = await collectFromHandle(handle as FileSystemDirectoryHandle);
    if (entry.kind === 'game-folder') {
      const content = baseq2Content(entries);
      return {
        ...createSource({
          kind: 'game-folder' as const,
          name: entry.name,
          loose: content.loose,
          packs: content.packs,
          mode: 'linked' as const,
          enabled: entry.enabled,
        }),
        id: entry.id,
      };
    }
    // directory source: handle paths are already relative to the root
    const loose = new Map<string, ByteSource>();
    for (const item of entries) {
      loose.set(item.path.toLowerCase(), item.source);
    }
    return {
      ...createSource({
        kind: 'directory' as const,
        name: entry.name,
        loose,
        packs: new Map(),
        mode: 'linked' as const,
        mount: entry.mount,
        enabled: entry.enabled,
      }),
      id: entry.id,
    };
  }

  /**
   * Start-up restore for linked sources (T4.6): granted handles open
   * silently, prompt-state entries stay ghosts until the Reconnect click.
   */
  async function restoreLinkedSources(): Promise<GameSource[]> {
    const entries = parseRegistry(localStorage.getItem(REGISTRY_KEY) ?? '').sources;
    const states = new Map<string, 'granted' | 'prompt' | 'denied' | 'missing'>();
    for (const entry of entries) {
      if (entry.mode !== 'linked') {
        continue;
      }
      try {
        const handle = await loadSourceHandle(entry.id);
        states.set(entry.id, handle ? await queryReadPermission(handle) : 'missing');
      } catch {
        states.set(entry.id, 'missing');
      }
    }
    const plan = planLinkedRestore(entries, (id) => states.get(id) ?? 'missing');
    for (const id of plan.unavailable) {
      const entry = entries.find((e) => e.id === id);
      if (entry) {
        app.log(
          'warning',
          `${entry.name} is not available; open File → Game Data… to remove or re-add it.`,
        );
      }
    }
    const restored: GameSource[] = [];
    for (const id of plan.openNow) {
      const entry = entries.find((e) => e.id === id)!;
      try {
        const source = await openLinkedEntry(entry);
        if (source !== 'prompt' && source !== 'missing') {
          restored.push(source);
          if (sourceFingerprint(source) !== entry.fingerprint && entry.fingerprint !== '') {
            app.log('info', `${entry.name} changed on disk; re-indexed.`);
          }
        }
      } catch {
        // An unreadable source never blocks start-up.
      }
    }
    if (plan.needReconnect.length > 0) {
      app.log(
        'warning',
        'Some game data sources need permission again: open File → Game Data… and press Reconnect.',
      );
    }
    return restored;
  }

  // Reconnect: one click requests permission for every pending linked source.
  async function reconnectGameData(): Promise<void> {
    const entries = parseRegistry(localStorage.getItem(REGISTRY_KEY) ?? '').sources;
    const restored: GameSource[] = [];
    for (const entry of entries) {
      if (entry.mode !== 'linked') {
        continue;
      }
      try {
        const handle = await loadSourceHandle(entry.id);
        if (!handle) {
          continue;
        }
        if (!(await requestReadPermission(handle))) {
          continue;
        }
        const source = await openLinkedEntry(entry);
        if (source !== 'prompt' && source !== 'missing') {
          restored.push(source);
        }
      } catch {
        // keep the others going
      }
    }
    if (restored.length > 0) {
      await app.addRestoredSources(restored);
    }
  }

  const REGISTRY_KEY = 'joole.game-data-sources';

  function persistRegistry(): void {
    const entries = [...app.sourceRegistryEntries(), ...app.registryGhosts()];
    try {
      localStorage.setItem(
        REGISTRY_KEY,
        serializeRegistry({ version: 1, sources: entries } as SourceRegistry),
      );
    } catch {
      // Storage may be full or blocked; the list simply does not persist.
    }
  }

  /**
   * Loads the persisted registry and migrates the legacy single game-folder
   * handle to a per-source entry (T4.5).
   */
  async function restoreGameDataRegistry(): Promise<void> {
    let entries = parseRegistry(localStorage.getItem(REGISTRY_KEY) ?? '').sources;
    try {
      const legacy = await loadLegacyGameDirectoryHandle();
      if (legacy) {
        if (!entries.some((e) => e.kind === 'game-folder')) {
          const id = nanoid(10);
          await saveSourceHandle(id, legacy);
          entries = [
            {
              id,
              kind: 'game-folder',
              name: legacy.name,
              mode: 'linked',
              enabled: true,
              mount: '',
              fingerprint: '',
            },
            ...entries,
          ];
        }
        await deleteLegacyGameDirectoryHandle();
      }
    } catch {
      // IndexedDB may be unavailable; the registry still lists the names.
    }
    if (entries.length > 0) {
      app.restoreRegistryEntries(entries);
    }
  }
  if (prefabStore) app.setPrefabStore(prefabStore);

  // The compile pipeline: every tool runs in a fresh worker through the
  // client; stdout streams into the editor log line by line.
  const compileClient = new CompileClient();
  app.compileRunner = async (step) => {
    const result = await compileClient.run({
      tool: step.tool,
      args: step.args,
      files: step.files,
      outputs: step.outputs,
      onLog: (_stream, text) => app.log('info', text),
    });
    return { files: result.files, output: result.output };
  };
  app.saveBinaryFile = saveBinaryFile;
  app.cancelCompileWorker = () => compileClient.cancel();

  const canvas = document.createElement('canvas');
  const renderer = new Renderer(canvas, {
    entityColorOf: (node) => {
      if (node.kind !== 'entity') return null;
      const cls = node.props.find(([k]) => k === 'classname')?.[1];
      const def = cls ? app.entityDefs().find((d) => d.className === cls) : undefined;
      // Red-range class colours are rotated out of the red hue range for
      // display (T3.2): red is reserved for selection.
      return def ? sanitizeEntityColor(def.color) : null;
    },
    entityWireframeOf: (node) => app.entityWireframe(node),
    entityLocalBoundsOf: (node) => app.entityVisualBounds(node),

    colorSource: document.documentElement,
    loadTexture: (name) => app.loadTexture(name),
  });
  bootStatus('Restoring game data…');
  await restoreGameDataRegistry();
  // Restore in registry order across both modes, then open in one batch.
  const restoredById = new Map<string, GameSource>();
  for (const source of await restoreCachedSources()) {
    restoredById.set(source.id, source);
  }
  for (const source of await restoreLinkedSources()) {
    restoredById.set(source.id, source);
  }
  const registryOrder = parseRegistry(localStorage.getItem(REGISTRY_KEY) ?? '').sources;
  const merged = registryOrder
    .map((entry) => restoredById.get(entry.id))
    .filter((source): source is GameSource => source !== undefined);
  if (merged.length > 0) {
    await app.addRestoredSources(merged);
  }
  bootStatus('Restoring the last session…');
  const storedAutosave = await projectStore?.loadAutosave();
  if (storedAutosave?.dirty && storedAutosave.project) app.offerRecovery(storedAutosave.project);
  setInterval(() => void app.autosave(), 30000);
  window.addEventListener('pagehide', () => void app.autosave());
  renderer.setDocument(app.document);
  updateTargetLinks();
  document.documentElement.dataset.theme = settings.theme;
  app.setCsgGrouping(settings.groupCsgResults);
  app.setHandleSize(settings.handleSize);
  if (typeof settings.rotationSnap === 'number') app.rotationSnapDegrees = settings.rotationSnap;
  if (typeof settings.undoLevels === 'number') app.setUndoLevels(settings.undoLevels);
  app.snapEnabled = settings.snapEnabled;
  app.setSnapSize(settings.snapSize);
  renderer.setGridOptions(settings.gridVisible, settings.gridMajorEvery);
  if (settings.scopeHideOutside) renderer.setScopeHidden(true);
  renderer.setDetailTint(settings.detailTint);
  if (typeof settings.renderStyle === 'string')
    renderer.setMode3d(settings.renderStyle as 'wireframe' | 'flat' | 'textured');
  renderer.setHandleSize(settings.handleSize);
  if (typeof settings?.gridSize === 'number') app.setGridSize(settings.gridSize);
  renderer.setGridSize(app.gridSize);
  if (typeof settings.showEntities === 'boolean') renderer.setShowEntities(settings.showEntities);

  /** Recomputes the target–targetname link lines after document changes. */
  function updateTargetLinks(): void {
    const segments: (readonly [[number, number, number], [number, number, number]])[] = [];
    for (const [from, to] of app.targetLinks()) {
      const a = app.document.nodes.get(from);
      const b = app.document.nodes.get(to);
      if (a?.kind !== 'entity' || b?.kind !== 'entity') continue;
      const pa = a.props
        .find(([k]) => k === 'origin')?.[1]
        ?.split(/\s+/)
        .map(Number);
      const pb = b.props
        .find(([k]) => k === 'origin')?.[1]
        ?.split(/\s+/)
        .map(Number);
      if (!pa || !pb || pa.length !== 3 || pb.length !== 3) continue;
      segments.push([
        [pa[0]!, pa[1]!, pa[2]!],
        [pb[0]!, pb[1]!, pb[2]!],
      ]);
      // T5.40: arrowhead barbs at the target end, sized against the link.
      const dx = pb[0]! - pa[0]!;
      const dy = pb[1]! - pa[1]!;
      const dz = pb[2]! - pa[2]!;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1) {
        const ux = dx / len;
        const uy = dy / len;
        const uz = dz / len;
        const barbLen = Math.min(12, len / 4);
        // Two barbs spread in the plane perpendicular-ish to the link: pick
        // the axis least aligned with the direction for the spread.
        const ax = Math.abs(ux) < 0.9 ? 0 : 1;
        for (const sign of [1, -1]) {
          const tip: [number, number, number] = [pb[0]!, pb[1]!, pb[2]!];
          const end: [number, number, number] = [
            pb[0]! - ux * barbLen,
            pb[1]! - uy * barbLen,
            pb[2]! - uz * barbLen,
          ];
          end[ax]! += sign * barbLen * 0.5;
          segments.push([tip, end]);
        }
      }
    }
    // T5.41: radius circles and spotlight cones for the selected lights.
    const circle = (cx: number, cy: number, cz: number, radius: number, axis: 0 | 1 | 2): void => {
      const steps = 24;
      for (let i = 0; i < steps; i++) {
        const a0 = (i / steps) * Math.PI * 2;
        const a1 = ((i + 1) / steps) * Math.PI * 2;
        const p0: [number, number, number] = [cx, cy, cz];
        const p1: [number, number, number] = [cx, cy, cz];
        const u = axis === 0 ? 1 : 0;
        const v = axis === 2 ? 1 : 2;
        p0[u]! += Math.cos(a0) * radius;
        p0[v]! += Math.sin(a0) * radius;
        p1[u]! += Math.cos(a1) * radius;
        p1[v]! += Math.sin(a1) * radius;
        segments.push([p0, p1]);
      }
    };
    for (const id of app.selection) {
      const node = app.document.nodes.get(id);
      if (node?.kind !== 'entity') continue;
      const classname = node.props.find(([k]) => k === 'classname')?.[1] ?? '';
      if (!classname.startsWith('light')) continue;
      const origin = node.props
        .find(([k]) => k === 'origin')?.[1]
        ?.split(/\s+/)
        .map(Number);
      if (!origin || origin.length !== 3) continue;
      const radius = Number(node.props.find(([k]) => k === 'light')?.[1] ?? '300') || 300;
      for (const axis of [0, 1, 2] as const) {
        circle(origin[0]!, origin[1]!, origin[2]!, radius, axis);
      }
      // Spotlights: a cone toward the target, half-angle from the _cone key.
      const target = node.props.find(([k]) => k === 'target')?.[1];
      if (target) {
        for (const candidate of app.document.nodes.values()) {
          if (candidate.kind !== 'entity') continue;
          if (candidate.props.find(([k]) => k === 'targetname')?.[1] !== target) continue;
          const to = candidate.props
            .find(([k]) => k === 'origin')?.[1]
            ?.split(/\s+/)
            .map(Number);
          if (!to || to.length !== 3) continue;
          segments.push([
            [origin[0]!, origin[1]!, origin[2]!],
            [to[0]!, to[1]!, to[2]!],
          ]);
          const cone = Number(node.props.find(([k]) => k === '_cone')?.[1] ?? '10') || 10;
          const len = Math.hypot(to[0]! - origin[0]!, to[1]! - origin[1]!, to[2]! - origin[2]!);
          if (len > 1) {
            const spread = Math.tan((cone / 180) * Math.PI) * len;
            circle(to[0]!, to[1]!, to[2]!, spread, 2);
          }
          break;
        }
      }
    }
    renderer.setTargetLinks(segments);
  }

  // The renderer is subscribed before the UI, so the UI's document event can
  // frame cameras after the geometry cache has been updated.
  app.subscribe((event) => {
    if (event.type === 'game') {
      persistRegistry();
    }
    if (event.type === 'selection') {
      updateTargetLinks();
    }
    if (event.type === 'document') {
      if (event.patch) {
        renderer.applyPatch(app.document, event.patch);
        updateTargetLinks();
      } else {
        renderer.setDocument(app.document);
      }
      renderer.setScope(app.scope);
      const overlay = app.groupOverlay();
      renderer.setGroupOverlay(overlay.segments, overlay.hover);
      // The leak path appears automatically once a compile finds a leak.
      if (app.leakPath && app.leakPath.length > 1) {
        const segments: [Vec3, Vec3][] = [];
        for (let i = 0; i + 1 < app.leakPath.length; i++) {
          segments.push([
            app.leakPath[i]! as [number, number, number],
            app.leakPath[i + 1]! as [number, number, number],
          ]);
        }
        renderer.setLeakPath(segments);
      } else {
        renderer.setLeakPath([]);
      }
      const portalSegments: [Vec3, Vec3][] = [];
      if (app.portalsVisible) {
        for (const polygon of app.portalPolygons) {
          for (let i = 0; i < polygon.length; i++) {
            portalSegments.push([polygon[i]!, polygon[(i + 1) % polygon.length]!]);
          }
        }
      }
      renderer.setPortalLines(portalSegments);
      renderer.setFaceHighlight(app.faceHighlightPolygons());
    } else if (event.type === 'selection') {
      renderer.setSelection(app.selection);
      const overlay = app.groupOverlay();
      renderer.setGroupOverlay(overlay.segments, overlay.hover);
    } else if (event.type === 'tool') {
      renderer.setFaceHighlight(app.faceHighlightPolygons());
      const overlay = app.groupOverlay();
      renderer.setGroupOverlay(overlay.segments, overlay.hover);
    } else if (event.type === 'game') {
      renderer.reloadTextures();
    } else if (event.type === 'grid') {
      renderer.setGridSize(app.gridSize);
      queueSettingsSave({ gridSize: app.gridSize });
    }
  });

  window.joole = {
    whenIdle: () => renderer.whenIdle(),
    stats: () => renderer.stats(),
    selection: () => [...app.selection],
    autosave: () => app.autosave(),
    camera: (view) => renderer.getCamera(view),
    // The renderer's rectangles are backing-store pixels, but every consumer
    // here feeds them to mouse input, which is in CSS pixels — at a backing
    // ratio other than 1 the raw rectangles misplace every click.
    viewRects: () => {
      const ratio = renderer.backingRatio();
      return Object.fromEntries(
        [...renderer.viewRects()].map(([view, rect]) => [
          view,
          {
            x: rect.x / ratio,
            y: rect.y / ratio,
            width: rect.width / ratio,
            height: rect.height / ratio,
          },
        ]),
      );
    },
    project: () => app.projectText(),
    leakPath: () => app.leakPath,
    texture: (name?: string) => {
      if (name) app.setCurrentTexture(name);
      return app.currentTextureName;
    },
    faces: () => app.faceSelectionCount,
    faceHighlight: () => app.faceHighlightPolygons().length,
    handles: () => renderer.handleDots().map((h) => ({ point: [...h.point], state: h.state })),
  };

  bootStatus('Starting the editor…');
  bootDone();
  mountEditorShell(
    {
      app,
      renderer,
      canvas,
      settings: {
        rightWidth: settings.rightWidth,
        bottomHeight: settings.bottomHeight,
        dockSplit: settings.dockSplit,
        propertiesCollapsed: settings.propertiesCollapsed,
        texturesCollapsed: settings.texturesCollapsed,
        thumbSize: settings.thumbSize,
        theme: settings.theme,
        wheelStep: settings.wheelStep,
        hollowThickness: settings.hollowThickness,
        rotationSnap: settings.rotationSnap,
        showEntities: settings.showEntities,
        textureLists: settings.textureLists,
        textureBookmarks: settings.textureBookmarks,
        flySpeed: settings.flySpeed,
        animatedTextures: settings.animatedTextures,
        flyKeys: settings.flyKeys,
        mouseLookSensitivity: settings.mouseLookSensitivity,
        showToolOverlay: settings.showToolOverlay,
        groupCsgResults: settings.groupCsgResults,
        handleSize: settings.handleSize,
        toolbarScale: settings.toolbarScale,
        texturePreview: settings.texturePreview,
        bottomCollapsed: settings.bottomCollapsed,
        layout: settings.layout,
        layouts: settings.layouts,
        activeLayoutId: settings.activeLayoutId,
        colors: settings.colors,
        gridVisible: settings.gridVisible,
        gridMajorEvery: settings.gridMajorEvery,
        compileArgsQbsp: settings.compileArgsQbsp,
        compileArgsVis: settings.compileArgsVis,
        compileArgsRad: settings.compileArgsRad,
        detailTint: settings.detailTint,
        scopeAutoCentre: settings.scopeAutoCentre,
        scopeHideOutside: settings.scopeHideOutside,
        treeSort: settings.treeSort,
        snapSize: settings.snapSize,
        snapEnabled: settings.snapEnabled,
        showCoordinates: settings.showCoordinates,
        showBrushInfo: settings.showBrushInfo,
        scopeRelativeCoords: settings.scopeRelativeCoords,
        invertMouse: settings.invertMouse,
        orbitCrosshair: settings.orbitCrosshair,
        renderStyle: settings.renderStyle,
        undoLevels: settings.undoLevels,
        keyOverrides: settings.keyOverrides,
      },
      onSettingsChange: queueSettingsSave,
    },
    root,
  );
}

void boot().catch((error) => bootFailure(error));
