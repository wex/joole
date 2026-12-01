/**
 * The export-resource collector (T4.10): pure path rules from the
 * document to game-relative paths. Sky suffixes and the sound prefix are
 * verified against the engine source (ext/Quake-2 ref_gl/gl_warp.c
 * R_SetSky: env/<sky><suf>.pcx|tga with rt,bk,lf,ft,up,dn; game/g_target.c
 * SP_target_speaker: .wav appended when missing; client sound registration
 * prepends sound/), verified 02.12.2026.
 */
export interface CollectorInput {
  /** Texture names in use, without the `textures/` prefix or `.wal`. */
  readonly textures: ReadonlySet<string>;
  /** Animation chains: texture name to the next frame's name. */
  readonly animNext: ReadonlyMap<string, string>;
  /** The worldspawn `sky` value, or null. */
  readonly sky: string | null;
  /** `noise` values of the document's target_speaker entities. */
  readonly noises: readonly string[];
  /** `maps/<name>.bsp` when the compiled map is included, else null. */
  readonly bspPath: string | null;
}

const SKY_SUFFIXES = ['rt', 'bk', 'lf', 'ft', 'up', 'dn'] as const;

/** The candidate paths in a stable, deduplicated order. */
export function collectResourcePaths(input: CollectorInput): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    const normalized = path.replace(/\\/g, '/').toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  };

  // Textures in use plus the remaining frames of each animation chain.
  for (const name of [...input.textures].sort()) {
    add(`textures/${name}.wal`);
    const visited = new Set<string>([name]);
    let next = input.animNext.get(name);
    while (next && !visited.has(next)) {
      visited.add(next);
      add(`textures/${next}.wal`);
      next = input.animNext.get(next);
    }
  }

  // The six sky images: env/<sky><suffix> in both flavours the engine
  // tries; the resolver keeps whichever exists.
  if (input.sky) {
    for (const suffix of SKY_SUFFIXES) {
      add(`env/${input.sky}${suffix}.pcx`);
      add(`env/${input.sky}${suffix}.tga`);
    }
  }

  // Entity sounds: .wav appended when missing, sound/ prepended.
  for (const noise of input.noises) {
    if (!noise || noise.startsWith('#') || noise.startsWith('*')) {
      continue;
    }
    const file = noise.toLowerCase().includes('.wav') ? noise : `${noise}.wav`;
    add(`sound/${file}`);
  }

  if (input.bspPath) {
    add(input.bspPath);
  }
  return out;
}
