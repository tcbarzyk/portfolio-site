import type { LineRenderer } from '../lines/LineRenderer';
import { AutoPlayer } from './AutoPlayer';
import { beatToSeconds, notePower, tempoMap, type Chart, type Theme } from './chart';
import { ComboNumeral } from './ComboNumeral';
import { byPower, COLOR, EFFECTS, HOLD, KIAI, LANE_SHADING, MEASURE, MODIFIERS, NUMERALS, PAUSE, REST, RESULTS, SCORE, SIZE, TEXT, VIEW } from './effectsConfig';
import { hitImpulse, holdGlow } from './hitEffects';
import { HitBursts, PadSpring } from './HitBursts';
import { HoldEffects, traceRibbon, type HoldView } from './HoldEffects';
import { InputLog } from './inputLog';
import { keyNames, loadKeys } from './keys';
import { HIT_WINDOWS, Judge, type Grade, type TimedNote } from './judge';
import { flags, loadMods, modded, multiplier, songRate, tags } from './mods';
import { OptionsScreen } from './OptionsScreen';
import { blend, subdued } from './palette';
import { PauseOverlay } from './PauseOverlay';
import { findRests, RestTimer, timerAt, type Rest } from './rest';
import { summarize, type Results } from './results';
import { ResultsScreen, type ResultsOptions } from './ResultsScreen';
import { raisedPolygon, roundedPolygon, shade } from './shapes';
import { ScoreCounter } from './ScoreCounter';
import { ScoreStreaks } from './ScoreStreaks';
import { SCORING } from './scoring';
import { saveScore } from './scores';
import { loadSettings, MUSIC_LEVEL, VOLUME_STEPS } from './settings';
import { sfx } from './sfx';
import { LEAD_IN_SECONDS, SongPlayer } from './SongPlayer';
import { comfortable } from './timing';
import { enterField, fieldLayout, gutter, HIT_ANCHOR, leaveField, reopenField, type Field } from './transitions';
import './game.css';

/** What each pad does while paused. */
const PAUSE_ACTIONS = ['songs', 'options', 'retry', 'resume'] as const;
const OVERLAY_FADE_SECONDS = 0.35;

/** Perfect hits take a pale version of the song's color instead. */
const GRADE_COLORS: Record<Exclude<Grade, 'perfect'>, string> = {
  good: '#a5aab6',
  miss: '#ff6b6b',
};
/** Shortest streak whose loss is worth its own sound. */
const SFX_BREAK_FROM = 10;
/** How far toward white the song's color is taken for a perfect hit. */
const PERFECT_TINT = 0.5;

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
  private readonly hud: Record<'score' | 'progress' | 'grade' | 'message', HTMLElement>;
  private readonly exitButton: HTMLButtonElement;
  private readonly abort = new AbortController();

  private buffer: AudioBuffer | null = null;
  private judge = new Judge([]);
  private playing = false;
  /** `outro` runs from the last note to the results; `reopening` from retry back to play. */
  private phase: 'play' | 'paused' | 'options' | 'outro' | 'results' | 'reopening' = 'play';
  private optionsScreen: OptionsScreen | null = null;
  private settings = loadSettings();
  private keys = loadKeys();
  /** The pause choice waiting to be picked a second time, as it would throw the run away. */
  private confirming: 'songs' | 'retry' | null = null;
  private readonly pause = new PauseOverlay();
  /** Song position where the last pause stopped. */
  private pausedAt = 0;
  /** The high points as stretches of song seconds. */
  private highPoints: [number, number][] = [];
  /** Whether the song is in one, and how far its extra light has come up, 0 to 1. */
  private high = false;
  private highLight = 0;
  private rests: Rest[] = [];
  private readonly restTimer = new RestTimer();
  /** Song seconds at which measures begin. */
  private bars: number[] = [];
  /** The mark of a new measure, from 1 as it begins down to 0. */
  private barFlash = 0;
  /** The colors outside the high points. */
  private readonly calm: Theme;
  /** The last number of the count back in that was sounded. */
  private counted = 0;
  /** Where the count back in lands, in song seconds, while it is running. */
  private countTo: number | null = null;
  /** Seconds between its numbers. */
  private countPace = 1;
  /** Lanes whose keys are physically down, whatever the game makes of them. */
  private readonly keysDown = new Set<number>();
  /** 0 with the playing field in place, 1 once its pads have sunk away. */
  private cleared = 0;
  private clearing = false;
  private results: ResultsScreen | null = null;
  private pending: { results: Results; remark: ResultsOptions['remark']; failed: boolean } | null = null;
  /** Changes whenever an outro is abandoned, so its remaining steps are dropped. */
  private outroRun = 0;
  /** True once the intro has finished and the field is in place. */
  private ready = false;
  private overlayAlpha = 0;
  /** The container's size. Reading it from the page every frame would force layout. */
  private size = { width: 0, height: 0 };
  private field: Field = { lanes: [], spacing: 0, center: 0, laneGap: 0, unit: 1 };
  private frameId = 0;
  private lastTimestamp: number | null = null;
  private readonly held = new Set<number>();
  /** Lane each active mouse button or finger is pressing. */
  private readonly pointers = new Map<number, number>();
  private readonly bursts = new HitBursts();
  private readonly holds = new HoldEffects();
  private readonly combo = new ComboNumeral();
  private readonly score: ScoreCounter;
  /** The flow level last shown. */
  private flowLevel = 1;
  private readonly scoreBox: HTMLElement;
  private readonly streaks = new ScoreStreaks();
  /** Where streaks land, or null when there's no room for the score beside the lanes. */
  private scoreAnchor: { x: number; y: number } | null = null;
  private readonly pads = this.keys.map(() => new PadSpring());
  /** While true the game plays itself and ignores the player's lane input. */
  private readonly auto: boolean;
  private readonly mods = loadMods();
  /** The chart is the one the mods make of the song. */
  private readonly options: RhythmGameOptions;
  private readonly autoPlayer = new AutoPlayer();
  private readonly inputs = new InputLog();

  constructor(options: RhythmGameOptions) {
    this.options = { ...options, chart: modded(options.chart, this.mods) };
    this.auto = this.mods.has('auto');
    this.player = new SongPlayer(options.context, songRate(this.mods));
    const { theme, kiai } = this.options.chart;
    this.calm = kiai?.length ? subdued(theme, KIAI.calm) : theme;
    this.root = document.createElement('div');
    this.root.className = 'game';
    this.root.innerHTML = `
      <button class="game-exit" type="button">[esc] back</button>
      <button class="game-skip" type="button" hidden></button>
      <div class="game-sections" aria-hidden="true"></div>
      <div class="game-progress" data-hud="progress"></div>
      <div class="game-score">
        <div class="score-body">
          <div class="score-label">Score</div>
          <div class="score-value" data-hud="score"></div>
          <div class="score-flow" aria-hidden="true"><span class="score-level"></span><i><b></b></i></div>
        </div>
      </div>
      <div class="game-grade" data-hud="grade"></div>
      <div class="game-center">
        <p data-hud="message" role="status">Loading…</p>
      </div>
    `;
    const find = (name: string) => this.root.querySelector<HTMLElement>(`[data-hud="${name}"]`)!;
    this.hud = {
      score: find('score'),
      progress: find('progress'),
      grade: find('grade'),
      message: find('message'),
    };
    this.scoreBox = this.root.querySelector<HTMLElement>('.game-score')!;
    this.score = new ScoreCounter(this.hud.score, this.root.querySelector<HTMLElement>('.score-body')!);
    this.exitButton = this.root.querySelector<HTMLButtonElement>('.game-exit')!;
  }

  async start(): Promise<void> {
    const { container, lines } = this.options;
    const { signal } = this.abort;

    this.root.style.setProperty('--accent', this.options.chart.theme.accent);
    container.append(this.root);
    lines.stop();

    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('keyup', this.onKeyUp, { signal });
    window.addEventListener('resize', this.onResize, { signal });
    // Key releases are not delivered once the window loses focus
    window.addEventListener('blur', this.onBlur, { signal });
    this.root.querySelector<HTMLButtonElement>('.game-skip')!.addEventListener(
      'click',
      (event) => {
        (event.currentTarget as HTMLButtonElement).blur();
        this.skipRest();
      },
      { signal },
    );
    window.addEventListener('focus', () => this.inputs.note('window focused', true), { signal });
    document.addEventListener('visibilitychange', () => this.inputs.note(`page ${document.visibilityState}`, true), { signal });
    window.addEventListener('pointerup', this.onPointerUp, { signal });
    window.addEventListener('pointercancel', this.onPointerUp, { signal });
    this.root.addEventListener('pointerdown', this.onPointerDown, { signal });
    this.exitButton.addEventListener(
      'click',
      () => {
        this.exitButton.blur();
        if (this.canPause()) this.pauseGame();
        else void this.exit();
      },
      { signal },
    );

    this.applySettings();
    this.frameId = requestAnimationFrame(this.tick);

    // Load during the intro so the song is ready when the field is
    const loading = this.load();
    if (!(await enterField(lines, container, this.calm)) || signal.aborted) return;
    this.applyField();
    this.placeScore();
    this.ready = true;
    this.root.classList.add('ready');

    this.buffer = await loading;
    if (signal.aborted) return;
    if (this.buffer) this.begin();
    else this.hud.message.textContent = 'The song could not be loaded.';
  }

  async exit(): Promise<void> {
    const { lines, context, onExit } = this.options;
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    this.results?.remove();
    this.optionsScreen?.remove();
    cancelAnimationFrame(this.frameId);
    this.player.stop();
    // Give the fade-out time to finish before releasing the audio device
    setTimeout(() => void context.close(), 500);
    this.root.remove();
    lines.ripples.clear();
    lines.start();
    await leaveField(lines);
    onExit();
  }

  private async load(): Promise<AudioBuffer | null> {
    try {
      await this.options.context.resume();
      // The canvas can't ask for a font by drawing with it in time for the first number
      for (const weight of [NUMERALS.weight, ...TEXT.combo.weights]) void document.fonts.load(`${weight} 100px Oxanium`);
      return await this.player.load(this.options.chart.audio);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  private begin(): void {
    if (!this.buffer) return;
    const { chart } = this.options;
    this.highPoints = (chart.kiai ?? []).map(([from, to]) => [beatToSeconds(chart, from), beatToSeconds(chart, to)]);
    /** What a hit at this time counts for in the flow. */
    const weight = (at: number) => (this.highPoints.some(([from, to]) => at >= from && at < to) ? SCORING.highWeight : 1);
    const notes: TimedNote[] = chart.notes
      .map((note): TimedNote => {
        const time = beatToSeconds(chart, note.beat);
        const timed: TimedNote = { time, lane: note.lane, power: notePower(chart, note), weight: weight(time), grade: null };
        if (note.length) {
          const end = beatToSeconds(chart, note.beat + note.length);
          timed.hold = { end, weight: weight(end), pulse: this.pulseInterval(note.beat), state: 'waiting', heldUntil: time };
        }
        return timed;
      })
      .sort((a, b) => a.time - b.time);
    this.judge = new Judge(notes, multiplier(this.mods));
    this.rests = findRests(
      notes,
      chart.breaks?.map(([from, to]): [number, number] => [beatToSeconds(chart, from), beatToSeconds(chart, to)]),
    );
    // Holds tick the score up in small steps; only a good part of a note's worth is rolled
    this.score.rollFrom = (SCORING.accuracy / Math.max(notes.length, 1)) * 0.25;
    this.flowLevel = 1;
    this.high = false;
    this.markHighPoints();
    this.bars = tempoMap(chart).barTimes(beatToSeconds(chart, chart.endBeat), chart.beatsPerBar, MEASURE.minGap);
    this.bursts.clear();
    this.holds.clear();
    this.combo.reset();
    this.streaks.clear();
    this.resetAuto();
    this.inputs.clear();
    this.hud.progress.style.transform = 'scaleX(0)';
    this.options.lines.ripples.clear();
    this.playing = true;
    this.phase = 'play';
    this.confirming = null;
    this.countTo = null;
    this.counted = 0;
    this.pausedAt = 0;
    this.pause.reset();
    this.root.classList.remove('paused');
    this.exitButton.textContent = '[esc] pause';
    this.clearGrade();
    this.updateStats();
    // A song that opens on a note waits long enough for it to travel the whole field
    const lead = notes.length > 0 ? this.approach() + LEAD_IN_SECONDS - notes[0].time : 0;
    this.player.play(this.buffer, -Math.max(lead, LEAD_IN_SECONDS));
    // Focus may have gone while the song was loading
    if (!document.hasFocus()) this.pauseGame();
  }

  /** Seconds a note takes to cross the field. */
  private approach(): number {
    return (this.options.lines.tilt === 0 ? VIEW.approach.flat : VIEW.approach.tilted) / this.settings.speed;
  }

  private canPause(): boolean {
    return this.playing && this.phase === 'play';
  }

  /** Stop the song where it is. */
  private pauseGame(): void {
    if (!this.canPause()) return;
    const now = this.songTime(performance.now());
    // Pausing again during the count back in keeps the original stopping point
    this.pausedAt = this.countTo === null ? now : Math.max(now, this.pausedAt);
    this.countTo = null;
    this.confirming = null;
    this.phase = 'paused';
    this.player.stop();
    sfx.play('pause');
    this.judge.suspend(this.pausedAt);
    if (!this.auto) this.held.clear();
    this.pointers.clear();
    this.bursts.clear();
    this.streaks.clear();
    this.options.lines.ripples.clear();
    this.clearGrade();
    this.updateStats();
    this.hud.message.textContent = '';
    this.root.classList.add('paused');
  }

  /** Back the song up a little and count back in on its beat. */
  private resumeGame(): void {
    if (this.phase !== 'paused' || !this.buffer) return;
    const tempo = tempoMap(this.options.chart);
    const reached = tempo.beatAt(this.pausedAt);
    const { min, max } = PAUSE.countPace;
    const bpm = tempo.dominantBpm(this.pausedAt - PAUSE.tempoWindow, this.pausedAt);
    this.countPace = comfortable(60 / bpm, min, max);
    // Lands on a beat of whatever tempo the song stopped in
    const beat = 60 / tempo.bpmAt(reached);
    this.countTo = tempo.secondsAt(tempo.gridBeat(reached, comfortable(beat, min, max) / beat));
    this.counted = 0;
    this.phase = 'play';
    this.root.classList.remove('paused');
    const from = this.countTo - PAUSE.rewindBeats * this.countPace;
    this.player.play(this.buffer, from + this.settings.offsetMs / 1000);
    // Keys already down pick their holds straight back up
    const down = this.auto ? this.keys.map((_, lane) => lane) : [...this.keysDown];
    for (const lane of down) {
      if (this.judge.regrab(lane)) this.held.add(lane);
    }
  }

  private applySettings(): void {
    this.settings = loadSettings();
    this.keys = loadKeys();
    this.player.volume = (this.settings.volume / VOLUME_STEPS) * MUSIC_LEVEL;
  }

  /** Sink the pads and hand the screen to the settings, keeping the paused song as it is. */
  private openOptions(): void {
    const { container, lines, chart } = this.options;
    this.phase = 'options';
    this.clearing = true;
    this.root.classList.add('cleared');
    this.optionsScreen = new OptionsScreen({
      container: this.root,
      lines,
      accent: chart.theme.accent,
      onClose: () => void this.closeOptions(),
    });
  }

  private async closeOptions(): Promise<void> {
    this.optionsScreen = null;
    this.applySettings();
    // The lanes may have new keys, and releases went unmatched meanwhile
    this.keysDown.clear();
    this.phase = 'reopening';
    if (await this.restoreField()) this.phase = 'paused';
  }

  /** Fan the gathered lines back into the field. False if the game was left meanwhile. */
  private async restoreField(): Promise<boolean> {
    await reopenField(this.options.lines, this.field);
    if (this.abort.signal.aborted) return false;
    // A resize can cut the animation short, so settle on the finished field
    this.settleField();
    this.clearing = false;
    this.cleared = 0;
    this.overlayAlpha = 0;
    this.root.classList.remove('cleared');
    return true;
  }

  private choose(action: (typeof PAUSE_ACTIONS)[number]): void {
    if ((action === 'songs' || action === 'retry') && this.confirming !== action) {
      this.confirming = action;
      return sfx.play('move');
    }
    this.confirming = null;
    sfx.play(action === 'songs' ? 'back' : 'confirm');
    if (action === 'resume') this.resumeGame();
    else if (action === 'retry') this.begin();
    else if (action === 'options') this.openOptions();
    else if (action === 'songs') void this.exit();
  }

  /** End the run, `failed` if a miss cut it short. */
  private finish(failed = false): void {
    this.playing = false;
    this.player.stop();
    this.resetAuto();
    this.held.clear();
    this.pointers.clear();
    this.clearGrade();
    this.score.set(this.judge.score);
    this.score.surge(null, 1);
    if (!failed) this.hud.progress.style.transform = 'scaleX(1)';
    this.hud.message.textContent = '';

    const results = summarize(this.judge);
    // A run cut short earns the lowest rank, however well it went until then
    if (failed) results.rank = 'D';
    const marks = [results.award === 'all perfect' ? 'AP' : results.award ? 'FC' : '', tags(this.mods)].filter(Boolean).join(' ');
    const record = !failed && !this.auto && saveScore(this.options.chart.id, results.score, marks);
    const remark = failed ? 'failed, not saved' : this.auto ? 'auto, not saved' : record ? 'new best' : null;
    this.pending = { results, remark, failed };
    this.phase = 'outro';
    void this.playOutro(++this.outroRun);
  }

  /** Let the last hit ring, sink the pads, gather the lines, then print the results. */
  private async playOutro(run: number): Promise<void> {
    const current = () => run === this.outroRun && !this.abort.signal.aborted;
    const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));
    await wait(RESULTS.linger);
    if (!current()) return;
    this.clearStage();
    await wait(RESULTS.clear);
    if (!current()) return;
    await this.gatherLines(RESULTS.gather);
    if (current()) this.showResults();
  }

  private clearStage(): void {
    this.clearing = true;
    this.root.classList.add('cleared');
    this.combo.reset();
    this.streaks.clear();
  }

  private gatherLines(duration: number): Promise<boolean> {
    const { lines } = this.options;
    lines.ripples.clear();
    return lines.animateTo(gutter(lines.numLines, this.size.width).pose, duration);
  }

  /** Jump past whatever is left of the outro. */
  private skipOutro(): void {
    // The first moment after the song is left alone, as players are often still pressing
    if (!this.clearing) return;
    this.outroRun++;
    this.cleared = 1;
    void this.gatherLines(0);
    this.showResults();
    this.results!.skip();
  }

  private showResults(): void {
    const { chart, lines } = this.options;
    this.phase = 'results';
    this.results = new ResultsScreen(this.root, {
      id: chart.id,
      flags: flags(this.mods),
      title: chart.title,
      ...this.pending!,
      onRetry: () => void this.retry(),
      onSongs: () => void this.exit(),
    });
    this.placeResults();
    this.results.print();
  }

  private placeResults(): void {
    const { right } = gutter(this.options.lines.numLines, this.size.width);
    this.root.style.setProperty('--gutter', `${right}px`);
  }

  private async retry(): Promise<void> {
    if (this.phase !== 'results') return;
    this.phase = 'reopening';
    this.results?.remove();
    this.results = null;
    if (await this.restoreField()) this.begin();
  }

  private settleField(): void {
    const { lines } = this.options;
    const { spacing, center } = this.field;
    void lines.animateTo({ spacing, center, emphasis: 1, tilt: Math.min(VIEW.tilt, 1) }, 0);
  }

  /** Song position as judged and drawn, after the player's calibration. */
  /** Where skipping the rest under way would land, or null if there isn't enough of one to skip. */
  private skipTarget(): number | null {
    if (!this.canPause() || this.countTo !== null) return null;
    const time = this.songTime(performance.now());
    const timer = timerAt(this.rests, time, this.approach(), songRate(this.mods));
    // Not worth offering for the last moment of a rest
    return timer && timer.until - time > REST.skip + 0.5 ? timer.until - REST.skip : null;
  }

  private skipRest(): void {
    const to = this.skipTarget();
    if (to === null || !this.buffer) return;
    sfx.play('confirm');
    this.player.play(this.buffer, to + this.settings.offsetMs / 1000);
  }

  /** Space skips, unless a lane has been given that key. */
  private skipKey(): 'Space' | 'Enter' {
    return this.laneOf('Space') === -1 ? 'Space' : 'Enter';
  }

  private showSkip(): void {
    const button = this.root.querySelector<HTMLButtonElement>('.game-skip')!;
    const offered = this.skipTarget() !== null;
    button.hidden = !offered;
    const label = `[${this.skipKey().toLowerCase()}] skip`;
    if (offered && button.textContent !== label) button.textContent = label;
  }

  private songTime(performanceTime: number): number {
    return this.player.timeAt(performanceTime) - this.settings.offsetMs / 1000;
  }

  private press(lane: number, timestamp: number): void {
    if (!this.auto) this.strike(lane, this.songTime(timestamp));
  }

  /** Put a pad down and judge it against the song position `time`. */
  private strike(lane: number, time: number): void {
    this.held.add(lane);
    this.pads[lane].strike();
    if (!this.playing || this.judge.regrab(lane)) return;
    const before = this.judge.score;
    const hit = this.judge.press(lane, time);
    this.inputs.note(`lane ${lane}: ${hit ? `${hit.grade} ${Math.round(hit.error * 1000)}ms` : 'no note in reach'}`);
    if (!hit) return;
    this.react(hit.note, hit.grade, this.judge.score - before);
    sfx.play(hit.grade);
    const timing = hit.grade === 'perfect' ? '' : hit.error < 0 ? ' · early' : ' · late';
    this.showGrade(hit.grade, hit.grade + timing);
    this.updateStats();
  }

  private release(lane: number, timestamp: number): void {
    if (this.auto) return;
    this.held.delete(lane);
    if (!this.playing || this.phase === 'paused') return;
    const note = this.judge.release(lane, this.songTime(timestamp));
    if (!note) return;
    if (note.hold!.state === 'completed') {
      this.finishHold(note);
    } else {
      this.inputs.miss(`lane ${lane}: hold released early`);
      this.dimLane(lane);
      sfx.play('miss');
      this.showGrade('miss', 'released early');
    }
    this.updateStats();
    if (note.hold!.state === 'dropped' && this.mods.has('suddenDeath')) this.finish(true);
  }

  /** Put the record of this run's input on the clipboard, and in the console. */
  private async copyInputLog(): Promise<void> {
    const report = this.inputs.report();
    console.info(report);
    const copied = await navigator.clipboard.writeText(report).then(
      () => true,
      () => false,
    );
    this.showGrade('good', copied ? 'input log copied' : 'input log is in the console');
  }

  /**
   * Losing focus pauses the song. Key releases are not delivered to a window without focus
   * either, so let go of everything: pausing first, so that holds are kept for the resume.
   */
  private onBlur = (): void => {
    this.inputs.note('window lost focus', true);
    this.pauseGame();
    this.keysDown.clear();
    this.releaseAll();
  };

  private releaseAll = (): void => {
    // The auto player manages its own pads
    if (this.auto) return;
    const now = performance.now();
    for (const lane of [...this.held]) this.release(lane, now);
    this.pointers.clear();
  };

  /** Forget the auto player's presses between runs of the song. */
  private resetAuto(): void {
    this.autoPlayer.clear();
    if (this.auto) this.held.clear();
  }

  /** Pluck the lane's line and burst the note over its pad. */
  private react(note: TimedNote, grade: 'perfect' | 'good', points = 0): void {
    const { lines } = this.options;
    const { power = 1 } = note;
    const color = this.laneColor(note.lane);
    const line = this.field.lanes[note.lane];
    const impulse = hitImpulse({ line, origin: this.hitAlong(), grade, power, color });
    if (impulse.pluck) {
      impulse.pluck.amplitude *= this.field.unit;
      impulse.pluck.reach *= this.field.unit;
    }
    lines.ripples.add(impulse);
    this.bursts.add(note.lane, color, power, grade);

    const strength = (grade === 'perfect' ? 1 : SCORE.goodStrength) * (0.5 + 0.5 * power);
    if (SCORE.streak.enabled && this.scoreAnchor) this.streaks.add(note.lane, color, strength, points);
    else this.score.pop(color, strength);
  }

  /** A completed hold pays off with a full-strength hit. */
  private finishHold(note: TimedNote): void {
    this.react({ ...note, power: HOLD.finishPower }, 'perfect');
    sfx.play('holdEnd');
  }

  /** A pulse has run down a held tail into its pad: flash the lane and bounce the pad. */
  private pulseHold(note: TimedNote): void {
    const { lines } = this.options;
    const impulse = hitImpulse({
      line: this.field.lanes[note.lane],
      origin: this.hitAlong(),
      grade: 'good',
      power: HOLD.tickPower,
      color: this.laneColor(note.lane),
    });
    // The lane is already ringing, and a separate pluck would break up its swing
    delete impulse.pluck;
    lines.ripples.add(impulse);
    this.pads[note.lane].bounce(HOLD.padBounce);
  }

  /** Seconds between the pulses of a hold starting on this beat. */
  private pulseInterval(beat: number): number {
    const interval = 60 / tempoMap(this.options.chart).bpmAt(beat) / HOLD.pulsesPerBeat;
    return comfortable(interval, HOLD.pulsePace.min, HOLD.pulsePace.max);
  }

  /** The number showing in the count back in, which is out of range at its edges. */
  private countAt(time: number): number {
    return Math.ceil((this.countTo! - time) / this.countPace);
  }

  /** A lane's color, which comes up to full for the high points. */
  private laneColor(lane: number): string {
    return blend(this.calm.lanes[lane], this.options.chart.theme.lanes[lane], this.highLight);
  }

  /** How strongly the high-point effects show, as their light comes and goes. */
  private get surge(): number {
    return this.highLight * KIAI.strength;
  }

  private dimLane(lane: number): void {
    const { dim, duration } = EFFECTS.miss;
    this.options.lines.ripples.dim(this.field.lanes[lane], dim, duration);
  }

  /** Keep exactly the lanes with a hold in progress lit. */
  private lightHolds(): void {
    const { lines } = this.options;
    const time = this.songTime(performance.now());
    const near = this.judge.near(time, HIT_WINDOWS.good);
    this.field.lanes.forEach((line, lane) => {
      const note = near.find((n) => n.lane === lane && n.hold?.state === 'holding' && !n.hold.resume);
      if (!note) return lines.ripples.release(line);
      lines.ripples.hold(line, holdGlow(this.laneColor(lane)));
      const { amplitude, frequency, span, neighbors, falloff, kick } = HOLD.shake;
      const strength = this.holds.charge(note, time) + kick * this.holds.kick(lane);
      lines.ripples.shake(line, {
        amplitude: amplitude * this.field.unit * strength,
        frequency,
        origin: this.hitAlong(),
        span: this.size.height * span,
        neighbors,
        falloff,
      });
    });
  }

  private showGrade(grade: Grade, text: string): void {
    const element = this.hud.grade;
    const { duration, spacingFrom, spacingTo } = TEXT.grade;
    this.clearGrade();
    element.textContent = text;
    element.style.color =
      grade === 'perfect' ? shade(this.options.chart.theme.accent, PERFECT_TINT) : GRADE_COLORS[grade];
    // Letter spacing also trails the last letter, so pad the front to stay centered
    const frame = (spacing: number, opacity: number) => ({
      letterSpacing: `${spacing}em`,
      paddingLeft: `${spacing}em`,
      opacity,
    });
    element.animate(
      [frame(spacingFrom, 1), { ...frame((spacingFrom + spacingTo) * 0.6, 0.9), offset: 0.55 }, frame(spacingTo, 0)],
      { duration, easing: 'ease-out', fill: 'forwards' },
    );
  }

  private clearGrade(): void {
    for (const animation of this.hud.grade.getAnimations()) animation.cancel();
    this.hud.grade.textContent = '';
  }

  private updateStats(): void {
    if (this.judge.combo === 0 && this.combo.value >= SFX_BREAK_FROM) sfx.play('break');
    this.score.set(this.judge.score - this.streaks.pending);
    const celebrated = this.combo.set(this.judge.combo);
    if (celebrated) this.celebrate();
    this.showFlow(celebrated);
  }

  /** Show the flow level under the score, which lights up at the top one. */
  private showFlow(celebrated: boolean): void {
    const { level, progress } = this.judge.flow;
    const label = this.root.querySelector<HTMLElement>('.score-level')!;
    this.root.querySelector<HTMLElement>('.score-flow b')!.style.transform = `scaleX(${progress})`;
    label.textContent = `×${level}`;
    const top = level === SCORING.levels;
    this.scoreBox.classList.toggle('fever', top);
    if (level === this.flowLevel) return;
    const rose = level > this.flowLevel;
    this.flowLevel = level;
    label.animate(
      rose
        ? [{ scale: '1.7', filter: 'brightness(1.8)' }, { scale: '1', filter: 'brightness(1)' }]
        : [{ translate: '-0.3em', color: 'rgb(255, 107, 107)' }, { translate: '0.2em', offset: 0.3 }, { translate: '0' }],
      { duration: 380, easing: 'ease-out' },
    );
    // Reaching the top sends a ripple out, unless a milestone is already doing so
    if (top && rose && !celebrated) this.ripple(TEXT.milestoneRipple);
  }

  /** Send a ripple across the whole field from the middle. */
  private celebrate(): void {
    this.ripple(TEXT.milestoneRipple);
  }

  private ripple({ alpha, width, duration, amplitude, delay, falloff }: typeof TEXT.milestoneRipple): void {
    const { lines, chart } = this.options;
    lines.ripples.add({
      line: Math.round(this.field.center),
      light: { color: chart.theme.accent, alpha, width, duration },
      pluck: {
        origin: 0,
        direction: 1,
        amplitude: amplitude * this.field.unit,
        frequency: 9,
        duration,
        reach: this.size.height,
        variation: 0,
        seed: 0,
      },
      spread: { lines: lines.numLines, delay, falloff },
    });
  }

  /** Show along the progress bar where the high points lie. */
  private markHighPoints(): void {
    const end = beatToSeconds(this.options.chart, this.options.chart.endBeat);
    const share = (seconds: number) => Math.min(Math.max(seconds / end, 0), 1) * 100;
    this.root.querySelector('.game-sections')!.replaceChildren(
      ...this.highPoints.map(([from, to]) => {
        const mark = document.createElement('i');
        mark.style.left = `${share(from)}%`;
        mark.style.width = `${share(to) - share(from)}%`;
        return mark;
      }),
    );
  }

  /** How strong the pulse on the beat is at `time`, from 1 as it lands toward 0. */
  private beatPulse(time: number): number {
    const tempo = tempoMap(this.options.chart);
    const beat = tempo.beatAt(time);
    const seconds = 60 / tempo.bpmAt(beat);
    const step = comfortable(seconds, KIAI.pulsePace.min, KIAI.pulsePace.max) / seconds;
    const phase = Math.min(Math.max((beat - tempo.gridBeat(beat, step)) / step, 0), 1);
    // The beat opening a measure lands harder
    const began = tempo.secondsAt(beat - phase * step);
    const opens = this.bars.some((bar) => Math.abs(bar - began) < 0.05);
    return (1 - phase) ** KIAI.pulseDecay * (opens ? 1 + MEASURE.strongBeat : 1);
  }

  /** How fresh the latest measure is at `time`, from 1 down to 0. */
  private measureFlash(time: number): number {
    if (!this.playing || this.phase !== 'play' || this.countTo !== null) return 0;
    const latest = this.bars.findLast((bar) => bar <= time);
    if (latest === undefined) return 0;
    return Math.max(1 - (time - latest) / MEASURE.flash, 0) ** 2;
  }

  /** Faint lines across the lanes, travelling with the notes, one where each measure begins. */
  private drawBars(time: number, approach: number, alongAt: (time: number) => number, opacity: number): void {
    const { lines } = this.options;
    const ctx = lines.overlayContext();
    const { lanes, laneGap, unit } = this.field;
    const { color, alpha, width } = MEASURE.line;
    const farEnd = lines.farEnd();
    ctx.save();
    for (const bar of this.bars) {
      if (bar < time - MEASURE.linger) continue;
      if (bar > time + approach) break;
      const along = alongAt(bar);
      const left = lines.pointOnLine(lanes[0], along);
      const right = lines.pointOnLine(lanes[lanes.length - 1], along);
      // Reaching half a lane's gap beyond the outer lanes
      const outward = (Math.sign(left.y - right.y) * laneGap) / 2;
      const from = lines.toScreen({ x: left.x, y: left.y + outward });
      const to = lines.toScreen({ x: right.x, y: right.y - outward });
      // Eases in from the far end, and out once past the pads
      const arriving = Math.min((along - farEnd) / ((this.hitAlong() - farEnd) * 0.25), 1);
      const leaving = Math.min(1 - (time - bar) / MEASURE.linger, 1);
      const boosted = Math.min(alpha * (1 + MEASURE.highLine.alpha * this.highLight), 1);
      const strength = boosted * Math.max(Math.min(arriving, leaving), 0) * opacity;
      const fade = ctx.createLinearGradient(from.x, 0, to.x, 0);
      for (const [stop, share] of [[0, 0], [0.12, 1], [0.88, 1], [1, 0]]) {
        fade.addColorStop(stop, `rgba(${color}, ${strength * share})`);
      }
      ctx.strokeStyle = fade;
      ctx.lineWidth = width * (1 + MEASURE.highLine.width * this.highLight) * unit * from.scale;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Light the field up for the song's high points, with a ripple going in and out. */
  private followHighPoints(time: number, dt: number): void {
    const before = this.highLight;
    if (this.playing && this.phase === 'play' && this.countTo === null) {
      const high = this.highPoints.some(([from, to]) => time >= from && time < to);
      if (high !== this.high) this.sweep(high ? 1 : KIAI.leaving);
      this.high = high;
    } else if (!this.playing) {
      this.high = false;
    }
    const step = dt / KIAI.fade;
    this.highLight = this.high ? Math.min(this.highLight + step, 1) : Math.max(this.highLight - step, 0);
    const flashed = this.barFlash;
    this.barFlash = this.measureFlash(time);
    // With the light and the flash both out, there is nothing to update
    if (this.highLight === 0 && before === 0 && this.barFlash === 0 && flashed === 0) return;
    const light = this.surge;
    // High points mark measures with their own pulse instead
    const flash = this.barFlash * (1 - this.highLight);
    const { lines, chart } = this.options;
    const palette = lines.palette;
    if (!palette) return;
    const pulse = this.playing ? this.beatPulse(time) : 0;
    const colors = this.calm.lanes.map((_, lane) => this.laneColor(lane));
    lines.palette = {
      ...palette,
      lanes: colors.map((color) => blend(color, '255, 255, 255', KIAI.whiten * light)),
      laneBrightness: COLOR.laneBrightness * (1 + (KIAI.lanes + KIAI.lanePulse * pulse) * light),
      horizon: {
        ...palette.horizon,
        color: blend(this.calm.accent, chart.theme.accent, this.highLight),
        alpha: COLOR.horizon.alpha * (1 + KIAI.horizon * light + MEASURE.haze * flash),
      },
      laneWidth: 1 + KIAI.thicken * light,
      wash: {
        // The full colors, not the paler ones the lanes take
        colors,
        amount: KIAI.wash.amount * light,
        lift: (KIAI.wash.lift + KIAI.wash.pulse * pulse) * light,
      },
    };
  }

  private sweep(strength: number): void {
    const { alpha, amplitude, ...ripple } = KIAI.ripple;
    const scale = strength * KIAI.strength;
    this.ripple({ ...ripple, alpha: alpha * scale, amplitude: amplitude * scale });
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Backquote') return void this.copyInputLog();
    this.inputs.key(event, this.ready ? this.phase : 'not ready');
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // The settings screen takes everything, repeats included
    if (this.phase === 'options') return this.optionsScreen!.key(event);
    const lane = this.laneOf(event.code);
    if (lane !== -1) this.keysDown.add(lane);
    if (event.repeat) return;
    if (this.phase === 'paused') {
      // A lane given the P key keeps it
      if (event.code === 'Escape' || event.code === 'Enter' || (event.code === 'KeyP' && lane === -1)) {
        event.preventDefault();
        // Escape backs out of a waiting choice before it leaves the pause
        if (event.code === 'Escape' && this.confirming) {
          this.confirming = null;
          return sfx.play('back');
        }
        return this.resumeGame();
      }
      if (lane !== -1) return this.choose(PAUSE_ACTIONS[lane]);
    }
    if (event.code === 'KeyP' && lane === -1 && this.phase === 'play') return this.pauseGame();
    if (event.code === 'Escape') {
      if (this.canPause()) return this.pauseGame();
      return void this.exit();
    }
    if (this.phase === 'results') return this.results!.key(event);
    if (this.phase === 'outro') {
      event.preventDefault();
      return this.skipOutro();
    }
    if (this.phase === 'reopening') return;
    if (event.code === this.skipKey() && this.phase === 'play') {
      event.preventDefault();
      return this.skipRest();
    }
    if (lane === -1 || !this.ready) return;
    event.preventDefault();
    this.press(lane, event.timeStamp);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.inputs.key(event, this.phase);
    const lane = this.laneOf(event.code);
    if (lane === -1) return;
    this.keysDown.delete(lane);
    this.release(lane, event.timeStamp);
  };

  /** The lane a key plays, or -1. */
  private laneOf(code: string): number {
    return this.keys.findIndex((key) => key.code === code);
  }

  /** Basic tap and click support: the nearest lane takes the press. */
  private onPointerDown = (event: PointerEvent): void => {
    if (!this.ready || (event.target as HTMLElement).closest('button')) return;
    if (this.phase === 'outro') return this.skipOutro();
    if (this.phase === 'paused') return this.clickPad(event);
    if (this.phase !== 'play') return;
    const bounds = this.root.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const distances = this.field.lanes.map((_, lane) => Math.abs(this.target(lane).x - x));
    const lane = distances.indexOf(Math.min(...distances));
    this.pointers.set(event.pointerId, lane);
    this.press(lane, event.timeStamp);
  };

  /** While paused only a click on a pad itself counts. */
  private clickPad(event: PointerEvent): void {
    const bounds = this.root.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const halfWidth = (this.field.laneGap * SIZE.targetWidth) / 2;
    const halfHeight = SIZE.targetDepth * this.field.unit;
    const lane = this.field.lanes.findIndex((_, i) => {
      const pad = this.target(i);
      return Math.abs(pad.x - x) <= halfWidth && Math.abs(pad.y - y) <= halfHeight;
    });
    if (lane !== -1) this.choose(PAUSE_ACTIONS[lane]);
  }

  private onPointerUp = (event: PointerEvent): void => {
    const lane = this.pointers.get(event.pointerId);
    if (lane === undefined) return;
    this.pointers.delete(event.pointerId);
    this.release(lane, event.timeStamp);
  };

  private onResize = (): void => {
    if (!this.ready) return;
    const { lines } = this.options;
    const field = this.applyField();
    this.bursts.clear();
    lines.setLanes(field.lanes);
    lines.widthScale = field.unit;
    // Effects are tied to line numbers, which may have just changed lanes
    lines.ripples.clear();
    this.streaks.clear();
    if (this.clearing) {
      // The field is gathered at the side, or on its way there or back
      if (this.phase === 'results') void this.gatherLines(0);
      this.placeResults();
    } else {
      void lines.animateTo({ spacing: field.spacing, center: field.center }, 0);
      this.placeScore();
    }
  };

  /** Work out lane positions and sizes for the current window. */
  private applyField(): Field {
    const { lines, container } = this.options;
    this.size = { width: container.clientWidth, height: container.clientHeight };
    this.field = fieldLayout(lines.numLines, this.size.width, this.size.height);
    this.root.style.setProperty('--unit', String(this.field.unit));
    return this.field;
  }

  /** Stand the score just outside the left lane, leaning along it, if it fits. */
  private placeScore(): void {
    const { lines, container } = this.options;
    const { lanes, unit } = this.field;
    const { y, gap, minimumRoom } = SCORE.position;
    const height = container.clientHeight;
    // The outermost line of the left lane; higher indices are further left
    const edge = lanes[0] + LANE_SHADING.length - 1;
    /** The point on that line at a screen row, undoing the perspective. */
    const onEdge = (row: number) => {
      const up = HIT_ANCHOR + 0.5 - row;
      const along = height * (HIT_ANCHOR - up / (1 - lines.tilt * up));
      return lines.toScreen(lines.pointOnLine(edge, along));
    };
    const low = onEdge(y);
    const high = onEdge(y - 0.1);
    const x = low.x - gap * unit;
    const fits = x >= minimumRoom * unit;
    this.scoreAnchor = fits ? { x, y: low.y } : null;
    this.scoreBox.classList.toggle('beside', fits);
    this.scoreBox.style.left = fits ? `${x}px` : '';
    this.scoreBox.style.top = fits ? `${low.y}px` : '';
    const lean = Math.atan2(high.x - low.x, low.y - high.y);
    this.scoreBox.style.setProperty('--lean', `${-lean}rad`);
  }

  private hitAlong(): number {
    return this.size.height * HIT_ANCHOR;
  }

  /** Where the pads are drawn: on the hit line, until they sink away. */
  private padAlong(): number {
    return this.hitAlong() + this.cleared ** 2 * RESULTS.sink * this.field.unit;
  }

  private target(lane: number) {
    const { lines } = this.options;
    return lines.toScreen(lines.pointOnLine(this.field.lanes[lane], this.hitAlong()));
  }

  private tick = (timestamp: number): void => {
    const elapsed = this.lastTimestamp === null ? 0 : (timestamp - this.lastTimestamp) / 1000;
    const dt = Math.min(elapsed, 0.1);
    this.lastTimestamp = timestamp;
    if (this.playing && this.phase === 'play') this.inputs.frame(this.songTime(performance.now()), elapsed * 1000);

    const { lines, chart } = this.options;
    lines.update(dt);
    // Lights are drawn later so they show on top of hold tails
    lines.render({ lights: false });

    // Also covers the settings, opened from the pause
    const paused = this.playing && this.phase !== 'play';
    const time = !this.playing ? 0 : paused ? this.pausedAt : this.songTime(performance.now());
    if (this.countTo !== null && time >= this.countTo) this.countTo = null;
    if (this.countTo !== null && !paused) {
      const count = this.countAt(time);
      if (count !== this.counted && count >= 1 && count <= PAUSE.countFrom) sfx.play('count');
      this.counted = count;
    }
    if (this.playing && !paused) {
      if (this.auto) {
        this.autoPlayer.update(
          time,
          this.judge.near(time, 0),
          // Judged at the note's own time, so a late frame still counts as exact
          (note) => this.strike(note.lane, note.time),
          (lane) => this.held.delete(lane),
        );
      }
      const { missed, completed, dropped } = this.judge.update(time);
      for (const note of missed) this.inputs.miss(`lane ${note.lane}: missed the note at ${note.time.toFixed(2)}s`);
      for (const note of dropped) this.inputs.miss(`lane ${note.lane}: hold not picked up again`);
      if (missed.length > 0) this.showGrade('miss', 'miss');
      if (dropped.length > 0) this.showGrade('miss', 'released early');
      for (const note of [...missed, ...dropped]) this.dimLane(note.lane);
      if (missed.length + dropped.length > 0) sfx.play('miss');
      if (this.mods.has('suddenDeath') && missed.length + dropped.length > 0) {
        this.updateStats();
        this.finish(true);
      } else {
        for (const note of completed) this.finishHold(note);
        this.updateStats();
        this.lightHolds();
        this.followSong(time);
      }
    }

    if (this.ready) {
      this.followHighPoints(time, dt);
      if (this.clearing) {
        this.cleared = Math.min(this.cleared + dt / RESULTS.clear, 1);
        this.overlayAlpha = Math.min(this.overlayAlpha, 1 - this.cleared);
      } else {
        this.overlayAlpha = Math.min(this.overlayAlpha + dt / OVERLAY_FADE_SECONDS, 1);
      }
      // Once the pads are gone only the lines remain
      if (this.cleared < 1) this.draw(time, dt, this.size.height);
      else lines.renderLights();
    } else {
      lines.renderLights();
    }
    this.frameId = requestAnimationFrame(this.tick);
  };

  /** Keep the hint and progress bar up to date, and end the song when it's over. */
  private followSong(time: number): void {
    const { chart } = this.options;
    const untilFirst = beatToSeconds(chart, chart.notes[0].beat) - time;
    this.hud.message.textContent = untilFirst > 0 && this.countTo === null ? `Press ${keyNames(this.keys)} as each note reaches its target\nKeep holding while a note has a tail` : '';
    const end = beatToSeconds(chart, chart.endBeat);
    this.hud.progress.style.transform = `scaleX(${Math.min(Math.max(time / end, 0), 1)})`;
    if (time >= end) this.finish();
  }

  /** Beams rising from struck pads, drawn beneath the pads and notes. */
  private drawPillars(ctx: CanvasRenderingContext2D, height: number): void {
    const { unit, laneGap } = this.field;
    ctx.save();
    // Adds light to whatever is behind instead of painting over it
    ctx.globalCompositeOperation = 'lighter';
    for (const { lane, color, age, pillar } of this.bursts.active) {
      if (!pillar || age >= pillar.duration) continue;
      const progress = age / pillar.duration;
      const { x, y } = this.target(lane);
      const bottom = y - EFFECTS.pad.height * unit;
      // Shoots up quickly, then lingers while it fades
      const reach = pillar.height * (1 + KIAI.pillar.height * this.surge);
      const top = bottom - height * reach * (1 - (1 - progress) ** 3);
      const gradient = ctx.createLinearGradient(0, bottom, 0, top);
      const alpha = Math.min(pillar.alpha * (1 + KIAI.pillar.alpha * this.surge), 1);
      gradient.addColorStop(0, `rgba(${color}, ${alpha * (1 - progress)})`);
      gradient.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = gradient;
      // Two nested shapes give the beam a soft edge
      for (const share of [SIZE.targetWidth, SIZE.targetWidth * 0.55]) {
        const half = (laneGap * share) / 2;
        ctx.beginPath();
        ctx.moveTo(x - half, bottom);
        ctx.lineTo(x - half * 0.8, top);
        ctx.lineTo(x + half * 0.8, top);
        ctx.lineTo(x + half, bottom);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Struck notes flashing and stretching away over their pads. */
  private drawSnaps(
    ctx: CanvasRenderingContext2D,
    noteWidth: number,
    atPad: (lane: number, width: number, thickness: number) => { x: number; y: number; scale: number }[],
  ): void {
    const { unit } = this.field;
    const lift = EFFECTS.note.height * unit;
    ctx.save();
    for (const { lane, color, age, snap } of this.bursts.active) {
      if (age >= snap.duration) continue;
      const progress = age / snap.duration;
      const eased = 1 - (1 - progress) ** 3;
      // Swells on impact, then collapses to a sliver as it spreads
      const thickness = EFFECTS.snap.swell * (1 - 0.92 * eased);
      const corners = atPad(lane, noteWidth * (1 + snap.stretch * eased), thickness);
      roundedPolygon(
        ctx,
        corners.map((p) => ({ x: p.x, y: p.y - lift })),
        SIZE.cornerRadius * unit,
      );
      ctx.globalAlpha = snap.alpha * (1 - progress ** 2) * this.overlayAlpha;
      ctx.shadowColor = `rgb(${color})`;
      ctx.shadowBlur = EFFECTS.snap.glow * unit;
      // Starts white-hot and settles into the lane's color
      ctx.fillStyle = shade(color, 1 - progress);
      ctx.fill();
      // A second pass deepens the glow
      ctx.fill();
    }
    ctx.restore();
  }

  private draw(time: number, frame: number, height: number): void {
    const paused = this.playing && this.phase !== 'play';
    this.pause.update(frame, paused);
    // Effects hold still while paused; the pads keep moving
    const dt = paused ? 0 : frame;
    this.bursts.update(dt);
    this.combo.update(dt);
    for (const streak of this.streaks.update(dt)) {
      this.score.set(this.judge.score - this.streaks.pending);
      this.score.pop(streak.color, streak.strength);
    }
    const approach = this.approach();
    // Everything that could be on screen, without walking the whole song
    const notes = this.playing ? this.judge.near(time, approach) : [];
    const activeHolds = notes.filter((note) => note.hold?.state === 'holding' && !note.hold.resume);
    const held = activeHolds[0];
    this.score.surge(held ? this.laneColor(held.lane) : null, frame);
    for (const note of this.holds.update(dt, time, activeHolds)) this.pulseHold(note);
    this.pads.forEach((pad, lane) => pad.update(frame, !paused && this.held.has(lane)));

    const { lines } = this.options;
    const ctx = lines.overlayContext();
    const { lanes, laneGap, unit } = this.field;
    const hitAlong = this.hitAlong();
    const farEnd = lines.farEnd();
    const speed = (hitAlong - farEnd) / approach;
    const noteWidth = laneGap * SIZE.noteWidth;
    const noteDepth = SIZE.noteDepth * unit;
    const targetWidth = laneGap * SIZE.targetWidth;
    const targetDepth = SIZE.targetDepth * unit;
    const radius = SIZE.cornerRadius * unit;

    /** The corners of a rectangle lying on a lane, so it takes on the field's perspective. */
    const footprint = (lane: number, from: number, to: number, width: number) => {
      const corner = (along: number, side: number) => {
        const point = lines.pointOnLine(lanes[lane], along);
        return lines.toScreen({ x: point.x, y: point.y + (side * width) / 2 });
      };
      return [corner(from, -1), corner(to, -1), corner(to, 1), corner(from, 1)];
    };
    const bar = (lane: number, along: number, width: number, depth: number) =>
      footprint(lane, along - depth / 2, along + depth / 2, width);
    /** A flat rounded shape on the field, traced ready to fill. */
    const slab = (corners: ReturnType<typeof footprint>) =>
      roundedPolygon(ctx, corners, radius * corners[0].scale);
    const block = (corners: ReturnType<typeof footprint>, lift: number, side: string, top: string) =>
      raisedPolygon(ctx, corners, lift * corners[0].scale, radius * corners[0].scale, side, top);
    const noteHeight = EFFECTS.note.height * unit;
    const padHeight = (lane: number) => EFFECTS.pad.height * unit * (1 - this.pads[lane].depth);

    ctx.globalAlpha = this.overlayAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(17 * unit)}px 'IBM Plex Sans', sans-serif`;

    const alongAt = (noteTime: number) => hitAlong - (noteTime - time) * speed;
    const hidden = this.mods.has('hidden');
    const { from: fadeFrom, to: fadeTo } = MODIFIERS.hidden;
    /** How much of a note not yet hit shows, with `remaining` seconds to go. */
    const showing = (remaining: number) =>
      hidden ? Math.min(Math.max((remaining / approach - fadeTo) / (fadeFrom - fadeTo), 0), 1) : 1;
    const bottomEdge = height / 2 + targetDepth;

    const onLane = (lane: number, along: number, side: number) => {
      const point = lines.pointOnLine(lanes[lane], along);
      const shake = lines.ripples.shakeOffset(lanes[lane], along);
      return lines.toScreen({ x: point.x, y: point.y + side + shake });
    };

    lines.renderLights();
    lines.overlayContext();
    this.pause.drawVeil(ctx, this.size.width, height);

    if (this.playing) {
      this.drawBars(time, approach, alongAt, this.overlayAlpha * (1 - (1 - PAUSE.dimmed) * this.pause.amount));
      lines.overlayContext();
    }

    this.drawPillars(ctx, height);

    /** The frozen notes fade back while paused. */
    const noteAlpha = this.overlayAlpha * (1 - (1 - PAUSE.dimmed) * this.pause.amount);
    ctx.globalAlpha = noteAlpha;

    // Tails are solid and drawn over the lines and their light, which would
    // otherwise stripe them. Targets and note heads still go on top.
    for (const note of notes) {
      const { hold, lane } = note;
      if (!hold || hold.state === 'completed') continue;
      if (note.time - time > approach) break;
      const holding = hold.state === 'holding';
      // A held tail drains into the target; a dropped one keeps what was left
      // One interrupted by a pause waits where it left off until the song gets back there
      const from = holding ? Math.max(time, hold.resume?.at ?? time) : hold.state === 'dropped' ? hold.heldUntil : note.time;
      const near = alongAt(from);
      const far = Math.max(alongAt(hold.end), farEnd - noteDepth);
      if (far > bottomEdge || near < far) continue;
      const tailWidth = noteWidth * SIZE.tailWidth;
      // A held tail rings with its lane, so it needs more than four corners
      if (holding) traceRibbon({ ctx, at: onLane }, lane, far, Math.min(near, bottomEdge), tailWidth);
      else slab(footprint(lane, Math.min(near, bottomEdge), far, tailWidth));
      /** A paint for this tail, which fades along it if the note is still to be hidden. */
      const paint = (rgb: string, alpha: number): string | CanvasGradient => {
        if (!hidden || note.grade !== null) return `rgba(${rgb}, ${alpha})`;
        const row = (share: number) => onLane(lane, alongAt(time + approach * share), 0).y;
        const gradient = ctx.createLinearGradient(0, row(fadeFrom), 0, row(fadeTo));
        gradient.addColorStop(0, `rgba(${rgb}, ${alpha})`);
        gradient.addColorStop(1, `rgba(${rgb}, 0)`);
        return gradient;
      };
      ctx.fillStyle = paint(this.options.chart.theme.background, 1);
      ctx.fill();
      const lost = note.grade === 'miss' || hold.state === 'dropped';
      // How much of the extra a hold not yet hit takes, to be read against the lit lanes
      const coming = note.grade === null ? this.highLight : 0;
      const { comingTail } = KIAI;
      const color = blend(this.laneColor(lane), '255, 255, 255', comingTail.whiten * coming);
      const solidity = (holding ? 0.55 : 0.3) + KIAI.note.tail * this.surge + comingTail.fill * coming;
      ctx.fillStyle = lost ? 'rgba(255, 107, 107, 0.2)' : paint(color, solidity);
      ctx.fill();
      if (coming > 0) {
        ctx.lineWidth = comingTail.width * unit;
        ctx.strokeStyle = paint(color, comingTail.edge * coming);
        ctx.stroke();
      }
    }

    const holdView: HoldView = {
      ctx,
      time,
      unit,
      opacity: this.overlayAlpha,
      alongAt,
      farEnd,
      approach,
      at: onLane,
      tailWidth: noteWidth * SIZE.tailWidth,
    };
    for (const note of activeHolds) {
      this.holds.drawField(holdView, note, this.laneColor(note.lane));
    }

    const accent = this.options.chart.theme.accent;
    const view = { tilt: lines.tilt, pivotY: height * (0.5 + HIT_ANCHOR), height };
    const countY = height * TEXT.combo.y;
    this.showSkip();
    // Over the tails, which are solid and would hide it, but under pads and notes
    const count = this.countTo === null ? 0 : this.countAt(time);
    if (count >= 1 && count <= PAUSE.countFrom) {
      this.pause.drawCount(ctx, count, this.size.width / 2, countY, unit, accent, view);
      lines.overlayContext();
    } else if (this.countTo === null) {
      // A break's timer stands where the combo does, which makes way for it
      const rate = songRate(this.mods);
      const timer = this.playing && !paused ? timerAt(this.rests, time, approach, rate) : null;
      const resting = this.restTimer.presence(timer, time, rate);
      const shown = this.overlayAlpha * (1 - this.pause.amount);
      this.combo.draw(ctx, this.size.width / 2, countY, unit, accent, shown * (1 - resting), view);
      if (timer) this.restTimer.draw(ctx, timer, time, rate, this.size.width / 2, countY, unit, accent, shown * resting, view);
      lines.overlayContext();
    }
    const drawPads = () => {
      lanes.forEach((_, lane) => {
        const { x, y } = this.target(lane);
        const held = !paused && this.held.has(lane);
        const armed = paused && this.confirming === PAUSE_ACTIONS[lane];
        const lift = padHeight(lane);
        const color = this.laneColor(lane);
        const empty = paused && !PAUSE_ACTIONS[lane];
        ctx.globalAlpha = this.overlayAlpha;
        block(bar(lane, this.padAlong(), targetWidth, targetDepth), lift, shade(color, -0.7), shade(color, held || armed ? -0.55 : -0.88));
        ctx.lineWidth = 2 * unit;
        const flash = paused ? 0 : this.barFlash * (1 - this.highLight);
        const outline = blend(color, '255, 255, 255', MEASURE.pads * flash);
        ctx.strokeStyle = held || armed ? shade(color, 0.4) : `rgba(${outline}, ${empty ? 0.2 : paused ? 0.5 : 0.7 + 0.3 * flash})`;
        ctx.stroke();
        ctx.fillStyle = held || armed ? '#ffffff' : `rgb(${color})`;
        const labelY = y - lift + unit + this.padAlong() - hitAlong;
        if (!paused) return ctx.fillText(this.keys[lane].label, x, labelY);
        if (empty) return;
        ctx.save();
        ctx.font = `700 ${Math.round(15 * unit)}px 'IBM Plex Sans', sans-serif`;
        ctx.letterSpacing = `${3 * unit}px`;
        ctx.fillText(armed ? 'CONFIRM?' : PAUSE_ACTIONS[lane].toUpperCase(), x, labelY);
        // The key moves under the pad
        ctx.globalAlpha = 0.6 * this.overlayAlpha;
        ctx.fillText(this.keys[lane].label, x, y + targetDepth / 2 + 28 * unit);
        ctx.restore();
      });
    };
    // While paused they are the menu, so they are drawn last, over any frozen notes
    if (!paused) drawPads();
    ctx.globalAlpha = noteAlpha;

    // Furthest first, so nearer blocks overlap the ones behind them
    for (let i = notes.length - 1; i >= 0; i--) {
      const note = notes[i];
      if (note.time - time > approach) continue;
      const holding = note.hold?.state === 'holding';
      // Hit notes disappear, except a held head, which stays locked on its pad
      if ((note.grade === 'perfect' || note.grade === 'good') && !holding) continue;
      // No head for a hold on the pause menu, or one the song has yet to get back to
      if (holding && (paused || time < (note.hold!.resume?.at ?? time))) continue;
      const along = holding ? hitAlong : alongAt(note.time);
      if (along > bottomEdge) continue;
      ctx.globalAlpha = noteAlpha * (note.grade === null ? showing(note.time - time) : 1);
      const corners = bar(note.lane, along, noteWidth, noteDepth);
      if (note.grade === 'miss') {
        slab(corners);
        ctx.fillStyle = 'rgba(255, 107, 107, 0.4)';
        ctx.fill();
        continue;
      }
      const color = this.laneColor(note.lane);
      const lift = noteHeight + (holding ? padHeight(note.lane) : 0);
      const extra = KIAI.note.whiten * this.surge;
      ctx.save();
      if (this.highLight > 0) {
        ctx.shadowColor = `rgba(${color}, ${0.7 * this.surge})`;
        ctx.shadowBlur = KIAI.note.glow * unit;
      }
      block(corners, lift, shade(color, -0.45 + extra), shade(color, 0.2 + extra));
      ctx.lineWidth = (1.5 + 0.5 * this.surge) * unit;
      ctx.strokeStyle = shade(color, 0.7 + 0.15 * this.surge);
      ctx.stroke();
      ctx.restore();
    }

    this.drawSnaps(ctx, noteWidth, (lane, width, thickness) => bar(lane, hitAlong, width, noteDepth * thickness));

    ctx.globalAlpha = this.overlayAlpha;
    this.pause.drawSymbol(lines, this.field, height, this.overlayAlpha);
    this.pause.drawLabel(ctx, this.size.width / 2, height, unit, this.overlayAlpha, view);
    lines.overlayContext();
    if (paused) drawPads();

    if (this.scoreAnchor) {
      const belowPad = (lane: number) => {
        const { x, y } = this.target(lane);
        return { x, y: y + targetDepth / 2 };
      };
      // Left of the first pad, where the path is free to climb to the score
      const clearX = this.target(0).x - targetWidth / 2 - 16 * unit;
      const end = { x: this.scoreAnchor.x - 70 * unit, y: this.scoreAnchor.y + 6 * unit };
      this.streaks.draw(ctx, belowPad, end, clearX, unit, this.overlayAlpha);
    }
    ctx.globalAlpha = 1;
  }
}
