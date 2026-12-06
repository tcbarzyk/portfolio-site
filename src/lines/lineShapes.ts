import { noise } from '../utils/perlinNoise';
import { ridgeOffset, type Reaction } from './ridges';

export const LINE_EFFECTS = ['wave', 'straight', 'split', 'twist', 'converge'] as const;

export type LineEffect = (typeof LINE_EFFECTS)[number];

/** How strongly each effect contributes to the current shape. Weights sum to 1. */
export type EffectWeights = Record<LineEffect, number>;

export interface LinePoint {
  /** Position along the line before any effect, in the noise field's coordinates. */
  x: number;
  /** Resting position of the line across the field. */
  baseY: number;
  lineIndex: number;
  numLines: number;
  time: number;
  /** The canvas size, and what the cursor is doing, for the shapes that react to them. */
  width?: number;
  height?: number;
  reaction?: Reaction;
}

/** Offset from the resting position that each effect produces, given the raw wave. */
const effectOffsets: Record<LineEffect, (wave: number, point: LinePoint) => number> = {
  wave: (wave) => wave,

  straight: () => 0,

  // Push lines apart from the center
  split: (wave, { lineIndex, numLines }) =>
    wave * 0.3 + (lineIndex - numLines / 2) * 8,

  // Diagonal wave pattern
  twist: (wave, { lineIndex, numLines, time }) =>
    wave * 0.5 + Math.sin((lineIndex / numLines) * Math.PI * 2 + time * 0.5) * 50,

  // Pull lines toward the center
  converge: (wave, { lineIndex, numLines }) =>
    wave * 0.4 - ((lineIndex - numLines / 2) / (numLines / 2)) * 30,
};

export function pureWeights(effect: LineEffect): EffectWeights {
  const weights: EffectWeights = { wave: 0, straight: 0, split: 0, twist: 0, converge: 0 };
  weights[effect] = 1;
  return weights;
}

export function blendWeights(from: EffectWeights, to: EffectWeights, t: number): EffectWeights {
  const result = pureWeights('wave');
  for (const effect of LINE_EFFECTS) {
    result[effect] = from[effect] + (to[effect] - from[effect]) * t;
  }
  return result;
}

export function lineOffset(point: LinePoint, weights: EffectWeights): number {
  // Fully straight lines don't need the noise at all
  if (weights.straight === 1) return 0;
  // The other effects are built on the older noise; the wave alone no longer needs it
  const wave = weights.wave === 1 ? 0 : noise(point.x, point.baseY, point.time, point.lineIndex);
  let offset = 0;
  for (const effect of LINE_EFFECTS) {
    if (weights[effect] !== 0) {
      const shape = effect === 'wave' ? ridgeOffset(point) : effectOffsets[effect](wave, point);
      offset += shape * weights[effect];
    }
  }
  return offset;
}
