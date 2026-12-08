import type { HitSound } from './effectsConfig';

/** The hit sounds in the order they are offered. */
export const HIT_SOUNDS: HitSound[] = ['wood', 'felt', 'glass', 'off'];

export interface Settings {
  /** How late the player hears and sees things, in milliseconds. */
  offsetMs: number;
  /** Multiplier on how fast notes travel. */
  speed: number;
  /** Music volume in steps, 0 to `VOLUME_STEPS`. */
  volume: number;
  /** Sound effect volume, in the same steps. */
  sfxVolume: number;
  /** Index into `HIT_SOUNDS`. */
  hitSound: number;
}

export const VOLUME_STEPS = 10;
/** How loud music plays with its volume all the way up. */
export const MUSIC_LEVEL = 0.5;
/** The range of each setting, and how far one press moves it. */
export const LIMITS: Record<keyof Settings, { min: number; max: number; step: number }> = {
  offsetMs: { min: -300, max: 300, step: 5 },
  speed: { min: 0.5, max: 3, step: 0.1 },
  volume: { min: 0, max: VOLUME_STEPS, step: 1 },
  sfxVolume: { min: 0, max: VOLUME_STEPS, step: 1 },
  hitSound: { min: 0, max: HIT_SOUNDS.length - 1, step: 1 },
};
const KEYS: Record<keyof Settings, string> = {
  offsetMs: 'rhythm-offset-ms',
  speed: 'rhythm-note-speed',
  volume: 'rhythm-volume',
  sfxVolume: 'rhythm-sfx-volume',
  hitSound: 'rhythm-hit-sound',
};
const DEFAULTS: Settings = { offsetMs: 0, speed: 1, volume: VOLUME_STEPS, sfxVolume: 6, hitSound: 0 };

export function clampSetting(name: keyof Settings, value: number): number {
  const { min, max } = LIMITS[name];
  // Rounded so that repeated steps of a tenth don't drift
  return Math.round(Math.min(Math.max(value, min), max) * 100) / 100;
}

export function loadSettings(): Settings {
  const settings = { ...DEFAULTS };
  for (const name of Object.keys(KEYS) as (keyof Settings)[]) {
    try {
      const stored = localStorage.getItem(KEYS[name]);
      if (stored !== null && Number.isFinite(Number(stored))) settings[name] = clampSetting(name, Number(stored));
    } catch {
      // Storage can be unavailable; the defaults apply
    }
  }
  return settings;
}

export function saveSetting(name: keyof Settings, value: number): void {
  try {
    localStorage.setItem(KEYS[name], String(value));
  } catch {
    // Without storage the change only lasts as long as this screen
  }
}
