import type { Vec3 } from '@core/types/index';

/**
 * Parses a qbsp3 portal file (.prt): the PRT1 header, the leaf and portal
 * counts, then one line per portal — the vertex count, the two leaf numbers
 * and the winding as "( x y z )" points. Returns the portal polygons in
 * world space (T5.46).
 */
export function parsePrt(text: string): Vec3[][] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length < 2 || !lines[0]!.startsWith('PRT')) {
    throw new Error('not a portal file: bad magic');
  }
  const numPortals = Number(lines[2]);
  if (!Number.isFinite(numPortals)) throw new Error('bad portal count');
  const portals: Vec3[][] = [];
  for (let i = 0; i < numPortals; i++) {
    const line = lines[3 + i];
    if (!line) break;
    const tokens = line.split(/\s+/);
    const count = Number(tokens[0]);
    if (!Number.isFinite(count) || count < 3) continue;
    // tokens: count leaf1 leaf2 then count triples of x y z — the parens are
    // attached to the numbers in qbsp3 output: "(x", "y", "z)".
    const points: Vec3[] = [];
    let at = 3;
    for (let v = 0; v < count && at + 2 < tokens.length + 1; v++) {
      const x = Number((tokens[at] ?? '').replace(/[()]/g, ''));
      const y = Number((tokens[at + 1] ?? '').replace(/[()]/g, ''));
      const z = Number((tokens[at + 2] ?? '').replace(/[()]/g, ''));
      at += 3;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) break;
      points.push([x, y, z]);
    }
    if (points.length >= 3) portals.push(points);
  }
  return portals;
}
