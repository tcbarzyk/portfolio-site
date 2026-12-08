import type { LineRenderer } from '../lines/LineRenderer';
import { listRows, sectionKey, sections, type Row, type SongSet } from './catalog';
import type { Chart } from './chart';
import { MENU } from './effectsConfig';
import { escapeHtml } from './html';
import { importFile } from './importer';
import { builtin, loadBuiltin } from './builtin';
import { imported, loadImported, removeSong } from './library';
import { loadMenu, saveMenu } from './menuMemory';
import { flags, loadMods, multiplier } from './mods';
import { ModsScreen } from './ModsScreen';
import { OptionsScreen } from './OptionsScreen';
import { blend } from './palette';
import { RhythmGame } from './RhythmGame';
import { sfx } from './sfx';
import { SongPreview } from './SongPreview';
import { rowContent, rowStatus } from './songRow';
import './game.css';

/** Highlight color of the settings, mods and headings, when no song is involved. */
const PANEL_ACCENT = '201, 204, 211';
/** Longest search worth typing. */
const QUERY_LIMIT = 30;

export interface LevelSelectOptions {
  container: HTMLElement;
  lines: LineRenderer;
  /** Called once the title screen is back. */
  onClose: () => void;
}

const MAPS_URL = 'https://osu.ppy.sh/beatmapsets?m=3';

/**
 * The song list. The lines lie straight and still, each row sits on one, and
 * the highlighted row's line is lit in its color. Rows scroll with the lines.
 */
export class LevelSelect {
  private root: HTMLDivElement | null = null;
  private listeners = new AbortController();
  private catalog = sections(builtin(), imported());
  private rows: Row[] = [];
  private readonly memory = loadMenu();
  /** What is being searched for, or null when not searching. */
  private query: string | null = null;
  /** The lines under the places for rows, top to bottom, including one more for a row coming into view. */
  private slotLines: number[] = [];
  /** Rows that fit on the screen at once. */
  private visible = 1;
  /** Distance between lines in pixels, and the line mid-screen when the list rests at its top. */
  private gap: number = MENU.spacing;
  private center = 0;
  /** How far the list is scrolled, in rows, and where it is headed. */
  private scroll = 0;
  private goal = 0;
  private frameId = 0;
  private frameAt = 0;
  private settleTimer: number | undefined;
  /** What the places currently show, so they are only rebuilt when it changes. */
  private drawn = { base: -1, scroll: -1 };
  /** The line lit for the highlighted row. */
  private lit: number | null = null;
  /** When the first row starts printing, as a `performance.now()` timestamp. */
  private printAt = 0;
  private readonly printSounds: number[] = [];
  /** The settings or the mods, while one of them has the screen. */
  private panel: OptionsScreen | ModsScreen | null = null;
  private importing = false;
  private readonly preview = new SongPreview();
  /** News about an import or removal, shown until another row is highlighted. */
  private message = '';
  /** Key of the row that a second press of Delete will remove. */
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
      <button class="game-button songs-back songs-search" type="button">[/] search</button>
      <button class="game-button songs-back songs-more" type="button">[g] get maps</button>
      <button class="songs-prompt" type="button" hidden></button>
      <input class="songs-file" type="file" accept=".osz,.zip" multiple hidden>
      <div class="songs-list"></div>
      <button class="songs-pinned" type="button" tabindex="-1" hidden></button>
      <div class="songs-scroll" aria-hidden="true" hidden><div class="songs-thumb"></div></div>
      <p class="songs-status" role="status"></p>
    `;
    container.append(this.root);
    const on = (selector: string, action: () => void) => {
      const button = this.root!.querySelector<HTMLElement>(selector)!;
      button.addEventListener(
        'click',
        (event) => {
          // Left focused after a mouse click, it would take the next Enter for itself
          if ((event as MouseEvent).detail > 0) button.blur();
          action();
        },
        { signal },
      );
    };
    const input = this.root.querySelector<HTMLInputElement>('.songs-file')!;
    on('.songs-back', () => void this.close());
    on('.songs-options', () => this.open(OptionsScreen));
    on('.songs-modifiers', () => this.open(ModsScreen));
    on('.songs-import', () => input.click());
    on('.songs-search', () => this.search(this.query === null ? '' : null));
    on('.songs-prompt', () => (this.query === null ? this.open(ModsScreen) : this.search(null)));
    on('.songs-pinned', () => this.revealPinned());
    on('.songs-more', () => this.getMaps());
    input.addEventListener(
      'change',
      () => {
        void this.importFiles([...input.files!]);
        // So choosing the same file again counts as a change
        input.value = '';
      },
      { signal },
    );
    const list = this.root.querySelector<HTMLElement>('.songs-list')!;
    list.addEventListener('pointermove', (event) => this.point(event), { signal });
    list.addEventListener('click', (event) => this.click(event), { signal });
    this.root.querySelector<HTMLElement>('.songs-scroll')!.addEventListener('pointerdown', this.onDragScroll, { signal });
    window.addEventListener('dragover', this.onDragOver, { signal });
    window.addEventListener('drop', this.onDrop, { signal });
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('wheel', this.onWheel, { signal });
    // No music from a window you have clicked away from
    window.addEventListener('blur', () => this.preview.stop(), { signal });
    window.addEventListener('focus', () => this.listen(), { signal });
    window.addEventListener(
      'resize',
      () => {
        this.layout(0);
        this.reveal();
      },
      { signal },
    );

    container.classList.add('playing');
    container.style.setProperty('--field-background', '#000000');
    lines.ripples.clear();
    lines.widthScale = 1;
    lines.laneShading = MENU.lineShading;
    lines.setEffect('straight', MENU.enterSeconds);
    this.query = null;
    this.doomed = null;
    if (!this.importing) this.message = '';
    this.catalog = sections(builtin(), imported());
    this.build();
    this.printAt = performance.now() + MENU.enterSeconds * 1000;
    this.scroll = this.goal = 0;
    this.layout(MENU.enterSeconds);
    this.reveal();
    this.scroll = this.goal;
    this.layout(MENU.enterSeconds);
    this.showPrompt();
    this.showStatus();
    this.listen();
    for (let slot = 0; slot < Math.min(this.visible, this.rows.length); slot++) {
      const delay = MENU.enterSeconds * 1000 + slot * MENU.print.stagger;
      this.printSounds.push(window.setTimeout(() => sfx.play('print'), delay));
    }
    // Fades in once the stylesheet has seen it hidden
    requestAnimationFrame(() => requestAnimationFrame(() => this.root?.classList.add('ready')));
    this.frameAt = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
    void this.refresh();
  }

  /** Read the songs again, and rebuild the list if they have changed. */
  private async refresh(): Promise<void> {
    const [shipped, stored] = await Promise.all([loadBuiltin(), loadImported()]);
    if (!this.root) return;
    const next = sections(shipped, stored);
    const ids = (all: typeof next) => all.flatMap((section) => section.sets.flatMap((set) => set.charts.map((chart) => chart.id))).join();
    if (ids(next) === ids(this.catalog)) return;
    this.catalog = next;
    this.update();
    this.reveal();
    this.listen();
  }

  /** Open osu!'s list of mania maps, to download and then import. */
  private getMaps(): void {
    window.open(MAPS_URL, '_blank', 'noopener,noreferrer');
    this.say('download a 4K map, then press [i] to import it');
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
    // Opens the first song brought in
    const set = this.sets().find((candidate) => candidate.charts.some((chart) => chart.id === added[0]));
    if (set && this.root) {
      this.query = null;
      this.showPrompt();
      this.unfold(set.section);
      this.memory.open = set.key;
      this.memory.selected = set.key;
      this.update();
      this.reveal(true);
      this.listen();
    }
    const reasons = [...new Set(skipped)];
    const parts = [added.length > 0 ? `added ${added.length} ${added.length === 1 ? 'difficulty' : 'difficulties'}` : 'nothing added'];
    if (skipped.length > 0) parts.push(`skipped ${skipped.length}: ${reasons.join(', ')}`);
    this.say(parts.join(' / '));
  }

  /** Remove an imported song or one difficulty of it, once asked twice. */
  private async deleteSelected(): Promise<void> {
    const row = this.selectedRow();
    if (!row || (row.kind !== 'set' && row.kind !== 'chart') || row.section.id === 'builtin') return;
    if (this.doomed !== row.key) {
      this.doomed = row.key;
      return this.showStatus();
    }
    this.doomed = null;
    const charts = row.kind === 'chart' ? [row.chart] : row.set.charts;
    const index = this.rows.indexOf(row);
    try {
      for (const chart of charts) await removeSong(chart.id);
    } catch (error) {
      console.error(error);
      return this.say('could not remove the song');
    }
    await this.refresh();
    if (!this.root) return;
    // The highlight stays about where it was
    if (!this.selectedRow()) this.memory.selected = this.rows[Math.min(index, this.rows.length - 1)]?.key ?? null;
    this.update();
    this.reveal();
    this.listen();
    const title = row.set.title;
    this.say(row.kind === 'chart' ? `removed a difficulty of ${title}` : `removed ${title}`);
  }

  private say(message: string): void {
    this.message = message;
    this.showStatus();
  }

  /** The line at the bottom: a warning, news, or more about the highlighted row. */
  private showStatus(): void {
    const status = this.root?.querySelector('.songs-status');
    if (!status) return;
    const row = this.selectedRow();
    if (row && this.doomed === row.key && (row.kind === 'set' || row.kind === 'chart')) {
      status.textContent = `press delete again to remove ${row.set.title}`;
    } else status.textContent = this.message || (row ? rowStatus(row) : '');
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

  /** The command above the list: the search being typed, or the mods in use. */
  private showPrompt(): void {
    const prompt = this.root!.querySelector<HTMLElement>('.songs-prompt')!;
    const mods = loadMods();
    prompt.hidden = this.query === null && mods.size === 0;
    prompt.classList.toggle('searching', this.query !== null);
    if (this.query !== null) {
      const found = this.rows.reduce((sum, row) => sum + (row.kind === 'section' ? row.section.sets.length : 0), 0);
      const count = this.query.trim() ? `${found} ${found === 1 ? 'match' : 'matches'}` : '[esc] done';
      prompt.innerHTML = `$ find ${escapeHtml(this.query)}<i class="songs-caret"></i> <span>${count}</span>`;
    } else {
      const worth = mods.has('auto') ? 'not saved' : `x${multiplier(mods).toFixed(2)}`;
      prompt.innerHTML = `$ play${flags(mods)} <span>${worth}</span>`;
    }
  }

  /** Take the menu off the screen. */
  private remove(): void {
    this.preview.stop();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.settleTimer);
    for (const timer of this.printSounds.splice(0)) window.clearTimeout(timer);
    this.listeners.abort();
    this.root?.remove();
    this.root = null;
    this.lit = null;
    this.options.lines.ripples.clear();
  }

  private sets(): SongSet[] {
    return this.catalog.flatMap((section) => section.sets);
  }

  private selectedRow(): Row | undefined {
    return this.rows.find((row) => row.key === this.memory.selected);
  }

  private build(): void {
    const { closed, open } = this.memory;
    this.rows = listRows(this.catalog, { closed: new Set(closed), open, query: this.query });
  }

  /** Rebuild the list after something about it has changed, and draw it. */
  private update(): void {
    this.build();
    this.goal = this.clamped(this.goal);
    this.scroll = this.clamped(this.scroll);
    this.drawn.base = -1;
    saveMenu(this.memory);
    this.place();
    this.showStatus();
  }

  private clamped(scroll: number): number {
    return Math.min(Math.max(scroll, 0), Math.max(this.rows.length - this.visible, 0));
  }

  /** Spread the lines and work out where the rows can go. */
  private layout(duration: number): void {
    const { container, lines } = this.options;
    const { spacing, linesPerRow, maxRows, margin } = MENU;
    const height = container.clientHeight;
    this.gap = Math.max(spacing, height / (lines.numLines - 2));
    const fit = Math.floor((height - margin) / (this.gap * linesPerRow));
    this.visible = Math.max(Math.min(fit, maxRows), 1);
    const span = (this.visible - 1) * linesPerRow;
    const top = Math.round((lines.numLines - span) / 2);
    this.slotLines = Array.from({ length: this.visible + 1 }, (_, i) => top + i * linesPerRow);
    this.center = top + span / 2;
    this.goal = this.clamped(this.goal);
    this.scroll = this.clamped(this.scroll);
    lines.setLanes(this.slotLines);
    lines.ripples.clear();
    this.lit = null;
    const center = this.center + (this.scroll % 1) * linesPerRow;
    void lines.animateTo({ angle: 0, tilt: 0, spacing: this.gap, center, emphasis: 1 }, duration);

    const list = this.root!.querySelector<HTMLElement>('.songs-list')!;
    list.replaceChildren(
      ...this.slotLines.map((_, slot) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'song';
        row.tabIndex = -1;
        row.dataset.slot = String(slot);
        // Rows meet each other, so the whole band around a line can be clicked
        row.style.height = `${this.gap * linesPerRow}px`;
        return row;
      }),
    );

    // The pinned heading sits a row above the list, and the command a row above that
    const row = this.gap * linesPerRow;
    const first = height / 2 - (span / 2) * this.gap;
    this.root!.querySelector<HTMLElement>('.songs-pinned')!.style.top = `${first - row}px`;
    this.root!.querySelector<HTMLElement>('.songs-prompt')!.style.top = `${Math.max(first - 2 * row, 16)}px`;
    const track = this.root!.querySelector<HTMLElement>('.songs-scroll')!;
    track.style.top = `${first - row / 2}px`;
    track.style.height = `${row * this.visible}px`;

    this.drawn = { base: -1, scroll: this.scroll };
    this.place(false);
  }

  /** Put the rows and their lines where the scrolling has got to. `move` is false if the lines are already headed there. */
  private place(move = true): void {
    if (!this.root) return;
    const { lines, container } = this.options;
    const { linesPerRow } = MENU;
    const base = Math.floor(this.scroll + 1e-6);
    const part = Math.max(this.scroll - base, 0);
    const center = this.center + part * linesPerRow;
    if (move && this.scroll !== this.drawn.scroll) void lines.animateTo({ center }, 0);
    const slots = [...this.root.querySelectorAll<HTMLElement>('.song')];
    slots.forEach((element, slot) => {
      element.style.top = `${container.clientHeight / 2 + (this.slotLines[slot] - center) * this.gap}px`;
      const shown = this.shown(slot - part);
      element.style.opacity = String(shown);
      // One barely there shouldn't be clicked by accident
      element.style.pointerEvents = shown < 0.5 ? 'none' : '';
    });
    if (base !== this.drawn.base) this.fill(base, slots);
    this.drawn = { base, scroll: this.scroll };
    this.tint(base, part);
    this.light();
    this.showPinned();
    this.showScroll();
  }

  /** How much of a row shows at `position` rows below the top of the list, fading at either end. */
  private shown(position: number): number {
    return Math.min(Math.max(Math.min(1 + position, this.visible - position), 0), 1);
  }

  /** Write the rows from `base` on into the places for them. */
  private fill(base: number, slots: HTMLElement[]): void {
    slots.forEach((element, slot) => {
      const row = this.rows[base + slot];
      element.hidden = !row;
      if (!row) return;
      const song = row.kind === 'set' ? row.set.charts[0] : row.kind === 'chart' ? row.chart : null;
      element.style.setProperty('--accent', song?.theme.accent ?? PANEL_ACCENT);
      element.className = `song song-${row.kind}-row${row.key === this.memory.selected ? ' selected' : ''}`;
      if (row.kind === 'section' || row.kind === 'set') element.setAttribute('aria-expanded', String(row.open));
      else element.removeAttribute('aria-expanded');
      // Rows are rebuilt on every change, so the delay counts from where the printing has got to
      const delay = this.printAt + slot * MENU.print.stagger - performance.now();
      const printing =
        delay > -MENU.print.line ? ` printing" style="animation: print ${MENU.print.line}ms steps(32) ${delay}ms both` : '';
      element.innerHTML = `<span class="song-label${printing}">${rowContent(row)}</span>`;
    });
  }

  /** Color the line under each place: grey for a row, its own color if highlighted. */
  private tint(base: number, part: number): void {
    const tints = this.slotLines.map((_, slot) => {
      const row = this.rows[base + slot];
      if (!row) return MENU.spent;
      const accent = row.kind === 'set' ? row.set.charts[0].theme.accent : row.kind === 'chart' ? row.chart.theme.accent : PANEL_ACCENT;
      const color = row.key === this.memory.selected ? accent : MENU.grey;
      return blend(MENU.spent, color, this.shown(slot - part));
    });
    this.options.lines.palette = {
      lanes: tints,
      laneBrightness: 1,
      horizon: { color: MENU.grey, alpha: 0, width: 1, height: 1 },
    };
  }

  /** Hold a light on the line under the highlighted row, if it is in view. */
  private light(): void {
    const { ripples } = this.options.lines;
    const index = this.rows.findIndex((row) => row.key === this.memory.selected);
    const slot = index - this.drawn.base;
    const row = this.rows[index];
    const line = row && slot >= 0 && slot <= this.visible && this.shown(index - this.scroll) > 0.5 ? this.slotLines[slot] : null;
    if (line === this.lit) return;
    // A light following its row from line to line doesn't fade in afresh
    const moved = this.lit !== null && line !== null;
    if (this.lit !== null) ripples.release(this.lit);
    this.lit = line;
    if (line === null) return;
    const color = row.kind === 'set' ? row.set.charts[0].theme.accent : row.kind === 'chart' ? row.chart.theme.accent : PANEL_ACCENT;
    ripples.hold(line, { color, ...MENU.glow, ...(moved && this.scroll !== this.goal ? { fadeIn: 1e-3 } : {}) });
  }

  /** The heading of the section being scrolled through, once its own has gone off the top. */
  private pinned(): number {
    const top = this.rows[Math.round(this.scroll)];
    if (!top) return -1;
    const index = this.rows.findIndex((row) => row.key === sectionKey(top.section.id));
    return index >= 0 && index < this.scroll - 0.9 ? index : -1;
  }

  private showPinned(): void {
    const element = this.root!.querySelector<HTMLElement>('.songs-pinned')!;
    const row = this.rows[this.pinned()];
    element.hidden = !row;
    if (row) element.innerHTML = `<span class="song-label">${rowContent(row)}</span>`;
  }

  private revealPinned(): void {
    const index = this.pinned();
    if (index < 0) return;
    this.goal = this.clamped(index);
    this.select(this.rows[index].key);
  }

  private showScroll(): void {
    const track = this.root!.querySelector<HTMLElement>('.songs-scroll')!;
    track.hidden = this.rows.length <= this.visible;
    if (track.hidden) return;
    const thumb = track.firstElementChild as HTMLElement;
    thumb.style.height = `${(this.visible / this.rows.length) * 100}%`;
    thumb.style.top = `${(this.scroll / this.rows.length) * 100}%`;
  }

  private tick = (now: number): void => {
    const dt = Math.min((now - this.frameAt) / 1000, 0.1);
    this.frameAt = now;
    if (this.scroll !== this.goal) {
      this.scroll += (this.goal - this.scroll) * (1 - Math.exp(-dt / MENU.scrollEase));
      if (Math.abs(this.goal - this.scroll) < 0.002) this.scroll = this.goal;
      this.place();
    }
    this.frameId = requestAnimationFrame(this.tick);
  };

  /** Highlight a row. */
  private select(key: string | null): void {
    if (key !== this.memory.selected) {
      sfx.play('move');
      if (!this.importing) this.message = '';
      this.doomed = null;
    }
    this.memory.selected = key;
    this.update();
    this.listen();
  }

  /** Preview the highlighted song. Moving among its difficulties doesn't start it over. */
  private listen(): void {
    // The list can be rebuilt while the window is away, which mustn't start the music again
    if (!document.hasFocus()) return this.preview.stop();
    const row = this.selectedRow();
    if (row?.kind === 'set') this.preview.play(row.set.charts[0], row.set.key);
    else if (row?.kind === 'chart') this.preview.play(row.chart, row.set.key);
    else this.preview.stop();
  }

  /** Scroll just far enough to show the highlighted row, and what it has opened beneath it. */
  private reveal(opened = false): void {
    const index = this.rows.findIndex((row) => row.key === this.memory.selected);
    if (index < 0) return;
    let last = index;
    const row = this.rows[index];
    if (opened && row.kind === 'set') last = index + (row.open ? row.set.charts.length : 0);
    if (opened && row.kind === 'section' && row.open) last = index + row.section.sets.length;
    const lowest = Math.min(last - this.visible + 1, index);
    this.goal = this.clamped(Math.min(Math.max(this.goal, lowest), index));
  }

  private unfold(id: string): void {
    this.memory.closed = this.memory.closed.filter((closed) => closed !== id);
  }

  /** Open or close a section or a song. */
  private toggle(row: Row, open: boolean): void {
    if (row.kind === 'section') {
      // Nothing folds while searching
      if (this.query?.trim()) return;
      this.unfold(row.section.id);
      if (!open) this.memory.closed.push(row.section.id);
    } else if (row.kind === 'set') {
      this.memory.open = open ? row.set.key : null;
    } else return;
    sfx.play(open ? 'confirm' : 'back');
    this.memory.selected = row.key;
    this.doomed = null;
    this.update();
    if (open) this.reveal(true);
    this.listen();
  }

  /** What a click or Enter does to a row. */
  private activate(row: Row): void {
    if (row.kind === 'section') this.toggle(row, !row.open);
    else if (row.kind === 'hint') this.root!.querySelector<HTMLInputElement>('.songs-file')!.click();
    else if (row.kind === 'chart') void this.play(row.chart, row.key);
    else if (row.set.charts.length > 1) this.toggle(row, !row.open);
    else void this.play(row.set.charts[0], row.key);
  }

  private rowAt(event: Event): Row | undefined {
    const slot = (event.target as HTMLElement).closest<HTMLElement>('[data-slot]');
    return slot ? this.rows[this.drawn.base + Number(slot.dataset.slot)] : undefined;
  }

  private point(event: PointerEvent): void {
    const row = this.rowAt(event);
    if (row && row.kind !== 'hint' && row.key !== this.memory.selected) this.select(row.key);
  }

  private click(event: MouseEvent): void {
    const row = this.rowAt(event);
    if (row) this.activate(row);
  }

  /** Right opens what is highlighted; left closes it, or goes back out to what holds it. */
  private sideways(open: boolean): void {
    const row = this.selectedRow();
    if (!row) return;
    if (open) {
      if (row.kind === 'section' && !row.open) this.toggle(row, true);
      else if (row.kind === 'set' && !row.open && row.set.charts.length > 1) this.toggle(row, true);
      else this.step(1);
    } else if (row.kind === 'chart') {
      const set = this.rows.find((candidate) => candidate.key === row.set.key);
      if (!set) return;
      this.toggle(set, false);
      this.reveal();
    } else if ((row.kind === 'section' || row.kind === 'set') && row.open) {
      this.toggle(row, false);
    } else if (row.kind !== 'section') {
      this.select(sectionKey(row.section.id));
      this.reveal();
    }
  }

  /** Move the highlight up or down by `by` rows. */
  private step(by: number): void {
    if (this.rows.length === 0) return;
    const index = this.rows.findIndex((row) => row.key === this.memory.selected);
    // With nothing highlighted, start from the top of what is in view
    let next = index < 0 ? Math.round(this.goal) : Math.min(Math.max(index + by, 0), this.rows.length - 1);
    if (this.rows[next]?.kind === 'hint' && next + Math.sign(by) < this.rows.length) next += Math.sign(by);
    this.select(this.rows[next].key);
    this.reveal();
  }

  /** Start, change or (with null) end a search. */
  private search(query: string | null): void {
    this.query = query;
    this.goal = this.scroll = 0;
    this.build();
    // The first song found is highlighted, ready to play
    if (query?.trim()) this.memory.selected = this.rows.find((row) => row.kind === 'set')?.key ?? null;
    this.drawn.scroll = -1;
    this.update();
    if (!query?.trim()) this.reveal();
    this.showPrompt();
    this.listen();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    const searching = this.query !== null;
    if (code === 'Escape') {
      if (event.repeat) return;
      if (searching) {
        sfx.play('back');
        this.search(null);
      } else void this.close();
      return;
    }
    const moves: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -this.visible, PageDown: this.visible };
    if (!searching) Object.assign(moves, { KeyW: -1, KeyS: 1 });
    if (code in moves) {
      event.preventDefault();
      return this.step(moves[code]);
    }
    if (code === 'Home' || code === 'End') {
      event.preventDefault();
      return this.step(code === 'Home' ? -this.rows.length : this.rows.length);
    }
    if (code === 'ArrowLeft' || code === 'ArrowRight' || (!searching && (code === 'KeyA' || code === 'KeyD'))) {
      event.preventDefault();
      return this.sideways(code === 'ArrowRight' || code === 'KeyD');
    }
    if (code === 'Enter' || code === 'NumpadEnter' || (code === 'Space' && !searching)) {
      // A button reached with Tab still presses itself
      if ((event.target as HTMLElement).matches?.('.songs-back')) return;
      event.preventDefault();
      const row = this.selectedRow();
      if (row && !event.repeat) this.activate(row);
      return;
    }
    if (code === 'Delete' || (code === 'Backspace' && !searching)) {
      event.preventDefault();
      if (!event.repeat) void this.deleteSelected();
      return;
    }
    if (searching) {
      if (code === 'Backspace') {
        event.preventDefault();
        sfx.play('type');
        this.search(this.query!.slice(0, -1));
      } else if (event.key.length === 1 && this.query!.length < QUERY_LIMIT) {
        event.preventDefault();
        sfx.play('type');
        this.search(this.query + event.key);
      }
      return;
    }
    if (event.key === '/') {
      event.preventDefault();
      sfx.play('confirm');
      return this.search('');
    }
    if (code === 'KeyO' || code === 'KeyM') {
      // Stops the press from reaching the screen it opens
      event.stopImmediatePropagation();
      if (!event.repeat) this.open(code === 'KeyO' ? OptionsScreen : ModsScreen);
      return;
    }
    if (code === 'KeyG') {
      event.preventDefault();
      if (!event.repeat) this.getMaps();
    }
    if (code === 'KeyI') {
      event.preventDefault();
      if (!event.repeat) this.root!.querySelector<HTMLInputElement>('.songs-file')!.click();
    }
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

  /** Scrolls the list, leaving the highlight where it is. */
  private onWheel = (event: WheelEvent): void => {
    const row = this.gap * MENU.linesPerRow;
    // Some browsers count in lines or pages rather than pixels
    const pixels = event.deltaY * (event.deltaMode === 1 ? MENU.wheelRow / 3 : event.deltaMode === 2 ? row * this.visible : 1);
    this.goal = this.clamped(this.goal + pixels / MENU.wheelRow);
    this.settle(Math.sign(pixels));
  };

  /** Once scrolling pauses, finish on a whole row, carrying on the way it was going. */
  private settle(direction: number): void {
    window.clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      const round = direction > 0 ? Math.ceil : direction < 0 ? Math.floor : Math.round;
      // A hair past a row isn't taken as asking for the next
      this.goal = this.clamped(round(this.goal - direction * 0.15));
    }, MENU.settle);
  }

  /** Drag the marker, or press along its track, to scroll. */
  private onDragScroll = (event: PointerEvent): void => {
    event.preventDefault();
    const track = event.currentTarget as HTMLElement;
    const follow = (moved: PointerEvent) => {
      const { top, height } = track.getBoundingClientRect();
      this.goal = this.clamped(((moved.clientY - top) / height) * this.rows.length - this.visible / 2);
    };
    follow(event);
    track.setPointerCapture(event.pointerId);
    track.onpointermove = follow;
    track.onlostpointercapture = () => {
      track.onpointermove = null;
      this.settle(0);
    };
  };

  /** Must be called straight from a click or key press, so audio may start. */
  private async play(chart: Chart, key: string): Promise<void> {
    const { container, lines } = this.options;
    const context = new AudioContext();
    sfx.play('confirm');
    this.memory.selected = key;
    saveMenu(this.memory);
    this.remove();
    let game: RhythmGame | undefined;
    try {
      game = new RhythmGame({ container, lines, context, chart, onExit: () => this.show() });
      await game.start();
    } catch (error) {
      console.error(error);
      // A game that got partway has to be taken down, or it stays on top of the list
      if (game) await game.exit();
      else {
        void context.close();
        this.show();
      }
      this.say('the song could not be started');
    }
  }
}
