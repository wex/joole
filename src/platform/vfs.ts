import type { ByteSource, Inflate } from '@core/types/index';
import { readPakDirectory, readPkzDirectory, readPkzFile } from '@core/formats/index';
import type { PakEntry, PkzEntry } from '@core/formats/index';
import { directoryOrder } from '@game/q2/index';

/** The contents of one source layer offered to the virtual filesystem (T4.2). */
export interface VfsLayerInput {
  /** The source id, carried into hits so callers can key caches per source. */
  key: string;
  /** Loose files: path relative to the layer root to its byte source. */
  loose: Map<string, ByteSource>;
  /** Pack file names as listed in the layer, to the pack byte sources. */
  packs: Map<string, ByteSource>;
}

/** @deprecated Use VfsLayerInput. */
export type VfsDirectoryInput = VfsLayerInput;

export type VfsSource =
  { kind: 'pack'; layer: string; packFile: string } | { kind: 'loose'; layer: string };

export interface VfsHit {
  /** Size of the uncompressed file. */
  size: number;
  source: VfsSource;
  read(): Promise<Uint8Array>;
}

export function normalizeVfsPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

type PackState = {
  source: ByteSource;
  packFile: string;
  layer: string;
} & (
  { kind: 'pak'; entries: Map<string, PakEntry> } | { kind: 'pkz'; entries: Map<string, PkzEntry> }
);

type OrderedSource =
  | { type: 'pack'; pack: PackState }
  | { type: 'loose'; layer: string; files: Map<string, ByteSource> };

/**
 * The virtual filesystem that combines the ordered source layers of T4.2.
 * The inputs are in priority order, the first searched first; inside each
 * layer the packages come in reverse pakcmp order before the loose files.
 * Lookups are case-insensitive and accept both slash directions, like the
 * game engine.
 */
export class VirtualFileSystem {
  private constructor(
    private readonly ordered: OrderedSource[],
    private readonly inflate: Inflate,
  ) {}

  static async open(inputs: VfsLayerInput[], inflate: Inflate): Promise<VirtualFileSystem> {
    async function openPack(input: VfsLayerInput, file: string): Promise<PackState> {
      const source = input.packs.get(file)!;
      const base = { source, packFile: file, layer: input.key };
      if (file.toLowerCase().endsWith('.pkz')) {
        const entries = new Map<string, PkzEntry>();
        for (const entry of await readPkzDirectory(source)) {
          entries.set(normalizeVfsPath(entry.name), entry);
        }
        return { ...base, kind: 'pkz', entries };
      }
      const entries = new Map<string, PakEntry>();
      for (const entry of await readPakDirectory(source)) {
        entries.set(normalizeVfsPath(entry.name), entry);
      }
      return { ...base, kind: 'pak', entries };
    }

    const ordered: OrderedSource[] = [];
    for (const input of inputs) {
      for (const entry of directoryOrder([...input.packs.keys()])) {
        if (entry.kind === 'pack') {
          ordered.push({ type: 'pack', pack: await openPack(input, entry.file) });
        } else {
          const files = new Map<string, ByteSource>();
          for (const [path, source] of input.loose) {
            files.set(normalizeVfsPath(path), source);
          }
          ordered.push({ type: 'loose', layer: input.key, files });
        }
      }
    }
    return new VirtualFileSystem(ordered, inflate);
  }

  /** Finds a file in search order, or null when no source has it. */
  find(path: string): VfsHit | null {
    const wanted = normalizeVfsPath(path);
    for (const source of this.ordered) {
      if (source.type === 'loose') {
        const bytes = source.files.get(wanted);
        if (bytes) {
          return {
            size: bytes.size,
            source: { kind: 'loose', layer: source.layer },
            read: () => bytes.read(0, bytes.size),
          };
        }
      } else {
        const entry = source.pack.entries.get(wanted);
        if (entry) {
          const pack = source.pack;
          return {
            size: 'uncompressedSize' in entry ? entry.uncompressedSize : entry.length,
            source: { kind: 'pack', layer: pack.layer, packFile: pack.packFile },
            read: async () => {
              if (pack.kind === 'pak') {
                const pakEntry = pack.entries.get(wanted)!;
                return pack.source.read(pakEntry.offset, pakEntry.length);
              }
              const pkzEntry = pack.entries.get(wanted)!;
              return readPkzFile(pack.source, pkzEntry, this.inflate);
            },
          };
        }
      }
    }
    return null;
  }

  /** Reads a file in search order, or null when no source has it. */
  async readFile(path: string): Promise<Uint8Array | null> {
    const hit = this.find(path);
    return hit ? hit.read() : null;
  }

  /**
   * The texture index: map-style texture names (without the textures/
   * prefix and the .wal extension) to the source that serves them, in
   * search order, so shadowed textures point at their winning source.
   */
  textureIndex(): Map<string, VfsSource> {
    const index = new Map<string, VfsSource>();
    // later sources lose, so fill in reverse order and let earlier overwrite
    for (const source of [...this.ordered].reverse()) {
      if (source.type === 'loose') {
        for (const path of source.files.keys()) {
          const name = textureNameOf(path);
          if (name) {
            index.set(name, { kind: 'loose', layer: source.layer });
          }
        }
      } else {
        for (const path of source.pack.entries.keys()) {
          const name = textureNameOf(path);
          if (name) {
            index.set(name, {
              kind: 'pack',
              layer: source.pack.layer,
              packFile: source.pack.packFile,
            });
          }
        }
      }
    }
    return index;
  }
}

function textureNameOf(path: string): string | null {
  if (!path.startsWith('textures/') || !path.endsWith('.wal')) {
    return null;
  }
  return path.slice('textures/'.length, -'.wal'.length);
}
