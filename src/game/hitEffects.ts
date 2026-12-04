import type { Glow, Impulse } from '../lines/Ripples';
import { byPower, EFFECTS } from './effectsConfig';

export interface HitDetails {
  line: number;
  /** The hit point, in pixels along the line from the middle of the field. */
  origin: number;
  grade: 'perfect' | 'good';
  power: number;
  color: string;
}

/** The reaction to a successful press or a completed hold. */
export function hitImpulse({ line, origin, grade, power, color }: HitDetails, random = Math.random): Impulse {
  const { pluck, light, ripple, randomness } = EFFECTS;
  const style = EFFECTS[grade];
  /** A value from -amount to +amount. */
  const jitter = (amount: number) => (random() * 2 - 1) * amount;
  return {
    line,
    pluck: {
      origin: origin + jitter(randomness.origin),
      direction: random() < 0.5 ? -1 : 1,
      amplitude: byPower(pluck.amplitude, power) * style.pluckScale * (1 + jitter(randomness.amplitude)),
      frequency: pluck.frequency * (1 + jitter(randomness.frequency)),
      duration: byPower(pluck.duration, power),
      reach: byPower(pluck.reach, power),
      variation: randomness.neighbors,
      seed: random() * 1000,
    },
    light: {
      color,
      alpha: byPower(light.alpha, power) * style.lightScale,
      width: byPower(light.width, power),
      duration: byPower(light.duration, power),
    },
    spread: {
      lines: Math.round(byPower(ripple.lines, power) * style.rippleScale),
      falloff: byPower(ripple.falloff, power),
      delay: ripple.delay,
    },
  };
}

export function holdGlow(color: string): Glow {
  return { color, ...EFFECTS.hold };
}
