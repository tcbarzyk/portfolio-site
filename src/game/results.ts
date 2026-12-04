import type { Grade, Judge, TimedNote } from './judge';

export type Rank = 'S' | 'A' | 'B' | 'C' | 'D';

const GRADE_VALUE: Record<Grade, number> = { perfect: 1, good: 0.5, miss: 0 };
/** Lowest accuracy for each rank below S, which takes a flawless run. */
const RANKS: [Rank, number][] = [
  ['A', 0.9],
  ['B', 0.8],
  ['C', 0.7],
];

export interface Results {
  score: number;
  /** 0 to 1. */
  accuracy: number;
  rank: Rank;
  maxCombo: number;
  /** The longest streak the song allows: every note, plus the end of every hold. */
  fullCombo: number;
  notes: number;
  counts: Record<Grade, number>;
  holds: { completed: number; total: number };
  /** Seconds; negative is early. */
  meanError: number;
  errors: readonly number[];
}

/** What a note earned toward accuracy. A hold let go early keeps the share that was held. */
function value(note: TimedNote): number {
  const base = GRADE_VALUE[note.grade ?? 'miss'];
  const { hold } = note;
  if (!hold || hold.state === 'completed') return base;
  const held = (hold.heldUntil - note.time) / (hold.end - note.time);
  return base * Math.min(Math.max(held, 0), 1);
}

export function rankFor(accuracy: number): Rank {
  if (accuracy >= 1) return 'S';
  return RANKS.find(([, lowest]) => accuracy >= lowest)?.[0] ?? 'D';
}

export function summarize(judge: Judge): Results {
  const { notes } = judge;
  const accuracy = notes.length ? notes.reduce((sum, note) => sum + value(note), 0) / notes.length : 0;
  const holds = notes.filter((note) => note.hold);
  return {
    score: judge.score,
    accuracy,
    rank: rankFor(accuracy),
    maxCombo: judge.maxCombo,
    fullCombo: notes.length + holds.length,
    notes: notes.length,
    counts: { ...judge.counts },
    holds: { completed: holds.filter((note) => note.hold!.state === 'completed').length, total: holds.length },
    meanError: judge.meanError,
    errors: judge.timingErrors,
  };
}

/** How many hits fell in each of `bins` equal slices from `-limit` to `limit` seconds. */
export function timingHistogram(errors: readonly number[], limit: number, bins: number): number[] {
  const counts = new Array<number>(bins).fill(0);
  for (const error of errors) {
    const index = Math.floor(((error + limit) / (limit * 2)) * bins);
    counts[Math.min(Math.max(index, 0), bins - 1)]++;
  }
  return counts;
}
