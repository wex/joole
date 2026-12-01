import { describe, expect, it } from 'vitest';
import { directoryOrder, pakcmp } from './searchOrder';

describe('pakcmp', () => {
  it('sorts pakN numerically, not lexically', () => {
    const sorted = ['pak17.pak', 'pak2.pak', 'pak0.pak', 'pak10.pak'].sort(pakcmp);
    expect(sorted).toEqual(['pak0.pak', 'pak2.pak', 'pak10.pak', 'pak17.pak']);
  });

  it('sorts pak files before named files', () => {
    const sorted = ['abc.pak', 'pak0.pak', 'zzz.pkz'].sort(pakcmp);
    expect(sorted).toEqual(['pak0.pak', 'abc.pak', 'zzz.pkz']);
  });

  it('named files sort case-insensitively', () => {
    const sorted = ['Beta.pak', 'alpha.pak'].sort(pakcmp);
    expect(sorted).toEqual(['alpha.pak', 'Beta.pak']);
  });

  it('a pak name without digits counts as number 0', () => {
    const sorted = ['pakfoo.pak', 'pak3.pak'].sort(pakcmp);
    expect(sorted).toEqual(['pakfoo.pak', 'pak3.pak']);
  });
});

describe('directoryOrder', () => {
  function files(entries: ReturnType<typeof directoryOrder>): string[] {
    return entries.map((e) => (e.kind === 'pack' ? `pack:${e.file}` : 'dir'));
  }

  it('matches vanilla FS_AddGameDirectory for pak0 to pak9: highest first', () => {
    const order = directoryOrder(Array.from({ length: 10 }, (_, i) => `pak${i}.pak`));
    const packs = order
      .filter((e) => e.kind === 'pack')
      .map((e) => (e.kind === 'pack' ? e.file : ''));
    expect(packs).toEqual(Array.from({ length: 10 }, (_, i) => `pak${9 - i}.pak`));
    expect(order[order.length - 1]).toEqual({ kind: 'dir' });
  });

  it('mixed pakN and named packs: reverse of the sorted order', () => {
    const order = directoryOrder(['xyz.pak', 'pak2.pak', 'abc.pak', 'pak17.pak', 'pak0.pak']);
    expect(files(order)).toEqual([
      'pack:xyz.pak',
      'pack:abc.pak',
      'pack:pak17.pak',
      'pack:pak2.pak',
      'pack:pak0.pak',
      'dir',
    ]);
  });

  it('pkz files are packs too, matched case-insensitively', () => {
    const order = directoryOrder(['PAK0.PAK', 'Pak1.Pkz', 'readme.txt']);
    expect(order.filter((e) => e.kind === 'pack')).toHaveLength(2);
  });
});
