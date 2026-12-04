import { byPower, SCORE } from './effectsConfig';
import { shade } from './shapes';

interface Point {
  x: number;
  y: number;
}

export interface Streak {
  lane: number;
  color: string;
  strength: number;
  /** Points that reach the score when this lands. */
  points: number;
  age: number;
}

/** Pulses of light that carry points from the pads to the score. */
export class ScoreStreaks {
  private active: Streak[] = [];

  add(lane: number, color: string, strength: number, points: number): void {
    this.active.push({ lane, color, strength, points, age: 0 });
  }

  /** Points still on their way, which the score shouldn't show yet. */
  get pending(): number {
    return this.active.reduce((sum, streak) => sum + streak.points, 0);
  }

  /** Advance, and return the streaks that have just arrived. */
  update(dt: number): Streak[] {
    for (const streak of this.active) streak.age += dt;
    const arrived = this.active.filter((streak) => streak.age >= SCORE.streak.duration);
    this.active = this.active.filter((streak) => streak.age < SCORE.streak.duration);
    return arrived;
  }

  clear(): void {
    this.active = [];
  }

  /**
   * Draw each streak from below its pad to the score. It runs under the pads and
   * only turns upward past `clearX`, left of all of them, so it never crosses notes.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    from: (lane: number) => Point,
    to: Point,
    clearX: number,
    unit: number,
    opacity: number,
  ): void {
    const { duration, tail, width, alpha, dip, segments } = SCORE.streak;
    ctx.save();
    // Round caps would overlap between segments and show as a string of beads
    ctx.lineCap = 'butt';
    ctx.globalCompositeOperation = 'lighter';
    for (const { lane, color, strength, age } of this.active) {
      const start = from(lane);
      const at = route(start, to, clearX, start.y + dip * unit);
      // The head runs past the end so the tail is drawn all the way in
      const head = (age / duration) * (1 + tail);
      ctx.strokeStyle = shade(color, 0.35);
      for (let i = 0; i < segments; i++) {
        const a = head - tail + (tail * i) / segments;
        const b = a + tail / segments;
        if (b <= 0 || a >= 1) continue;
        // Brightest and widest at the head, fading out along the tail
        const nearness = (i + 1) / segments;
        const p = at(Math.max(a, 0));
        const q = at(Math.min(b, 1));
        ctx.globalAlpha = byPower(alpha, strength) * nearness * nearness * opacity;
        ctx.lineWidth = byPower(width, strength) * (0.3 + 0.7 * nearness) * unit;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/** A path down from `start`, along the row `low`, then up to `end`, sampled by length from 0 to 1. */
function route(start: Point, end: Point, clearX: number, low: number): (t: number) => Point {
  const drop = { x: Math.max(start.x - (low - start.y) * 2, clearX), y: low };
  const turn = { x: clearX, y: low };
  const points = [
    ...curve(start, { x: start.x, y: low }, drop),
    ...curve(turn, { x: end.x, y: low }, end),
  ];
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = lengths[lengths.length - 1];
  return (t) => {
    const distance = t * total;
    const i = Math.max(lengths.findIndex((length) => length >= distance), 1);
    const span = lengths[i] - lengths[i - 1] || 1;
    const share = Math.min(Math.max((distance - lengths[i - 1]) / span, 0), 1);
    const a = points[i - 1];
    const b = points[i];
    return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
  };
}

/** Points along a quadratic curve. */
function curve(a: Point, control: Point, b: Point, steps = 12): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const mix = (p: number, q: number, r: number) => (1 - t) ** 2 * p + 2 * (1 - t) * t * q + t * t * r;
    return { x: mix(a.x, control.x, b.x), y: mix(a.y, control.y, b.y) };
  });
}
