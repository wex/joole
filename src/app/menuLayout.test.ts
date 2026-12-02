import { describe, expect, it } from 'vitest';
import { COMMANDS } from './commands';
import { MENUS } from './menuLayout';

describe('menu layout coverage (T6.3)', () => {
  it('every command is in exactly one menu or is marked paletteOnly', () => {
    const placed = new Map<string, number>();
    for (const menu of MENUS) {
      for (const group of menu.groups) {
        for (const id of group) {
          placed.set(id, (placed.get(id) ?? 0) + 1);
        }
      }
    }
    const problems: string[] = [];
    for (const command of COMMANDS) {
      const count = placed.get(command.id) ?? 0;
      if (command.paletteOnly) {
        if (count !== 0) problems.push(`${command.id}: paletteOnly but in a menu`);
      } else if (count === 0) {
        problems.push(`${command.id}: in no menu and not paletteOnly`);
      } else if (count > 1) {
        problems.push(`${command.id}: in a menu ${count} times`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('menu ids exist in the registry', () => {
    const ids = new Set(COMMANDS.map((command) => command.id));
    for (const menu of MENUS) {
      for (const group of menu.groups) {
        for (const id of group) {
          expect(ids.has(id), `${id}`).toBe(true);
        }
      }
    }
  });
});
