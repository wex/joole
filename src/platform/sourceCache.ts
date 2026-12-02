import { blobByteSource } from './blobByteSource';
import type { ByteSource } from '@core/types/index';

/**
 * The cached-source backing (T4.7): one Blob per file, read by range
 * through blobByteSource, never whole-file ArrayBuffers. OPFS files are
 * Blobs already; the IndexedDB backing stores Blob values. Keys are
 * `<sourceId>/<path>`.
 */
/** The structural slice of a game-data source the cache needs; the app's
 * GameSource satisfies it without the platform importing app code. */
export interface CacheableSource {
  readonly id: string;
  readonly loose: ReadonlyMap<string, ByteSource>;
  readonly packs: ReadonlyMap<string, ByteSource>;
}

export interface BlobStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
  deletePrefix(prefix: string): Promise<void>;
}

export interface CopyProgress {
  readonly done: number;
  readonly total: number;
}

function keyOf(sourceId: string, path: string): string {
  return `${sourceId}/${path}`;
}

/** The files of a source as (key, ByteSource) pairs in a stable order. */
export function sourceFileList(
  source: CacheableSource,
): readonly { key: string; bytes: ByteSource }[] {
  const out: { key: string; bytes: ByteSource }[] = [];
  for (const [name, bytes] of [...source.packs.entries()].sort()) {
    out.push({ key: keyOf(source.id, `!pak/${name}`), bytes });
  }
  for (const [path, bytes] of [...source.loose.entries()].sort()) {
    out.push({ key: keyOf(source.id, path), bytes });
  }
  return out;
}

/**
 * Copies a source into the store in 1 MiB chunks with progress and
 * cancellation (T4.7). A cancelled or failed copy removes the partial
 * entries, so the store never holds half a source.
 */
export async function copySourceToStore(
  source: CacheableSource,
  store: BlobStore,
  onProgress?: (progress: CopyProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  const files = sourceFileList(source);
  const total = files.reduce((sum, f) => sum + f.bytes.size, 0);
  let done = 0;
  const written: string[] = [];
  try {
    for (const file of files) {
      if (signal?.aborted) {
        throw new DOMException('cancelled', 'AbortError');
      }
      const parts: BlobPart[] = [];
      let offset = 0;
      while (offset < file.bytes.size) {
        if (signal?.aborted) {
          throw new DOMException('cancelled', 'AbortError');
        }
        const length = Math.min(1024 * 1024, file.bytes.size - offset);
        const chunk = await file.bytes.read(offset, length);
        parts.push(chunk.slice().buffer as ArrayBuffer);
        offset += length;
        done += length;
        onProgress?.({ done, total });
      }
      await store.put(file.key, new Blob(parts));
      written.push(file.key);
    }
  } catch (error) {
    for (const key of written) {
      await store.delete(key).catch(() => undefined);
    }
    throw error;
  }
}

/** True when the store holds every file of the source's fingerprint. */
export async function isSourceCached(source: CacheableSource, store: BlobStore): Promise<boolean> {
  const keys = await store.keys(`${source.id}/`);
  const need = new Set(sourceFileList(source).map((f) => f.key));
  return [...need].every((key) => keys.includes(key));
}

export interface RestoredContent {
  readonly loose: Map<string, ByteSource>;
  readonly packs: Map<string, ByteSource>;
}

/** Reads a cached source's bytes back out of the store (T4.7). */
export async function readSourceFromStore(
  id: string,
  store: BlobStore,
): Promise<RestoredContent | null> {
  const keys = await store.keys(`${id}/`);
  if (keys.length === 0) {
    return null;
  }
  const loose = new Map<string, ByteSource>();
  const packs = new Map<string, ByteSource>();
  for (const key of keys) {
    const blob = await store.get(key);
    if (!blob) {
      continue;
    }
    const rest = key.slice(`${id}/`.length);
    if (rest.startsWith('!pak/')) {
      packs.set(rest.slice('!pak/'.length), blobByteSource(blob));
    } else {
      loose.set(rest, blobByteSource(blob));
    }
  }
  return { loose, packs };
}

export async function deleteSourceFromStore(id: string, store: BlobStore): Promise<void> {
  await store.deletePrefix(`${id}/`);
}
