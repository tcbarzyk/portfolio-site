import type { LineRenderer } from '../lines/LineRenderer';

/** Spacing of the lines while squeezed into a bundle for the rotation. */
const BUNDLE_SPACING = 4;
/** Preferred distance between neighboring lanes, in pixels. */
const LANE_GAP = 130;
const MAX_LANE_STEP = 9;

export interface Field {
  /** Line indices used as lanes, left to right once the field is vertical. */
  lanes: number[];
  spacing: number;
  /** Line index that sits in the middle of the screen. */
  center: number;
}

/** Spread the lines across the screen and pick four of them as lanes. */
export function fieldLayout(numLines: number, width: number): Field {
  const spacing = width / (numLines - 2);
  const step = Math.min(Math.max(Math.round(LANE_GAP / spacing), 1), MAX_LANE_STEP);
  const first = Math.round(numLines / 2 - 1.5 * step);
  // Higher indices end up further left after the rotation
  const lanes = [3, 2, 1, 0].map((k) => first + k * step);
  return { lanes, spacing, center: first + 1.5 * step };
}

/**
 * Title screen to playing field. Resolves false if another animation took over
 * before this one finished.
 */
export async function enterField(lines: LineRenderer, container: HTMLElement): Promise<boolean> {
  // Let the title fade away on its own first
  if (!(await lines.animateTo({}, 0.45))) return false;

  // Still, straight and dark
  container.classList.add('dark');
  lines.setEffect('straight', 0.8);
  if (!(await lines.animateTo({ dark: 1 }, 0.8))) return false;

  // Squeeze together, turn upright, then open out across the screen
  const center = lines.numLines / 2 - 0.5;
  if (!(await lines.animateTo({ spacing: BUNDLE_SPACING, center }, 0.6))) return false;
  if (!(await lines.animateTo({ angle: Math.PI / 2 }, 0.7))) return false;

  const field = fieldLayout(lines.numLines, container.clientWidth);
  lines.setLanes(field.lanes);
  return lines.animateTo({ spacing: field.spacing, center: field.center, emphasis: 1 }, 0.7);
}

/** The same journey in reverse, a little quicker. Works from any point in `enterField`. */
export async function leaveField(lines: LineRenderer, container: HTMLElement): Promise<void> {
  const rest = lines.restPose();
  const center = lines.numLines / 2 - 0.5;
  await lines.animateTo({ spacing: BUNDLE_SPACING, center, emphasis: 0 }, 0.45);
  await lines.animateTo({ angle: rest.angle }, 0.5);
  await lines.animateTo({ spacing: rest.spacing, center: rest.center }, 0.45);
  container.classList.remove('dark');
  lines.setEffect('wave', 0.6);
  await lines.animateTo({ dark: rest.dark }, 0.6);
}
