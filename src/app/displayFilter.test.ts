import { describe, expect, it } from 'vitest';
import {
  faceFiltered,
  brushFullyFiltered,
  entityFiltered,
  noDisplayFilter,
  type DisplayFilter,
} from './displayFilter';
import {
  CONTENTS_DETAIL,
  CONTENTS_WATER,
  CONTENTS_PLAYERCLIP,
  SURF_HINT,
  SURF_SKY,
} from '@game/q2/constants';
import { makeBox } from '@core/geom/__tests__/helpers';
import type { MapNode } from '@core/types/index';

const on = (patch: Partial<DisplayFilter>): DisplayFilter => ({ ...noDisplayFilter, ...patch });

describe('displayFilter (T5.26)', () => {
  it('faces filter by category and never when all filters are off', () => {
    expect(faceFiltered({ flags: 0, contents: CONTENTS_PLAYERCLIP }, on({ clip: true }))).toBe(
      true,
    );
    expect(faceFiltered({ flags: SURF_HINT, contents: 0 }, on({ hintSkip: true }))).toBe(true);
    expect(faceFiltered({ flags: 0, contents: CONTENTS_DETAIL }, on({ detail: true }))).toBe(true);
    expect(faceFiltered({ flags: 0, contents: CONTENTS_WATER }, on({ liquids: true }))).toBe(true);
    expect(faceFiltered({ flags: SURF_SKY, contents: 0 }, on({ sky: true }))).toBe(true);
    expect(faceFiltered({ flags: SURF_SKY, contents: CONTENTS_PLAYERCLIP }, noDisplayFilter)).toBe(
      false,
    );
  });

  it('a brush disappears only when every face is filtered', () => {
    const brush = makeBox([0, 0, 0], [64, 64, 64]);
    expect(brushFullyFiltered(brush, on({ detail: true }))).toBe(false);
    const detail = makeBox([0, 0, 0], [64, 64, 64]);
    for (const face of detail.faces) {
      face.tex = { ...face.tex, contents: CONTENTS_DETAIL };
    }
    expect(brushFullyFiltered(detail, on({ detail: true }))).toBe(true);
  });

  it('entities filter by class category', () => {
    const trigger = {
      kind: 'entity',
      id: 'e1',
      children: [],
      props: [['classname', 'trigger_once']],
      hidden: false,
    } as unknown as MapNode;
    const light = {
      kind: 'entity',
      id: 'e2',
      children: [],
      props: [['classname', 'light']],
      hidden: false,
    } as unknown as MapNode;
    expect(entityFiltered(trigger, on({ triggers: true }))).toBe(true);
    expect(entityFiltered(trigger, on({ pointEntities: true }))).toBe(false);
    expect(entityFiltered(light, on({ pointEntities: true }))).toBe(true);
    expect(entityFiltered(light, noDisplayFilter)).toBe(false);
  });
});
