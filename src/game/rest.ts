/** The breaks in a song: when they fall, and the timer shown through them. */
import { bend, type FieldView } from './ComboNumeral';
import { NUMERALS, REST } from './effectsConfig';
import { shade } from './shapes';

/** A stretch with nothing to play, in song seconds. */
export interface Rest {
  from: number;
  /** When the note that ends it is due. */
  next: number;
  /** As late as the timer may run, whatever the next note allows. */
  limit: number;
}

/** A rest with its timer's start and end settled. */
export interface Timer {
  from: number;
  until: number;
}

/**
 * The breaks between a song's notes. A map that lists its breaks is taken at its
 * word, so an empty list means none; without a list, long gaps count as breaks.
 * A long wait for the first note counts either way, as maps never list it.
 */
export function findRests(notes: { time: number; hold?: { end: number } }[], breaks?: [number, number][]): Rest[] {
  const rests: Rest[] = [];
  /** When everything so far has finished. */
  let busy: number | null = null;
  const ordered = [...notes].sort((a, b) => a.time - b.time);
  const first = ordered[0]?.time ?? 0;
  if (first >= REST.gap) rests.push({ from: 0, next: first, limit: first });
  for (const { time, hold } of ordered) {
    if (busy !== null && time > busy) {
      if (!breaks) {
        if (time - busy >= REST.gap) rests.push({ from: busy, next: time, limit: time });
      } else {
        const listed = breaks.find(([from, to]) => from < time && to > busy!);
        if (listed) rests.push({ from: Math.max(busy, listed[0]), next: time, limit: listed[1] });
      }
    }
    busy = Math.max(busy ?? 0, hold?.end ?? time);
  }
  return rests;
}

/**
 * The timer running at `time`, if any. It ends in time for the next note to cross
 * the field, which takes `approach` seconds, and a break leaving too little to
 * count isn't shown. `rate` is how fast the song is playing.
 */
export function timerAt(rests: Rest[], time: number, approach: number, rate: number): Timer | null {
  for (const { from, next, limit } of rests) {
    const until = Math.min(limit, next - approach - REST.ready * rate);
    if (time >= from && time < until && until - from >= REST.shortest * rate) return { from, until };
  }
  return null;
}

/** A count of the seconds left, over a bar that drains toward its middle. */
export class RestTimer {
  private layer: HTMLCanvasElement | null = null;

  /** How strongly the timer shows at `time`, easing in and out. */
  presence(timer: Timer | null, time: number, rate: number): number {
    if (!timer) return 0;
    const fade = REST.fade * rate;
    return Math.max(Math.min((time - timer.from) / fade, (timer.until - time) / fade, 1), 0);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    timer: Timer,
    time: number,
    rate: number,
    x: number,
    y: number,
    unit: number,
    color: string,
    opacity: number,
    view: FieldView,
  ): void {
    if (opacity <= 0) return;
    const { size, alpha, bar } = REST;
    const left = Math.max(timer.until - time, 0);
    const share = left / (timer.until - timer.from);
    const ratio = ctx.getTransform().a;
    const width = Math.max(bar.width, size * 2) * unit;
    const height = size * 1.9 * unit;
    const layer = (this.layer ??= document.createElement('canvas'));
    // Assigning the size also clears the canvas and its settings
    layer.width = Math.round(width * ratio);
    layer.height = Math.round(height * ratio);
    const flat = layer.getContext('2d')!;
    const pixels = unit * ratio;
    const middle = layer.width / 2;
    const center = layer.height / 2;
    flat.textAlign = 'center';
    flat.textBaseline = 'middle';

    flat.globalAlpha = alpha * opacity;
    flat.font = `${NUMERALS.weight} ${Math.round(size * pixels)}px ${NUMERALS.family}`;
    flat.fillStyle = shade(color, 0.35);
    flat.fillText(String(Math.ceil(left / rate)), middle, center);

    const top = center + size * 0.68 * pixels;
    const full = bar.width * pixels;
    flat.globalAlpha = bar.track * opacity;
    flat.fillRect(middle - full / 2, top, full, bar.height * pixels);
    flat.globalAlpha = alpha * opacity;
    flat.fillRect(middle - (full * share) / 2, top, full * share, bar.height * pixels);
    bend(ctx, layer, x, y, ratio, view);
  }
}
