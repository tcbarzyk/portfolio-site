import type { TimedNote } from './judge';

/** How long a pad stays down after a tap, in song seconds. */
const TAP_SECONDS = 0.08;

/** Debug aid that plays a chart by itself, hitting every note exactly on time. */
export class AutoPlayer {
  /** Song time at which each pressed lane is let go. */
  private readonly releases = new Map<number, number>();

  /**
   * Let go of lanes that are finished, then press the notes that have come due.
   * `notes` must be sorted by time. Call before the judge looks for misses.
   */
  update(time: number, notes: TimedNote[], press: (note: TimedNote) => void, release: (lane: number) => void): void {
    for (const [lane, at] of this.releases) {
      if (time < at) continue;
      this.releases.delete(lane);
      release(lane);
    }
    for (const note of notes) {
      if (note.time > time) break;
      if (note.grade !== null) continue;
      press(note);
      this.releases.set(note.lane, note.hold ? note.hold.end : note.time + TAP_SECONDS);
    }
  }

  clear(): void {
    this.releases.clear();
  }
}
