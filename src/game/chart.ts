import { EFFECTS } from './effectsConfig';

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

export interface Chart {
  audio: string;
  bpm: number;
  beatsPerBar: number;
  /** Light colors for this song, as "r, g, b" strings. Each note gets one at random. */
  colors: string[];
  /** Seconds into the audio file where beat 0 falls. */
  offset: number;
  /** The song stops at this beat. */
  endBeat: number;
  notes: Note[];
}

export function beatToSeconds(chart: Chart, beat: number): number {
  return chart.offset + (beat * 60) / chart.bpm;
}

export function notePower(chart: Chart, note: Note): number {
  if (note.power !== undefined) return note.power;
  if (!Number.isInteger(note.beat)) return EFFECTS.power.offBeat;
  return note.beat % chart.beatsPerBar === 0 ? EFFECTS.power.downbeat : EFFECTS.power.beat;
}

/** Choose one of the song's colors, avoiding an immediate repeat. */
export function pickColor(colors: string[], previous?: string, random = Math.random): string {
  const choices = colors.length > 1 ? colors.filter((color) => color !== previous) : colors;
  return choices[Math.floor(random() * choices.length)];
}

/** Place a repeating lane pattern, one note every `step` beats. `null` is a rest. */
function phrase(startBeat: number, step: number, lanes: (number | null)[]): Note[] {
  return lanes.flatMap((lane, i) => (lane === null ? [] : [{ beat: startBeat + i * step, lane }]));
}

export const prototypeChart: Chart = {
  audio: '/music/metronome-100bpm.mp3',
  bpm: 100,
  beatsPerBar: 4,
  colors: [
    '103, 232, 249', // cyan
    '167, 139, 250', // violet
    '244, 114, 182', // pink
    '252, 211, 77', // amber
  ],
  offset: 0.023,
  endBeat: 30,
  notes: [
    // One lane, then two (beats 0-3 are the count-in)
    ...phrase(4, 1, [1, 1, 1, 2, 1, 2]),
    // Four lanes
    ...phrase(10, 1, [0, 1, 2, 3]),
    // Off-beats
    ...phrase(14, 0.5, [3, 2, null, 2, 1, 1, 0, null]),
    // Single hold
    { beat: 18, lane: 1, length: 2 },
    // Two at once
    { beat: 21, lane: 0, length: 2 },
    { beat: 21, lane: 3, length: 2 },
    // A hold with taps alongside
    { beat: 24, lane: 0, length: 4 },
    ...phrase(25, 1, [2, 3, 2]),
  ],
};
