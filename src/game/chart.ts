export interface Note {
  /** Beat number from the start of the song; fractions are off-beats. */
  beat: number;
  /** 0 is the leftmost lane. */
  lane: number;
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
  endBeat: 68,
  notes: [
    // One lane, on the beat (beats 0-7 are the count-in)
    ...phrase(8, 1, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]),
    // Two lanes
    ...phrase(24, 1, [1, 2, 1, 2, 1, 1, 2, null, 2, 1, 2, 1, 2, 2, 1, null]),
    // Four lanes
    ...phrase(40, 1, [0, 1, 2, 3, 3, 2, 1, 0, 0, 2, 1, 3, 0, 2, 1, 3]),
    // Off-beats
    ...phrase(56, 0.5, [0, null, 1, null, 2, 2, 3, null, 3, null, 2, null, 1, 1, 0, null]),
    // Final chord
    { beat: 64, lane: 0 },
    { beat: 64, lane: 3 },
  ],
};
