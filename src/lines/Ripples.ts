/** A disturbance that starts on one line and fades away. Distances are CSS pixels. */
export interface Impulse {
  line: number;
  /** Sideways vibration. Omit for light only. */
  pluck?: {
    /** Where the bend peaks, in pixels along the line from the middle of the field. */
    origin: number;
    /** Which way the line moves first. */
    direction: 1 | -1;
    amplitude: number;
    /** Vibrations per second. */
    frequency: number;
    duration: number;
    /** Distance along the line over which the vibration dies away. */
    reach: number;
    /** How much each neighboring line may differ in size, 0 to 1. */
    variation: number;
    /** Picks the neighbors' variations. */
    seed: number;
  };
  /** The whole line lights up, then fades. */
  light?: {
    /** Stroke color as an "r, g, b" string. */
    color: string;
    alpha: number;
    /** Stroke width in pixels. */
    width: number;
    duration: number;
  };
  /** Passes a weaker, later copy to neighboring lines. */
  spread?: {
    /** How many lines it reaches on each side. */
    lines: number;
    /** Seconds before it reaches each further line. */
    delay: number;
    /** Strength kept from one line to the next, 0 to 1. */
    falloff: number;
  };
}

export interface LineLight {
  width: number;
  color: string;
  alpha: number;
}

/** A light that stays on for as long as something is held. */
export interface Glow {
  color: string;
  alpha: number;
  width: number;
  /** Neighboring lines on each side that breathe along with it. */
  neighbors: number;
  /** Brightness of the nearest neighbor relative to the held line. */
  falloff: number;
  /** Seconds per breath. */
  period: number;
  fadeIn: number;
}

/** A string ringing for as long as it's held, pinned where it's held. */
export interface Shake {
  /** Furthest sideways swing, in pixels. */
  amplitude: number;
  /** Vibrations per second. */
  frequency: number;
  /** The still point, in pixels along the line from the middle of the field. */
  origin: number;
  /** Length of the single arc running up the line from there. */
  span: number;
  /** Neighboring lines on each side that ring along, and the share each keeps. */
  neighbors: number;
  falloff: number;
}

interface Active {
  impulse: Impulse;
  age: number;
  /** Cleared when a newer pluck on the same line takes over. */
  vibrating: boolean;
}

interface Dim {
  line: number;
  amount: number;
  duration: number;
  age: number;
}

export class Ripples {
  private active: Active[] = [];
  private dims: Dim[] = [];
  private readonly glows = new Map<number, { glow: Glow; age: number }>();
  private readonly shakes = new Map<number, { shake: Shake; age: number }>();

  add(impulse: Impulse): void {
    if (impulse.pluck) {
      // Restart rather than stack, so fast repeats can't build up
      for (const other of this.active) {
        if (other.impulse.line === impulse.line) other.vibrating = false;
      }
    }
    this.active.push({ impulse, age: 0, vibrating: true });
  }

  /** Keep a line lit until `release`. Calling again while lit changes nothing. */
  hold(line: number, glow: Glow): void {
    if (!this.glows.has(line)) this.glows.set(line, { glow, age: 0 });
  }

  /** Keep a line vibrating until `release`. Call again to change how strongly. */
  shake(line: number, shake: Shake): void {
    this.shakes.set(line, { shake, age: this.shakes.get(line)?.age ?? 0 });
  }

  release(line: number): void {
    this.glows.delete(line);
    this.shakes.delete(line);
  }

  /** Where the vibration of held lines puts this one right now. */
  shakeOffset(line: number, along: number): number {
    return sum(this.shakeWaves(line), along);
  }

  /** The widest the held vibration reaches at a position: the edge of its blur. */
  shakeReach(line: number, along: number): number {
    let total = 0;
    for (const [source, { shake }] of this.shakes) {
      total += swing(shake, line - source) * Math.sin(((shake.origin - along) / shake.span) * Math.PI);
    }
    return total;
  }

  isShaking(line: number): boolean {
    for (const [source, { shake }] of this.shakes) {
      if (swing(shake, line - source) > 0) return true;
    }
    return false;
  }

  /** Briefly fade a line. `amount` is the share of its brightness removed. */
  dim(line: number, amount: number, duration: number): void {
    this.dims = this.dims.filter((d) => d.line !== line);
    this.dims.push({ line, amount, duration, age: 0 });
  }

  clear(): void {
    this.active = [];
    this.dims = [];
    this.glows.clear();
    this.shakes.clear();
  }

  update(dt: number): void {
    for (const entry of this.active) entry.age += dt;
    for (const dim of this.dims) dim.age += dt;
    for (const entry of this.glows.values()) entry.age += dt;
    for (const entry of this.shakes.values()) entry.age += dt;
    this.active = this.active.filter((entry) => entry.age < lifetime(entry.impulse));
    this.dims = this.dims.filter((dim) => dim.age < dim.duration);
  }

  /** Sideways displacement of a line at a position. */
  offset(line: number, along: number): number {
    return this.sampler(line)?.(along) ?? 0;
  }

  /**
   * The displacement along one line right now, or null if nothing is moving it.
   * Everything that doesn't depend on position is worked out once, here, so that
   * sampling many points is cheap.
   */
  sampler(line: number): ((along: number) => number) | null {
    const waves = this.shakeWaves(line);
    for (const { impulse, age, vibrating } of this.active) {
      const { pluck } = impulse;
      if (!pluck || !vibrating) continue;
      const reached = reach(impulse, line, age);
      if (!reached || reached.age >= pluck.duration) continue;
      const fade = (1 - reached.age / pluck.duration) ** 2;
      const steps = Math.abs(line - impulse.line);
      const variation = steps === 0 ? 1 : 1 + pluck.variation * scatter(pluck.seed, line);
      const size =
        pluck.direction *
        pluck.amplitude *
        variation *
        reached.strength *
        fade *
        Math.sin(reached.age * pluck.frequency * Math.PI * 2);
      if (size === 0) continue;
      waves.push((along) => {
        const distance = (along - pluck.origin) / pluck.reach;
        return size * Math.exp(-distance * distance);
      });
    }
    return waves.length === 0 ? null : (along) => sum(waves, along);
  }

  /** One function per held vibration that is moving this line. */
  private shakeWaves(line: number): Wave[] {
    const waves: Wave[] = [];
    for (const [source, { shake, age }] of this.shakes) {
      const size = swing(shake, line - source);
      if (size === 0) continue;
      const phase = age * shake.frequency * Math.PI * 2;
      // A fainter, faster overtone keeps the swing from looking mechanical
      const main = size * Math.sin(phase);
      const overtone = size * 0.25 * Math.sin(phase * 1.63);
      if (main === 0 && overtone === 0) continue;
      waves.push((along) => {
        const arc = ((shake.origin - along) / shake.span) * Math.PI;
        return main * Math.sin(arc) + overtone * Math.sin(arc * 3);
      });
    }
    return waves;
  }

  lights(line: number): LineLight[] {
    const lights: LineLight[] = [];
    for (const { impulse, age } of this.active) {
      const { light } = impulse;
      if (!light) continue;
      const reached = reach(impulse, line, age);
      if (!reached || reached.age >= light.duration) continue;
      lights.push({
        color: light.color,
        width: light.width,
        alpha: light.alpha * reached.strength * (1 - reached.age / light.duration) ** 1.5,
      });
    }
    for (const [source, { glow, age }] of this.glows) {
      const steps = Math.abs(line - source);
      if (steps > glow.neighbors) continue;
      const fadeIn = Math.min(age / glow.fadeIn, 1);
      // The held line stays steady while its neighbors swell and recede
      const breath = steps === 0 ? 1 : 0.5 - 0.5 * Math.cos((age / glow.period) * Math.PI * 2);
      lights.push({
        color: glow.color,
        width: glow.width,
        alpha: glow.alpha * glow.falloff ** steps * fadeIn * breath,
      });
    }
    return lights;
  }

  /** Multiplier for a line's resting brightness. */
  brightness(line: number): number {
    const dim = this.dims.find((d) => d.line === line);
    return dim ? 1 - dim.amount * (1 - dim.age / dim.duration) : 1;
  }
}

type Wave = (along: number) => number;

function sum(waves: Wave[], along: number): number {
  let total = 0;
  for (const wave of waves) total += wave(along);
  return total;
}

function swing({ amplitude, neighbors, falloff }: Shake, steps: number): number {
  const distance = Math.abs(steps);
  return distance > neighbors ? 0 : amplitude * falloff ** distance;
}

/** How strongly and for how long an impulse has been acting on a line, if at all. */
function reach(impulse: Impulse, line: number, age: number) {
  const steps = Math.abs(line - impulse.line);
  if (steps === 0) return { age, strength: 1 };
  const { spread } = impulse;
  if (!spread || steps > spread.lines) return null;
  const local = age - steps * spread.delay;
  return local < 0 ? null : { age: local, strength: spread.falloff ** steps };
}

/** A repeatable pseudo-random value from -1 to 1. */
function scatter(seed: number, line: number): number {
  const value = Math.sin(seed * 12.9898 + line * 78.233) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
}

function lifetime({ pluck, light, spread }: Impulse): number {
  const travel = spread ? spread.lines * spread.delay : 0;
  return Math.max(pluck?.duration ?? 0, light?.duration ?? 0) + travel;
}
