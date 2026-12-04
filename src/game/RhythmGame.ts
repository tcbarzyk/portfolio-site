import type { LineRenderer } from '../lines/LineRenderer';
import { beatToSeconds, type Chart } from './chart';
import { Judge, type Grade, type TimedNote } from './judge';
import { SongPlayer } from './SongPlayer';
import { enterField, fieldLayout, leaveField } from './transitions';
import './game.css';

const LANE_CODES = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const LANE_LABELS = ['D', 'F', 'J', 'K'];
/** Hit line position, as a fraction of the height below the center. */
const HIT_ANCHOR = 0.32;
/** How long a note is visible before it reaches the hit line. */
const APPROACH_SECONDS = 1.6;
const FLASH_SECONDS = 0.25;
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
  private lanes: number[] = [];
  private frameId = 0;
  private lastTimestamp: number | null = null;
  private offsetMs = readOffset();
  private readonly held = new Set<number>();
  private readonly flashes: { lane: number; grade: Grade; age: number }[] = [];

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
    window.addEventListener('blur', () => this.held.clear(), { signal });
    document.addEventListener('visibilitychange', this.onVisibility, { signal });
    this.root.addEventListener('pointerdown', this.onPointerDown, { signal });
    this.root.querySelector('.game-exit')!.addEventListener('click', () => this.exit(), { signal });
    this.restartButton.addEventListener('click', () => this.begin(), { signal });

    this.showOffset();
    this.frameId = requestAnimationFrame(this.tick);

    // Load during the intro so the song is ready when the field is
    const loading = this.load();
    if (!(await enterField(lines, container)) || signal.aborted) return;
    this.lanes = fieldLayout(lines.numLines, container.clientWidth).lanes;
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
      .map((note) => ({ time: beatToSeconds(chart, note.beat), lane: note.lane, grade: null }))
      .sort((a, b) => a.time - b.time);
    this.judge = new Judge(notes);
    this.flashes.length = 0;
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
    this.hud.grade.textContent = '';
    this.hud.message.textContent =
      `Perfect ${counts.perfect} · Good ${counts.good} · Miss ${counts.miss}\n` +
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
    this.flashes.push({ lane, grade: hit.grade, age: 0 });
    const timing = hit.grade === 'perfect' ? '' : hit.error < 0 ? ' · early' : ' · late';
    this.showGrade(hit.grade, hit.grade + timing);
    this.updateStats();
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
    this.held.delete(LANE_CODES.indexOf(event.code));
  };

  /** Basic tap and click support: the nearest lane takes the press. */
  private onPointerDown = (event: PointerEvent): void => {
    if (!this.ready || (event.target as HTMLElement).closest('button')) return;
    const bounds = this.root.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const distances = this.lanes.map((_, lane) => Math.abs(this.target(lane).x - x));
    const lane = distances.indexOf(Math.min(...distances));
    this.press(lane, event.timeStamp);
    setTimeout(() => this.held.delete(lane), 100);
  };

  private onVisibility = (): void => {
    const { context } = this.options;
    // Suspending freezes the audio clock, so the notes pause along with the song
    void (document.hidden ? context.suspend() : context.resume());
  };

  private onResize = (): void => {
    if (!this.ready) return;
    const { lines, container } = this.options;
    const field = fieldLayout(lines.numLines, container.clientWidth);
    this.lanes = field.lanes;
    lines.setLanes(field.lanes);
    void lines.animateTo({ spacing: field.spacing, center: field.center }, 0);
  };

  private hitAlong(): number {
    return this.options.container.clientHeight * HIT_ANCHOR;
  }

  private target(lane: number): { x: number; y: number } {
    const { lines } = this.options;
    return lines.toScreen(lines.pointOnLine(this.lanes[lane], this.hitAlong()));
  }

  private tick = (timestamp: number): void => {
    const dt = this.lastTimestamp === null ? 0 : Math.min((timestamp - this.lastTimestamp) / 1000, 0.1);
    this.lastTimestamp = timestamp;

    const { lines, chart, container } = this.options;
    lines.update(dt);
    lines.render();

    const time = this.playing ? this.songTime(performance.now()) : 0;
    if (this.playing) {
      if (this.judge.expire(time).length > 0) {
        this.showGrade('miss', 'miss');
        this.updateStats();
      }
      const untilFirst = beatToSeconds(chart, 8) - time;
      this.hud.message.textContent = untilFirst > 0 ? 'Press D F J K as each note reaches its ring' : '';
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
    const hitAlong = this.hitAlong();
    const speed = (hitAlong + height / 2) / APPROACH_SECONDS;

    ctx.globalAlpha = this.overlayAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "500 13px 'IBM Plex Sans', sans-serif";
    this.lanes.forEach((_, lane) => {
      const { x, y } = this.target(lane);
      const held = this.held.has(lane);
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fillStyle = held ? 'rgba(255, 255, 255, 0.25)' : 'rgba(11, 12, 16, 0.8)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = held ? '#ffffff' : 'rgba(255, 255, 255, 0.45)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.fillText(LANE_LABELS[lane], x, y + 1);
    });

    if (this.playing) {
      for (const note of this.judge.notes) {
        if (note.grade === 'perfect' || note.grade === 'good') continue;
        const until = note.time - time;
        if (until > APPROACH_SECONDS) break;
        const along = hitAlong - until * speed;
        if (along > height / 2 + 20) continue;
        const { x, y } = lines.toScreen(lines.pointOnLine(this.lanes[note.lane], along));
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fillStyle = note.grade === 'miss' ? 'rgba(255, 107, 107, 0.4)' : '#ffffff';
        ctx.fill();
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      flash.age += dt;
      const progress = flash.age / FLASH_SECONDS;
      if (progress >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      const { x, y } = this.target(flash.lane);
      ctx.globalAlpha = (1 - progress) * this.overlayAlpha;
      ctx.beginPath();
      ctx.arc(x, y, 18 + progress * 22, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = GRADE_COLORS[flash.grade];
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
