import type { LineRenderer } from '../lines/LineRenderer';
import { OPTIONS } from './effectsConfig';
import { loadMods, MODS, multiplier, saveMods, toggled } from './mods';
import { sfx } from './sfx';
import { gutter } from './transitions';

const COMMAND = '$ mods';
/** Characters taken by a name and the dots leading on from it. */
const LABEL_WIDTH = 17;
/** The mods, then the choices to clear them and to leave. */
const CLEAR = MODS.length;
const BACK = MODS.length + 1;
const ROWS = MODS.length + 2;

export interface ModsScreenOptions {
  container: HTMLElement;
  lines: LineRenderer;
  /** An "r, g, b" string for highlights. */
  accent: string;
  /** Called after the screen has gone, for the host to rearrange the lines. */
  onClose: () => void;
}

/** The play modifiers, printed beside the gathered lines like the settings. */
export class ModsScreen {
  private readonly root = document.createElement('div');
  private readonly abort = new AbortController();
  private mods = loadMods();
  private selected = 0;
  /** Rows printed so far. */
  private printed = 0;
  private timer: number | undefined;

  constructor(private readonly options: ModsScreenOptions) {
    const { container, accent } = options;
    this.root.className = 'results config mods';
    this.root.style.setProperty('--accent', accent);
    this.root.innerHTML = `
      <p class="results-command"></p>
      <div class="config-rows"></div>
      <p class="mods-about" role="status"></p>
    `;
    container.append(this.root);

    const { signal } = this.abort;
    window.addEventListener('resize', () => this.arrange(0), { signal });
    this.root.addEventListener('pointerdown', this.onPointerDown, { signal });
    this.root.addEventListener('pointerover', this.onPointerOver, { signal });
    this.render();
    this.arrange(OPTIONS.gather);
    this.timer = window.setTimeout(() => this.print(0), OPTIONS.print.wait);
  }

  /** Every key press while the screen is open. */
  key(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const { code } = event;
    const leaving = code === 'Escape' || code === 'KeyM';
    // The first press only finishes the printing, unless it is to leave
    if (this.printed < ROWS && !leaving) return this.skip();
    if (code === 'ArrowUp' || code === 'KeyW') return this.select(this.selected - 1);
    if (code === 'ArrowDown' || code === 'KeyS') return this.select(this.selected + 1);
    if (event.repeat) return;
    if (leaving) this.close();
    else if (['Enter', 'Space', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(code)) {
      // Sideways only flips a switch; it doesn't press the choices below them
      if (this.selected < CLEAR || code === 'Enter' || code === 'Space') this.activate();
    }
  }

  /** Take the screen down without telling the host. */
  remove(): void {
    this.abort.abort();
    window.clearTimeout(this.timer);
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

  /** Type the command, then bring the rows in one at a time. */
  private print(typed: number): void {
    const { typing, row } = OPTIONS.print;
    if (typed < COMMAND.length) {
      this.showCommand(typed + 1);
      sfx.play('type');
      this.timer = window.setTimeout(() => this.print(typed + 1), typing);
      return;
    }
    if (this.printed === ROWS) return;
    this.printed++;
    this.render();
    sfx.play('print');
    this.timer = window.setTimeout(() => this.print(typed), row);
  }

  /** Finish printing at once. */
  private skip(): void {
    window.clearTimeout(this.timer);
    this.showCommand(COMMAND.length);
    this.printed = ROWS;
    this.render();
  }

  private showCommand(characters: number): void {
    this.root.querySelector('.results-command')!.textContent = COMMAND.slice(0, characters);
  }

  private select(index: number): void {
    this.selected = (index + ROWS) % ROWS;
    sfx.play('move');
    this.render();
  }

  private activate(): void {
    if (this.selected === BACK) return this.close();
    this.mods = this.selected === CLEAR ? new Set() : toggled(this.mods, MODS[this.selected].id);
    saveMods(this.mods);
    sfx.play('confirm');
    this.render();
  }

  private render(): void {
    const row = (index: number, text: string) => {
      const classes = `config-row${index === this.selected ? ' selected' : ''}${index < this.printed ? '' : ' pending'}`;
      return `<div class="${classes}" data-row="${index}"><button type="button" data-activate>${text}</button></div>`;
    };
    const switches = MODS.map(({ id, label, multiplier: worth }, i) => {
      const box = this.mods.has(id) ? '[x]' : '[ ]';
      const value = worth === null ? 'not saved' : `x${worth.toFixed(2)}`;
      return row(i, `${`${label} `.padEnd(LABEL_WIDTH, '.')} ${box} <span class="mods-worth">${value}</span>`);
    });
    const total = this.mods.has('auto') ? 'not saved' : `x${multiplier(this.mods).toFixed(2)}`;
    const pending = this.printed < ROWS ? ' pending' : '';
    this.root.querySelector('.config-rows')!.innerHTML = [
      ...switches,
      `<p class="mods-total${pending}">${'score '.padEnd(LABEL_WIDTH, '.')} <span>${total}</span></p>`,
      row(CLEAR, 'clear all'),
      row(BACK, '[esc] back'),
    ].join('');
    this.root.querySelector('.mods-about')!.textContent = this.printed < ROWS ? '' : (MODS[this.selected]?.about ?? '');
    this.root.classList.toggle('unprinted', this.printed === 0);
  }

  private onPointerOver = (event: PointerEvent): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
    const index = Number(row?.dataset.row);
    if (row && this.printed === ROWS && index !== this.selected) this.select(index);
  };

  private onPointerDown = (event: PointerEvent): void => {
    event.preventDefault();
    if (this.printed < ROWS) return this.skip();
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (!row) return;
    this.selected = Number(row.dataset.row);
    this.activate();
  };
}
