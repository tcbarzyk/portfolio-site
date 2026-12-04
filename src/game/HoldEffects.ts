import { HOLD } from './effectsConfig';
import type { TimedNote } from './judge';

interface Point {
  x: number;
  y: number;
}

/** How to place things on the field this frame. */
export interface HoldView {
  ctx: CanvasRenderingContext2D;
  /** Song position, in seconds. */
  time: number;
  unit: number;
  opacity: number;
  /** Where on a lane something due at this song time currently is. */
  alongAt: (time: number) => number;
  /** The furthest point along a lane worth drawing. */
  farEnd: number;
  /** Time a note takes to cross the field. */
  approach: number;
  /** A point on a lane, `side` pixels across from its center line, vibrating with it. */
  at: (lane: number, along: number, side: number) => Point;
  tailWidth: number;
}

/**
 * What makes a hold in progress feel alive: pulses flowing down the tail on the
 * song's subdivisions, each one kicking the pad and the ringing lane as it
 * lands. Everything builds as the hold nears its end.
 */
export class HoldEffects {
  /** Index of the last pulse each hold has taken in. */
  private readonly landed = new WeakMap<TimedNote, number>();
  /** Seconds since a pulse last reached each lane's pad. */
  private readonly since = new Map<number, number>();

  /** Returns the holds a pulse has just reached. */
  update(dt: number, time: number, notes: TimedNote[]): TimedNote[] {
    for (const [lane, age] of this.since) this.since.set(lane, age + dt);
    const reached: TimedNote[] = [];
    for (const note of notes) {
      if (note.hold?.state !== 'holding') continue;
      const interval = pulseGap(note);
      const index = Math.floor((time - note.time) / interval);
      // The press covers pulse 0, and completing the hold covers one at its end
      if (index <= (this.landed.get(note) ?? 0) || note.time + index * interval > note.hold.end - 0.01) continue;
      this.landed.set(note, index);
      this.since.set(note.lane, 0);
      reached.push(note);
    }
    return reached;
  }

  clear(): void {
    this.since.clear();
  }

  /** The pulses, which sit on the tail beneath the pads. */
  drawField(view: HoldView, note: TimedNote, color: string): void {
    const { ctx } = view;
    ctx.save();
    // Adds light to the tail instead of painting over it
    ctx.globalCompositeOperation = 'lighter';
    this.drawPulses(view, note, color);
    ctx.restore();
  }

  /** 1 the moment a pulse lands, falling to 0. */
  kick(lane: number): number {
    const age = this.since.get(lane) ?? Infinity;
    return Math.max(1 - age / HOLD.kickSeconds, 0) ** 2;
  }

  /** How far the effect has built, from its starting strength up to 1. */
  charge(note: TimedNote, time: number): number {
    const progress = Math.min(Math.max((time - note.time) / (note.hold!.end - note.time), 0), 1);
    return HOLD.startStrength + (1 - HOLD.startStrength) * progress;
  }

  /** Soft swells that travel with the tail, each centered on the pad exactly on its subdivision. */
  private drawPulses(view: HoldView, note: TimedNote, color: string): void {
    const { ctx, time, unit, tailWidth } = view;
    const interval = pulseGap(note);
    const { length, alpha } = HOLD.pulse;
    const half = (length * unit) / 2;
    const end = note.hold!.end;
    const tailFar = Math.max(view.alongAt(end), view.farEnd);
    const tailNear = view.alongAt(time);
    // The pulse that has just landed is still fading out above the pad
    const first = Math.max(Math.floor((time - note.time) / interval), 1);
    for (let i = first; ; i++) {
      const due = note.time + i * interval;
      if (due >= end - 0.01 || due - time > view.approach) break;
      const middle = view.alongAt(due);
      const far = Math.max(middle - half, tailFar);
      const near = Math.min(middle + half, tailNear);
      if (near <= far) continue;
      // Spans the whole swell even when the tail cuts it short, so the peak stays put
      const gradient = ctx.createLinearGradient(
        0,
        view.at(note.lane, middle - half, 0).y,
        0,
        view.at(note.lane, middle + half, 0).y,
      );
      const peak = alpha * this.charge(note, time) * view.opacity;
      // A bell shape, so there is no edge to read as a line across the tail
      for (const [stop, share] of [[0, 0], [0.25, 0.35], [0.5, 1], [0.75, 0.35], [1, 0]]) {
        gradient.addColorStop(stop, `rgba(${color}, ${peak * share})`);
      }
      ctx.fillStyle = gradient;
      traceRibbon(view, note.lane, far, near, tailWidth);
      ctx.fill();
    }
  }
}

/** Seconds between the pulses on a hold. */
function pulseGap(note: TimedNote): number {
  return note.hold?.pulse ?? HOLD.pulsePace.max;
}

/** Trace a strip of a lane that bends with it, ready to fill. */
export function traceRibbon(
  view: Pick<HoldView, 'ctx' | 'at'>,
  lane: number,
  from: number,
  to: number,
  width: number,
): void {
  const steps = Math.max(Math.ceil((to - from) / 12), 1);
  const alongs = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
  view.ctx.beginPath();
  for (const along of alongs) {
    const p = view.at(lane, along, -width / 2);
    view.ctx.lineTo(p.x, p.y);
  }
  for (const along of alongs.reverse()) {
    const p = view.at(lane, along, width / 2);
    view.ctx.lineTo(p.x, p.y);
  }
  view.ctx.closePath();
}
