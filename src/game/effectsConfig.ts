/**
 * Tuning for how the lines react to play. With `npm run dev` running, save this
 * file and replay to see changes.
 *
 * A `[weak, strong]` pair is blended by the note's power: power 0 uses the first
 * value and power 1 the second. Distances are pixels and times are seconds.
 */
type Range = [weak: number, strong: number];

export const EFFECTS = {
  /** Power given to notes that don't set their own, by where they fall in the bar. */
  power: {
    downbeat: 1,
    beat: 0.6,
    offBeat: 0.2,
  },

  /** Sideways vibration of the struck line. */
  pluck: {
    amplitude: [6, 18] as Range,
    duration: [0.26, 0.42] as Range,
    reach: [180, 400] as Range,
    frequency: 11,
  },

  /** How much each hit differs from the last. Direction is always random. */
  randomness: {
    /** Share of the amplitude, plus or minus. */
    amplitude: 0.15,
    /** Share of the vibration speed, plus or minus. */
    frequency: 0.1,
    /** Pixels the bend may peak above or below the ring. */
    origin: 50,
    /** Share by which each neighboring line may differ, plus or minus. */
    neighbors: 0.25,
  },

  /** The struck line lighting up from end to end. */
  light: {
    alpha: [0.25, 0.5] as Range,
    width: [3, 5] as Range,
    duration: [0.3, 0.55] as Range,
  },

  /** Spread of the pluck and light into neighboring lines. */
  ripple: {
    lines: [2, 8] as Range,
    falloff: [0.55, 0.8] as Range,
    /** Seconds to travel from one line to the next. */
    delay: 0.03,
  },

  perfect: { pluckScale: 1, lightScale: 1, rippleScale: 1 },
  /** `rippleScale` scales how many lines are reached; 0 keeps it to the struck line. */
  good: { pluckScale: 0.6, lightScale: 0.7, rippleScale: 0 },

  /** The lane fades briefly on a miss or an early release. */
  miss: { dim: 0.75, duration: 0.3 },

  /** The lit line while a note is held, with its neighbors breathing alongside. */
  hold: {
    alpha: 0.38,
    width: 3.5,
    neighbors: 2,
    falloff: 0.5,
    period: 0.9,
    fadeIn: 0.12,
  },

  /** Expanding circle around the ring. */
  ringFlash: {
    duration: 0.22,
    growth: [6, 18] as Range,
    width: 2,
  },
};

/** How the playing field is viewed. */
export const VIEW = {
  /** Perspective strength: 0 is the flat top-down view, 1 is steep. */
  tilt: 0.5,
  /** Seconds a note is on screen before it reaches its target. */
  approach: { flat: 1.6, tilted: 2.2 },
};

/** Sizes of the playing field. Pixel values are for a 1280 x 800 window and scale from there. */
export const SIZE = {
  /** The window size that pixel values are designed for, and how far scaling may go. */
  reference: { width: 1280, height: 800, min: 0.6, max: 1.8 },
  /**
   * Preferred distance between lanes at the hit line, as a share of the window.
   * The smaller of the two wins; narrow screens get at least `narrow`.
   */
  laneGap: { ofWidth: 0.16, ofHeight: 0.28, narrow: { pixels: 90, ofWidth: 0.23 } },
  /** Note width as a share of the lane gap. */
  noteWidth: 0.6,
  noteDepth: 24,
  /** Hit targets, slightly larger than the notes that land on them. */
  targetWidth: 0.66,
  targetDepth: 38,
  /** Hold tail width as a share of the note width. */
  tailWidth: 0.55,
  cornerRadius: 9,
};

/**
 * Brightness of the lines making up each lane: the center line, then one line
 * out on each side, then two out. Add or remove values to widen or narrow lanes.
 */
export const LANE_SHADING = [0.75, 0.55, 0.35];

export function byPower([weak, strong]: Range, power: number): number {
  return weak + (strong - weak) * power;
}
