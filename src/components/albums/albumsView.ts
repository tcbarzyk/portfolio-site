import type { Review } from '../../data/albums';
import type { LineRenderer } from '../../lines/LineRenderer';
import type { LineSound } from '../../lines/sound';
import { accentFromImage, coverHtml, paintedCover } from './cover';
import { clock, escapeHtml, isDemo, longDate, reviews, runtime, score, seconds, shareOfYear, yearOf } from './library';
import { Vinyl } from './vinyl';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
/** The crate: how far the first sleeve either side of the middle one sits, and each one after it, in sleeve widths. */
const FIRST_STEP = 0.64;
const NEXT_STEP = 0.2;
/** How far the sleeves either side turn away, in degrees. */
const TURN = 58;
/** How quickly the crate settles on a sleeve, per second. */
const SETTLE = 9;
/** Dragging the crate: how many pixels move it one sleeve, as a share of a sleeve's width. */
const DRAG_STEP = 0.4;
/** Scrolling over the crate: how far a wheel has to turn to flip one sleeve. */
const WHEEL_STEP = 70;

/**
 * The albums page: a crate of sleeves to flip through, standing on a shelf made of the
 * background's lines, with the year's listening along a strip below. Opening a sleeve
 * slides the record out onto a turntable, where each groove is a track.
 */
export class AlbumsView {
  private readonly root: HTMLElement;
  private readonly browse: HTMLElement;
  private readonly crate: HTMLElement;
  private readonly sleeves: HTMLButtonElement[];
  private readonly caption: HTMLElement;
  private readonly strip: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly accents = new Map<string, string>();
  private visible = false;
  private suspended = false;

  /** The crate's place: `position` eases toward `target`, both counted in sleeves. */
  private position = Math.max(0, reviews.length - 1);
  private target = Math.max(0, reviews.length - 1);
  private centered = -1;
  private crateFrame = 0;
  private lastFrame = 0;
  private drag: { id: number; startX: number; startPosition: number; moved: number; lastX: number; lastTime: number; velocity: number } | null = null;
  private wheel = 0;
  private wheelTimer = 0;

  /** The album that is open, or -1 while browsing. */
  private openIndex = -1;
  private vinyl: Vinyl | null = null;
  private progressFrame = 0;
  private dropTimer = 0;

  constructor(
    container: HTMLElement,
    private readonly lines: LineRenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly sound: LineSound,
    private readonly onClose: () => void,
  ) {
    for (const album of reviews) if (!album.cover) this.accents.set(album.slug, paintedCover(album).accent);

    const years = new Set(reviews.map((album) => yearOf(album.listened)));
    const count = reviews.length;
    const summary = count
      ? `${count} album${count === 1 ? '' : 's'} · ${[...years].sort().join('–')}`
      : 'Starting January 2027';

    this.root = document.createElement('section');
    this.root.className = 'albums-view';
    this.root.setAttribute('aria-label', 'Albums');
    this.root.inert = true;
    this.root.innerHTML = `
      <header class="al-header">
        <button class="al-back" type="button"><kbd>Esc</kbd><span>Back</span></button>
        <p class="al-summary">${isDemo ? '<span class="al-demo" title="Made-up albums, shown only while developing">Demo</span>' : ''}<span>${summary}</span></p>
      </header>
      <div class="al-browse">
        <div class="al-crate" role="listbox" aria-label="Albums, oldest to newest" aria-orientation="horizontal">
          ${count ? reviews.map((album, index) => this.sleeveHtml(album, index)).join('') : this.emptyHtml()}
        </div>
        <div class="al-caption" aria-live="polite"></div>
        <div class="al-year"></div>
        <p class="al-hint" aria-hidden="true">${count ? '<kbd>←</kbd><kbd>→</kbd> Flip <kbd>Enter</kbd> Listen' : ''}</p>
      </div>
      <div class="al-detail" inert></div>`;
    container.append(this.root);

    this.browse = this.root.querySelector<HTMLElement>('.al-browse')!;
    this.crate = this.root.querySelector<HTMLElement>('.al-crate')!;
    this.sleeves = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.al-sleeve'));
    this.caption = this.root.querySelector<HTMLElement>('.al-caption')!;
    this.strip = this.root.querySelector<HTMLElement>('.al-year')!;
    this.detail = this.root.querySelector<HTMLElement>('.al-detail')!;

    this.root.querySelector('.al-back')!.addEventListener('click', () => (this.openIndex >= 0 ? this.closeAlbum() : this.close()));
    this.sleeves.forEach((sleeve, index) => {
      sleeve.addEventListener('click', (event) => {
        // A drag that ends on a sleeve isn't a click on it
        if (event.detail > 0 && this.dragMoved) return;
        if (index === this.centered) this.openAlbum(index);
        else this.flipTo(index);
      });
      sleeve.addEventListener('pointerenter', () => this.glow());
      sleeve.addEventListener('pointerleave', () => this.glow());
    });
    this.crate.addEventListener('pointerdown', (event) => this.onDragStart(event));
    this.crate.addEventListener('pointermove', (event) => this.onDragMove(event));
    this.crate.addEventListener('pointerup', (event) => this.onDragEnd(event));
    this.crate.addEventListener('pointercancel', (event) => this.onDragEnd(event));
    this.crate.addEventListener('wheel', (event) => this.onWheel(event), { passive: false });
    this.strip.addEventListener('click', (event) => {
      const tick = (event.target as HTMLElement).closest<HTMLElement>('[data-index]');
      if (tick) this.flipTo(Number(tick.dataset.index));
    });
    window.addEventListener('keydown', (event) => this.onKey(event));
    window.addEventListener('resize', () => {
      if (!this.visible) return;
      this.layoutCrate();
      this.vinyl?.resize();
    });

    // Real covers give up their color once they've loaded
    for (const album of reviews) {
      if (!album.cover) continue;
      void accentFromImage(album.cover).then((accent) => {
        if (!accent) return;
        this.accents.set(album.slug, accent);
        const index = reviews.indexOf(album);
        this.sleeves[index]?.style.setProperty('--accent', accent);
        if (index === this.centered) this.root.style.setProperty('--accent', accent);
      });
    }

    this.center(Math.round(this.position), false);
    this.layoutCrate();
  }

  private get reducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  get isOpen(): boolean {
    return this.visible;
  }

  /** Put the page out of reach while something else (the contact card) is over it. */
  suspend(on: boolean): void {
    this.suspended = on;
    if (this.visible) this.root.inert = on;
    if (on) this.sound.crackle(false);
    else if (this.vinyl && this.vinyl.track >= 0) this.sound.crackle(true);
  }

  /** `handoff`: another stacked page is taking over, so the lines stay straight and glide across. */
  open(handoff = false): void {
    if (this.visible) return;
    this.visible = true;
    this.root.inert = false;
    this.root.classList.add('visible');
    this.layoutCrate();
    if (handoff) this.lines.swapStack(this.lineYs, this.reducedMotion ? 0 : 0.7);
    else {
      this.lines.stackSource = this.lineYs;
      this.lines.setStack(true, this.reducedMotion ? 0 : 0.9);
    }
    this.lines.stackLight = true;
    this.glow();
    setTimeout(() => {
      if (this.visible && this.openIndex < 0) this.sleeves[this.centered]?.focus({ preventScroll: true });
    }, 450);
  }

  close(handoff = false): void {
    if (!this.visible) return;
    this.visible = false;
    this.closeAlbum(false, true);
    this.root.classList.remove('visible');
    this.root.inert = true;
    this.lines.setStackGlow([]);
    if (handoff) return;
    this.lines.setStack(false, this.reducedMotion ? 0 : 0.9);
    this.onClose();
  }

  /** Show what an address asks for: /albums, or one album's /albums/<slug>. */
  route(path: string): void {
    const slug = path.replace(/^\/+|\/+$/g, '').split('/')[1];
    const index = slug ? reviews.findIndex((album) => album.slug === slug) : -1;
    if (index >= 0) {
      if (index !== this.openIndex) {
        this.flipTo(index, true);
        this.openAlbum(index, false);
      }
    } else if (this.openIndex >= 0) this.closeAlbum(false);
  }

  // The crate

  private sleeveHtml(album: Review, index: number): string {
    const accent = this.accents.get(album.slug);
    return `
      <button class="al-sleeve" type="button" role="option" aria-selected="false" tabindex="-1" data-index="${index}"
        ${accent ? `style="--accent: ${accent}"` : ''}
        aria-label="${escapeHtml(`${album.title} by ${album.artist}, ${score(album.rating)} out of 10`)}">
        <span class="al-sleeve-record" aria-hidden="true"></span>
        <span class="al-sleeve-cover">${coverHtml(album)}</span>
        <span class="al-sleeve-reflection" aria-hidden="true">${coverHtml(album)}</span>
      </button>`;
  }

  private emptyHtml(): string {
    return `
      <div class="al-empty" aria-hidden="true">
        <span class="al-empty-record"><span>2027</span></span>
      </div>`;
  }

  /** Where every sleeve stands for the crate's current position. */
  private layoutCrate(): void {
    const width = this.sleeves[0]?.offsetWidth ?? 0;
    this.sleeves.forEach((sleeve, index) => {
      const offset = index - this.position;
      const away = Math.abs(offset);
      const side = Math.sign(offset);
      const x = away < 1 ? offset * FIRST_STEP : side * (FIRST_STEP + (away - 1) * NEXT_STEP);
      const turn = away < 1 ? -offset * TURN : -side * TURN;
      const depth = away < 1 ? away * 0.55 : 0.55 + (away - 1) * 0.06;
      const fade = Math.max(0, Math.min(1, 7 - away));
      sleeve.style.transform = `translate3d(${(x * width).toFixed(1)}px, 0, ${(-depth * width).toFixed(1)}px) rotateY(${turn.toFixed(2)}deg)`;
      sleeve.style.zIndex = String(1000 - Math.round(away * 10));
      sleeve.style.opacity = fade.toFixed(3);
      sleeve.style.visibility = fade === 0 ? 'hidden' : '';
      // The middle one is the one you can open
      sleeve.classList.toggle('front', away < 0.5);
    });
  }

  private flipTo(index: number, instant = false): void {
    if (!reviews.length) return;
    this.target = Math.max(0, Math.min(reviews.length - 1, index));
    if (instant || this.reducedMotion) {
      this.position = this.target;
      this.layoutCrate();
      this.center(this.target);
      return;
    }
    this.runCrate();
  }

  private runCrate(): void {
    if (this.crateFrame) return;
    this.lastFrame = performance.now();
    this.crateFrame = requestAnimationFrame(this.crateTick);
  }

  private crateTick = (now: number): void => {
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    if (!this.drag) {
      this.position += (this.target - this.position) * (1 - Math.exp(-dt * SETTLE));
      if (Math.abs(this.target - this.position) < 0.001) this.position = this.target;
    }
    this.layoutCrate();
    const nearest = Math.round(Math.max(0, Math.min(reviews.length - 1, this.position)));
    if (nearest !== this.centered) this.center(nearest);
    this.crateFrame = this.drag || this.position !== this.target ? requestAnimationFrame(this.crateTick) : 0;
  };

  /** A new sleeve has come to the middle: name it, light it on the year strip, and pluck its note. */
  private center(index: number, sound = true): void {
    if (index === this.centered || !reviews.length) {
      if (!reviews.length) this.showEmpty();
      return;
    }
    const was = this.centered;
    this.centered = index;
    const album = reviews[index];
    this.sleeves.forEach((sleeve, i) => {
      sleeve.setAttribute('aria-selected', String(i === index));
      sleeve.tabIndex = i === index ? 0 : -1;
    });
    // Keep the keyboard on the sleeve in the middle
    if (was >= 0 && this.sleeves[was] === document.activeElement) this.sleeves[index].focus({ preventScroll: true });
    this.root.style.setProperty('--accent', this.accents.get(album.slug) ?? '#c4c6cc');
    this.caption.innerHTML = `
      <div class="al-caption-inner">
        <p class="al-caption-artist">${escapeHtml(album.artist)}</p>
        <p class="al-caption-title">${escapeHtml(album.title)}</p>
        <p class="al-caption-facts"><span class="al-caption-score">${score(album.rating)}</span><span>/10</span><span class="al-dot">·</span><span>${album.year}</span></p>
      </div>`;
    this.drawStrip(index);
    if (sound && was >= 0) {
      this.sound.page = 'albums';
      // Each album has its own note, climbing left to right, so a quick flick plays a run
      this.sound.pluckStep(index, false, 0.55);
    }
  }

  private showEmpty(): void {
    this.caption.innerHTML = `
      <div class="al-caption-inner">
        <p class="al-caption-artist">Listening log</p>
        <p class="al-caption-title">Nothing on the turntable yet</p>
        <p class="al-caption-facts"><span>The first review lands in January 2027</span></p>
      </div>`;
    this.drawStrip(-1);
  }

  /** The year the middle sleeve belongs to, month by month, with a mark for every album in it. */
  private drawStrip(index: number): void {
    const year = index >= 0 ? yearOf(reviews[index].listened) : 2027;
    const months = MONTHS.map(
      (month, m) => `<span class="al-month" style="left:${((m + 0.5) / 12) * 100}%">${month}</span>`,
    ).join('');
    const rules = MONTHS.map((_, m) => `<i class="al-rule" style="left:${(m / 12) * 100}%"></i>`).join('') + '<i class="al-rule" style="left:100%"></i>';
    const marks = reviews
      .map((album, i) => ({ album, i }))
      .filter(({ album }) => yearOf(album.listened) === year)
      .map(
        ({ album, i }) => `
          <button type="button" class="al-mark${i === index ? ' on' : ''}" data-index="${i}" tabindex="-1"
            style="left:${(shareOfYear(album.listened) * 100).toFixed(2)}%; --h:${(0.25 + (album.rating / 10) * 0.75).toFixed(2)}"
            title="${escapeHtml(`${album.title} · ${longDate(album.listened)}`)}" aria-label="${escapeHtml(album.title)}"></button>`,
      )
      .join('');
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const playhead = yearOf(today) === year ? `<div class="al-now" style="left:${(shareOfYear(today) * 100).toFixed(2)}%"><span>Now</span></div>` : '';
    this.strip.innerHTML = `
      <span class="al-year-label">${year}</span>
      <div class="al-year-track">${rules}${months}${marks}${playhead}</div>`;
  }

  /** Light the shelf, and more while the cursor is over the crate. */
  private glow(): void {
    if (!this.visible) return;
    if (this.openIndex >= 0) {
      this.lines.setStackGlow([0.55, 0.55]);
      return;
    }
    const over = this.sleeves.some((sleeve) => sleeve.matches(':hover'));
    this.lines.setStackGlow([over ? 1 : 0.5, 0.15]);
  }

  private dragMoved = false;

  private onDragStart(event: PointerEvent): void {
    if (event.button !== 0 || this.openIndex >= 0 || !reviews.length) return;
    this.dragMoved = false;
    this.drag = {
      id: event.pointerId,
      startX: event.clientX,
      startPosition: this.position,
      moved: 0,
      lastX: event.clientX,
      lastTime: performance.now(),
      velocity: 0,
    };
  }

  private onDragMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.startX;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    if (drag.moved < 6) return;
    if (!this.dragMoved) {
      this.dragMoved = true;
      this.crate.setPointerCapture(event.pointerId);
      this.crate.classList.add('dragging');
    }
    const step = (this.sleeves[0]?.offsetWidth ?? 300) * DRAG_STEP;
    // Past either end it pulls back, like a sleeve held by its neighbors
    let position = drag.startPosition - dx / step;
    const last = reviews.length - 1;
    if (position < 0) position = -Math.sqrt(-position) * 0.4;
    if (position > last) position = last + Math.sqrt(position - last) * 0.4;
    this.position = position;
    const now = performance.now();
    const dt = Math.max((now - drag.lastTime) / 1000, 0.001);
    drag.velocity = drag.velocity * 0.5 + (-(event.clientX - drag.lastX) / step / dt) * 0.5;
    drag.lastX = event.clientX;
    drag.lastTime = now;
    this.runCrate();
  }

  private onDragEnd(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    this.crate.classList.remove('dragging');
    if (!this.dragMoved) return;
    // A flick carries on a little way
    const carry = Math.max(-3, Math.min(3, drag.velocity * 0.08));
    this.flipTo(Math.round(this.position + carry));
    // Let the click that follows the drag through as "not a click", then reset
    setTimeout(() => (this.dragMoved = false), 0);
  }

  private onWheel(event: WheelEvent): void {
    if (this.openIndex >= 0 || !reviews.length) return;
    event.preventDefault();
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    this.wheel += event.deltaMode === 1 ? delta * 30 : delta;
    clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => (this.wheel = 0), 200);
    while (Math.abs(this.wheel) >= WHEEL_STEP) {
      const step = Math.sign(this.wheel);
      this.wheel -= step * WHEEL_STEP;
      this.flipTo(this.target + step);
    }
  }

  /** Where the lines are: the shelf under the crate, and the line the year strip sits on; or around the open album. */
  private lineYs = (): number[] => {
    const top = this.canvas.getBoundingClientRect().top;
    if (this.openIndex >= 0) {
      const hero = this.detail.querySelector<HTMLElement>('.al-hero');
      if (hero) {
        const rect = hero.getBoundingClientRect();
        return [rect.top - top, rect.bottom - top];
      }
    }
    const crate = this.crate.getBoundingClientRect();
    const sleeve = (this.sleeves[0] ?? this.crate.querySelector<HTMLElement>('.al-empty'))?.offsetHeight ?? crate.height;
    // The sleeves stand on it, and their reflections hang below it
    const shelf = crate.top + sleeve + 1;
    const track = this.strip.querySelector<HTMLElement>('.al-year-track')?.getBoundingClientRect();
    return [shelf - top, (track ? track.bottom : crate.bottom + 120) - top];
  };

  // An open album

  private openAlbum(index: number, push = true): void {
    const album = reviews[index];
    if (!album) return;
    const switching = this.openIndex >= 0;
    const from = switching ? null : this.sleeves[index]?.querySelector('.al-sleeve-cover')?.getBoundingClientRect();
    this.openIndex = index;
    clearTimeout(this.dropTimer);
    const path = `/albums/${album.slug}`;
    if (push && location.pathname !== path) {
      if (switching) history.replaceState({ album: true }, '', path);
      else history.pushState({ album: true }, '', path);
    }
    document.title = `${album.title} · ${album.artist} · tcbarzyk.dev`;

    const accent = this.accents.get(album.slug) ?? '#c4c6cc';
    this.root.style.setProperty('--accent', accent);
    this.detail.innerHTML = this.albumHtml(album, index);
    this.detail.scrollTop = 0;
    this.detail.inert = false;
    this.browse.inert = true;
    this.root.classList.add('album-open');
    this.detail.classList.remove('arrived');
    // Swap the lines from the shelf to the album's frame, gliding across
    this.lines.swapStack(this.lineYs, this.reducedMotion ? 0 : 0.8);
    this.lines.stackLight = true;
    this.glow();

    const canvas = this.detail.querySelector<HTMLCanvasElement>('.al-vinyl')!;
    this.vinyl?.halt();
    this.vinyl = new Vinyl(canvas, {
      onHover: (track) => this.hoverTrack(track, true),
      onSelect: (track) => this.playTrack(track),
      onTrack: (track) => this.trackChanged(track),
    });
    this.vinyl.resize();
    this.vinyl.load(
      album.tracks.map((track) => seconds(track.length)),
      album.tracks.map((track) => !!track.favorite),
      accent,
      { artist: album.artist, title: album.title },
    );
    this.wireAlbum(album, index);

    // The sleeve flies over from the crate, then the record slides out of it and starts turning
    const sleeve = this.detail.querySelector<HTMLElement>('.al-big-sleeve')!;
    const to = sleeve.getBoundingClientRect();
    if (from && !this.reducedMotion && to.width) {
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      sleeve.animate(
        [{ transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})` }, { transform: 'none' }],
        { duration: 700, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' },
      );
    }
    const delay = this.reducedMotion ? 0 : switching ? 250 : 650;
    this.dropTimer = window.setTimeout(() => {
      if (this.openIndex !== index) return;
      this.detail.classList.add('arrived');
      this.vinyl?.spin(true);
      this.sound.page = 'albums';
      this.sound.strum();
      // Then the needle goes down on the first track
      this.dropTimer = window.setTimeout(() => {
        if (this.openIndex === index && this.vinyl?.track === -1) this.playTrack(0, false);
      }, this.reducedMotion ? 0 : 1100);
    }, delay);
    if (!switching) setTimeout(() => this.detail.querySelector<HTMLElement>('.al-transport')?.focus({ preventScroll: true }), 700);
    this.runProgress();
  }

  /** Back to the crate. `history`: whether to take the album's address off too. */
  private closeAlbum(history = true, leaving = false): void {
    if (this.openIndex < 0) return;
    const index = this.openIndex;
    this.openIndex = -1;
    clearTimeout(this.dropTimer);
    cancelAnimationFrame(this.progressFrame);
    this.progressFrame = 0;
    this.sound.crackle(false);
    this.vinyl?.spin(false);
    const vinyl = this.vinyl;
    this.vinyl = null;
    setTimeout(() => vinyl?.halt(), 900);
    this.root.classList.remove('album-open');
    this.detail.classList.remove('arrived');
    this.detail.inert = true;
    this.browse.inert = false;
    if (history && window.history.state?.album) window.history.back();
    else if (history && location.pathname !== '/albums') window.history.replaceState({}, '', '/albums');
    document.title = 'Albums · tcbarzyk.dev';
    if (leaving) return;
    this.flipTo(index, true);
    this.lines.swapStack(this.lineYs, this.reducedMotion ? 0 : 0.8);
    this.lines.stackLight = true;
    this.glow();
    setTimeout(() => this.sleeves[this.centered]?.focus({ preventScroll: true }), 50);
  }

  private albumHtml(album: Review, index: number): string {
    const total = runtime(album.tracks);
    const minutes = Math.round(total / 60);
    const facts = [String(album.year), ...(album.genres?.length ? [album.genres.join(', ')] : []), `${album.tracks.length} tracks, ${minutes} min`];
    const bars = Array.from({ length: 10 }, (_, i) => {
      const fill = Math.max(0, Math.min(1, album.rating - i));
      return `<i style="--fill:${fill}; --k:${i}"></i>`;
    }).join('');
    const tracks = album.tracks
      .map(
        (track, i) => `
        <li class="al-track${track.favorite ? ' favorite' : ''}" data-track="${i}">
          <button type="button" class="al-track-button" aria-label="${escapeHtml(`Play ${track.title}`)}">
            <span class="al-track-num">${String(i + 1).padStart(2, '0')}</span>
            <span class="al-track-title">${escapeHtml(track.title)}${track.favorite ? '<span class="al-fav" title="A favorite" aria-label="A favorite"></span>' : ''}</span>
            <span class="al-track-length">${escapeHtml(track.length)}</span>
          </button>
          ${track.note ? `<p class="al-track-note">${escapeHtml(track.note)}</p>` : ''}
          <span class="al-track-progress" aria-hidden="true"></span>
        </li>`,
      )
      .join('');
    const prev = reviews[index - 1];
    const next = reviews[index + 1];
    const step = (other: Review | undefined, dir: 'prev' | 'next') =>
      other
        ? `<button type="button" class="al-step-button al-step-${dir}" data-index="${reviews.indexOf(other)}">
             <span class="al-step-dir">${dir === 'prev' ? '← Previous' : 'Next →'}</span>
             <span class="al-step-title">${escapeHtml(other.title)}</span>
             <span class="al-step-artist">${escapeHtml(other.artist)}</span>
           </button>`
        : '<span></span>';
    return `
      <article class="al-album" aria-label="${escapeHtml(`${album.title} by ${album.artist}`)}">
        <div class="al-hero">
          <div class="al-stage">
            <canvas class="al-vinyl" aria-label="The record. Each groove is a track: click one to drop the needle, or hold and turn the record."></canvas>
            <div class="al-big-sleeve">${coverHtml(album).replace(' loading="lazy"', '')}</div>
          </div>
          <div class="al-meta">
            <p class="al-artist">${escapeHtml(album.artist)}</p>
            <h2 class="al-title">${escapeHtml(album.title)}</h2>
            <p class="al-facts">${facts.map(escapeHtml).join('<span class="al-dot">·</span>')}</p>
            <div class="al-score" aria-label="${score(album.rating)} out of 10">
              <span class="al-score-num">${score(album.rating)}</span><span class="al-score-of">/10</span>
              <span class="al-meter" aria-hidden="true">${bars}</span>
            </div>
            <div class="al-player">
              <button type="button" class="al-transport" aria-label="Play">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path class="al-play-icon" d="M8 5.5v13l10.5-6.5z"/><path class="al-lift-icon" d="M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z"/></svg>
              </button>
              <div class="al-now-playing">
                <span class="al-np-label">Needle up</span>
                <span class="al-np-title"></span>
              </div>
              <span class="al-np-time"></span>
            </div>
            <p class="al-listened">Listened ${longDate(album.listened)}${album.link ? ` <span class="al-dot">·</span> <a href="${escapeHtml(album.link)}" target="_blank" rel="noopener noreferrer">Listen ↗</a>` : ''}</p>
          </div>
        </div>
        <div class="al-body">
          <div class="al-review">
            ${album.verdict ? `<p class="al-verdict">${album.verdict}</p>` : ''}
            ${album.review.map((paragraph) => `<p>${paragraph}</p>`).join('')}
          </div>
          <div class="al-side">
            <p class="al-side-label">Tracklist <span>${clock(total)}</span></p>
            <ol class="al-tracks">${tracks}</ol>
          </div>
        </div>
        <nav class="al-steps" aria-label="More albums">${step(prev, 'prev')}${step(next, 'next')}</nav>
      </article>`;
  }

  private wireAlbum(album: Review, index: number): void {
    const rows = Array.from(this.detail.querySelectorAll<HTMLElement>('.al-track'));
    rows.forEach((row, i) => {
      const button = row.querySelector<HTMLButtonElement>('.al-track-button')!;
      button.addEventListener('click', () => this.playTrack(i));
      button.addEventListener('pointerenter', () => this.hoverTrack(i, false));
      button.addEventListener('pointerleave', () => this.hoverTrack(-1, false));
      button.addEventListener('focus', () => this.hoverTrack(i, false));
      button.addEventListener('blur', () => this.hoverTrack(-1, false));
    });
    this.detail.querySelector('.al-transport')!.addEventListener('click', () => {
      if (!this.vinyl) return;
      if (this.vinyl.track >= 0) this.liftNeedle();
      else this.playTrack(0);
    });
    this.detail.querySelectorAll<HTMLButtonElement>('.al-step-button').forEach((button) =>
      button.addEventListener('click', () => this.openAlbum(Number(button.dataset.index))),
    );
    // Painted covers' accent is known; a real cover's may still be on its way
    if (album.cover && !this.accents.has(album.slug)) {
      void accentFromImage(album.cover).then((accent) => {
        if (accent && this.openIndex === index) this.root.style.setProperty('--accent', accent);
      });
    }
  }

  /** One track lit on both the record and the tracklist. From the record, it also sounds its note. */
  private hoverTrack(track: number, fromRecord: boolean): void {
    this.detail.querySelectorAll('.al-track').forEach((row, i) => row.classList.toggle('lit', i === track));
    if (!fromRecord) this.vinyl?.setHover(track);
    else if (track >= 0) {
      // Running a finger across the grooves plays them, softly
      this.sound.page = 'albums';
      this.sound.pluckStep(track, false, 0.35);
    }
  }

  private playTrack(track: number, user = true): void {
    if (!this.vinyl) return;
    this.vinyl.play(track);
    this.sound.page = 'albums';
    if (user) this.sound.pluckStep(track, true, 0.8);
    this.sound.crackle(true);
    // The needle going down sends a ripple through the lines
    if (!this.reducedMotion) this.lines.stackKick(0, true);
    this.trackChanged(track);
  }

  private liftNeedle(): void {
    this.vinyl?.lift();
    this.sound.crackle(false);
    this.trackChanged(-1);
  }

  /** The needle is on a new track (or off the record): show it on the tracklist and the player. */
  private trackChanged(track: number): void {
    const album = reviews[this.openIndex];
    if (!album) return;
    if (track < 0) this.sound.crackle(false);
    this.detail.querySelectorAll<HTMLElement>('.al-track').forEach((row, i) => {
      row.classList.toggle('playing', i === track);
      if (i !== track) row.style.setProperty('--progress', '0');
    });
    const transport = this.detail.querySelector<HTMLButtonElement>('.al-transport');
    transport?.classList.toggle('on', track >= 0);
    transport?.setAttribute('aria-label', track >= 0 ? 'Lift the needle' : 'Play');
    const label = this.detail.querySelector<HTMLElement>('.al-np-label');
    const title = this.detail.querySelector<HTMLElement>('.al-np-title');
    if (label && title) {
      label.textContent = track >= 0 ? `Side A · Track ${track + 1}` : 'Needle up';
      title.textContent = track >= 0 ? album.tracks[track].title : '';
    }
  }

  /** Keep the playing track's bar and clock up with the needle. */
  private runProgress(): void {
    cancelAnimationFrame(this.progressFrame);
    let lastText = '';
    const step = () => {
      const vinyl = this.vinyl;
      const album = reviews[this.openIndex];
      if (!vinyl || !album) return;
      const track = vinyl.track;
      const time = this.detail.querySelector<HTMLElement>('.al-np-time');
      if (track >= 0) {
        const length = seconds(album.tracks[track].length);
        const row = this.detail.querySelector<HTMLElement>(`.al-track[data-track="${track}"]`);
        row?.style.setProperty('--progress', vinyl.progress.toFixed(4));
        const text = `${clock(vinyl.progress * length)} / ${album.tracks[track].length}`;
        if (time && text !== lastText) time.textContent = lastText = text;
      } else if (time && lastText) time.textContent = lastText = '';
      this.progressFrame = requestAnimationFrame(step);
    };
    this.progressFrame = requestAnimationFrame(step);
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.visible || this.suspended || event.ctrlKey || event.metaKey || event.altKey) return;
    const typing = (event.target as HTMLElement).closest?.('input, textarea');
    if (typing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.openIndex >= 0) this.closeAlbum();
      else this.close();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const dir = event.key === 'ArrowLeft' ? -1 : 1;
      if (this.openIndex >= 0) {
        const next = this.openIndex + dir;
        if (next >= 0 && next < reviews.length) {
          this.flipTo(next, true);
          this.openAlbum(next);
        }
      } else this.flipTo(this.target + dir);
      return;
    }
    if (this.openIndex < 0 && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      this.flipTo(event.key === 'Home' ? 0 : reviews.length - 1);
      return;
    }
    if (this.openIndex >= 0 && event.key === ' ' && !(event.target as HTMLElement).closest('button, a')) {
      event.preventDefault();
      if (this.vinyl?.track === -1) this.playTrack(0);
      else this.liftNeedle();
    }
  }
}
