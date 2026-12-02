import { createEffect, createSignal, For, onCleanup, onSettled, Show, untrack } from 'solid-js';
import type { EditorApp, LogEntry, ToolOutput, ToolPointerEvent } from '@app/index';
import { commandSpec, resolveKeyCommand, type CommandId } from '@app/index';
import { parsePts } from '@core/formats/index';
import type { EditorSettings } from '@app/settings';
import type { OrthoCamera, PerspectiveCamera, Renderer, ViewId, ViewRect } from '@render/index';
import { frameOrtho, framePerspective, orthoBasis, VIEW_AXES, VIEW_ORDER } from '@render/index';
import { dot } from '@core/geom/index';
import type { Vec3 } from '@core/types/index';
import {
  CameraController,
  dollyPerspective,
  flyKeyBinding,
  lookPerspective,
  movePerspective,
  orbitPerspective,
  orthoCoordinates,
  orthoWorldPoint,
  panOrtho,
  perspectiveRayDirection,
  WHEEL_ZOOM_STEP,
  zoomOrthoAt,
  lockOrthoToFocus,
  lockPerspectiveToFocus,
} from './cameras';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { LogPanel } from './LogPanel';
import { MeasureOverlay, type MeasureBox } from './MeasureOverlay';
import { COLOR_TOKENS } from '@app/colors';
import { encodePng } from '@platform/png';
import { countNewErrors, newestLogId } from '@app/logErrors';
import { PanelTabs, type BottomTab } from './PanelTabs';
import { brushFullyFiltered, entityFiltered, faceFiltered } from '../app/displayFilter';
import { LayersPanel } from './LayersPanel';
import { TreeView } from './TreeView';
import { PrefabBrowser } from './PrefabBrowser';
import { PropertiesPanel } from './PropertiesPanel';
import { DockSection } from './DockSection';
import { Dialog } from './Dialog';
import { GameDataDialog } from './GameDataDialog';
import { ExportResourcesDialog } from './ExportResourcesDialog';
import { CommandPalette } from './CommandPalette';
import { SaveAsDialog } from './SaveAsDialog';
import { GeneratorDialog, GENERATOR_DEFINITIONS } from './GeneratorDialog';
import type { GeneratorDefinition } from '../app/generators';
import { SettingsWindow } from './SettingsWindow';
import { ImportTexturesWindow } from './ImportTexturesWindow';
import { PrefabLibraryWindow } from './PrefabLibraryWindow';
import { extractPreviewLights } from '@app/lightPreview';
import { parseWindowRect, type WindowRect } from '@app/windowGeometry';
import { ToolHint } from './ToolHint';
import {
  DEFAULT_LAYOUT_SNAPSHOT,
  normalizeNamedLayouts,
  normalizeWorkspaceLayout,
  updateWorkspaceLayout,
  type NamedLayout,
  type RightSectionId,
  type WorkspaceLayout,
  type WorkspaceLayoutSnapshot,
} from '@app/layout';
import { toolInfo } from '@app/toolInfo';
import { parseSizeInput } from '@app/sizeInput';
import { SizeInput } from './SizeInput';
import { TextureBrowser } from './TextureBrowser';
import { Toolbar } from './Toolbar';
import styles from './EditorShell.module.css';

/** The PWA update lifecycle, wired in main.ts when the service worker is active. */
export interface PwaUpdateFlow {
  readonly updateAvailable: () => boolean;
  reload: () => void;
}

export interface EditorShellProps {
  readonly app: EditorApp;
  readonly renderer: Renderer;
  readonly canvas: HTMLCanvasElement;
  readonly pwa?: PwaUpdateFlow;
  /** The persisted settings, loaded at startup; the shell reports changes back. */
  readonly settings?: EditorSettings;
  readonly onSettingsChange?: (partial: Record<string, unknown>) => void;
}

const viewLabels: Record<ViewId, string> = {
  '3d': '3D',
  top: 'Top',
  front: 'Front',
  side: 'Side',
};
const viewAxes: Record<Exclude<ViewId, '3d'>, string> = {
  top: 'X, Y',
  front: 'X, Z',
  side: 'Y, Z',
};
const functionKeys: Record<string, ViewId> = {
  F1: '3d',
  F2: 'top',
  F3: 'front',
  F4: 'side',
};

const initialRightWidth = 320;
const initialBottomHeight = 160;
const minRightWidth = 168;
const maxRightWidth = 640;
const minBottomHeight = 88;
const maxBottomHeight = 420;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function coordinateDefaults(fly: boolean): Record<ViewId, string> {
  return {
    '3d': fly ? 'Fly' : 'Textured',
    top: viewAxes.top,
    front: viewAxes.front,
    side: viewAxes.side,
  };
}

/**
 * The focus rule of the view shortcuts (T15.4–T15.6): Space, Enter and Tab
 * act on the views when the focus is on the page, inside the views, or on a
 * control the mouse focused. A control focused with the keyboard keeps the
 * keys, so the panels stay keyboard-operable.
 */
function viewShortcutAllowed(
  target: EventTarget | null,
  viewport: HTMLElement | undefined,
): boolean {
  if (!(target instanceof HTMLElement) || target === document.body) return true;
  if (viewport?.contains(target)) return true;
  return !target.matches(':focus-visible');
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

interface HitView {
  readonly view: ViewId;
  readonly rect: ViewRect;
  readonly point: { readonly x: number; readonly y: number };
  readonly size: { readonly width: number; readonly height: number };
  readonly ratio: number;
}

export function EditorShell(props: EditorShellProps) {
  const app = untrack(() => props.app);
  // The persisted settings are the initial values only; the shell owns them afterwards.
  const initialSettings = untrack(() => props.settings);
  const renderer = untrack(() => props.renderer);
  const canvasElement = untrack(() => props.canvas);
  const [mapName, setMapName] = createSignal(app.mapName);
  const [gameOpen, setGameOpen] = createSignal(app.gameOpen);
  const [gameDataOpen, setGameDataOpen] = createSignal(false);
  const [exportOpen, setExportOpen] = createSignal(false);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [saveAsOpen, setSaveAsOpen] = createSignal(false);
  const [generatorDef, setGeneratorDef] = createSignal<GeneratorDefinition | null>(null);
  // The unsaved-changes guard (T5.2): the pending action waiting for the
  // user's Save / Don't Save / Cancel answer, or null.
  const [unsavedAction, setUnsavedAction] = createSignal<(() => void) | null>(null);
  const guardUnsaved = (action: () => void) => {
    if (!app.hasUnsavedChanges) {
      action();
      return;
    }
    setUnsavedAction(() => action);
  };
  // The dispatcher is created inside the viewport effect, where the
  // pointer-lock state lives; the palette and other UI call it through this
  // reference (T5.1).
  let runCommandRef: (command: string, event?: KeyboardEvent) => void = () => {};
  const [gameSources, setGameSources] = createSignal(app.gameSourceList());
  const [gameGhosts, setGameGhosts] = createSignal(app.registryGhosts());
  const [textureList, setTextureList] = createSignal(app.textureList());
  const [currentTexture, setCurrentTexture] = createSignal(app.currentTextureName);
  const [gridSize, setGridSize] = createSignal(app.gridSize);
  // T6.20: the lit preview controls, mutable because the settings window
  // writes them through applySettingsChange.
  const litControls = {
    grid: initialSettings?.litGrid ?? 64,
    ambient: initialSettings?.litAmbient ?? 0.06,
    brightness: initialSettings?.litBrightness ?? 0.004,
  };
  const [recentFiles, setRecentFiles] = createSignal<readonly string[]>(app.recentFileNames);
  const [canUndo, setCanUndo] = createSignal(app.canUndo);
  const [canRedo, setCanRedo] = createSignal(app.canRedo);
  const [entries, setEntries] = createSignal<readonly LogEntry[]>(app.logEntries());
  const [activeView, setActiveView] = createSignal<ViewId>('3d');
  const [viewDepths, setViewDepths] = createSignal<Partial<Record<ViewId, number>>>({});
  const [workspaceLayout, setWorkspaceLayout] = createSignal<WorkspaceLayout>(
    normalizeWorkspaceLayout(initialSettings?.layout),
  );
  const [namedLayouts, setNamedLayouts] = createSignal<readonly NamedLayout[]>(
    normalizeNamedLayouts(initialSettings?.layouts),
  );
  const [activeLayoutId, setActiveLayoutId] = createSignal<string | null>(
    typeof initialSettings?.activeLayoutId === 'string' ? initialSettings.activeLayoutId : null,
  );
  const initialMaximized = untrack(workspaceLayout).viewport;
  const [maximizedView, setMaximizedView] = createSignal<ViewId | null>(
    initialMaximized === 'quad' ? null : initialMaximized,
  );
  const [compileMenuOpen, setCompileMenuOpen] = createSignal(false);
  const [compileVis, setCompileVis] = createSignal<'off' | 'fast' | 'full'>('full');
  const [compileLighting, setCompileLighting] = createSignal<'off' | 'normal' | 'final'>('normal');
  const [compiling, setCompiling] = createSignal(app.isCompiling);
  const [compileStage, setCompileStage] = createSignal<string | null>(app.compileStage);
  const startCompile = () => {
    setCompileMenuOpen(false);
    void app.compileMap({
      vis: compileVis(),
      lighting: compileLighting(),
      extraArgs: {
        qbsp3: compileArgsQbsp(),
        qvis3: compileArgsVis(),
        qrad3: compileArgsRad(),
      },
    });
  };
  const [bottomTab, setBottomTab] = createSignal<BottomTab>(
    untrack(workspaceLayout).bottomActiveTab,
  );
  const [bottomCollapsed, setBottomCollapsed] = createSignal(
    initialSettings?.bottomCollapsed !== false,
  );
  // The newest log entry the Log tab has shown (T15.9): errors after it are
  // counted on the tab while the panel is collapsed or another tab is up.
  const [logSeenId, setLogSeenId] = createSignal(0);
  const [theme, setTheme] = createSignal<'dark' | 'light'>(initialSettings?.theme ?? 'dark');
  const [keyOverrides, setKeyOverridesState] = createSignal<Record<string, string>>({
    ...((initialSettings?.keyOverrides as Record<string, string> | undefined) ?? {}),
  });
  const [colors, setColors] = createSignal<{
    dark: Record<string, string>;
    light: Record<string, string>;
  }>({
    dark: { ...((initialSettings?.colors?.dark as Record<string, string> | undefined) ?? {}) },
    light: { ...((initialSettings?.colors?.light as Record<string, string> | undefined) ?? {}) },
  });
  const [coordinates, setCoordinates] = createSignal(coordinateDefaults(false));
  const [flyActive, setFlyActive] = createSignal(false);
  const [rightWidth, setRightWidth] = createSignal(
    initialSettings?.rightWidth ?? initialRightWidth,
  );
  const [bottomHeight, setBottomHeight] = createSignal(
    initialSettings?.bottomHeight ?? initialBottomHeight,
  );
  // The right dock (T1.12): two collapsible sections split vertically.
  const [dockSplit, setDockSplit] = createSignal(initialSettings?.dockSplit ?? 0.5);
  const [propertiesCollapsed, setPropertiesCollapsed] = createSignal(
    initialSettings?.propertiesCollapsed ?? false,
  );
  const [texturePreview, setTexturePreview] = createSignal(initialSettings?.texturePreview ?? true);
  const [texturesCollapsed, setTexturesCollapsed] = createSignal(
    initialSettings?.texturesCollapsed ?? false,
  );
  const [thumbSize, setThumbSize] = createSignal(initialSettings?.thumbSize ?? 64);
  // The dialog settings (T1.15).
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [importTexturesOpen, setImportTexturesOpen] = createSignal(false);
  const [prefabLibraryOpen, setPrefabLibraryOpen] = createSignal(false);
  const [wheelStep, setWheelStep] = createSignal(initialSettings?.wheelStep ?? 64);
  const [hollowThickness, setHollowThickness] = createSignal(initialSettings?.hollowThickness ?? 8);
  const [rotationSnap, setRotationSnap] = createSignal(initialSettings?.rotationSnap ?? 15);
  const [gridVisible, setGridVisible] = createSignal(initialSettings?.gridVisible ?? true);
  const [gridMajorEvery, setGridMajorEvery] = createSignal(initialSettings?.gridMajorEvery ?? 8);
  const [compileArgsQbsp, setCompileArgsQbsp] = createSignal(
    initialSettings?.compileArgsQbsp ?? '',
  );
  const [compileArgsVis, setCompileArgsVis] = createSignal(initialSettings?.compileArgsVis ?? '');
  const [compileArgsRad, setCompileArgsRad] = createSignal(initialSettings?.compileArgsRad ?? '');
  const [detailTint, setDetailTint] = createSignal(initialSettings?.detailTint ?? true);
  const [scopeAutoCentre, setScopeAutoCentre] = createSignal(
    initialSettings?.scopeAutoCentre ?? false,
  );
  const [scopeHideOutside, setScopeHideOutside] = createSignal(
    initialSettings?.scopeHideOutside ?? false,
  );
  const [treeSort, setTreeSort] = createSignal<'document' | 'name' | 'x' | 'y' | 'z'>(
    initialSettings?.treeSort ?? 'document',
  );
  const [snapSize, setSnapSize] = createSignal(initialSettings?.snapSize ?? 0);
  const [snapEnabled, setSnapEnabled] = createSignal(initialSettings?.snapEnabled ?? true);
  const [showCoordinates, setShowCoordinates] = createSignal(
    initialSettings?.showCoordinates ?? true,
  );
  const [showBrushInfo, setShowBrushInfo] = createSignal(initialSettings?.showBrushInfo ?? true);
  const [scopeRelativeCoords, setScopeRelativeCoords] = createSignal(
    initialSettings?.scopeRelativeCoords ?? false,
  );
  const [invertMouse, setInvertMouse] = createSignal(initialSettings?.invertMouse ?? false);
  const [orbitCrosshair, setOrbitCrosshair] = createSignal(
    initialSettings?.orbitCrosshair ?? false,
  );
  const [lock2dViews, setLock2dViews] = createSignal(initialSettings?.lock2dViews ?? false);
  const [dimensionLabels, setDimensionLabels] = createSignal(
    initialSettings?.dimensionLabels ?? false,
  );
  // Bumped on selection and document changes so the dimension labels follow.
  const [selectionTick, setSelectionTick] = createSignal(0);
  const [lock3dView, setLock3dView] = createSignal(initialSettings?.lock3dView ?? false);
  const [renderStyle, setRenderStyle] = createSignal<'wireframe' | 'flat' | 'textured' | 'lit'>(
    initialSettings?.renderStyle ?? 'textured',
  );
  const [undoLevels, setUndoLevelsSignal] = createSignal(initialSettings?.undoLevels ?? 0);
  const [showEntities, setShowEntities] = createSignal(initialSettings?.showEntities ?? true);
  const [flySpeed, setFlySpeed] = createSignal(initialSettings?.flySpeed ?? 256);
  const [animatedTextures, setAnimatedTextures] = createSignal(
    initialSettings?.animatedTextures ?? true,
  );
  const [flyBindings, setFlyBindings] = createSignal(
    initialSettings?.flyKeys ?? {
      forward: 'w',
      back: 's',
      left: 'a',
      right: 'd',
      up: ' ',
      down: 'control',
    },
  );
  const [textureLists, setTextureLists] = createSignal<
    readonly { readonly name: string; readonly textures: readonly string[] }[]
  >(initialSettings?.textureLists ?? []);
  const [activeTextureList, setActiveTextureList] = createSignal('');
  const [textureBookmarks, setTextureBookmarks] = createSignal<readonly string[]>(
    initialSettings?.textureBookmarks ?? ['', '', '', '', '', '', '', ''],
  );
  const [mouseLook, setMouseLook] = createSignal(initialSettings?.mouseLookSensitivity ?? 0.15);
  const [showToolOverlay, setShowToolOverlay] = createSignal(
    initialSettings?.showToolOverlay ?? true,
  );
  const [groupCsgResults, setGroupCsgResults] = createSignal(
    initialSettings?.groupCsgResults ?? true,
  );
  const [handleSize, setHandleSize] = createSignal(initialSettings?.handleSize ?? 14);
  const [toolbarScale, setToolbarScale] = createSignal(initialSettings?.toolbarScale ?? 1);
  /** Snapshots every layout-related piece of state, and nothing else. */
  const currentLayoutSnapshot = (): WorkspaceLayoutSnapshot => ({
    ...workspaceLayout(),
    rightWidth: rightWidth(),
    bottomHeight: bottomHeight(),
    dockSplit: dockSplit(),
    propertiesCollapsed: propertiesCollapsed(),
    texturesCollapsed: texturesCollapsed(),
    bottomCollapsed: bottomCollapsed(),
  });

  /** Applies one dialog change immediately: signals, side effects, persistence. */
  const updateCrosshair = () => {
    // T6.10: the 3D lock marks the shared focus with the crosshair, even
    // when the orbit crosshair setting is off.
    if (lock3dView()) {
      renderer.setCrosshair([...editFocus]);
      return;
    }
    if (!orbitCrosshair()) {
      renderer.setCrosshair(null);
      return;
    }
    const box = app.selectionBounds() ?? renderer.bounds();
    if (!box) {
      renderer.setCrosshair(null);
      return;
    }
    renderer.setCrosshair([
      (box.min[0]! + box.max[0]!) / 2,
      (box.min[1]! + box.max[1]!) / 2,
      (box.min[2]! + box.max[2]!) / 2,
    ]);
  };

  // T6.7/T6.9: floating-window geometry, persisted per window id in the
  // `windows` settings key. The merge base is kept in a plain variable,
  // because geometry writes are one-way.
  let windowRects: Record<string, WindowRect> = { ...initialSettings?.windows };
  const settingsWindowGeometry = () => parseWindowRect(initialSettings?.windows?.['settings']);
  const saveWindowGeometry = (id: string, rect: WindowRect) => {
    windowRects = { ...windowRects, [id]: rect };
    applySettingsChange({ windows: windowRects });
  };

  // T6.18/T6.19: the light list of the document plus the preview controls,
  // pushed into the renderer whenever the document, the game data or the
  // settings change. The extraction is cheap — one pass over the entities
  // and a flag lookup per face texture. main.ts calls the same push on
  // document and game events through the exposed setter below.
  const pushPreviewLights = () => {
    const textures = new Map<string, { flags: number; value: number }>();
    for (const name of app.textureAttributes.keys()) {
      const a = app.textureAttributes.get(name)!;
      textures.set(name, { flags: a.flags, value: a.value });
    }
    renderer.setPreviewLights({
      lights: extractPreviewLights(app.document, textures),
      grid: litControls.grid,
      ambient: litControls.ambient,
      brightness: litControls.brightness,
    });
  };

  const applySettingsChange = (partial: Record<string, unknown>) => {
    if (typeof partial['theme'] === 'string') {
      const next = partial['theme'] as 'dark' | 'light';
      setTheme(next);
      document.documentElement.dataset.theme = next;
      renderer.refreshColors();
    }
    if (typeof partial['thumbSize'] === 'number') setThumbSize(partial['thumbSize']);
    if (typeof partial['wheelStep'] === 'number') setWheelStep(partial['wheelStep']);
    if (typeof partial['hollowThickness'] === 'number')
      setHollowThickness(partial['hollowThickness']);
    if (typeof partial['rotationSnap'] === 'number') {
      setRotationSnap(partial['rotationSnap']);
      app.rotationSnapDegrees = partial['rotationSnap'];
    }
    if (typeof partial['showEntities'] === 'boolean') {
      setShowEntities(partial['showEntities']);
      renderer.setShowEntities(partial['showEntities']);
    }
    if (Array.isArray(partial['textureLists'])) setTextureLists(partial['textureLists'] as never);
    if (Array.isArray(partial['textureBookmarks'])) {
      setTextureBookmarks(partial['textureBookmarks']);
    }
    if (typeof partial['flySpeed'] === 'number') {
      setFlySpeed(partial['flySpeed']);
    }
    if (typeof partial['animatedTextures'] === 'boolean') {
      setAnimatedTextures(partial['animatedTextures']);
    }
    if (partial['flyKeys'] && typeof partial['flyKeys'] === 'object') {
      setFlyBindings(partial['flyKeys'] as never);
    }
    if (typeof partial['mouseLookSensitivity'] === 'number') {
      setMouseLook(partial['mouseLookSensitivity']);
    }
    if (typeof partial['showToolOverlay'] === 'boolean')
      setShowToolOverlay(partial['showToolOverlay']);
    if (typeof partial['groupCsgResults'] === 'boolean') {
      setGroupCsgResults(partial['groupCsgResults']);
      app.setCsgGrouping(partial['groupCsgResults']);
    }
    if (typeof partial['handleSize'] === 'number') {
      setHandleSize(partial['handleSize']);
      app.setHandleSize(partial['handleSize']);
      renderer.setHandleSize(partial['handleSize']);
    }
    if (typeof partial['toolbarScale'] === 'number') {
      setToolbarScale(partial['toolbarScale']);
    }
    if (typeof partial['texturePreview'] === 'boolean') {
      setTexturePreview(partial['texturePreview']);
    }
    if (typeof partial['gridSize'] === 'number') app.setGridSize(partial['gridSize']);
    if (typeof partial['rightWidth'] === 'number') {
      setRightWidth(partial['rightWidth'] as number);
      mainElement?.style.setProperty('--right-panel-width', `${partial['rightWidth']}px`);
    }
    if (typeof partial['bottomCollapsed'] === 'boolean') {
      setBottomCollapsed(partial['bottomCollapsed'] as boolean);
    }
    if (partial['layout'] && typeof partial['layout'] === 'object') {
      syncWorkspaceLayout(partial['layout'], false);
    }
    if (Array.isArray(partial['layouts'])) {
      setNamedLayouts(normalizeNamedLayouts(partial['layouts']));
    }
    if ('activeLayoutId' in partial) {
      setActiveLayoutId(
        typeof partial['activeLayoutId'] === 'string' ? partial['activeLayoutId'] : null,
      );
    }
    if (typeof partial['compileArgsQbsp'] === 'string')
      setCompileArgsQbsp(partial['compileArgsQbsp']);
    if (typeof partial['compileArgsVis'] === 'string') setCompileArgsVis(partial['compileArgsVis']);
    if (typeof partial['compileArgsRad'] === 'string') setCompileArgsRad(partial['compileArgsRad']);
    if (typeof partial['detailTint'] === 'boolean') {
      setDetailTint(partial['detailTint']);
      renderer.setDetailTint(partial['detailTint']);
    }
    if (typeof partial['scopeAutoCentre'] === 'boolean')
      setScopeAutoCentre(partial['scopeAutoCentre']);
    if (typeof partial['scopeHideOutside'] === 'boolean') {
      setScopeHideOutside(partial['scopeHideOutside']);
      renderer.setScopeHidden(partial['scopeHideOutside']);
    }
    if (
      partial['treeSort'] === 'document' ||
      partial['treeSort'] === 'name' ||
      partial['treeSort'] === 'x' ||
      partial['treeSort'] === 'y' ||
      partial['treeSort'] === 'z'
    ) {
      setTreeSort(partial['treeSort']);
    }
    if (typeof partial['snapSize'] === 'number') {
      setSnapSize(partial['snapSize']);
      app.setSnapSize(partial['snapSize']);
    }
    if (typeof partial['snapEnabled'] === 'boolean') {
      setSnapEnabled(partial['snapEnabled']);
      app.snapEnabled = partial['snapEnabled'];
    }
    if (
      typeof partial['gridVisible'] === 'boolean' ||
      typeof partial['gridMajorEvery'] === 'number'
    ) {
      if (typeof partial['gridVisible'] === 'boolean') setGridVisible(partial['gridVisible']);
      if (typeof partial['gridMajorEvery'] === 'number')
        setGridMajorEvery(partial['gridMajorEvery']);
      renderer.setGridOptions(
        typeof partial['gridVisible'] === 'boolean' ? partial['gridVisible'] : gridVisible(),
        typeof partial['gridMajorEvery'] === 'number'
          ? partial['gridMajorEvery']
          : gridMajorEvery(),
      );
    }
    if (typeof partial['showCoordinates'] === 'boolean')
      setShowCoordinates(partial['showCoordinates']);
    if (typeof partial['showBrushInfo'] === 'boolean') setShowBrushInfo(partial['showBrushInfo']);
    if (typeof partial['scopeRelativeCoords'] === 'boolean')
      setScopeRelativeCoords(partial['scopeRelativeCoords']);
    if (typeof partial['invertMouse'] === 'boolean') setInvertMouse(partial['invertMouse']);
    if (typeof partial['dimensionLabels'] === 'boolean') {
      setDimensionLabels(partial['dimensionLabels']);
    }
    if (typeof partial['lock2dViews'] === 'boolean') {
      setLock2dViews(partial['lock2dViews']);
    }
    if (typeof partial['lock3dView'] === 'boolean') {
      setLock3dView(partial['lock3dView']);
      updateCrosshair();
    }
    if (typeof partial['orbitCrosshair'] === 'boolean') {
      setOrbitCrosshair(partial['orbitCrosshair']);
      updateCrosshair();
    }
    if (
      partial['renderStyle'] === 'wireframe' ||
      partial['renderStyle'] === 'flat' ||
      partial['renderStyle'] === 'textured' ||
      partial['renderStyle'] === 'lit'
    ) {
      setRenderStyle(partial['renderStyle']);
      renderer.setMode3d(partial['renderStyle']);
    }
    if (
      typeof partial['litGrid'] === 'number' ||
      typeof partial['litAmbient'] === 'number' ||
      typeof partial['litBrightness'] === 'number'
    ) {
      if (typeof partial['litGrid'] === 'number') litControls.grid = partial['litGrid'];
      if (typeof partial['litAmbient'] === 'number') litControls.ambient = partial['litAmbient'];
      if (typeof partial['litBrightness'] === 'number')
        litControls.brightness = partial['litBrightness'];
      pushPreviewLights();
    }
    if (typeof partial['undoLevels'] === 'number') {
      setUndoLevelsSignal(partial['undoLevels']);
      app.setUndoLevels(partial['undoLevels']);
    }
    if (partial['keyOverrides'] && typeof partial['keyOverrides'] === 'object') {
      setKeyOverridesState({ ...(partial['keyOverrides'] as Record<string, string>) });
    }
    if (partial['colors'] && typeof partial['colors'] === 'object') {
      const next = partial['colors'] as {
        dark: Record<string, string>;
        light: Record<string, string>;
      };
      setColors({ dark: { ...next.dark }, light: { ...next.light } });
    }
    if (typeof partial['bottomHeight'] === 'number') {
      setBottomHeight(partial['bottomHeight'] as number);
      centerElement?.style.setProperty('--bottom-panel-height', `${partial['bottomHeight']}px`);
    }
    if (typeof partial['dockSplit'] === 'number') setDockSplit(partial['dockSplit']);
    if (typeof partial['propertiesCollapsed'] === 'boolean') {
      setPropertiesCollapsed(partial['propertiesCollapsed']);
    }
    if (typeof partial['texturesCollapsed'] === 'boolean') {
      setTexturesCollapsed(partial['texturesCollapsed']);
    }
    props.onSettingsChange?.(partial);
  };
  const reportSetting = (key: string, value: unknown) => props.onSettingsChange?.({ [key]: value });

  /** Applies validated arrangement state locally and optionally persists it. */
  const syncWorkspaceLayout = (nextLayout: unknown, persist = true): WorkspaceLayout => {
    const next = normalizeWorkspaceLayout(nextLayout);
    setWorkspaceLayout(next);
    setBottomTab(next.bottomActiveTab);
    const maximized = next.viewport === 'quad' ? null : next.viewport;
    setMaximizedView(maximized);
    if (maximized) setActiveView(maximized);
    renderer.setMaximized(maximized);
    if (persist) {
      setActiveLayoutId(null);
      props.onSettingsChange?.({ layout: next, activeLayoutId: null });
    }
    return next;
  };

  const updateArrangement = (partial: Partial<WorkspaceLayout>) => {
    syncWorkspaceLayout(updateWorkspaceLayout(workspaceLayout(), partial));
  };

  const selectBottomTab = (tab: BottomTab) => {
    updateArrangement({ bottomActiveTab: tab });
  };
  const [clipGuide, setClipGuide] = createSignal<string | null>(null);
  const [bookmarksOpen, setBookmarksOpen] = createSignal(false);
  const [bookmarkVersion, setBookmarkVersion] = createSignal(0);
  const [viewMenu, setViewMenu] = createSignal<{
    x: number;
    y: number;
    point: [number, number, number];
  } | null>(null);
  /** The open entity sub-menu: 'add' or 'apply' plus the chosen category. */
  const [entityMenu, setEntityMenu] = createSignal<{
    mode: 'add' | 'apply';
    category: string | null;
  } | null>(null);

  /** Entity classes grouped by their prefix category, for the context menus. */
  const entityCategories = () => {
    const groups = new Map<string, string[]>();
    const mode = entityMenu()?.mode ?? 'add';
    for (const def of app.entityDefs()) {
      if (def.className === 'worldspawn') continue;
      // Add places point entities; Apply converts brushes into brush entities.
      const brushClass = app.isBrushClass(def.className);
      if (mode === 'add' ? brushClass : !brushClass) continue;
      const category = def.className.includes('_') ? def.className.split('_')[0]! : 'misc';
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category)!.push(def.className);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  };
  const [activeTool, setActiveTool] = createSignal(app.activeTool);
  const [brushPrimitive, setBrushPrimitive] = createSignal(app.brushPrimitive);
  const [brushSides, setBrushSides] = createSignal(app.brushSides);
  const [textureLock, setTextureLock] = createSignal(app.textureLockEnabled);
  const [recoveryAvailable, setRecoveryAvailable] = createSignal(app.recoveryProject !== null);
  const [panelVersion, setPanelVersion] = createSignal(0);

  // T5.27: status-strip texts — selection counts and bounds, file state.
  const selectionStatusText = () => {
    panelVersion();
    const info = app.selectionInfo();
    if (info.count === 0) return 'Nothing selected';
    const parts = [`${info.count} selected`];
    if (info.brushes) parts.push(`${info.brushes} brush${info.brushes === 1 ? '' : 'es'}`);
    if (info.entities) parts.push(`${info.entities} entit${info.entities === 1 ? 'y' : 'ies'}`);
    if (info.bounds) {
      const { min, max } = info.bounds;
      parts.push(
        `at ${min.map((v) => Math.round(v)).join(',')}`,
        `size ${max.map((v, i) => Math.round(v - min[i]!)).join('×')}`,
      );
    }
    return parts.join(' — ');
  };

  const fileStatusText = () => {
    panelVersion();
    const info = app.fileInfo();
    const saved = info.savedAt ? new Date(info.savedAt).toLocaleTimeString() : 'never saved';
    return `${info.name}${info.dirty ? ' (modified)' : ''} — saved ${saved}`;
  };

  const [measure, setMeasure] = createSignal<MeasureBox | null>(null);
  const [cursor, setCursor] = createSignal<readonly number[] | null>(null);
  const [groupPick, setGroupPick] = createSignal(app.groupPick);

  // The tool overlay (T1.16): shown for 2.5 s after a user tool change.
  const [toolHint, setToolHint] = createSignal<{
    name: string;
    shortcut: string;
    description: string;
    icon: IconName;
  } | null>(null);
  let toolHintTimer: ReturnType<typeof setTimeout> | null = null;
  const toolIcons: Record<string, IconName> = {
    select: 'mousePointer',
    brush: 'box',
    entity: 'circleUser',
    clip: 'clip',
    measure: 'clip',
    vertex: 'move',
    edge: 'move',
    face: 'scan',
    texture: 'brush',
  };
  const showToolHint = () => {
    // Event-time reads, not a subscription: the overlay never re-fires.
    if (!untrack(showToolOverlay) || untrack(flyActive)) return;
    // The vertex tool shows its submode: V toggles vertex and edge editing.
    const id =
      app.activeTool === 'vertex' && app.vertexSubmode === 'edge' ? 'edge' : app.activeTool;
    const info = toolInfo(id);
    if (!info) return;
    if (toolHintTimer !== null) clearTimeout(toolHintTimer);
    setToolHint({
      name: info.name,
      shortcut: info.shortcut,
      description: info.description,
      icon: toolIcons[id] ?? 'box',
    });
    toolHintTimer = setTimeout(() => {
      toolHintTimer = null;
      setToolHint(null);
    }, 2500);
  };

  let viewportElement: HTMLDivElement | undefined;
  let leakInputElement: HTMLInputElement | undefined;
  let dockElement: HTMLElement | undefined;
  let mainElement: HTMLDivElement | undefined;
  let centerElement: HTMLDivElement | undefined;
  let gameInput: HTMLInputElement | undefined;
  let pakInput: HTMLInputElement | undefined;
  let dirInput: HTMLInputElement | undefined;
  let mapInput: HTMLInputElement | undefined;

  // T6.11: a screenshot is the GL content of one view at backing-store
  // resolution, encoded as PNG and saved through the binary save path.
  const screenshotView = async (view: ViewId) => {
    const capture = renderer.captureView(view);
    if (!capture) return;
    const png = await encodePng(capture.width, capture.height, capture.pixels);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const base = (app.mapName ?? 'untitled').replace(/\.[^.]+$/, '');
    const name = `${base}-${view}-${stamp}.png`;
    const saved = app.saveBinaryFile ? await app.saveBinaryFile(name, png) : false;
    app.log(saved ? 'ok' : 'warning', saved ? `Saved ${name}.` : 'Screenshot was not saved.');
  };

  // T6.10: the shared edit focus. When a lock is on, an ortho camera change
  // moves the focus to that view's centre, and the locked views follow:
  // the other 2D views copy centre and zoom exactly (Lock 2D Views), and
  // the 3D camera is repositioned onto the focus keeping its orientation
  // and distance (Lock 3D View). The guard stops the propagation cascade.
  let editFocus: Vec3 = [0, 0, 0];
  let linking = false;
  // The constructor fires onChange for every view; propagation only makes
  // sense once the controller reference exists.
  let controllerReady = false;
  const controller = new CameraController((view, camera) => {
    renderer.setCamera(view, camera);
    if (!controllerReady || linking || camera.kind !== 'ortho') return;
    if (!lock2dViews() && !lock3dView()) return;
    editFocus = [...camera.center];
    linking = true;
    try {
      if (lock2dViews()) {
        for (const other of ['top', 'front', 'side'] as const) {
          if (other === view) continue;
          const current = controller.get(other);
          if (current.kind === 'ortho') {
            controller.setCamera(other, lockOrthoToFocus(current, editFocus, camera.zoom));
          }
        }
      }
      if (lock3dView() && !document.pointerLockElement) {
        const camera3d = controller.get('3d');
        if (camera3d.kind === 'perspective') {
          controller.setCamera('3d', lockPerspectiveToFocus(camera3d, editFocus));
        }
      }
      updateCrosshair();
    } finally {
      linking = false;
    }
  });
  controllerReady = true;

  const setPanelWidth = (width: number) => {
    const next = clamp(Math.round(width), minRightWidth, maxRightWidth);
    setRightWidth(next);
    mainElement?.style.setProperty('--right-panel-width', `${next}px`);
    reportSetting('rightWidth', next);
  };
  const setPanelHeight = (height: number) => {
    const next = clamp(Math.round(height), minBottomHeight, maxBottomHeight);
    setBottomHeight(next);
    centerElement?.style.setProperty('--bottom-panel-height', `${next}px`);
    reportSetting('bottomHeight', next);
  };

  const hitView = (clientX: number, clientY: number): HitView | null => {
    const bounds = canvasElement.getBoundingClientRect();
    const ratio = props.renderer.backingRatio();
    const x = (clientX - bounds.left) * ratio;
    const y = (clientY - bounds.top) * ratio;
    for (const [view, rect] of props.renderer.viewRects()) {
      if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) {
        return {
          view,
          rect,
          point: { x: (x - rect.x) / ratio, y: (y - rect.y) / ratio },
          size: { width: rect.width / ratio, height: rect.height / ratio },
          ratio,
        };
      }
    }
    return null;
  };

  const orthoCamera = (view: ViewId): OrthoCamera | null => {
    const camera = controller.get(view);
    return camera.kind === 'ortho' ? camera : null;
  };
  const perspectiveCamera = (): PerspectiveCamera | null => {
    const camera = controller.get('3d');
    return camera.kind === 'perspective' ? camera : null;
  };

  // The view under the pointer (T15.4, T15.5). It keeps the last view when
  // the pointer leaves; the size input falls back to the last 2D view.
  let hoveredView: ViewId | null = null;
  let last2dView: 'top' | 'front' | 'side' = 'top';
  const trackHover = (view: ViewId) => {
    hoveredView = view;
    if (view !== '3d') last2dView = view;
  };
  const hovered2dView = () => (hoveredView && hoveredView !== '3d' ? hoveredView : last2dView);

  // The inline size input (T15.4): creating a brush or resizing the selection.
  const [sizePrompt, setSizePrompt] = createSignal<{
    mode: 'create' | 'edit';
    view: 'top' | 'front' | 'side';
    point: Vec3;
    initial: string;
  } | null>(null);
  /** A world point and the view rectangle in CSS pixels of the views element. */
  const viewPointCss = (view: 'top' | 'front' | 'side', world: Vec3) => {
    const camera = orthoCamera(view);
    const rect = renderer.viewRects().get(view);
    if (!camera || !rect) return null;
    const ratio = renderer.backingRatio();
    const { right, up } = orthoBasis(camera.axis);
    const zoom = camera.zoom / ratio;
    const bounds = {
      x: rect.x / ratio,
      y: rect.y / ratio,
      width: rect.width / ratio,
      height: rect.height / ratio,
    };
    return {
      x: bounds.x + bounds.width / 2 + (dot(world, right) - dot(camera.center, right)) * zoom,
      y: bounds.y + bounds.height / 2 - (dot(world, up) - dot(camera.center, up)) * zoom,
      bounds,
    };
  };
  const submitSize = (text: string): string | null => {
    const prompt = untrack(sizePrompt);
    if (!prompt) return null;
    const parsed = parseSizeInput(text);
    if (!parsed.ok) return parsed.error;
    const axis = VIEW_AXES[prompt.view];
    const done =
      prompt.mode === 'create'
        ? app.createBrushAt(axis, prompt.point, parsed.value)
        : app.resizeSelectionTo(axis, parsed.value);
    if (!done) return 'This size cannot be built';
    setSizePrompt(null);
    viewportElement?.focus();
    return null;
  };

  const toggleMaximized = (view: ViewId) => {
    const next = maximizedView() === view ? null : view;
    setActiveView(view);
    updateArrangement({ viewport: next ?? 'quad' });
  };

  const chooseGameFolder = () => {
    if (app.canPickGameFolder) {
      void app.openGameFolder();
    } else {
      gameInput?.click();
    }
  };
  // Reopening a recent file (T5.4): handles reopen directly where they
  // exist; elsewhere the picker opens so the user can point at the file.
  const openRecent = async (name: string) => {
    if (app.canReopenRecentFiles && (await app.openRecentFile(name))) {
      return;
    }
    if (!app.canReopenRecentFiles) {
      chooseMap();
    }
  };
  const chooseMap = () => {
    if (app.canPickMapFile) {
      void app.openMapPicker();
    } else {
      mapInput?.click();
    }
  };

  const toggleTheme = () => {
    const next = theme() === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    renderer.refreshColors();
    reportSetting('theme', next);
  };

  const stepGrid = (direction: -1 | 1) => {
    const power = clamp(Math.round(Math.log2(app.gridSize)) + direction, 0, 8);
    props.app.setGridSize(2 ** power);
  };

  const beginSplitterDrag = (event: PointerEvent, orientation: 'vertical' | 'horizontal'): void => {
    event.preventDefault();
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    target.setPointerCapture(event.pointerId);
    const startPosition = orientation === 'vertical' ? event.clientX : event.clientY;
    const startSize = orientation === 'vertical' ? rightWidth() : bottomHeight();
    const move = (moveEvent: PointerEvent) => {
      const position = orientation === 'vertical' ? moveEvent.clientX : moveEvent.clientY;
      const delta = position - startPosition;
      if (orientation === 'vertical') {
        setPanelWidth(startSize - delta);
      } else {
        setPanelHeight(startSize - delta);
      }
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  const splitterKey = (event: KeyboardEvent, orientation: 'vertical' | 'horizontal'): void => {
    const step = 8;
    if (orientation === 'vertical' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      setPanelWidth(rightWidth() + (event.key === 'ArrowLeft' ? step : -step));
    }
    if (orientation === 'horizontal' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      setPanelHeight(bottomHeight() + (event.key === 'ArrowUp' ? step : -step));
    }
  };

  // The dock's inner splitter stores a fraction of the dock's height (T1.12).
  const setDockFraction = (fraction: number) => {
    const next = clamp(fraction, 0.15, 0.85);
    setDockSplit(next);
    reportSetting('dockSplit', next);
  };
  const beginDockSplitterDrag = (event: PointerEvent): void => {
    if (event.button !== 0 || !dockElement) return;
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const bounds = dockElement.getBoundingClientRect();
    const move = (moveEvent: PointerEvent) => {
      setDockFraction((moveEvent.clientY - bounds.top) / bounds.height);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const dockSplitterKey = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    setDockFraction(dockSplit() + (event.key === 'ArrowDown' ? 0.05 : -0.05));
  };

  onSettled(() => {
    const viewport = viewportElement;
    if (!viewport) {
      return;
    }
    const canvas = canvasElement;
    let pan: {
      pointerId: number;
      view: ViewId;
      lastX: number;
      lastY: number;
    } | null = null;
    let orbit: {
      pointerId: number;
      lastX: number;
      lastY: number;
      pivot: [number, number, number];
      distance: number;
    } | null = null;
    let toolPointer: { readonly pointerId: number; readonly view: ViewId } | null = null;
    let pointerLocked = false;
    let frame: number | null = null;
    let lastFrameTime = 0;
    const flyKeys = new Set<string>();

    const updateCursor = (clientX: number, clientY: number) => {
      const hit = hitView(clientX, clientY);
      const next = coordinateDefaults(pointerLocked);
      if (hit && hit.view !== '3d') {
        const camera = orthoCamera(hit.view);
        if (camera) {
          const coords = orthoCoordinates(camera, hit.point, hit.size, hit.ratio);
          // T5.11: scope-relative display subtracts the scope bounds minimum;
          // stored coordinates stay world coordinates.
          const off = [0, 0, 0] as [number, number, number];
          if (scopeRelativeCoords() && app.scope) {
            const box = app.scopeBounds();
            if (box) {
              off[0] = box.min[0]!;
              off[1] = box.min[1]!;
              off[2] = box.min[2]!;
            }
          }
          const axes = VIEW_AXES[hit.view];
          const ai = axes === 'xy' ? [0, 1] : axes === 'xz' ? [0, 2] : [1, 2];
          next[hit.view] =
            `${coords.labels[0]}, ${coords.labels[1]}: ${Math.round(coords.values[0]! - off[ai[0]!]!)}, ${Math.round(coords.values[1]! - off[ai[1]!]!)}`;
        }
      }
      setCoordinates(next);
    };

    const stopMovement = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    };
    const tick = (now: number) => {
      frame = null;
      const camera = perspectiveCamera();
      if (!camera || !pointerLocked || flyKeys.size === 0) {
        return;
      }
      const seconds = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const moved = movePerspective(camera, flyKeys, seconds, flySpeed(), flyBindings());
      if (moved !== camera) {
        controller.setCamera('3d', moved);
      }
      frame = requestAnimationFrame(tick);
    };
    const ensureMovement = () => {
      if (frame === null && flyKeys.size > 0 && pointerLocked) {
        lastFrameTime = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const updateFlyState = () => {
      const active = pointerLocked;
      setFlyActive(active);
      setCoordinates(coordinateDefaults(active));
      if (!active) {
        flyKeys.clear();
        stopMovement();
      } else {
        ensureMovement();
      }
    };

    const toolEvent = (
      hit: HitView,
      type: 'down' | 'move' | 'up',
      event: PointerEvent,
    ): ToolPointerEvent => {
      if (hit.view === '3d') {
        const camera = perspectiveCamera();
        return {
          type,
          button: event.button,
          view: '3d' as const,
          point: camera?.position ?? [0, 0, 0],
          direction: camera ? perspectiveRayDirection(camera, hit.point, hit.size) : [1, 0, 0],
          tolerance: 4,
          shift: event.shiftKey,
          ctrl: event.ctrlKey || event.metaKey,
          alt: event.altKey,
        };
      }
      const camera = orthoCamera(hit.view);
      const axis =
        hit.view === 'top'
          ? ('xy' as const)
          : hit.view === 'front'
            ? ('xz' as const)
            : ('yz' as const);
      return {
        type,
        button: event.button,
        view: axis,
        point: camera ? orthoWorldPoint(camera, hit.point, hit.size, hit.ratio) : [0, 0, 0],
        tolerance: camera ? (4 * hit.ratio) / camera.zoom : 4,
        shift: event.shiftKey,
        ctrl: event.ctrlKey || event.metaKey,
        alt: event.altKey,
      };
    };

    const sameVec = (a: readonly number[] | null, b: readonly number[] | null) =>
      (a === null && b === null) ||
      (a !== null && b !== null && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
    const sameBox = (a: MeasureBox | null, b: MeasureBox | null) =>
      (a === null && b === null) ||
      (a !== null && b !== null && sameVec(a.min, b.min) && sameVec(a.max, b.max));

    const applyToolFeedback = (output: ToolOutput) => {
      // undefined means the tool said nothing; [] and null are explicit clears.
      if (output.preview !== undefined || output.invalid !== undefined) {
        renderer.setToolPreview(output.preview ?? [], output.invalid ?? []);
      }
      if (output.cursor !== undefined) {
        const next = output.cursor ?? null;
        if (!sameVec(cursor(), next)) {
          setCursor(next);
          renderer.setCursor(next as [number, number, number] | null);
        }
      }
      if (output.editing !== undefined) {
        renderer.setEditing(output.editing);
      }
      if (output.handles !== undefined) {
        renderer.setHandles(output.handles);
      }
      if (output.hover !== undefined) {
        app.setGroupHover(output.hover ?? null);
      }
      if (output.guide !== undefined) {
        setClipGuide(output.guide ?? null);
      }
      if (output.measure !== undefined) {
        const next = output.measure ?? null;
        if (!sameBox(measure(), next)) {
          setMeasure(next);
        }
      }
    };

    const clearToolFeedback = () => {
      setMeasure(null);
      setCursor((previous) => {
        if (previous !== null) {
          renderer.setCursor(null);
        }
        return null;
      });
    };

    const sendToolEvent = (type: 'down' | 'move' | 'up', event: PointerEvent) => {
      const hit = hitView(event.clientX, event.clientY);
      if (!hit || (toolPointer && hit.view !== toolPointer.view)) {
        return false;
      }
      const output = app.selectPointer(toolEvent(hit, type, event));
      applyToolFeedback(output);
      if (output.sizePrompt && hit.view !== '3d') {
        setSizePrompt({
          mode: 'create',
          view: hit.view,
          point: [...output.sizePrompt.point] as Vec3,
          initial: '',
        });
      }
      return true;
    };

    const viewportOverlayTarget = (target: EventTarget | null) =>
      target instanceof Element && target.closest('[data-viewport-overlay]') !== null;

    const pointerDown = (event: PointerEvent) => {
      if (viewportOverlayTarget(event.target)) {
        return;
      }
      const hit = hitView(event.clientX, event.clientY);
      if (!hit) {
        return;
      }
      setActiveView(hit.view);
      viewport.focus();
      if (event.button === 0) {
        setViewMenu(null);
        toolPointer = { pointerId: event.pointerId, view: hit.view };
        viewport.setPointerCapture(event.pointerId);
        sendToolEvent('down', event);
        event.preventDefault();
        return;
      }
      if (hit.view !== '3d' && event.button === 1) {
        pan = {
          pointerId: event.pointerId,
          view: hit.view,
          lastX: event.clientX,
          lastY: event.clientY,
        };
        viewport.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      if (hit.view === '3d' && event.button === 2) {
        // Orbit navigation (T375.12): right-drag swings the camera around the
        // selection centre, or the framed content when nothing is selected.
        const camera = perspectiveCamera();
        if (camera) {
          const bounds = app.selectionBounds() ?? renderer.bounds();
          const pivot: [number, number, number] = bounds
            ? [
                (bounds.min[0] + bounds.max[0]) / 2,
                (bounds.min[1] + bounds.max[1]) / 2,
                (bounds.min[2] + bounds.max[2]) / 2,
              ]
            : [0, 0, 0];
          const distance = Math.hypot(
            camera.position[0] - pivot[0],
            camera.position[1] - pivot[1],
            camera.position[2] - pivot[2],
          );
          orbit = {
            pointerId: event.pointerId,
            lastX: event.clientX,
            lastY: event.clientY,
            pivot,
            distance: Math.max(32, distance),
          };
          viewport.setPointerCapture(event.pointerId);
        }
        event.preventDefault();
        return;
      }
      if (hit.view === '3d' && event.button === 1) {
        event.preventDefault();
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock();
        } else {
          try {
            const request = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
            void request?.catch(() => {
              app.log(
                'warning',
                'Pointer lock failed. The 3D camera can only be inspected from its current position.',
              );
            });
          } catch {
            app.log(
              'warning',
              'Pointer lock failed. The 3D camera can only be inspected from its current position.',
            );
          }
        }
        return;
      }
    };

    const pointerMove = (event: PointerEvent) => {
      const hover = hitView(event.clientX, event.clientY);
      if (hover) trackHover(hover.view);
      if (toolPointer && event.pointerId === toolPointer.pointerId) {
        sendToolEvent('move', event);
        event.preventDefault();
        return;
      }
      // Hover tracking: with no buttons held the tools still see the move,
      // so the creation tools can show the snapped cursor and the clip line.
      if (!pan && !pointerLocked && event.buttons === 0) {
        sendToolEvent('move', event);
      }
      if (orbit && event.pointerId === orbit.pointerId) {
        const camera = perspectiveCamera();
        if (camera) {
          controller.setCamera(
            '3d',
            orbitPerspective(
              camera,
              orbit.pivot,
              orbit.distance,
              event.clientX - orbit.lastX,
              invertMouse() ? -(event.clientY - orbit.lastY) : event.clientY - orbit.lastY,
              mouseLook(),
            ),
          );
        }
        orbit = { ...orbit, lastX: event.clientX, lastY: event.clientY };
        event.preventDefault();
        return;
      }
      if (pan && event.pointerId === pan.pointerId) {
        const camera = orthoCamera(pan.view);
        if (camera) {
          controller.setCamera(
            pan.view,
            panOrtho(
              camera,
              event.clientX - pan.lastX,
              event.clientY - pan.lastY,
              props.renderer.backingRatio(),
            ),
          );
        }
        pan = { ...pan, lastX: event.clientX, lastY: event.clientY };
      }
      if (pointerLocked && (event.movementX !== 0 || event.movementY !== 0)) {
        const camera = perspectiveCamera();
        if (camera) {
          controller.setCamera(
            '3d',
            lookPerspective(
              camera,
              event.movementX,
              invertMouse() ? -event.movementY : event.movementY,
              mouseLook(),
            ),
          );
        }
      }
      if (!pointerLocked) {
        updateCursor(event.clientX, event.clientY);
      }
    };

    const pointerEnd = (event: PointerEvent) => {
      if (toolPointer && event.pointerId === toolPointer.pointerId) {
        sendToolEvent('up', event);
        toolPointer = null;
        event.preventDefault();
        return;
      }
      if (pan && event.pointerId === pan.pointerId) {
        pan = null;
      }
      if (orbit && event.pointerId === orbit.pointerId) {
        orbit = null;
      }
    };

    const wheel = (event: WheelEvent) => {
      const hit = hitView(event.clientX, event.clientY);
      if (!hit) {
        return;
      }
      if (hit.view === '3d') {
        const camera = perspectiveCamera();
        if (!camera) {
          return;
        }
        event.preventDefault();
        // One wheel notch moves the step chosen in the Settings dialog (T1.15).
        const distance = (-event.deltaY / 120) * wheelStep();
        controller.setCamera('3d', dollyPerspective(camera, distance));
        return;
      }
      const camera = orthoCamera(hit.view);
      if (!camera) {
        return;
      }
      event.preventDefault();
      const factor = WHEEL_ZOOM_STEP ** (-event.deltaY / 120);
      controller.setCamera(hit.view, zoomOrthoAt(camera, hit.point, hit.size, hit.ratio, factor));
      updateCursor(event.clientX, event.clientY);
    };

    const pointerLockChange = () => {
      pointerLocked = document.pointerLockElement === canvas;
      updateFlyState();
    };
    const contextMenu = (event: MouseEvent) => {
      event.preventDefault();
      const hit = hitView(event.clientX, event.clientY);
      if (!hit || hit.view === '3d') {
        setViewMenu(null);
        return;
      }
      const camera = orthoCamera(hit.view);
      if (!camera) {
        setViewMenu(null);
        return;
      }
      const bounds = viewport.getBoundingClientRect();
      setViewMenu({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
        point: orthoWorldPoint(camera, hit.point, hit.size, hit.ratio),
      });
    };
    // The single command dispatcher (T5.1): the keymap, the palette and
    // future command surfaces all route here. Guards that depend on the
    // pointer lock or the event target stay in the handlers.
    const alignView = () => {
      const view = activeView();
      return view === '3d' ? 'xy' : VIEW_AXES[view as 'top' | 'front' | 'side'];
    };
    const frameSelection = (event?: KeyboardEvent) => {
      // T6.6c: only the keyboard path needs the shortcut guard; the menu and
      // palette invoke the command without an event and must frame in the
      // hovered view, else the active one.
      if (pointerLocked || (event && !viewShortcutAllowed(event.target, viewport))) {
        return;
      }
      const box = app.selectionBounds();
      if (!box) {
        return;
      }
      const view = hoveredView ?? activeView();
      if (view === '3d') {
        const camera = perspectiveCamera();
        const rect = renderer.viewRects().get('3d');
        if (camera && rect) {
          const framed = framePerspective(
            box,
            rect.width / Math.max(1, rect.height),
            camera.yaw,
            camera.pitch,
            camera.fovY,
            0.5,
          );
          controller.setCamera('3d', framed);
        }
      } else {
        const rect = renderer.viewRects().get(view);
        if (rect) {
          // The rects are backing-store pixels, the same unit the ortho
          // zoom works in; dividing by the pixel ratio would shrink the
          // fill on high-density displays.
          const framed = frameOrtho(VIEW_AXES[view], box, rect.width, rect.height, 0.5);
          // The depth coordinate stays, so the working plane for new
          // brushes does not jump.
          const camera = orthoCamera(view);
          const depth = VIEW_AXES[view] === 'xy' ? 2 : VIEW_AXES[view] === 'xz' ? 1 : 0;
          if (camera) framed.center[depth] = camera.center[depth];
          controller.setCamera(view, framed);
        }
      }
    };
    // T5.26: pushes the app's display-filter state into the renderer as
    // predicates; render/ cannot import app/, so the mapping happens here.
    const syncDisplayFilter = () => {
      const filter = app.displayFilter;
      const active = Object.values(filter).some(Boolean);
      renderer.setDisplayFilter(active ? (tex) => faceFiltered(tex, filter) : null, (node) => {
        // T5.28: layer-hidden nodes drop out regardless of the category
        // filters; layer-locked stays pickable-visible but unpickable.
        if (app.layerStateOf(node.id).hidden) return true;
        if (!active) return false;
        return (
          entityFiltered(node, filter) ||
          (node.kind === 'brush' && brushFullyFiltered(node, filter))
        );
      });
    };

    // T6.5: layer colours tint the 2D views. The detail tint wins inside
    // the cache; this predicate only maps a brush to its layer's colour.
    const syncLayerTint = () => {
      renderer.setBrushTint((node) => {
        const layer = app.layerOf(node.id);
        if (!layer?.color) return null;
        const hex = layer.color.replace('#', '');
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
        return [
          parseInt(hex.slice(0, 2), 16) / 255,
          parseInt(hex.slice(2, 4), 16) / 255,
          parseInt(hex.slice(4, 6), 16) / 255,
        ] as const;
      });
    };
    app.subscribe((event: { type: string }) => {
      if (event.type === 'layers') {
        syncDisplayFilter();
        syncLayerTint();
      }
    });
    syncDisplayFilter();
    syncLayerTint();

    const focusOrigin = () => {
      // T5.8: inside a scope the views centre on the scope's contents; at
      // the top level they centre on the world origin. 2D views keep zoom
      // and depth, the 3D camera frames the focus box.
      const box = (app.scope ? app.scopeBounds() : null) ?? {
        min: [-64, -64, -64],
        max: [64, 64, 64],
      };
      for (const view of VIEW_ORDER) {
        if (view === '3d') {
          const camera = perspectiveCamera();
          const rect = renderer.viewRects().get('3d');
          if (camera && rect) {
            const framed = framePerspective(
              box as never,
              rect.width / Math.max(1, rect.height),
              camera.yaw,
              camera.pitch,
              camera.fovY,
              0.5,
            );
            controller.setCamera('3d', framed);
          }
        } else {
          const camera = orthoCamera(view);
          if (!camera) continue;
          const axes = VIEW_AXES[view];
          const depthAxis = axes === 'xy' ? 2 : axes === 'xz' ? 1 : 0;
          const centre = [
            ((box.min[0] ?? 0) + (box.max[0] ?? 0)) / 2,
            ((box.min[1] ?? 0) + (box.max[1] ?? 0)) / 2,
            ((box.min[2] ?? 0) + (box.max[2] ?? 0)) / 2,
          ];
          const center = [...camera.center] as [number, number, number];
          for (let axis = 0; axis < 3; axis++) {
            if (axis !== depthAxis) center[axis] = centre[axis]!;
          }
          controller.setCamera(view, { ...camera, center });
        }
      }
    };
    // T6.3: the command handlers as a table typed over CommandId — a registry
    // entry without a handler is a type error here.
    const openGenerator = (kind: string) => {
      const definition = GENERATOR_DEFINITIONS.find((d) => d.kind === kind);
      if (definition) {
        setGeneratorDef(definition);
        setPaletteOpen(false);
      }
    };
    const activateTool = (tool: Parameters<typeof app.setToolMode>[0]) => {
      if (!pointerLocked) {
        app.setToolMode(tool);
      }
    };
    const commandHandlers: Record<CommandId, (event?: KeyboardEvent) => void> = {
      'new-map': () => {
        guardUnsaved(() => app.newDocument());
      },
      'close-map': () => {
        guardUnsaved(() => app.newDocument());
      },
      'open-map': () => {
        guardUnsaved(chooseMap);
      },
      save: () => {
        void app.saveProject();
      },
      'save-as': () => {
        setSaveAsOpen(true);
      },
      'export-map': () => {
        void app.exportMap();
      },
      'export-resources': () => {
        setExportOpen(true);
      },
      'game-data': () => {
        setGameDataOpen(true);
      },
      'import-textures': () => {
        setImportTexturesOpen(true);
      },
      'prefab-library': () => {
        setPrefabLibraryOpen(true);
      },
      settings: () => {
        setSettingsOpen(true);
      },
      undo: () => {
        app.undo();
      },
      redo: () => {
        app.redo();
      },
      'redo-y': () => {
        app.redo();
      },
      cut: () => {
        void app.cutSelection();
      },
      copy: () => {
        void app.copySelection();
      },
      paste: () => {
        // T5.16: the paste centres on the view under the pointer.
        // The 2D centre is the paste target; over the 3D view the paste
        // stays in place rather than landing at the camera.
        const view = hoveredView ?? activeView();
        const camera = view === '3d' ? null : orthoCamera(view);
        void app.pasteClipboard(
          camera ? ([...camera.center] as [number, number, number]) : undefined,
        );
      },
      duplicate: () => {
        app.duplicateSelection();
      },
      delete: () => {
        app.deleteSelection();
      },
      'delete-backspace': () => {
        app.deleteSelection();
      },
      hide: () => {
        app.hideSelection();
      },
      lock: () => {
        app.lockSelection();
      },
      unlock: () => {
        app.unlockSelection();
      },
      'unhide-all': () => {
        app.unhideAll();
      },
      group: () => {
        app.groupSelection();
      },
      ungroup: () => {
        app.ungroupSelection();
      },
      'toggle-group-pick': () => {
        if (!pointerLocked) {
          setGroupPick(app.toggleGroupPick());
        }
      },
      'csg-subtract': () => {
        app.csgSubtract();
      },
      'csg-intersect': () => {
        app.csgIntersect();
      },
      'csg-merge': () => {
        app.csgMerge();
      },
      'hollow-inward': () => {
        app.hollowSelection('inward', hollowThickness());
      },
      'hollow-outward': () => {
        app.hollowSelection('outward', hollowThickness());
      },
      'flip-x': () => {
        app.flipSelection(0);
      },
      'flip-y': () => {
        app.flipSelection(1);
      },
      'flip-z': () => {
        app.flipSelection(2);
      },
      'mirror-x': () => {
        app.mirrorSelection(0);
      },
      'mirror-y': () => {
        app.mirrorSelection(1);
      },
      'mirror-z': () => {
        app.mirrorSelection(2);
      },
      'rotate-90': () => {
        app.rotate90Selection();
      },
      'align-center': () => {
        app.alignSelection('center', alignView());
      },
      'align-top': () => {
        app.alignSelection('top', alignView());
      },
      'align-bottom': () => {
        app.alignSelection('bottom', alignView());
      },
      'align-left': () => {
        app.alignSelection('left', alignView());
      },
      'align-right': () => {
        app.alignSelection('right', alignView());
      },
      'grid-down': () => {
        stepGrid(-1);
      },
      'grid-up': () => {
        stepGrid(1);
      },
      'frame-selection': (event) => {
        // Space frames the selection in the hovered view (T15.5): it
        // fills about half of the view.
        frameSelection(event);
      },
      'focus-origin': () => {
        focusOrigin();
      },
      'scope-enter': () => {
        const group = [...app.selection].find((id) => app.document.nodes.get(id)?.kind === 'group');
        if (group && app.enterScope(group)) {
          if (scopeAutoCentre()) focusOrigin();
        }
      },
      'scope-exit': () => {
        app.exitScope();
      },
      'replace-texture': () => {
        const find = window.prompt('Replace texture named:');
        if (!find) return;
        const replace = window.prompt('Replace with texture:');
        if (!replace) return;
        app.replaceTexture(find, replace);
      },
      'copy-texture-alignment': () => {
        app.copyTextureAlignment();
      },
      'paste-texture-alignment': () => {
        app.pasteTextureAlignment();
      },
      'align-texture-adjacent': () => {
        app.alignTextureToAdjacent();
      },
      'jump-to-target': () => {
        app.jumpToTarget();
      },
      'make-detail': () => {
        app.setDetailOnSelection(true);
      },
      'make-structural': () => {
        app.setDetailOnSelection(false);
      },
      'select-all': () => {
        app.selectAll();
      },
      'select-invert': () => {
        app.invertSelection();
      },
      'select-by-texture': () => {
        app.selectByTexture();
      },
      'select-by-classname': () => {
        // T6.5: same window.prompt pattern as replace-texture.
        const classname = window.prompt('Select entities with classname:');
        if (classname) {
          const count = app.selectByClassname(classname);
          app.log('info', `Selected ${count} entities with classname ${classname}.`);
        }
      },
      'toggle-snap': () => {
        applySettingsChange({ snapEnabled: !snapEnabled() });
      },
      'toggle-entities': () => {
        applySettingsChange({ showEntities: !showEntities() });
      },
      'lock-2d-views': () => {
        applySettingsChange({ lock2dViews: !lock2dViews() });
      },
      'lock-3d-view': () => {
        applySettingsChange({ lock3dView: !lock3dView() });
      },
      'screenshot-view': () => {
        // T6.11: capture the view under the pointer, or the active view.
        void screenshotView(hoveredView ?? activeView());
      },
      'toggle-dimension-labels': () => {
        applySettingsChange({ dimensionLabels: !dimensionLabels() });
      },
      'select-touching': () => {
        app.selectTouching();
      },
      'select-inside': () => {
        app.selectInside();
      },
      'zoom-in': () => {
        const view = hoveredView ?? activeView();
        // T6.6f: in 3D zooming moves along the view direction, like the wheel.
        if (view === '3d') {
          const camera3d = perspectiveCamera();
          if (camera3d) controller.setCamera('3d', dollyPerspective(camera3d, wheelStep()));
          return;
        }
        const camera = orthoCamera(view);
        if (camera) {
          controller.setCamera(view, { ...camera, zoom: camera.zoom * 1.25 });
        }
      },
      'zoom-out': () => {
        const view = hoveredView ?? activeView();
        if (view === '3d') {
          const camera3d = perspectiveCamera();
          if (camera3d) controller.setCamera('3d', dollyPerspective(camera3d, -wheelStep()));
          return;
        }
        const camera = orthoCamera(view);
        if (camera) {
          controller.setCamera(view, { ...camera, zoom: camera.zoom * 0.8 });
        }
      },
      'load-leak-file': () => {
        leakInputElement?.click();
      },
      'clear-leak-display': () => {
        app.clearLeakDisplay();
        app.log('info', 'Leak display cleared.');
      },
      'next-leak': () => {
        // N steps the cameras along the leak path after a leaking compile.
        const point = app.nextLeakPoint();
        if (point) {
          for (const view of ['top', 'front', 'side'] as const) {
            const camera = controller.get(view);
            if (camera.kind === 'ortho') {
              controller.setCamera(view, { ...camera, center: [...point] });
            }
          }
        }
      },
      'toggle-theme': () => {
        toggleTheme();
      },
      'toggle-texture-lock': () => {
        app.setTextureLock(!app.textureLockEnabled);
      },
      'filter-clip': () => {
        app.toggleDisplayFilter('clip');
        syncDisplayFilter();
      },
      'filter-hintskip': () => {
        app.toggleDisplayFilter('hintSkip');
        syncDisplayFilter();
      },
      'filter-detail': () => {
        app.toggleDisplayFilter('detail');
        syncDisplayFilter();
      },
      'filter-liquids': () => {
        app.toggleDisplayFilter('liquids');
        syncDisplayFilter();
      },
      'filter-sky': () => {
        app.toggleDisplayFilter('sky');
        syncDisplayFilter();
      },
      'filter-triggers': () => {
        app.toggleDisplayFilter('triggers');
        syncDisplayFilter();
      },
      'filter-point-entities': () => {
        app.toggleDisplayFilter('pointEntities');
        syncDisplayFilter();
      },
      'toggle-portals': () => {
        app.togglePortals();
      },
      'clear-measure': () => {
        app.clearMeasure();
      },
      'command-palette': () => {
        setPaletteOpen((open) => !open);
      },
      'render-wireframe': () => {
        applySettingsChange({ renderStyle: 'wireframe' });
      },
      'render-flat': () => {
        applySettingsChange({ renderStyle: 'flat' });
      },
      'render-textured': () => {
        applySettingsChange({ renderStyle: 'textured' });
      },
      'render-lit': () => {
        applySettingsChange({ renderStyle: 'lit' });
      },
      'tool-select': () => {
        activateTool('select');
      },
      'tool-brush': () => {
        activateTool('brush');
      },
      'tool-entity': () => {
        activateTool('entity');
      },
      'tool-clip': () => {
        activateTool('clip');
      },
      'tool-measure': () => {
        activateTool('measure');
      },
      'generate-room': () => {
        openGenerator('room');
      },
      'generate-stairs': () => {
        openGenerator('stairs');
      },
      'generate-spiral-stairs': () => {
        openGenerator('spiral-stairs');
      },
      'generate-arch': () => {
        openGenerator('arch');
      },
      'tool-mirror': () => {
        activateTool('mirror');
      },
      'tool-rotate': () => {
        activateTool('rotate');
      },
      'tool-scale': () => {
        activateTool('scale');
      },
      'tool-vertex-edge': () => {
        activateTool('vertex');
      },
      'tool-face': () => {
        activateTool('face');
      },
      'tool-texture': () => {
        activateTool('texture');
      },
      'apply-texture': () => {
        app.applyCurrentTexture();
      },
      'fit-texture': () => {
        app.fitTextures();
      },
      'justify-texture-left': () => {
        app.justifyTextures('left');
      },
      'justify-texture-right': () => {
        app.justifyTextures('right');
      },
      'justify-texture-top': () => {
        app.justifyTextures('top');
      },
      'justify-texture-bottom': () => {
        app.justifyTextures('bottom');
      },
      'reset-texture': () => {
        app.resetTextures();
      },
      compile: () => {
        setCompileMenuOpen((open) => !open);
      },
    };
    runCommandRef = (command: CommandId, event?: KeyboardEvent) => {
      commandHandlers[command as CommandId]?.(event);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setViewMenu(null);
      }
      const maximized = functionKeys[event.key];
      if (maximized) {
        event.preventDefault();
        toggleMaximized(maximized);
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      // Fly keys come before every shortcut while the pointer is locked
      // (T15.2): otherwise S would be taken by the Select tool.
      const fly = flyKeyBinding(event.key, pointerLocked, flyBindings());
      if (fly) {
        flyKeys.add(fly);
        event.preventDefault();
        ensureMovement();
        return;
      }
      if (
        (app.activeTool === 'clip' || app.activeTool === 'mirror') &&
        (event.key === 'Enter' || event.key === 'Tab' || event.key === 'Escape') &&
        !pointerLocked
      ) {
        event.preventDefault();
        const output =
          app.activeTool === 'mirror' ? app.mirrorKey(event.key) : app.clipKey(event.key);
        renderer.setToolPreview(output.preview ?? [], output.invalid ?? []);
        if (output.guide !== undefined) {
          setClipGuide(output.guide ?? null);
        }
        return;
      }
      // Texture bookmarks (T375.6): Alt+digit stores the current texture in the
      // slot, digit alone selects the slot's texture without applying it.
      const digit = /^[1-8]$/.test(event.key) ? Number(event.key) - 1 : -1;
      if (digit >= 0 && !event.ctrlKey && !event.metaKey && !pointerLocked) {
        event.preventDefault();
        if (event.altKey) {
          const next = [...textureBookmarks()];
          next[digit] = app.currentTextureName;
          applySettingsChange({ textureBookmarks: next });
        } else {
          const name = textureBookmarks()[digit];
          if (name) {
            app.setCurrentTexture(name);
            setCurrentTexture(name);
          }
        }
        return;
      }
      // View depth clipping (T375.8): , and . halve/double the active 2D
      // view's depth slab in powers of two — qoole's [ ] moved here because
      // the brackets are the grid size in Joole.
      if (
        (event.key === ',' || event.key === '.') &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !pointerLocked
      ) {
        const view = activeView();
        if (view !== '3d') {
          event.preventDefault();
          const depth = controller.adjustDepth(view, event.key === ',' ? -1 : 1);
          if (depth !== null) {
            setViewDepths((previous) => ({
              ...previous,
              [view]: depth >= 65536 ? undefined : depth,
            }));
          }
        }
        return;
      }
      // Tab steps through the faces in the texture tool (T15.6) — the same
      // wrap-around order as the Properties ◀ ▶ buttons. The focus rule
      // keeps Tab for keyboard-focused controls.
      if (
        app.activeTool === 'texture' &&
        event.key === 'Tab' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !pointerLocked &&
        viewShortcutAllowed(event.target, viewport)
      ) {
        const focus = app.textureFocus();
        if (focus.brush) {
          event.preventDefault();
          app.stepTextureFocus(event.shiftKey ? -1 : 1);
          return;
        }
      }
      if (
        app.activeTool === 'texture' &&
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown')
      ) {
        if (app.textureArrow(event.key, event.shiftKey)) {
          event.preventDefault();
          return;
        }
      }
      // Arrow-key view scrolling (T5.9): with nothing selected and no other
      // arrow consumer, the arrows pan the 2D view under the pointer by an
      // eighth of its visible size. The texture tool keeps the arrows (D2);
      // the selection nudge is T5.18.
      if (
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown') &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !pointerLocked &&
        app.activeTool !== 'texture'
      ) {
        // T5.18 (D2): with a selection the arrows nudge it by one snap-grid
        // step in the view under the pointer instead of scrolling.
        if (app.selection.size > 0) {
          const view = hovered2dView();
          const axes = VIEW_AXES[view];
          const plane = axes === 'xy' ? 'xy' : axes === 'xz' ? 'xz' : 'yz';
          const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
          const dy = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
          event.preventDefault();
          app.nudgeSelection(plane, dx, dy);
          return;
        }
        const view = hovered2dView();
        const camera = orthoCamera(view);
        const rect = renderer.viewRects().get(view);
        if (camera && rect) {
          event.preventDefault();
          // The rects are backing-store pixels like the ortho zoom, so the
          // pan helper gets a pixel ratio of one.
          const step = Math.max(rect.width, rect.height) / 8;
          const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
          const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
          controller.setCamera(view, panOrtho(camera, dx, dy, 1));
        }
        return;
      }
      // Enter in Select opens the size input for the selection in the
      // hovered 2D view (T15.4).
      if (
        event.key === 'Enter' &&
        app.activeTool === 'select' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        !pointerLocked &&
        viewShortcutAllowed(event.target, viewport)
      ) {
        const view = hovered2dView();
        const prompt = app.selectionSizePrompt(VIEW_AXES[view]);
        if (prompt) {
          event.preventDefault();
          setSizePrompt({ mode: 'edit', view, point: prompt.center, initial: prompt.text });
          return;
        }
      }
      const command = resolveKeyCommand(
        {
          key: event.key,
          ctrl: event.ctrlKey || event.metaKey,
          shift: event.shiftKey,
          alt: event.altKey,
        },
        keyOverrides(),
      );
      if (command) {
        // Every resolved command is captured so the browser never performs
        // its own Ctrl/Cmd action, even when the command is a no-op.
        event.preventDefault();
        runCommandRef(command, event);
        return;
      }
    };
    const keyUp = (event: KeyboardEvent) => {
      flyKeys.delete(event.key.toLowerCase());
      if (flyKeys.size === 0) {
        stopMovement();
      }
    };
    const blur = () => {
      flyKeys.clear();
      pan = null;
      orbit = null;
      toolPointer = null;
      updateFlyState();
    };

    viewport.addEventListener('pointerdown', pointerDown);
    viewport.addEventListener('pointermove', pointerMove);
    viewport.addEventListener('pointerleave', clearToolFeedback);
    viewport.addEventListener('pointerup', pointerEnd);
    viewport.addEventListener('pointercancel', pointerEnd);
    viewport.addEventListener('wheel', wheel, { passive: false });
    viewport.addEventListener('contextmenu', contextMenu);
    document.addEventListener('pointerlockchange', pointerLockChange);
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', blur);

    const unsubscribe = app.subscribe((event) => {
      if (event.type === 'document' || event.type === 'selection') {
        setSelectionTick((tick) => tick + 1);
      }
      if (event.type === 'document') {
        setCanUndo(app.canUndo);
        setCanRedo(app.canRedo);
        setMapName(app.mapName);
        setCompiling(app.isCompiling);
        setCompileStage(app.compileStage);
        if (!event.patch) {
          setSizePrompt(null);
          controller.frame(renderer.bounds(), renderer.viewRects());
        }
      } else if (event.type === 'game') {
        setGameOpen(app.gameOpen);
        setGameSources(app.gameSourceList());
        setGameGhosts(app.registryGhosts());
        setTextureList(app.textureList());
      } else if (event.type === 'log') {
        setEntries(app.logEntries());
      } else if (event.type === 'grid') {
        setGridSize(app.gridSize);
      } else if (event.type === 'tool') {
        renderer.setToolPreview([]);
        renderer.setEditing(new Set());
        clearToolFeedback();
        if (untrack(sizePrompt)?.mode === 'create' && app.activeTool !== 'brush')
          setSizePrompt(null);
        if (untrack(sizePrompt)?.mode === 'edit' && app.activeTool !== 'select')
          setSizePrompt(null);
        setActiveTool(app.activeTool);
        setBrushPrimitive(app.brushPrimitive);
        setBrushSides(app.brushSides);
        setTextureLock(app.textureLockEnabled);
        setCurrentTexture(app.currentTextureName);
        if (event.source === 'user') {
          showToolHint();
        }
      }
      if (
        event.type === 'document' ||
        event.type === 'selection' ||
        event.type === 'tool' ||
        event.type === 'game'
      ) {
        setPanelVersion((v) => v + 1);
      }
      // The handle dots follow every document, selection and tool change
      // (T15.3): the end of a drag, undo and redo, choosing the tool.
      if (event.type === 'document' || event.type === 'selection' || event.type === 'tool') {
        setBookmarkVersion((v) => v + 1);
        updateCrosshair();
        renderer.setHandles(app.handleDots());
      }
      if (event.type === 'tool') {
        setClipGuide(app.activeTool === 'clip' ? app.clipGuideText() : null);
      }
      if (event.type === 'recent') {
        setRecentFiles(app.recentFileNames);
      }
      if (event.type === 'recovery') {
        setRecoveryAvailable(app.recoveryProject !== null);
      }
    });
    renderer.setMaximized(maximizedView());
    const initialFrame = requestAnimationFrame(() => {
      controller.frame(renderer.bounds(), renderer.viewRects());
    });

    return () => {
      cancelAnimationFrame(initialFrame);
      unsubscribe();
      viewport.removeEventListener('pointerdown', pointerDown);
      viewport.removeEventListener('pointermove', pointerMove);
      viewport.removeEventListener('pointerleave', clearToolFeedback);
      viewport.removeEventListener('pointerup', pointerEnd);
      viewport.removeEventListener('pointercancel', pointerEnd);
      viewport.removeEventListener('wheel', wheel);
      viewport.removeEventListener('contextmenu', contextMenu);
      document.removeEventListener('pointerlockchange', pointerLockChange);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', blur);
      stopMovement();
    };
  });

  // Colour overrides (T15.10): the current theme's changed tokens are written
  // as inline custom properties on the root element; everything reading the
  // design-system variables follows at once, and the renderer re-reads its
  // colours. Removing an override removes the property, so the token file's
  // value returns.
  createEffect(
    () => [theme(), colors()] as const,
    () => {
      const root = document.documentElement;
      for (const token of COLOR_TOKENS) {
        root.style.removeProperty(`--${token.name}`);
      }
      for (const [token, value] of Object.entries(colors()[theme()])) {
        root.style.setProperty(`--${token}`, value);
      }
      renderer.refreshColors();
    },
  );
  createEffect(
    () => [bottomCollapsed(), bottomHeight()] as const,
    () => {
      centerElement?.style.setProperty(
        '--bottom-panel-height',
        bottomCollapsed() ? 'calc(var(--size-titlebar) + 1px)' : `${bottomHeight()}px`,
      );
    },
  );
  // The persisted right-dock width must reach the CSS variable on startup as
  // well, not only during drags: without this effect the panel always opened
  // at the stylesheet default however it was sized (T16.4).
  createEffect(
    () => rightWidth(),
    () => {
      mainElement?.style.setProperty('--right-panel-width', `${rightWidth()}px`);
    },
  );
  createEffect(
    () => [bottomCollapsed(), bottomTab(), entries()] as const,
    () => {
      if (!bottomCollapsed() && bottomTab() === 'log') {
        setLogSeenId(newestLogId(entries()));
      }
    },
  );
  const visibleRightSections = () =>
    workspaceLayout().rightSections.filter((section) => section.visible);
  const rightSectionCollapsed = (id: RightSectionId) =>
    id === 'properties' ? propertiesCollapsed() : texturesCollapsed();
  const rightSectionStyle = (id: RightSectionId, index: number, count: number) => {
    if (rightSectionCollapsed(id)) return undefined;
    const other = visibleRightSections().find((section) => section.id !== id);
    if (count === 1 || (other && rightSectionCollapsed(other.id))) return { flex: '1' };
    return index === 0 ? { flex: 'none', height: `${dockSplit() * 100}%` } : { flex: '1' };
  };

  const renderRightSection = (id: RightSectionId) =>
    id === 'properties' ? (
      <DockSection
        title="Properties"
        testId="dock-properties"
        collapsed={propertiesCollapsed()}
        onToggle={() => {
          const next = !propertiesCollapsed();
          setPropertiesCollapsed(next);
          reportSetting('propertiesCollapsed', next);
        }}
      >
        <PropertiesPanel
          app={app}
          mapName={mapName()}
          gameOpen={gameOpen()}
          gameSourceCount={gameSources().length}
          version={panelVersion}
          texturePreview={texturePreview()}
          onToggleTexturePreview={() => {
            const next = !texturePreview();
            setTexturePreview(next);
            reportSetting('texturePreview', next);
          }}
        />
      </DockSection>
    ) : (
      <DockSection
        title="Textures"
        testId="dock-textures"
        collapsed={texturesCollapsed()}
        onToggle={() => {
          const next = !texturesCollapsed();
          setTexturesCollapsed(next);
          reportSetting('texturesCollapsed', next);
        }}
      >
        <div class={styles.textureControls}>
          <label class={styles.textureSliderLabel}>
            Thumbnail size
            <input
              type="range"
              min="32"
              max="128"
              step="16"
              value={thumbSize()}
              aria-label="Thumbnail size"
              data-testid="thumb-size-slider"
              onInput={(event) => {
                const next = Number(event.currentTarget.value);
                setThumbSize(next);
                reportSetting('thumbSize', next);
              }}
            />
          </label>
        </div>
        <Show
          when={gameOpen()}
          fallback={
            <div class={styles.texturePlaceholder} data-testid="texture-placeholder">
              Open a game folder to index textures.
            </div>
          }
        >
          <TextureBrowser
            entries={textureList()}
            inUse={() => app.texturesInUse()}
            selected={() => currentTexture()}
            thumbSize={thumbSize}
            onSelect={(name) => app.chooseTexture(name)}
            bookmarks={textureBookmarks}
            onBookmarkAssign={(slot, name) => {
              const next = [...textureBookmarks()];
              while (next.length < 8) next.push('');
              next[slot] = name;
              applySettingsChange({ textureBookmarks: next });
            }}
            load={(name) => app.loadTexture(name)}
            lists={textureLists}
            activeList={activeTextureList}
            onListFilter={(name) => setActiveTextureList(name)}
            onAddToList={(listName, texture) => {
              const lists = [...textureLists()];
              const existing = lists.findIndex((row) => row.name === listName);
              if (existing >= 0) {
                const row = lists[existing]!;
                if (!row.textures.includes(texture)) {
                  lists[existing] = { ...row, textures: [...row.textures, texture] };
                }
              } else {
                lists.push({ name: listName, textures: [texture] });
              }
              applySettingsChange({ textureLists: lists });
            }}
            onExportLists={() => {
              // T5.31: bookmarks and lists in one JSON file, as a download.
              const json = JSON.stringify(
                { version: 1, bookmarks: textureBookmarks(), lists: textureLists() },
                null,
                2,
              );
              const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
              const anchor = document.createElement('a');
              anchor.href = url;
              anchor.download = 'joole-textures.json';
              anchor.click();
              URL.revokeObjectURL(url);
            }}
            onImportLists={() => {
              const input = document.createElement('input');
              input.type = 'file';
              input.accept = '.json,application/json';
              input.onchange = async () => {
                const file = input.files?.[0];
                if (!file) return;
                try {
                  const parsed = JSON.parse(await file.text()) as {
                    bookmarks?: unknown;
                    lists?: unknown;
                  };
                  if (Array.isArray(parsed.bookmarks)) {
                    applySettingsChange({
                      textureBookmarks: parsed.bookmarks.filter(
                        (b): b is string => typeof b === 'string',
                      ),
                    });
                  }
                  if (Array.isArray(parsed.lists)) {
                    const lists = parsed.lists.filter(
                      (row): row is { name: string; textures: string[] } =>
                        typeof row === 'object' &&
                        row !== null &&
                        typeof (row as { name?: unknown }).name === 'string' &&
                        Array.isArray((row as { textures?: unknown }).textures),
                    );
                    applySettingsChange({ textureLists: lists });
                  }
                } catch {
                  // A broken file is simply not imported.
                }
              };
              input.click();
            }}
          />
        </Show>
      </DockSection>
    );

  // Texture animation ticker (T375.11): the Q2 engine steps texture chains at
  // 2 fps. The interval advances the renderer's frame only when the setting is
  // on and at least one in-use texture belongs to a discovered chain, so a map
  // without animated textures never pays a redraw — the draw-on-change loop
  // stays battery-friendly. Chain discovery scans lazily as a cheap no-op.
  {
    let frame = 0;
    const interval = setInterval(() => {
      if (!animatedTextures()) return;
      const inUse = app.texturesInUse();
      app.scanAnimLinks([...inUse]);
      const links = app.animLinks();
      let any = false;
      for (const name of inUse) {
        if (links.has(name)) {
          any = true;
          break;
        }
      }
      if (!any) return;
      frame += 1;
      renderer.setAnimChains(links);
      renderer.setAnimFrame(frame);
    }, 500);
    onCleanup(() => clearInterval(interval));
  }

  // T6.3/T6.4: the menu enabled and checked states, evaluated when a menu
  // renders. Selection-dependent items are fresh because menus close after
  // every action; the undo/redo icon buttons read the reactive signals.
  const commandEnabled = (id: CommandId): boolean => {
    const when = commandSpec(id)?.enabledWhen;
    switch (when) {
      case 'selection':
        return app.selection.size > 0;
      case 'undo':
        return canUndo();
      case 'redo':
        return canRedo();
      case 'leak':
        return app.leakPath !== null;
      case 'game-data':
        return app.gameOpen;
      case 'measure':
        // T6.6g: measuring needs no selection, only an existing tape.
        return app.measurePoints !== null;
      default:
        return true;
    }
  };
  const commandChecked = (id: CommandId): boolean | undefined => {
    switch (id) {
      case 'toggle-group-pick':
        return groupPick();
      case 'toggle-texture-lock':
        return textureLock();
      case 'toggle-snap':
        return snapEnabled();
      case 'toggle-entities':
        return showEntities();
      case 'lock-2d-views':
        return lock2dViews();
      case 'lock-3d-view':
        return lock3dView();
      case 'toggle-dimension-labels':
        return dimensionLabels();
      case 'toggle-portals':
        return app.portalsVisible;
      case 'render-wireframe':
        return renderStyle() === 'wireframe';
      case 'render-flat':
        return renderStyle() === 'flat';
      case 'render-textured':
        return renderStyle() === 'textured';
      case 'render-lit':
        return renderStyle() === 'lit';
      case 'filter-clip':
        return app.displayFilter.clip;
      case 'filter-hintskip':
        return app.displayFilter.hintSkip;
      case 'filter-detail':
        return app.displayFilter.detail;
      case 'filter-liquids':
        return app.displayFilter.liquids;
      case 'filter-sky':
        return app.displayFilter.sky;
      case 'filter-triggers':
        return app.displayFilter.triggers;
      case 'filter-point-entities':
        return app.displayFilter.pointEntities;
      default:
        return undefined;
    }
  };

  return (
    <div class={styles.shell} data-testid="editor-shell">
      <Toolbar
        keyOverrides={keyOverrides()}
        recentFiles={recentFiles()}
        onOpenRecent={(name) => guardUnsaved(() => void openRecent(name))}
        gridSize={gridSize()}
        scale={toolbarScale()}
        theme={theme()}
        gameOpen={gameOpen()}
        onCommand={(id) => runCommandRef(id)}
        commandEnabled={commandEnabled}
        commandChecked={commandChecked}
        onGridSize={(size) => app.setGridSize(size)}
        textureLock={textureLock()}
        activeTool={activeTool()}
        brushPrimitive={brushPrimitive()}
        brushSides={brushSides()}
        onBrushPrimitive={(kind, sides) => app.setBrushPrimitive(kind, sides)}
      />
      <div
        class={[styles.main, { [styles.mainNoRightDock!]: !workspaceLayout().rightDockVisible }]}
        ref={(el) => (mainElement = el)}
      >
        <div
          class={[
            styles.center,
            {
              [styles.centerCollapsed!]: bottomCollapsed(),
              [styles.centerNoBottomDock!]: !workspaceLayout().bottomDockVisible,
            },
          ]}
          ref={(el) => (centerElement = el)}
        >
          <div
            class={styles.viewport}
            tabindex="0"
            aria-label="Editor views"
            data-testid="viewport-area"
            onDragOver={(event) => {
              if (event.dataTransfer?.types.includes('application/x-joole-prefab')) {
                event.preventDefault();
              }
            }}
            onDrop={(event) => {
              const name = event.dataTransfer?.getData('application/x-joole-prefab');
              if (!name) return;
              event.preventDefault();
              const hit = hitView(event.clientX, event.clientY);
              if (!hit || hit.view === '3d') {
                // The 3D view has no ground-plane projection here; place at origin.
                void app.insertPrefab(name);
                return;
              }
              const camera = orthoCamera(hit.view);
              if (!camera) {
                void app.insertPrefab(name);
                return;
              }
              const world = orthoWorldPoint(camera, hit.point, hit.size, hit.ratio);
              const grid = app.gridSize;
              const snapped = world.map((v) => Math.round(v / grid) * grid) as [
                number,
                number,
                number,
              ];
              void app.insertPrefab(name, snapped);
            }}
            ref={(el) => {
              viewportElement = el;
              if (canvasElement.parentElement !== el) {
                el.prepend(canvasElement);
              }
            }}
          >
            <Show when={compileMenuOpen()}>
              <div
                class={styles.compileMenu}
                role="menu"
                aria-label="Compile options"
                data-viewport-overlay
              >
                <label class={styles.compileOption}>
                  VIS
                  <select
                    data-testid="compile-vis"
                    value={compileVis()}
                    onChange={(event) =>
                      setCompileVis(event.currentTarget.value as 'off' | 'fast' | 'full')
                    }
                  >
                    <option value="off">Off</option>
                    <option value="fast">Fast</option>
                    <option value="full">Full</option>
                  </select>
                </label>
                <label class={styles.compileOption}>
                  Lighting
                  <select
                    data-testid="compile-lighting"
                    value={compileLighting()}
                    onChange={(event) =>
                      setCompileLighting(event.currentTarget.value as 'off' | 'normal' | 'final')
                    }
                  >
                    <option value="off">Off</option>
                    <option value="normal">Normal</option>
                    <option value="final">Final</option>
                  </select>
                </label>
                <button
                  type="button"
                  role="menuitem"
                  class={styles.contextMenuItem}
                  data-testid="compile-start"
                  disabled={compiling()}
                  onClick={() => startCompile()}
                >
                  Compile
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class={styles.contextMenuItem}
                  data-testid="load-leak"
                  onClick={() => {
                    setCompileMenuOpen(false);
                    leakInputElement?.click();
                  }}
                >
                  Load Leak File…
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class={styles.contextMenuItem}
                  data-testid="clear-leak"
                  onClick={() => {
                    setCompileMenuOpen(false);
                    app.clearLeakDisplay();
                    app.log('info', 'Leak display cleared.');
                  }}
                >
                  Clear Leak Display
                </button>
              </div>
            </Show>
            <Show when={compiling()}>
              <div class={styles.compileStatus} data-testid="compile-status" data-viewport-overlay>
                <span class={styles.compileSpinner} aria-hidden="true" />
                <span>Compiling: {compileStage() ?? 'preparing'}</span>
                <button
                  type="button"
                  data-testid="compile-cancel"
                  onClick={() => app.cancelCompile()}
                >
                  Cancel
                </button>
              </div>
            </Show>

            <div class={styles.titleLayer} aria-hidden="false">
              <For each={VIEW_ORDER}>
                {(view) => (
                  <header
                    class={[
                      styles.viewTitle,
                      styles[`view-${view}`],
                      {
                        [styles.active as string]: activeView() === view,
                        [styles.hidden as string]:
                          maximizedView() !== null && maximizedView() !== view,
                        [styles.maximized as string]: maximizedView() === view,
                      },
                    ]}
                    data-testid={`view-title-${view}`}
                  >
                    <span>
                      {viewLabels[view]}
                      {showBrushInfo() && viewDepths()[view] !== undefined
                        ? ` · depth ${viewDepths()[view]}`
                        : ''}
                    </span>
                    <button
                      type="button"
                      data-viewport-overlay
                      class={styles.renderStyle}
                      title="Screenshot view"
                      data-testid={`screenshot-${view}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void screenshotView(view);
                      }}
                    >
                      📷
                    </button>
                    <Show when={groupPick()}>
                      <span class={styles.groupChip} data-testid="group-pick-chip">
                        Group
                      </span>
                    </Show>
                    <Show when={showCoordinates() || (measure() && showBrushInfo())}>
                      <span class={styles.coordinates}>
                        {measure() && view === activeView() && showBrushInfo()
                          ? `${Math.round(measure()!.max[0]! - measure()!.min[0]!)} × ${Math.round(measure()!.max[1]! - measure()!.min[1]!)} × ${Math.round(measure()!.max[2]! - measure()!.min[2]!)}`
                          : showCoordinates()
                            ? coordinates()[view]
                            : ''}
                      </span>
                    </Show>
                    <Show when={view === '3d'}>
                      <button
                        type="button"
                        data-viewport-overlay
                        class={styles.renderStyle}
                        title="Camera bookmarks"
                        data-testid="camera-bookmarks"
                        onClick={(event) => {
                          event.stopPropagation();
                          setBookmarksOpen((open) => !open);
                        }}
                      >
                        ⌖
                      </button>
                      <Show when={bookmarksOpen()}>
                        <div
                          class={styles.bookmarkMenu}
                          data-testid="bookmark-menu"
                          data-viewport-overlay
                          ref={(el) => {
                            el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
                          }}
                        >
                          <button
                            type="button"
                            class={styles.contextMenuItem}
                            data-testid="bookmark-add"
                            onClick={() => {
                              const name = window.prompt('Bookmark name');
                              const camera = perspectiveCamera();
                              if (name && camera) {
                                app.addCameraBookmark(
                                  name,
                                  camera.position,
                                  camera.yaw,
                                  camera.pitch,
                                );
                                setBookmarkVersion((v) => v + 1);
                              }
                            }}
                          >
                            Add bookmark
                          </button>
                          <For each={(bookmarkVersion(), [...app.cameraBookmarks])}>
                            {(bookmark) => (
                              <div class={styles.bookmarkRow}>
                                <button
                                  type="button"
                                  class={styles.contextMenuItem}
                                  onClick={() => {
                                    const current = perspectiveCamera();
                                    controller.setCamera('3d', {
                                      kind: 'perspective',
                                      position: [...bookmark.position] as [number, number, number],
                                      yaw: bookmark.yaw,
                                      pitch: bookmark.pitch,
                                      fovY: current?.fovY ?? 75,
                                      near: current?.near ?? 1,
                                      far: current?.far ?? 65536,
                                    });
                                    setBookmarksOpen(false);
                                  }}
                                >
                                  {bookmark.name}
                                </button>
                                <button
                                  type="button"
                                  class={styles.contextMenuItem}
                                  title="Rename"
                                  onClick={() => {
                                    const next = window.prompt('Bookmark name', bookmark.name);
                                    if (next && app.renameCameraBookmark(bookmark.name, next))
                                      setBookmarkVersion((v) => v + 1);
                                  }}
                                >
                                  ✎
                                </button>
                                <button
                                  type="button"
                                  class={styles.contextMenuItem}
                                  title="Delete"
                                  onClick={() => {
                                    app.removeCameraBookmark(bookmark.name);
                                    setBookmarkVersion((v) => v + 1);
                                  }}
                                >
                                  ×
                                </button>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                      <button
                        type="button"
                        data-viewport-overlay
                        class={styles.renderStyle}
                        title="3D render style — click to cycle wireframe, flat, textured, lit"
                        data-testid="render-style"
                        onClick={(event) => {
                          event.stopPropagation();
                          const order = ['wireframe', 'flat', 'textured', 'lit'] as const;
                          const next = order[(order.indexOf(renderStyle()) + 1) % order.length]!;
                          applySettingsChange({ renderStyle: next });
                        }}
                      >
                        {renderStyle() === 'wireframe'
                          ? 'W'
                          : renderStyle() === 'flat'
                            ? 'F'
                            : renderStyle() === 'textured'
                              ? 'T'
                              : 'L'}
                      </button>
                    </Show>
                    <span class={styles.titleSpacer} />
                    <button
                      type="button"
                      data-viewport-overlay
                      aria-label={
                        maximizedView() === view
                          ? `Restore ${viewLabels[view]}`
                          : `Maximize ${viewLabels[view]}`
                      }
                      title={
                        maximizedView() === view
                          ? `Restore ${viewLabels[view]}`
                          : `Maximize ${viewLabels[view]}`
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleMaximized(view);
                      }}
                    >
                      <Icon name={maximizedView() === view ? 'minimize' : 'maximize'} />
                    </button>
                  </header>
                )}
              </For>
            </div>
            <Show when={viewMenu()}>
              {(menu) => (
                <div
                  class={styles.contextMenu}
                  role="menu"
                  aria-label="View actions"
                  data-testid="view-context-menu"
                  style={{ left: `${menu().x}px`, top: `${menu().y}px` }}
                  ref={(el) => {
                    el.addEventListener('pointerdown', (event) => event.stopPropagation());
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    class={styles.contextMenuItem}
                    onClick={() => {
                      setViewMenu(null);
                      setEntityMenu(null);
                      app.setToolMode('brush');
                    }}
                  >
                    Add Brush
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    class={styles.contextMenuItem}
                    onClick={() => {
                      const point = menu().point;
                      setViewMenu(null);
                      setEntityMenu(null);
                      app.addEntityAt('info_player_start', point);
                    }}
                  >
                    Add Player Start
                  </button>
                  <Show when={!entityMenu()}>
                    <button
                      type="button"
                      role="menuitem"
                      class={styles.contextMenuItem}
                      data-testid="menu-add-entity"
                      onClick={() => setEntityMenu({ mode: 'add', category: null })}
                    >
                      Add Entity →
                    </button>
                    <Show
                      when={[...app.selection].some(
                        (id) => app.document.nodes.get(id)?.kind === 'brush',
                      )}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        class={styles.contextMenuItem}
                        data-testid="menu-apply-entity"
                        onClick={() => setEntityMenu({ mode: 'apply', category: null })}
                      >
                        Apply Entity →
                      </button>
                    </Show>
                  </Show>
                  <Show when={entityMenu()}>
                    {(sub) => (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          class={styles.contextMenuItem}
                          onClick={() => {
                            if (sub().category) {
                              setEntityMenu({ mode: sub().mode, category: null });
                            } else {
                              setEntityMenu(null);
                            }
                          }}
                        >
                          ← Back
                        </button>
                        <For each={sub().category === null ? entityCategories() : []}>
                          {([category]) => (
                            <button
                              type="button"
                              role="menuitem"
                              class={styles.contextMenuItem}
                              onClick={() => setEntityMenu({ mode: sub().mode, category })}
                            >
                              {category} →
                            </button>
                          )}
                        </For>
                        <For
                          each={
                            sub().category !== null
                              ? (entityCategories().find(([c]) => c === sub().category)?.[1] ?? [])
                              : []
                          }
                        >
                          {(classname) => (
                            <button
                              type="button"
                              role="menuitem"
                              class={styles.contextMenuItem}
                              data-testid={`menu-class-${classname}`}
                              onClick={() => {
                                const point = menu().point;
                                const mode = sub().mode;
                                setViewMenu(null);
                                setEntityMenu(null);
                                if (mode === 'add') {
                                  app.setCurrentEntityClass(classname);
                                  app.addEntityAt(classname, point);
                                } else {
                                  app.convertSelectionToEntity(classname);
                                }
                              }}
                            >
                              {classname}
                            </button>
                          )}
                        </For>
                      </>
                    )}
                  </Show>
                </div>
              )}
            </Show>
            <MeasureOverlay
              measure={() => {
                // T6.12: a drag's own measure box wins; otherwise the
                // selection's extents show when the setting is on.
                const dragged = measure();
                if (dragged) return dragged;
                if (!dimensionLabels()) return null;
                selectionTick();
                const box = app.selectionBounds();
                return box ? { min: box.min, max: box.max } : null;
              }}
              camera={orthoCamera}
              rects={() => renderer.viewRects()}
              ratio={() => renderer.backingRatio()}
            />
            <Show when={sizePrompt()}>
              {(prompt) => {
                const place = untrack(() => viewPointCss(prompt().view, prompt().point));
                return (
                  <Show when={place}>
                    {(at) => (
                      <SizeInput
                        x={at().x}
                        y={at().y}
                        bounds={at().bounds}
                        initial={prompt().initial}
                        placeholder={app.lastBrushSize || '128 128 64'}
                        onSubmit={submitSize}
                        onCancel={() => {
                          setSizePrompt(null);
                          viewportElement?.focus();
                        }}
                      />
                    )}
                  </Show>
                );
              }}
            </Show>
            <Show when={clipGuide()}>
              {(text) => (
                <div class={styles.clipGuide} data-testid="clip-guide">
                  {text()}
                </div>
              )}
            </Show>
            <Show when={toolHint()}>
              {(hint) => (
                <ToolHint
                  name={hint().name}
                  shortcut={hint().shortcut}
                  description={hint().description}
                  icon={hint().icon}
                />
              )}
            </Show>
          </div>
          <Show when={workspaceLayout().bottomDockVisible && !bottomCollapsed()}>
            <div
              class={[styles.splitter, styles.horizontalSplitter]}
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize bottom panel"
              aria-valuenow={bottomHeight()}
              tabindex="0"
              onPointerDown={(event) => beginSplitterDrag(event, 'horizontal')}
              onKeyDown={(event) => splitterKey(event, 'horizontal')}
            />
          </Show>
          <div class={styles.statusStrip} data-testid="status-strip">
            <Show when={showCoordinates()}>
              <span data-testid="status-selection">{selectionStatusText()}</span>
            </Show>
            <span class={styles.statusFile} data-testid="status-file">
              {fileStatusText()}
            </span>
          </div>
          <Show when={workspaceLayout().bottomDockVisible}>
            <section
              class={[styles.bottomPanel, { [styles.collapsed!]: bottomCollapsed() }]}
              aria-label="Textures and log"
            >
              <PanelTabs
                selected={bottomTab()}
                tabs={workspaceLayout()
                  .bottomTabs.filter((tab) => tab.visible)
                  .map((tab) => tab.id)}
                maximized={maximizedView()}
                collapsed={bottomCollapsed()}
                newErrors={
                  bottomCollapsed() || bottomTab() !== 'log'
                    ? countNewErrors(entries(), logSeenId())
                    : 0
                }
                onSelect={(tab) => {
                  selectBottomTab(tab);
                  if (bottomCollapsed()) {
                    setBottomCollapsed(false);
                    reportSetting('bottomCollapsed', false);
                  }
                }}
                onView={toggleMaximized}
                onToggleCollapsed={() => {
                  const next = !bottomCollapsed();
                  setBottomCollapsed(next);
                  reportSetting('bottomCollapsed', next);
                }}
              />
              <Show when={!bottomCollapsed()}>
                <Show when={bottomTab() === 'tree'}>
                  <TreeView
                    app={app}
                    version={panelVersion}
                    sort={treeSort}
                    onSortChange={(sort) => applySettingsChange({ treeSort: sort })}
                  />
                </Show>
                <Show when={bottomTab() === 'prefabs'}>
                  <PrefabBrowser
                    app={app}
                    version={panelVersion}
                    onOpenLibrary={() => setPrefabLibraryOpen(true)}
                  />
                </Show>
                <Show when={bottomTab() === 'layers'}>
                  <LayersPanel app={app} version={panelVersion} />
                </Show>
                <Show when={bottomTab() === 'problems'}>
                  <div
                    data-testid="problems-panel"
                    style="overflow-y: auto; height: 100%; font-size: 12px;"
                  >
                    <For each={app.mapProblems()}>
                      {(problem) => (
                        <div
                          style={{
                            padding: '2px 6px',
                            cursor: problem.nodeId ? 'pointer' : 'default',
                            color: problem.severity === 'error' ? '#f66' : '#fc6',
                          }}
                          onClick={() => {
                            if (problem.nodeId) {
                              app.setSelection([problem.nodeId]);
                              const box = app.selectionBounds();
                              if (box) {
                                const cx = (box.min[0] + box.max[0]) / 2;
                                const cy = (box.min[1] + box.max[1]) / 2;
                                const cz = (box.min[2] + box.max[2]) / 2;
                                for (const view of ['top', 'front', 'side'] as const) {
                                  const camera = orthoCamera(view);
                                  if (!camera) continue;
                                  controller.setCamera(view, { ...camera, center: [cx, cy, cz] });
                                }
                              }
                            }
                          }}
                        >
                          {problem.message}
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
                <Show when={bottomTab() === 'log'}>
                  <LogPanel
                    entries={entries()}
                    onCopy={() => {
                      const text = entries()
                        .map((entry) => `${entry.level}: ${entry.text}`)
                        .join('\n');
                      void navigator.clipboard?.writeText(text);
                    }}
                    onClear={() => app.clearLog()}
                  />
                </Show>
              </Show>
            </section>
          </Show>
        </div>
        <Show when={workspaceLayout().rightDockVisible}>
          <>
            <div
              class={[styles.splitter, styles.verticalSplitter]}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize properties panel"
              aria-valuenow={rightWidth()}
              tabindex="0"
              onPointerDown={(event) => beginSplitterDrag(event, 'vertical')}
              onKeyDown={(event) => splitterKey(event, 'vertical')}
            />
            <aside
              class={styles.dock}
              aria-label="Properties and textures"
              ref={(el) => (dockElement = el)}
            >
              <For each={visibleRightSections()}>
                {(section, index) => (
                  <>
                    <div
                      class={[styles.dockSectionWrap, { [styles.dockSectionAfter!]: index() > 0 }]}
                      style={rightSectionStyle(section.id, index(), visibleRightSections().length)}
                      data-testid={
                        section.id === 'textures' ? 'dock-textures-wrap' : `dock-${section.id}-wrap`
                      }
                    >
                      {renderRightSection(section.id)}
                    </div>
                    <Show
                      when={
                        index() === 0 &&
                        visibleRightSections().length === 2 &&
                        !propertiesCollapsed() &&
                        !texturesCollapsed()
                      }
                    >
                      <div
                        class={[styles.splitter, styles.horizontalSplitter]}
                        role="separator"
                        aria-orientation="horizontal"
                        aria-label="Resize dock sections"
                        aria-valuenow={Math.round(dockSplit() * 100)}
                        tabindex="0"
                        onPointerDown={beginDockSplitterDrag}
                        onKeyDown={dockSplitterKey}
                      />
                    </Show>
                  </>
                )}
              </For>
            </aside>
          </>
        </Show>
      </div>
      <Show when={settingsOpen()}>
        <SettingsWindow
          values={{
            theme: theme(),
            wheelStep: wheelStep(),
            hollowThickness: hollowThickness(),
            rotationSnap: rotationSnap(),
            gridVisible: gridVisible(),
            gridMajorEvery: gridMajorEvery(),
            compileArgsQbsp: compileArgsQbsp(),
            compileArgsVis: compileArgsVis(),
            compileArgsRad: compileArgsRad(),
            detailTint: detailTint(),
            scopeAutoCentre: scopeAutoCentre(),
            scopeHideOutside: scopeHideOutside(),
            snapSize: snapSize(),
            snapEnabled: snapEnabled(),
            showCoordinates: showCoordinates(),
            showBrushInfo: showBrushInfo(),
            scopeRelativeCoords: scopeRelativeCoords(),
            invertMouse: invertMouse(),
            orbitCrosshair: orbitCrosshair(),
            undoLevels: undoLevels(),
            flySpeed: flySpeed(),
            animatedTextures: animatedTextures(),
            flyKeys: flyBindings(),
            showEntities: showEntities(),
            mouseLookSensitivity: mouseLook(),
            gridSize: gridSize(),
            thumbSize: thumbSize(),
            showToolOverlay: showToolOverlay(),
            groupCsgResults: groupCsgResults(),
            handleSize: handleSize(),
            toolbarScale: toolbarScale(),
            // T6.6h: these seven were missing, so the window showed wrong
            // values (the Lit fields read as zero).
            renderStyle: renderStyle(),
            treeSort: treeSort(),
            texturePreview: texturePreview(),
            dimensionLabels: dimensionLabels(),
            litGrid: litControls.grid,
            litAmbient: litControls.ambient,
            litBrightness: litControls.brightness,
            lock2dViews: lock2dViews(),
            lock3dView: lock3dView(),
          }}
          keyOverrides={keyOverrides()}
          colors={colors()}
          layout={workspaceLayout()}
          layouts={namedLayouts()}
          activeLayoutId={activeLayoutId()}
          currentLayoutSnapshot={currentLayoutSnapshot}
          defaultLayoutSnapshot={DEFAULT_LAYOUT_SNAPSHOT}
          geometry={settingsWindowGeometry()}
          onGeometry={(rect) => saveWindowGeometry('settings', rect)}
          onChange={applySettingsChange}
          onResetColors={() => applySettingsChange({ colors: { dark: {}, light: {} } })}
          onClose={() => setSettingsOpen(false)}
        />
      </Show>
      <Show when={importTexturesOpen()}>
        <ImportTexturesWindow
          geometry={parseWindowRect(initialSettings?.windows?.['import-textures'])}
          onGeometry={(rect) => saveWindowGeometry('import-textures', rect)}
          palette={app.paletteBytes ?? new Uint8Array(768)}
          existingIn={(directory) => app.textureNamesIn(directory)}
          quantise={(input) => app.quantiseImportedTexture(input)}
          store={(files) => app.storeImportedTextures(files)}
          log={(kind, message) => app.log(kind, message)}
          onClose={() => setImportTexturesOpen(false)}
        />
      </Show>
      <Show when={prefabLibraryOpen()}>
        <PrefabLibraryWindow
          app={app}
          version={panelVersion}
          geometry={parseWindowRect(initialSettings?.windows?.['prefab-library'])}
          onGeometry={(rect) => saveWindowGeometry('prefab-library', rect)}
          onClose={() => setPrefabLibraryOpen(false)}
        />
      </Show>
      <Show when={unsavedAction()}>
        {(action) => (
          <Dialog
            title="Unsaved changes"
            onClose={() => setUnsavedAction(null)}
            testId="unsaved-dialog"
          >
            <p>The document has unsaved changes.</p>
            <div class={styles.unsavedActions}>
              <button
                type="button"
                data-testid="unsaved-save"
                onClick={() => {
                  const run = action();
                  setUnsavedAction(null);
                  void app.saveProject().then((saved) => {
                    if (saved) {
                      run();
                    }
                  });
                }}
              >
                Save
              </button>
              <button
                type="button"
                data-testid="unsaved-discard"
                onClick={() => {
                  const run = action();
                  setUnsavedAction(null);
                  run();
                }}
              >
                Don't Save
              </button>
              <button
                type="button"
                data-testid="unsaved-cancel"
                onClick={() => setUnsavedAction(null)}
              >
                Cancel
              </button>
            </div>
          </Dialog>
        )}
      </Show>
      <Show when={recoveryAvailable()}>
        <div
          class={styles.recoveryPrompt}
          role="alertdialog"
          aria-label="Recover autosave"
          data-testid="recovery-prompt"
        >
          <strong>Recover unsaved work?</strong>
          <span>An autosaved project is available.</span>
          <button type="button" onClick={() => guardUnsaved(() => void app.acceptRecovery())}>
            Recover
          </button>
          <button type="button" onClick={() => void app.discardRecovery()}>
            Discard
          </button>
        </div>
      </Show>
      <Show when={props.pwa?.updateAvailable()}>
        <div
          class={styles.recoveryPrompt}
          role="alertdialog"
          aria-label="Update available"
          data-testid="update-prompt"
        >
          <strong>A new version of Joole is ready.</strong>
          <span>Reload to use it. Your work is autosaved.</span>
          <button type="button" onClick={() => props.pwa?.reload()}>
            Reload
          </button>
        </div>
      </Show>
      <Show when={generatorDef()}>
        <GeneratorDialog
          definition={generatorDef()!}
          onGenerate={(kind, params) => app.insertGenerated(kind, params)}
          onClose={() => setGeneratorDef(null)}
        />
      </Show>
      <Show when={saveAsOpen()}>
        <SaveAsDialog
          currentName={app.mapName}
          onClose={() => setSaveAsOpen(false)}
          onSave={(name) => void app.saveProjectAs(name)}
        />
      </Show>
      <Show when={paletteOpen()}>
        <CommandPalette
          keyOverrides={keyOverrides()}
          onClose={() => setPaletteOpen(false)}
          onRun={(command) => runCommandRef(command)}
        />
      </Show>
      <Show when={exportOpen()}>
        <ExportResourcesDialog
          summary={app.resourceSummary()}
          onClose={() => setExportOpen(false)}
          onExport={(options) => void app.exportResources(options)}
        />
      </Show>
      <Show when={gameDataOpen()}>
        <GameDataDialog
          sources={gameSources()}
          ghosts={gameGhosts()}
          onRemoveGhost={(id) => app.removeRegistryGhost(id)}
          onReconnect={app.hasReconnect ? () => void app.reconnectGameData() : undefined}
          onClearCached={app.hasClearCached ? () => void app.clearCachedGameData() : undefined}
          onRefresh={app.hasRefresh ? (id) => void app.refreshGameSource(id) : undefined}
          onClose={() => setGameDataOpen(false)}
          onAddGameFolder={chooseGameFolder}
          onAddPaks={() => {
            if (app.canPickLinkedPaks) {
              void app.openPakPicker();
            } else {
              pakInput?.click();
            }
          }}
          onRemove={(id) => void app.removeGameSource(id)}
          onMove={(id, direction) => void app.moveGameSource(id, direction)}
          onSetEnabled={(id, enabled) => void app.setGameSourceEnabled(id, enabled)}
          onAddDirectory={() => {
            if (app.canPickLinkedDirectory) {
              void app.openDirectoryPicker();
            } else {
              dirInput?.click();
            }
          }}
          onSetMount={(id, mount) => void app.setGameSourceMount(id, mount)}
        />
      </Show>
      <input
        ref={(el) => (gameInput = el)}
        class={styles.fileInput}
        type="file"
        aria-label="Choose game folder"
        data-testid="game-directory-input"
        webkitdirectory=""
        onChange={(event) => {
          const input = event.currentTarget;
          if (input.files) {
            void app.openGameFiles(input.files);
          }
          input.value = '';
        }}
      />
      <input
        ref={(el) => (pakInput = el)}
        class={styles.fileInput}
        type="file"
        accept=".pak,.pkz"
        multiple
        aria-label="Choose pak files"
        data-testid="pak-input"
        onChange={(event) => {
          const input = event.currentTarget;
          if (input.files && input.files.length > 0) {
            void app.openPakFiles(input.files);
          }
          input.value = '';
        }}
      />
      <input
        ref={(el) => (dirInput = el)}
        class={styles.fileInput}
        type="file"
        aria-label="Choose texture directory"
        data-testid="directory-input"
        webkitdirectory=""
        onChange={(event) => {
          const input = event.currentTarget;
          if (input.files && input.files.length > 0) {
            void app.addDirectoryFiles(input.files);
          }
          input.value = '';
        }}
      />
      <input
        ref={(el) => (mapInput = el)}
        class={styles.fileInput}
        type="file"
        accept=".map,.qle,.joole.json,.bsp"
        aria-label="Choose map"
        data-testid="map-input"
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (file) {
            guardUnsaved(() => void app.openMapFile(file));
          }
          input.value = '';
        }}
      />
      <input
        type="file"
        accept=".lin,.pts"
        class={styles.fileInput}
        ref={(el) => (leakInputElement = el)}
        data-testid="leak-input"
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (file) {
            void (async () => {
              try {
                // T6.13: `.lin` and `.pts` share the one-point-per-line
                // pointfile layout, verified against qbsp3's leakfile.c.
                const points = parsePts(await file.text());
                if (points.length === 0) throw new Error('empty pointfile');
                app.loadLeakPoints(points as [number, number, number][]);
                app.log(
                  'ok',
                  `Leak path loaded from ${file.name} (${points.length} points). N steps the camera along it.`,
                );
              } catch (error) {
                app.log(
                  'error',
                  `Not a leak file: ${error instanceof Error ? error.message : error}`,
                );
              }
            })();
          }
          input.value = '';
        }}
      />
    </div>
  );
}
