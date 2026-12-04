import type { LineRenderer } from '../lines/LineRenderer';
import type { Theme } from './chart';
import { COLOR, LANE_SHADING, SIZE, VIEW } from './effectsConfig';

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
 * Title screen to playing field. Resolves false if another animation took over
 * before this one finished.
 */
export async function enterField(lines: LineRenderer, container: HTMLElement, theme: Theme): Promise<boolean> {
  const { laneBrightness, horizon } = COLOR;
  lines.palette = { lanes: theme.lanes, laneBrightness, horizon: { ...horizon, color: theme.accent } };
  container.style.setProperty('--field-background', `rgb(${theme.background})`);
  // Let the title fade away on its own first
  if (!(await lines.animateTo({}, 0.45))) return false;

  // Still and straight, as the background takes on the song's color
  container.classList.add('playing');
  lines.setEffect('straight', 0.8);
  if (!(await lines.animateTo({}, 0.8))) return false;

  // Squeeze together, turn upright, then open out across the screen
  const center = lines.numLines / 2 - 0.5;
  if (!(await lines.animateTo({ spacing: BUNDLE_SPACING, center }, 0.6))) return false;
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

/** The same journey in reverse, a little quicker. Works from any point in `enterField`. */
export async function leaveField(lines: LineRenderer, container: HTMLElement): Promise<void> {
  const rest = lines.restPose();
  const center = lines.numLines / 2 - 0.5;
  await lines.animateTo({ tilt: rest.tilt }, 0.4);
  await lines.animateTo({ spacing: BUNDLE_SPACING, center, emphasis: 0 }, 0.45);
  await lines.animateTo({ angle: rest.angle }, 0.5);
  await lines.animateTo({ spacing: rest.spacing, center: rest.center }, 0.45);
  container.classList.remove('playing');
  lines.setEffect('wave', 0.6);
  await lines.animateTo({}, 0.6);
}
