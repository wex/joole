import type { ByteSource } from '@core/types/index';
import type { GameDirKind } from '@game/q2/index';
import { BASE_GAME_DIR } from '@game/q2/index';
import type { VfsDirectoryInput } from './vfs';

export interface GameFileEntry {
  /** Path relative to the game root the user picked, lowercase or not. */
  path: string;
  source: ByteSource;
}

export type PickedRootKind = 'game-folder' | 'game-dir' | 'unknown';

const GAME_CONTENT_DIRS = new Set(['pics', 'textures', 'env', 'models', 'sound']);

function normalizeEntryPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

/**
 * What the picked directory is, judged by the paths inside it (T4.1). A tree
 * containing `baseq2/` is a Quake 2 installation folder. Game content at the
 * root — the content directories or root-level pack files — means the user
 * picked a game directory such as `baseq2` itself. Anything else is unknown.
 */
export function detectPickedRoot(paths: readonly string[]): PickedRootKind {
  let gameDir = false;
  for (const raw of paths) {
    const path = normalizeEntryPath(raw);
    if (path.startsWith(`${BASE_GAME_DIR}/`)) {
      return 'game-folder';
    }
    const first = path.split('/')[0]!;
    if (GAME_CONTENT_DIRS.has(first)) {
      gameDir = true;
    } else if (!path.includes('/') && (path.endsWith('.pak') || path.endsWith('.pkz'))) {
      gameDir = true;
    }
  }
  return gameDir ? 'game-dir' : 'unknown';
}

/**
 * Rebases the entries of a picked game directory under `baseq2/`, so picking
 * the `baseq2` directory itself opens the same data as picking its parent
 * (T4.1). Game-folder and unknown trees are returned unchanged.
 */
export function normalizePickedEntries(entries: GameFileEntry[]): GameFileEntry[] {
  if (detectPickedRoot(entries.map((e) => e.path)) !== 'game-dir') {
    return entries;
  }
  return entries.map((entry) => ({
    path: `${BASE_GAME_DIR}/${entry.path.replace(/\\/g, '/').replace(/^\/+/, '')}`,
    source: entry.source,
  }));
}

/**
 * Groups the files of a picked directory tree into the mod and baseq2
 * inputs of the virtual filesystem. Files outside the two game
 * directories are ignored. Paths are normalised to lowercase forward
 * slashes, and pack files are separated from loose files.
 */
export function groupGameFiles(
  entries: GameFileEntry[],
  modDir: string | null,
): Map<GameDirKind, VfsDirectoryInput> {
  const result = new Map<GameDirKind, VfsDirectoryInput>();
  for (const gameDir of ['baseq2', ...(modDir ? ['mod' as const] : [])] as GameDirKind[]) {
    result.set(gameDir, { gameDir, loose: new Map(), packs: new Map() });
  }
  const modPrefix = modDir ? `${modDir.toLowerCase()}/` : null;

  for (const entry of entries) {
    const path = entry.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    let gameDir: GameDirKind;
    let rest: string;
    if (path.startsWith(`${BASE_GAME_DIR}/`)) {
      gameDir = 'baseq2';
      rest = path.slice(BASE_GAME_DIR.length + 1);
    } else if (modPrefix && path.startsWith(modPrefix)) {
      gameDir = 'mod';
      rest = path.slice(modPrefix.length);
    } else {
      continue;
    }
    const input = result.get(gameDir)!;
    // pack files sit at the root of the game directory
    if (!rest.includes('/') && (rest.endsWith('.pak') || rest.endsWith('.pkz'))) {
      // the search order matches names case-insensitively but sorts by the
      // original case-insensitive comparison either way
      input.packs.set(rest, entry.source);
    } else {
      input.loose.set(rest, entry.source);
    }
  }
  return result;
}
