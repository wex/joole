/**
 * The prefab library's list logic (T6.21): folder tree building, search,
 * name validation and rename/move planning. Pure data in, pure data out.
 */

export interface PrefabListItem {
  readonly name: string;
  readonly savedAt: number;
}

export interface FolderTree {
  /** Folder paths in sorted order, '' excluded. */
  readonly folders: readonly string[];
  /** Names per folder ('' for root), each sorted. */
  readonly byFolder: ReadonlyMap<string, string[]>;
}

/** The folder of a prefab name: everything before the last slash, or ''. */
export function folderOf(name: string): string {
  return name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '';
}

/**
 * Builds the folder tree of a name list. Every level of a nested folder
 * appears as its own row: `a/b/c` contributes `a` and `a/b`.
 */
export function buildFolderTree(names: readonly string[]): FolderTree {
  const folders = new Set<string>();
  const byFolder = new Map<string, string[]>();
  for (const name of names) {
    const folder = folderOf(name);
    let walk = '';
    for (const part of folder.split('/').filter(Boolean)) {
      walk = walk ? `${walk}/${part}` : part;
      folders.add(walk);
    }
    const list = byFolder.get(folder) ?? [];
    list.push(name);
    byFolder.set(folder, list);
  }
  for (const list of byFolder.values()) {
    list.sort((a, b) => a.localeCompare(b));
  }
  return {
    folders: [...folders].sort((a, b) => a.localeCompare(b)),
    byFolder,
  };
}

/** Case-insensitive substring search over prefab names. */
export function searchPrefabs(names: readonly string[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...names];
  return names.filter((name) => name.toLowerCase().includes(needle));
}

export class PrefabNameError extends Error {
  constructor(public readonly reason: 'empty' | 'bad-characters' | 'library-readonly' | 'exists') {
    super(reason);
    this.name = 'PrefabNameError';
  }
}

/**
 * Validates a new prefab name: non-empty, path-safe characters, and never
 * inside the read-only starter `library/`. Slashes make folders.
 */
export function validatePrefabName(name: string, existing: readonly string[]): string {
  const trimmed = name
    .trim()
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');
  if (!trimmed) throw new PrefabNameError('empty');
  if (!/^[a-zA-Z0-9_+.-]+(\/[a-zA-Z0-9_+.-]+)*$/.test(trimmed)) {
    throw new PrefabNameError('bad-characters');
  }
  if (trimmed === 'library' || trimmed.startsWith('library/')) {
    throw new PrefabNameError('library-readonly');
  }
  if (existing.includes(trimmed)) throw new PrefabNameError('exists');
  return trimmed;
}

/** A rename keeps the folder; a move keeps the base name. */
export function planRename(name: string, next: string, existing: readonly string[]): string {
  if (name.startsWith('library/')) throw new PrefabNameError('library-readonly');
  return validatePrefabName(
    next,
    existing.filter((n) => n !== name),
  );
}

export function planMove(name: string, folder: string, existing: readonly string[]): string {
  if (name.startsWith('library/')) throw new PrefabNameError('library-readonly');
  const base = name.includes('/') ? name.slice(name.lastIndexOf('/') + 1) : name;
  const target = folder ? `${folder}/${base}` : base;
  if (target === name) return target;
  return validatePrefabName(
    target,
    existing.filter((n) => n !== name),
  );
}
