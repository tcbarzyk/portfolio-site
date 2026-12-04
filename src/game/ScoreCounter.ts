import { SCORE } from './effectsConfig';

const DIGITS = '0123456789';
/** Smaller jumps are the steady ticks of a hold, too frequent to finish a roll. */
const SMALLEST_ROLL = 25;

/** A score whose digits roll into place like an odometer, and react to points. */
export class ScoreCounter {
  /** One entry per character, left to right; separators have no strip. */
  private readonly cells: { element: HTMLElement; strip: HTMLElement | null }[] = [];
  private value = -1;
  private surgeLevel = 0;
  private surgeTime = 0;
  private surgeColor = '';

  /**
   * `element` receives the digits. `body` wraps it and swells during holds,
   * kept separate so that doesn't fight the pop animation.
   */
  constructor(
    private readonly element: HTMLElement,
    private readonly body: HTMLElement,
  ) {
    element.setAttribute('role', 'img');
    this.set(0);
  }

  set(value: number): void {
    if (value === this.value) return;
    const roll = Math.abs(value - this.value) >= SMALLEST_ROLL;
    this.value = value;
    const text = value.toLocaleString('en-US');
    this.element.setAttribute('aria-label', text);

    // New characters go on the left, so existing ones keep their place value
    while (this.cells.length < text.length) this.addCell(text[text.length - 1 - this.cells.length]);
    while (this.cells.length > text.length) this.cells.shift()!.element.remove();
    this.cells.forEach(({ strip }, i) => {
      if (!strip) return;
      strip.style.transition = roll ? '' : 'none';
      strip.style.transform = `translateY(${-Number(text[i])}em)`;
    });
  }

  /** Jump, flash a color and ripple the digits from right to left. `strength` is 0 to 1. */
  pop(color: string, strength: number): void {
    const { scale, duration, hop, glow, stagger } = SCORE.pop;
    this.element.animate(
      [
        { transform: 'scale(1)' },
        {
          transform: `scale(${1 + scale * strength})`,
          color: `rgb(${color})`,
          textShadow: `0 0 ${glow * strength}em rgb(${color})`,
          offset: 0.2,
        },
        { transform: 'scale(1)' },
      ],
      { duration, easing: 'ease-out' },
    );
    [...this.cells].reverse().forEach(({ element }, i) => {
      element.animate(
        [{ translate: '0 0' }, { translate: `0 ${-hop * strength}em`, offset: 0.4 }, { translate: '0 0' }],
        { duration: duration * 0.75, delay: i * stagger, easing: 'ease-in-out' },
      );
    });
  }

  /** Call every frame with the color of a hold in progress, or null. */
  surge(color: string | null, dt: number): void {
    const { scale, glow, attack, pulsesPerSecond } = SCORE.surge;
    if (color) this.surgeColor = color;
    this.surgeLevel += ((color ? 1 : 0) - this.surgeLevel) * Math.min(dt / attack, 1);
    if (this.surgeLevel < 0.01 && !color) {
      this.surgeLevel = 0;
      this.surgeTime = 0;
      this.body.style.scale = '';
      this.body.style.textShadow = '';
      return;
    }
    this.surgeTime += dt;
    const pulse = 0.75 + 0.25 * Math.sin(this.surgeTime * pulsesPerSecond * Math.PI * 2);
    const level = this.surgeLevel * pulse;
    this.body.style.scale = String(1 + scale * level);
    this.body.style.textShadow = `0 0 ${glow * level}em rgb(${this.surgeColor})`;
  }

  private addCell(character: string): void {
    const element = document.createElement('span');
    element.setAttribute('aria-hidden', 'true');
    let strip: HTMLElement | null = null;
    if (DIGITS.includes(character)) {
      element.className = 'score-column';
      strip = document.createElement('span');
      strip.className = 'score-strip';
      for (const digit of DIGITS) {
        const cell = document.createElement('span');
        cell.textContent = digit;
        strip.append(cell);
      }
      element.append(strip);
    } else {
      element.className = 'score-separator';
      element.textContent = character;
    }
    this.element.prepend(element);
    this.cells.unshift({ element, strip });
  }
}
