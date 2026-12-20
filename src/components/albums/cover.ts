import type { Review } from '../../data/albums';
import { escapeHtml } from './library';

/** A small, repeatable random source, so an album always gets the same painted sleeve. */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Paper, ink and a highlight for each painted sleeve. The highlight is also the album's accent on the page. */
const PALETTES = [
  { paper: '#1f2b3a', ink: '#d9e2ec', accent: '#7fb7ff' },
  { paper: '#2d1f2a', ink: '#f2dfe6', accent: '#ff8fae' },
  { paper: '#e7dfcf', ink: '#2a2622', accent: '#d2643c' },
  { paper: '#16302b', ink: '#dbeee4', accent: '#6fe0b4' },
  { paper: '#2e2a1c', ink: '#f1e7c6', accent: '#f2c14e' },
  { paper: '#25213a', ink: '#e4e0f7', accent: '#a99bff' },
  { paper: '#c9d6df', ink: '#1d2530', accent: '#3d6fd1' },
  { paper: '#331b17', ink: '#f6ddd2', accent: '#ff7a4d' },
];

const SIZE = 300;

/** The site's own lines, piled into ridges, each hiding the ones behind it. */
function ridges(random: () => number, ink: string, accent: string, paper: string): string {
  const rows = 11 + Math.floor(random() * 6);
  const phase = random() * 10;
  const lit = Math.floor(random() * rows);
  let out = '';
  for (let row = 0; row < rows; row++) {
    const depth = row / (rows - 1);
    const base = SIZE * (0.3 + 0.62 * depth);
    const lift = 14 + 30 * depth * random();
    let d = '';
    for (let x = 0; x <= SIZE; x += 6) {
      const wave = Math.sin(x * 0.02 + row * 0.6 + phase) * 0.6 + Math.sin(x * 0.007 - row * 0.9) * 0.4;
      d += `${x === 0 ? 'M' : 'L'}${x} ${(base - lift * wave).toFixed(1)} `;
    }
    const stroke = row === lit ? accent : ink;
    out += `<path d="${d}L${SIZE} ${SIZE + 2} L0 ${SIZE + 2} Z" fill="${paper}" stroke="${stroke}" stroke-opacity="${row === lit ? 1 : 0.25 + 0.6 * depth}" stroke-width="${row === lit ? 2.2 : 1.2}"/>`;
  }
  return out;
}

/** Rings spreading from a point, like a stone dropped in water, or a record seen from above. */
function rings(random: () => number, ink: string, accent: string): string {
  const cx = SIZE * (0.25 + random() * 0.5);
  const cy = SIZE * (0.25 + random() * 0.5);
  const count = 14 + Math.floor(random() * 10);
  const gap = 9 + random() * 6;
  const lit = 3 + Math.floor(random() * (count - 4));
  let out = '';
  for (let i = 1; i <= count; i++) {
    const on = i === lit;
    out += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(i * gap).toFixed(1)}" fill="none" stroke="${on ? accent : ink}" stroke-opacity="${on ? 1 : (0.75 - (i / count) * 0.55).toFixed(2)}" stroke-width="${on ? 3 : 1.2}"/>`;
  }
  return out + `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(gap * 0.6).toFixed(1)}" fill="${accent}"/>`;
}

/** A sun on a horizon of lines. */
function horizon(random: () => number, ink: string, accent: string): string {
  const r = SIZE * (0.18 + random() * 0.12);
  const cx = SIZE * (0.3 + random() * 0.4);
  const ground = SIZE * (0.55 + random() * 0.1);
  let out = `<circle cx="${cx.toFixed(1)}" cy="${(ground - r * 0.35).toFixed(1)}" r="${r.toFixed(1)}" fill="${accent}"/>`;
  for (let i = 0; i < 16; i++) {
    const y = ground + i ** 1.5 * 1.6;
    if (y > SIZE) break;
    out += `<line x1="0" x2="${SIZE}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${ink}" stroke-opacity="${(0.9 - i * 0.04).toFixed(2)}" stroke-width="${(1 + i * 0.25).toFixed(2)}"/>`;
  }
  return out;
}

/** Bars like a level meter, or a piano roll turned on its side. */
function bars(random: () => number, ink: string, accent: string): string {
  const count = 18 + Math.floor(random() * 10);
  const width = SIZE / count;
  const lit = Math.floor(random() * count);
  let out = '';
  for (let i = 0; i < count; i++) {
    const h = SIZE * (0.12 + 0.6 * Math.abs(Math.sin(i * 0.45 + random() * 0.8)));
    const on = i === lit;
    out += `<rect x="${(i * width + width * 0.2).toFixed(1)}" y="${(SIZE * 0.86 - h).toFixed(1)}" width="${(width * 0.6).toFixed(1)}" height="${h.toFixed(1)}" fill="${on ? accent : ink}" fill-opacity="${on ? 1 : 0.7}"/>`;
  }
  return out;
}

const STYLES = [ridges, rings, horizon, bars];

/** What a painted sleeve looks like, and the album's accent color. */
export function paintedCover(album: Review): { svg: string; accent: string } {
  const random = seeded(album.slug);
  const palette = PALETTES[Math.floor(random() * PALETTES.length)];
  const style = STYLES[Math.floor(random() * STYLES.length)];
  const { paper, ink, accent } = palette;
  const art = style(random, ink, accent, paper);
  const svg = `<svg class="al-painted" viewBox="0 0 ${SIZE} ${SIZE}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="${SIZE}" height="${SIZE}" fill="${paper}"/>
      ${art}
      <text x="18" y="30" fill="${ink}" font-family="Oxanium, sans-serif" font-size="11" font-weight="600" letter-spacing="2.4">${escapeHtml(album.artist.toUpperCase())}</text>
      <text x="18" y="${SIZE - 18}" fill="${ink}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="20">${escapeHtml(album.title)}</text>
    </svg>`;
  return { svg, accent };
}

/** The sleeve's picture: the album's cover if it has one, or a painted one. */
export function coverHtml(album: Review): string {
  if (album.cover) return `<img src="${album.cover}" alt="" loading="lazy" decoding="async" draggable="false">`;
  return paintedCover(album).svg;
}

/**
 * The strongest color in a cover, lifted so it reads on the dark page. Covers are on this
 * site, so their pixels can be read. Resolves to null for a grey cover (or one that won't load).
 */
export function accentFromImage(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onerror = () => resolve(null);
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 24;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(image, 0, 0, 24, 24);
        const data = context.getImageData(0, 0, 24, 24).data;
        let best = { weight: 0, r: 0, g: 0, b: 0 };
        // Pixels are grouped into rough hues; the busiest vivid one wins
        const buckets = new Map<number, { weight: number; r: number; g: number; b: number }>();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const saturation = max === 0 ? 0 : (max - min) / max;
          if (saturation < 0.25 || max < 50) continue;
          const hue = Math.round(rgbHue(r, g, b) / 30) % 12;
          const bucket = buckets.get(hue) ?? { weight: 0, r: 0, g: 0, b: 0 };
          const weight = saturation * (max / 255);
          bucket.weight += weight;
          bucket.r += r * weight;
          bucket.g += g * weight;
          bucket.b += b * weight;
          buckets.set(hue, bucket);
          if (bucket.weight > best.weight) best = bucket;
        }
        if (best.weight === 0) return resolve(null);
        const color = [best.r, best.g, best.b].map((c) => c / best.weight);
        // Brighten until it stands out on the page's dark blue-grey
        const lift = 210 / Math.max(...color);
        resolve(`rgb(${color.map((c) => Math.round(Math.min(255, c * Math.max(1, lift)))).join(', ')})`);
      } catch {
        resolve(null);
      }
    };
    image.src = src;
  });
}

function rgbHue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
}
