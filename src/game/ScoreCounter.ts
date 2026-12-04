const DIGITS = '0123456789';
/** Smaller jumps are the steady ticks of a hold, too frequent to finish a roll. */
const SMALLEST_ROLL = 25;

/** A score whose digits roll into place like an odometer. */
export class ScoreCounter {
  private readonly strips: HTMLElement[] = [];
  private value = -1;

  constructor(private readonly element: HTMLElement) {
    element.setAttribute('role', 'img');
    this.set(0);
  }

  set(value: number): void {
    if (value === this.value) return;
    const roll = Math.abs(value - this.value) >= SMALLEST_ROLL;
    this.value = value;
    const text = String(value);
    this.element.setAttribute('aria-label', text);

    // Columns are only rebuilt when the number of digits changes
    while (this.strips.length < text.length) this.addColumn();
    while (this.strips.length > text.length) {
      this.strips.shift();
      this.element.firstElementChild!.remove();
    }
    this.strips.forEach((strip, i) => {
      strip.style.transition = roll ? '' : 'none';
      strip.style.transform = `translateY(${-Number(text[i])}em)`;
    });
  }

  /** New columns go on the left, so existing digits keep their place value. */
  private addColumn(): void {
    const column = document.createElement('span');
    column.className = 'score-column';
    column.setAttribute('aria-hidden', 'true');
    const strip = document.createElement('span');
    strip.className = 'score-strip';
    for (const digit of DIGITS) {
      const cell = document.createElement('span');
      cell.textContent = digit;
      strip.append(cell);
    }
    column.append(strip);
    this.element.prepend(column);
    this.strips.unshift(strip);
  }
}
