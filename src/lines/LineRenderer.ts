import { blendWeights, lineOffset, pureWeights, type EffectWeights, type LineEffect } from './lineShapes';
import { Ripples } from './Ripples';
import { Reaction, RIDGE, ridgeAlpha, ridgeRest, ridgeWidth } from './ridges';
import { Tween } from './tween';

export interface LineRendererOptions {
  numLines?: number;
  spacing?: number;
  /** Stroke color as an "r, g, b" string. */
  color?: string;
}

/** Wave time units per second (matches the original 0.01 per frame at 60 fps). */
const WAVE_SPEED = 0.6;
/** The intro: how long each line takes to fan out, and how much later each one starts. */
const INTRO_FAN = 1.1;
const INTRO_STAGGER = 0.03;
const EFFECT_DURATION = 0.55;
/** A stacked page: how far apart the spare lines above and below the rows sit, and how many it takes them to fade out. */
const STACK_SPARE_GAP = 18;
/** The cursor's light on a stacked page: how far it reaches (at 800px tall), and how strongly it lights a line. */
const LIGHT_RADIUS = 140;
const LIGHT_CORE = 0.16;
const LIGHT_HALO = 0.05;
/**
 * How strongly a line takes the light depends on how bright it already is: faint background
 * lines take it fully, and the bright thick ones barely (strength = base - alpha * perAlpha).
 */
const LIGHT_BASE = 1.3;
const LIGHT_PER_ALPHA = 2;
const LIGHT_MIN = 0.45;
/**
 * On the home page the light is stronger, and follows the terrain: the near ridges take up to
 * this many times the usual light, and the far ones barely more than usual, as if the light
 * were raking across the landscape.
 */
const LIGHT_HOME = 5.5;
/**
 * Relief shading on the home page, as if the light hung a little above the cursor: stretches of
 * line that tilt toward it take more light and those that tilt away take less. This is how far
 * it hangs above (px at 800 tall), and how strongly the slope changes the light.
 */
const LIGHT_HEIGHT = 130;
const LIGHT_RELIEF = 2.6;
/** The light is drawn in this many steps of brightness along a shaded line. */
const LIGHT_STEPS = 7;
const LIGHT_SHADE_MAX = 2.2;
const LIGHT_RGB = '226, 234, 255';
/**
 * Crossing a thick line sends a slow roll along it, a low swell running both ways from the cursor:
 * its height (px), how fast it travels (px a second), its half-width, and how long it lasts (s).
 */
const ROLL_HEIGHT = 1.8;
const ROLL_SPEED = 170;
const ROLL_WIDTH = 90;
const ROLL_DURATION = 2.4;
/** Clicking a line gives it a big, slow pluck instead. */
const CLICK_PLUCK_AMPLITUDE = 14;
const CLICK_PLUCK_FREQUENCY = 2.2;
const CLICK_PLUCK_DURATION = 3.6;
const CLICK_PLUCK_REACH = 520;
/** How close the cursor must come to a thick line to set it rolling. */
const PLUCK_REACH_Y = 8;
const STACK_SPARE_FADE = 20;
/** The share of the spare lines that go above the rows; the rest fill the page below them. */
const STACK_SPARE_ABOVE = 0.2;
/** The ripple after a row opens: how far it swings in pixels, and how long it takes to reach each next line. */
const STACK_RIPPLE = 3.5;
const STACK_RIPPLE_LAG = 0.04;
/** The drift of stacked lines, in pixels: on a divider, and added for each line away from the rows. */
const STACK_DRIFT = 1.5;
const STACK_DRIFT_SPREAD = 1.3;
/**
 * The contact card's slot: how far the lines part either side of it (in pixels at 800px
 * high), and how close to it a line has to be to feel it. While the card is out the waves
 * settle a little everywhere and slow down, and much more in a zone around the card itself,
 * which reaches this many times the card's half width and half height.
 */
const POCKET_GAP = 14;
const POCKET_REACH = 70;
const CARD_CALM = 0.05;
const CARD_SLOW = 0.05;
const ZONE_CALM = 0.85;
const ZONE_REACH_X = 1.6;
const ZONE_REACH_Y = 1.5;
/** Horizontal distance between sampled points, in CSS pixels. */
const SAMPLE_STEP = 3;
const STACK_SAMPLE_STEP = 10;
/** The same in perspective, where distant points crowd together on screen. */
const TILTED_SAMPLE_STEP = 6;
/** Longest gap between samples along a line, however far away it is. */
const MAX_SAMPLE_STEP = 24;
/** Longest step a single frame may advance, so a backgrounded tab doesn't jump. */
const MAX_FRAME_SECONDS = 0.1;
const MAX_PIXEL_RATIO = 2;
const LINE_WIDTH = 2.5;
/** Width of a highlighted lane at full emphasis. */
const LANE_WIDTH = 4.5;
const BACKGROUND_LINE_ALPHA = 0.07;
/** Brightness of the two faint copies marking how far a vibrating line swings. */
const BLUR_ALPHA = 0.4;
/** Share of a line's brightness lost at the far end when fully tilted. */
const FAR_FADE = 0.85;

/** How the field as a whole is arranged and colored. */
export interface Pose {
  /** 0 is horizontal lines, Math.PI / 2 is vertical. */
  angle: number;
  /** Distance between neighboring lines, in CSS pixels. */
  spacing: number;
  /** Line index that sits in the middle of the field. */
  center: number;
  /** 0 shades all lines evenly, 1 highlights the lanes and fades the rest. */
  emphasis: number;
  /**
   * Perspective on the vertical field. 0 is flat; towards 1, the far (top) end
   * leans further away. The row at `pivot` stays exactly where it was.
   */
  tilt: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** Apparent size at this depth; 1 on the pivot row. */
  scale: number;
}

/** Colors that phase in along with the lane emphasis. Colors are "r, g, b" strings. */
export interface Palette {
  /** One per lane, in the order given to `setLanes`. */
  lanes: string[];
  /** Brightness of colored lane lines relative to uncolored ones. */
  laneBrightness: number;
  /** Thickness of the lanes and the lines shaded with them, next to usual. 1 if left out. */
  laneWidth?: number;
  /**
   * Tints the lines away from the lanes: `amount` of the way to the color for the
   * nearest lane, brightened by a share `lift`.
   */
  wash?: { colors: string[]; amount: number; lift: number };
  /** A haze at the top of the screen. Sizes are shares of the canvas. */
  horizon: { color: string; alpha: number; width: number; height: number };
}

export class LineRenderer {
  readonly numLines: number;
  /** Short-lived reactions drawn on top of the resting shape. */
  readonly ripples = new Ripples();
  /** What the cursor and clicks are doing, which the home page's ridges follow. */
  readonly reaction = new Reaction();
  private readonly defaultSpacing: number;
  private readonly ctx: CanvasRenderingContext2D;

  private width = 0;
  private height = 0;
  private pixelRatio = 1;
  private time = 0;
  /** Seconds into the intro, or null once it is over (or if it never played). */
  private intro: number | null = null;
  private introDone: (() => void) | null = null;

  private effect: LineEffect = 'wave';
  private fromWeights: EffectWeights = pureWeights('wave');
  private weights: EffectWeights = pureWeights('wave');
  private fromMotion = 1;
  /** 1 while the wave flows, 0 while it is held still behind a panel. */
  private motion = 1;
  private readonly effectTween = new Tween();

  /** 0 to 1: how far the lines have settled into the dividers of a stacked page. */
  private stack = 0;
  private stackFrom = 0;
  private stackTarget = 0;
  private readonly stackTween = new Tween();
  /**
   * Reports where the dividers between a page's rows are, top to bottom, in canvas
   * pixels. Asked every frame while the lines are stacked, so the rows can move.
   */
  stackSource: (() => number[]) | null = null;
  private stackYs: number[] = [];
  /**
   * Lets a page choose where each line is drawn while its lines are on the move. It is given
   * the line's place in the stack (-1, -2, ... for the spare lines above the dividers, 0 and
   * up for the dividers, then the spare lines below) and where the line belongs, and returns
   * where to draw it. Null means every line is where it belongs.
   */
  stackDeal: ((position: number, y: number) => number) | null = null;
  /** Asks how straight a page wants its stacked lines held: 1 ruler straight, 0 (or null) with their usual slow drift. */
  stackStraightSource: (() => number) | null = null;
  private stackStraight = 0;
  /** Where the dividers were when one stacked page handed over to another, and how far across the hand-over is. */
  private swapFrom: number[] = [];
  private readonly swapTween = new Tween();
  /** How lit each divider is, easing toward what `setStackGlow` asks for. */
  /** Whether the cursor can also play the thick lines of a stacked page (it always can the faint ones). */
  stackLight = false;
  private readonly cursor = { x: 0, y: 0, shownX: 0, shownY: 0, on: false, amount: 0, pluckedLine: -1 };
  private stackGlow: number[] = [];
  private stackGlowTarget: number[] = [];
  /** 0 to 1: how far the lines have parted around the contact card's slot, and the waves settled. */
  private pocket = 0;
  private pocketFrom = 0;
  private pocketTarget = 0;
  private readonly pocketTween = new Tween();
  private pocketSlot = { x: 0, y: 0, halfWidth: 1, centerY: 0, halfHeight: 1 };
  /** Ripples running down the lines after a row opens or closes. */
  private readonly stackKicks: { row: number; age: number; dir: number }[] = [];

  private fromPose: Pose;
  private toPose: Pose;
  private pose: Pose;
  private readonly poseTween = new Tween();
  private poseDone: ((completed: boolean) => void) | null = null;
  private lanes: number[] = [];
  /** Brightness of a lane's lines, from its center line outward. */
  laneShading = [1];
  palette: Palette | null = null;
  /** Row that perspective leaves in place, as a fraction of the height below the middle. */
  pivot = 0;
  /** Multiplier for line widths, phased in along with the lane emphasis. */
  widthScale = 1;

  /** Reused for every line, so drawing doesn't allocate a point per sample. */
  private readonly samples = { x: [] as number[], y: [] as number[], scale: [] as number[] };
  private rotation = { angle: 0, cos: 1, sin: 0 };
  private readonly baseColor: number[];

  private frameId: number | null = null;
  private lastTimestamp: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, options: LineRendererOptions = {}) {
    this.numLines = options.numLines ?? 40;
    this.defaultSpacing = options.spacing ?? 15;
    this.baseColor = (options.color ?? '255, 255, 255').split(',').map(Number);
    this.ctx = canvas.getContext('2d')!;
    this.pose = this.restPose();
    this.fromPose = this.pose;
    this.toPose = this.pose;
    this.resize();
  }

  /**
   * Start with no lines showing, then fan them out into place one after another.
   * Resolves once every line is in place.
   */
  playIntro(): Promise<void> {
    this.intro = 0;
    return new Promise((resolve) => (this.introDone = resolve));
  }

  /** 0 to 1: how far a line has settled into place during the intro. */
  private fanned(lineIndex: number): number {
    if (this.intro === null) return 1;
    const progress = Math.min(Math.max((this.intro - lineIndex * INTRO_STAGGER) / INTRO_FAN, 0), 1);
    return 1 - (1 - progress) ** 3;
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

  /**
   * Straighten the lines into the dividers of a page of rows (see `stackSource`), or
   * let them go back to flowing. The lines that are not dividers fade out above and below.
   */
  setStack(on: boolean, duration = 0.9): void {
    // A page that deals its lines out installs its own once it has opened
    if (on) {
      this.stackDeal = null;
      this.stackStraightSource = null;
      this.stackLight = false;
    }
    const target = on ? 1 : 0;
    if (target === this.stackTarget) return;
    this.stackFrom = this.stack;
    this.stackTarget = target;
    this.stackTween.restart(duration);
  }

  /**
   * Hand the stacked lines from one page of rows to another (`source` is the new page's),
   * gliding each line from where it is to its place on the new page, with no trip back to
   * waves in between.
   */
  swapStack(source: () => number[], duration = 1): void {
    this.stackDeal = null;
    this.stackStraightSource = null;
    this.stackLight = false;
    this.swapFrom = this.stackYs.slice();
    this.stackSource = source;
    this.swapTween.restart(duration);
  }

  /**
   * The contact card is coming out of (or going back into) a slot in the fabric at
   * `slot`, in canvas pixels (`y` is the slot itself, `centerY` the middle of the card): the
   * lines part around it and the waves settle, most of all around the card. Pass null
   * to let them close up again.
   */
  setPocket(
    slot: { x: number; y: number; halfWidth: number; centerY: number; halfHeight: number } | null,
    duration = 1.1,
  ): void {
    if (slot) this.pocketSlot = slot;
    const target = slot ? 1 : 0;
    if (target === this.pocketTarget) return;
    this.pocketFrom = this.pocket;
    this.pocketTarget = target;
    this.pocketTween.restart(duration);
  }

  /**
   * A row has just opened (or closed): send a small ripple down the lines below it,
   * each one a moment after the last, so they settle into place instead of stopping dead.
   */
  stackKick(row: number, opening: boolean): void {
    this.stackKicks.push({ row, age: 0, dir: opening ? 1 : -1 });
  }

  /** Where the cursor is over the canvas, in CSS pixels, or null when it has left. */
  setCursor(x: number | null, y = 0): void {
    if (x === null) {
      this.cursor.on = false;
      return;
    }
    if (!this.cursor.on && this.cursor.amount < 0.02) {
      this.cursor.shownX = x;
      this.cursor.shownY = y;
    }
    this.cursor.on = true;
    this.cursor.x = x;
    this.cursor.y = y;
  }

  /** The light follows the cursor a little behind it, and the thick lines are plucked as it crosses them. */
  private updateCursorLight(dt: number): void {
    const c = this.cursor;
    // The light shows on every flat page; only the plucking is for stacked pages
    const lit = c.on && this.pose.tilt === 0;
    const active = c.on && this.stackAmount() > 0.99;
    c.amount += ((lit ? 1 : 0) - c.amount) * (1 - Math.exp(-dt * (lit ? 9 : 5)));
    const follow = 1 - Math.exp(-dt * 16);
    c.shownX += (c.x - c.shownX) * follow;
    c.shownY += (c.y - c.shownY) * follow;
    if (!active) {
      c.pluckedLine = -1;
      return;
    }
    let near = -1;
    let closest = PLUCK_REACH_Y * Math.max(this.height / 800, 0.7);
    for (let i = 0; i < this.numLines; i++) {
      const y = this.playable(i);
      if (y === null || Math.abs(y - c.y) >= closest) continue;
      closest = Math.abs(y - c.y);
      near = i;
    }
    if (near < 0) {
      c.pluckedLine = -1;
      return;
    }
    // Once per crossing: it has to leave the line before it can pluck it again
    if (near === c.pluckedLine) return;
    c.pluckedLine = near;
    // A line still swinging from a click is left alone, so that crossing it doesn't cut that short
    if ((this.clickedAt.get(near) ?? -Infinity) > this.time - CLICK_PLUCK_DURATION) return;
    const direction = c.y > this.stackSlot(near).y ? -1 : 1;
    this.rolls.push({ line: near, origin: c.x - this.width / 2, direction, age: 0 });
  }

  /**
   * Where a line is, if the cursor can play it: the faint background lines above and below the
   * content on any stacked page, and the thick ones too on a page that asks for it.
   */
  private playable(line: number): number | null {
    const slot = this.stackSlot(line);
    const can = slot.divider >= 0.5 ? this.stackLight : slot.fade >= 0.3;
    return can ? slot.y : null;
  }

  /** Slow rolls travelling along lines, and when each line was last plucked by a click. */
  private rolls: { line: number; origin: number; direction: number; age: number }[] = [];
  private readonly clickedAt = new Map<number, number>();

  /** Everything moving a line off its path right now (plucks and rolls), or null if nothing is. */
  private disturbance(line: number): ((along: number) => number) | null {
    const plucked = this.ripples.sampler(line);
    const rolls = this.rolls.filter((roll) => roll.line === line);
    if (rolls.length === 0) return plucked;
    return (along) => {
      let total = plucked ? plucked(along) : 0;
      for (const roll of rolls) {
        // Swells up and dies away smoothly while it travels out in both directions
        const size = ROLL_HEIGHT * roll.direction * Math.sin((Math.PI * roll.age) / ROLL_DURATION) ** 2;
        for (const way of [-1, 1]) {
          const u = (along - roll.origin - way * ROLL_SPEED * roll.age) / ROLL_WIDTH;
          total += size * Math.exp(-u * u);
        }
      }
      return total;
    };
  }

  /** Sets a stacked line vibrating, bending most at `x` and away from the side the cursor is on. */
  private pluck(line: number, x: number, y: number, amplitude: number, frequency: number, duration: number, reach: number): void {
    this.ripples.add({
      line,
      pluck: {
        origin: x - this.width / 2,
        direction: y > this.stackSlot(line).y ? 1 : -1,
        amplitude,
        frequency,
        duration,
        reach,
        variation: 0,
        seed: line,
      },
    });
  }

  /**
   * A click at (x, y): if it is on a line of a stacked page, that line is plucked hard and slowly.
   * Returns which kind of line was plucked, a thick one or a faint one, or null if none was.
   */
  clickStack(x: number, y: number): 'thick' | 'faint' | null {
    if (this.stackAmount() < 0.99) return null;
    const tolerance = 14 * Math.max(this.height / 800, 0.7);
    let target = Infinity;
    for (let i = 0; i < this.numLines; i++) {
      const at = this.playable(i);
      if (at !== null && Math.abs(at - y) < Math.abs(target - y) && Math.abs(at - y) < tolerance) target = at;
    }
    if (target === Infinity) return null;
    // Lines lying on top of each other (the spare ones stacked on a divider) all move as one
    let thick = false;
    for (let i = 0; i < this.numLines; i++) {
      const at = this.playable(i);
      if (at === null || Math.abs(at - target) > 3) continue;
      this.clickedAt.set(i, this.time);
      thick ||= this.stackSlot(i).divider >= 0.5;
      this.pluck(i, x, y, CLICK_PLUCK_AMPLITUDE, CLICK_PLUCK_FREQUENCY, CLICK_PLUCK_DURATION, CLICK_PLUCK_REACH);
    }
    this.cursor.pluckedLine = -2;
    return thick ? 'thick' : 'faint';
  }

  /** How lit each divider should be, 0 to 1, top to bottom. */
  setStackGlow(targets: number[]): void {
    this.stackGlowTarget = targets;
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
    return { angle: 0, spacing: this.defaultSpacing, center: this.numLines / 2, emphasis: 0, tilt: 0 };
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

    this.pocketTween.advance(dt);
    this.pocket = this.pocketFrom + (this.pocketTarget - this.pocketFrom) * this.pocketTween.value;
    this.swapTween.advance(dt);
    this.stackTween.advance(dt);
    this.stack = this.stackFrom + (this.stackTarget - this.stackFrom) * this.stackTween.value;
    if (this.stack > 0 && this.stackSource) this.stackYs = this.stackSource();
    for (const kick of this.stackKicks) kick.age += dt;
    while (this.stackKicks.length && this.stackKicks[0].age > 1.8) this.stackKicks.shift();
    const follow = 1 - Math.exp(-dt * 10);
    for (let d = 0; d < this.stackYs.length; d++) {
      const glow = this.stackGlow[d] ?? 0;
      this.stackGlow[d] = glow + ((this.stackGlowTarget[d] ?? 0) - glow) * follow;
    }

    for (const roll of this.rolls) roll.age += dt;
    this.rolls = this.rolls.filter((roll) => roll.age < ROLL_DURATION);
    this.updateCursorLight(dt);
    const straight = this.stackStraightSource ? this.stackStraightSource() : 0;
    this.stackStraight += (straight - this.stackStraight) * (1 - Math.exp(-dt * 5));
    this.advancePose(dt);
    this.ripples.update(dt);
    this.reaction.update(dt);
    if (this.intro !== null) {
      this.intro += dt;
      if (this.intro > INTRO_FAN + INTRO_STAGGER * this.numLines) {
        this.intro = null;
        this.introDone?.();
        this.introDone = null;
      }
    }

    this.time += dt * WAVE_SPEED * this.motion * (1 - CARD_SLOW * this.pocket);
  }

  /**
   * How much of the arrangement is the home page's ridges, 0 to 1. They are drawn
   * level and flat, so anything turned or tilted is left as it was.
   */
  private ridgeAmount(): number {
    const { angle, tilt } = this.pose;
    return angle === 0 && tilt === 0 ? this.weights.wave : 0;
  }

  /** Where a line rests, from the middle of the field, easing between the usual spacing and the ridges. */
  private restingY(lineIndex: number): number {
    const usual = (lineIndex - this.pose.center) * this.pose.spacing;
    const ridge = this.ridgeAmount();
    const base = ridge === 0 ? usual : usual + (ridgeRest(lineIndex, this.numLines, this.height) - this.height / 2 - usual) * ridge;
    const stack = this.stackAmount();
    if (stack === 0) return base;
    return base + (this.stackSlot(lineIndex).y - this.height / 2 - base) * stack;
  }

  /** How much of the arrangement is a stacked page's dividers; 0 until the page has reported any. */
  private stackAmount(): number {
    return this.stackYs.length > 0 ? this.stack : 0;
  }

  /**
   * Where a line goes on a stacked page. The middle lines are the dividers, each at
   * the position the page reports; the rest queue up above and below, fading out.
   */
  private stackLayout(ys: number[], lineIndex: number): { y: number; divider: boolean; fade: number; distance: number; d: number } {
    const first = Math.max(0, Math.floor((this.numLines - ys.length) * STACK_SPARE_ABOVE));
    const d = lineIndex - first;
    if (d >= 0 && d < ys.length) return { y: ys[d], divider: true, fade: 1, distance: 0, d };
    const above = d < 0;
    const distance = above ? -d : d - ys.length + 1;
    const fade = Math.max(0, 1 - distance / STACK_SPARE_FADE) ** 1.5;
    const gap = STACK_SPARE_GAP;
    const y = above ? ys[0] - distance * gap : ys[ys.length - 1] + distance * gap;
    return { y, divider: false, fade, distance, d };
  }

  private stackSlot(lineIndex: number): { y: number; divider: number; fade: number; glow: number; distance: number } {
    const here = this.stackLayout(this.stackYs, lineIndex);
    const d = here.d;
    let { y, fade, distance } = here;
    let divider = here.divider ? 1 : 0;
    // Partway through a hand-over, each line is between its old place and its new one
    const across = this.swapFrom.length > 0 ? this.swapTween.value : 1;
    if (across < 1) {
      const was = this.stackLayout(this.swapFrom, lineIndex);
      y = was.y + (y - was.y) * across;
      fade = was.fade + (fade - was.fade) * across;
      distance = was.distance + (distance - was.distance) * across;
      divider = (was.divider ? 1 : 0) + (divider - (was.divider ? 1 : 0)) * across;
    }
    // A ripple from an opening row reaches each line below it a little after the one before
    let ripple = 0;
    for (const kick of this.stackKicks) {
      const lag = (d - kick.row - 1) * STACK_RIPPLE_LAG;
      if (d <= kick.row || kick.age <= lag) continue;
      const u = kick.age - lag;
      ripple += kick.dir * Math.exp(-u * 4.5) * Math.sin(u * 13);
    }
    ripple *= STACK_RIPPLE * Math.max(this.height / 800, 0.5);
    if (this.stackDeal) y = this.stackDeal(d, y);
    return { y: y + ripple, divider, fade, glow: here.divider ? (this.stackGlow[d] ?? 0) : 0, distance };
  }

  /**
   * Slow drift along a stacked line: barely there on the dividers, which sit right
   * behind the text, and growing with distance on the spare lines above and below.
   */
  private stackDrift(lineIndex: number, amplitude: number, x: number): number {
    amplitude *= 1 - this.stackStraight;
    const t = this.time;
    return (
      amplitude *
      (0.6 * Math.sin(x * 0.0045 + t * 0.9 + lineIndex * 0.8) + 0.4 * Math.sin(x * 0.0019 - t * 0.55 + lineIndex * 1.9))
    );
  }

  /**
   * Position of a line at `along` pixels from the middle of the field, measured
   * in the field's unrotated coordinates relative to the canvas center.
   */
  pointOnLine(lineIndex: number, along: number): { x: number; y: number } {
    const restingY = this.restingY(lineIndex);
    const offset = lineOffset(
      {
        x: along + this.width / 2,
        baseY: restingY + this.height / 2,
        lineIndex,
        numLines: this.numLines,
        time: this.time,
        width: this.width,
        height: this.height,
        reaction: this.reaction,
      },
      this.weights,
    );
    return { x: along, y: restingY + offset };
  }

  /** Convert a point from field coordinates to canvas CSS pixels. */
  toScreen(point: { x: number; y: number }): ScreenPoint {
    const { angle, tilt } = this.pose;
    if (angle !== this.rotation.angle) this.rotation = { angle, cos: Math.cos(angle), sin: Math.sin(angle) };
    const { cos, sin } = this.rotation;
    const x = this.width / 2 + point.x * cos - point.y * sin;
    const y = this.height / 2 + point.x * sin + point.y * cos;
    if (tilt === 0) return { x, y, scale: 1 };
    const pivotY = this.height * (0.5 + this.pivot);
    const scale = 1 / (1 + (tilt * (pivotY - y)) / this.height);
    return {
      x: this.width / 2 + (x - this.width / 2) * scale,
      y: pivotY - (pivotY - y) * scale,
      scale,
    };
  }

  /** How far along a vertical line the top edge of the screen is. */
  farEnd(): number {
    const { tilt } = this.pose;
    if (tilt === 0) return -this.height / 2;
    const onScreen = 0.5 + this.pivot;
    return this.height * (this.pivot - onScreen / (1 - tilt * onScreen));
  }

  get tilt(): number {
    return this.pose.tilt;
  }

  private advancePose(dt: number): void {
    this.poseTween.advance(dt);
    const t = this.poseTween.value;
    const mix = (key: keyof Pose) => this.fromPose[key] + (this.toPose[key] - this.fromPose[key]) * t;
    const spacing = mix('spacing');
    // Ease where line 0 sits rather than `center` itself, so that every line travels
    // straight to its place even while the spacing changes
    const from = this.fromPose.center * this.fromPose.spacing;
    const to = this.toPose.center * this.toPose.spacing;
    this.pose = {
      angle: mix('angle'),
      spacing,
      center: t === 1 || spacing === 0 ? this.toPose.center : (from + (to - from) * t) / spacing,
      emphasis: mix('emphasis'),
      tilt: mix('tilt'),
    };
    if (t === 1 && this.poseDone) {
      this.poseDone(true);
      this.poseDone = null;
    }
  }

  private lineColor(lineIndex: number): { rgb: string; alpha: number } {
    const { emphasis } = this.pose;
    const centerDist = Math.abs(lineIndex - this.numLines / 2) / (this.numLines / 2);
    const evenAlpha = 0.3 * (1 - centerDist * 0.6);
    const { lane, distance } = this.nearestLane(lineIndex);
    const emphasized = this.laneShading[distance] ?? BACKGROUND_LINE_ALPHA;
    // The lines around a lane dim along with its center line
    const dimming = this.ripples.brightness(distance < this.laneShading.length ? lane : lineIndex);
    const alpha = (evenAlpha + (emphasized - evenAlpha) * emphasis) * dimming;
    let rgb = this.baseColor;
    const index = this.lanes.indexOf(lane);
    const tint = distance < this.laneShading.length ? this.palette?.lanes[index] : undefined;
    if (!tint) {
      const wash = this.palette?.wash;
      const color = distance < this.laneShading.length ? undefined : wash?.colors[index];
      if (!wash || !color) return { rgb: rgb.map(Math.round).join(', '), alpha };
      const washed = color.split(',').map(Number);
      rgb = rgb.map((channel, i) => channel + (washed[i] - channel) * wash.amount * emphasis);
      return { rgb: rgb.map(Math.round).join(', '), alpha: alpha * (1 + wash.lift * emphasis) };
    }
    const target = tint.split(',').map(Number);
    rgb = rgb.map((channel, i) => channel + (target[i] - channel) * emphasis);
    const brightness = 1 + (this.palette!.laneBrightness - 1) * emphasis;
    return { rgb: rgb.map(Math.round).join(', '), alpha: alpha * brightness };
  }

  private nearestLane(lineIndex: number): { lane: number; distance: number } {
    let nearest = { lane: lineIndex, distance: Infinity };
    for (const lane of this.lanes) {
      const distance = Math.abs(lineIndex - lane);
      if (distance < nearest.distance) nearest = { lane, distance };
    }
    return nearest;
  }

  /** 1 when a page that deals its lines out has them all in one place, falling to 0 as they spread. */
  private gatheredAmount(): number {
    if (!this.stackDeal || this.stackAmount() === 0) return 0;
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < this.numLines; i++) {
      const y = this.stackSlot(i).y;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    return 1 - Math.min(Math.max((high - low - 12) / (this.height * 0.2), 0), 1);
  }

  /** Pass `lights: false` to draw them later with `renderLights`, above other content. */
  render({ lights = true } = {}): void {
    const { ctx, width, height, pixelRatio } = this;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    this.drawHorizon();
    this.prepareLight();

    const ridge = this.ridgeAmount();
    const gather = this.gatheredAmount();
    for (let i = 0; i < this.numLines; i++) {
      const color = this.lineColor(i);
      const { rgb } = color;
      let { alpha } = color;
      let width = this.scaled(LINE_WIDTH + this.extraWidth(i)) * this.thickening(i);
      if (ridge > 0) {
        // Nearer ridges are brighter and thicker
        const depth = i / (this.numLines - 1);
        alpha += (ridgeAlpha(depth) - alpha) * ridge;
        width += (ridgeWidth(depth, height) - width) * ridge;
      }
      const stack = this.stackAmount();
      if (stack > 0) {
        const slot = this.stackSlot(i);
        const scale = Math.max(height / 800, 0.5);
        const b = slot.divider;
        // While a page holds its lines straight, the spare lines step out of the way so only the rules move
        const spare = slot.fade * (1 - this.stackStraight);
        alpha += (0.16 * spare * (1 - b) + (0.34 + 0.4 * slot.glow) * b - alpha) * stack;
        width += ((1.1 * (1 - b) + (1.4 + 0.7 * slot.glow) * b) * scale - width) * stack;
      }
      const reveal = this.fanned(i);
      alpha *= reveal;
      // The fill that hides lines behind a ridge is all or nothing. Forty faint fills
      // stacked still hide a line almost completely, so fading it out would keep the lines
      // hidden for most of a transition and then pop them in. The ridges flatten as it
      // goes, so nothing overlaps by the time it is switched off.
      // A page that gathers all its lines onto one spot lets go of the fill as it does: there, each fill
      // would wipe out the lines drawn before it. Every other hand-over keeps the fill as it always was.
      const release = Math.min(Math.max((stack - 0.15) / 0.55, 0), 1);
      const occlude = ridge > 0 && stack < 1 ? reveal * (1 - gather * release * release * (3 - 2 * release)) : 0;
      this.drawLine(i, rgb, alpha, width, undefined, occlude);
      // Drawn straight after its line so that the lines in front of it still cover it
      this.lightLine(width, alpha, i / (this.numLines - 1), ridge);
      if (!this.ripples.isShaking(i)) continue;
      // The eye sees a fast string as a blur between its two extremes
      for (const side of [-1, 1]) {
        this.drawLine(i, rgb, alpha * BLUR_ALPHA, width, (along) => side * this.ripples.shakeReach(i, along));
      }
    }

    if (lights) this.renderLights();
  }

  /** Where the cursor's light is this frame, in the lines' own (centred, rotated) coordinates, or null if it is off. */
  private light: { x: number; y: number; radius: number; amount: number; scale: number } | null = null;
  private sampleCount = 0;

  private prepareLight(): void {
    const c = this.cursor;
    if (c.amount < 0.01 || this.pose.tilt !== 0) {
      this.light = null;
      return;
    }
    const scale = Math.max(this.height / 800, 0.6);
    const { angle } = this.pose;
    const dx = c.shownX - this.width / 2;
    const dy = c.shownY - this.height / 2;
    this.light = {
      x: dx * Math.cos(angle) + dy * Math.sin(angle),
      y: -dx * Math.sin(angle) + dy * Math.cos(angle),
      radius: LIGHT_RADIUS * scale,
      amount: c.amount,
      scale,
    };
  }

  /**
   * A small area light at the cursor, for the line just drawn: it is drawn again, brighter, with
   * a stroke that fades out with distance from the cursor, so only the part of the line close
   * to it glows. Nothing is drawn between the lines, so there is no visible circle.
   */
  private lightLine(width: number, alpha: number, depth: number, ridge: number): void {
    const light = this.light;
    if (!light || alpha < 0.01) return;
    const { x, y } = this.samples;
    const count = this.sampleCount;
    const reach = light.radius * light.radius;
    let near = false;
    for (let i = 0; i < count; i++) {
      const dx = x[i] - light.x;
      const dy = y[i] - light.y;
      if (dx * dx + dy * dy < reach) {
        near = true;
        break;
      }
    }
    if (!near) return;
    const { ctx } = this;
    // Nearer ridges (higher line numbers) catch more of the light than the far ones; off the home page this is 1
    const terrain = 1 + ridge * (LIGHT_HOME * (0.3 + 0.7 * depth * depth) - 1);
    const strength = Math.min(Math.max(LIGHT_BASE - alpha * LIGHT_PER_ALPHA, LIGHT_MIN), 1) * terrain * light.amount;
    const gradient = (core: number) => {
      const g = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
      g.addColorStop(0, `rgba(${LIGHT_RGB}, ${core * strength})`);
      g.addColorStop(0.45, `rgba(${LIGHT_RGB}, ${core * strength * 0.4})`);
      g.addColorStop(1, `rgba(${LIGHT_RGB}, 0)`);
      return g;
    };
    this.enterField();
    if (ridge > 0.02) {
      this.strokeRelief(width, ridge, gradient);
      return;
    }
    let first = 0;
    let last = count - 1;
    while (first < last && x[first + 1] < light.x - light.radius) first++;
    while (last > first && x[last - 1] > light.x + light.radius) last--;
    ctx.beginPath();
    ctx.moveTo(x[first], y[first]);
    for (let i = first + 1; i <= last; i++) ctx.lineTo(x[i], y[i]);
    ctx.lineWidth = Math.max(width, light.scale) * 5;
    ctx.strokeStyle = gradient(LIGHT_HALO);
    ctx.stroke();
    ctx.lineWidth = Math.max(width, light.scale) * 1.5;
    ctx.strokeStyle = gradient(LIGHT_CORE);
    ctx.stroke();
  }

  private shade = new Float32Array(0);

  /**
   * The light on a line of hills. Each stretch of line is lit by how much it tilts toward the
   * light (which hangs above the cursor): the side of a wave that faces the cursor catches it,
   * the side that faces away stays dim, and crests close to the cursor shine. Stretches of
   * about the same brightness are drawn together, so a line takes a handful of strokes.
   */
  private strokeRelief(width: number, ridge: number, gradient: (core: number) => CanvasGradient): void {
    const light = this.light!;
    const { ctx } = this;
    const { x, y } = this.samples;
    const count = this.sampleCount;
    if (this.shade.length < count) this.shade = new Float32Array(count);
    const shade = this.shade;
    const height = LIGHT_HEIGHT * light.scale;
    const reach = light.radius * light.radius * 1.3;
    const span = 4;
    for (let i = 0; i < count; i++) {
      const dx = x[i] - light.x;
      const dy = y[i] - light.y;
      if (dx * dx + dy * dy > reach) {
        shade[i] = -1;
        continue;
      }
      const a = Math.max(i - span, 0);
      const b = Math.min(i + span, count - 1);
      const slope = (y[b] - y[a]) / Math.max(x[b] - x[a], 0.001);
      const toward = -dx;
      const flat = height / Math.hypot(toward, height);
      const tilted = (slope * toward + height) / (Math.hypot(toward, height) * Math.hypot(slope, 1));
      shade[i] = Math.min(Math.max(1 + LIGHT_RELIEF * ridge * (tilted - flat), 0), LIGHT_SHADE_MAX);
    }
    const lineWidth = Math.max(width, light.scale);
    for (let step = 1; step < LIGHT_STEPS; step++) {
      const level = (step / (LIGHT_STEPS - 1)) * LIGHT_SHADE_MAX;
      const low = level - LIGHT_SHADE_MAX / (LIGHT_STEPS - 1) / 2;
      const high = level + LIGHT_SHADE_MAX / (LIGHT_STEPS - 1) / 2;
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < count - 1; i++) {
        const value = shade[i];
        if (value < low || value >= high || shade[i + 1] < 0) continue;
        ctx.moveTo(x[i], y[i]);
        ctx.lineTo(x[i + 1], y[i + 1]);
        any = true;
      }
      if (!any) continue;
      ctx.lineWidth = lineWidth * 5;
      ctx.strokeStyle = gradient(LIGHT_HALO * level);
      ctx.stroke();
      ctx.lineWidth = lineWidth * 1.5;
      ctx.strokeStyle = gradient(LIGHT_CORE * level);
      ctx.stroke();
    }
  }

  private drawHorizon(): void {
    const { ctx, width, height } = this;
    const horizon = this.palette?.horizon;
    const alpha = (horizon?.alpha ?? 0) * this.pose.emphasis;
    if (!horizon || alpha === 0) return;
    this.overlayContext();
    ctx.save();
    // A circular gradient squashed into a wide ellipse centered on the top edge
    ctx.translate(width / 2, 0);
    ctx.scale(width * horizon.width, height * horizon.height);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, `rgba(${horizon.color}, ${alpha})`);
    glow.addColorStop(0.45, `rgba(${horizon.color}, ${alpha * 0.4})`);
    glow.addColorStop(1, `rgba(${horizon.color}, 0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(-1, 0, 2, 1);
    ctx.restore();
  }

  /** Draw the lit lines of any active ripples. */
  renderLights(): void {
    for (let i = 0; i < this.numLines; i++) {
      for (const light of this.ripples.lights(i)) {
        // Widen along with the lane so its light still covers it
        this.drawLine(i, light.color, Math.min(light.alpha, 1), this.scaled(light.width + this.extraWidth(i)));
      }
    }
  }

  private scaled(width: number): number {
    return width * (1 + (this.widthScale - 1) * this.pose.emphasis);
  }

  private thickening(lineIndex: number): number {
    const scale = this.palette?.laneWidth ?? 1;
    if (scale === 1 || this.nearestLane(lineIndex).distance >= this.laneShading.length) return 1;
    return 1 + (scale - 1) * this.pose.emphasis;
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

  /** Draw one line across the whole screen, including ripple displacement. */
  private drawLine(
    lineIndex: number,
    rgb: string,
    alpha: number,
    width: number,
    displace = this.disturbance(lineIndex),
    /** How much of the area under the line is filled in, hiding the lines behind it. */
    occlude = 0,
    /** Strokes with this instead of the plain color, such as a light that fades with distance. */
    paint?: CanvasGradient,
  ): void {
    const { ctx } = this;
    const { tilt } = this.pose;
    const count = this.sampleLine(lineIndex, displace);
    this.sampleCount = count;
    const { x, y, scale } = this.samples;

    if (tilt === 0) {
      this.enterField();
      if (occlude > 0) {
        ctx.beginPath();
        ctx.moveTo(x[0], y[0]);
        for (let i = 1; i < count; i++) ctx.lineTo(x[i], y[i]);
        const bottom = this.height / 2 + 2;
        ctx.lineTo(x[count - 1], bottom);
        ctx.lineTo(x[0], bottom);
        ctx.closePath();
        // Erased rather than painted over in the background color: forty part-strength fills of a color
        // drift off it through rounding and leave a tint, where erasing leaves nothing to drift
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = `rgba(0, 0, 0, ${occlude})`;
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.beginPath();
      ctx.moveTo(x[0], y[0]);
      for (let i = 1; i < count; i++) ctx.lineTo(x[i], y[i]);
      ctx.lineWidth = width;
      ctx.strokeStyle = paint ?? `rgba(${rgb}, ${alpha})`;
      ctx.stroke();
      return;
    }

    // A stroke has one width, so a line that thins with distance is filled as a ribbon
    this.overlayContext();
    ctx.beginPath();
    for (let i = 0; i < count; i++) ctx.lineTo(x[i] - (width / 2) * scale[i], y[i]);
    for (let i = count - 1; i >= 0; i--) ctx.lineTo(x[i] + (width / 2) * scale[i], y[i]);
    ctx.closePath();
    const fade = ctx.createLinearGradient(0, 0, 0, this.height * (0.5 + this.pivot));
    fade.addColorStop(0, `rgba(${rgb}, ${alpha * (1 - FAR_FADE * Math.min(tilt * 1.5, 1))})`);
    fade.addColorStop(1, `rgba(${rgb}, ${alpha})`);
    ctx.fillStyle = fade;
    ctx.fill();
  }

  /**
   * Fill `samples` with points along a line and return how many there are. In
   * perspective they are screen positions; flat, they are left in field
   * coordinates for the canvas to rotate.
   */
  private sampleLine(lineIndex: number, displace: ((along: number) => number) | null): number {
    const { x, y, scale } = this.samples;
    const { tilt } = this.pose;
    const half = this.halfLength();
    const from = Math.min(-half, this.farEnd());
    const restingY = this.restingY(lineIndex);
    // A straight line stays straight in perspective, so its two ends describe it
    const straight = this.weights.straight === 1 && !displace;
    const wave = {
      x: 0,
      baseY: restingY + this.height / 2,
      lineIndex,
      numLines: this.numLines,
      time: this.time,
      width: this.width,
      height: this.height,
      reaction: this.reaction,
    };
    const field = { x: 0, y: 0 };
    const fan = this.fanned(lineIndex);
    const stack = this.stackAmount();
    // The waves settle while the contact card is out
    const calm = (1 - stack) * (1 - CARD_CALM * this.pocket);
    // The lines nearest the card's slot move apart, in the shape of an eye
    const slot = this.pocketSlot;
    const fromSlot = restingY + this.height / 2 - slot.y;
    // How close this line runs to the middle of the card, for the zone the waves are stilled in
    const zoneRow =
      this.pocket > 0
        ? Math.exp(-(((restingY + this.height / 2 - slot.centerY) / (slot.halfHeight * ZONE_REACH_Y)) ** 2))
        : 0;
    const parting =
      this.pocket > 0 && Math.abs(fromSlot) < POCKET_REACH * 3
        ? this.pocket * POCKET_GAP * Math.max(this.height / 800, 0.5) * Math.exp(-((fromSlot / POCKET_REACH) ** 2)) * Math.tanh(fromSlot / 16)
        : 0;
    const drift =
      stack > 0
        ? stack * (STACK_DRIFT + STACK_DRIFT_SPREAD * this.stackSlot(lineIndex).distance) * Math.max(this.height / 800, 0.5)
        : 0;
    // Stacked lines only drift in long slow curves and short plucks, which need far fewer points
    const spacing = stack === 1 ? STACK_SAMPLE_STEP : SAMPLE_STEP;
    let count = 0;
    for (let along = from; ; ) {
      const clamped = Math.min(along, half);
      wave.x = clamped + this.width / 2;
      field.x = clamped;
      // pointOnLine leaves ripples out, so notes and rings stay steady
      const sway = drift === 0 ? 0 : this.stackDrift(lineIndex, drift, wave.x);
      let part = 0;
      if (parting !== 0) {
        const u = (wave.x - slot.x) / slot.halfWidth;
        if (u > -1 && u < 1) part = parting * (1 - u * u) ** 1.5;
      }
      let waves = calm;
      if (zoneRow > 0.001) {
        const u = (wave.x - slot.x) / (slot.halfWidth * ZONE_REACH_X);
        waves *= 1 - ZONE_CALM * this.pocket * zoneRow * Math.exp(-u * u);
      }
      // On a stacked page the waves are flattened away entirely, so don't work them out just to scale them to nothing
      const offset = waves === 0 ? 0 : lineOffset(wave, this.weights) * waves;
      field.y = fan * (restingY + offset + sway + part + (displace ? displace(clamped) : 0));
      if (tilt === 0) {
        x[count] = field.x;
        y[count] = field.y;
        count++;
        if (clamped === half) return count;
        along += straight ? half - from : spacing;
      } else {
        const point = this.toScreen(field);
        x[count] = point.x;
        y[count] = point.y;
        scale[count] = point.scale;
        count++;
        if (clamped === half) return count;
        // Evenly spaced on screen: the further away, the longer the step along the line
        const step = Math.min(Math.max(TILTED_SAMPLE_STEP / point.scale ** 2, SAMPLE_STEP), MAX_SAMPLE_STEP);
        along += straight ? half - from : step;
      }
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
