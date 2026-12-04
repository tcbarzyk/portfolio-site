import type { Theme } from './chart';

/** Hues are tallied in slices of this many degrees. */
const SLICE = 10;
/** Pixels greyer or darker than this say nothing about an image's color. */
const MIN_SATURATION = 0.25;
const MIN_VALUE = 0.2;
/** Share of an image that must be colorful for it to set a theme. */
const MIN_COLORFUL = 0.04;
/** A second color counts if it is this far from the first and this common beside it. */
const SECOND = { apart: 50, share: 0.25 };
/** Degrees either side of a single color that the lanes spread over. */
const SPREAD = 32;
/** Red marks misses, so hues this close to it move to the orange or pink beside it. */
const RED = { within: 15, orange: 22, pink: 332 };
/** Soft and light, like the built-in songs, so any image stays readable on black. */
const TONE = { saturation: 0.85, lightness: 0.74, accentLightness: 0.68 };
/** The image is shrunk to this many pixels square before counting. */
const SAMPLE = 48;

const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
/** The shorter way round from one hue to another, in degrees. */
const arc = (from: number, to: number) => turn(to - from + 180) - 180;

function clearOfRed(hue: number): number {
  const at = turn(hue);
  if (Math.abs(arc(0, at)) > RED.within) return at;
  return arc(0, at) >= 0 ? RED.orange : RED.pink;
}

/** An "r, g, b" string for a hue at the given saturation and lightness. */
function rgb(hue: number, saturation: number, lightness: number): string {
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [channel(0), channel(8), channel(4)].join(', ');
}

/** The color `amount` of the way from one "r, g, b" string to another. */
export function blend(from: string, to: string, amount: number): string {
  const target = to.split(',').map(Number);
  return from
    .split(',')
    .map((channel, i) => Math.round(Number(channel) + (target[i] - Number(channel)) * amount))
    .join(', ');
}

/** A theme with any color brighter than `most` (0 to 255) darkened to it, keeping its hue. */
export function subdued(theme: Theme, most: number): Theme {
  const dim = (color: string) => {
    const [r, g, b] = color.split(',').map(Number);
    const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
    const scale = Math.min(most / brightness, 1) || 1;
    return [r, g, b].map((channel) => Math.round(channel * scale)).join(', ');
  };
  return { ...theme, lanes: theme.lanes.map(dim) as Theme['lanes'], accent: dim(theme.accent) };
}

/** A song theme drawn from an image's RGBA pixels, or null if it's too grey to give one. */
export function themeFromPixels(pixels: Uint8ClampedArray): Theme | null {
  const slices = Array<number>(360 / SLICE).fill(0);
  let colorful = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const high = Math.max(r, g, b);
    const range = high - Math.min(r, g, b);
    if (range === 0 || range / high < MIN_SATURATION || high / 255 < MIN_VALUE) continue;
    const sixth = high === r ? (g - b) / range : high === g ? (b - r) / range + 2 : (r - g) / range + 4;
    // Vivid pixels count for more than muted ones
    slices[Math.floor(turn(sixth * 60) / SLICE) % slices.length] += (range / high) * (high / 255);
    colorful++;
  }
  if (colorful < (pixels.length / 4) * MIN_COLORFUL) return null;

  // Each slice shares with its neighbors, so a color straddling two isn't split
  const weights = slices.map((weight, i) => weight + (slices.at(i - 1)! + slices[(i + 1) % slices.length]) / 2);
  const hueOf = (i: number) => i * SLICE + SLICE / 2;
  const heaviest = (among: number[]) => among.reduce((best, i) => (weights[i] > weights[best] ? i : best), among[0]);
  const all = weights.map((_, i) => i);
  const first = heaviest(all);
  const others = all.filter((i) => Math.abs(arc(hueOf(first), hueOf(i))) >= SECOND.apart);
  const second = heaviest(others);

  const main = hueOf(first);
  const paired = weights[second] >= weights[first] * SECOND.share;
  const from = paired ? main : main - SPREAD;
  const sweep = paired ? arc(main, hueOf(second)) : SPREAD * 2;
  const lanes = [0, 1, 2, 3].map((lane) =>
    rgb(clearOfRed(from + (sweep * lane) / 3), TONE.saturation, TONE.lightness),
  ) as Theme['lanes'];
  return { lanes, accent: rgb(clearOfRed(main), TONE.saturation, TONE.accentLightness), background: '0, 0, 0' };
}

/** A theme from an image file, or null if it can't be read or has no color to give. */
export async function themeFromImage(data: Uint8Array<ArrayBuffer>): Promise<Theme | null> {
  try {
    const image = await createImageBitmap(new Blob([data]));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SAMPLE;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
    image.close();
    return themeFromPixels(context.getImageData(0, 0, SAMPLE, SAMPLE).data);
  } catch (error) {
    console.warn(error);
    return null;
  }
}
