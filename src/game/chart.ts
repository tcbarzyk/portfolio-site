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
  /** The license a built-in song's music is shared under, shown with its credits. */
  license?: string;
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
