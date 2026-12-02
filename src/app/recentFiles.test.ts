import { expect, it } from 'vitest';
import { addRecentFile, RECENT_FILES_CAP, removeRecentFile } from './recentFiles';

it('prepends new names and dedupes re-opened ones', () => {
  expect(addRecentFile([], 'a.map')).toEqual(['a.map']);
  expect(addRecentFile(['a.map'], 'b.map')).toEqual(['b.map', 'a.map']);
  expect(addRecentFile(['a.map', 'b.map'], 'b.map')).toEqual(['b.map', 'a.map']);
});

it('caps the list', () => {
  let list: readonly string[] = [];
  for (let i = 0; i < RECENT_FILES_CAP + 3; i++) {
    list = addRecentFile(list, `map${i}.map`);
  }
  expect(list).toHaveLength(RECENT_FILES_CAP);
  expect(list[0]).toBe(`map${RECENT_FILES_CAP + 2}.map`);
  expect(list[list.length - 1]).toBe('map3.map');
});

it('removes dropped entries', () => {
  expect(removeRecentFile(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
});
