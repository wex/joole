/**
 * The package ordering inside one game directory as a pure function, after
 * q2pro's pakcmp (ext/q2pro/src/common/files.c, verified on 24.11.2026).
 *
 * Packages whose name starts with "pak" (case-insensitive) sort first in
 * numerical order of the digits after "pak", the rest in case-insensitive
 * alphabetical order. The lookup runs in reverse, so the package sorted
 * last is searched first, and the loose files of the directory come after
 * all its packages. The ordering of whole directories against each other
 * is the source list's business in the app layer (T4.2): q2pro's mod-before-
 * baseq2 composition is just one possible list order.
 */

function startsWithPak(name: string): boolean {
  return name.slice(0, 3).toLowerCase() === 'pak';
}

/** strtoul on the characters after "pak": leading digits, or 0. */
function pakNumber(name: string): number {
  const match = /^\d+/.exec(name.slice(3));
  return match ? parseInt(match[0], 10) : 0;
}

function alphaCmp(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la < lb) {
    return -1;
  }
  if (la > lb) {
    return 1;
  }
  return 0;
}

/** q2pro's pakcmp: ascending sort order for pack file names. */
export function pakcmp(a: string, b: string): number {
  const aPak = startsWithPak(a);
  const bPak = startsWithPak(b);
  if (aPak && bPak) {
    const na = pakNumber(a);
    const nb = pakNumber(b);
    if (na !== nb) {
      return na - nb;
    }
    return alphaCmp(a, b);
  }
  if (aPak) {
    return -1;
  }
  if (bPak) {
    return 1;
  }
  return alphaCmp(a, b);
}

function isPackFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.pak') || lower.endsWith('.pkz');
}

export type DirectoryOrderEntry = { kind: 'pack'; file: string } | { kind: 'dir' };

/**
 * The ordered search entries of one game directory, first searched first:
 * the packages in reverse pakcmp order, then the loose files.
 */
export function directoryOrder(files: readonly string[]): DirectoryOrderEntry[] {
  const packs = files.filter(isPackFile).sort(pakcmp);
  const result: DirectoryOrderEntry[] = [];
  for (let i = packs.length - 1; i >= 0; i--) {
    result.push({ kind: 'pack', file: packs[i]! });
  }
  result.push({ kind: 'dir' });
  return result;
}
