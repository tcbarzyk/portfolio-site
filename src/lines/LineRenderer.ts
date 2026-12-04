import { blendWeights, lineOffset, pureWeights, type EffectWeights, type LineEffect } from './lineShapes';
import { Tween } from './tween';

export interface LineRendererOptions {
  numLines?: number;
  spacing?: number;
  /** Stroke color as an "r, g, b" string. */
  color?: string;
}

/** Wave time units per second (matches the original 0.01 per frame at 60 fps). */
const WAVE_SPEED = 0.6;
const EFFECT_DURATION = 0.55;
/** Horizontal distance between sampled points, in CSS pixels. */
const SAMPLE_STEP = 3;
/** Longest step a single frame may advance, so a backgrounded tab doesn't jump. */
const MAX_FRAME_SECONDS = 0.1;
const MAX_PIXEL_RATIO = 2;

export class LineRenderer {
  readonly numLines: number;
  private readonly spacing: number;
  private readonly color: string;
  private readonly ctx: CanvasRenderingContext2D;

  private width = 0;
  private height = 0;
  private pixelRatio = 1;
  private time = 0;

  private effect: LineEffect = 'wave';
  private fromWeights: EffectWeights = pureWeights('wave');
  private weights: EffectWeights = pureWeights('wave');
  private fromMotion = 1;
  /** 1 while the wave flows, 0 while it is held still behind a panel. */
  private motion = 1;
  private readonly effectTween = new Tween();

  private fromAngle = 0;
  private toAngle = 0;
  private angle = 0;
  private readonly angleTween = new Tween();

  private frameId: number | null = null;
  private lastTimestamp: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, options: LineRendererOptions = {}) {
    this.numLines = options.numLines ?? 40;
    this.spacing = options.spacing ?? 15;
    this.color = options.color ?? '0, 0, 0';
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  /** Match the backing store to the canvas's displayed size and pixel density. */
  resize(): void {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    this.canvas.width = Math.round(this.width * this.pixelRatio);
    this.canvas.height = Math.round(this.height * this.pixelRatio);
    // Resizing clears the canvas, so repaint immediately to avoid a blank frame
    this.render();
  }

  setEffect(effect: LineEffect, duration = EFFECT_DURATION): void {
    if (effect === this.effect) return;
    this.effect = effect;
    // Start from the current blend so an interrupted transition doesn't snap
    this.fromWeights = this.weights;
    this.fromMotion = this.motion;
    this.effectTween.restart(duration);
  }

  /** Rotate the whole field. 0 is horizontal lines, Math.PI / 2 is vertical. */
  rotateTo(angle: number, duration = 0.8): void {
    this.fromAngle = this.angle;
    this.toAngle = angle;
    this.angleTween.restart(duration);
    if (duration <= 0) this.angle = angle;
  }

  /** Advance animation state by `dt` seconds. */
  update(dt: number): void {
    this.effectTween.advance(dt);
    const effectProgress = this.effectTween.value;
    this.weights = blendWeights(this.fromWeights, pureWeights(this.effect), effectProgress);
    const targetMotion = this.effect === 'wave' ? 1 : 0;
    this.motion = this.fromMotion + (targetMotion - this.fromMotion) * effectProgress;

    this.angleTween.advance(dt);
    this.angle = this.fromAngle + (this.toAngle - this.fromAngle) * this.angleTween.value;

    this.time += dt * WAVE_SPEED * this.motion;
  }

  /**
   * Position of a line at `along` pixels from the middle of the field, measured
   * in the field's unrotated coordinates relative to the canvas center.
   */
  pointOnLine(lineIndex: number, along: number): { x: number; y: number } {
    const restingY = (lineIndex - this.numLines / 2) * this.spacing;
    const offset = lineOffset(
      {
        x: along + this.width / 2,
        baseY: restingY + this.height / 2,
        lineIndex,
        numLines: this.numLines,
        time: this.time,
      },
      this.weights,
    );
    return { x: along, y: restingY + offset };
  }

  /** Convert a point from field coordinates to canvas CSS pixels. */
  toScreen(point: { x: number; y: number }): { x: number; y: number } {
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    return {
      x: this.width / 2 + point.x * cos - point.y * sin,
      y: this.height / 2 + point.x * sin + point.y * cos,
    };
  }

  render(): void {
    const { ctx, width, height, pixelRatio } = this;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.translate(width / 2, height / 2);
    ctx.rotate(this.angle);

    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Length a line needs to span the canvas at the current rotation
    const length = Math.abs(width * Math.cos(this.angle)) + Math.abs(height * Math.sin(this.angle));
    const half = length / 2;

    for (let i = 0; i < this.numLines; i++) {
      const centerDist = Math.abs(i - this.numLines / 2) / (this.numLines / 2);
      ctx.strokeStyle = `rgba(${this.color}, ${0.3 * (1 - centerDist * 0.6)})`;
      ctx.beginPath();

      const start = this.pointOnLine(i, -half);
      ctx.moveTo(start.x, start.y);
      for (let along = -half + SAMPLE_STEP; along < half + SAMPLE_STEP; along += SAMPLE_STEP) {
        const point = this.pointOnLine(i, Math.min(along, half));
        ctx.lineTo(point.x, point.y);
      }

      ctx.stroke();
    }
  }

  start(): void {
    if (this.frameId !== null) return;
    this.lastTimestamp = null;
    this.frameId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.frameId === null) return;
    cancelAnimationFrame(this.frameId);
    this.frameId = null;
  }

  private tick = (timestamp: number): void => {
    const dt = this.lastTimestamp === null ? 0 : (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    this.update(Math.min(dt, MAX_FRAME_SECONDS));
    this.render();
    this.frameId = requestAnimationFrame(this.tick);
  };
}
