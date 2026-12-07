import type { LinePoint } from './lineShapes';

/**
 * The home page's lines: stacked ridges, each hiding the ones behind it, with
 * nearer ones standing taller. Heights are in pixels at an 800px-tall window and
 * scale with the real height.
 */
export const RIDGE = {
  /** How tall the ridges stand, and how large and smooth their features are. */
  amp: 1.2,
  scale: 1.3,
  /** Higher values make neighbouring lines move more alike. */
  coherence: 0.8,
  /** Fine detail on top of the large shapes, and a gentle diagonal swell. */
  detail: 0.55,
  swell: 0.1,
  /** How sharply crests stand up. */
  peak: 0.55,
  /** How much the left and right sides calm down. */
  edge: 0.6,
  /** The tallest a swell can get before it is eased off, in pixels at 800px high. */
  ceiling: 130,
  /** How much taller the nearest ridge is than the farthest. */
  depth: 0.5,
  /** How much the lowest ridges are calmed, so the front of the fabric does not heave up. */
  nearCalm: 0.55,
  /** The share of the window's height the ridges rest in, around the middle. */
  band: 0.5,
  /** Drift speed, in wave time per second of the lines' own clock. */
  speed: 1.6 / 0.6,
  /** What a moving cursor and a click do. */
  push: 0,
  ripple: 1.0,
  /** The hill the cursor raises while it is over the page: its height in pixels at 800px high, and its half-widths along and across the lines. */
  hill: 46,
  hillAlong: 280,
  hillAcross: 190,
  /** The page's background, which the ridges are filled with to hide those behind. */
  background: '30, 34, 42',
};

/** Where a line rests, in screen pixels from the top of the canvas. */
export function ridgeRest(lineIndex: number, numLines: number, height: number): number {
  const depth = lineIndex / (numLines - 1);
  return height * (1 - RIDGE.band) / 2 + height * RIDGE.band * depth ** 1.5;
}

/** Brightness of a line by its depth, 0 for the farthest and 1 for the nearest. */
export function ridgeAlpha(depth: number): number {
  return 0.07 + 0.43 * depth ** 0.9;
}

export function ridgeWidth(depth: number, height: number): number {
  return (1.1 + depth) * Math.max(height / 800, 0.5);
}

/** What the cursor and clicks are doing to the lines. */
export class Reaction {
  x = 0;
  y = 0;
  private smoothX = 0;
  private smoothY = 0;
  private speed = 0;
  private active = false;
  private seen = false;
  private strength = 0;
  readonly ripples: { x: number; y: number; age: number }[] = [];

  move(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.active = true;
    if (!this.seen) {
      this.smoothX = x;
      this.smoothY = y;
      this.seen = true;
    }
  }

  leave(): void {
    this.active = false;
  }

  pulse(x: number, y: number): void {
    this.ripples.push({ x, y, age: 0 });
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const moved = Math.hypot(this.x - this.smoothX, this.y - this.smoothY);
    this.speed += (moved / dt - this.speed) * (1 - Math.exp(-dt * 6));
    this.smoothX += (this.x - this.smoothX) * (1 - Math.exp(-dt * 12));
    this.smoothY += (this.y - this.smoothY) * (1 - Math.exp(-dt * 12));
    this.strength += ((this.active ? 1 : 0) - this.strength) * (1 - Math.exp(-dt * 5));
    for (const ripple of this.ripples) ripple.age += dt;
    while (this.ripples.length && this.ripples[0].age > 6.5) this.ripples.shift();
  }

  /** 1 while the cursor is over the page, easing to 0 when it leaves. */
  get hovering(): number {
    return this.strength;
  }

  /** How strongly a moving cursor stirs the lines; nothing while it is still. */
  get moving(): number {
    return this.strength * Math.min(this.speed / 1200, 1);
  }

  get position(): { x: number; y: number } {
    return { x: this.smoothX, y: this.smoothY };
  }
}

// Gradient noise, which is smoother than the value noise the older shapes use
const perm = new Uint8Array(512);
{
  const order = [...Array(256).keys()];
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = order[i & 255];
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
};

function grad(hash: number, x: number, y: number): number {
  switch (hash & 7) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    case 3: return -x - y;
    case 4: return x;
    case 5: return -x;
    case 6: return y;
    default: return -y;
  }
}

function gradientNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const X = xi & 255;
  const Y = yi & 255;
  const u = fade(xf);
  const v = fade(yf);
  const aa = perm[perm[X] + Y];
  const ab = perm[perm[X] + Y + 1];
  const ba = perm[perm[X + 1] + Y];
  const bb = perm[perm[X + 1] + Y + 1];
  return mix(mix(grad(aa, xf, yf), grad(ba, xf - 1, yf), u), mix(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u), v);
}

/**
 * How far a line sits from where it rests, in pixels, down being positive. `point.x`
 * and `point.baseY` are screen positions, as the lines are level at home.
 */
export function ridgeOffset(point: LinePoint): number {
  const { x, baseY, lineIndex, numLines, time, width = 1280, height = 800, reaction } = point;
  const t = time * RIDGE.speed;
  const depth = lineIndex / (numLines - 1);
  const scale = height / 800;
  // Nearer ridges stand taller, except the last few, which settle back down
  const lean = (0.4 + RIDGE.depth * depth) * (1 - RIDGE.nearCalm * smooth((depth - 0.5) / 0.5));

  const along = x / 1000 / RIDGE.scale;
  const across = depth / RIDGE.coherence;
  let raw = gradientNoise(along * 0.9 + t * 0.05, across * 1.6 + t * 0.02);
  raw += gradientNoise(along * 2.1 - t * 0.08 + 7.3, across * 2.4 + 3.1) * RIDGE.detail;
  raw += Math.sin(along * 3.2 + across * 2 - t * 0.35) * RIDGE.swell;
  raw += RIDGE.peak * raw * raw;
  const edge = 1 - RIDGE.edge * (1 - smooth(1 - Math.abs((2 * x) / width - 1)) ** 0.8);
  // Soft ceiling, so the occasional tall swell is eased rather than allowed to tower
  const ceiling = RIDGE.ceiling * scale * lean;
  let up = ceiling * Math.tanh((raw * 230 * scale * RIDGE.amp * lean * edge) / ceiling);

  if (reaction) {
    const virtual = 800 / height;
    const { x: px, y: py } = reaction.position;
    const moving = reaction.moving;
    if (moving > 0.001) {
      const dx = x - px;
      const dy = (baseY - py) * virtual;
      const near = Math.exp(-(dx * dx) / (2 * 260 * 260) - (dy * dy) / (2 * 170 * 170));
      // Under the cursor the waves grow, rather than a separate bump appearing
      up = up * (1 + 1.1 * RIDGE.push * moving * near) + 20 * scale * lean * RIDGE.push * moving * near;
    }
    if (reaction.hovering > 0.001) {
      // The cursor sits on a hill: the lines rise round it like contours, the nearer ridges more
      const dx = x - px;
      const dy = (baseY - py) * virtual;
      const bump = Math.exp(-(dx * dx) / (2 * RIDGE.hillAlong ** 2) - (dy * dy) / (2 * RIDGE.hillAcross ** 2));
      up += RIDGE.hill * scale * (0.5 + lean) * bump * reaction.hovering;
    }
    for (const ripple of reaction.ripples) {
      const off = Math.hypot(ripple.x - x, (ripple.y - baseY) * virtual) - ripple.age * 170;
      up += 30 * scale * lean * RIDGE.ripple * Math.exp(-(off * off) / 9000) * Math.exp(-ripple.age * 0.7) * Math.cos(off / 34);
    }
  }
  return -up;
}
