import { NUMERALS, TEXT } from './effectsConfig';
import { shade } from './shapes';

/** How the field is viewed, so the number can lean along with it. */
export interface FieldView {
  tilt: number;
  /** Screen row that perspective leaves unscaled. */
  pivotY: number;
  height: number;
}

/** Height of each strip used to bend the number into perspective, in device pixels. */
const STRIP = 2;

/** The large streak count standing behind the far end of the field. */
/** How many milestones a streak of this length has passed. */
export function milestonesPassed(combo: number): number {
  const { early, every } = TEXT.combo.milestones;
  const listed = early.filter((milestone) => milestone < every && combo >= milestone).length;
  return listed + Math.floor(combo / every);
}

export class ComboNumeral {
  value = 0;
  /** The number is painted flat here first, then bent onto the screen. */
  private layer: HTMLCanvasElement | null = null;
  private sincePulse = Infinity;
  private sinceMilestone = Infinity;
  private broken: { value: number; age: number } | null = null;

  /** Record the current combo. Returns true when it has just reached a milestone. */
  set(value: number): boolean {
    if (value === this.value) return false;
    const previous = this.value;
    this.value = value;
    if (value < previous) {
      if (previous >= TEXT.combo.showFrom) this.broken = { value: previous, age: 0 };
      this.sinceMilestone = Infinity;
      return false;
    }
    this.sincePulse = 0;
    const reached = milestonesPassed(value) > milestonesPassed(previous);
    if (reached) this.sinceMilestone = 0;
    return reached;
  }

  /** How many milestones the streak has passed. */
  get tier(): number {
    return milestonesPassed(this.value);
  }

  reset(): void {
    this.value = 0;
    this.sincePulse = Infinity;
    this.sinceMilestone = Infinity;
    this.broken = null;
  }

  update(dt: number): void {
    this.sincePulse += dt;
    this.sinceMilestone += dt;
    if (this.broken) {
      this.broken.age += dt;
      if (this.broken.age >= TEXT.combo.breakSeconds) this.broken = null;
    }
  }

  draw(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    unit: number,
    color: string,
    opacity: number,
    view: FieldView,
  ): void {
    if (!this.broken && this.value < TEXT.combo.showFrom) return;
    const size = TEXT.combo.size * unit;
    // Room for the milestone outline and the sliding slices
    const width = Math.ceil(size * 7);
    const height = Math.ceil(size * 2.4);
    const ratio = ctx.getTransform().a;
    const layer = (this.layer ??= document.createElement('canvas'));
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (layer.width !== pixelWidth || layer.height !== pixelHeight) {
      layer.width = pixelWidth;
      layer.height = pixelHeight;
    }
    const flat = layer.getContext('2d')!;
    flat.setTransform(ratio, 0, 0, ratio, 0, 0);
    flat.clearRect(0, 0, width, height);
    this.paint(flat, width / 2, height / 2, size, unit, color, opacity);
    bend(ctx, layer, x, y, ratio, view);
  }

  private paint(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    unit: number,
    color: string,
    opacity: number,
  ): void {
    const { combo } = TEXT;
    opacity *= combo.opacity;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.broken) this.drawBreak(ctx, x, y, size, opacity);

    if (this.value >= combo.showFrom) {
      const tier = this.tier;
      const level = Math.min(tier, combo.alpha.length - 1);
      const pulse = Math.max(1 - this.sincePulse / combo.pulseSeconds, 0) ** 2;
      const burst = Math.min(this.sinceMilestone / combo.milestoneSeconds, 1);
      // Size stops growing with the brightness, so a long streak stays on screen
      const scale = 1 + level * combo.growth + pulse * combo.pulse;
      ctx.font = `${combo.weights[level]} ${size * scale}px ${NUMERALS.family}`;
      ctx.fillStyle = shade(color, 0.35);
      ctx.globalAlpha = (combo.alpha[level] + pulse * 0.14) * opacity;
      ctx.fillText(String(this.value), x, y);

      // A milestone throws an outline of the number outward
      if (burst < 1) {
        ctx.font = `${combo.weights[level]} ${size * (scale + burst * 0.7)}px ${NUMERALS.family}`;
        ctx.strokeStyle = shade(color, 0.5);
        ctx.lineWidth = 2 * unit;
        ctx.globalAlpha = (1 - burst) * 0.7 * opacity;
        ctx.strokeText(String(this.value), x, y);
      }
    }
    ctx.restore();
  }

  /** The lost streak, cut into horizontal slices that slide apart. */
  private drawBreak(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, opacity: number): void {
    const { combo } = TEXT;
    const { value, age } = this.broken!;
    const progress = age / combo.breakSeconds;
    const eased = 1 - (1 - progress) ** 3;
    const height = size / combo.slices;
    ctx.font = `${combo.weights[1]} ${size}px ${NUMERALS.family}`;
    ctx.fillStyle = 'rgb(255, 107, 107)';
    ctx.globalAlpha = 0.65 * (1 - progress) * opacity;
    for (let i = 0; i < combo.slices; i++) {
      const direction = i % 2 === 0 ? -1 : 1;
      const dx = direction * eased * size * (0.25 + (i % 3) * 0.12);
      const dy = eased * (i - combo.slices / 2) * height * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - size * 3 + dx, y - size / 2 + i * height + dy, size * 6, height);
      ctx.clip();
      ctx.fillText(String(value), x + dx, y + dy);
      ctx.restore();
    }
  }
}

/**
 * Draw a flat layer centered on a point, narrowing it strip by strip toward the
 * horizon. Canvas has no perspective transform, so each strip gets its own width.
 */
export function bend(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  x: number,
  y: number,
  ratio: number,
  view: FieldView,
): void {
  const { lean, squash } = TEXT.combo;
  const strength = view.tilt * lean;
  /** Apparent size at a screen row, matching the renderer's projection. */
  const scaleAt = (row: number) => 1 - (strength * (view.pivotY - row)) / view.height;
  const keep = 1 - (1 - squash) * Math.min(view.tilt * 2, 1);
  const top = y * ratio - (layer.height * keep) / 2;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (let row = 0; row < layer.height; row += STRIP) {
    const rows = Math.min(STRIP, layer.height - row);
    // Rounding both edges the same way leaves neither gaps nor overlaps
    const from = Math.round(top + row * keep);
    const to = Math.round(top + (row + rows) * keep);
    if (to === from) continue;
    const width = layer.width * (scaleAt((from + to) / 2 / ratio) / scaleAt(y));
    ctx.drawImage(layer, 0, row, layer.width, rows, x * ratio - width / 2, from, width, to - from);
  }
  ctx.restore();
}
