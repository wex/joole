/**
 * The persisted game-data source registry (T4.5): plain data with pure
 * serialization. Handles, OPFS and IndexedDB stay in platform/. Follows
 * the settings object's rule: unknown fields are tolerated, missing ones
 * fall back to defaults, so older and newer versions round-trip.
 */
export type SourceMode = 'linked' | 'cached';

export interface RegistryEntry {
  readonly id: string;
  readonly kind: 'game-folder' | 'pack' | 'directory';
  readonly name: string;
  readonly mode: SourceMode;
  readonly enabled: boolean;
  readonly mount: string;
  readonly fingerprint: string;
}

export interface SourceRegistry {
  readonly version: 1;
  readonly sources: readonly RegistryEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function entry(value: unknown): RegistryEntry | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null;
  }
  const kind = value.kind;
  return {
    id: value.id,
    kind: kind === 'game-folder' || kind === 'pack' || kind === 'directory' ? kind : 'pack',
    name: value.name,
    mode: value.mode === 'linked' ? 'linked' : 'cached',
    enabled: value.enabled !== false,
    mount: typeof value.mount === 'string' ? value.mount : '',
    fingerprint: typeof value.fingerprint === 'string' ? value.fingerprint : '',
  };
}

export function serializeRegistry(registry: SourceRegistry): string {
  return JSON.stringify(registry);
}

export function parseRegistry(json: string): SourceRegistry {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed) || !Array.isArray(parsed.sources)) {
      return { version: 1, sources: [] };
    }
    return {
      version: 1,
      sources: parsed.sources.map(entry).filter((e): e is RegistryEntry => e !== null),
    };
  } catch {
    return { version: 1, sources: [] };
  }
}
