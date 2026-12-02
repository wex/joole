import { nanoid } from 'nanoid';
import type { ByteSource } from '@core/types/index';
import type { VfsLayerInput } from '@platform/index';
import type { SourceMode } from './sourceRegistry';

/**
 * The ordered game-data source list of T4.2: one flat, fully manual list
 * whose order is the VFS priority order (owner decision D3). The module is
 * pure data and pure functions; handles, OPFS and pickers stay in platform/.
 */
export type GameSourceKind = 'game-folder' | 'pack' | 'directory';

export interface GameSource {
  /** Stable id, also the VFS layer key and the texture-cache key component. */
  readonly id: string;
  readonly kind: GameSourceKind;
  /** Display name: the folder, file or directory name. */
  readonly name: string;
  /** A disabled source stays in the list but is left out of the VFS (D8). */
  readonly enabled: boolean;
  /** Mount point for loose paths: '' or 'textures/' (T4.4). */
  readonly mount: string;
  /** Loose files, paths relative to the layer root, normalised lowercase. */
  readonly loose: ReadonlyMap<string, ByteSource>;
  /** Pack file names to their byte sources. */
  readonly packs: ReadonlyMap<string, ByteSource>;
  /** Linked to a stored handle or cached in browser storage (T4.5). */
  readonly mode: SourceMode;
}

export function createSource(
  partial: Omit<GameSource, 'id' | 'enabled' | 'mount' | 'mode'> &
    Partial<Pick<GameSource, 'enabled' | 'mount' | 'mode'>>,
): GameSource {
  return { enabled: true, mount: '', mode: 'cached', ...partial, id: nanoid(10) };
}

/** Individually added packs named pak0–pak9 count as stock data (D9). */
export function isStockPackName(name: string): boolean {
  return /^pak\d\.(pak|pkz)$/i.test(name);
}

/** Stock data is game-folder content and pak0–pak9 packs (D9, 01.12.2026). */
export function isStockSource(source: Pick<GameSource, 'kind' | 'name'>): boolean {
  return source.kind === 'game-folder' || (source.kind === 'pack' && isStockPackName(source.name));
}

/** Newest on top: a newly added source has the highest priority. */
export function addSource(list: readonly GameSource[], source: GameSource): GameSource[] {
  return [source, ...list];
}

export function removeSource(list: readonly GameSource[], id: string): GameSource[] {
  return list.filter((s) => s.id !== id);
}

/** Moves a source one step up (-1) or down (+1) in priority, clamped. */
export function moveSource(
  list: readonly GameSource[],
  id: string,
  direction: -1 | 1,
): GameSource[] {
  const index = list.findIndex((s) => s.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= list.length) {
    return [...list];
  }
  const out = [...list];
  const [item] = out.splice(index, 1);
  out.splice(target, 0, item!);
  return out;
}

export function setSourceEnabled(
  list: readonly GameSource[],
  id: string,
  enabled: boolean,
): GameSource[] {
  return list.map((s) => (s.id === id ? { ...s, enabled } : s));
}

/** Exactly one game folder (D11): a new one replaces the old in place. */
export function replaceGameFolder(list: readonly GameSource[], folder: GameSource): GameSource[] {
  const index = list.findIndex((s) => s.kind === 'game-folder');
  if (index < 0) {
    return addSource(list, folder);
  }
  const out = [...list];
  out[index] = folder;
  return out;
}

/** The VFS inputs of the enabled sources in list order, mounts applied. */
export function sourceVfsInputs(list: readonly GameSource[]): VfsLayerInput[] {
  return list
    .filter((s) => s.enabled)
    .map((s) => {
      const loose = new Map<string, ByteSource>();
      for (const [path, source] of s.loose) {
        loose.set(`${s.mount}${path}`, source);
      }
      return { key: s.id, loose, packs: new Map(s.packs) };
    });
}

/**
 * A cheap change fingerprint: pack names and sizes plus the loose file
 * count and total size. T4.6 refines it with modification times for linked
 * sources.
 */
export function sourceFingerprint(source: GameSource): string {
  const packs = [...source.packs.entries()]
    .map(([name, bs]) => `${name}:${bs.size}`)
    .sort()
    .join(',');
  let looseBytes = 0;
  for (const bs of source.loose.values()) {
    looseBytes += bs.size;
  }
  return `${packs}|${source.loose.size}:${looseBytes}`;
}
