export type Grade = 'perfect' | 'good' | 'miss';

/** Largest timing error, in seconds, that still earns each grade. */
export const HIT_WINDOWS = { perfect: 0.05, good: 0.11 };
const POINTS: Record<Grade, number> = { perfect: 100, good: 50, miss: 0 };

export interface TimedNote {
  time: number;
  lane: number;
  grade: Grade | null;
}

export interface Hit {
  note: TimedNote;
  grade: Grade;
  /** Seconds; negative is early, positive is late. */
  error: number;
}

export class Judge {
  score = 0;
  combo = 0;
  maxCombo = 0;
  readonly counts: Record<Grade, number> = { perfect: 0, good: 0, miss: 0 };
  private readonly errors: number[] = [];

  /** `notes` must be sorted by time. */
  constructor(readonly notes: TimedNote[]) {}

  /** Judge a key press. Returns null if no note in that lane is in reach. */
  press(lane: number, time: number): Hit | null {
    const note = this.notes.find(
      (n) => n.grade === null && n.lane === lane && Math.abs(time - n.time) <= HIT_WINDOWS.good,
    );
    if (!note) return null;
    const error = time - note.time;
    const grade: Grade = Math.abs(error) <= HIT_WINDOWS.perfect ? 'perfect' : 'good';
    this.errors.push(error);
    this.record(note, grade);
    return { note, grade, error };
  }

  /** Mark notes that can no longer be hit, and return them. */
  expire(time: number): TimedNote[] {
    const missed = this.notes.filter((n) => n.grade === null && time - n.time > HIT_WINDOWS.good);
    for (const note of missed) this.record(note, 'miss');
    return missed;
  }

  /** Average timing error of all hits, in seconds. */
  get meanError(): number {
    if (this.errors.length === 0) return 0;
    return this.errors.reduce((sum, e) => sum + e, 0) / this.errors.length;
  }

  private record(note: TimedNote, grade: Grade): void {
    note.grade = grade;
    this.counts[grade]++;
    this.score += POINTS[grade];
    this.combo = grade === 'miss' ? 0 : this.combo + 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
  }
}
