import { chord, holds, phrase, prototypeChart, type Chart } from './chart';

// Placeholder songs: all three play the metronome track until real music arrives.
const METRONOME = { audio: '/music/metronome-100bpm.mp3', bpm: 100, beatsPerBar: 4, offset: 0.023 };

const firstLight: Chart = {
  ...METRONOME,
  id: 'first-light',
  title: 'First Light',
  difficulty: 'easy',
  theme: {
    lanes: ['253, 224, 138', '253, 190, 140', '251, 160, 160', '240, 150, 200'],
    accent: '251, 146, 120',
    background: '0, 0, 0',
  },
  endBeat: 52,
  notes: [
    // One note every two beats, walking across the lanes (beats 0-3 are the count-in)
    ...phrase(4, 2, [0, 1, 2, 3, 2, 1]),
    // On every beat
    ...phrase(16, 1, [1, 1, 2, 2, 0, 0, 3, 3]),
    // First holds
    ...holds(24, 3, 1),
    ...holds(28, 3, 2),
    ...phrase(32, 1, [0, 1, 2, 3, 3, 2, 1, 0]),
    ...holds(40, 1.5, 0),
    ...holds(42, 1.5, 3),
    ...phrase(44, 1, [1, 2, 1, 2]),
    ...holds(48, 2, 1, 2),
  ],
};

const tidalLoop: Chart = {
  ...METRONOME,
  id: 'tidal-loop',
  title: 'Tidal Loop',
  difficulty: 'medium',
  theme: {
    lanes: ['163, 230, 160', '110, 231, 183', '94, 214, 214', '125, 190, 250'],
    accent: '52, 211, 153',
    background: '0, 0, 0',
  },
  endBeat: 64,
  notes: [
    ...phrase(4, 1, [0, 2, 1, 3, 0, 2, 1, 3]),
    // Short runs of eighths
    ...phrase(12, 0.5, [0, 1, 2, null, 3, 2, 1, null, 0, 1, 2, null, 3, 2, 1, null]),
    ...chord(20, 0, 3),
    ...chord(22, 1, 2),
    ...chord(24, 0, 2),
    ...chord(26, 1, 3),
    // A hold in one hand, taps in the other
    ...holds(28, 3.5, 0),
    ...phrase(29, 1, [2, 3, 2]),
    ...holds(32, 3.5, 3),
    ...phrase(33, 1, [1, 0, 1]),
    ...phrase(36, 0.5, [1, 2, 1, 2, null, null, 0, 3, 0, 3, null, null]),
    ...phrase(42, 1, [2, 1]),
    ...phrase(44, 0.5, [0, 1, 2, 3, 2, 1, 0, null, 3, 2, 1, 0, 1, 2, 3, null]),
    ...holds(52, 1.5, 0, 3),
    ...holds(54, 1.5, 1, 2),
    ...phrase(56, 0.5, [0, 2, 1, 3, 0, 2, 1, 3]),
    ...holds(60, 2, 0, 3),
  ],
};

/** Songs in the order they're listed. Ids must stay stable: best scores are saved under them. */
export const songs: Chart[] = [firstLight, tidalLoop, prototypeChart];
