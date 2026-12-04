export interface Note {
  /** Beat number from the start of the song; fractions are off-beats. */
  beat: number;
  /** 0 is the leftmost lane. */
  lane: number;
  /** Beats to keep holding. Omit for a tap note. */
  length?: number;
}

export interface Chart {
  audio: string;
  bpm: number;
  /** Seconds into the audio file where beat 0 falls. */
  offset: number;
  /** The song stops at this beat. */
  endBeat: number;
  notes: Note[];
}

export function beatToSeconds(chart: Chart, beat: number): number {
  return chart.offset + (beat * 60) / chart.bpm;
}

/** Place a repeating lane pattern, one note every `step` beats. `null` is a rest. */
function phrase(startBeat: number, step: number, lanes: (number | null)[]): Note[] {
  return lanes.flatMap((lane, i) => (lane === null ? [] : [{ beat: startBeat + i * step, lane }]));
}

export const prototypeChart: Chart = {
  audio: '/music/metronome-100bpm.mp3',
  bpm: 100,
  offset: 0.023,
  endBeat: 30,
  notes: [
    // One lane, then two (beats 0-3 are the count-in)
    ...phrase(4, 1, [1, 1, 1, 2, 1, 2]),
    // Four lanes
    ...phrase(10, 1, [0, 1, 2, 3]),
    // Off-beats
    ...phrase(14, 0.5, [3, null, 2, null, 1, 1, 0, null]),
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
