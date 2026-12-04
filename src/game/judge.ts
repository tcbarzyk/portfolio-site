export type Grade = 'perfect' | 'good' | 'miss';

/** Largest timing error, in seconds, that still earns each grade. */
export const HIT_WINDOWS = { perfect: 0.05, good: 0.11 };
const POINTS: Record<Grade, number> = { perfect: 100, good: 50, miss: 0 };
/** Letting go of a hold this close to its end still completes it. */
export const RELEASE_GRACE = 0.1;
const HOLD_POINTS_PER_SECOND = 100;

export interface TimedNote {
  time: number;
  lane: number;
  /** Size of the reaction when hit, 0 to 1. */
  power?: number;
  /** Light color as an "r, g, b" string. */
  color?: string;
  /** Grade of the press; null until the note is hit or missed. */
  grade: Grade | null;
  /** Present on hold notes only. */
  hold?: Hold;
}

export interface Hold {
  end: number;
  /** 'waiting' until the head is hit. A missed head leaves it there. */
  state: 'waiting' | 'holding' | 'completed' | 'dropped';
  /** How far into the note the player has been credited, in song seconds. */
  heldUntil: number;
}

export interface Hit {
  note: TimedNote;
  grade: Exclude<Grade, 'miss'>;
  /** Seconds; negative is early, positive is late. */
  error: number;
}

export class Judge {
  private points = 0;
  combo = 0;
  maxCombo = 0;
  readonly counts: Record<Grade, number> = { perfect: 0, good: 0, miss: 0 };
  private readonly errors: number[] = [];

  get score(): number {
    return Math.round(this.points);
  }

  /** `notes` must be sorted by time. */
  constructor(readonly notes: TimedNote[]) {}

  /** Judge a key press. Returns null if no note in that lane is in reach. */
  press(lane: number, time: number): Hit | null {
    const note = this.notes.find(
      (n) => n.grade === null && n.lane === lane && Math.abs(time - n.time) <= HIT_WINDOWS.good,
    );
    if (!note) return null;
    const error = time - note.time;
    const grade: Hit['grade'] = Math.abs(error) <= HIT_WINDOWS.perfect ? 'perfect' : 'good';
    this.errors.push(error);
    this.record(note, grade);
    if (note.hold) note.hold.state = 'holding';
    return { note, grade, error };
  }

  /** End a hold in this lane, if there is one. Returns the note it ended. */
  release(lane: number, time: number): TimedNote | null {
    const note = this.notes.find((n) => n.lane === lane && n.hold?.state === 'holding');
    if (!note?.hold) return null;
    this.credit(note, time);
    if (time >= note.hold.end - RELEASE_GRACE) {
      this.complete(note);
    } else {
      note.hold.state = 'dropped';
      this.combo = 0;
    }
    return note;
  }

  /**
   * Advance to `time`: miss notes that can no longer be hit, score the holds in
   * progress and complete those that have reached their end.
   */
  update(time: number): { missed: TimedNote[]; completed: TimedNote[] } {
    const missed = this.notes.filter((n) => n.grade === null && time - n.time > HIT_WINDOWS.good);
    for (const note of missed) this.record(note, 'miss');
    const completed: TimedNote[] = [];
    for (const note of this.notes) {
      if (note.hold?.state !== 'holding') continue;
      this.credit(note, time);
      if (time >= note.hold.end) {
        this.complete(note);
        completed.push(note);
      }
    }
    return { missed, completed };
  }

  /** Average timing error of all hits, in seconds. */
  get meanError(): number {
    if (this.errors.length === 0) return 0;
    return this.errors.reduce((sum, e) => sum + e, 0) / this.errors.length;
  }

  private credit(note: TimedNote, time: number): void {
    const hold = note.hold!;
    const until = Math.min(Math.max(time, note.time), hold.end);
    if (until <= hold.heldUntil) return;
    this.points += (until - hold.heldUntil) * HOLD_POINTS_PER_SECOND;
    hold.heldUntil = until;
  }

  private complete(note: TimedNote): void {
    // Releasing within the grace period earns the whole note
    this.credit(note, note.hold!.end);
    note.hold!.state = 'completed';
  }

  private record(note: TimedNote, grade: Grade): void {
    note.grade = grade;
    this.counts[grade]++;
    this.points += POINTS[grade];
    this.combo = grade === 'miss' ? 0 : this.combo + 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
  }
}
