import type { LineRenderer } from '../lines/LineRenderer';
import type { Theme } from './chart';
import { COLOR, LANE_SHADING, RESULTS, SIZE, VIEW } from './effectsConfig';

/** Hit line position, as a fraction of the height below the center. */
export const HIT_ANCHOR = 0.32;

/** Spacing of the lines while squeezed into a bundle for the rotation. */
const BUNDLE_SPACING = 4;
/** Keeps at least one background line between neighboring five-line lanes. */
const MIN_LANE_STEP = LANE_SHADING.length * 2;
const MAX_LANE_STEP = 9;

export interface Field {
  /** Line indices used as lanes, left to right once the field is vertical. */
  lanes: number[];
  spacing: number;
  /** Line index that sits in the middle of the screen. */
  center: number;
  /** Distance between neighboring lanes at the hit line, in pixels. */
  laneGap: number;
  /** Multiplier for sizes designed at the reference window. */
  unit: number;
}

/** Spread the lines across the screen and pick four of them as lanes. */
export function fieldLayout(numLines: number, width: number, height: number): Field {
  const { reference, laneGap } = SIZE;
  const fit = Math.min(width / reference.width, height / reference.height);
  const unit = Math.min(Math.max(fit, reference.min), reference.max);

  const preferred = Math.max(
    Math.min(width * laneGap.ofWidth, height * laneGap.ofHeight),
    Math.min(laneGap.narrow.pixels, width * laneGap.narrow.ofWidth),
  );
  // Lanes sit on existing lines, so the gap is a whole number of line spacings
  const spacing = width / (numLines - 2);
  const step = Math.min(Math.max(Math.round(preferred / spacing), MIN_LANE_STEP), MAX_LANE_STEP);
  const first = Math.round(numLines / 2 - 1.5 * step);
  // Higher indices end up further left after the rotation
  const lanes = [3, 2, 1, 0].map((k) => first + k * step);
  return { lanes, spacing, center: first + 1.5 * step, laneGap: step * spacing, unit };
}

/**
 * Song list to playing field. Resolves false if another animation took over
 * before this one finished.
 */
export async function enterField(lines: LineRenderer, container: HTMLElement, theme: Theme): Promise<boolean> {
  const { laneBrightness, horizon } = COLOR;
  container.style.setProperty('--field-background', `rgb(${theme.background})`);
  container.classList.add('playing');
  lines.setEffect('straight', 0.6);

  // Squeeze together straight away, the menu's highlights fading as they go,
  // then turn upright and open out across the screen
  const center = lines.numLines / 2 - 0.5;
  if (!(await lines.animateTo({ spacing: BUNDLE_SPACING, center, emphasis: 0 }, 0.6))) return false;
  // Swapped while no line is highlighted, so the change isn't seen
  lines.palette = { lanes: theme.lanes, laneBrightness, horizon: { ...horizon, color: theme.accent } };
  if (!(await lines.animateTo({ angle: Math.PI / 2 }, 0.7))) return false;

  const field = fieldLayout(lines.numLines, container.clientWidth, container.clientHeight);
  lines.setLanes(field.lanes);
  lines.widthScale = field.unit;
  lines.laneShading = LANE_SHADING;
  if (!(await lines.animateTo({ spacing: field.spacing, center: field.center, emphasis: 1 }, 0.7))) {
    return false;
  }
  if (VIEW.tilt === 0) return true;

  // Lean the far end away, hinged on the hit line
  lines.pivot = HIT_ANCHOR;
  return lines.animateTo({ tilt: Math.min(VIEW.tilt, 1) }, 0.7);
}

/** The upright lines drawn together at the left edge, to make room for the results. */
export function gutter(numLines: number, width: number) {
  const { at, spacing: widest, ofWidth } = RESULTS.gutter;
  const spacing = Math.min(widest, (width * ofWidth) / numLines);
  const half = (spacing * (numLines - 1)) / 2;
  const middle = Math.max(width * at, half + 16);
  // Higher indices sit further left once upright
  return {
    pose: { spacing, center: (numLines - 1) / 2 + (middle - width / 2) / spacing, emphasis: 0, tilt: 0 },
    right: middle + half,
  };
}

/** Open the gathered lines back out into the playing field. */
export async function reopenField(lines: LineRenderer, field: Field): Promise<void> {
  await lines.animateTo({ spacing: field.spacing, center: field.center, emphasis: 1 }, RESULTS.fan);
  await lines.animateTo({ tilt: Math.min(VIEW.tilt, 1) }, RESULTS.lean);
}

/**
 * Fold the field back into a level bundle of lines, ready for the menu to open
 * out. Works from any point in `enterField`.
 */
export async function leaveField(lines: LineRenderer): Promise<void> {
  const center = lines.numLines / 2 - 0.5;
  // Already flat when leaving from the results
  if (lines.tilt > 0) await lines.animateTo({ tilt: 0 }, 0.4);
  await lines.animateTo({ spacing: BUNDLE_SPACING, center, emphasis: 0 }, 0.45);
  await lines.animateTo({ angle: 0 }, 0.5);
}
