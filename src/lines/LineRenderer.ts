import { blendWeights, lineOffset, pureWeights, type EffectWeights, type LineEffect } from './lineShapes';
import { Ripples } from './Ripples';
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
const LINE_WIDTH = 2.5;
/** Width of a highlighted lane at full emphasis. */
const LANE_WIDTH = 4.5;
const DARK_COLOR = [255, 255, 255];
const LANE_ALPHA = 0.55;
const BACKGROUND_LINE_ALPHA = 0.07;

/** How the field as a whole is arranged and colored. */
export interface Pose {
  /** 0 is horizontal lines, Math.PI / 2 is vertical. */
  angle: number;
  /** Distance between neighboring lines, in CSS pixels. */
  spacing: number;
  /** Line index that sits in the middle of the field. */
  center: number;
  /** 0 draws in the configured color, 1 in white for a dark background. */
  dark: number;
  /** 0 shades all lines evenly, 1 highlights the lanes and fades the rest. */
  emphasis: number;
}

export class LineRenderer {
  readonly numLines: number;
  /** Short-lived reactions drawn on top of the resting shape. */
  readonly ripples = new Ripples();
  private readonly defaultSpacing: number;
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

  private fromPose: Pose;
  private toPose: Pose;
  private pose: Pose;
  private readonly poseTween = new Tween();
  private poseDone: ((completed: boolean) => void) | null = null;
  private lanes: number[] = [];

  private frameId: number | null = null;
  private lastTimestamp: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, options: LineRendererOptions = {}) {
    this.numLines = options.numLines ?? 40;
    this.defaultSpacing = options.spacing ?? 15;
    this.color = options.color ?? '0, 0, 0';
    this.ctx = canvas.getContext('2d')!;
    this.pose = this.restPose();
    this.fromPose = this.pose;
    this.toPose = this.pose;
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

  /** The arrangement used behind the title screen. */
  restPose(): Pose {
    return { angle: 0, spacing: this.defaultSpacing, center: this.numLines / 2, dark: 0, emphasis: 0 };
  }

  /**
   * Ease from the current pose toward new values. Resolves true on arrival, or
   * false if a later call takes over first. Progress is driven by `update`.
   */
  animateTo(change: Partial<Pose>, duration: number): Promise<boolean> {
    this.poseDone?.(false);
    this.fromPose = this.pose;
    this.toPose = { ...this.pose, ...change };
    this.poseTween.restart(duration);
    if (duration <= 0) this.pose = this.toPose;
    return new Promise((resolve) => (this.poseDone = resolve));
  }

  /** Choose which lines are highlighted as the pose's emphasis rises. */
  setLanes(lanes: number[]): void {
    this.lanes = lanes;
  }

  /** The canvas context, set up for drawing on top of the lines in CSS pixels. */
  overlayContext(): CanvasRenderingContext2D {
    this.ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    return this.ctx;
  }

  /** Advance animation state by `dt` seconds. */
  update(dt: number): void {
    this.effectTween.advance(dt);
    const effectProgress = this.effectTween.value;
    this.weights = blendWeights(this.fromWeights, pureWeights(this.effect), effectProgress);
    const targetMotion = this.effect === 'wave' ? 1 : 0;
    this.motion = this.fromMotion + (targetMotion - this.fromMotion) * effectProgress;

    this.advancePose(dt);
    this.ripples.update(dt);

    this.time += dt * WAVE_SPEED * this.motion;
  }

  /**
   * Position of a line at `along` pixels from the middle of the field, measured
   * in the field's unrotated coordinates relative to the canvas center.
   */
  pointOnLine(lineIndex: number, along: number): { x: number; y: number } {
    const restingY = (lineIndex - this.pose.center) * this.pose.spacing;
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
    const cos = Math.cos(this.pose.angle);
    const sin = Math.sin(this.pose.angle);
    return {
      x: this.width / 2 + point.x * cos - point.y * sin,
      y: this.height / 2 + point.x * sin + point.y * cos,
    };
  }

  private advancePose(dt: number): void {
    this.poseTween.advance(dt);
    const t = this.poseTween.value;
    const mix = (key: keyof Pose) => this.fromPose[key] + (this.toPose[key] - this.fromPose[key]) * t;
    this.pose = {
      angle: mix('angle'),
      spacing: mix('spacing'),
      center: mix('center'),
      dark: mix('dark'),
      emphasis: mix('emphasis'),
    };
    if (t === 1 && this.poseDone) {
      this.poseDone(true);
      this.poseDone = null;
    }
  }

  private strokeStyle(lineIndex: number): string {
    const { dark, emphasis } = this.pose;
    const centerDist = Math.abs(lineIndex - this.numLines / 2) / (this.numLines / 2);
    const evenAlpha = 0.3 * (1 - centerDist * 0.6);
    const emphasized = this.lanes.includes(lineIndex) ? LANE_ALPHA : BACKGROUND_LINE_ALPHA;
    const alpha = (evenAlpha + (emphasized - evenAlpha) * emphasis) * this.ripples.brightness(lineIndex);
    const rgb = this.color
      .split(',')
      .map(Number)
      .map((channel, i) => Math.round(channel + (DARK_COLOR[i] - channel) * dark));
    return `rgba(${rgb.join(', ')}, ${alpha})`;
  }

  /** Pass `lights: false` to draw them later with `renderLights`, above other content. */
  render({ lights = true } = {}): void {
    const { ctx, width, height, pixelRatio } = this;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    this.enterField();
    const half = this.halfLength();

    for (let i = 0; i < this.numLines; i++) {
      ctx.strokeStyle = this.strokeStyle(i);
      ctx.lineWidth = LINE_WIDTH + this.extraWidth(i);
      this.strokeLine(i, -half, half);
    }

    if (lights) this.renderLights();
  }

  /** Draw the lit lines of any active ripples. */
  renderLights(): void {
    const { ctx } = this;
    this.enterField();
    const half = this.halfLength();
    for (let i = 0; i < this.numLines; i++) {
      for (const light of this.ripples.lights(i)) {
        ctx.strokeStyle = `rgba(${light.color}, ${Math.min(light.alpha, 1)})`;
        // Widen along with the lane so its light still covers it
        ctx.lineWidth = light.width + this.extraWidth(i);
        this.strokeLine(i, -half, half);
      }
    }
  }

  private extraWidth(lineIndex: number): number {
    return this.lanes.includes(lineIndex) ? (LANE_WIDTH - LINE_WIDTH) * this.pose.emphasis : 0;
  }

  private enterField(): void {
    const { ctx, width, height, pixelRatio } = this;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.translate(width / 2, height / 2);
    ctx.rotate(this.pose.angle);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  /** Half the length a line needs to span the canvas at the current rotation. */
  private halfLength(): number {
    const { angle } = this.pose;
    return (Math.abs(this.width * Math.cos(angle)) + Math.abs(this.height * Math.sin(angle))) / 2;
  }

  /** Stroke part of a line, including ripple displacement. */
  private strokeLine(lineIndex: number, from: number, to: number): void {
    const { ctx } = this;
    ctx.beginPath();
    for (let along = from; ; along += SAMPLE_STEP) {
      const clamped = Math.min(along, to);
      // pointOnLine leaves ripples out, so notes and rings stay steady
      const point = this.pointOnLine(lineIndex, clamped);
      const y = point.y + this.ripples.offset(lineIndex, clamped);
      if (along === from) ctx.moveTo(point.x, y);
      else ctx.lineTo(point.x, y);
      if (clamped === to) break;
    }
    ctx.stroke();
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
