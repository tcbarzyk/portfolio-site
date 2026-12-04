import type { LineRenderer } from '../lines/LineRenderer';
import { beatToSeconds, notePower, pickColor, type Chart } from './chart';
import { byPower, EFFECTS, SIZE, VIEW } from './effectsConfig';
import { hitImpulse, holdGlow } from './hitEffects';
import { Judge, type Grade, type TimedNote } from './judge';
import { roundedPolygon } from './shapes';
import { SongPlayer } from './SongPlayer';
import { enterField, fieldLayout, HIT_ANCHOR, leaveField, type Field } from './transitions';
import './game.css';

const LANE_CODES = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const LANE_LABELS = ['D', 'F', 'J', 'K'];
const OVERLAY_FADE_SECONDS = 0.35;
const OFFSET_STEP_MS = 5;
const OFFSET_KEY = 'rhythm-offset-ms';

const GRADE_COLORS: Record<Grade, string> = {
  perfect: '#7ee7ff',
  good: '#f2f2f2',
  miss: '#ff6b6b',
};

export interface RhythmGameOptions {
  container: HTMLElement;
  lines: LineRenderer;
  /** Must be created during a user gesture. */
  context: AudioContext;
  chart: Chart;
  onExit: () => void;
}

export class RhythmGame {
  private readonly player: SongPlayer;
  private readonly root: HTMLDivElement;
  private readonly hud: Record<'score' | 'combo' | 'grade' | 'message' | 'offset', HTMLElement>;
  private readonly restartButton: HTMLButtonElement;
  private readonly abort = new AbortController();

  private buffer: AudioBuffer | null = null;
  private judge = new Judge([]);
  private playing = false;
  /** True once the intro has finished and the field is in place. */
  private ready = false;
  private overlayAlpha = 0;
  private field: Field = { lanes: [], spacing: 0, center: 0, laneGap: 0, unit: 1 };
  private frameId = 0;
  private lastTimestamp: number | null = null;
  private offsetMs = readOffset();
  private readonly held = new Set<number>();
  /** Lane each active mouse button or finger is pressing. */
  private readonly pointers = new Map<number, number>();
  private readonly flashes: { lane: number; color: string; power: number; age: number }[] = [];

  constructor(private readonly options: RhythmGameOptions) {
    this.player = new SongPlayer(options.context);
    this.root = document.createElement('div');
    this.root.className = 'game';
    this.root.innerHTML = `
      <button class="game-button game-exit" type="button">Exit (Esc)</button>
      <div class="game-stats">
        <div data-hud="score">0</div>
        <div data-hud="combo"></div>
      </div>
      <div class="game-grade" data-hud="grade"></div>
      <div class="game-center">
        <p data-hud="message" role="status">Loading…</p>
        <button class="game-button game-restart" type="button" hidden>Play again</button>
      </div>
      <div class="game-offset" data-hud="offset"></div>
    `;
    const find = (name: string) => this.root.querySelector<HTMLElement>(`[data-hud="${name}"]`)!;
    this.hud = {
      score: find('score'),
      combo: find('combo'),
      grade: find('grade'),
      message: find('message'),
      offset: find('offset'),
    };
    this.restartButton = this.root.querySelector<HTMLButtonElement>('.game-restart')!;
  }

  async start(): Promise<void> {
    const { container, lines } = this.options;
    const { signal } = this.abort;

    container.append(this.root);
    lines.stop();

    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('keyup', this.onKeyUp, { signal });
    window.addEventListener('resize', this.onResize, { signal });
    // Key releases are not delivered once the window loses focus
    window.addEventListener('blur', this.releaseAll, { signal });
    window.addEventListener('pointerup', this.onPointerUp, { signal });
    window.addEventListener('pointercancel', this.onPointerUp, { signal });
    document.addEventListener('visibilitychange', this.onVisibility, { signal });
    this.root.addEventListener('pointerdown', this.onPointerDown, { signal });
    this.root.querySelector('.game-exit')!.addEventListener('click', () => this.exit(), { signal });
    this.restartButton.addEventListener('click', () => this.begin(), { signal });

    this.showOffset();
    this.frameId = requestAnimationFrame(this.tick);

    // Load during the intro so the song is ready when the field is
    const loading = this.load();
    if (!(await enterField(lines, container)) || signal.aborted) return;
    this.applyField();
    this.ready = true;
    this.root.classList.add('ready');

    this.buffer = await loading;
    if (signal.aborted) return;
    if (this.buffer) this.begin();
    else this.hud.message.textContent = 'The song could not be loaded.';
  }

  async exit(): Promise<void> {
    const { container, lines, context, onExit } = this.options;
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    cancelAnimationFrame(this.frameId);
    this.player.stop();
    // Give the fade-out time to finish before releasing the audio device
    setTimeout(() => void context.close(), 500);
    this.root.remove();
    lines.ripples.clear();
    lines.start();
    await leaveField(lines, container);
    onExit();
  }

  private async load(): Promise<AudioBuffer | null> {
    try {
      await this.options.context.resume();
      return await this.player.load(this.options.chart.audio);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  private begin(): void {
    if (!this.buffer) return;
    const { chart } = this.options;
    const notes: TimedNote[] = chart.notes
      .map((note): TimedNote => {
        const time = beatToSeconds(chart, note.beat);
        const timed: TimedNote = { time, lane: note.lane, power: notePower(chart, note), grade: null };
        if (note.length) {
          const end = beatToSeconds(chart, note.beat + note.length);
          timed.hold = { end, state: 'waiting', heldUntil: time };
        }
        return timed;
      })
      .sort((a, b) => a.time - b.time);
    // Colors go in playing order, and notes that start together share one
    notes.forEach((note, i) => {
      const previous = notes[i - 1];
      note.color = previous?.time === note.time ? previous.color : pickColor(chart.colors, previous?.color);
    });
    this.judge = new Judge(notes);
    this.flashes.length = 0;
    this.options.lines.ripples.clear();
    this.playing = true;
    this.restartButton.hidden = true;
    this.restartButton.blur();
    this.hud.grade.textContent = '';
    this.updateStats();
    this.player.play(this.buffer);
  }

  private finish(): void {
    this.playing = false;
    this.player.stop();
    const { counts, maxCombo, meanError } = this.judge;
    const ms = Math.round(meanError * 1000);
    const holds = this.judge.notes.filter((note) => note.hold);
    const completed = holds.filter((note) => note.hold!.state === 'completed').length;
    this.hud.grade.textContent = '';
    this.hud.message.textContent =
      `Perfect ${counts.perfect} · Good ${counts.good} · Miss ${counts.miss}\n` +
      `Holds completed ${completed} of ${holds.length}\n` +
      `Best combo ${maxCombo}\n` +
      `Average timing ${Math.abs(ms)} ms ${ms < 0 ? 'early' : 'late'}`;
    this.restartButton.hidden = false;
  }

  /** Song position as judged and drawn, after the player's calibration. */
  private songTime(performanceTime: number): number {
    return this.player.timeAt(performanceTime) - this.offsetMs / 1000;
  }

  private press(lane: number, timestamp: number): void {
    this.held.add(lane);
    if (!this.playing) return;
    const hit = this.judge.press(lane, this.songTime(timestamp));
    if (!hit) return;
    this.react(hit.note, hit.grade);
    const timing = hit.grade === 'perfect' ? '' : hit.error < 0 ? ' · early' : ' · late';
    this.showGrade(hit.grade, hit.grade + timing);
    this.updateStats();
  }

  private release(lane: number, timestamp: number): void {
    this.held.delete(lane);
    if (!this.playing) return;
    const note = this.judge.release(lane, this.songTime(timestamp));
    if (!note) return;
    if (note.hold!.state === 'completed') {
      this.react(note, 'perfect');
    } else {
      this.dimLane(lane);
      this.showGrade('miss', 'released early');
    }
    this.updateStats();
  }

  private releaseAll = (): void => {
    const now = performance.now();
    for (const lane of [...this.held]) this.release(lane, now);
    this.pointers.clear();
  };

  /** Pluck the lane's line and flash its ring. */
  private react(note: TimedNote, grade: 'perfect' | 'good'): void {
    const { lines } = this.options;
    const { power = 1, color = this.options.chart.colors[0] } = note;
    const line = this.field.lanes[note.lane];
    const impulse = hitImpulse({ line, origin: this.hitAlong(), grade, power, color });
    if (impulse.pluck) {
      impulse.pluck.amplitude *= this.field.unit;
      impulse.pluck.reach *= this.field.unit;
    }
    lines.ripples.add(impulse);
    this.flashes.push({ lane: note.lane, color, power, age: 0 });
  }

  private dimLane(lane: number): void {
    const { dim, duration } = EFFECTS.miss;
    this.options.lines.ripples.dim(this.field.lanes[lane], dim, duration);
  }

  /** Keep exactly the lanes with a hold in progress lit. */
  private lightHolds(): void {
    const { lines, chart } = this.options;
    this.field.lanes.forEach((line, lane) => {
      const note = this.judge.notes.find((n) => n.lane === lane && n.hold?.state === 'holding');
      if (note) lines.ripples.hold(line, holdGlow(note.color ?? chart.colors[0]));
      else lines.ripples.release(line);
    });
  }

  private showGrade(grade: Grade, text: string): void {
    this.hud.grade.textContent = text;
    this.hud.grade.style.color = GRADE_COLORS[grade];
  }

  private updateStats(): void {
    this.hud.score.textContent = String(this.judge.score);
    this.hud.combo.textContent = this.judge.combo > 1 ? `${this.judge.combo} combo` : '';
  }

  private showOffset(): void {
    this.hud.offset.textContent = `Offset ${this.offsetMs} ms  ( [ and ] to adjust )`;
  }

  private adjustOffset(delta: number): void {
    this.offsetMs += delta;
    try {
      localStorage.setItem(OFFSET_KEY, String(this.offsetMs));
    } catch {
      // Storage can be unavailable; the offset still applies to this visit
    }
    this.showOffset();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape') return void this.exit();
    if (event.repeat) return;
    if (event.code === 'BracketLeft') return this.adjustOffset(-OFFSET_STEP_MS);
    if (event.code === 'BracketRight') return this.adjustOffset(OFFSET_STEP_MS);
    const lane = LANE_CODES.indexOf(event.code);
    if (lane === -1 || !this.ready) return;
    event.preventDefault();
    this.press(lane, event.timeStamp);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    const lane = LANE_CODES.indexOf(event.code);
    if (lane !== -1) this.release(lane, event.timeStamp);
  };

  /** Basic tap and click support: the nearest lane takes the press. */
  private onPointerDown = (event: PointerEvent): void => {
    if (!this.ready || (event.target as HTMLElement).closest('button')) return;
    const bounds = this.root.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const distances = this.field.lanes.map((_, lane) => Math.abs(this.target(lane).x - x));
    const lane = distances.indexOf(Math.min(...distances));
    this.pointers.set(event.pointerId, lane);
    this.press(lane, event.timeStamp);
  };

  private onPointerUp = (event: PointerEvent): void => {
    const lane = this.pointers.get(event.pointerId);
    if (lane === undefined) return;
    this.pointers.delete(event.pointerId);
    this.release(lane, event.timeStamp);
  };

  private onVisibility = (): void => {
    const { context } = this.options;
    // Suspending freezes the audio clock, so the notes pause along with the song
    void (document.hidden ? context.suspend() : context.resume());
  };

  private onResize = (): void => {
    if (!this.ready) return;
    const { lines } = this.options;
    const field = this.applyField();
    lines.setLanes(field.lanes);
    lines.widthScale = field.unit;
    // Effects are tied to line numbers, which may have just changed lanes
    lines.ripples.clear();
    void lines.animateTo({ spacing: field.spacing, center: field.center }, 0);
  };

  /** Work out lane positions and sizes for the current window. */
  private applyField(): Field {
    const { lines, container } = this.options;
    this.field = fieldLayout(lines.numLines, container.clientWidth, container.clientHeight);
    this.root.style.setProperty('--unit', String(this.field.unit));
    return this.field;
  }

  private hitAlong(): number {
    return this.options.container.clientHeight * HIT_ANCHOR;
  }

  private target(lane: number) {
    const { lines } = this.options;
    return lines.toScreen(lines.pointOnLine(this.field.lanes[lane], this.hitAlong()));
  }

  private tick = (timestamp: number): void => {
    const dt = this.lastTimestamp === null ? 0 : Math.min((timestamp - this.lastTimestamp) / 1000, 0.1);
    this.lastTimestamp = timestamp;

    const { lines, chart, container } = this.options;
    lines.update(dt);
    // Lights are drawn later so they show on top of hold tails
    lines.render({ lights: false });

    const time = this.playing ? this.songTime(performance.now()) : 0;
    if (this.playing) {
      const { missed, completed } = this.judge.update(time);
      if (missed.length > 0) this.showGrade('miss', 'miss');
      for (const note of missed) this.dimLane(note.lane);
      for (const note of completed) this.react(note, 'perfect');
      this.updateStats();
      this.lightHolds();
      const untilFirst = beatToSeconds(chart, chart.notes[0].beat) - time;
      this.hud.message.textContent = untilFirst > 0 ? 'Press D F J K as each note reaches its target\nKeep holding while a note has a tail' : '';
      if (time >= beatToSeconds(chart, chart.endBeat)) this.finish();
    }

    if (this.ready) {
      this.overlayAlpha = Math.min(this.overlayAlpha + dt / OVERLAY_FADE_SECONDS, 1);
      this.draw(time, dt, container.clientHeight);
    }
    this.frameId = requestAnimationFrame(this.tick);
  };

  private draw(time: number, dt: number, height: number): void {
    const { lines } = this.options;
    const ctx = lines.overlayContext();
    const { lanes, laneGap, unit } = this.field;
    const hitAlong = this.hitAlong();
    const approach = lines.tilt === 0 ? VIEW.approach.flat : VIEW.approach.tilted;
    const farEnd = lines.farEnd();
    const speed = (hitAlong - farEnd) / approach;
    const noteWidth = laneGap * SIZE.noteWidth;
    const noteDepth = SIZE.noteDepth * unit;
    const targetWidth = laneGap * SIZE.targetWidth;
    const targetDepth = SIZE.targetDepth * unit;
    const radius = SIZE.cornerRadius * unit;

    /** A rounded rectangle lying on a lane, so it takes on the field's perspective. */
    const slab = (lane: number, from: number, to: number, width: number) => {
      const corner = (along: number, side: number) => {
        const point = lines.pointOnLine(lanes[lane], along);
        return lines.toScreen({ x: point.x, y: point.y + (side * width) / 2 });
      };
      const corners = [corner(from, -1), corner(to, -1), corner(to, 1), corner(from, 1)];
      roundedPolygon(ctx, corners, radius * corners[0].scale);
    };
    const bar = (lane: number, along: number, width: number, depth: number) =>
      slab(lane, along - depth / 2, along + depth / 2, width);

    ctx.globalAlpha = this.overlayAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(17 * unit)}px 'IBM Plex Sans', sans-serif`;

    const notes = this.playing ? this.judge.notes : [];
    const alongAt = (noteTime: number) => hitAlong - (noteTime - time) * speed;
    const bottomEdge = height / 2 + targetDepth;

    // Tails go underneath the targets and note heads
    for (const note of notes) {
      const { hold, lane } = note;
      if (!hold || hold.state === 'completed') continue;
      if (note.time - time > approach) break;
      const holding = hold.state === 'holding';
      // A held tail drains into the target; a dropped one keeps what was left
      const from = holding ? time : hold.state === 'dropped' ? hold.heldUntil : note.time;
      const near = alongAt(from);
      const far = Math.max(alongAt(hold.end), farEnd - noteDepth);
      if (far > bottomEdge || near < far) continue;
      slab(lane, Math.min(near, bottomEdge), far, noteWidth * SIZE.tailWidth);
      ctx.fillStyle =
        note.grade === 'miss' || hold.state === 'dropped'
          ? 'rgba(255, 107, 107, 0.2)'
          : holding
            ? `rgba(${note.color}, 0.55)`
            : 'rgba(255, 255, 255, 0.28)';
      ctx.fill();
    }

    lines.renderLights();
    lines.overlayContext();

    lanes.forEach((_, lane) => {
      const { x, y } = this.target(lane);
      const held = this.held.has(lane);
      bar(lane, hitAlong, targetWidth, targetDepth);
      ctx.fillStyle = held ? '#3a3b40' : '#0b0c10';
      ctx.fill();
      ctx.lineWidth = 2 * unit;
      ctx.strokeStyle = held ? '#ffffff' : 'rgba(255, 255, 255, 0.45)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.fillText(LANE_LABELS[lane], x, y + unit);
    });

    for (const note of notes) {
      if (note.time - time > approach) break;
      const holding = note.hold?.state === 'holding';
      // Hit notes disappear, except a held head, which stays locked on the target
      if ((note.grade === 'perfect' || note.grade === 'good') && !holding) continue;
      const along = holding ? hitAlong : alongAt(note.time);
      if (along > bottomEdge) continue;
      bar(note.lane, along, noteWidth, noteDepth);
      ctx.fillStyle = note.grade === 'miss' ? 'rgba(255, 107, 107, 0.4)' : '#ffffff';
      ctx.fill();
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      flash.age += dt;
      const progress = flash.age / EFFECTS.ringFlash.duration;
      if (progress >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      const growth = progress * byPower(EFFECTS.ringFlash.growth, flash.power) * unit;
      ctx.globalAlpha = (1 - progress) * this.overlayAlpha;
      bar(flash.lane, hitAlong, targetWidth + growth * 2, targetDepth + growth * 2);
      ctx.lineWidth = EFFECTS.ringFlash.width * unit;
      ctx.strokeStyle = `rgb(${flash.color})`;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function readOffset(): number {
  try {
    return Number(localStorage.getItem(OFFSET_KEY)) || 0;
  } catch {
    return 0;
  }
}
