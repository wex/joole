import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings, updateSettings } from './settings';

describe('bottomCollapsed (T15.9)', () => {
  it('defaults to true and keeps a stored false', () => {
    expect(parseSettings(null).bottomCollapsed).toBe(true);
    expect(parseSettings({ bottomCollapsed: false }).bottomCollapsed).toBe(false);
    expect(parseSettings({ bottomCollapsed: 'yes' }).bottomCollapsed).toBe(true);
  });
});

describe('hollowThickness (T375.2)', () => {
  it('defaults to 8 and validates the range', () => {
    expect(parseSettings(null).hollowThickness).toBe(8);
    expect(parseSettings({ hollowThickness: 16 }).hollowThickness).toBe(16);
    expect(parseSettings({ hollowThickness: 0 }).hollowThickness).toBe(8);
    expect(parseSettings({ hollowThickness: 100 }).hollowThickness).toBe(8);
  });
});

describe('rotationSnap (T375.3)', () => {
  it('defaults to 15 and accepts zero as snap-off', () => {
    expect(parseSettings(null).rotationSnap).toBe(15);
    expect(parseSettings({ rotationSnap: 45 }).rotationSnap).toBe(45);
    expect(parseSettings({ rotationSnap: 0 }).rotationSnap).toBe(0);
    expect(parseSettings({ rotationSnap: -5 }).rotationSnap).toBe(15);
    expect(parseSettings({ rotationSnap: 200 }).rotationSnap).toBe(15);
  });
});

describe('fly settings (T375.10)', () => {
  it('defaults to 256 units/s and the classic wasd bindings', () => {
    const parsed = parseSettings(null);
    expect(parsed.flySpeed).toBe(256);
    expect(parsed.flyKeys).toEqual({
      forward: 'w',
      back: 's',
      left: 'a',
      right: 'd',
      up: ' ',
      down: 'control',
    });
  });

  it('rejects incomplete bindings and out-of-range speeds', () => {
    expect(parseSettings({ flySpeed: 4 }).flySpeed).toBe(256);
    expect(parseSettings({ flyKeys: { forward: 'w' } }).flyKeys.forward).toBe('w');
    // Incomplete bindings fall back to the default object's values.
    const fallback = parseSettings({ flyKeys: { forward: 1 } }).flyKeys;
    expect(fallback.forward).toBe('w');
    expect(fallback.down).toBe('control');
  });
});

describe('textureBookmarks (T375.6)', () => {
  it('defaults to eight empty slots and validates string arrays', () => {
    expect(parseSettings(null).textureBookmarks).toEqual(['', '', '', '', '', '', '', '']);
    expect(parseSettings({ textureBookmarks: ['a/b'] }).textureBookmarks).toEqual(['a/b']);
    expect(parseSettings({ textureBookmarks: 'x' }).textureBookmarks).toEqual([
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    expect(parseSettings({ textureBookmarks: [1] }).textureBookmarks).toEqual([
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  });
});

describe('showEntities (T375.7)', () => {
  it('defaults to true and validates as boolean', () => {
    expect(parseSettings(null).showEntities).toBe(true);
    expect(parseSettings({ showEntities: false }).showEntities).toBe(false);
    expect(parseSettings({ showEntities: 'no' }).showEntities).toBe(true);
  });
});

describe('settings (T1.12)', () => {
  it('falls back to the defaults for missing and invalid values', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ gridSize: 0 }).gridSize).toBe(DEFAULT_SETTINGS.gridSize);
    expect(parseSettings({ gridSize: 3.5 }).gridSize).toBe(DEFAULT_SETTINGS.gridSize);
    expect(parseSettings({ thumbSize: 500 }).thumbSize).toBe(DEFAULT_SETTINGS.thumbSize);
    expect(parseSettings({ theme: 'blue' }).theme).toBe('dark');
  });

  it('keeps valid values and unknown keys', () => {
    const parsed = parseSettings({ gridSize: 32, thumbSize: 96, futureKey: { a: 1 } });
    expect(parsed.gridSize).toBe(32);
    expect(parsed.thumbSize).toBe(96);
    expect(parsed['futureKey']).toEqual({ a: 1 });
  });

  it('a partial update merges and does not overwrite the rest', () => {
    const first = updateSettings(parseSettings(null), { gridSize: 16 });
    const second = updateSettings(first, { thumbSize: 96 });
    expect(second.gridSize).toBe(16);
    expect(second.thumbSize).toBe(96);
    expect(second.rightWidth).toBe(DEFAULT_SETTINGS.rightWidth);
  });
});

describe('settings validation (T1.15)', () => {
  it('validates the view and tool settings', () => {
    const parsed = parseSettings({
      wheelStep: 128,
      mouseLookSensitivity: 0.3,
      showToolOverlay: false,
      groupCsgResults: false,
    });
    expect(parsed.wheelStep).toBe(128);
    expect(parsed.mouseLookSensitivity).toBe(0.3);
    expect(parsed.showToolOverlay).toBe(false);
    expect(parsed.groupCsgResults).toBe(false);
  });

  it('out-of-range and wrong-typed values fall back to the defaults', () => {
    const parsed = parseSettings({
      wheelStep: 10000,
      mouseLookSensitivity: -1,
      showToolOverlay: 'yes',
      groupCsgResults: 0,
    });
    expect(parsed.wheelStep).toBe(DEFAULT_SETTINGS.wheelStep);
    expect(parsed.mouseLookSensitivity).toBe(DEFAULT_SETTINGS.mouseLookSensitivity);
    expect(parsed.showToolOverlay).toBe(true);
    expect(parsed.groupCsgResults).toBe(true);
  });

  it('reset to defaults restores every key', () => {
    const changed = updateSettings(parseSettings(null), {
      theme: 'light',
      wheelStep: 128,
      thumbSize: 96,
    });
    expect(changed.theme).toBe('light');
    const reset = updateSettings(parseSettings(null), { ...DEFAULT_SETTINGS });
    expect(reset.theme).toBe('dark');
    expect(reset.wheelStep).toBe(DEFAULT_SETTINGS.wheelStep);
    expect(reset.thumbSize).toBe(DEFAULT_SETTINGS.thumbSize);
  });
});

describe('workspace layout settings', () => {
  it('parses and preserves a valid arrangement', () => {
    const parsed = parseSettings({
      layout: {
        rightDockVisible: true,
        rightSections: [
          { id: 'textures', visible: true },
          { id: 'properties', visible: false },
        ],
        bottomDockVisible: true,
        bottomTabs: [
          { id: 'log', visible: true },
          { id: 'tree', visible: true },
          { id: 'prefabs', visible: false },
        ],
        bottomActiveTab: 'log',
        viewport: 'front',
      },
    });
    expect(parsed.layout.rightSections.map((panel) => panel.id)).toEqual([
      'textures',
      'properties',
    ]);
    expect(parsed.layout.bottomActiveTab).toBe('log');
    expect(parsed.layout.viewport).toBe('front');
  });

  it('corrupt arrangement state falls back to the bounded default', () => {
    expect(parseSettings({ layout: 'everything-floating' }).layout).toEqual(
      DEFAULT_SETTINGS.layout,
    );
    const partial = parseSettings({ layout: { viewport: 'side', bottomActiveTab: 'invalid' } });
    expect(partial.layout.viewport).toBe('side');
    expect(partial.layout.bottomActiveTab).toBe('tree');
  });
});

describe('named layout settings', () => {
  it('parses valid presets and drops corrupt entries individually', () => {
    const parsed = parseSettings({
      layouts: [
        {
          id: 'work',
          name: 'Work',
          snapshot: {
            rightDockVisible: true,
            rightSections: [
              { id: 'textures', visible: true },
              { id: 'properties', visible: true },
            ],
            bottomDockVisible: true,
            bottomTabs: [
              { id: 'tree', visible: true },
              { id: 'prefabs', visible: true },
              { id: 'log', visible: true },
            ],
            bottomActiveTab: 'tree',
            viewport: 'quad',
            rightWidth: 400,
            bottomHeight: 180,
            dockSplit: 0.6,
            propertiesCollapsed: false,
            texturesCollapsed: false,
            bottomCollapsed: false,
          },
        },
        { id: 'broken', name: '', snapshot: {} },
      ],
      activeLayoutId: 'work',
    });
    expect(parsed.layouts).toHaveLength(1);
    expect(parsed.layouts[0]?.snapshot.rightWidth).toBe(400);
    expect(parsed.activeLayoutId).toBe('work');
  });

  it('clears an active id that does not reference a valid layout', () => {
    expect(parseSettings({ activeLayoutId: 'missing' }).activeLayoutId).toBeNull();
    expect(parseSettings({ layouts: 'corrupt' }).layouts).toEqual([]);
  });
});
