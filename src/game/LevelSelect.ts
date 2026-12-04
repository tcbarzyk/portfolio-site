import type { LineRenderer } from '../lines/LineRenderer';
import { tempoMap, type Chart } from './chart';
import { MENU } from './effectsConfig';
import { escapeHtml } from './html';
import { importFile } from './importer';
import { imported, loadImported, removeSong } from './library';
import { flags, loadMods, multiplier } from './mods';
import { ModsScreen } from './ModsScreen';
import { OptionsScreen } from './OptionsScreen';
import { RhythmGame } from './RhythmGame';
import { bestScore, bestTags } from './scores';
import { sfx } from './sfx';
import { SongPreview } from './SongPreview';
import { songs as builtIn } from './songs';
import './game.css';

/** Characters taken by a title and the dots leading on from it. */
const NAME_WIDTH = 20;
/** Dots between the other details. */
const LEADER = '.....';
/** Longest title shown whole, leaving room for a few dots after it. */
const TITLE_WIDTH = NAME_WIDTH - 4;
/** Highlight color of the settings and mods, when no song is involved. */
const PANEL_ACCENT = '201, 204, 211';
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
  /** The settings or the mods, while one of them has the screen. */
  private panel: OptionsScreen | ModsScreen | null = null;
  /** The built-in songs, then the imported ones. */
  private songs: Chart[] = [...builtIn, ...imported()];
  private importing = false;
  private readonly preview = new SongPreview();
  /** News about an import or removal, shown until another song is highlighted. */
  private message = '';
  /** Id of the song that a second press of Delete will remove. */
  private doomed: string | null = null;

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
      <button class="game-button songs-back songs-import" type="button">[i] import</button>
      <button class="game-button songs-back songs-modifiers" type="button">[m] mods</button>
      <button class="songs-prompt" type="button" hidden></button>
      <input class="songs-file" type="file" accept=".osz,.zip" multiple hidden>
      <div class="songs-list"></div>
      <p class="songs-status" role="status"></p>
    `;
    container.append(this.root);
    this.root.querySelector('.songs-back')!.addEventListener('click', () => void this.close(), { signal });
    this.root.querySelector('.songs-options')!.addEventListener('click', () => this.open(OptionsScreen), { signal });
    for (const opener of this.root.querySelectorAll('.songs-modifiers, .songs-prompt')) {
      opener.addEventListener('click', () => this.open(ModsScreen), { signal });
    }
    this.showMods();
    const input = this.root.querySelector<HTMLInputElement>('.songs-file')!;
    this.root.querySelector('.songs-import')!.addEventListener('click', () => input.click(), { signal });
    input.addEventListener(
      'change',
      () => {
        void this.importFiles([...input.files!]);
        // So choosing the same file again counts as a change
        input.value = '';
      },
      { signal },
    );
    window.addEventListener('dragover', this.onDragOver, { signal });
    window.addEventListener('drop', this.onDrop, { signal });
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
    this.doomed = null;
    this.songs = [...builtIn, ...imported()];
    this.printAt = performance.now() + MENU.enterSeconds * 1000;
    this.layout(MENU.enterSeconds);
    this.select(-1, true);
    this.rowLines.forEach((_, slot) => {
      const delay = MENU.enterSeconds * 1000 + slot * MENU.print.stagger;
      this.printSounds.push(window.setTimeout(() => sfx.play('print'), delay));
    });
    // Fades in once the stylesheet has seen it hidden
    requestAnimationFrame(() => requestAnimationFrame(() => this.root?.classList.add('ready')));
    void this.refresh();
  }

  /** Read the imported songs again, and rebuild the list if they have changed. */
  private async refresh(): Promise<void> {
    const list = [...builtIn, ...(await loadImported())];
    if (!this.root) return;
    const ids = (charts: Chart[]) => charts.map((chart) => chart.id).join();
    if (ids(list) === ids(this.songs)) return;
    const highlighted = this.songs[this.selected]?.id;
    this.songs = list;
    this.selected = list.findIndex((song) => song.id === highlighted);
    this.options.lines.ripples.clear();
    // If the lines are still on their way in, they carry on to their new places
    this.layout(Math.max(this.printAt - performance.now(), 0) / 1000);
    this.select(this.selected, true);
  }

  private async importFiles(files: File[]): Promise<void> {
    if (files.length === 0 || this.importing) return;
    this.importing = true;
    const added: string[] = [];
    const skipped: string[] = [];
    for (const file of files) {
      this.say(`importing ${file.name}...`);
      try {
        const report = await importFile(file);
        added.push(...report.added);
        skipped.push(...report.skipped);
      } catch (error) {
        console.error(error);
        const full = error instanceof DOMException && error.name === 'QuotaExceededError';
        skipped.push(full ? 'not enough storage space' : error instanceof Error ? error.message : 'could not be read');
      }
    }
    this.importing = false;
    await this.refresh();
    const first = this.songs.findIndex((song) => song.id === added[0]);
    if (first >= 0) this.select(first, true);
    const reasons = [...new Set(skipped)];
    const parts = [added.length > 0 ? `added ${added.length} ${added.length === 1 ? 'song' : 'songs'}` : 'nothing added'];
    if (skipped.length > 0) parts.push(`skipped ${skipped.length}: ${reasons.join(', ')}`);
    this.say(parts.join(' / '));
  }

  /** Remove an imported song, once asked twice. */
  private async deleteSelected(): Promise<void> {
    const song = this.songs[this.selected];
    if (!song?.imported) return;
    if (this.doomed !== song.id) {
      this.doomed = song.id;
      return this.showStatus();
    }
    this.doomed = null;
    try {
      await removeSong(song.id);
    } catch (error) {
      console.error(error);
      return this.say('could not remove the song');
    }
    await this.refresh();
    this.say(`removed ${song.title}`);
  }

  private say(message: string): void {
    this.message = message;
    this.showStatus();
  }

  /** The line at the bottom: a warning, news, or more about the highlighted song. */
  private showStatus(): void {
    const status = this.root?.querySelector('.songs-status');
    if (!status) return;
    const song = this.songs[this.selected];
    if (song && this.doomed === song.id) status.textContent = `press delete again to remove ${song.title}`;
    else if (this.message) status.textContent = this.message;
    else if (!song?.imported) status.textContent = '';
    else status.textContent = [song.detail, song.mapper && `mapped by ${song.mapper}`, '[del] remove'].filter(Boolean).join(' / ');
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

  /** Hand the screen to the settings or the mods, and take it back when they close. */
  private open(Screen: typeof OptionsScreen | typeof ModsScreen): void {
    const { container, lines } = this.options;
    sfx.play('confirm');
    this.remove();
    const keys = new AbortController();
    this.panel = new Screen({
      container,
      lines,
      accent: PANEL_ACCENT,
      onClose: () => {
        keys.abort();
        this.panel = null;
        this.show();
      },
    });
    window.addEventListener('keydown', (event) => this.panel?.key(event), { signal: keys.signal });
  }

  /** Write the mods in use above the list, as flags on the command to play. */
  private showMods(): void {
    const prompt = this.root!.querySelector<HTMLElement>('.songs-prompt')!;
    const mods = loadMods();
    prompt.hidden = mods.size === 0;
    const worth = mods.has('auto') ? 'not saved' : `x${multiplier(mods).toFixed(2)}`;
    prompt.innerHTML = `$ play${flags(mods)} <span>${worth}</span>`;
  }

  /** Take the menu off the screen. */
  private remove(): void {
    this.preview.stop();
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
    const rows = Math.min(this.songs.length, Math.max(Math.min(fit, maxRows), 1));
    const span = (rows - 1) * linesPerRow;
    const top = Math.round((lines.numLines - span) / 2);
    this.rowLines = Array.from({ length: rows }, (_, i) => top + i * linesPerRow);
    const center = top + span / 2;
    lines.setLanes(this.rowLines);
    void lines.animateTo({ angle: 0, tilt: 0, spacing: gap, center, emphasis: 1 }, duration);

    this.first = Math.min(this.first, this.songs.length - rows);
    // The command sits where a row above the first would
    const above = height / 2 + (this.rowLines[0] - center - linesPerRow) * gap;
    this.root!.querySelector<HTMLElement>('.songs-prompt')!.style.top = `${Math.max(above, 16)}px`;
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
      row.addEventListener('click', () => void this.play(this.songs[index()]), { signal });
    });
    this.fill();
  }

  /** Put the songs currently in view into the rows. */
  private fill(): void {
    const rows = [...this.root!.querySelectorAll<HTMLButtonElement>('.song')];
    rows.forEach((row, slot) => {
      const song = this.songs[this.first + slot];
      const best = bestScore(song.id);
      const title = song.title.length > TITLE_WIDTH ? `${song.title.slice(0, TITLE_WIDTH - 2)}..` : song.title;
      const dots = '.'.repeat(Math.max(NAME_WIDTH - title.length - 1, 3));
      /** Dots following a detail, more after a short one so the columns line up. */
      const leader = (shown: string, width: number) =>
        `<span class="song-leader" aria-hidden="true">${LEADER.padEnd(LEADER.length + width - shown.length, '.')}</span>`;
      const tempo = tempoMap(song);
      const bpm = `${Math.round(tempo.mainBpm(song.endBeat))}bpm`;
      const seconds = Math.round(tempo.secondsAt(song.endBeat));
      const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      row.style.setProperty('--accent', song.theme.accent);
      row.classList.toggle('selected', this.first + slot === this.selected);
      row.classList.toggle('more-above', slot === 0 && this.first > 0);
      row.classList.toggle('more-below', slot === rows.length - 1 && this.first + rows.length < this.songs.length);
      // Rows are rebuilt on every highlight, so the delay counts from where the printing has got to
      const delay = this.printAt + slot * MENU.print.stagger - performance.now();
      const printing =
        delay > -MENU.print.line ? ` printing" style="animation: print ${MENU.print.line}ms steps(32) ${delay}ms both` : '';
      row.innerHTML = `<span class="song-label${printing}">
        <span class="song-name">
          <span class="song-title">${escapeHtml(title)}</span>
          <span class="song-leader" aria-hidden="true">${dots}</span>
        </span>
        <span>${bpm}</span>
        ${leader(bpm, 6)}
        <span aria-label="Duration">${duration}</span>
        ${leader(duration, 4)}
        <span class="song-difficulty">${song.difficulty}</span>
        ${leader(song.difficulty, 6)}
        <span class="song-best" aria-label="Best score">${best ? best.toLocaleString('en-US') : '-----'}</span>
        <span class="song-tags">${best ? escapeHtml(bestTags(song.id)) : ''}</span>
      </span>`;
    });
    const tints = rows.map((_, slot) => {
      const index = this.first + slot;
      return index === this.selected ? this.songs[index].theme.accent : MENU.grey;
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
    if (index >= 0 && index !== this.selected) {
      sfx.play('move');
      if (!this.importing) this.message = '';
    }
    if (index !== this.selected) this.doomed = null;
    this.selected = index;
    const rows = this.rowLines.length;
    if (index >= 0) this.first = Math.min(Math.max(this.first, index - rows + 1), index);
    this.fill();
    this.showStatus();
    this.preview.play(this.songs[index]);
    for (const line of this.rowLines) lines.ripples.release(line);

    const theme = this.songs[index]?.theme;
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
      if (!event.repeat) this.open(OptionsScreen);
      return;
    }
    if (event.code === 'KeyM') {
      event.stopImmediatePropagation();
      if (!event.repeat) this.open(ModsScreen);
      return;
    }
    if (event.code === 'KeyI') {
      event.preventDefault();
      if (!event.repeat) this.root!.querySelector<HTMLInputElement>('.songs-file')!.click();
      return;
    }
    if (event.code === 'Delete' || event.code === 'Backspace') {
      event.preventDefault();
      if (!event.repeat) void this.deleteSelected();
      return;
    }
    const step = { ArrowUp: -1, KeyW: -1, ArrowDown: 1, KeyS: 1 }[event.code];
    if (!step) return;
    event.preventDefault();
    this.step(step);
  };

  private onDragOver = (event: DragEvent): void => {
    // Without this the browser would open a dropped file in place of the page
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  };

  private onDrop = (event: DragEvent): void => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    void this.importFiles([...event.dataTransfer.files]);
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
    this.select(Math.min(Math.max(this.selected + by, 0), this.songs.length - 1));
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
