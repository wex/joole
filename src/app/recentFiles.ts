/**
 * The recent-files list maintenance (T5.4). The list holds file names
 * in most-recent-first order; handles for reopening are keyed by the
 * same name in browser storage when the File System Access API
 * provided one.
 */
export const RECENT_FILES_CAP = 8;

/** Prepends a name, deduplicated and capped. */
export function addRecentFile(
  list: readonly string[],
  name: string,
  cap: number = RECENT_FILES_CAP,
): readonly string[] {
  return [name, ...list.filter((entry) => entry !== name)].slice(0, cap);
}

/** Removes a name, for entries whose file can no longer be opened. */
export function removeRecentFile(list: readonly string[], name: string): readonly string[] {
  return list.filter((entry) => entry !== name);
}
