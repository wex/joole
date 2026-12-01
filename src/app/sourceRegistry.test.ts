import { describe, expect, it } from 'vitest';
import { parseRegistry, serializeRegistry, type SourceRegistry } from './sourceRegistry';

const sample: SourceRegistry = {
  version: 1,
  sources: [
    {
      id: 'abc',
      kind: 'game-folder',
      name: 'Quake 2',
      mode: 'linked',
      enabled: true,
      mount: '',
      fingerprint: 'fp1',
    },
    {
      id: 'def',
      kind: 'pack',
      name: 'tex.pak',
      mode: 'cached',
      enabled: false,
      mount: 'textures/',
      fingerprint: '',
    },
  ],
};

describe('sourceRegistry (T4.5)', () => {
  it('round-trips', () => {
    expect(parseRegistry(serializeRegistry(sample))).toEqual(sample);
  });

  it('tolerates unknown fields and missing ones fall back to defaults', () => {
    const parsed = parseRegistry(
      JSON.stringify({ version: 2, future: true, sources: [{ id: 'x', name: 'n', extra: 1 }] }),
    );
    expect(parsed.sources).toEqual([
      {
        id: 'x',
        kind: 'pack',
        name: 'n',
        mode: 'cached',
        enabled: true,
        mount: '',
        fingerprint: '',
      },
    ]);
  });

  it('drops entries without id or name and survives garbage', () => {
    expect(parseRegistry('not json').sources).toEqual([]);
    expect(parseRegistry('{"sources":[{"kind":"pack"}]}').sources).toEqual([]);
    expect(parseRegistry('{}').sources).toEqual([]);
  });
});
