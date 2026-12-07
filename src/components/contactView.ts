import { contact } from '../data/contact';
import type { LineRenderer } from '../lines/LineRenderer';

/** How far the card leans toward the cursor at the edge of the screen, in degrees. */
const TILT_X = 10;
const TILT_Y = 11;
/** How quickly the card follows the cursor, per second. Higher is snappier. */
const FOLLOW = 7;
const FLIP_MS = 800;
/** How long the card takes to come out of the fabric, and to go back in. */
const ENTER_MS = 1200;
const LEAVE_MS = 750;
/** How far past the card's edges the lines part around the slot. */
const SLOT_MARGIN = 60;

/** The links in the data are written as anchors; take out where they go and what they say. */
function parseLink(html: string): { href: string; text: string } {
  const anchor = new DOMParser().parseFromString(html, 'text/html').querySelector('a');
  return { href: anchor?.href ?? '', text: anchor?.textContent ?? '' };
}

/** A small stand-in for the home page's fabric: filled ridges, each hiding the ones behind it. */
function ridgeArt(width: number, height: number): string {
  const rows = 15;
  const paths: string[] = [];
  for (let row = 0; row < rows; row++) {
    const depth = row / (rows - 1);
    const base = height * (0.42 + 0.56 * depth ** 1.3);
    const lift = 18 + 26 * depth;
    let d = '';
    for (let x = 0; x <= width; x += 8) {
      const wave = Math.sin(x * 0.011 + row * 0.55) * 0.6 + Math.sin(x * 0.0043 - row * 0.9) * 0.4;
      const y = base - lift * wave;
      d += `${x === 0 ? 'M' : 'L'}${x} ${y.toFixed(1)} `;
    }
    const alpha = (0.1 + 0.4 * depth).toFixed(2);
    paths.push(
      `<path d="${d}L${width} ${height + 4} L0 ${height + 4} Z" fill="var(--cv-card)" stroke="rgba(242,242,242,${alpha})" stroke-width="${(1 + depth * 0.8).toFixed(2)}"/>`,
    );
  }
  return `<svg class="cv-art" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${paths.join('')}</svg>`;
}

/**
 * The contact page: a business card that comes out of a slot in the fabric, leans
 * toward the cursor, flips over, and goes back in when you leave. It moves with
 * transforms only, so the browser never has to lay anything out again.
 */
export class ContactView {
  private readonly root: HTMLElement;
  private readonly card: HTMLElement;
  private readonly flipper: HTMLElement;
  private readonly front: HTMLElement;
  private readonly back: HTMLElement;
  private visible = false;
  private flipped = false;
  /** How far round the card has turned, in degrees. It only ever grows, so it keeps spinning the same way. */
  private angle = 0;
  private flipAnimation: Animation | null = null;
  private tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  private tiltFrame = 0;
  private lastFrame = 0;
  private leaveTimer = 0;

  constructor(
    container: HTMLElement,
    private readonly lines: LineRenderer,
    private readonly onClose: () => void,
  ) {
    const email = parseLink(contact.email);
    const github = parseLink(contact.github);
    const linkedin = parseLink(contact.linkedin);

    this.root = document.createElement('section');
    this.root.className = 'contact-view';
    this.root.setAttribute('aria-label', 'Contact');
    this.root.inert = true;
    this.root.innerHTML = `
      <header class="cv-header">
        <button class="cv-back" type="button"><kbd>Esc</kbd><span>Back</span></button>
      </header>
      <div class="cv-stage">
        <div class="cv-card">
          <div class="cv-flipper">
            <div class="cv-face cv-front">
              <div class="cv-top">
                <h2 class="cv-name">Teddy Barzyk</h2>
                <p class="cv-role">Full-Stack Engineer</p>
              </div>
              <dl class="cv-details">
                <div><dt>Email</dt><dd><button type="button" class="cv-copy" data-copy="${email.text}"><span class="cv-copy-text">${email.text}</span></button></dd></div>
                <div><dt>GitHub</dt><dd><a href="${github.href}" target="_blank" rel="noopener noreferrer">${github.text}</a></dd></div>
                <div><dt>LinkedIn</dt><dd><a href="${linkedin.href}" target="_blank" rel="noopener noreferrer">${linkedin.text}</a></dd></div>
              </dl>
              <div class="cv-glare"></div>
            </div>
            <div class="cv-face cv-reverse">
              ${ridgeArt(560, 320)}
              <p class="cv-back-text">Let's build something together.</p>
              <div class="cv-glare"></div>
            </div>
          </div>
        </div>
        <button class="cv-flip-hint" type="button"><kbd>F</kbd><span>Flip</span></button>
      </div>`;
    container.append(this.root);

    this.card = this.root.querySelector<HTMLElement>('.cv-card')!;
    this.flipper = this.root.querySelector<HTMLElement>('.cv-flipper')!;
    this.front = this.root.querySelector<HTMLElement>('.cv-front')!;
    this.back = this.root.querySelector<HTMLElement>('.cv-reverse')!;
    this.back.inert = true;

    this.root.querySelector('.cv-back')!.addEventListener('click', () => this.close());
    this.root.querySelector('.cv-flip-hint')!.addEventListener('click', () => this.flip());
    this.card.addEventListener('click', (event) => {
      // Links and the copy button do their own thing; anywhere else on the card turns it over
      if (!(event.target as HTMLElement).closest('a, button')) this.flip();
    });
    this.root.querySelector<HTMLButtonElement>('.cv-copy')!.addEventListener('click', (event) => void this.copy(event.currentTarget as HTMLButtonElement));
    // Once it is all the way out, nothing needs hiding any more
    this.card.addEventListener('animationend', (event) => {
      if (event.animationName === 'cv-enter' && this.visible) this.root.classList.add('settled');
    });

    // Clicking the empty space around the card puts it away
    this.root.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.cv-card, .cv-back, .cv-flip-hint')) this.close();
    });
    this.root.addEventListener('pointermove', (event) => this.aim(event));
    this.root.addEventListener('pointerleave', () => this.aimAt(0, 0));
    window.addEventListener('keydown', (event) => this.onKey(event));
  }

  private get reducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  open(): void {
    if (this.visible) return;
    window.clearTimeout(this.leaveTimer);
    this.visible = true;
    this.turnTo(0, false);
    this.root.classList.remove('settled', 'leaving');
    this.root.inert = false;

    // The slot is just under the card, and the card starts out of sight below it
    const { card } = this;
    const mouth = card.offsetTop + card.offsetHeight;
    this.root.style.setProperty('--mouth', `${mouth}px`);
    this.root.style.setProperty('--rise', `${card.offsetHeight + 40}px`);
    this.root.classList.add('visible');
    this.lines.setPocket(
      {
        x: card.offsetLeft + card.offsetWidth / 2,
        y: mouth,
        halfWidth: card.offsetWidth / 2 + SLOT_MARGIN,
        centerY: card.offsetTop + card.offsetHeight / 2,
        halfHeight: card.offsetHeight / 2,
      },
      this.reducedMotion ? 0 : ENTER_MS / 1000,
    );
    if (this.reducedMotion) this.root.classList.add('settled');
    setTimeout(() => this.root.querySelector<HTMLElement>('.cv-copy')?.focus({ preventScroll: true }), ENTER_MS);
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.inert = true;
    this.aimAt(0, 0);
    this.lines.setPocket(null, this.reducedMotion ? 0 : LEAVE_MS / 1000);
    // The card slides back into the slot before the page goes
    this.root.classList.remove('settled');
    this.root.classList.add('leaving');
    this.leaveTimer = window.setTimeout(
      () => this.root.classList.remove('visible', 'leaving'),
      this.reducedMotion ? 0 : LEAVE_MS,
    );
    this.onClose();
  }

  private async copy(button: HTMLButtonElement): Promise<void> {
    const text = button.querySelector<HTMLElement>('.cv-copy-text')!;
    const original = button.dataset.copy ?? '';
    try {
      await navigator.clipboard.writeText(original);
    } catch {
      // Blocked (or an older browser): leave the address as it is, to be selected by hand
      return;
    }
    text.textContent = 'Copied';
    button.classList.add('copied');
    setTimeout(() => {
      text.textContent = original;
      button.classList.remove('copied');
    }, 1400);
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.visible || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      this.flip();
    }
  }

  /** Turn the card over, lifting it toward the viewer while it goes. */
  private flip(): void {
    this.turnTo(this.angle + 180, true);
  }

  private turnTo(angle: number, animate: boolean): void {
    const from = this.angle;
    this.angle = angle;
    this.flipped = Math.round(angle / 180) % 2 !== 0;
    this.front.inert = this.flipped;
    this.back.inert = !this.flipped;
    this.flipAnimation?.cancel();
    this.flipper.style.transform = `rotateY(${angle}deg)`;
    if (!animate || this.reducedMotion || from === angle) return;
    const mid = (from + angle) / 2;
    this.flipAnimation = this.flipper.animate(
      [
        { transform: `rotateY(${from}deg) translateZ(0) scale(1)` },
        { transform: `rotateY(${mid}deg) translateZ(90px) scale(1.04)`, offset: 0.5 },
        { transform: `rotateY(${angle}deg) translateZ(0) scale(1)` },
      ],
      { duration: FLIP_MS, easing: 'cubic-bezier(0.45, 0.05, 0.25, 1)' },
    );
  }

  private aim(event: PointerEvent): void {
    if (event.pointerType === 'touch' || this.reducedMotion) return;
    const x = (event.clientX / window.innerWidth) * 2 - 1;
    const y = (event.clientY / window.innerHeight) * 2 - 1;
    this.aimAt(x, y);
  }

  /** Lean away from the side the cursor is on, as if pressed in: `x` and `y` run from -1 to 1. */
  private aimAt(x: number, y: number): void {
    this.tilt.tx = -y * TILT_X;
    this.tilt.ty = x * TILT_Y;
    this.card.style.setProperty('--gx', `${50 + x * 45}%`);
    this.card.style.setProperty('--gy', `${50 + y * 45}%`);
    if (!this.tiltFrame) {
      this.lastFrame = performance.now();
      this.tiltFrame = requestAnimationFrame(this.step);
    }
  }

  /** Ease toward the target lean, and stop asking for frames once it has arrived. */
  private step = (now: number): void => {
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    const follow = 1 - Math.exp(-dt * FOLLOW);
    const t = this.tilt;
    t.x += (t.tx - t.x) * follow;
    t.y += (t.ty - t.y) * follow;
    const settled = Math.abs(t.tx - t.x) < 0.02 && Math.abs(t.ty - t.y) < 0.02;
    if (settled) {
      t.x = t.tx;
      t.y = t.ty;
    }
    // Perfectly flat means no transform at all, which keeps the text crisp at rest
    this.card.style.transform = t.x === 0 && t.y === 0 ? '' : `rotateX(${t.x.toFixed(2)}deg) rotateY(${t.y.toFixed(2)}deg)`;
    this.tiltFrame = settled ? 0 : requestAnimationFrame(this.step);
  };
}
