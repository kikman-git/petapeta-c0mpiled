// How words sit straight on a wide picture, shared by the print files and the web. Keep this file free of imports.

/** The haze behind the words: a grid of the picture's own background colours, stretched smoothly over the words. */
export const HAZE = { cols: 8, rows: 6, sample: 4, opacity: 0.88 };
/** How far the haze reaches past the words box on its inner sides and how long its edge fades, in the book's unit (--u). */
export const HAZE_EDGE = { reach: 2.5, fade: 5 };
/** The fade of the haze's edge as [position along the fade, opacity]; mirrors --fade in web/src/app.css. */
export const HAZE_FADE: [number, number][] = [[0, 1], [0.25, 0.8], [0.6, 0.4], [0.85, 0.13], [1, 0]];

export interface Blend { ink: number[]; cells: number[][] }

type Colour = ArrayLike<number>;
const BASE_INK = [0x35, 0x3d, 0x32];
const CREAM = [0xff, 0xfd, 0xf8];
// Background luminance that gives dark ink, or pale ink, about 5.5:1 contrast.
const LIGHT_ENOUGH = 0.42;
const DARK_ENOUGH = 0.13;

const linear = (value: number) => { const s = value / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (colour: Colour, at = 0) => 0.2126 * linear(colour[at]) + 0.7152 * linear(colour[at + 1]) + 0.0722 * linear(colour[at + 2]);
const lightness = (light: number) => 116 * Math.cbrt(light) - 16;
const mix = (a: Colour, b: Colour, share: number) => [0, 1, 2].map(index => Math.round(a[index] + (b[index] - a[index]) * share));

/** The least of `toward` mixed into the colour that brings its luminance to the target. */
function pulled(colour: Colour, toward: Colour, target: number): number[] {
  const rising = luminance(toward) > luminance(colour);
  let low = 0, high = 1;
  for (let step = 0; step < 14; step++) {
    const middle = (low + high) / 2;
    if ((luminance(mix(colour, toward, middle)) < target) === rising) low = middle; else high = middle;
  }
  return mix(colour, toward, high);
}
const toned = (colour: Colour, target: number) => pulled(colour, luminance(colour) > target ? [0, 0, 0] : [255, 255, 255], target);

/** The mean of the lightest (or darkest) two fifths of the pixels: the background, without what is drawn on it. */
function ground(pixels: number[][], light: boolean): number[] {
  const kept = [...pixels].sort((a, b) => (light ? b[3] - a[3] : a[3] - b[3])).slice(0, Math.max(1, Math.ceil(pixels.length * 0.4)));
  return [0, 1, 2].map(channel => kept.reduce((sum, pixel) => sum + pixel[channel], 0) / kept.length);
}

/** Ink and haze for words on a picture, from the RGBA pixels under the haze (HAZE.cols x HAZE.rows cells of HAZE.sample pixels each way). */
export function blendOf(rgba: Colour): Blend {
  const width = HAZE.cols * HAZE.sample;
  const pixels: number[][] = [];
  for (let at = 0; at + 3 < rgba.length; at += 4) pixels.push([rgba[at], rgba[at + 1], rgba[at + 2], luminance(rgba, at)]);
  if (pixels.length < width * HAZE.rows * HAZE.sample) return { ink: BASE_INK, cells: [] };
  const grounds = [true, false].map(light => {
    const cells: number[][] = [];
    for (let row = 0; row < HAZE.rows; row++) {
      for (let col = 0; col < HAZE.cols; col++) {
        const own: number[][] = [];
        for (let y = 0; y < HAZE.sample; y++) for (let x = 0; x < HAZE.sample; x++) own.push(pixels[(row * HAZE.sample + y) * width + col * HAZE.sample + x]);
        cells.push(ground(own, light));
      }
    }
    return cells;
  });
  // The ink that asks less change of the picture wins; a pale haze passes for light, a dark one for a smudge, so dark ink gets the benefit of the doubt.
  const lift = grounds[0].reduce((sum, cell) => sum + Math.max(0, lightness(LIGHT_ENOUGH) - lightness(luminance(cell))), 0);
  const lower = grounds[1].reduce((sum, cell) => sum + Math.max(0, lightness(luminance(cell)) - lightness(DARK_ENOUGH)), 0);
  const darkInk = lift <= lower * 1.5;
  const target = darkInk ? LIGHT_ENOUGH : DARK_ENOUGH;
  const short = (colour: Colour) => (darkInk ? luminance(colour) < target : luminance(colour) > target);
  const whole = ground(pixels, darkInk);
  const safe = short(whole) ? toned(whole, target) : whole;
  // A cell something is drawn across borrows the area's background until the ink reads on it.
  const cells = grounds[darkInk ? 0 : 1].map(colour => (short(colour) ? pulled(colour, safe, target) : colour).map(Math.round));
  const mean = [0, 1, 2].map(channel => cells.reduce((sum, cell) => sum + cell[channel], 0) / cells.length);
  return { ink: darkInk ? mix(BASE_INK, toned(mean, 0.03), 0.5) : mix(CREAM, toned(mean, 0.85), 0.35), cells };
}

export const INK_HEX = /^#[0-9a-f]{6}$/i;

export function coverInk(rgba: Colour): string {
  const levels: number[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]) levels.push(luminance(rgba, i));
  }
  if (!levels.length) return '#352925';
  // The median keeps a few stars or ornaments from deciding the ink for the whole line.
  levels.sort((a, b) => a - b);
  const ground = levels[Math.floor(levels.length / 2)] + 0.05;
  const darkContrast = ground / (luminance([53, 41, 37]) + 0.05);
  const lightContrast = (luminance(CREAM) + 0.05) / ground;
  return lightContrast > darkContrast ? '#fffdf8' : '#352925';
}
