import type { LineRenderer } from '../lines/LineRenderer';
import { beatError, suggestedOffset } from './calibration';
import { OPTIONS, VIEW } from './effectsConfig';
import { escapeHtml } from './html';
import { assignable, DEFAULT_KEYS, keyNames, laneKey, loadKeys, saveKeys, type LaneKey } from './keys';
import { HIT_ANCHOR, gutter } from './transitions';
import { clampSetting, HIT_SOUNDS, LIMITS, loadSettings, MUSIC_LEVEL, saveSetting, VOLUME_STEPS, type Settings } from './settings';
import { sfx } from './sfx';
import { SongPlayer } from './SongPlayer';

type Row = keyof Settings | 'keys' | 'calibrate' | 'back';

const ROWS: { id: Row; label: string }[] = [
  { id: 'offsetMs', label: 'offset' },
  { id: 'speed', label: 'note speed' },
  { id: 'volume', label: 'music' },
  { id: 'sfxVolume', label: 'effects' },
  { id: 'hitSound', label: 'hit sound' },
  { id: 'keys', label: 'keys' },
  { id: 'calibrate', label: 'calibrate offset' },
  { id: 'back', label: '[esc] back' },
];
/** Characters taken by a setting's name and the dots leading on from it. */
const LABEL_WIDTH = 16;
const COMMAND = '$ config';

function shown(settings: Settings, name: keyof Settings): string {
  const value = settings[name];
  if (name === 'offsetMs') return `${value > 0 ? '+' : ''}${value}ms`;
  if (name === 'speed') {
    const approach = VIEW.tilt === 0 ? VIEW.approach.flat : VIEW.approach.tilted;
    return `${value.toFixed(1)}x (${Math.round((approach / value) * 1000)}ms)`;
  }
  if (name === 'hitSound') return HIT_SOUNDS[value];
  return `[${'|'.repeat(value)}${'.'.repeat(VOLUME_STEPS - value)}]`;
}

export interface OptionsScreenOptions {
  container: HTMLElement;
  lines: LineRenderer;
  /** An "r, g, b" string for highlights. */
  accent: string;
  /** Called after the screen has gone, for the host to rearrange the lines. */
  onClose: () => void;
}

interface Calibration {
  context: AudioContext;
  player: SongPlayer;
  /** Seconds each counted tap fell from its beat. */
  errors: number[];
  /** The offset on offer once enough taps are in. */
  result: number | null;
}

/** Settings printed beside the gathered lines, with a lane showing the note speed. */
export class OptionsScreen {
  private readonly root = document.createElement('div');
  private readonly abort = new AbortController();
  private readonly settings = loadSettings();
  private selected = 0;
  private calibration: Calibration | null = null;
  private keys = loadKeys();
  /** The keys picked so far while new ones are being chosen. */
  private binding: LaneKey[] | null = null;
  private frameId = 0;
  /** Rows printed so far; the preview arrives with the first. */
  private printed = 0;
  private timer: number | undefined;

  constructor(private readonly options: OptionsScreenOptions) {
    const { container, accent } = options;
    this.root.className = 'results config';
    this.root.style.setProperty('--accent', accent);
    this.root.innerHTML = `
      <canvas class="config-preview" aria-hidden="true"></canvas>
      <p class="results-command"></p>
      <div class="config-rows"></div>
      <div class="config-calibration" role="status" hidden></div>
    `;
    container.append(this.root);

    const { signal } = this.abort;
    window.addEventListener('resize', () => this.arrange(0), { signal });
    this.root.addEventListener('pointerdown', this.onPointerDown, { signal });
    this.root.addEventListener('pointerover', this.onPointerOver, { signal });
    this.render();
    this.arrange(OPTIONS.gather);
    this.frameId = requestAnimationFrame(this.drawPreview);
    this.timer = window.setTimeout(() => this.print(0), OPTIONS.print.wait);
  }

  /** Type the command, then bring the rows in one at a time. */
  private print(typed: number): void {
    const { typing, row } = OPTIONS.print;
    if (typed < COMMAND.length) {
      this.showCommand(typed + 1);
      sfx.play('type');
      this.timer = window.setTimeout(() => this.print(typed + 1), typing);
      return;
    }
    if (this.printed === ROWS.length) return;
    this.printed++;
    this.render();
    sfx.play('print');
    this.timer = window.setTimeout(() => this.print(typed), row);
  }

  private get printing(): boolean {
    return this.printed < ROWS.length;
  }

  /** Finish printing at once. */
  private skip(): void {
    window.clearTimeout(this.timer);
    this.showCommand(COMMAND.length);
    this.printed = ROWS.length;
    this.render();
  }

  private showCommand(characters: number): void {
    this.root.querySelector('.results-command')!.textContent = COMMAND.slice(0, characters);
  }

  /** Every key press while the screen is open. */
  key(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (this.calibration) return this.calibrationKey(event);
    if (this.binding) return this.bindingKey(event);
    const { code } = event;
    // The first press only finishes the printing, unless it is to leave
    if (this.printing && code !== 'Escape') return this.skip();
    if (code === 'Escape') {
      if (!event.repeat) this.close();
    } else if (code === 'ArrowUp' || code === 'KeyW') {
      this.select(this.selected - 1);
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      this.select(this.selected + 1);
    } else if (code === 'ArrowLeft' || code === 'KeyA') {
      this.change(-1);
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      this.change(1);
    } else if ((code === 'Enter' || code === 'Space') && !event.repeat) {
      this.activate();
    }
  }

  /** Take the screen down without telling the host. */
  remove(): void {
    this.abort.abort();
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.frameId);
    this.endCalibration();
    this.root.remove();
  }

  private close(): void {
    sfx.play('back');
    this.remove();
    this.options.onClose();
  }

  private arrange(duration: number): void {
    const { lines, container } = this.options;
    const { pose, right } = gutter(lines.numLines, container.clientWidth);
    lines.ripples.clear();
    void lines.animateTo({ ...pose, angle: Math.PI / 2 }, duration);
    this.root.style.setProperty('--gutter', `${right}px`);
  }

  private select(index: number): void {
    this.selected = (index + ROWS.length) % ROWS.length;
    sfx.play('move');
    this.render();
  }

  private change(direction: number): void {
    const { id } = ROWS[this.selected];
    if (id === 'keys' || id === 'calibrate' || id === 'back') return;
    this.set(id, this.settings[id] + direction * LIMITS[id].step);
    // Each volume is heard at its new level
    if (id === 'volume') return this.beep();
    if (id === 'sfxVolume') sfx.volume = this.settings.sfxVolume / VOLUME_STEPS;
    if (id === 'hitSound') sfx.hit = HIT_SOUNDS[this.settings.hitSound];
    sfx.play(id === 'sfxVolume' || id === 'hitSound' ? 'perfect' : 'move');
  }

  private set(name: keyof Settings, value: number): void {
    this.settings[name] = clampSetting(name, value);
    saveSetting(name, this.settings[name]);
    this.render();
  }

  private activate(): void {
    const { id } = ROWS[this.selected];
    if (id === 'back') this.close();
    else if (id === 'keys') {
      sfx.play('confirm');
      this.binding = [];
      this.showBinding();
    } else if (id === 'calibrate') {
      sfx.play('confirm');
      void this.startCalibration();
    }
  }

  private render(): void {
    this.root.querySelector('.config-rows')!.innerHTML = ROWS.map(({ id, label }, i) => {
      const classes = `config-row${i === this.selected ? ' selected' : ''}${i < this.printed ? '' : ' pending'}`;
      if (id === 'keys') {
        return `<div class="${classes}" data-row="${i}">
          <span class="config-label">${`${label} `.padEnd(LABEL_WIDTH, '.')}</span>
          <button type="button" class="config-value config-keys" data-activate aria-label="Change keys">${escapeHtml(keyNames(this.keys))}</button>
        </div>`;
      }
      if (id === 'calibrate' || id === 'back') {
        return `<div class="${classes}" data-row="${i}"><button type="button" data-activate>${label}</button></div>`;
      }
      return `<div class="${classes}" data-row="${i}">
        <span class="config-label">${`${label} `.padEnd(LABEL_WIDTH, '.')}</span>
        <button type="button" data-step="-1" aria-label="Lower ${label}">&lt;</button>
        <span class="config-value config-${id}">${shown(this.settings, id)}</span>
        <button type="button" data-step="1" aria-label="Raise ${label}">&gt;</button>
      </div>`;
    }).join('');
    this.root.classList.toggle('unprinted', this.printed === 0);
  }

  private onPointerOver = (event: PointerEvent): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (row && !this.printing && Number(row.dataset.row) !== this.selected) this.select(Number(row.dataset.row));
  };

  private onPointerDown = (event: PointerEvent): void => {
    event.preventDefault();
    // Keeps the game underneath from reading this as a press
    event.stopPropagation();
    const target = event.target as HTMLElement;
    if (this.calibration) {
      const action = target.closest<HTMLElement>('[data-calibration]')?.dataset.calibration;
      if (action) this.finishCalibration(action === 'accept');
      else this.tap(event.timeStamp);
      return;
    }
    if (this.binding) {
      const action = target.closest<HTMLElement>('[data-binding]')?.dataset.binding;
      if (action === 'reset') this.finishBinding(DEFAULT_KEYS);
      else if (action === 'cancel') this.finishBinding(null);
      return;
    }
    if (this.printing) return this.skip();
    const row = target.closest<HTMLElement>('[data-row]');
    if (!row) return;
    this.selected = Number(row.dataset.row);
    const step = target.closest<HTMLElement>('[data-step]');
    if (step) this.change(Number(step.dataset.step));
    else if (target.closest('[data-activate]')) this.activate();
  };

  private bindingKey(event: KeyboardEvent): void {
    if (event.repeat) return;
    const { code } = event;
    if (code === 'Escape') return this.finishBinding(null);
    if (code === 'Backspace' || code === 'Delete') return this.finishBinding(DEFAULT_KEYS);
    if (!assignable(code)) return this.showBinding('that key is already spoken for');
    const taken = this.binding!.findIndex((key) => key.code === code);
    if (taken !== -1) return this.showBinding(`lane ${taken + 1} has that key`);
    this.binding!.push(laneKey(event));
    if (this.binding!.length === DEFAULT_KEYS.length) return this.finishBinding(this.binding);
    sfx.play('move');
    this.showBinding();
  }

  private showBinding(note = ''): void {
    const chosen = this.binding!;
    const lanes = DEFAULT_KEYS.map((_, lane) => chosen[lane]?.label ?? '_').join(' ');
    this.showPanel(`
      <p>press the key for lane ${chosen.length + 1}, from the left</p>
      <p>keys ... <em>${escapeHtml(lanes)}</em></p>
      <p role="status">${note || '&nbsp;'}</p>
      <p class="config-choices">
        <button type="button" data-binding="reset">[del] use ${keyNames(DEFAULT_KEYS).toLowerCase()}</button>
        <button type="button" data-binding="cancel">[esc] cancel</button>
      </p>`);
  }

  /** Leave the key picker, keeping `keys` if any were settled on. */
  private finishBinding(keys: LaneKey[] | null): void {
    this.binding = null;
    this.hidePanel();
    sfx.play(keys ? 'confirm' : 'back');
    if (!keys) return;
    this.keys = keys;
    saveKeys(keys);
    this.render();
  }

  /** Stand a panel where the rows are. */
  private showPanel(html: string): void {
    const panel = this.root.querySelector<HTMLElement>('.config-calibration')!;
    this.root.classList.add('calibrating');
    panel.hidden = false;
    panel.innerHTML = html;
  }

  private hidePanel(): void {
    this.root.classList.remove('calibrating');
    this.root.querySelector<HTMLElement>('.config-calibration')!.hidden = true;
  }

  /** A short tone at the chosen volume, to judge it by. */
  private beep(): void {
    const level = (this.settings.volume / VOLUME_STEPS) * MUSIC_LEVEL;
    if (level === 0) return;
    const context = new AudioContext();
    const tone = context.createOscillator();
    const gain = context.createGain();
    gain.gain.setValueAtTime(level * 0.25, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.12);
    tone.frequency.value = 880;
    tone.connect(gain).connect(context.destination);
    tone.onended = () => void context.close();
    tone.start();
    tone.stop(context.currentTime + 0.12);
  }

  /** Play the metronome and gather taps. Must be called from a click or key press. */
  private async startCalibration(): Promise<void> {
    const context = new AudioContext();
    const player = new SongPlayer(context);
    // Audible even with the music turned right down
    player.volume = Math.max(this.settings.volume / VOLUME_STEPS, 0.5) * MUSIC_LEVEL;
    const run: Calibration = { context, player, errors: [], result: null };
    this.calibration = run;
    this.showCalibration('loading…');
    try {
      await context.resume();
      const buffer = await player.load(OPTIONS.calibration.audio);
      if (this.calibration !== run) return;
      player.play(buffer);
      this.showCalibration();
    } catch (error) {
      console.error(error);
      if (this.calibration === run) this.showCalibration('the metronome could not be loaded');
    }
  }

  private calibrationKey(event: KeyboardEvent): void {
    if (event.repeat) return;
    const offered = this.calibration!.result !== null;
    if (event.code === 'Escape') this.finishCalibration(false);
    else if (!offered) this.tap(event.timeStamp);
    else if (event.code === 'Enter') this.finishCalibration(true);
  }

  private tap(timestamp: number): void {
    const run = this.calibration!;
    const { taps, firstBeat, bpm } = OPTIONS.calibration;
    if (run.result !== null) return;
    const time = run.player.timeAt(timestamp);
    if (time < firstBeat) return;
    run.errors.push(beatError(time, firstBeat, 60 / bpm));
    if (run.errors.length >= taps) {
      run.result = suggestedOffset(run.errors);
      run.player.stop();
    }
    this.showCalibration();
  }

  private showCalibration(note?: string): void {
    const { errors, result } = this.calibration!;
    const { taps } = OPTIONS.calibration;
    if (result !== null) {
      const value = clampSetting('offsetMs', result);
      this.showPanel(`
        <p>suggested offset ... <em>${value > 0 ? '+' : ''}${value}ms</em></p>
        <p>current offset ..... ${shown(this.settings, 'offsetMs')}</p>
        <p class="config-choices">
          <button type="button" data-calibration="accept">[enter] accept</button>
          <button type="button" data-calibration="discard">[esc] discard</button>
        </p>`);
      return;
    }
    this.showPanel(`
      <p>tap any key on each click you hear</p>
      <p>${note ?? `taps ... [${'|'.repeat(errors.length)}${'.'.repeat(taps - errors.length)}]`}</p>
      <p class="config-choices"><button type="button" data-calibration="discard">[esc] cancel</button></p>`);
  }

  private finishCalibration(accept: boolean): void {
    const result = this.calibration?.result;
    this.endCalibration();
    this.hidePanel();
    sfx.play(accept && result != null ? 'confirm' : 'back');
    if (accept && result != null) this.set('offsetMs', result);
  }

  private endCalibration(): void {
    const run = this.calibration;
    if (!run) return;
    this.calibration = null;
    run.player.stop();
    // Give the fade-out time to finish before releasing the audio device
    setTimeout(() => void run.context.close(), 500);
  }

  /** Notes falling to a line level with the pads, taking as long as they will on the field. */
  private drawPreview = (timestamp: number): void => {
    this.frameId = requestAnimationFrame(this.drawPreview);
    const canvas = this.root.querySelector<HTMLCanvasElement>('.config-preview')!;
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const { every, noteHeight, fade } = OPTIONS.preview;
    const accent = this.root.style.getPropertyValue('--accent');
    const hit = height * (0.5 + HIT_ANCHOR);
    const travel = VIEW.approach.tilted / this.settings.speed;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(width / 2 - 1, 0, 2, height);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(0, hit - 1, width, 2);

    const now = timestamp / 1000;
    for (let n = Math.floor((now - fade) / every); n * every <= now + travel; n++) {
      const until = n * every - now;
      const passed = Math.max(-until / fade, 0);
      if (passed >= 1) continue;
      // A note stops on the line and flashes out
      const y = hit * (1 - Math.max(until, 0) / travel);
      ctx.globalAlpha = 1 - passed;
      ctx.fillStyle = `rgb(${accent})`;
      ctx.fillRect(width * 0.1 - passed * 4, y - noteHeight / 2, width * 0.8 + passed * 8, noteHeight);
    }
    ctx.globalAlpha = 1;
  };
}
