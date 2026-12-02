import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  folderOf,
  planMove,
  planRename,
  searchPrefabs,
  validatePrefabName,
} from './prefabList';

describe('folderOf (T6.21)', () => {
  it('splits at the last slash', () => {
    expect(folderOf('a/b/c')).toBe('a/b');
    expect(folderOf('plain')).toBe('');
  });
});

describe('buildFolderTree (T6.21)', () => {
  it('groups names and lists every level of nested folders', () => {
    const tree = buildFolderTree(['a/b/c', 'a/d', 'e', 'a/b/f']);
    expect(tree.folders).toEqual(['a', 'a/b']);
    expect(tree.byFolder.get('')).toEqual(['e']);
    expect(tree.byFolder.get('a')).toEqual(['a/d']);
    expect(tree.byFolder.get('a/b')).toEqual(['a/b/c', 'a/b/f']);
  });
});

describe('searchPrefabs (T6.21)', () => {
  it('matches case-insensitively and returns all on an empty query', () => {
    expect(searchPrefabs(['a/Big', 'b/small'], 'big')).toEqual(['a/Big']);
    expect(searchPrefabs(['a', 'b'], ' ')).toEqual(['a', 'b']);
  });
});

describe('validatePrefabName (T6.21)', () => {
  it('accepts plain and foldered names', () => {
    expect(validatePrefabName('crate', [])).toBe('crate');
    expect(validatePrefabName('props/crate', [])).toBe('props/crate');
  });

  it('rejects empty, bad characters, library/ and collisions', () => {
    expect(() => validatePrefabName('  ', [])).toThrow('empty');
    expect(() => validatePrefabName('a b', [])).toThrow('bad-characters');
    expect(() => validatePrefabName('library/x', [])).toThrow('library-readonly');
    expect(() => validatePrefabName('x', ['x'])).toThrow('exists');
  });
});

describe('planRename / planMove (T6.21)', () => {
  it('renames within the rules and ignores the entry itself', () => {
    expect(planRename('a', 'b', ['a'])).toBe('b');
    expect(() => planRename('library/x', 'y', [])).toThrow('library-readonly');
  });

  it('moves the base name into the target folder', () => {
    expect(planMove('old/crate', 'new', ['old/crate'])).toBe('new/crate');
    expect(planMove('crate', '', [])).toBe('crate');
    expect(() => planMove('a', 'f', ['f/a'])).toThrow('exists');
  });
});
