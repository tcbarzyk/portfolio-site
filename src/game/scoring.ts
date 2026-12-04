/**
 * Scores out of a fixed maximum. Most of it follows accuracy. The rest, flow,
 * rewards keeping a streak going: each hit counts for more at a higher level, and
 * is measured against a flawless run of the same song.
 */
export const SCORING = {
  /** Points for perfect accuracy, and for a flawless flow. */
  accuracy: 700_000,
  flow: 300_000,
  /** Hits in a row that raise the flow a level, and the highest level, which multiplies by itself. */
  perLevel: 10,
  levels: 4,
  /** What flow earned in a song's high points counts for. */
  highWeight: 1.5,
};

/** The climb of the flow level through a run. */
export class Flow {
  /** Hits banked toward the levels; no more are kept than reach the top one. */
  private banked = 0;
  private earned = 0;
  private landed = 0;
  private broken = false;
  private readonly best: number;

  /** `weights` is what each hit the song offers is worth, in the order they come. */
  constructor(private readonly weights: number[]) {
    this.best = weights.reduce((sum, weight, i) => sum + weight * levelAt(i), 0);
  }

  /** From 1 up to the highest level. */
  get level(): number {
    return levelAt(this.banked);
  }

  /** How far toward the next level, 0 to 1; full at the highest. */
  get progress(): number {
    return this.level === SCORING.levels ? 1 : (this.banked % SCORING.perLevel) / SCORING.perLevel;
  }

  get points(): number {
    if (this.best === 0) return 0;
    // A run that missed nothing has it all, however its closest hits happened to be ordered
    if (!this.broken && this.landed === this.weights.length) return SCORING.flow;
    return SCORING.flow * Math.min(this.earned / this.best, 1);
  }

  hit(weight: number): void {
    this.earned += weight * this.level;
    this.landed++;
    this.banked = Math.min(this.banked + 1, (SCORING.levels - 1) * SCORING.perLevel);
  }

  /** A miss drops one level, to its start. */
  miss(): void {
    this.broken = true;
    this.banked = Math.max(this.level - 2, 0) * SCORING.perLevel;
  }
}

function levelAt(hits: number): number {
  return Math.min(Math.floor(hits / SCORING.perLevel) + 1, SCORING.levels);
}
