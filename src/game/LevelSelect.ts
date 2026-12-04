import type { LineRenderer } from '../lines/LineRenderer';
import type { Chart } from './chart';
import { MENU } from './effectsConfig';
import { OptionsScreen } from './OptionsScreen';
import { RhythmGame } from './RhythmGame';
import { bestScore } from './scores';
import { sfx } from './sfx';
import { songs } from './songs';
import './game.css';

/** Characters taken by a title and the dots leading on from it. */
const NAME_WIDTH = 20;
/** Dots between the other details. */
const LEADER = '.....';
/** Highlight color of the settings when no song is involved. */
const OPTIONS_ACCENT = '201, 204, 211';
/** Shortest time between songs stepped through with the mouse wheel. */
const WHEEL_PAUSE_MS = 120;

export interface LevelSelectOptions {
  container: HTMLElement;
  lines: LineRenderer;
  /** Called once the title screen is back. */
  onClose: () => void;
}

/**
 * The song list. The lines lie straight and still, each song sits on one, and
 * the selected song's line is lit in its color.
 */
export class LevelSelect {
  private root: HTMLDivElement | null = null;
  private listeners = new AbortController();
  /** The highlighted song, or -1 when none is. */
  private selected = -1;
  /** Index of the song in the top row, when there are more songs than rows. */
  private first = 0;
  /** The line under each visible row, top to bottom. */
  private rowLines: number[] = [];
  private wheeledAt = 0;
  /** When the first song starts printing, as a `performance.now()` timestamp. */
  private printAt = 0;
  private readonly printSounds: number[] = [];
  private settings: OptionsScreen | null = null;

  constructor(private readonly options: LevelSelectOptions) {}

  /** Arrange the lines into the menu. Works from the title screen or a finished game. */
  show(): void {
    const { container, lines } = this.options;
    this.listeners = new AbortController();
    const { signal } = this.listeners;

    this.root = document.createElement('div');
    this.root.className = 'songs';
    this.root.innerHTML = `
      <button class="game-button songs-back" type="button">[esc] exit</button>
      <button class="game-button songs-back songs-options" type="button">[o] options</button>
      <div class="songs-list"></div>
    `;
    container.append(this.root);
    this.root.querySelector('.songs-back')!.addEventListener('click', () => void this.close(), { signal });
    this.root.querySelector('.songs-options')!.addEventListener('click', () => this.openOptions(), { signal });
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('wheel', this.onWheel, { signal });
    window.addEventListener('resize', () => this.layout(0), { signal });

    container.classList.add('playing');
    container.style.setProperty('--field-background', '#000000');
    lines.ripples.clear();
    lines.widthScale = 1;
    lines.laneShading = MENU.lineShading;
    lines.setEffect('straight', MENU.enterSeconds);
    this.selected = -1;
    this.printAt = performance.now() + MENU.enterSeconds * 1000;
    this.layout(MENU.enterSeconds);
    this.select(-1, true);
    this.rowLines.forEach((_, slot) => {
      const delay = MENU.enterSeconds * 1000 + slot * MENU.print.stagger;
      this.printSounds.push(window.setTimeout(() => sfx.play('print'), delay));
    });
    // Fades in once the stylesheet has seen it hidden
    requestAnimationFrame(() => requestAnimationFrame(() => this.root?.classList.add('ready')));
  }

  /** Return to the title screen. */
  async close(): Promise<void> {
    const { container, lines, onClose } = this.options;
    sfx.play('back');
    this.remove();
    const rest = lines.restPose();
    container.classList.remove('playing');
    lines.setEffect('wave', MENU.enterSeconds);
    await lines.animateTo(rest, MENU.enterSeconds);
    onClose();
  }

  private openOptions(): void {
    const { container, lines } = this.options;
    sfx.play('confirm');
    this.remove();
    const keys = new AbortController();
    this.settings = new OptionsScreen({
      container,
      lines,
      accent: OPTIONS_ACCENT,
      onClose: () => {
        keys.abort();
        this.settings = null;
        this.show();
      },
    });
    window.addEventListener('keydown', (event) => this.settings?.key(event), { signal: keys.signal });
  }

  private remove(): void {
    for (const timer of this.printSounds.splice(0)) window.clearTimeout(timer);
    this.listeners.abort();
    this.root?.remove();
    this.root = null;
    this.options.lines.ripples.clear();
  }

  /** Spread the lines and work out which of them carry a row. */
  private layout(duration: number): void {
    const { container, lines } = this.options;
    const { spacing, linesPerRow, maxRows, margin } = MENU;
    const height = container.clientHeight;
    const gap = Math.max(spacing, height / (lines.numLines - 2));
    const fit = Math.floor((height - margin) / (gap * linesPerRow));
    const rows = Math.min(songs.length, Math.max(Math.min(fit, maxRows), 1));
    const span = (rows - 1) * linesPerRow;
    const top = Math.round((lines.numLines - span) / 2);
    this.rowLines = Array.from({ length: rows }, (_, i) => top + i * linesPerRow);
    const center = top + span / 2;
    lines.setLanes(this.rowLines);
    void lines.animateTo({ angle: 0, tilt: 0, spacing: gap, center, emphasis: 1 }, duration);

    this.first = Math.min(this.first, songs.length - rows);
    this.render(gap, center, height);
  }

  /** Build the visible rows, each centered on its line. */
  private render(gap: number, center: number, height: number): void {
    const list = this.root!.querySelector<HTMLElement>('.songs-list')!;
    const { signal } = this.listeners;
    list.replaceChildren(
      ...this.rowLines.map((line) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'song';
        row.style.top = `${height / 2 + (line - center) * gap}px`;
        // Rows meet each other, so the whole band around a line can be clicked
        row.style.height = `${gap * MENU.linesPerRow}px`;
        return row;
      }),
    );
    [...list.children].forEach((element, slot) => {
      const row = element as HTMLButtonElement;
      const index = () => this.first + slot;
      row.addEventListener('pointerenter', () => this.select(index()), { signal });
      row.addEventListener('focus', () => this.select(index()), { signal });
      row.addEventListener(
        'pointerleave',
        () => {
          row.blur();
          this.select(-1);
        },
        { signal },
      );
      row.addEventListener('click', () => void this.play(songs[index()]), { signal });
    });
    this.fill();
  }

  /** Put the songs currently in view into the rows. */
  private fill(): void {
    const rows = [...this.root!.querySelectorAll<HTMLButtonElement>('.song')];
    rows.forEach((row, slot) => {
      const song = songs[this.first + slot];
      const best = bestScore(song.id);
      const dots = '.'.repeat(Math.max(NAME_WIDTH - song.title.length - 1, 3));
      const leader = `<span class="song-leader" aria-hidden="true">${LEADER}</span>`;
      const seconds = Math.round((song.endBeat * 60) / song.bpm);
      const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      row.style.setProperty('--accent', song.theme.accent);
      row.classList.toggle('selected', this.first + slot === this.selected);
      row.classList.toggle('more-above', slot === 0 && this.first > 0);
      row.classList.toggle('more-below', slot === rows.length - 1 && this.first + rows.length < songs.length);
      // Rows are rebuilt on every highlight, so the delay counts from where the printing has got to
      const delay = this.printAt + slot * MENU.print.stagger - performance.now();
      const printing =
        delay > -MENU.print.line ? ` printing" style="animation: print ${MENU.print.line}ms steps(32) ${delay}ms both` : '';
      row.innerHTML = `<span class="song-label${printing}">
        <span class="song-name">
          <span class="song-title">${song.title}</span>
          <span class="song-leader" aria-hidden="true">${dots}</span>
        </span>
        <span>${song.bpm}bpm</span>
        ${leader}
        <span aria-label="Duration">${duration}</span>
        ${leader}
        <span class="song-difficulty">${song.difficulty}</span>
        <span class="song-leader" aria-hidden="true">${LEADER.padEnd(LEADER.length + 6 - song.difficulty.length, '.')}</span>
        <span class="song-best" aria-label="Best score">${best ? best.toLocaleString('en-US') : '-----'}</span>
      </span>`;
    });
    const tints = rows.map((_, slot) => {
      const index = this.first + slot;
      return index === this.selected ? songs[index].theme.accent : MENU.grey;
    });
    this.options.lines.palette = {
      lanes: tints,
      laneBrightness: 1,
      horizon: { color: MENU.grey, alpha: 0, width: 1, height: 1 },
    };
  }

  /** Highlight a song and light its line, scrolling to it if needed. -1 clears. */
  private select(index: number, force = false): void {
    if (!this.root || (index === this.selected && !force)) return;
    const { container, lines } = this.options;
    if (index >= 0 && index !== this.selected) sfx.play('move');
    this.selected = index;
    const rows = this.rowLines.length;
    if (index >= 0) this.first = Math.min(Math.max(this.first, index - rows + 1), index);
    this.fill();
    for (const line of this.rowLines) lines.ripples.release(line);

    const theme = songs[index]?.theme;
    if (!theme) return;
    const line = this.rowLines[index - this.first];
    lines.ripples.hold(line, { color: theme.accent, ...MENU.glow });
    const row = this.root.querySelectorAll<HTMLButtonElement>('.song')[index - this.first];
    if (document.activeElement !== row) row.focus({ preventScroll: true });
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape') {
      if (!event.repeat) void this.close();
      return;
    }
    if (event.code === 'KeyO') {
      // Stops the press from reaching the settings it opens
      event.stopImmediatePropagation();
      if (!event.repeat) this.openOptions();
      return;
    }
    const step = { ArrowUp: -1, KeyW: -1, ArrowDown: 1, KeyS: 1 }[event.code];
    if (!step) return;
    event.preventDefault();
    this.step(step);
  };

  /** The way to reach songs scrolled out of view with a mouse. */
  private onWheel = (event: WheelEvent): void => {
    if (!event.deltaY || event.timeStamp - this.wheeledAt < WHEEL_PAUSE_MS) return;
    this.wheeledAt = event.timeStamp;
    this.step(Math.sign(event.deltaY));
  };

  private step(by: number): void {
    // With nothing highlighted, start from the end being moved away from
    if (this.selected < 0) return this.select(by > 0 ? this.first : this.first + this.rowLines.length - 1);
    this.select(Math.min(Math.max(this.selected + by, 0), songs.length - 1));
  }

  /** Must be called straight from a click or key press, so audio may start. */
  private async play(chart: Chart): Promise<void> {
    const { container, lines } = this.options;
    const context = new AudioContext();
    sfx.play('confirm');
    this.remove();
    try {
      await new RhythmGame({ container, lines, context, chart, onExit: () => this.show() }).start();
    } catch (error) {
      console.error(error);
      void context.close();
      this.show();
    }
  }
}
