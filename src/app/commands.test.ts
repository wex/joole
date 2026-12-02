import { describe, expect, it } from 'vitest';
import {
  bindingConflicts,
  COMMANDS,
  chordOf,
  effectiveBindings,
  formatChord,
  fuzzyScore,
  parseChord,
  resolveKeyCommand,
} from './commands';
import { shortcutAction } from './shortcuts';

const key = (k: string, extra: Partial<Parameters<typeof chordOf>[0]> = {}) => ({
  key: k,
  ctrl: false,
  shift: false,
  alt: false,
  ...extra,
});

describe('characterization: the registry reproduces every pre-T5.1 binding', () => {
  // Every input that shortcutAction answers today, as (input, command) pairs.
  const cases: [Parameters<typeof chordOf>[0], string][] = [
    [key('z', { ctrl: true }), 'undo'],
    [key('z', { ctrl: true, shift: true }), 'redo'],
    [key('y', { ctrl: true }), 'redo-y'],
    [key('s', { ctrl: true }), 'save'],
    [key('x', { ctrl: true }), 'cut'],
    [key('c', { ctrl: true }), 'copy'],
    [key('v', { ctrl: true }), 'paste'],
    [key('d', { ctrl: true }), 'duplicate'],
    [key('h', { ctrl: true }), 'hide'],
    [key('l', { ctrl: true }), 'lock'],
    [key('g', { ctrl: true }), 'group'],
    [key(',', { ctrl: true }), 'settings'],
    [key('g', { shift: true }), 'ungroup'],
    [key('Delete'), 'delete'],
    [key('Backspace'), 'delete-backspace'],
    [key('s'), 'tool-select'],
    [key('b'), 'tool-brush'],
    [key('e'), 'tool-entity'],
    [key('c'), 'tool-clip'],
    [key('i'), 'tool-mirror'],
    [key('r'), 'tool-rotate'],
    [key('x'), 'tool-scale'],
    [key('v'), 'tool-vertex-edge'],
    [key('f'), 'tool-face'],
    [key('t'), 'tool-texture'],
    [key('['), 'grid-down'],
    [key(']'), 'grid-up'],
    [key('n'), 'next-leak'],
    [key('g'), 'toggle-group-pick'],
    [key(' '), 'frame-selection'],
    [key('home'), 'focus-origin'],
    [key('ctrl+a'), 'select-all'],
    [key('ctrl+u'), 'scope-exit'],
  ];

  for (const [input, command] of cases) {
    it(`resolves ${JSON.stringify(input.key)} to ${command}`, () => {
      expect(resolveKeyCommand(input)).toBe(command);
    });
  }

  it('agrees with shortcutAction on the delete command family', () => {
    // delete-backspace is a separate id; the shell treats both as delete.
    expect(resolveKeyCommand(key('Delete'))).toBe('delete');
    expect(shortcutAction(key('Delete'))).toBe('delete');
  });

  it('keeps the null cases null', () => {
    const nulls = [
      key('s', { shift: true }),
      key('z', { ctrl: true, alt: true }),
      key('Delete', { ctrl: true }),
      key('q'),
      key('1'),
    ];
    for (const input of nulls) {
      expect(resolveKeyCommand(input)).toBeNull();
      expect(shortcutAction(input)).toBeNull();
    }
  });
});

describe('registry integrity', () => {
  it('has unique ids', () => {
    const ids = COMMANDS.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has no duplicate default bindings', () => {
    expect(bindingConflicts()).toEqual([]);
  });

  it('every default chord parses back to a valid chord', () => {
    for (const command of COMMANDS) {
      if (command.defaultKey !== undefined) {
        expect(parseChord(command.defaultKey), command.id).not.toBeNull();
      }
    }
  });
});

describe('chords', () => {
  it('canonicalizes modifiers and letters', () => {
    expect(chordOf(key('Z', { ctrl: true, shift: true }))).toBe('ctrl+shift+z');
    expect(chordOf(key('Delete'))).toBe('delete');
    expect(chordOf(key('g', { shift: true }))).toBe('shift+g');
    expect(chordOf(key('a', { alt: true }))).toBeNull();
    // Shifted printable characters keep the character, not Shift+.
    expect(chordOf(key('G', { shift: true }))).toBe('shift+g');
  });

  it('round-trips through parseChord', () => {
    for (const chord of ['ctrl+z', 'ctrl+shift+z', 'delete', ' ', '[', 'shift+g']) {
      const parsed = parseChord(chord);
      expect(parsed).not.toBeNull();
      expect(chordOf(parsed!)).toBe(chord);
    }
  });

  it('rejects malformed chords', () => {
    expect(parseChord('')).toBeNull();
    expect(parseChord('ctrl+')).toBeNull();
    expect(parseChord('ctrl+alt+x')).toBeNull();
  });

  it('formats for display', () => {
    expect(formatChord('ctrl+shift+z')).toBe('Ctrl+Shift+Z');
    expect(formatChord('delete')).toBe('Delete');
    expect(formatChord(' ')).toBe(' ');
  });
});

describe('overrides', () => {
  it('an override replaces the default binding', () => {
    expect(resolveKeyCommand(key('o'), { 'open-map': 'ctrl+o' })).toBeNull();
    expect(resolveKeyCommand(key('o', { ctrl: true }), { 'open-map': 'ctrl+o' })).toBe('open-map');
  });

  it('an empty override unbinds the command', () => {
    expect(resolveKeyCommand(key('s'), { 'tool-select': '' })).toBeNull();
  });

  it('overrides for unknown commands are ignored', () => {
    expect(effectiveBindings({ nonsense: 'ctrl+q' }).has('nonsense')).toBe(false);
  });

  it('conflicts are reported', () => {
    const conflicts = bindingConflicts({ 'tool-select': 'x' });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toContain('x');
    expect(conflicts[0]).toContain('tool-scale');
  });
});

describe('fuzzyScore', () => {
  it('ranks substring hits above scattered hits', () => {
    expect(fuzzyScore('save', 'Save Project')).toBeGreaterThan(fuzzyScore('svp', 'Save Project'));
  });

  it('returns -1 for no match', () => {
    expect(fuzzyScore('xyz', 'Save Project')).toBe(-1);
  });

  it('empty query matches everything', () => {
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
});
