export interface TempoChange {
  /** The beat this tempo takes over from. */
  beat: number;
  bpm: number;
  /** Beats to a measure from here on, if the song's usual number doesn't apply. */
  beatsPerBar?: number;
}

/** Converts between beats and seconds into the audio, across any number of tempo changes. */
export class TempoMap {
  /** Seconds at which each tempo takes over. */
  private readonly starts: number[] = [];

  /**
   * `offset` is where beat 0 falls in the audio. The first change must be at beat
   * 0 and the rest in order. Beats before 0 run at the first tempo.
   */
  constructor(
    offset: number,
    private readonly changes: readonly TempoChange[],
  ) {
    const valid = changes.every(
      ({ beat, bpm }, i) => Number.isFinite(bpm) && bpm > 0 && (i === 0 ? beat === 0 : beat > changes[i - 1].beat),
    );
    if (!Number.isFinite(offset) || changes.length === 0 || !valid) throw new Error('Invalid tempo list');
    changes.forEach(({ beat }, i) => {
      const last = changes[i - 1];
      this.starts.push(i === 0 ? offset : this.starts[i - 1] + ((beat - last.beat) * 60) / last.bpm);
    });
  }

  secondsAt(beat: number): number {
    const i = this.atBeat(beat);
    return this.starts[i] + ((beat - this.changes[i].beat) * 60) / this.changes[i].bpm;
  }

  beatAt(seconds: number): number {
    const i = lastAtOrBefore(this.changes.length, (n) => this.starts[n], seconds);
    return this.changes[i].beat + ((seconds - this.starts[i]) * this.changes[i].bpm) / 60;
  }

  bpmAt(beat: number): number {
    return this.changes[this.atBeat(beat)].bpm;
  }

  /** The latest multiple of `step` at or before `beat`, counted from where its tempo began. */
  gridBeat(beat: number, step: number): number {
    const start = this.changes[this.atBeat(beat)].beat;
    // A hair of slack, so a beat that lands exactly isn't rounded down to the one before
    return start + Math.floor((beat - start) / step + 1e-6) * step;
  }

  /** The song's tempo for the most part, up to `endBeat`. */
  mainBpm(endBeat: number): number {
    return this.dominantBpm(this.starts[0], this.secondsAt(endBeat));
  }

  /** The tempo in force for the longest between two times, so passing oddities are ignored. */
  dominantBpm(from: number, to: number): number {
    const spent = new Map<number, number>();
    this.changes.forEach(({ bpm }, i) => {
      // The first tempo reaches back before beat 0, and the last runs on
      const begins = i === 0 ? -Infinity : this.starts[i];
      const overlap = Math.min(to, this.starts[i + 1] ?? Infinity) - Math.max(from, begins);
      if (overlap > 0) spent.set(bpm, (spent.get(bpm) ?? 0) + overlap);
    });
    if (spent.size === 0) return this.bpmAt(this.beatAt(from));
    return [...spent].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
  }

  /**
   * The seconds at which measures begin, from the start of the audio until
   * `until`. A new tempo starts a new measure. Those closer than `minGap` seconds
   * to the one before are left out, unless a new tempo starts them, when they
   * take its place.
   */
  barTimes(until: number, usual: number, minGap: number): number[] {
    const bars: number[] = [];
    this.changes.forEach(({ beat, beatsPerBar }, i) => {
      const length = Math.max(beatsPerBar ?? usual, 1);
      const next = this.changes[i + 1]?.beat ?? Infinity;
      // The first tempo's measures also run back to the start of the audio
      const first = i === 0 ? Math.ceil(this.beatAt(0) / length - 1e-6) * length : beat;
      for (let at = first; at < next - 1e-6; at += length) {
        const seconds = this.secondsAt(at);
        if (seconds > until) break;
        if (bars.length === 0 || seconds - bars[bars.length - 1] >= minGap) bars.push(seconds);
        else if (i > 0 && at === first) bars[bars.length - 1] = seconds;
      }
    });
    return bars;
  }

  private atBeat(beat: number): number {
    return lastAtOrBefore(this.changes.length, (n) => this.changes[n].beat, beat);
  }
}

/** Index of the last item whose key is at or before `value`, or 0 if none is. */
function lastAtOrBefore(length: number, key: (index: number) => number, value: number): number {
  let low = 0;
  let high = length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (key(middle) <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * `interval` doubled or halved until it falls in range, for anything that follows
 * the beat but shouldn't race or crawl at extreme tempos. The range must span at
 * least a doubling.
 */
export function comfortable(interval: number, min: number, max: number): number {
  let result = interval;
  while (result < min) result *= 2;
  while (result > max) result /= 2;
  return result;
}
