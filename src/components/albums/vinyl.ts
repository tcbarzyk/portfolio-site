/**
 * The record on an album's page, drawn on a canvas: grooves cut one band per track (wider for
 * longer tracks), a label in the album's color, light that stays where it is while the disc
 * turns under it, and a tonearm that drops onto a track and works its way in, in real time.
 *
 * Everything is measured in units of the record's size `S`, so it scales as one piece. The
 * canvas is wider than the record to leave room for the arm.
 */

/** 33⅓ rpm, in radians a second. */
const SPIN = (33.333 / 60) * Math.PI * 2;
/** The record, and where the grooves start and stop, as shares of S. */
const RADIUS = 0.48;
const OUTER = 0.462;
const INNER = 0.2;
const LABEL = 0.16;
/** The quiet gap between two tracks. */
const GAP = 0.0045;
/** The arm: its pivot, length and how far its counterweight sticks out behind. */
const PIVOT = { x: 1.12, y: 0.17 };
const ARM = 0.8;
const COUNTERWEIGHT = 0.12;
/** Where the arm rests, off the record: pointing straight down. */
const REST = Math.PI / 2;
export const WIDTH_SHARE = 1.24;

export interface VinylHandlers {
  /** The track under the cursor, or -1. */
  onHover: (track: number) => void;
  /** A groove was clicked. */
  onSelect: (track: number) => void;
  /** The needle has moved on to another track by itself (-1: the record has finished). */
  onTrack: (track: number) => void;
}

export class Vinyl {
  private readonly ctx: CanvasRenderingContext2D;
  private size = 300;
  private ratio = 1;
  /** The grooves, cut once per album and size, then turned with the record. */
  private disc: HTMLCanvasElement | null = null;

  private lengths: number[] = [];
  private favorites: boolean[] = [];
  /** Where each track's band starts and ends, outer edge first, as shares of S. */
  private bands: { outer: number; inner: number }[] = [];
  private accent = '#c4c6cc';
  private labelText = { artist: '', title: '' };

  private angle = 0;
  private velocity = 0;
  private armAngle = REST;
  /** 0 when the arm is hidden (while the record slides out), 1 once it's there. */
  armShown = 0;
  private armShowTarget = 0;
  private hover = -1;
  private playing = -1;
  private elapsed = 0;
  private spinning = false;

  private drag: { id: number; last: number; lastTime: number; moved: number; startX: number; startY: number } | null = null;
  private frame = 0;
  private lastFrame = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: VinylHandlers,
  ) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('pointermove', (event) => this.onMove(event));
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.setHover(-1, true);
    });
    canvas.addEventListener('pointerdown', (event) => this.onDown(event));
    canvas.addEventListener('pointerup', (event) => this.onUp(event));
    canvas.addEventListener('pointercancel', () => (this.drag = null));
  }

  private get reducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Put a new album on. */
  load(lengths: number[], favorites: boolean[], accent: string, label: { artist: string; title: string }): void {
    this.lengths = lengths;
    this.favorites = favorites;
    this.accent = accent;
    this.labelText = label;
    this.playing = -1;
    this.elapsed = 0;
    this.hover = -1;
    this.armAngle = REST;
    this.armShown = 0;
    this.armShowTarget = 0;
    this.angle = Math.random() * Math.PI * 2;
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    const usable = OUTER - INNER - GAP * Math.max(0, lengths.length - 1);
    let at = OUTER;
    this.bands = lengths.map((length) => {
      const width = (length / total) * usable;
      const band = { outer: at, inner: at - width };
      at -= width + GAP;
      return band;
    });
    this.disc = null;
    this.render();
  }

  /** Match the canvas to its size on screen. */
  resize(): void {
    const width = this.canvas.clientWidth;
    if (!width) return;
    this.size = width / WIDTH_SHARE;
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.ratio);
    this.canvas.height = Math.round(this.size * this.ratio);
    this.disc = null;
    this.render();
  }

  /** Turn at 33⅓ (or slow to a stop), and show or hide the arm. */
  spin(on: boolean): void {
    this.spinning = on;
    this.armShowTarget = on ? 1 : 0;
    if (!on) this.playing = -1;
    this.wake();
  }

  /** Drop the needle at the start of a track. */
  play(track: number): void {
    if (track < 0 || track >= this.lengths.length) return;
    this.playing = track;
    this.elapsed = 0;
    this.spinning = true;
    this.armShowTarget = 1;
    this.wake();
  }

  /** Lift the needle; the record keeps turning. */
  lift(): void {
    this.playing = -1;
    this.wake();
  }

  get track(): number {
    return this.playing;
  }

  /** How far through the playing track the needle is, 0 to 1. */
  get progress(): number {
    if (this.playing < 0) return 0;
    return Math.min(this.elapsed / (this.lengths[this.playing] || 1), 1);
  }

  setHover(track: number, notify = false): void {
    if (track === this.hover) return;
    this.hover = track;
    if (notify) this.handlers.onHover(track);
    this.wake();
  }

  /** Stop drawing, for when the record is put away. */
  halt(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private wake(): void {
    if (this.frame) return;
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    const still = this.update(dt);
    this.render();
    this.frame = still ? 0 : requestAnimationFrame(this.tick);
  };

  /** Move everything on by `dt` seconds. True once nothing is moving, so the loop can sleep. */
  private update(dt: number): boolean {
    const reduced = this.reducedMotion;
    if (!this.drag) {
      const target = this.spinning && !reduced ? SPIN : 0;
      // Spins up quickly, like a direct drive; coasts down slowly
      const rate = target > this.velocity ? 2.6 : 0.9;
      this.velocity += (target - this.velocity) * (1 - Math.exp(-dt * rate));
      if (Math.abs(this.velocity - target) < 0.001) this.velocity = target;
      this.angle += this.velocity * dt;
    }

    if (this.playing >= 0) {
      this.elapsed += dt;
      if (this.elapsed >= this.lengths[this.playing]) {
        const next = this.playing + 1 < this.lengths.length ? this.playing + 1 : -1;
        this.playing = next;
        this.elapsed = 0;
        this.handlers.onTrack(next);
      }
    }

    this.armShown += (this.armShowTarget - this.armShown) * (1 - Math.exp(-dt * 5));
    if (Math.abs(this.armShown - this.armShowTarget) < 0.002) this.armShown = this.armShowTarget;
    const armTarget = this.playing >= 0 ? this.armFor(this.needleRadius()) : REST;
    // The arm swings over at a steady, mechanical pace, then follows the groove exactly
    const step = reduced ? Infinity : dt * 1.6;
    const diff = armTarget - this.armAngle;
    this.armAngle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;

    const turning = this.velocity !== 0 || this.drag !== null || this.playing >= 0;
    return !turning && this.armAngle === armTarget && this.armShown === this.armShowTarget;
  }

  /** How far from the middle the needle is in the playing track's band. */
  private needleRadius(): number {
    const band = this.bands[this.playing];
    return band.outer - (band.outer - band.inner) * this.progress;
  }

  /** The arm's angle that puts the stylus `radius` from the middle of the record. */
  private armFor(radius: number): number {
    const dx = PIVOT.x - 0.5;
    const dy = PIVOT.y - 0.5;
    const d = Math.hypot(dx, dy);
    const k = (radius * radius - d * d - ARM * ARM) / (2 * ARM);
    return Math.atan2(dy, dx) + Math.acos(Math.max(-1, Math.min(1, k / d)));
  }

  private trackAt(event: PointerEvent): number {
    const rect = this.canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / this.size - 0.5;
    const y = (event.clientY - rect.top) / this.size - 0.5;
    const r = Math.hypot(x, y);
    return this.bands.findIndex((band) => r <= band.outer + GAP / 2 && r >= band.inner - GAP / 2);
  }

  private pointerAngle(event: PointerEvent): number {
    const rect = this.canvas.getBoundingClientRect();
    return Math.atan2(event.clientY - rect.top - this.size / 2, event.clientX - rect.left - this.size / 2);
  }

  private onMove(event: PointerEvent): void {
    if (this.drag && event.pointerId === this.drag.id) {
      // Holding the record turns it by hand, like a DJ
      const a = this.pointerAngle(event);
      let delta = a - this.drag.last;
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      this.angle += delta;
      const now = performance.now();
      const dt = Math.max((now - this.drag.lastTime) / 1000, 0.001);
      this.velocity = this.velocity * 0.6 + (delta / dt) * 0.4;
      this.drag.last = a;
      this.drag.lastTime = now;
      this.drag.moved = Math.max(this.drag.moved, Math.hypot(event.clientX - this.drag.startX, event.clientY - this.drag.startY));
      this.wake();
      return;
    }
    const track = this.trackAt(event);
    this.canvas.style.cursor = track >= 0 ? 'pointer' : this.onRecord(event) ? 'grab' : '';
    this.setHover(track, true);
  }

  private onRecord(event: PointerEvent): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const r = Math.hypot(event.clientX - rect.left - this.size / 2, event.clientY - rect.top - this.size / 2);
    return r <= this.size * RADIUS;
  }

  private onDown(event: PointerEvent): void {
    if (!this.onRecord(event)) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.drag = {
      id: event.pointerId,
      last: this.pointerAngle(event),
      lastTime: performance.now(),
      moved: 0,
      startX: event.clientX,
      startY: event.clientY,
    };
    this.canvas.style.cursor = 'grabbing';
    this.wake();
  }

  private onUp(event: PointerEvent): void {
    if (!this.drag || event.pointerId !== this.drag.id) return;
    const { moved } = this.drag;
    this.drag = null;
    this.canvas.style.cursor = '';
    // Held still, it was a click: drop the needle on that groove
    if (moved < 6) {
      const track = this.trackAt(event);
      if (track >= 0) this.handlers.onSelect(track);
    }
    this.wake();
  }

  /** The grooves, cut once. Faint flaws in the vinyl are what you see turning. */
  private cut(): HTMLCanvasElement {
    const px = Math.round(this.size * this.ratio);
    const disc = document.createElement('canvas');
    disc.width = disc.height = px;
    const c = disc.getContext('2d')!;
    const S = px;
    const mid = S / 2;
    c.translate(mid, mid);

    c.beginPath();
    c.arc(0, 0, RADIUS * S, 0, Math.PI * 2);
    c.fillStyle = '#0c0d10';
    c.fill();
    // The raised rim, and the smooth run-in before the first groove
    c.lineWidth = Math.max(1, S * 0.006);
    c.strokeStyle = 'rgba(255,255,255,0.07)';
    c.beginPath();
    c.arc(0, 0, RADIUS * S - c.lineWidth / 2, 0, Math.PI * 2);
    c.stroke();

    // The grooves: one fine ring for every couple of device pixels across each band
    const pitch = Math.max(2, this.ratio * 1.6);
    for (const band of this.bands) {
      for (let r = band.outer * S; r > band.inner * S; r -= pitch) {
        const wobble = 0.045 + 0.03 * Math.sin(r * 0.37) + 0.02 * Math.sin(r * 0.071);
        c.strokeStyle = `rgba(255,255,255,${wobble.toFixed(3)})`;
        c.lineWidth = Math.max(0.6, this.ratio * 0.5);
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.stroke();
      }
    }
    // The gaps between tracks are smooth, so they catch less light: a dark band with a fine edge
    for (let i = 0; i < this.bands.length - 1; i++) {
      const r = (this.bands[i].inner - GAP / 2) * S;
      c.strokeStyle = '#08090b';
      c.lineWidth = GAP * S * 0.8;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.stroke();
    }
    // Flaws: short arcs of dust and wear, lighter than the grooves
    let seed = this.lengths.length * 97 + 13;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 46; i++) {
      const r = (INNER + random() * (OUTER - INNER)) * S;
      const start = random() * Math.PI * 2;
      c.strokeStyle = `rgba(255,255,255,${(0.04 + random() * 0.08).toFixed(3)})`;
      c.lineWidth = Math.max(0.6, this.ratio * (0.4 + random() * 0.6));
      c.beginPath();
      c.arc(0, 0, r, start, start + 0.08 + random() * 0.5);
      c.stroke();
    }
    return disc;
  }

  render(): void {
    const { ctx } = this;
    const S = this.size;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, S * WIDTH_SHARE, S);
    if (!this.bands.length) return;
    this.disc ??= this.cut();
    const mid = S / 2;

    // A soft shadow on the platter, then the record, turned
    ctx.save();
    ctx.translate(mid, mid);
    ctx.beginPath();
    ctx.arc(0, S * 0.01, RADIUS * S * 1.01, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.filter = 'blur(6px)';
    ctx.fill();
    ctx.filter = 'none';
    ctx.rotate(this.angle);
    ctx.drawImage(this.disc, -mid, -mid, S, S);
    ctx.restore();

    // The tracks: the one under the cursor lights up, the playing one glows, favorites shine a thread
    ctx.save();
    ctx.translate(mid, mid);
    this.bands.forEach((band, index) => {
      const hovered = index === this.hover;
      const playing = index === this.playing;
      if (hovered || playing) {
        ctx.globalAlpha = hovered ? 0.2 : 0.1;
        ctx.fillStyle = this.accent;
        ctx.beginPath();
        ctx.arc(0, 0, band.outer * S, 0, Math.PI * 2);
        ctx.arc(0, 0, band.inner * S, 0, Math.PI * 2, true);
        ctx.fill();
      }
      if (this.favorites[index]) {
        ctx.globalAlpha = hovered ? 0.9 : 0.45;
        ctx.strokeStyle = this.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, ((band.outer + band.inner) / 2) * S, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;

    // Light from the room: two bright wedges that stay put while the record turns under them
    const sheen = typeof ctx.createConicGradient === 'function' ? ctx.createConicGradient(-Math.PI / 4, 0, 0) : null;
    if (sheen) {
      const stops: [number, number][] = [[0, 0], [0.06, 0.16], [0.1, 0.03], [0.2, 0], [0.5, 0], [0.56, 0.11], [0.6, 0.02], [0.7, 0], [1, 0]];
      for (const [at, alpha] of stops) sheen.addColorStop(at, `rgba(255,255,255,${alpha})`);
      ctx.fillStyle = sheen;
      ctx.beginPath();
      ctx.arc(0, 0, OUTER * S, 0, Math.PI * 2);
      ctx.arc(0, 0, INNER * S * 0.95, 0, Math.PI * 2, true);
      ctx.fill();
    }

    // The label, which turns with the record so you can see it going round
    ctx.rotate(this.angle);
    ctx.beginPath();
    ctx.arc(0, 0, LABEL * S, 0, Math.PI * 2);
    ctx.fillStyle = this.accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, LABEL * S * 0.93, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(12,13,16,0.85)';
    ctx.textAlign = 'center';
    const small = Math.max(7, S * 0.026);
    ctx.font = `600 ${small}px Oxanium, sans-serif`;
    ctx.fillText(this.labelText.artist.toUpperCase(), 0, -LABEL * S * 0.42, LABEL * S * 1.5);
    ctx.font = `italic ${small * 1.25}px Newsreader, Georgia, serif`;
    ctx.fillText(this.labelText.title, 0, LABEL * S * 0.55, LABEL * S * 1.5);
    ctx.font = `600 ${small * 0.8}px Oxanium, sans-serif`;
    ctx.fillText('33⅓', 0, LABEL * S * 0.8);
    ctx.beginPath();
    ctx.arc(0, 0, S * 0.012, 0, Math.PI * 2);
    ctx.fillStyle = '#1e222a';
    ctx.fill();
    ctx.restore();

    this.drawArm(S);
  }

  private drawArm(S: number): void {
    if (this.armShown < 0.01) return;
    const { ctx } = this;
    const px = PIVOT.x * S;
    const py = PIVOT.y * S;
    const cos = Math.cos(this.armAngle);
    const sin = Math.sin(this.armAngle);
    const tipX = px + cos * ARM * S;
    const tipY = py + sin * ARM * S;
    ctx.save();
    ctx.globalAlpha = this.armShown;
    ctx.lineCap = 'round';

    // Its shadow, cast a little down and to the left
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = S * 0.016;
    ctx.beginPath();
    ctx.moveTo(px - S * 0.012, py + S * 0.018);
    ctx.lineTo(tipX - S * 0.012, tipY + S * 0.018);
    ctx.stroke();

    // The base it swings on
    ctx.beginPath();
    ctx.arc(px, py, S * 0.058, 0, Math.PI * 2);
    ctx.fillStyle = '#2a2f3a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Counterweight, behind the pivot
    ctx.strokeStyle = '#8b93a3';
    ctx.lineWidth = S * 0.034;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(px - cos * COUNTERWEIGHT * 0.45 * S, py - sin * COUNTERWEIGHT * 0.45 * S);
    ctx.lineTo(px - cos * COUNTERWEIGHT * S, py - sin * COUNTERWEIGHT * S);
    ctx.stroke();

    // The arm itself
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#c4c6cc';
    ctx.lineWidth = S * 0.011;
    ctx.beginPath();
    ctx.moveTo(px - cos * COUNTERWEIGHT * 0.45 * S, py - sin * COUNTERWEIGHT * 0.45 * S);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, S * 0.022, 0, Math.PI * 2);
    ctx.fillStyle = '#c4c6cc';
    ctx.fill();

    // The headshell, angled in toward the grooves, with the accent on the cartridge
    ctx.translate(tipX, tipY);
    ctx.rotate(this.armAngle + 0.4);
    ctx.fillStyle = '#e6e8ec';
    ctx.fillRect(-S * 0.008, -S * 0.022, S * 0.058, S * 0.044);
    ctx.fillStyle = this.accent;
    ctx.fillRect(S * 0.008, -S * 0.012, S * 0.026, S * 0.024);
    ctx.restore();
  }
}
