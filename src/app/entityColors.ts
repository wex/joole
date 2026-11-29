/**
 * Entity display-color sanitizing (T3.2): red is reserved for selection,
 * so definition colors in the red hue range are rotated out of it for
 * display. The parsed definition data itself is never rewritten — this is
 * a pure display mapping applied in the renderer callback, and mod-provided
 * definitions get the same treatment. Saturation and lightness are
 * preserved so the class color keeps its visual character; a hue rotation
 * of +150 degrees moves red to green-cyan, orange-red towards cyan and
 * magenta-red towards green, none of which collide with the selection red,
 * the face-highlight yellow or the invalid-edit orange.
 */

type Rgb = readonly [number, number, number];

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  if (delta < 1e-12) return [0, 0, lightness];
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === r) hue = 60 * (((g - b) / delta) % 6);
  else if (max === g) hue = 60 * ((b - r) / delta + 2);
  else hue = 60 * ((r - g) / delta + 4);
  return [((hue % 360) + 360) % 360, saturation, lightness];
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  if (saturation < 1e-12) return [lightness, lightness, lightness];
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((h % 2) - 1));
  let rgb: [number, number, number];
  if (h < 1) rgb = [chroma, x, 0];
  else if (h < 2) rgb = [x, chroma, 0];
  else if (h < 3) rgb = [0, chroma, x];
  else if (h < 4) rgb = [0, x, chroma];
  else if (h < 5) rgb = [x, 0, chroma];
  else rgb = [chroma, 0, x];
  const m = lightness - chroma / 2;
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
}

/**
 * The display color for an entity definition color: unchanged outside the
 * red range, hue-rotated by +150 degrees inside it. The red range is hue
 * 0–30 or 330–360 with a saturation of at least 0.2, so near-neutral greys
 * with a slight red tint are left alone.
 */
export function sanitizeEntityColor(color: Rgb): [number, number, number] {
  const [hue, saturation, lightness] = rgbToHsl(color);
  if (saturation < 0.2 || (hue > 30 && hue < 330)) {
    return [color[0], color[1], color[2]];
  }
  return hslToRgb(hue + 150, saturation, lightness);
}
