import { describe, expect, it } from 'vitest';
import { shadePoint, type PreviewLight } from '@core/geom/lightPreview';
import {
  angleDirection,
  lightColor,
  lightIntensity,
  lightStopdot,
  previewLightOfEntity,
} from '@game/q2/lights';
import { extractPreviewLights } from './lightPreview';
import { SURF_LIGHT } from '@game/q2/constants';

const point: PreviewLight = {
  kind: 'point',
  origin: [0, 0, 100],
  color: [1, 1, 1],
  intensity: 300,
  normal: [0, 0, -1],
  stopdot: 0,
};

describe('shadePoint (T6.18)', () => {
  it('point light: linear falloff times the incidence cosine', () => {
    // Directly below at distance 100, normal facing up: scale = 300-100.
    const [r] = shadePoint([0, 0, 0], [0, 0, 1], [point]);
    expect(r).toBeCloseTo(200, 5);
  });

  it('is zero behind the surface', () => {
    const [r] = shadePoint([0, 0, 0], [0, 0, -1], [point]);
    expect(r).toBe(0);
  });

  it('is zero beyond the intensity range', () => {
    const [r] = shadePoint([0, 0, -200], [0, 0, 1], [point]);
    expect(r).toBe(0);
  });

  it('spot light cuts off outside the cone', () => {
    const spot: PreviewLight = { ...point, kind: 'spot', stopdot: Math.cos((10 / 180) * Math.PI) };
    // Straight below is inside the 10-degree cone.
    expect(shadePoint([0, 0, 0], [0, 0, 1], [spot])[0]).toBeGreaterThan(0);
    // Far to the side is outside it.
    expect(shadePoint([90, 0, 0], [0, 0, 1], [spot])[0]).toBe(0);
  });

  it('surface light falls off with the square of the distance', () => {
    const surface: PreviewLight = {
      kind: 'surface',
      origin: [0, 0, 100],
      color: [1, 1, 1],
      intensity: 10000,
      normal: [0, 0, -1],
      stopdot: 0,
    };
    const near = shadePoint([0, 0, 0], [0, 0, 1], [surface])[0];
    const far = shadePoint([0, 0, -100], [0, 0, 1], [surface])[0];
    expect(near / far).toBeCloseTo(4, 3);
  });
});

describe('q2 light keys (T6.18)', () => {
  it('reads light then _light then the 300 default', () => {
    expect(lightIntensity({ light: '500' })).toBe(500);
    expect(lightIntensity({ _light: '400' })).toBe(400);
    expect(lightIntensity({})).toBe(300);
  });

  it('normalizes _color so the largest channel is 1', () => {
    expect(lightColor({ _color: '2 1 0.5' })).toEqual([1, 0.5, 0.25]);
    expect(lightColor({})).toEqual([1, 1, 1]);
  });

  it('the cone default is 10 degrees as a cosine', () => {
    expect(lightStopdot({})).toBeCloseTo(Math.cos((10 / 180) * Math.PI), 6);
  });

  it('angle directions follow the quake convention', () => {
    expect(angleDirection({ angle: '-1' })).toEqual([0, 0, 1]);
    expect(angleDirection({ angle: '-2' })).toEqual([0, 0, -1]);
    expect(angleDirection({ angle: '0' })).toEqual([1, 0, 0]);
    expect(angleDirection({ angle: '90' })[1]).toBeCloseTo(1, 6);
  });

  it('a light with a target becomes a spot pointing at it', () => {
    const light = previewLightOfEntity(
      { classname: 'light', keys: { target: 't1' }, origin: [0, 0, 100] },
      [100, 0, 0],
    );
    expect(light?.kind).toBe('spot');
    expect(light?.normal[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(light?.normal[2]).toBeCloseTo(-Math.SQRT1_2, 5);
  });
});

describe('extractPreviewLights (T6.18)', () => {
  it('reads entity lights and SURF_LIGHT faces', () => {
    const document = {
      worldspawn: 'w',
      parent: new Map(),
      nodes: new Map([
        [
          'e1',
          {
            kind: 'entity' as const,
            id: 'e1',
            props: [
              ['classname', 'light'],
              ['origin', '0 0 128'],
              ['light', '400'],
            ],
            children: [],
          },
        ],
        [
          'b1',
          {
            kind: 'brush' as const,
            id: 'b1',
            faces: [
              {
                points: [
                  [0, 0, 0],
                  [0, 64, 0],
                  [64, 0, 0],
                ] as never,
                tex: {
                  name: 'e1u1/light1',
                  xshift: 0,
                  yshift: 0,
                  rotation: 0,
                  xscale: 1,
                  yscale: 1,
                },
              },
            ],
          },
        ],
      ]),
    };
    const lights = extractPreviewLights(
      document as never,
      new Map([['e1u1/light1', { flags: SURF_LIGHT, value: 150 }]]),
    );
    expect(lights).toHaveLength(2);
    expect(lights[0]!.kind).toBe('point');
    expect(lights[0]!.intensity).toBe(400);
    expect(lights[1]!.kind).toBe('surface');
    expect(lights[1]!.intensity).toBe(150);
  });

  it('ignores faces whose texture has no light value', () => {
    const document = {
      worldspawn: 'w',
      parent: new Map(),
      nodes: new Map([
        [
          'b1',
          {
            kind: 'brush' as const,
            id: 'b1',
            faces: [
              {
                points: [
                  [0, 0, 0],
                  [0, 64, 0],
                  [64, 0, 0],
                ] as never,
                tex: {
                  name: 'e1u1/brick',
                  xshift: 0,
                  yshift: 0,
                  rotation: 0,
                  xscale: 1,
                  yscale: 1,
                },
              },
            ],
          },
        ],
      ]),
    };
    const lights = extractPreviewLights(
      document as never,
      new Map([['e1u1/brick', { flags: 0, value: 0 }]]),
    );
    expect(lights).toHaveLength(0);
  });
});
