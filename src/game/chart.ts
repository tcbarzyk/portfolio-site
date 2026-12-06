import { EFFECTS } from './effectsConfig';
import { TempoMap, type TempoChange } from './timing';

export interface Note {
  /** Beat number from the start of the song; fractions are off-beats. */
  beat: number;
  /** 0 is the leftmost lane. */
  lane: number;
  /** Beats to keep holding. Omit for a tap note. */
  length?: number;
  /** How big a reaction hitting it causes, 0 to 1. Defaults by position in the bar. */
  power?: number;
}

/** A song's colors, each as an "r, g, b" string. Avoid red, which marks misses. */
export interface Theme {
  /** One color per lane, left to right. */
  lanes: [string, string, string, string];
  /** The horizon glow and score. */
  accent: string;
  background: string;
}

export interface Chart {
  /** Stable name that best scores are saved under. */
  id: string;
  title: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'insane';
  /** A URL, or a way to fetch the file's bytes. */
  audio: string | (() => Promise<ArrayBuffer>);
  /** Tempos in order, the first at beat 0. */
  tempo: TempoChange[];
  beatsPerBar: number;
  theme: Theme;
  /** Seconds into the audio file where beat 0 falls. */
  offset: number;
  /** The song stops at this beat. */
  endBeat: number;
  notes: Note[];
  /** More to tell apart songs of one name, such as the artist. */
  detail?: string;
  artist?: string;
  /** The mapper's name for this difficulty. */
  version?: string;
  /** Who made the map, if someone else did. */
  mapper?: string;
  /** Seconds into the audio where the snippet heard in the song list starts. */
  preview?: number;
  /** The high points, such as choruses, each from one beat to another. */
  kiai?: [number, number][];
  /** The breaks the map lists, likewise. Without a list, long gaps between notes count as breaks. */
  breaks?: [number, number][];
  /** True for songs the player added, which they can remove. */
  imported?: boolean;
}

const tempoMaps = new WeakMap<Chart, TempoMap>();

export function tempoMap(chart: Chart): TempoMap {
  let map = tempoMaps.get(chart);
  if (!map) tempoMaps.set(chart, (map = new TempoMap(chart.offset, chart.tempo)));
  return map;
}

export function beatToSeconds(chart: Chart, beat: number): number {
  return tempoMap(chart).secondsAt(beat);
}

export function notePower(chart: Chart, note: Note): number {
  if (note.power !== undefined) {
    return note.power > 1 ? 1 + (note.power - 1) * EFFECTS.power.accentShare : note.power;
  }
  if (!Number.isInteger(note.beat)) return EFFECTS.power.offBeat;
  return note.beat % chart.beatsPerBar === 0 ? EFFECTS.power.downbeat : EFFECTS.power.beat;
}

/** Place a repeating lane pattern, one note every `step` beats. `null` is a rest. */
export function phrase(startBeat: number, step: number, lanes: (number | null)[]): Note[] {
  return lanes.flatMap((lane, i) => (lane === null ? [] : [{ beat: startBeat + i * step, lane }]));
}

/** Notes that start together. */
export function chord(beat: number, ...lanes: number[]): Note[] {
  return lanes.map((lane) => ({ beat, lane }));
}

/** Holds of equal length that start together. */
export function holds(beat: number, length: number, ...lanes: number[]): Note[] {
  return lanes.map((lane) => ({ beat, lane, length }));
}

export const prototypeChart: Chart = {
  id: 'aurora-run',
  title: 'Aurora Run',
  difficulty: 'hard',
  audio: '/music/metronome-100bpm.mp3',
  tempo: [{ beat: 0, bpm: 100 }],
  beatsPerBar: 4,
  // Aurora
  theme: {
    lanes: [
      '94, 234, 212', // teal
      '103, 232, 249', // cyan
      '147, 197, 253', // blue
      '167, 139, 250', // violet
    ],
    accent: '129, 140, 248',
    background: '0, 0, 0',
  },
  offset: 0.023,
  endBeat: 92,
  notes: [
    // Long holds to open (beats 0-3 are the count-in)
    ...holds(4, 3.5, 1),
    ...holds(8, 3.5, 2),
    ...holds(12, 1.5, 0),
    ...holds(14, 1.5, 3),
    ...holds(16, 3.5, 0, 3),
    // Chords
    ...chord(20, 0, 3),
    ...chord(21, 1, 2),
    ...chord(22, 0, 2),
    ...chord(23, 1, 3),
    ...chord(24, 0, 1),
    ...chord(25, 2, 3),
    ...phrase(26, 0.5, [1, 2]),
    ...chord(27, 0, 3),
    // Syncopation
    ...phrase(28, 0.5, [1, null, null, 2, null, null, 0, null, null, 3, null, 2, 1, null, 3, null]),
    // Holds with taps in the other hand
    ...holds(36, 3.5, 0),
    ...phrase(36.5, 0.5, [2, null, 3, 2, null, 3, 2]),
    ...holds(40, 3.5, 3),
    ...phrase(40.5, 0.5, [1, 0, 1, null, 0, 1, 0]),
    // Trills, inner then outer
    ...phrase(44, 0.5, [1, 2, 1, 2, 1, 2, 1, 2, 0, 3, 0, 3, 0, 3, 0, 3]),
    // Sixteenth bursts with room to breathe
    ...phrase(52, 0.25, [0, 1, 2, 3]),
    ...phrase(54, 0.25, [3, 2, 1, 0]),
    ...chord(55, 1, 3),
    // Bursts joined into runs
    ...phrase(56, 0.25, [0, 1, 2, 3]),
    ...phrase(57, 0.5, [2, 1]),
    ...phrase(58, 0.25, [3, 2, 1, 0]),
    ...phrase(59, 0.5, [1, 2]),
    ...phrase(60, 0.25, [0, 1, 0, 1]),
    ...phrase(61, 0.25, [2, 3, 2, 3]),
    ...chord(62, 1, 2),
    ...chord(63, 0, 3),
    // Paired holds, then a long one under a trill
    ...holds(64, 1.5, 0, 3),
    ...holds(66, 1.5, 1, 2),
    ...holds(68, 3.5, 0),
    ...phrase(69, 0.5, [2, 3, 2, 3, 2]),
    // Finale
    ...phrase(72, 0.5, [0, 2, 1, 3, 0, 2, 1, 3, 3, 1, 2, 0, 3, 1, 2, 0]),
    ...chord(80, 0, 1),
    ...chord(81, 2, 3),
    ...phrase(82, 0.5, [0, 1, 2, 3]),
    ...chord(84, 0, 3),
    ...phrase(84.5, 0.5, [1, 2, 1]),
    ...phrase(86, 0.25, [0, 1, 2, 3, 2, 3, 1, 0]),
    ...holds(88, 2, 2, 3),
  ],
};
