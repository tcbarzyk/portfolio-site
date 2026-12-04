import type { Chart } from './chart';
import { MODIFIERS } from './effectsConfig';

export type ModId = 'half' | 'double' | 'hidden' | 'mirror' | 'noHolds' | 'suddenDeath' | 'auto';

export interface Mod {
  id: ModId;
  label: string;
  /** As written after the play command. */
  flag: string;
  /** Short mark shown beside a best score set with it. */
  tag: string;
  /** What it multiplies the score by, or null if scores set with it aren't saved. */
  multiplier: number | null;
  about: string;
}

export const MODS: Mod[] = [
  { id: 'half', label: 'half time', flag: 'half-time', tag: 'HT', multiplier: 0.5, about: 'the song at 0.75x, lower in pitch' },
  { id: 'double', label: 'double time', flag: 'double-time', tag: 'DT', multiplier: 1.2, about: 'the song at 1.5x, higher in pitch' },
  { id: 'hidden', label: 'hidden', flag: 'hidden', tag: 'HD', multiplier: 1.1, about: 'notes fade out before reaching the pads' },
  { id: 'mirror', label: 'mirror', flag: 'mirror', tag: 'MR', multiplier: 1, about: 'lanes flipped left to right' },
  { id: 'noHolds', label: 'no holds', flag: 'no-holds', tag: 'NH', multiplier: 0.8, about: 'held notes become taps' },
  { id: 'suddenDeath', label: 'sudden death', flag: 'sudden-death', tag: 'SD', multiplier: 1, about: 'one miss ends the song' },
  { id: 'auto', label: 'auto', flag: 'auto', tag: 'AT', multiplier: null, about: 'the game plays itself; scores are not saved' },
];

/** Mods that switch each other off. */
const OPPOSED: [ModId, ModId][] = [['half', 'double']];
const KEY = 'rhythm-mods';

export function loadMods(): Set<ModId> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(MODS.map((mod) => mod.id).filter((id) => Array.isArray(stored) && stored.includes(id)));
  } catch {
    return new Set();
  }
}

export function saveMods(mods: ReadonlySet<ModId>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...mods]));
  } catch {
    // Storage can be unavailable; the choice just isn't kept
  }
}

/** The mods with `id` switched on or off. */
export function toggled(mods: ReadonlySet<ModId>, id: ModId): Set<ModId> {
  const result = new Set(mods);
  if (result.delete(id)) return result;
  for (const pair of OPPOSED) {
    if (pair.includes(id)) pair.forEach((other) => result.delete(other));
  }
  return result.add(id);
}

const active = (mods: ReadonlySet<ModId>) => MODS.filter((mod) => mods.has(mod.id));

export function multiplier(mods: ReadonlySet<ModId>): number {
  return active(mods).reduce((product, mod) => product * (mod.multiplier ?? 1), 1);
}

/** The mods as command flags, each with a leading space. */
export function flags(mods: ReadonlySet<ModId>): string {
  return active(mods)
    .map((mod) => ` --${mod.flag}`)
    .join('');
}

export function tags(mods: ReadonlySet<ModId>): string {
  return active(mods)
    .map((mod) => mod.tag)
    .join(' ');
}

/** How fast the song plays. */
export function songRate(mods: ReadonlySet<ModId>): number {
  if (mods.has('half')) return MODIFIERS.rate.half;
  return mods.has('double') ? MODIFIERS.rate.double : 1;
}

/**
 * The chart as these mods have it played. Its times are in seconds as they pass
 * for the player, so a song played faster has a quicker tempo.
 */
export function modded(chart: Chart, mods: ReadonlySet<ModId>): Chart {
  const rate = songRate(mods);
  return {
    ...chart,
    offset: chart.offset / rate,
    tempo: chart.tempo.map((change) => ({ ...change, bpm: change.bpm * rate })),
    notes: chart.notes.map((note) => ({
      ...note,
      lane: mods.has('mirror') ? 3 - note.lane : note.lane,
      length: mods.has('noHolds') ? undefined : note.length,
    })),
  };
}
