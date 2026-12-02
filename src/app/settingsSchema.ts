/**
 * T6.8: the settings schema — every simple setting described as data, so
 * the settings window renders it instead of hand-written JSX. A setting
 * has a category (the sidebar page), a section inside the category, a
 * label, help text, a control and search keywords.
 *
 * The Layout, Colors and Keys categories are custom panes and their keys
 * are not in the schema; neither is internal workspace state. The test
 * next to this file asserts the partition stays complete.
 */

export type SettingsCategory =
  'general' | 'views' | 'grid' | 'tools' | 'textures' | 'compile' | 'layout' | 'colors' | 'keys';

export const CATEGORY_LABELS: Record<SettingsCategory, string> = {
  general: 'General',
  views: 'Views',
  grid: 'Grid and Snap',
  tools: 'Tools',
  textures: 'Textures',
  compile: 'Compile',
  layout: 'Layout',
  colors: 'Colors',
  keys: 'Keys',
};

export type SettingsControl =
  | { readonly type: 'toggle' }
  | { readonly type: 'number'; readonly min: number; readonly max: number; readonly step: number }
  | { readonly type: 'select'; readonly options: readonly { value: string; label: string }[] }
  | { readonly type: 'text'; readonly placeholder?: string };

export interface SettingsEntry {
  readonly key: string;
  readonly category: SettingsCategory;
  readonly section: string;
  readonly label: string;
  readonly help: string;
  readonly control: SettingsControl;
  readonly keywords: readonly string[];
}

const toggle = (type: 'toggle' = 'toggle') => ({ type }) as const;
const num = (min: number, max: number, step = 1) => ({ type: 'number', min, max, step }) as const;
const select = (options: readonly { value: string; label: string }[]) =>
  ({ type: 'select', options }) as const;
const text = (placeholder = '') => ({ type: 'text', placeholder }) as const;

export const SETTINGS_SCHEMA: readonly SettingsEntry[] = [
  // General
  {
    key: 'theme',
    category: 'general',
    section: 'Appearance',
    label: 'Theme',
    help: 'The UI colour theme.',
    control: select([
      { value: 'dark', label: 'Dark' },
      { value: 'light', label: 'Light' },
    ]),
    keywords: ['dark', 'light', 'colors'],
  },
  {
    key: 'toolbarScale',
    category: 'general',
    section: 'Appearance',
    label: 'Toolbar scale',
    help: 'Scale factor of the whole toolbar, 1–3.',
    control: num(1, 3, 0.25),
    keywords: ['size', 'icons', 'zoom'],
  },
  {
    key: 'treeSort',
    category: 'general',
    section: 'Tree',
    label: 'Tree ordering',
    help: 'How the scene tree sorts its nodes.',
    control: select([
      { value: 'document', label: 'Document order' },
      { value: 'name', label: 'Name' },
      { value: 'x', label: 'Position X' },
      { value: 'y', label: 'Position Y' },
      { value: 'z', label: 'Position Z' },
    ]),
    keywords: ['sort', 'order', 'scene'],
  },
  {
    key: 'undoLevels',
    category: 'general',
    section: 'Editing',
    label: 'Undo levels',
    help: 'Cap on undo+redo entries; zero is unlimited.',
    control: num(0, 10000),
    keywords: ['history', 'redo', 'memory'],
  },

  // Views
  {
    key: 'renderStyle',
    category: 'views',
    section: '3D view',
    label: 'Render style',
    help: 'How the 3D view draws the world.',
    control: select([
      { value: 'wireframe', label: 'Wireframe' },
      { value: 'flat', label: 'Flat' },
      { value: 'textured', label: 'Textured' },
      { value: 'lit', label: 'Lit' },
    ]),
    keywords: ['shading', 'wireframe', 'textured', 'lit', 'lighting'],
  },
  {
    key: 'litGrid',
    category: 'views',
    section: '3D view',
    label: 'Lit grid',
    help: 'Tessellation grid of the Lit preview in world units. Smaller is smoother and slower; the meshes are rebuilt on the next change.',
    control: num(8, 512, 8),
    keywords: ['lighting', 'tessellation', 'preview'],
  },
  {
    key: 'litAmbient',
    category: 'views',
    section: '3D view',
    label: 'Lit ambient',
    help: 'Light added everywhere in the Lit preview, 0 to 1.',
    control: num(0, 1, 0.01),
    keywords: ['lighting', 'ambient', 'preview'],
  },
  {
    key: 'litBrightness',
    category: 'views',
    section: '3D view',
    label: 'Lit brightness',
    help: 'Scale of the direct light in the Lit preview. qrad intensities are large; the default suits the 300 of a default light.',
    control: num(0.0001, 1, 0.0005),
    keywords: ['lighting', 'brightness', 'preview'],
  },
  {
    key: 'animatedTextures',
    category: 'views',
    section: '3D view',
    label: 'Animated textures',
    help: 'Texture chains animate in the 3D view at the Q2 engine’s 2 fps.',
    control: toggle(),
    keywords: ['animation', 'scroll'],
  },
  {
    key: 'detailTint',
    category: 'views',
    section: '2D views',
    label: 'Tint detail brushes',
    help: 'All-detail brushes draw tinted in the 2D views.',
    control: toggle(),
    keywords: ['detail', 'structural', 'green'],
  },
  {
    key: 'showEntities',
    category: 'views',
    section: '2D views',
    label: 'Show entities',
    help: 'Point-entity wireframes render in the views.',
    control: toggle(),
    keywords: ['hide', 'entity'],
  },
  {
    key: 'showCoordinates',
    category: 'views',
    section: 'View titles',
    label: 'Coordinates',
    help: 'Coordinate readout in the view titles.',
    control: toggle(),
    keywords: ['readout', 'position'],
  },
  {
    key: 'showBrushInfo',
    category: 'views',
    section: 'View titles',
    label: 'Brush info',
    help: 'Depth slab and measure readout in the view titles.',
    control: toggle(),
    keywords: ['measure', 'slab'],
  },
  {
    key: 'scopeRelativeCoords',
    category: 'views',
    section: 'View titles',
    label: 'Scope-relative coordinates',
    help: 'Show coordinates relative to the scope’s bounds minimum.',
    control: toggle(),
    keywords: ['origin', 'scope'],
  },
  {
    key: 'handleSize',
    category: 'views',
    section: '2D views',
    label: 'Handle size',
    help: 'The idle vertex, edge and face handle dot diameter in pixels.',
    control: num(7, 28),
    keywords: ['vertex', 'dot', 'handles'],
  },
  {
    key: 'wheelStep',
    category: 'views',
    section: 'Navigation',
    label: 'Wheel step',
    help: 'The 3D wheel step in units per notch.',
    control: num(8, 512),
    keywords: ['zoom', 'scroll', 'mouse'],
  },
  {
    key: 'mouseLookSensitivity',
    category: 'views',
    section: 'Navigation',
    label: 'Mouse-look sensitivity',
    help: 'Degrees per pixel in mouse look.',
    control: num(0.02, 1, 0.01),
    keywords: ['sensitivity', 'look', 'camera'],
  },
  {
    key: 'invertMouse',
    category: 'views',
    section: 'Navigation',
    label: 'Invert mouse Y',
    help: 'Invert the mouse Y axis in fly look and orbit drags.',
    control: toggle(),
    keywords: ['invert', 'axis', 'camera'],
  },
  {
    key: 'orbitCrosshair',
    category: 'views',
    section: 'Navigation',
    label: 'Orbit crosshair',
    help: 'Crosshair at the 3D orbit pivot.',
    control: toggle(),
    keywords: ['pivot', 'camera'],
  },
  {
    key: 'dimensionLabels',
    category: 'views',
    section: '2D views',
    label: 'Dimension labels',
    help: 'Show the selection bounds’ extents in the 2D views while nothing is being dragged.',
    control: toggle(),
    keywords: ['dimensions', 'size', 'measure', 'extents'],
  },
  {
    key: 'lock2dViews',
    category: 'views',
    section: 'Linked views',
    label: 'Lock 2D views',
    help: 'The 2D views share one focus point and zoom; panning one centres the others.',
    control: toggle(),
    keywords: ['link', 'lock', 'focus', 'sync'],
  },
  {
    key: 'lock3dView',
    category: 'views',
    section: 'Linked views',
    label: 'Lock 3D view',
    help: 'The 3D camera keeps its orientation and distance but follows the shared focus point.',
    control: toggle(),
    keywords: ['link', 'lock', 'focus', 'camera'],
  },
  {
    key: 'flySpeed',
    category: 'views',
    section: 'Navigation',
    label: 'Fly speed',
    help: 'Fly-mode movement speed in units per second.',
    control: num(16, 4096),
    keywords: ['fly', 'camera', 'speed'],
  },
  {
    key: 'scopeAutoCentre',
    category: 'views',
    section: 'Scopes',
    label: 'Centre on scope entry',
    help: 'Centre the views on a scope when entering it.',
    control: toggle(),
    keywords: ['group', 'center', 'focus'],
  },
  {
    key: 'scopeHideOutside',
    category: 'views',
    section: 'Scopes',
    label: 'Hide outside scope',
    help: 'Hide instead of dim everything outside the scope.',
    control: toggle(),
    keywords: ['dim', 'isolate', 'group'],
  },

  // Grid and Snap
  {
    key: 'gridSize',
    category: 'grid',
    section: 'Grid',
    label: 'Grid size',
    help: 'The display grid step in units.',
    control: num(1, 256),
    keywords: ['spacing', 'units'],
  },
  {
    key: 'gridVisible',
    category: 'grid',
    section: 'Grid',
    label: 'Show grid',
    help: 'Grid lines in the 2D views.',
    control: toggle(),
    keywords: ['lines', 'visible'],
  },
  {
    key: 'gridMajorEvery',
    category: 'grid',
    section: 'Grid',
    label: 'Major line every',
    help: 'A thick grid line every N lines.',
    control: num(1, 64),
    keywords: ['thick', 'major'],
  },
  {
    key: 'snapEnabled',
    category: 'grid',
    section: 'Snap',
    label: 'Snap to grid',
    help: 'Grid snapping; Alt suppresses it per drag either way.',
    control: toggle(),
    keywords: ['snap', 'grid'],
  },
  {
    key: 'snapSize',
    category: 'grid',
    section: 'Snap',
    label: 'Snap size',
    help: 'Snap step in units; zero follows the display grid.',
    control: num(0, 256),
    keywords: ['snap', 'step'],
  },

  // Tools
  {
    key: 'showToolOverlay',
    category: 'tools',
    section: 'Editing',
    label: 'Tool overlay',
    help: 'The tool overlay is visible.',
    control: toggle(),
    keywords: ['handles', 'overlay'],
  },
  {
    key: 'groupCsgResults',
    category: 'tools',
    section: 'Editing',
    label: 'Group CSG results',
    help: 'Hollow and Subtract group their fragments.',
    control: toggle(),
    keywords: ['hollow', 'subtract', 'group'],
  },
  {
    key: 'hollowThickness',
    category: 'tools',
    section: 'Editing',
    label: 'Hollow thickness',
    help: 'The wall thickness hollow operations use, in units.',
    control: num(1, 64),
    keywords: ['wall', 'hollow'],
  },
  {
    key: 'rotationSnap',
    category: 'tools',
    section: 'Editing',
    label: 'Rotation snap',
    help: 'The rotation snap angle in degrees; zero disables snapping.',
    control: num(0, 180),
    keywords: ['rotate', 'angle', 'degrees'],
  },

  // Textures
  {
    key: 'thumbSize',
    category: 'textures',
    section: 'Browser',
    label: 'Thumbnail size',
    help: 'The texture thumbnail size in pixels.',
    control: num(32, 128),
    keywords: ['thumbnails', 'preview'],
  },
  {
    key: 'texturePreview',
    category: 'textures',
    section: 'Browser',
    label: 'Properties preview',
    help: 'The Properties texture preview is visible.',
    control: toggle(),
    keywords: ['preview', 'properties'],
  },

  // Compile
  {
    key: 'compileArgsQbsp',
    category: 'compile',
    section: 'Extra arguments',
    label: 'qbsp3 arguments',
    help: 'Extra arguments appended to the built qbsp3 command line.',
    control: text('-leaktest'),
    keywords: ['qbsp', 'compile', 'flags'],
  },
  {
    key: 'compileArgsVis',
    category: 'compile',
    section: 'Extra arguments',
    label: 'qvis3 arguments',
    help: 'Extra arguments appended to the built qvis3 command line.',
    control: text(''),
    keywords: ['vis', 'compile', 'flags'],
  },
  {
    key: 'compileArgsRad',
    category: 'compile',
    section: 'Extra arguments',
    label: 'qrad3 arguments',
    help: 'Extra arguments appended to the built qrad3 command line.',
    control: text(''),
    keywords: ['rad', 'light', 'flags'],
  },
];

/**
 * Settings keys that are not schema entries: custom panes (layout, colors,
 * keys) and internal workspace state. The completeness test asserts every
 * `EditorSettings` key is either here or in the schema.
 */
export const CUSTOM_SETTINGS_KEYS: readonly string[] = [
  // Layout pane and internal workspace state
  'layout',
  'layouts',
  'activeLayoutId',
  'rightWidth',
  'bottomHeight',
  'dockSplit',
  'propertiesCollapsed',
  'texturesCollapsed',
  'bottomCollapsed',
  // Colors pane
  'colors',
  // Keys pane and fly keys
  'keyOverrides',
  'flyKeys',
  // Window geometry persistence (T6.7)
  'windows',
  // Texture lists and bookmarks have their own editing UI in the browser
  'textureLists',
  'textureBookmarks',
];

/** Filters schema entries by a search string across label, help and keywords. */
export function searchSettings(query: string): readonly SettingsEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return SETTINGS_SCHEMA;
  return SETTINGS_SCHEMA.filter((entry) => {
    const haystack = [entry.label, entry.help, entry.section, ...entry.keywords]
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((word) => haystack.includes(word));
  });
}
