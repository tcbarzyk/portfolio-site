/** A time-based 0 → 1 progress value with smooth easing. */
export class Tween {
  private elapsed = 0;
  private duration = 0;

  restart(duration: number): void {
    this.elapsed = 0;
    this.duration = duration;
  }

  advance(dt: number): void {
    this.elapsed = Math.min(this.elapsed + dt, this.duration);
  }

  get value(): number {
    if (this.duration <= 0) return 1;
    const t = this.elapsed / this.duration;
    return t * t * (3 - 2 * t);
  }
}
