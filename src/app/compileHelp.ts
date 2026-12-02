/**
 * Compile-error help (T5.45): known qbsp3/qvis3/qrad3 messages with an
 * explanation and a fix, written fresh from the tool sources in `tools/`.
 * Matching is a substring test on the log line, first hit wins, so the
 * patterns go from most to least specific.
 */
export interface CompileHelpEntry {
  readonly pattern: string;
  readonly explanation: string;
  readonly fix: string;
}

export const COMPILE_HELP: readonly CompileHelpEntry[] = [
  {
    pattern: 'entity leaked',
    explanation:
      'qbsp3 traced open space from an entity to the void: the map is not sealed. It wrote the leak path to the .lin file.',
    fix: 'Use the leak display to follow the red line from the entity to the gap, then close the hole with structural brushes.',
  },
  {
    pattern: 'leak file',
    explanation: 'A leak stops the compile chain: qvis3 cannot run on an unsealed map.',
    fix: 'Seal the map first; vis and lighting run automatically once qbsp3 reports no leak.',
  },
  {
    pattern: 'mixed face contents',
    explanation:
      'One brush mixes structural and content-bearing tool textures (for example water on one face, solid on another). Quake 2 brushes are all-or-nothing.',
    fix: 'Split the brush or make every face of it share the same content type. The brush id in the message selects it.',
  },
  {
    pattern: 'duplicate plane',
    explanation:
      'The brush has two planes facing the same direction, so it is degenerate and qbsp3 cannot build it.',
    fix: 'Delete the brush or rebuild it. It usually comes from dragging vertices across each other.',
  },
  {
    pattern: 'misaligned',
    explanation:
      'A face texture uses non-axis-aligned projection without valid vectors, or the texture alignment is corrupt.',
    fix: 'Select the face in the Texture tool and reset its alignment, or reapply the texture.',
  },
  {
    pattern: 'no texture',
    explanation:
      'A face names a texture the game data does not carry, so qbsp3 cannot write its surface info.',
    fix: 'Open Game Data and add the pack or folder the texture lives in, or replace the texture on the face.',
  },
  {
    pattern: 'bad surface extents',
    explanation:
      'The lightmap grid of a face exceeds the engine limit — almost always a texture scaled near zero or a huge face.',
    fix: 'Raise the texture scale on the face or split the brush into smaller pieces.',
  },
  {
    pattern: 'brush plane with no normal',
    explanation: 'A brush plane lost its orientation, usually through corrupted map text.',
    fix: 'Delete and rebuild the brush; the brush id is in the message.',
  },
  {
    pattern: 'numportals',
    explanation:
      'qvis3 hit its portal limit: the map has more open portal area than the tool handles.',
    fix: 'Simplify the vis structure — fewer small openings, more structural blocking — or use hint brushes to control portal cutting.',
  },
  {
    pattern: 'no visible faces',
    explanation: 'qvis3 found no geometry to process; the bsp is empty after qbsp3.',
    fix: 'Check that the map has visible structural brushes and that qbsp3 finished without errors.',
  },
  {
    pattern: 'thread',
    explanation: 'A worker thread inside the compile tool failed.',
    fix: 'Retry the compile. If it persists, the map may hit a memory limit — try fewer brushes or a smaller lightmap load.',
  },
  {
    pattern: 'no entities',
    explanation:
      'qrad3 found no light-emitting entities or lit surfaces, so there is nothing to compute.',
    fix: 'Add light entities or self-lit textures before lighting the map.',
  },
  {
    pattern: 'out of memory',
    explanation: 'The compile tool ran out of memory inside the browser worker.',
    fix: 'Close other tabs, or reduce the map size — qrad3 memory grows with the number of lit faces.',
  },
];

/** The help entry for a log line, or null when nothing matches. */
export function compileHelpFor(text: string): CompileHelpEntry | null {
  const lower = text.toLowerCase();
  for (const entry of COMPILE_HELP) {
    if (lower.includes(entry.pattern)) return entry;
  }
  return null;
}
