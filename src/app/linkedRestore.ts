import type { RegistryEntry } from './sourceRegistry';

/**
 * The linked-source restore state machine (T4.6), pure and testable.
 * Each linked registry entry is in exactly one state at start-up, and the
 * planner decides what happens to it:
 * - granted permission → open silently in registry order;
 * - prompt → wait for the Reconnect click (permission needs a gesture);
 * - denied or a missing handle → unavailable, listed but never blocking.
 */
export type LinkedState = 'granted' | 'prompt' | 'denied' | 'missing';

export interface LinkedRestorePlan {
  /** Ids to open right away, in registry order. */
  readonly openNow: readonly string[];
  /** Ids waiting for the user's Reconnect click. */
  readonly needReconnect: readonly string[];
  /** Ids that cannot come back this session. */
  readonly unavailable: readonly string[];
}

export function planLinkedRestore(
  entries: readonly RegistryEntry[],
  stateOf: (id: string) => LinkedState,
): LinkedRestorePlan {
  const openNow: string[] = [];
  const needReconnect: string[] = [];
  const unavailable: string[] = [];
  for (const entry of entries) {
    if (entry.mode !== 'linked') {
      continue;
    }
    const state = stateOf(entry.id);
    if (state === 'granted') {
      openNow.push(entry.id);
    } else if (state === 'prompt') {
      needReconnect.push(entry.id);
    } else {
      unavailable.push(entry.id);
    }
  }
  return { openNow, needReconnect, unavailable };
}
