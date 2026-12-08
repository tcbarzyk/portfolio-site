import { about } from '../data/about';
import type { LineRenderer } from '../lines/LineRenderer';

/** The sequence, in milliseconds from the page opening: the lines gather, the title is typed, there is a beat, then the lines fan out. */
const TYPE_AFTER = 1000;
const TYPE_PACE = 58;
const COMMA_PAUSE = 260;
const BEAT = 850;
/**
 * The fan, all one smooth movement of a single bunch. The lines start together on the middle
 * of the page. First the bunch rises to sit under the title (which rises with it), and as it
 * arrives it opens downward, every line spreading at the same rate until each is in its place.
 * Times are in milliseconds from when the fan begins.
 */
const RISE_MS = 1800;
const OPEN_FROM = 1000;
const OPEN_MS = 3600;
const READY_AFTER = OPEN_FROM + OPEN_MS;
/** Paragraphs fade in one after another as the lines open: the first at this point in the opening, then each a little later. */
const REVEAL_FROM = 0.3;
const REVEAL_STAGGER = 0.14;
const REVEAL_SPAN = 0.3;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * The about page. Every line comes together into one bright line across the middle, the
 * title is typed out above it a letter at a time, and after a beat the lines fan out on
 * their own, as one bunch, rising under the title and opening down the page while the title rises to the top. After
 * that it is an ordinary page to scroll, with the lines as its rules. Any scroll or click
 * during the sequence skips ahead to the fan.
 */
export class AboutView {
  private readonly root: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly hero: HTMLElement;
  private readonly rows: HTMLElement[];
  private readonly letters: HTMLElement[];
  private readonly caret: HTMLElement;
  private readonly interests: HTMLElement[];
  private visible = false;
  private suspended = false;
  private lit = false;
  private lastKick = 0;
  private revealed = '';
  /** Where the line under the title belongs, once the page has settled. */
  private top = 0;
  /** The middle of the canvas, where the lines are together. */
  private middle = 0;
  /** When the fan begins, in `performance.now()` terms: never, until the title has been typed. */
  private fanAt = Infinity;
  private fanning = false;
  private timers: number[] = [];

  constructor(
    container: HTMLElement,
    private readonly lines: LineRenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly onClose: () => void,
  ) {
    const words = about.mission
      .split(' ')
      .map((word) => `<span class="av-word">${[...word].map((letter) => `<span class="av-ch">${letter}</span>`).join('')}</span>`)
      .join(' ');

    this.root = document.createElement('section');
    this.root.className = 'about-view';
    this.root.setAttribute('aria-label', 'About');
    this.root.inert = true;
    this.root.innerHTML = `
      <header class="av-header">
        <button class="av-back" type="button"><kbd>Esc</kbd><span>Back</span></button>
      </header>
      <div class="av-scroll" tabindex="-1">
        <div class="av-hero">
          <div class="av-title-wrap">
            <h2 class="av-title" aria-label="${about.mission}"><span aria-hidden="true">${words}<span class="av-caret"></span></span></h2>
          </div>
        </div>
        ${about.paragraphs.map((text) => `<div class="av-row"><div class="av-body"><p>${text}</p></div></div>`).join('')}
        <div class="av-row av-row--interests">
          <div class="av-body">
            <p class="av-label">${about.interestsLabel}</p>
            <ul class="av-interests">${about.interests.map((item) => `<li tabindex="0">${item}</li>`).join('')}</ul>
          </div>
        </div>
      </div>`;
    container.append(this.root);

    this.scroller = this.root.querySelector<HTMLElement>('.av-scroll')!;
    this.hero = this.root.querySelector<HTMLElement>('.av-hero')!;
    this.rows = Array.from(this.root.querySelectorAll<HTMLElement>('.av-row'));
    this.letters = Array.from(this.root.querySelectorAll<HTMLElement>('.av-ch'));
    this.caret = this.root.querySelector<HTMLElement>('.av-caret')!;
    this.interests = Array.from(this.root.querySelectorAll<HTMLElement>('.av-interests li'));

    this.interests.forEach((item) => {
      item.addEventListener('pointerenter', () => this.pluck(true));
      item.addEventListener('pointerleave', () => this.pluck(false));
      item.addEventListener('focus', () => this.pluck(true));
      item.addEventListener('blur', () => this.pluck(false));
    });
    this.root.querySelector('.av-back')!.addEventListener('click', () => this.close());
    // Anyone who wants to get on with it can skip to the fan
    this.root.addEventListener('wheel', this.skip, { passive: true });
    this.root.addEventListener('pointerdown', this.skip);
    this.root.addEventListener('pointermove', this.shine);
    this.root.addEventListener('pointerleave', () => this.root.style.setProperty('--av-shine', '0'));
    window.addEventListener('keydown', (event) => this.onKey(event));
  }

  get isOpen(): boolean {
    return this.visible;
  }

  private get reducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Put the page out of reach while something else (the contact card) is over it. */
  suspend(on: boolean): void {
    this.suspended = on;
    if (this.visible) this.root.inert = on;
  }

  /** `handoff`: another stacked page is giving way to this one, so the lines stay straight and glide across. */
  open(handoff = false): void {
    if (this.visible) return;
    this.visible = true;
    this.scroller.scrollTop = 0;
    this.revealed = '';
    this.root.inert = false;
    this.root.classList.add('visible');
    if (handoff) this.lines.swapStack(this.lineYs, this.reducedMotion ? 0 : 0.9);
    else {
      this.lines.stackSource = this.lineYs;
      this.lines.setStack(true, this.reducedMotion ? 0 : 1.2);
    }
    // Installed after the above, which clear it for whichever page had it before
    this.lines.stackDeal = this.deal;
    this.lines.stackStraightSource = this.straightness;
    this.lines.stackLight = true;
    this.pushGlow();
    this.playSequence();
    setTimeout(() => this.scroller.focus({ preventScroll: true }), 450);
  }

  close(handoff = false): void {
    if (!this.visible) return;
    this.visible = false;
    this.lit = false;
    this.pushGlow();
    this.clearTimers();
    this.root.classList.remove('visible');
    this.root.inert = true;
    if (handoff) return;
    this.lines.setStack(false, this.reducedMotion ? 0 : 0.9);
    this.onClose();
  }

  private after(ms: number, then: () => void): void {
    this.timers.push(window.setTimeout(then, ms));
  }

  private clearTimers(): void {
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers = [];
  }

  /** The sequence: type the title, wait a beat, then fan the lines out. */
  private playSequence(): void {
    this.clearTimers();
    this.fanAt = Infinity;
    this.fanning = false;
    this.root.classList.remove('fanned', 'ready', 'typed');
    this.placeTitle();
    this.letters.forEach((letter) => letter.classList.remove('on'));
    this.letters[0].before(this.caret);

    if (this.reducedMotion) {
      this.letters.forEach((letter) => letter.classList.add('on'));
      this.startFan(true);
      return;
    }
    let delay = TYPE_AFTER;
    this.letters.forEach((letter, index) => {
      this.after(delay, () => {
        letter.classList.add('on');
        letter.after(this.caret);
      });
      // A little uneven, like a person typing, with a longer pause at the comma
      delay += TYPE_PACE + ((index * 37) % 5) * 9 + (letter.textContent === ',' ? COMMA_PAUSE : 0);
    });
    this.after(delay, () => this.root.classList.add('typed'));
    this.after(delay + BEAT, () => this.startFan(false));
  }

  private startFan(instant: boolean): void {
    if (this.fanning) return;
    this.fanning = true;
    this.clearTimers();
    this.letters.forEach((letter) => letter.classList.add('on'));
    this.root.classList.add('typed', 'fanned');
    this.fanAt = instant ? -Infinity : performance.now();
    this.after(instant ? 0 : READY_AFTER, () => this.root.classList.add('ready'));
  }

  /**
   * The ruled lines behind the prose are part of the page, not the canvas, so the cursor's
   * light reaches them by telling each row where the cursor is; the stylesheet draws the glow.
   */
  private shine = (event: PointerEvent): void => {
    this.root.style.setProperty('--av-shine', '1');
    for (const row of this.rows) {
      const box = row.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(row).paddingTop) || 0;
      row.style.setProperty('--av-mx', `${(event.clientX - box.left).toFixed(0)}px`);
      row.style.setProperty('--av-my', `${(event.clientY - box.top - pad).toFixed(0)}px`);
    }
  };

  private skip = (): void => {
    if (!this.visible) return;
    // During the fan, wanting to scroll just unlocks the page; the lines carry on settling
    if (this.fanning) this.root.classList.add('ready');
    else this.startFan(false);
  };

  /**
   * The title starts sitting on the middle line, as the lines are together, and rises to its
   * place at the top of the page. This works out how far down it starts.
   */
  private placeTitle(): void {
    const wrap = this.root.querySelector<HTMLElement>('.av-title-wrap')!;
    const middle = this.canvas.getBoundingClientRect().height / 2;
    const natural = this.scroller.offsetTop + this.hero.offsetTop + wrap.offsetTop + wrap.offsetHeight;
    wrap.style.setProperty('--av-drop', `${Math.max(0, middle - 34 - natural).toFixed(0)}px`);
  }

  /** How far through a stretch of the fan we are, 0 to 1, eased. */
  private progress(from: number, length: number): number {
    if (this.fanAt === Infinity) return 0;
    return ease(clamp((performance.now() - this.fanAt - from) / length));
  }

  /** Where a line is drawn: with the bunch, which rises under the title, plus its share of the opening. */
  private deal = (position: number, y: number): number => {
    // Asked for every line, many times a frame, so it uses what `lineYs` measured once this frame
    const middle = this.middle;
    const top = this.top;
    const rise = this.progress(0, RISE_MS);
    const open = this.progress(OPEN_FROM, OPEN_MS);
    // The spare lines above have nowhere to go: they stay with the bunch, on the line under the title
    const belongs = position < 0 ? top : y;
    return middle + (top - middle) * rise + (belongs - top) * open;
  };

  /**
   * The lines are held ruler straight while they fan out, so that it reads as one clean sweep,
   * and are let back into their slow drift over a moment once they have all arrived.
   */
  private straightness = (): number => {
    if (this.fanAt === Infinity) return 0;
    return 1 - ease(clamp((performance.now() - this.fanAt - READY_AFTER) / 1500));
  };

  /** Whether the fan has finished, for things that wait for the lines to be in place. */
  private get fanned(): boolean {
    return this.fanAt !== Infinity && performance.now() - this.fanAt >= READY_AFTER;
  }

  /**
   * Where the lines belong once they have all arrived: under the title, between paragraphs,
   * and the bottom of the last. Until the fan runs the renderer keeps them together.
   */
  private lineYs = (): number[] => {
    const canvas = this.canvas.getBoundingClientRect();
    const edges = this.rows.map((row) => row.getBoundingClientRect().top - canvas.top);
    edges.push(this.rows[this.rows.length - 1].getBoundingClientRect().bottom - canvas.top);
    this.top = edges[0];
    this.middle = canvas.height / 2;
    this.paint();
    return edges;
  };

  /** The paragraphs arrive one after another as the lines open down the page. */
  private paint(): void {
    const open = this.progress(OPEN_FROM, OPEN_MS);
    const reveals = this.rows.map((_, index) =>
      Math.round(clamp((open - REVEAL_FROM - index * REVEAL_STAGGER) / REVEAL_SPAN) * 100) / 100,
    );
    const key = reveals.join(',');
    if (key === this.revealed) return;
    this.revealed = key;
    this.rows.forEach((row, index) => {
      row.style.opacity = String(reveals[index]);
      row.style.transform = `translateY(${((1 - reveals[index]) * 14).toFixed(1)}px)`;
    });
  }

  /** A word under the cursor lights the lines round the interests, and sets them humming. */
  private pluck(on: boolean): void {
    this.lit = on;
    this.pushGlow();
    const now = performance.now();
    // Only once the lines have opened, and not on every word in quick succession
    if (on && !this.reducedMotion && this.fanned && now - this.lastKick > 350) {
      this.lastKick = now;
      this.lines.stackKick(this.rows.length - 2, true);
    }
  }

  /** Dividers, top to bottom: under the title, under each paragraph but the last, then the end. */
  private pushGlow(): void {
    const glow = new Array(this.rows.length + 1).fill(0);
    if (this.lit) {
      glow[this.rows.length - 1] = 1;
      glow[this.rows.length] = 1;
    }
    this.lines.setStackGlow(glow);
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.visible || this.suspended || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (['ArrowDown', 'PageDown', ' ', 'Enter', 'End'].includes(event.key)) {
      this.skip();
    }
  }
}
