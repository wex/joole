import type { ByteSource } from '@core/types/index';
import { BASE_GAME_DIR } from '@game/q2/index';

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
 * Collects the content of one game directory (`baseq2` or a mod directory)
 * from picked entries: loose files and root-level pack files, paths relative
 * to the directory and normalised to lowercase forward slashes (T4.2).
 */
export function collectGameDirectory(
  entries: GameFileEntry[],
  dir: string,
): { loose: Map<string, ByteSource>; packs: Map<string, ByteSource> } {
  const loose = new Map<string, ByteSource>();
  const packs = new Map<string, ByteSource>();
  const prefix = `${dir.toLowerCase()}/`;
  for (const entry of entries) {
    const path = entry.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (!path.startsWith(prefix)) {
      continue;
    }
    const rest = path.slice(prefix.length);
    if (!rest.includes('/') && (rest.endsWith('.pak') || rest.endsWith('.pkz'))) {
      packs.set(rest, entry.source);
    } else {
      loose.set(rest, entry.source);
    }
  }
  return { loose, packs };
}

/**
 * The baseq2 content of a picked game folder or game directory, with the
 * picked-root rebase of T4.1 applied (T4.2).
 */
export function baseq2Content(entries: GameFileEntry[]): {
  loose: Map<string, ByteSource>;
  packs: Map<string, ByteSource>;
} {
  return collectGameDirectory(normalizePickedEntries(entries), BASE_GAME_DIR);
}

/**
 * The mount decision for a picked directory (T4.4, build order 3.2):
 * a game directory mounts at the root, a bare texture directory mounts at
 * `textures/`, anything else is rejected.
 */
export function detectDirectoryMount(
  paths: readonly string[],
): { mount: '' | 'textures/' } | { error: string } {
  const topDirs = new Set<string>();
  let walCount = 0;
  for (const raw of paths) {
    const parts = raw.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase().split('/');
    if (parts.length > 1) {
      topDirs.add(parts[0]!);
    }
    if (parts[parts.length - 1]!.endsWith('.wal')) {
      walCount += 1;
    }
  }
  for (const dir of ['textures', 'pics', 'env', 'models', 'sound']) {
    if (topDirs.has(dir)) {
      return { mount: '' };
    }
  }
  if (walCount > 0) {
    return { mount: 'textures/' };
  }
  return {
    error:
      'No game content found. A directory is mounted when it contains textures/, pics/, env/, models/ or sound/, or .wal texture files.',
  };
}
