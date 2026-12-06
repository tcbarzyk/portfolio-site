/**
 * A recording of what reached the game during a run, for tracking down presses
 * that seem to go missing. Press ` to copy a report. Nothing leaves the browser.
 */

/** Milliseconds beyond which a frame counts as stalled, and a key as late to arrive. */
const STALL = 50;
/** Milliseconds without a key going down that are worth showing. */
const QUIET = 600;
/** Entries kept, oldest dropped first. */
const KEPT = 6000;
/** Entries shown either side of a stretch. */
const AROUND = 6;
/** A key let go this soon, in milliseconds, wasn't pressed by a finger: it was held up somewhere. */
const INSTANT = 5;
/** Misses no further apart than this, in milliseconds, belong to one run of them. */
const RUN = 1000;

interface Entry {
  /** `performance.now()` milliseconds. */
  at: number;
  /** Song position in seconds. */
  song: number;
  text: string;
  press: boolean;
  odd: boolean;
  miss?: boolean;
}

export class InputLog {
  private entries: Entry[] = [];
  private song = 0;
  private readonly downAt = new Map<string, number>();

  clear(): void {
    this.entries = [];
  }

  /** Call every frame with the song position and the milliseconds since the last one. */
  frame(song: number, gap: number): void {
    this.song = song;
    if (gap > STALL) this.add(`screen stalled ${Math.round(gap)}ms`, true);
  }

  key(event: KeyboardEvent, state: string): void {
    const down = event.type === 'keydown';
    const lag = performance.now() - event.timeStamp;
    const held = [event.ctrlKey && 'ctrl', event.altKey && 'alt', event.metaKey && 'meta', event.repeat && 'repeat'];
    const instant = !down && event.timeStamp - (this.downAt.get(event.code) ?? -Infinity) < INSTANT;
    if (down && !event.repeat) this.downAt.set(event.code, event.timeStamp);
    const marks = [...held, lag > STALL && `arrived ${Math.round(lag)}ms late`, instant && 'released the instant it went down']
      .filter(Boolean)
      .join(', ');
    this.add(
      `${down ? 'down' : 'up  '} ${event.code} [${state}]${marks ? ` ${marks}` : ''}`,
      instant || lag > STALL || event.ctrlKey || event.altKey || event.metaKey,
      down && !event.repeat,
    );
  }

  note(text: string, odd = false): void {
    this.add(text, odd);
  }

  miss(text: string): void {
    this.add(text, false);
    this.entries[this.entries.length - 1].miss = true;
  }

  report(): string {
    const line = ({ at, song, text }: Entry) => `${song.toFixed(2).padStart(7)}s ${(at / 1000).toFixed(3)} ${text}`;
    const presses = this.entries.filter((entry) => entry.press);
    /** The entries from a little before `first` to a little after `last`. */
    const around = (first: Entry, last: Entry) => {
      const between = this.entries.slice(Math.max(this.entries.indexOf(first) - AROUND, 0), this.entries.indexOf(last) + AROUND + 1);
      return between.slice(0, 60).map(line).join('\n');
    };
    const runs: Entry[][] = [];
    for (const miss of this.entries.filter((entry) => entry.miss)) {
      const run = runs.at(-1);
      if (run && miss.at - run.at(-1)!.at <= RUN) run.push(miss);
      else runs.push([miss]);
    }
    const worst = runs.filter((run) => run.length > 1).sort((a, b) => b.length - a.length);
    const quiet = presses.slice(1).flatMap((press, i) => {
      const before = presses[i];
      const length = press.at - before.at;
      if (length < QUIET) return [];
      const between = this.entries.slice(this.entries.indexOf(before) + 1, this.entries.indexOf(press) + 1);
      // Time spent paused or in the settings isn't a gap in playing
      if (between.some((entry) => /\[(paused|options|reopening)\]/.test(entry.text))) return [];
      return [{ length, text: `-- no key went down for ${Math.round(length)}ms --\n${around(before, press)}` }];
    });
    quiet.sort((a, b) => b.length - a.length);
    const odd = this.entries.filter((entry) => entry.odd);
    return [
      `rhythm input log: ${presses.length} presses, ${odd.length} oddities, ${quiet.length} quiet stretches`,
      navigator.userAgent,
      '== oddities',
      ...odd.slice(-60).map(line),
      '== worst runs of misses',
      ...worst.slice(0, 4).map((run) => `-- ${run.length} misses --\n${around(run[0], run.at(-1)!)}`),
      '== longest quiet stretches',
      ...quiet.slice(0, 4).map((stretch) => stretch.text),
    ].join('\n');
  }

  private add(text: string, odd: boolean, press = false): void {
    this.entries.push({ at: performance.now(), song: this.song, text, press, odd });
    if (this.entries.length > KEPT) this.entries.shift();
  }
}
