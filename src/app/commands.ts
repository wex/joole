import type { ShortcutInput } from './shortcuts';
/**
 * The command registry (T5.1). Every editor command has exactly one
 * entry here: id, title, category and default key binding. The keymap,
 * the menus, the command palette and the Keys settings tab all read
 * this list, so a new command is one entry instead of four edits.
 *
 * The registry is metadata only: the handlers live in the shell,
 * which resolves a command id through the effective keymap and runs
 * the matching handler. Command ids are stable strings — the existing
 * shortcut actions keep their names — because user key overrides in
 * the settings refer to them.
 */
export interface CommandSpec {
  readonly id: string;
  readonly title: string;
  readonly category: 'file' | 'edit' | 'view' | 'tool' | 'texture' | 'compile' | 'game';
  /** The default binding as a canonical chord, or none when unbound. */
  readonly defaultKey?: string;
  /**
   * The menu the command appears in (T6.4); ordering and grouping come from
   * `menuLayout.ts`. Commands without a menu must be marked `paletteOnly`,
   * so nothing is unreachable by accident.
   */
  readonly menu?: 'file' | 'edit' | 'select' | 'tools' | 'texture' | 'view' | 'compile';
  /** Not in a menu: reachable from the palette, its key binding or a dedicated control. */
  readonly paletteOnly?: boolean;
  /** When the command is enabled; the shell evaluates the predicate (T6.3). */
  readonly enabledWhen?: 'selection' | 'undo' | 'redo' | 'leak' | 'game-data' | 'measure';
}

/**
 * A canonical chord is `[ctrl+][shift+]<key>` with a lowercased single
 * letter or the exact `KeyboardEvent.key` name, for example `ctrl+z`,
 * `shift+g`, `[` or `delete`. Alt bindings are not supported: the
 * browser reserves many of them. `ctrl` covers Cmd on macOS, the same
 * normalisation the shell applies today.
 */
export function chordOf(input: ShortcutInput): string | null {
  if (input.alt) {
    return null;
  }
  const key = input.key.toLowerCase();
  if (input.ctrl && input.shift) {
    return `ctrl+shift+${key}`;
  }
  if (input.ctrl) {
    return `ctrl+${key}`;
  }
  if (input.shift && input.key.length === 1) {
    return `shift+${key}`;
  }
  return key;
}

/** Parses a canonical chord back into its parts; null when malformed. */
export function parseChord(chord: string): ShortcutInput | null {
  const parts = chord.split('+');
  const key = parts[parts.length - 1]!;
  if (key.length === 0) {
    return null;
  }
  const ctrl = parts.includes('ctrl');
  const shift = parts.includes('shift');
  if (ctrl && shift && parts.length !== 3) {
    return null;
  }
  if (!ctrl && !shift && parts.length !== 1) {
    return null;
  }
  if (ctrl !== shift && parts.length !== 2) {
    return null;
  }
  return { key: key.toLowerCase(), ctrl, shift, alt: false };
}

/** The display form of a chord, for menus and the palette: `Ctrl+Shift+G`, `Delete`. */
export function formatChord(chord: string): string {
  return chord
    .split('+')
    .map((part) => {
      if (part === 'ctrl') {
        return 'Ctrl';
      }
      if (part === 'shift') {
        return 'Shift';
      }
      return part.length === 1 ? part.toUpperCase() : part[0]!.toUpperCase() + part.slice(1);
    })
    .join('+');
}

export const COMMANDS: readonly CommandSpec[] = [
  // File
  { id: 'new-map', title: 'New Map', category: 'file' },
  { id: 'close-map', title: 'Close Map', category: 'file' },
  { id: 'open-map', title: 'Open Map…', category: 'file' },
  { id: 'save', title: 'Save Project', category: 'file', defaultKey: 'ctrl+s' },
  { id: 'save-as', title: 'Save Project As…', category: 'file', defaultKey: 'ctrl+shift+s' },
  { id: 'export-map', title: 'Export .map…', category: 'file' },
  { id: 'export-resources', title: 'Export Resources…', category: 'file' },
  { id: 'game-data', title: 'Game Data…', category: 'file' },
  {
    id: 'import-textures',
    title: 'Import Textures…',
    category: 'file',
    enabledWhen: 'game-data',
  },
  { id: 'settings', title: 'Settings…', category: 'file', defaultKey: 'ctrl+,' },
  // Edit
  { id: 'undo', title: 'Undo', category: 'edit', defaultKey: 'ctrl+z', enabledWhen: 'undo' },
  { id: 'redo', title: 'Redo', category: 'edit', defaultKey: 'ctrl+shift+z', enabledWhen: 'redo' },
  {
    id: 'redo-y',
    title: 'Redo (Ctrl+Y)',
    category: 'edit',
    defaultKey: 'ctrl+y',
    paletteOnly: true,
    enabledWhen: 'redo',
  },
  { id: 'cut', title: 'Cut', category: 'edit', defaultKey: 'ctrl+x', enabledWhen: 'selection' },
  { id: 'copy', title: 'Copy', category: 'edit', defaultKey: 'ctrl+c', enabledWhen: 'selection' },
  { id: 'paste', title: 'Paste', category: 'edit', defaultKey: 'ctrl+v', enabledWhen: 'selection' },
  {
    id: 'duplicate',
    title: 'Duplicate',
    category: 'edit',
    defaultKey: 'ctrl+d',
    enabledWhen: 'selection',
  },
  {
    id: 'delete',
    title: 'Delete',
    category: 'edit',
    defaultKey: 'delete',
    enabledWhen: 'selection',
  },
  {
    id: 'delete-backspace',
    title: 'Delete (Backspace)',
    category: 'edit',
    defaultKey: 'backspace',
    paletteOnly: true,
    enabledWhen: 'selection',
  },
  {
    id: 'hide',
    title: 'Hide Selection',
    category: 'edit',
    defaultKey: 'ctrl+h',
    enabledWhen: 'selection',
  },
  {
    id: 'lock',
    title: 'Lock Selection',
    category: 'edit',
    defaultKey: 'ctrl+l',
    enabledWhen: 'selection',
  },
  { id: 'unlock', title: 'Unlock Selection', category: 'edit', enabledWhen: 'selection' },
  { id: 'unhide-all', title: 'Unhide All', category: 'edit' },
  { id: 'group', title: 'Group', category: 'edit', defaultKey: 'ctrl+g', enabledWhen: 'selection' },
  {
    id: 'ungroup',
    title: 'Ungroup',
    category: 'edit',
    defaultKey: 'shift+g',
    enabledWhen: 'selection',
  },
  { id: 'toggle-group-pick', title: 'Toggle Group Pick', category: 'edit', defaultKey: 'g' },
  { id: 'prefab-library', title: 'Prefab Library…', category: 'tool' },
  { id: 'csg-subtract', title: 'CSG Subtract', category: 'edit', enabledWhen: 'selection' },
  { id: 'csg-intersect', title: 'CSG Intersect', category: 'edit', enabledWhen: 'selection' },
  { id: 'csg-merge', title: 'CSG Merge (convex)', category: 'edit', enabledWhen: 'selection' },
  { id: 'hollow-inward', title: 'Hollow Inward', category: 'edit', enabledWhen: 'selection' },
  { id: 'hollow-outward', title: 'Hollow Outward', category: 'edit', enabledWhen: 'selection' },
  { id: 'flip-x', title: 'Flip X', category: 'edit', enabledWhen: 'selection' },
  { id: 'flip-y', title: 'Flip Y', category: 'edit', enabledWhen: 'selection' },
  { id: 'flip-z', title: 'Flip Z', category: 'edit', enabledWhen: 'selection' },
  { id: 'mirror-x', title: 'Mirror X', category: 'edit', enabledWhen: 'selection' },
  { id: 'mirror-y', title: 'Mirror Y', category: 'edit', enabledWhen: 'selection' },
  { id: 'mirror-z', title: 'Mirror Z', category: 'edit', enabledWhen: 'selection' },
  { id: 'rotate-90', title: 'Rotate 90°', category: 'edit', enabledWhen: 'selection' },
  { id: 'align-center', title: 'Align Center', category: 'edit', enabledWhen: 'selection' },
  { id: 'align-top', title: 'Align Top', category: 'edit', enabledWhen: 'selection' },
  { id: 'align-bottom', title: 'Align Bottom', category: 'edit', enabledWhen: 'selection' },
  { id: 'align-left', title: 'Align Left', category: 'edit', enabledWhen: 'selection' },
  { id: 'align-right', title: 'Align Right', category: 'edit', enabledWhen: 'selection' },
  // View
  { id: 'grid-down', title: 'Grid Size Down', category: 'view', defaultKey: '[' },
  { id: 'grid-up', title: 'Grid Size Up', category: 'view', defaultKey: ']' },
  {
    id: 'frame-selection',
    title: 'Frame Selection',
    category: 'view',
    defaultKey: ' ',
    enabledWhen: 'selection',
  },
  { id: 'focus-origin', title: 'Focus Origin', category: 'view', defaultKey: 'home' },
  { id: 'scope-enter', title: 'Enter Group Scope', category: 'edit', enabledWhen: 'selection' },
  { id: 'scope-exit', title: 'Exit Group Scope', category: 'edit', defaultKey: 'ctrl+u' },
  { id: 'replace-texture', title: 'Find and Replace Texture…', category: 'edit' },
  {
    id: 'copy-texture-alignment',
    title: 'Copy Texture Alignment',
    category: 'texture',
    enabledWhen: 'selection',
  },
  {
    id: 'paste-texture-alignment',
    title: 'Paste Texture Alignment',
    category: 'texture',
    enabledWhen: 'selection',
  },
  {
    id: 'align-texture-adjacent',
    title: 'Align Texture to Adjacent Face',
    category: 'texture',
    enabledWhen: 'selection',
  },
  { id: 'jump-to-target', title: 'Jump to Target Entity', category: 'edit', defaultKey: 'ctrl+j' },
  { id: 'make-detail', title: 'Make Detail', category: 'edit', enabledWhen: 'selection' },
  { id: 'make-structural', title: 'Make Structural', category: 'edit', enabledWhen: 'selection' },
  { id: 'select-all', title: 'Select All', category: 'edit', defaultKey: 'ctrl+a' },
  { id: 'select-invert', title: 'Invert Selection', category: 'edit', enabledWhen: 'selection' },
  { id: 'select-by-texture', title: 'Select by Texture', category: 'edit' },
  { id: 'select-by-classname', title: 'Select by Classname…', category: 'edit' },
  { id: 'toggle-snap', title: 'Snap to Grid', category: 'view' },
  { id: 'toggle-entities', title: 'Show Entities', category: 'view', defaultKey: 'h' },
  { id: 'lock-2d-views', title: 'Lock 2D Views', category: 'view' },
  { id: 'lock-3d-view', title: 'Lock 3D View', category: 'view' },
  { id: 'screenshot-view', title: 'Screenshot View', category: 'view' },
  { id: 'toggle-dimension-labels', title: 'Dimension Labels', category: 'view' },
  { id: 'select-touching', title: 'Select Touching', category: 'edit', enabledWhen: 'selection' },
  { id: 'select-inside', title: 'Select Inside', category: 'edit', enabledWhen: 'selection' },
  { id: 'zoom-in', title: 'Zoom In', category: 'view' },
  { id: 'zoom-out', title: 'Zoom Out', category: 'view' },
  {
    id: 'next-leak',
    title: 'Next Leak Point',
    category: 'view',
    defaultKey: 'n',
    enabledWhen: 'leak',
  },
  { id: 'toggle-theme', title: 'Toggle Theme', category: 'view' },
  { id: 'toggle-texture-lock', title: 'Toggle Texture Lock', category: 'view' },
  { id: 'filter-clip', title: 'Filter: Clip Brushes', category: 'view' },
  { id: 'filter-hintskip', title: 'Filter: Hint and Skip', category: 'view' },
  { id: 'filter-detail', title: 'Filter: Detail Brushes', category: 'view' },
  { id: 'filter-liquids', title: 'Filter: Liquids', category: 'view' },
  { id: 'filter-sky', title: 'Filter: Sky', category: 'view' },
  { id: 'filter-triggers', title: 'Filter: Triggers', category: 'view' },
  { id: 'filter-point-entities', title: 'Filter: Point Entities', category: 'view' },
  { id: 'toggle-portals', title: 'Portal Viewer', category: 'view' },
  { id: 'clear-measure', title: 'Clear Measurement', category: 'edit', enabledWhen: 'measure' },
  { id: 'command-palette', title: 'Command Palette', category: 'view', defaultKey: 'ctrl+p' },
  { id: 'render-wireframe', title: '3D Wireframe', category: 'view' },
  { id: 'render-flat', title: '3D Flat', category: 'view' },
  { id: 'render-textured', title: '3D Textured', category: 'view' },
  { id: 'render-lit', title: '3D Lit', category: 'view' },
  // Tools
  { id: 'tool-select', title: 'Select Tool', category: 'tool', defaultKey: 's' },
  { id: 'tool-brush', title: 'Brush Tool', category: 'tool', defaultKey: 'b' },
  { id: 'tool-entity', title: 'Entity Tool', category: 'tool', defaultKey: 'e' },
  { id: 'tool-clip', title: 'Clip Tool', category: 'tool', defaultKey: 'c' },
  { id: 'tool-measure', title: 'Measure Tool', category: 'tool' },
  { id: 'generate-room', title: 'Generate Room from Box…', category: 'edit' },
  { id: 'generate-stairs', title: 'Generate Stairs…', category: 'edit' },
  { id: 'generate-spiral-stairs', title: 'Generate Spiral Stairs…', category: 'edit' },
  { id: 'generate-arch', title: 'Generate Arch…', category: 'edit' },
  { id: 'tool-mirror', title: 'Mirror Tool', category: 'tool', defaultKey: 'i' },
  { id: 'tool-rotate', title: 'Rotate Tool', category: 'tool', defaultKey: 'r' },
  { id: 'tool-scale', title: 'Scale Tool', category: 'tool', defaultKey: 'x' },
  { id: 'tool-vertex-edge', title: 'Vertex/Edge Tool', category: 'tool', defaultKey: 'v' },
  { id: 'tool-face', title: 'Face Tool', category: 'tool', defaultKey: 'f' },
  { id: 'tool-texture', title: 'Texture Tool', category: 'tool', defaultKey: 't' },
  // Texture
  { id: 'apply-texture', title: 'Apply Texture', category: 'texture', enabledWhen: 'selection' },
  { id: 'fit-texture', title: 'Fit Texture', category: 'texture', enabledWhen: 'selection' },
  {
    id: 'justify-texture-left',
    title: 'Justify Texture Left',
    category: 'texture',
    enabledWhen: 'selection',
  },
  {
    id: 'justify-texture-right',
    title: 'Justify Texture Right',
    category: 'texture',
    enabledWhen: 'selection',
  },
  {
    id: 'justify-texture-top',
    title: 'Justify Texture Top',
    category: 'texture',
    enabledWhen: 'selection',
  },
  {
    id: 'justify-texture-bottom',
    title: 'Justify Texture Bottom',
    category: 'texture',
    enabledWhen: 'selection',
  },
  { id: 'reset-texture', title: 'Reset Texture', category: 'texture', enabledWhen: 'selection' },
  // Compile
  { id: 'compile', title: 'Compile…', category: 'compile', paletteOnly: true },
  { id: 'load-leak-file', title: 'Load Leak File…', category: 'compile' },
  { id: 'clear-leak-display', title: 'Clear Leak Display', category: 'compile' },
] as const;

/** The union of every command id (T6.3): handler tables are typed over it. */
export type CommandId = (typeof COMMANDS)[number]['id'];

const BY_ID = new Map(COMMANDS.map((command) => [command.id, command]));

/** Looks up a command, or null for an unknown id. */
export function commandSpec(id: string): CommandSpec | null {
  return BY_ID.get(id) ?? null;
}

/**
 * The effective keymap: default bindings with user overrides applied.
 * An override of the empty string unbinds the command.
 */
export function effectiveBindings(
  overrides: Readonly<Record<string, string>>,
): ReadonlyMap<string, string> {
  const bindings = new Map<string, string>();
  for (const command of COMMANDS) {
    if (command.defaultKey !== undefined) {
      bindings.set(command.id, command.defaultKey);
    }
  }
  for (const [id, chord] of Object.entries(overrides)) {
    if (!BY_ID.has(id)) {
      continue;
    }
    if (chord === '') {
      bindings.delete(id);
    } else {
      bindings.set(id, chord);
    }
  }
  return bindings;
}

/** Resolves a key input to a command id through the effective keymap. */
export function resolveKeyCommand(
  input: ShortcutInput,
  overrides: Readonly<Record<string, string>> = {},
): string | null {
  const chord = chordOf(input);
  if (chord === null) {
    return null;
  }
  for (const [id, binding] of effectiveBindings(overrides)) {
    if (binding === chord) {
      return id;
    }
  }
  return null;
}

/**
 * Duplicate effective bindings across two different commands. The
 * default table has none; this guards user overrides and future
 * entries.
 */
export function bindingConflicts(
  overrides: Readonly<Record<string, string>> = {},
): readonly string[] {
  const seen = new Map<string, string>();
  const conflicts: string[] = [];
  for (const [id, chord] of effectiveBindings(overrides)) {
    const owner = seen.get(chord);
    if (owner !== undefined && owner !== id) {
      conflicts.push(`${chord}: ${owner} and ${id}`);
    } else {
      seen.set(chord, id);
    }
  }
  return conflicts;
}

/**
 * A fuzzy match score for the command palette: all characters of the
 * query in order, case-insensitive. Higher is better; -1 is no match.
 * Consecutive matches and matches at word starts score higher.
 */
export function fuzzyScore(query: string, text: string): number {
  if (query.length === 0) {
    return 0;
  }
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let score = 0;
  let at = 0;
  let streak = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, at);
    if (found === -1) {
      return -1;
    }
    streak = found === at ? streak + 1 : 0;
    score += 1 + streak * 2;
    if (found === 0 || t[found - 1] === ' ' || t[found - 1] === '/') {
      score += 3;
    }
    at = found + 1;
  }
  score -= (t.length - q.length) * 0.05;
  return score;
}
