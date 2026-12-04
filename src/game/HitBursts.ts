import { byPower, EFFECTS } from './effectsConfig';

/** The reaction above a pad to one successful hit. */
export interface Burst {
  lane: number;
  color: string;
  age: number;
  snap: { duration: number; stretch: number; alpha: number };
  /** Null for hits that don't earn a beam. */
  pillar: { duration: number; height: number; alpha: number } | null;
}

export class HitBursts {
  active: Burst[] = [];

  add(lane: number, color: string, power: number, grade: 'perfect' | 'good'): void {
    const { snap, pillar } = EFFECTS;
    // Both grades react the same way; a good hit is just smaller and has no beam
    const scale = grade === 'perfect' ? 1 : snap.goodScale;
    this.active.push({
      lane,
      color,
      age: 0,
      snap: {
        duration: byPower(snap.duration, power),
        stretch: byPower(snap.stretch, power) * scale,
        alpha: scale,
      },
      pillar:
        grade === 'perfect'
          ? {
              duration: byPower(pillar.duration, power),
              height: byPower(pillar.height, power),
              alpha: byPower(pillar.alpha, power),
            }
          : null,
    });
  }

  update(dt: number): void {
    for (const burst of this.active) burst.age += dt;
    this.active = this.active.filter(
      (burst) => burst.age < Math.max(burst.snap.duration, burst.pillar?.duration ?? 0),
    );
  }

  clear(): void {
    this.active = [];
  }
}

/** How far a pad is pushed down: 0 at rest, 1 fully pressed, negative on the rebound. */
export class PadSpring {
  depth = 0;
  private velocity = 0;

  /** Push the pad straight to the bottom. */
  strike(): void {
    this.depth = 1;
    this.velocity = 0;
  }

  /** Let a held pad jump up by `amount`, to spring back down. */
  bounce(amount: number): void {
    this.depth = 1 - amount;
    this.velocity = 0;
  }

  update(dt: number, held: boolean): void {
    const { stiffness, damping } = EFFECTS.pad;
    // Small fixed steps keep the spring stable through a slow frame
    for (let left = dt; left > 0; left -= 1 / 240) {
      const step = Math.min(left, 1 / 240);
      this.velocity += (stiffness * ((held ? 1 : 0) - this.depth) - damping * this.velocity) * step;
      this.depth += this.velocity * step;
    }
  }
}
