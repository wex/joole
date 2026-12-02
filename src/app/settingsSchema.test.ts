import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './settings';
import { CUSTOM_SETTINGS_KEYS, SETTINGS_SCHEMA, searchSettings } from './settingsSchema';

describe('settingsSchema (T6.8)', () => {
  it('partitions every settings key into schema or custom', () => {
    const schemaKeys = new Set(SETTINGS_SCHEMA.map((entry) => entry.key));
    const customKeys = new Set(CUSTOM_SETTINGS_KEYS);
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      const inSchema = schemaKeys.has(key);
      const inCustom = customKeys.has(key);
      expect(inSchema !== inCustom, `key ${key} must be in exactly one partition`).toBe(true);
    }
    // No schema entry or custom key is stale.
    for (const key of schemaKeys) {
      expect(key in DEFAULT_SETTINGS, `stale schema key ${key}`).toBe(true);
    }
    for (const key of customKeys) {
      expect(key in DEFAULT_SETTINGS, `stale custom key ${key}`).toBe(true);
    }
  });

  it('keeps schema entries inside their settings validation ranges', () => {
    const sample: Record<string, [number, number]> = {
      gridSize: [1, 256],
      gridMajorEvery: [1, 64],
      snapSize: [0, 256],
    };
    for (const [key, [min, max]] of Object.entries(sample)) {
      const entry = SETTINGS_SCHEMA.find((e) => e.key === key);
      expect(entry?.control.type).toBe('number');
      if (entry?.control.type === 'number') {
        expect(entry.control.min).toBe(min);
        expect(entry.control.max).toBe(max);
      }
    }
  });

  it('searches across labels, help and keywords with all-words matching', () => {
    expect(searchSettings('').length).toBe(SETTINGS_SCHEMA.length);
    const hits = searchSettings('mouse sensitivity');
    expect(hits.some((e) => e.key === 'mouseLookSensitivity')).toBe(true);
    expect(searchSettings('zzzz-no-match')).toEqual([]);
    // Category names are not implicit keywords; the section and label are.
    expect(searchSettings('hollow').some((e) => e.key === 'hollowThickness')).toBe(true);
  });
});

it('every schema key has a value in the settings window (T6.6h)', async () => {
  // The window values are assembled in EditorShell; this parses the keys
  // out of the JSX so a schema addition cannot silently render as 0 again.
  const source = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('../ui/EditorShell.tsx', import.meta.url), 'utf8'),
  );
  const block = source.slice(source.indexOf('<SettingsWindow'));
  const values = block.slice(block.indexOf('values={{'), block.indexOf('}}'));
  for (const entry of SETTINGS_SCHEMA) {
    expect(values, `${entry.key} missing from the window values`).toContain(`${entry.key}:`);
  }
});
