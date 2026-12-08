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
    /** Notes a map's maker accented go past the usual full strength. */
    clap: 1.35,
    finish: 1.65,
    /**
     * Share of an accent's strength above 1 that shows. Applied in play, so it
     * reaches songs already imported.
     */
    accentShare: 0.65,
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

  /** A struck note flashing, stretching wide and thinning away over its pad. */
  snap: {
    duration: [0.18, 0.26] as Range,
    /** Extra width gained, as a share of the note width. */
    stretch: [0.6, 1] as Range,
    /** Thickness at the moment of impact, relative to a note. */
    swell: 1.7,
    glow: 26,
    /** Stretch and brightness of a good hit relative to a perfect one. */
    goodScale: 0.65,
  },

  /** A soft beam above the pad, on perfect hits only. */
  pillar: {
    duration: [0.26, 0.44] as Range,
    /** Share of the window height. */
    height: [0.28, 0.6] as Range,
    alpha: [0.16, 0.4] as Range,
  },

  /** The raised blocks notes are drawn as. */
  note: {
    height: 10,
  },

  /** Hit targets that sink when pressed and spring back. */
  pad: {
    height: 10,
    stiffness: 700,
    damping: 24,
  },
};

/** Extra life in a hold while it's being held. */
export const HOLD = {
  /** Shortest and longest gap between pulses, in seconds, however fast or slow the song. */
  pulsePace: { min: 0.12, max: 0.5 },
  /** Pulses travelling down the tail: 2 is every eighth note. */
  pulsesPerBeat: 2,
  /** Strength when the hold starts, building to 1 at its end. */
  startStrength: 0.55,
  /** How long the pad and vibration react to a pulse landing. */
  kickSeconds: 0.22,
  pulse: { length: 130, alpha: 0.5 },
  /**
   * The lane ringing like a long pluck. `span` is the length of its arc as a
   * share of the window height; `kick` is the extra swing as a pulse lands.
   */
  shake: { amplitude: 2.75, frequency: 13, span: 1.4, neighbors: 2, falloff: 0.6, kick: 0.7 },
  /** Strength of the lane light on each pulse. */
  tickPower: 0.3,
  /** How far the pad bounces up on each pulse, 0 to 1. */
  padBounce: 0.45,
  /** Power of the reaction when a hold is completed. */
  finishPower: 1,
};

/** The song list, where each song sits on a horizontal line. */
export const MENU = {
  /** Printing the songs once the lines are in place, in milliseconds: each line, and the gap between starts. */
  print: { line: 280, stagger: 90 },
  /** Smallest distance between lines, and how many lines apart the songs sit. */
  spacing: 22,
  linesPerRow: 3,
  maxRows: 9,
  /** Height kept clear of rows for the headings above them and the hint below. */
  margin: 300,
  /** Seconds for scrolling to close most of the way to where it is headed. */
  scrollEase: 0.07,
  /** Pixels the wheel travels to scroll one row. */
  wheelRow: 70,
  /** Milliseconds the wheel rests before the list settles on whole rows. */
  settle: 160,
  /** The color a song line fades to as its row leaves the list, matching the lines between. */
  spent: '55, 57, 62',
  enterSeconds: 0.6,
  /** Brightness of a song's line; the lines between stay faint. */
  lineShading: [0.3],
  /** Color of the song lines that aren't highlighted. */
  grey: '165, 170, 182',
  /** The steady light on the highlighted song's line. */
  glow: { alpha: 0.3, width: 3, neighbors: 0, falloff: 0, period: 1.8, fadeIn: 0.15 },
};

/** The end of a song: the field gathers to the left and the results print beside it. */
export const RESULTS = {
  /** An S rank takes this tint in place of the song's color. */
  gold: '250, 204, 21',
  /** Seconds the field is left alone so the last hit can finish. */
  linger: 1,
  /** Seconds for the pads to sink away, then for the lines to gather. */
  clear: 0.7,
  gather: 1.6,
  /** Seconds for the lines to fan back out, then lean back, on a retry. */
  fan: 1.1,
  lean: 0.6,
  /** How far the pads drop as they leave, in pixels. */
  sink: 60,
  /** The bundle of lines: its middle as a share of the window width, and its widest line spacing. */
  gutter: { at: 0.11, spacing: 6, ofWidth: 0.19 },
  /** Printing speed, in milliseconds per character, line and rank pixel. */
  delay: { typing: 45, line: 170, pixel: 34 },
  /** Bars in the timing chart. */
  bins: 21,
};

/** Pausing: the field powers down around a symbol lying on its middle lanes, and the pads become the menu. */
export const PAUSE = {
  /** Shortest and longest count in the count back in, in seconds. It counts in halved or doubled beats to fit. */
  countPace: { min: 0.4, max: 0.9 },
  /** How far back, in seconds, the tempo is judged from. */
  tempoWindow: 4,
  /** Seconds for the symbol to settle onto the field, or to clear it. */
  settleSeconds: 0.45,
  /** Brightness of the frozen notes. */
  dimmed: 0.25,
  /** How much of the light is taken out of the lines and their glow. */
  veil: 0.5,
  /**
   * A bar lies along each of the two middle lanes. Rows are shares of the window
   * height, `width` a share of the gap between lanes.
   */
  symbol: { top: 0.13, bottom: 0.48, width: 0.46, alpha: 0.5, color: '150, 154, 164' },
  label: { row: 0.54, size: 15, spacing: 0.6, color: '#8b909c', alpha: 0.8 },
  /** Beats the song backs up on resuming, and how many of the last ones are counted aloud. */
  rewindBeats: 4,
  countFrom: 3,
  count: { size: 220, alpha: 0.75 },
};

/**
 * Breaks in a song. Times are in seconds as the player feels them, sizes in
 * pixels at the reference window.
 */
export const REST = {
  /** Skipping a rest lands this many seconds before its timer would have run out. */
  skip: 2,
  /** Without a map's own list of breaks, a gap between notes this long is one. */
  gap: 5,
  /** The shortest timer worth showing, and the time left clear before the next note appears. */
  shortest: 2,
  ready: 0.5,
  fade: 0.4,
  size: 130,
  alpha: 0.6,
  bar: { width: 240, height: 3, track: 0.14 },
};

/** A soft note with a little of its octave on top, like a mallet on wood. */
function mallet(frequency: number, gain: number, length: number, at = 0) {
  return [
    { wave: 'sine' as const, frequency, at, length, gain },
    { wave: 'sine' as const, frequency: frequency * 2, at, length: length * 0.45, gain: gain * 0.25 },
  ];
}

/** A rounded blip for the menus, with a slightly firmer edge than the sounds in a song. */
function blip(frequency: number, gain: number, length: number, at = 0) {
  return [{ wave: 'triangle' as const, frequency, at, length, gain }];
}

/**
 * Sound effects, all soft tones and filtered hiss. Pitches are in Hz (the cutoff
 * for hiss), lengths and delays in seconds.
 */
export const SFX = {
  /** Loudness of everything at full effects volume. */
  master: 0.7,
  /** Everything above this is rolled off, to keep the edges soft. */
  softness: 6000,
  /**
   * The choices of hit sound, the same in every lane. Each lists its body first:
   * a good hit plays only that, quieter, so it comes out duller than a perfect.
   */
  hits: {
    wood: [
      { wave: 'sine' as const, frequency: 420, length: 0.09, gain: 0.24 },
      { wave: 'sine' as const, frequency: 1130, length: 0.035, gain: 0.07 },
      { wave: 'noise' as const, frequency: 1400, length: 0.012, gain: 0.14 },
    ],
    felt: [
      { wave: 'noise' as const, frequency: 750, length: 0.045, gain: 0.55 },
      { wave: 'sine' as const, frequency: 170, length: 0.05, gain: 0.12 },
    ],
    glass: [
      { wave: 'sine' as const, frequency: 1760, length: 0.2, gain: 0.08 },
      { wave: 'sine' as const, frequency: 2637, length: 0.09, gain: 0.03 },
    ],
    off: [],
  },
  /** Loudness of a good hit, and of the tap ending a hold, next to a perfect one. */
  goodLevel: 0.6,
  holdEndLevel: 0.5,
  sounds: {
    miss: [{ wave: 'sine' as const, frequency: 110, attack: 0.01, length: 0.16, gain: 0.2 }],
    /** Losing a long streak. */
    break: [
      { wave: 'sine' as const, frequency: 80, attack: 0.015, length: 0.4, gain: 0.26 },
      { wave: 'noise' as const, frequency: 300, attack: 0.02, length: 0.25, gain: 0.2 },
    ],
    /** An S rank. */
    fanfare: [
      ...mallet(523.25, 0.09, 0.6),
      ...mallet(659.25, 0.08, 0.6, 0.11),
      ...mallet(783.99, 0.08, 0.6, 0.22),
      ...mallet(1046.5, 0.09, 1.1, 0.33),
    ],
    pause: [...mallet(523.25, 0.07, 0.25), ...mallet(392, 0.07, 0.45, 0.09)],
    count: mallet(783.99, 0.08, 0.22),
    /** Moving between choices. */
    move: blip(587.33, 0.04, 0.05),
    confirm: [...blip(587.33, 0.055, 0.07), ...blip(880, 0.055, 0.12, 0.055)],
    back: [...blip(587.33, 0.045, 0.07), ...blip(392, 0.045, 0.12, 0.055)],
    /** A character typed, and a line printed. */
    type: [{ wave: 'noise' as const, frequency: 1800, length: 0.012, gain: 0.07 }],
    print: blip(1174.66, 0.016, 0.025),
  },
};

export type HitSound = keyof typeof SFX.hits;

/** Play modifiers. */
export const MODIFIERS = {
  /** How fast the song plays. */
  rate: { half: 0.75, double: 1.5 },
  /**
   * Hidden: a note starts to fade with `from` of its journey left, as a share, and
   * is gone with `to` left.
   */
  hidden: { from: 0.58, to: 0.32 },
};

/** Marking where each measure begins. */
export const MEASURE = {
  /** The line that travels down the field: its color, strength and thickness in pixels. */
  line: { color: '205, 210, 222', alpha: 0.26, width: 1.8 },
  /** Shares added to the line's strength and thickness in high points, to hold up against their light. */
  highLine: { alpha: 1, width: 0.45 },
  /** Seconds the line takes to fade once it has crossed the pads. */
  linger: 0.18,
  /** Seconds the haze and the pad outlines take to settle after a measure begins. */
  flash: 0.4,
  /** Added to the haze, as a share of it, and how far the pad outlines go toward white. */
  haze: 0.22,
  pads: 0.3,
  /** Share added to a high point's beat pulse when it opens a measure. */
  strongBeat: 0.5,
  /** Measures closer together than this, in seconds, aren't all marked. */
  minGap: 0.4,
};

/** How a song's high points look. */
export const KIAI = {
  /** Scales the whole effect. */
  strength: 0.64,
  /**
   * In a song with high points, colors brighter than this (0 to 255) are darkened
   * to it the rest of the time, so the high points stand apart.
   */
  calm: 145,
  /** Seconds for the extra light to come and go. */
  fade: 0.5,
  /** Added to the lane lines' brightness and the haze at the far end, as shares of each. */
  lanes: 1.45,
  /** Added to the lane lines' brightness again on each beat. */
  lanePulse: 0.5,
  /** Added to the brightness and height of the pillars over struck pads, as shares of each. */
  pillar: { alpha: 0.63, height: 0.19 },
  /**
   * What lifts the notes off the brighter lanes: how much further their tops go
   * toward white, a glow around them in pixels, and extra solidity for hold tails.
   */
  note: { whiten: 0.18, glow: 7, tail: 0.1 },
  /**
   * Makes a hold still on its way stand out in high points: extra solidity, how
   * far its color goes toward white, and the strength and thickness of its edge.
   */
  comingTail: { fill: 0.25, whiten: 0.2, edge: 0.8, width: 1.6 },
  /** How far the lane colors are taken toward white. */
  whiten: 0.26,
  /** Added to the thickness of the lane lines, as a share of it. */
  thicken: 0.45,
  horizon: 0.6,
  /** The ripple across the field going in, and its strength coming out. */
  ripple: { alpha: 0.56, width: 5, duration: 0.85, amplitude: 11, delay: 0.028, falloff: 0.96 },
  leaving: 0.5,
  /**
   * The lines away from the lanes: how far they take on the color of the nearest
   * lane, and the share they brighten by, steadily and again on each beat.
   */
  wash: { amount: 1, lift: 1.5, pulse: 2.75 },
  /** Shortest and longest time between pulses, in seconds. They fall on halved or doubled beats to fit. */
  pulsePace: { min: 0.35, max: 0.75 },
  /** How sharply a pulse dies away; higher is snappier. */
  pulseDecay: 3,
};

/** The snippet of a song played while it is highlighted in the list. */
export const PREVIEW = {
  /** Seconds of highlight before it starts, how long it runs before repeating, and its fades. */
  delay: 0.3,
  seconds: 15,
  fade: 0.4,
  /** Loudness next to the song in play. */
  level: 0.7,
};

/** The settings screen. */
export const OPTIONS = {
  /** Seconds for the lines to gather beside it. */
  gather: 0.9,
  /** Printing, in milliseconds: the wait for the lines to clear, then each character and row. */
  print: { wait: 550, typing: 30, row: 70 },
  /** The sample lane: seconds between notes, their height, and how long one lingers on the line. */
  preview: { every: 0.6, noteHeight: 12, fade: 0.18 },
  /** The metronome tapped along to, and how many taps make a measurement. */
  calibration: { audio: '/music/metronome-100bpm.mp3', bpm: 100, firstBeat: 0.023, taps: 16 },
};

/** How the playing field is viewed. */
export const VIEW = {
  /** Perspective strength: 0 is the flat top-down view, 1 is steep. */
  tilt: 0.5,
  /** Seconds a note is on screen before it reaches its target. */
  approach: { flat: 1.07, tilted: 1.47 },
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

/** How strongly a song's theme colors the field at rest. */
export const COLOR = {
  /** Lane lines take their lane's color, at this share of the usual brightness. */
  laneBrightness: 0.65,
  /** Haze at the far end. Sizes are shares of the window. */
  horizon: { alpha: 0.3, width: 0.65, height: 0.45 },
};

/** The combo number and the timing word. */
/**
 * The in-game numbers, in an angular face. `weight` is used where it stays fixed;
 * the combo has its own steps. Also named in game.css for the score.
 */
export const NUMERALS = { family: "'Oxanium', 'IBM Plex Sans', sans-serif", weight: 300 };

export const TEXT = {
  combo: {
    /** Smallest streak that is shown. */
    showFrom: 2,
    /** Pixel size, and height on screen as a share of the window. */
    size: 180,
    y: 0.24,
    /** How strongly its sides converge with the field: 1 matches the lines, 0 stands flat. */
    lean: 1.5,
    /** Height kept as it leans back, 1 being full height. */
    squash: 0.84,
    /**
     * Streaks that make the whole field ripple: the early ones listed, then
     * every multiple of `every` with no upper limit.
     */
    milestones: { early: [10, 25], every: 50 },
    /** Brightness and font weight before the first milestone, then after each. */
    alpha: [0.24, 0.34, 0.46, 0.58],
    /** Scales all of the combo's brightness, flashes included. */
    opacity: 0.5,
    weights: [300, 400, 600, 700],
    /** Extra size gained per milestone. */
    growth: 0.07,
    pulse: 0.12,
    pulseSeconds: 0.2,
    milestoneSeconds: 0.6,
    breakSeconds: 0.6,
    slices: 7,
  },
  /** The field-wide ripple at a milestone. */
  milestoneRipple: { alpha: 0.4, width: 3, duration: 0.55, amplitude: 9, delay: 0.022, falloff: 0.94 },
  /** The timing word under the pads spreads its letters as it fades. */
  grade: { duration: 600, spacingFrom: 0.1, spacingTo: 0.7 },
};

/** The score beside the lanes and how it reacts to points. */
export const SCORE = {
  /** Where its bottom edge sits (share of window height) and its gap from the lanes. */
  position: { y: 0.66, gap: 22, minimumRoom: 250 },
  /** A good hit's strength relative to a perfect one. */
  goodStrength: 0.45,
  /** The jump, color flash and digit ripple when points land. */
  pop: { scale: 0.14, duration: 320, hop: 0.1, glow: 0.25, stagger: 30 },
  /** Swelling glow while a note is held. */
  surge: { scale: 0.12, glow: 0.6, attack: 0.1, pulsesPerSecond: 3.3 },
  /** Light that carries points from a pad to the score. Set `enabled` to false to remove it. */
  streak: {
    enabled: true,
    duration: 0.22,
    /** Length of the tail, as a share of the path. */
    tail: 0.45,
    width: [2, 5] as Range,
    alpha: [0.35, 0.95] as Range,
    /** How far below the pads the path runs. */
    dip: 17,
    segments: 22,
  },
};

export function byPower([weak, strong]: Range, power: number): number {
  return weak + (strong - weak) * power;
}
