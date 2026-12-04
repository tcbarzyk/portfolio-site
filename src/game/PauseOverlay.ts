import type { LineRenderer } from '../lines/LineRenderer';
import { bend, type FieldView } from './ComboNumeral';
import { NUMERALS, PAUSE } from './effectsConfig';
import { shade } from './shapes';
import { HIT_ANCHOR, type Field } from './transitions';

/** The powered-down look of a pause, its symbol on the lanes, and the count back into the song. */
export class PauseOverlay {
  /** 0 during play, 1 with the symbol settled and the notes dimmed. */
  amount = 0;
  private layer: HTMLCanvasElement | null = null;

  update(dt: number, paused: boolean): void {
    const step = dt / PAUSE.settleSeconds;
    this.amount = paused ? Math.min(this.amount + step, 1) : Math.max(this.amount - step, 0);
  }

  reset(): void {
    this.amount = 0;
  }

  /** Take some of the light out of everything drawn so far. */
  drawVeil(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (this.amount === 0) return;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0, 0, 0, ${PAUSE.veil * this.eased})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  /** A grey bar lying along each middle lane, the pair making up the symbol. */
  drawSymbol(lines: LineRenderer, field: Field, height: number, opacity: number): void {
    if (this.amount === 0) return;
    const { top, bottom, width, alpha, color } = PAUSE.symbol;
    const ctx = lines.overlayContext();
    const from = alongRow(top, lines.tilt, height);
    const to = alongRow(bottom, lines.tilt, height);
    ctx.save();
    for (const index of [1, 2]) {
      const corner = (along: number, side: number) => {
        const point = lines.pointOnLine(field.lanes[index], along);
        return lines.toScreen({ x: point.x, y: point.y + (side * width * field.laneGap) / 2 });
      };
      ctx.beginPath();
      for (const p of [corner(from, -1), corner(to, -1), corner(to, 1), corner(from, 1)]) ctx.lineTo(p.x, p.y);
      ctx.closePath();
      // Solid underneath, so the lines don't stripe it
      ctx.globalAlpha = this.eased * opacity;
      ctx.fillStyle = '#000000';
      ctx.fill();
      ctx.globalAlpha = this.eased * alpha * opacity;
      ctx.fillStyle = `rgb(${color})`;
      ctx.fill();
    }
    ctx.restore();
  }

  /** A quiet "paused" under the symbol, leaning back with the field. */
  drawLabel(ctx: CanvasRenderingContext2D, x: number, height: number, unit: number, opacity: number, view: FieldView): void {
    if (this.amount === 0) return;
    const { row, size, spacing, color, alpha } = PAUSE.label;
    const pixels = size * unit;
    this.drawBent(ctx, x, height * row, pixels * 12, pixels * 2, view, (flat, centerX, centerY, ratio) => {
      flat.font = `400 ${Math.round(pixels * ratio)}px 'IBM Plex Sans', sans-serif`;
      flat.letterSpacing = `${pixels * spacing * ratio}px`;
      flat.fillStyle = color;
      flat.globalAlpha = this.eased * alpha * opacity;
      // Half a space to the right, to offset the spacing that trails the last letter
      flat.fillText('PAUSED', centerX + (pixels * spacing * ratio) / 2, centerY);
    });
  }

  /** 0 to 1, easing in and out of the paused look. */
  private get eased(): number {
    return this.amount * this.amount * (3 - 2 * this.amount);
  }

  /** One number of the count back in, standing still where the combo sits and leaning with the field. */
  drawCount(
    ctx: CanvasRenderingContext2D,
    count: number,
    x: number,
    y: number,
    unit: number,
    color: string,
    view: FieldView,
  ): void {
    const { size, alpha } = PAUSE.count;
    const pixels = size * unit;
    this.drawBent(ctx, x, y, pixels * 2, pixels * 1.6, view, (flat, centerX, centerY, ratio) => {
      flat.font = `${NUMERALS.weight} ${Math.round(pixels * ratio)}px ${NUMERALS.family}`;
      flat.fillStyle = shade(color, 0.35);
      flat.globalAlpha = alpha;
      flat.fillText(String(count), centerX, centerY);
    });
  }

  /** Paint something flat, in device pixels, then bend it onto the screen centered on a point. */
  private drawBent(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    view: FieldView,
    paint: (flat: CanvasRenderingContext2D, x: number, y: number, ratio: number) => void,
  ): void {
    const ratio = ctx.getTransform().a;
    const layer = (this.layer ??= document.createElement('canvas'));
    // Assigning the size also clears the canvas and its settings
    layer.width = Math.round(width * ratio);
    layer.height = Math.round(height * ratio);
    const flat = layer.getContext('2d')!;
    flat.textAlign = 'center';
    flat.textBaseline = 'middle';
    paint(flat, layer.width / 2, layer.height / 2, ratio);
    bend(ctx, layer, x, y, ratio, view);
  }
}

/** How far along a vertical line a screen row is, undoing the perspective. Rows are shares of the height. */
function alongRow(row: number, tilt: number, height: number): number {
  const up = HIT_ANCHOR + 0.5 - row;
  return height * (HIT_ANCHOR - up / (1 - tilt * up));
}
