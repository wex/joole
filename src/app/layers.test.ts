import { describe, expect, it } from 'vitest';
import { parseLayers, layerState, nodeLayer } from './layers';
import { makeBox } from '@core/geom/__tests__/helpers';

describe('layers (T5.28)', () => {
  it('parseLayers tolerates missing and junk data', () => {
    expect(parseLayers(undefined)).toEqual([]);
    expect(parseLayers({ layers: 'junk' })).toEqual([]);
    expect(
      parseLayers({ layers: [{ id: 'a' }, { id: 'a', name: 'Walls', hidden: true }] }),
    ).toEqual([{ id: 'a', name: 'Walls', hidden: true }]);
  });

  it('layer membership and state come from the node attribute', () => {
    const brush = makeBox([0, 0, 0], [64, 64, 64]);
    expect(nodeLayer(brush)).toBeNull();
    (brush as { layer?: string }).layer = 'a';
    expect(nodeLayer(brush)).toBe('a');
    expect(layerState(brush, [{ id: 'a', name: 'Walls', hidden: true }])).toEqual({
      hidden: true,
      locked: false,
    });
    expect(layerState(brush, [{ id: 'a', name: 'Walls' }])).toEqual({
      hidden: false,
      locked: false,
    });
    expect(layerState(brush, [])).toEqual({ hidden: false, locked: false });
  });
});
