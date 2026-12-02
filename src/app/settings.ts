import { COLOR_TOKENS, isHexColor } from './colors';
import {
  DEFAULT_WORKSPACE_LAYOUT,
  normalizeNamedLayouts,
  normalizeWorkspaceLayout,
  type NamedLayout,
  type WorkspaceLayout,
} from './layout';

/**
 * The persisted editor settings (T1.12): one typed object with defaults.
 * Unknown keys survive a round trip, so a newer build's settings are not
 * lost when an older build saves its own.
 */
export interface EditorSettings {
  readonly gridSize: number;
  /** The right dock's width in CSS pixels. */
  readonly rightWidth: number;
  /** The bottom panel's height in CSS pixels. */
  readonly bottomHeight: number;
  /** The vertical splitter position inside the right dock, as a fraction. */
  readonly dockSplit: number;
  /** The Properties section of the right dock is collapsed. */
  readonly propertiesCollapsed: boolean;
  /** The Textures section of the right dock is collapsed. */
  readonly texturesCollapsed: boolean;
  /** The texture thumbnail size in CSS pixels. */
  readonly thumbSize: number;
  /** The UI theme. */
  readonly theme: 'dark' | 'light';
  /** The 3D wheel step in units per notch (T1.15). */
  readonly wheelStep: number;
  /** The wall thickness hollow operations use, in units (T375.2). */
  readonly hollowThickness: number;
  /** The rotation snap angle in degrees; zero disables snapping (T375.3). */
  readonly rotationSnap: number;
  /** Point-entity wireframes render in the views (T375.7). */
  readonly showEntities: boolean;
  /** Named user-curated texture lists, shown as browser filters (T5.31). */
  readonly textureLists: readonly { readonly name: string; readonly textures: readonly string[] }[];
  /** Texture bookmark slots 1–8; an empty string is an empty slot (T375.6). */
  readonly textureBookmarks: readonly string[];
  /** Fly-mode movement speed in units per second (T375.10). */
  readonly flySpeed: number;
  /** Texture chains animate in the 3D view at the Q2 engine's 2 fps (T375.11). */
  readonly animatedTextures: boolean;
  /** The fly-mode key bindings as lowercased KeyboardEvent.key values (T375.10). */
  readonly flyKeys: {
    readonly forward: string;
    readonly back: string;
    readonly left: string;
    readonly right: string;
    readonly up: string;
    readonly down: string;
  };
  /** The mouse-look sensitivity in degrees per pixel (T1.15). */
  readonly mouseLookSensitivity: number;
  /** The tool overlay is visible (T1.16). */
  readonly showToolOverlay: boolean;
  /** Hollow and Subtract group their fragments (T1.14). */
  readonly groupCsgResults: boolean;
  /** The idle vertex/edge/face handle dot diameter in CSS pixels (T15.3). */
  readonly handleSize: number;
  /** The whole-toolbar scale factor, 1–3 (T3.9). */
  readonly toolbarScale: number;
  /** The Properties texture preview is visible (T35.4). */
  readonly texturePreview: boolean;
  /** The bottom panel shows only its tab strip (T15.9). */
  readonly bottomCollapsed: boolean;
  /** The bounded arrangement of docks, sections, tabs and maximized viewport (T2.7). */
  readonly layout: WorkspaceLayout;
  /** Saved named arrangements (T2.8). */
  readonly layouts: readonly NamedLayout[];
  /** The last applied named layout, or null for a customized/default arrangement. */
  readonly activeLayoutId: string | null;
  /** Extra compiler arguments per tool, appended to the built ones (T5.43). */
  readonly compileArgsQbsp: string;
  readonly compileArgsVis: string;
  readonly compileArgsRad: string;
  /** Tint all-detail brushes in the 2D views (T5.35). */
  readonly detailTint: boolean;
  /** Centre the views on a scope when entering it (T5.25). */
  readonly scopeAutoCentre: boolean;
  /** Hide instead of dim everything outside the scope (T5.25). */
  readonly scopeHideOutside: boolean;
  /** Persistent dimension labels on the selection in the 2D views (T6.12). */
  readonly dimensionLabels: boolean;
  /** Locked 2D views share one focus point and zoom (T6.10). */
  readonly lock2dViews: boolean;
  /** The 3D camera follows the shared focus point (T6.10). */
  readonly lock3dView: boolean;
  /** Persisted floating-window geometry per window id (T6.7). */
  readonly windows: Record<string, { x: number; y: number; width: number; height: number }>;
  /** Tree ordering: document order, or sorted by name/position (T5.24). */
  readonly treeSort: 'document' | 'name' | 'x' | 'y' | 'z';
  /** Grid lines on/off (T5.15). */
  readonly gridVisible: boolean;
  /** A thick grid line every N lines (T5.15). */
  readonly gridMajorEvery: number;
  /** Snap step; zero follows the display grid (T5.14). */
  readonly snapSize: number;
  /** Grid snapping on/off; Alt suppresses it per drag either way (T5.13). */
  readonly snapEnabled: boolean;
  /** Coordinate readout in the view titles (T5.11). */
  readonly showCoordinates: boolean;
  /** Brush info — depth slab and measure readout — in the view titles (T5.11). */
  readonly showBrushInfo: boolean;
  /** Show coordinates relative to the scope's bounds minimum (T5.11). */
  readonly scopeRelativeCoords: boolean;
  /** Invert the mouse Y axis in fly look and orbit drags (T5.10). */
  readonly invertMouse: boolean;
  /** Crosshair at the 3D orbit pivot (T5.10). */
  readonly orbitCrosshair: boolean;
  /** The 3D render style (T5.7). */
  readonly renderStyle: 'wireframe' | 'flat' | 'textured' | 'lit';
  /** Lit preview tessellation grid in world units (T6.20). */
  readonly litGrid: number;
  /** Ambient light level 0–1 of the Lit preview (T6.20). */
  readonly litAmbient: number;
  /** Brightness scale of the direct light in the Lit preview (T6.20). */
  readonly litBrightness: number;
  /** Undo+redo entry cap; 0 is unlimited (T5.6). */
  readonly undoLevels: number;
  /** Key-binding overrides per command id; an empty string unbinds (T5.1). */
  readonly keyOverrides: Record<string, string>;
  /** Colour overrides per theme, only the changed tokens (T15.10). */
  readonly colors: {
    readonly dark: Record<string, string>;
    readonly light: Record<string, string>;
  };
  readonly [key: string]: unknown;
}

export const DEFAULT_SETTINGS: EditorSettings = {
  gridSize: 8,
  rightWidth: 320,
  bottomHeight: 160,
  dockSplit: 0.5,
  propertiesCollapsed: false,
  texturesCollapsed: false,
  thumbSize: 64,
  theme: 'dark',
  wheelStep: 64,
  mouseLookSensitivity: 0.15,
  showToolOverlay: true,
  groupCsgResults: true,
  handleSize: 14,
  hollowThickness: 8,
  rotationSnap: 15,
  showEntities: true,
  textureLists: [],
  textureBookmarks: ['', '', '', '', '', '', '', ''],
  flySpeed: 256,
  animatedTextures: true,
  flyKeys: { forward: 'w', back: 's', left: 'a', right: 'd', up: ' ', down: 'control' },
  toolbarScale: 1,
  texturePreview: true,
  bottomCollapsed: true,
  layout: DEFAULT_WORKSPACE_LAYOUT,
  layouts: [],
  activeLayoutId: null,
  compileArgsQbsp: '',
  compileArgsVis: '',
  compileArgsRad: '',
  dimensionLabels: false,
  lock2dViews: false,
  lock3dView: false,
  windows: {},
  detailTint: true,
  scopeAutoCentre: false,
  scopeHideOutside: false,
  treeSort: 'document',
  gridVisible: true,
  gridMajorEvery: 8,
  snapSize: 0,
  snapEnabled: true,
  showCoordinates: true,
  showBrushInfo: true,
  scopeRelativeCoords: false,
  invertMouse: false,
  orbitCrosshair: false,
  renderStyle: 'textured',
  litGrid: 64,
  litAmbient: 0.06,
  litBrightness: 0.004,
  undoLevels: 0,
  keyOverrides: {},
  colors: { dark: {}, light: {} },
};

function num(min: number, max: number) {
  return (value: unknown) => typeof value === 'number' && value >= min && value <= max;
}

const checks: Record<string, (value: unknown) => boolean> = {
  gridSize: (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 256,
  rightWidth: num(224, 640),
  bottomHeight: num(96, 640),
  dockSplit: num(0.15, 0.85),
  compileArgsQbsp: (value) => typeof value === 'string',
  compileArgsVis: (value) => typeof value === 'string',
  compileArgsRad: (value) => typeof value === 'string',
  detailTint: (value) => typeof value === 'boolean',
  windows: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
  dimensionLabels: (value) => typeof value === 'boolean',
  lock2dViews: (value) => typeof value === 'boolean',
  lock3dView: (value) => typeof value === 'boolean',
  scopeAutoCentre: (value) => typeof value === 'boolean',
  scopeHideOutside: (value) => typeof value === 'boolean',
  treeSort: (value) =>
    value === 'document' || value === 'name' || value === 'x' || value === 'y' || value === 'z',
  gridVisible: (value) => typeof value === 'boolean',
  gridMajorEvery: (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 64,
  snapSize: (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 256,
  snapEnabled: (value) => typeof value === 'boolean',
  showCoordinates: (value) => typeof value === 'boolean',
  showBrushInfo: (value) => typeof value === 'boolean',
  scopeRelativeCoords: (value) => typeof value === 'boolean',
  invertMouse: (value) => typeof value === 'boolean',
  orbitCrosshair: (value) => typeof value === 'boolean',
  renderStyle: (value) =>
    value === 'wireframe' || value === 'flat' || value === 'textured' || value === 'lit',
  litGrid: (value) => typeof value === 'number' && value >= 8 && value <= 512,
  litAmbient: (value) => typeof value === 'number' && value >= 0 && value <= 1,
  litBrightness: (value) => typeof value === 'number' && value > 0 && value <= 1,
  undoLevels: (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10000,
  keyOverrides: (value) =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value as Record<string, unknown>).every(
      ([id, chord]) =>
        typeof id === 'string' &&
        typeof chord === 'string' &&
        (chord === '' || /^((ctrl\+)?(shift\+)?|shift\+ctrl\+)?\S+$/.test(chord)),
    ),
  propertiesCollapsed: (value) => typeof value === 'boolean',
  bottomCollapsed: (value) => typeof value === 'boolean',
  colors: (value) => {
    if (!value || typeof value !== 'object') {
      return false;
    }
    const themes = value as Record<string, unknown>;
    for (const theme of ['dark', 'light']) {
      if (!(theme in themes) || typeof themes[theme] !== 'object' || themes[theme] === null) {
        return false;
      }
    }
    return true;
  },
  texturesCollapsed: (value) => typeof value === 'boolean',
  thumbSize: (value) => typeof value === 'number' && value >= 32 && value <= 128,
  theme: (value) => value === 'dark' || value === 'light',
  wheelStep: num(8, 512),
  mouseLookSensitivity: num(0.02, 1),
  showToolOverlay: (value) => typeof value === 'boolean',
  groupCsgResults: (value) => typeof value === 'boolean',
  handleSize: num(7, 28),
  hollowThickness: num(1, 64),
  rotationSnap: num(0, 180),
  showEntities: (value) => typeof value === 'boolean',
  textureLists: (value) =>
    Array.isArray(value) &&
    value.every(
      (entry) =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { name?: unknown }).name === 'string' &&
        Array.isArray((entry as { textures?: unknown }).textures) &&
        (entry as { textures: unknown[] }).textures.every((tex) => typeof tex === 'string'),
    ),
  textureBookmarks: (value) =>
    Array.isArray(value) && value.length <= 8 && value.every((entry) => typeof entry === 'string'),
  flySpeed: num(16, 4096),
  animatedTextures: (value) => typeof value === 'boolean',
  flyKeys: (value) =>
    typeof value === 'object' &&
    value !== null &&
    ['forward', 'back', 'left', 'right', 'up', 'down'].every(
      (action) => typeof (value as Record<string, unknown>)[action] === 'string',
    ),
  toolbarScale: num(1, 3),
  texturePreview: (value) => typeof value === 'boolean',
  layout: (value) => !!value && typeof value === 'object',
  layouts: (value) => Array.isArray(value),
  activeLayoutId: (value) => typeof value === 'string' || value === null,
};

/**
 * Validates a stored object field by field: invalid values fall back to
 * their defaults and unknown keys are kept as they are.
 */
export function parseSettings(stored: unknown): EditorSettings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  if (stored && typeof stored === 'object') {
    for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
      const check = checks[key];
      if (check) {
        out[key] = check(value) ? value : DEFAULT_SETTINGS[key as keyof EditorSettings];
      } else {
        out[key] = value;
      }
    }
  }
  // The nested colour map keeps only known tokens with valid hex values, so a
  // corrupt or foreign entry cannot break the color inputs (T15.10).
  const raw = out['colors'] as Record<string, unknown>;
  const clean: Record<string, Record<string, string>> = { dark: {}, light: {} };
  for (const theme of ['dark', 'light'] as const) {
    const entries = raw[theme];
    if (entries && typeof entries === 'object') {
      for (const [token, color] of Object.entries(entries as Record<string, unknown>)) {
        if (COLOR_TOKENS.some((t) => t.name === token) && isHexColor(color)) {
          clean[theme]![token] = color.toLowerCase();
        }
      }
    }
  }
  out['colors'] = clean;
  out['layout'] = normalizeWorkspaceLayout(out['layout']);
  const layouts = normalizeNamedLayouts(out['layouts']);
  out['layouts'] = layouts;
  out['activeLayoutId'] = layouts.some((layout) => layout.id === out['activeLayoutId'])
    ? out['activeLayoutId']
    : null;
  return out as EditorSettings;
}

/** A merge-safe partial update: only the given keys change. */
export function updateSettings(
  settings: EditorSettings,
  partial: Partial<EditorSettings>,
): EditorSettings {
  return parseSettings({ ...settings, ...partial });
}
