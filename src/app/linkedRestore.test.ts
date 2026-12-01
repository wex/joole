import { describe, expect, it } from 'vitest';
import { planLinkedRestore } from './linkedRestore';
import type { RegistryEntry } from './sourceRegistry';

function entry(id: string, mode: 'linked' | 'cached' = 'linked'): RegistryEntry {
  return { id, kind: 'pack', name: id, mode, enabled: true, mount: '', fingerprint: '' };
}

describe('planLinkedRestore (T4.6)', () => {
  it('granted entries open silently in registry order', () => {
    const plan = planLinkedRestore([entry('a'), entry('b'), entry('c')], () => 'granted');
    expect(plan.openNow).toEqual(['a', 'b', 'c']);
    expect(plan.needReconnect).toEqual([]);
  });

  it('prompt entries wait for the click, denied and missing are unavailable', () => {
    const states: Record<string, 'granted' | 'prompt' | 'denied' | 'missing'> = {
      a: 'prompt',
      b: 'denied',
      c: 'missing',
      d: 'granted',
    };
    const plan = planLinkedRestore(
      [entry('a'), entry('b'), entry('c'), entry('d')],
      (id) => states[id]!,
    );
    expect(plan.openNow).toEqual(['d']);
    expect(plan.needReconnect).toEqual(['a']);
    expect(plan.unavailable).toEqual(['b', 'c']);
  });

  it('cached entries are not part of the linked plan', () => {
    const plan = planLinkedRestore([entry('a', 'cached'), entry('b')], () => 'granted');
    expect(plan.openNow).toEqual(['b']);
  });
});
