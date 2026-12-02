/**
 * Display filters (T5.26): view state that hides whole categories of content
 * from the views and from picking. Never stored in the document.
 */
import {
  CONTENTS_DETAIL,
  CONTENTS_WATER,
  CONTENTS_LAVA,
  CONTENTS_SLIME,
  CONTENTS_PLAYERCLIP,
  CONTENTS_MONSTERCLIP,
  SURF_HINT,
  SURF_NODRAW,
  SURF_SKIP,
  SURF_SKY,
} from '@game/q2/constants';
import type { BrushNode, FaceTexture, MapNode } from '@core/types/index';

export interface DisplayFilter {
  /** Clip faces (player/monster clip contents). */
  readonly clip: boolean;
  /** Hint and skip faces. */
  readonly hintSkip: boolean;
  /** Faces of detail brushes (detail contents). */
  readonly detail: boolean;
  /** Liquid contents (water, lava, slime). */
  readonly liquids: boolean;
  /** Sky faces. */
  readonly sky: boolean;
  /** Trigger entities, brush or point (classname trigger_*). */
  readonly triggers: boolean;
  /** Point entities other than triggers. */
  readonly pointEntities: boolean;
}

export const noDisplayFilter: DisplayFilter = {
  clip: false,
  hintSkip: false,
  detail: false,
  liquids: false,
  sky: false,
  triggers: false,
  pointEntities: false,
};

/** Whether a single face is hidden by the filter. */
export function faceFiltered(
  tex: Pick<FaceTexture, 'flags' | 'contents'>,
  filter: DisplayFilter,
): boolean {
  if (filter.clip && tex.contents & (CONTENTS_PLAYERCLIP | CONTENTS_MONSTERCLIP)) return true;
  if (filter.hintSkip && tex.flags & (SURF_HINT | SURF_SKIP)) return true;
  if (filter.detail && tex.contents & CONTENTS_DETAIL) return true;
  if (filter.liquids && tex.contents & (CONTENTS_WATER | CONTENTS_LAVA | CONTENTS_SLIME))
    return true;
  if (filter.sky && tex.flags & SURF_SKY) return true;
  // NODRAW faces are never filtered away on their own: they already render
  // dimmed, and hiding them would make whole tool brushes invisible.
  void SURF_NODRAW;
  return false;
}

/** Whether every face of a brush is filtered — the brush itself disappears. */
export function brushFullyFiltered(brush: BrushNode, filter: DisplayFilter): boolean {
  return brush.faces.length > 0 && brush.faces.every((face) => faceFiltered(face.tex, filter));
}

/** Whether an entity node is hidden by the filter. */
export function entityFiltered(node: MapNode, filter: DisplayFilter): boolean {
  if (node.kind !== 'entity') return false;
  const classname = node.props.find(([key]) => key === 'classname')?.[1] ?? '';
  if (!classname || classname === 'worldspawn') return false;
  if (classname.startsWith('trigger_')) return filter.triggers;
  // Brush entities have brush children; only point entities fall under the
  // point-entity filter.
  if (node.children.length === 0) return filter.pointEntities;
  return false;
}
