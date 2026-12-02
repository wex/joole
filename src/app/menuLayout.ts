import type { CommandId } from './commands';

/**
 * The menu structure (T6.4): which commands each menu shows, in order, with
 * the groups separated by a divider. The toolbar renders the menus straight
 * from this table, so a new command is one entry here plus its registry
 * entry and handler. Ids are typed as `CommandId`, so a renamed or missing
 * command fails the typecheck. A command not in any menu must carry
 * `paletteOnly` in the registry; the unit test pins the coverage.
 */
export interface MenuSpec {
  readonly id: 'file' | 'edit' | 'select' | 'tools' | 'texture' | 'view' | 'compile';
  readonly title: string;
  readonly groups: readonly (readonly CommandId[])[];
}

export const MENUS: readonly MenuSpec[] = [
  {
    id: 'file',
    title: 'File',
    groups: [
      ['new-map', 'close-map', 'open-map'],
      ['save', 'save-as', 'export-map', 'export-resources'],
      ['game-data', 'import-textures'],
      ['settings'],
    ],
  },
  {
    id: 'edit',
    title: 'Edit',
    groups: [
      ['undo', 'redo'],
      ['cut', 'copy', 'paste', 'duplicate', 'delete'],
      ['group', 'ungroup', 'toggle-group-pick', 'scope-enter', 'scope-exit'],
      ['hide', 'lock', 'unlock', 'unhide-all'],
      ['make-detail', 'make-structural'],
      ['jump-to-target'],
      ['clear-measure'],
    ],
  },
  {
    id: 'select',
    title: 'Select',
    groups: [
      [
        'select-all',
        'select-invert',
        'select-by-texture',
        'select-by-classname',
        'select-touching',
        'select-inside',
      ],
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    groups: [
      [
        'tool-select',
        'tool-brush',
        'tool-entity',
        'tool-clip',
        'tool-mirror',
        'tool-rotate',
        'tool-scale',
        'tool-vertex-edge',
        'tool-face',
        'tool-texture',
        'tool-measure',
      ],
      ['csg-subtract', 'csg-merge', 'csg-intersect', 'hollow-inward', 'hollow-outward'],
      ['prefab-library'],
      ['flip-x', 'flip-y', 'flip-z', 'mirror-x', 'mirror-y', 'mirror-z', 'rotate-90'],
      ['align-center', 'align-top', 'align-bottom', 'align-left', 'align-right'],
      ['generate-room', 'generate-stairs', 'generate-spiral-stairs', 'generate-arch'],
    ],
  },
  {
    id: 'texture',
    title: 'Texture',
    groups: [
      ['apply-texture', 'fit-texture', 'reset-texture'],
      [
        'justify-texture-left',
        'justify-texture-right',
        'justify-texture-top',
        'justify-texture-bottom',
      ],
      ['copy-texture-alignment', 'paste-texture-alignment', 'align-texture-adjacent'],
      ['replace-texture'],
    ],
  },
  {
    id: 'view',
    title: 'View',
    groups: [
      ['zoom-in', 'zoom-out', 'frame-selection', 'focus-origin', 'grid-down', 'grid-up'],
      ['render-wireframe', 'render-flat', 'render-textured', 'render-lit'],
      [
        'filter-clip',
        'filter-hintskip',
        'filter-detail',
        'filter-liquids',
        'filter-sky',
        'filter-triggers',
        'filter-point-entities',
      ],
      ['toggle-portals'],
      [
        'toggle-texture-lock',
        'toggle-theme',
        'toggle-snap',
        'toggle-entities',
        'lock-2d-views',
        'lock-3d-view',
        'screenshot-view',
        'toggle-dimension-labels',
      ],
      ['next-leak', 'load-leak-file', 'clear-leak-display'],
      ['command-palette'],
    ],
  },
];
