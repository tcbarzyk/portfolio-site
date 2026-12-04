import { chord, holds, phrase, prototypeChart, type Chart } from './chart';

// Placeholder songs: all of them play the metronome track until real music arrives.
const METRONOME = { audio: '/music/metronome-100bpm.mp3', tempo: [{ beat: 0, bpm: 100 }], beatsPerBar: 4, offset: 0.023 };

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

const overclock: Chart = {
  ...METRONOME,
  id: 'overclock',
  title: 'Overclock',
  difficulty: 'insane',
  theme: {
    lanes: ['244, 114, 182', '232, 121, 249', '192, 132, 252', '129, 140, 248'],
    accent: '232, 121, 249',
    background: '0, 0, 0',
  },
  endBeat: 108,
  notes: [
    // Straight in: eighths punctuated by chords
    ...phrase(4, 0.5, [0, 1, 2, 3, 2, 1]),
    ...chord(7, 0, 3),
    ...chord(7.5, 1, 2),
    ...phrase(8, 0.5, [3, 2, 1, 0, 1, 2]),
    ...chord(11, 0, 3),
    ...chord(11.5, 1, 2),
    // Sixteenth streams: rolls, then split hands
    ...phrase(12, 0.25, [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0, 1, 2, 3]),
    ...phrase(16, 0.25, [0, 2, 1, 3, 0, 2, 1, 3, 2, 0, 3, 1, 2, 0, 3, 1]),
    // Chord hammering on the off-beats
    ...[20, 21, 22, 23].flatMap((beat) => [...chord(beat, 0, 2), ...chord(beat + 0.5, 1, 3)]),
    ...[24, 25].flatMap((beat) => [...chord(beat, 0, 3), ...chord(beat + 0.5, 1, 2)]),
    ...phrase(26, 0.25, [0, 1, 2, 3, 0, 1, 2, 3]),
    // One hand holds while the other runs in sixteenths
    ...holds(28, 3.5, 0),
    ...phrase(28.5, 0.25, [2, 3, 1, 3, 2, 3, 1, 2, 3, 1, 2, 3]),
    ...holds(32, 3.5, 3),
    ...phrase(32.5, 0.25, [1, 0, 2, 0, 1, 0, 2, 1, 0, 2, 1, 0]),
    ...holds(36, 1.5, 1),
    ...phrase(36.25, 0.25, [2, 3, 2, 3, 2, 3]),
    ...holds(38, 1.5, 2),
    ...phrase(38.25, 0.25, [1, 0, 1, 0, 1, 0]),
    // Trills that jump between hands
    ...phrase(40, 0.25, [0, 1, 0, 1, 2, 3, 2, 3, 0, 1, 0, 1, 2, 3, 2, 3]),
    ...phrase(44, 0.25, [1, 2, 1, 2, 0, 3, 0, 3, 1, 2, 1, 2, 0, 3, 0, 3]),
    // Stutter: bursts of three with a hole between
    ...phrase(48, 0.25, [0, 1, 2, null, 3, 2, 1, null, 0, 2, 3, null, 3, 1, 0, null]),
    ...phrase(52, 0.25, [1, 3, 0, null, 2, 0, 3, null, 1, 0, 2, null, 3, 0, 2, null]),
    // A short breather of paired holds
    ...holds(56, 1.5, 0, 3),
    ...holds(58, 1.5, 1, 2),
    ...holds(60, 1.5, 0, 2),
    ...holds(62, 1.5, 1, 3),
    // Long streams
    ...phrase(64, 0.25, [0, 1, 2, 3, 1, 2, 3, 0, 2, 3, 0, 1, 3, 0, 1, 2]),
    ...phrase(68, 0.25, [3, 1, 2, 0, 3, 1, 2, 0, 1, 3, 0, 2, 1, 3, 0, 2]),
    ...phrase(72, 0.25, [3, 2, 1, 0, 2, 1, 0, 3, 1, 0, 3, 2, 0, 3, 2, 1]),
    ...phrase(76, 0.25, [0, 2, 3, 1, 0, 2, 3, 1, 3, 1, 0, 2, 3, 1, 0, 2]),
    // Chords inside the stream
    ...[80, 81, 82].flatMap((beat) => [...chord(beat, 0, 3), ...phrase(beat + 0.25, 0.25, [1, 2, 1])]),
    ...chord(83, 0, 3),
    ...phrase(83.25, 0.25, [1, 2, 0]),
    ...[84, 85, 86, 87].flatMap((beat) => [...chord(beat, 1, 2), ...phrase(beat + 0.25, 0.25, [0, 3, 0])]),
    // Crossed holds with runs over them
    ...holds(88, 3.5, 1),
    ...phrase(88.5, 0.25, [0, 3, 2, 3, 0, 2, 3, 0, 2, 3, 0, 3]),
    ...holds(92, 3.5, 2),
    ...phrase(92.5, 0.25, [3, 0, 1, 0, 3, 1, 0, 3, 1, 0, 3, 0]),
    // Finale
    ...phrase(96, 0.25, [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0, 1, 2, 3]),
    ...[100, 101].flatMap((beat) => [...chord(beat, 0, 1), ...chord(beat + 0.5, 2, 3)]),
    ...phrase(102, 0.25, [0, 2, 1, 3, 0, 2, 3, 1]),
    ...chord(104, 0, 3),
    ...chord(104.5, 1, 2),
    ...chord(105, 0, 3),
    ...holds(106, 2, 1, 2),
  ],
};

/** Songs in the order they're listed. Ids must stay stable: best scores are saved under them. */
export const songs: Chart[] = [firstLight, tidalLoop, prototypeChart, overclock];
