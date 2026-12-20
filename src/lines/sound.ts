/**
 * The sounds of the lines: a click on the home page strums a chord, and plucking a line on a
 * page sounds one note. Everything is synthesised in the browser (no audio files), and it is
 * silent until switched on; the choice is remembered.
 */

const STORAGE_KEY = 'line-sound';
const VOLUME = 0.16;
/** Seconds between the strings of a strummed chord. */
const STRUM = 0.055;

/** Chords for the home page, played in turn: a ii-V-I that wanders on to the vi and round again. */
const CHORDS = [
  [50, 57, 60, 64, 65], // Dm9
  [43, 53, 59, 64, 69], // G13
  [48, 55, 59, 62, 64], // Cmaj9
  [45, 55, 59, 60, 64], // Am9
];

/** The notes a plucked line can sound: a close cluster of C major pentatonic, so no two clash. */
const SCALE = [55, 57, 60, 62, 64, 67, 69, 72, 74, 76];
/**
 * Each page plays that cluster in its own key, as semitones from C. The home page's chords
 * stay in C.
 */
const KEYS: Record<string, number> = {
  home: 0, // C
  about: 3, // E flat
  experience: -2, // B flat
  projects: 2, // D
  albums: -3, // A
};
/** The furthest, in steps of the scale, that one note moves from the one before. */
const LEAP = 3;
/** How many notes from the bottom of the cluster the thick lines choose from. */
const LOW_NOTES = 5;

const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class LineSound {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private readonly strings = new Map<number, AudioBuffer>();
  private chord = 0;
  /** Where in the scale the last plucked note was. */
  private step = 4;
  /** The page being played on, which sets the key. */
  page = 'home';
  enabled = false;
  /** The record's surface noise, while a record is playing, and whether one is. */
  private crackleSource: AudioBufferSourceNode | null = null;
  private crackleGain: GainNode | null = null;
  private crackleWanted = false;

  constructor() {
    try {
      this.enabled = localStorage.getItem(STORAGE_KEY) === 'on';
    } catch {
      // Storage can be unavailable; the choice just won't be remembered
    }
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem(STORAGE_KEY, this.enabled ? 'on' : 'off');
    } catch {
      // As above
    }
    // Answer with a note, so you hear that it is on
    if (this.enabled) this.note();
    this.syncCrackle();
    return this.enabled;
  }

  /** The next chord, strummed from the bottom up. */
  strum(): void {
    if (!this.enabled) return;
    CHORDS[this.chord].forEach((midi, index) => this.play(midi, index * STRUM, 0.6));
    this.chord = (this.chord + 1) % CHORDS.length;
  }

  /**
   * One note, never the same as the last: a short hop up or down the scale from it, so that
   * clicking around wanders like a melody rather than jumping about at random.
   */
  note(low = false): void {
    if (!this.enabled) return;
    const hop = 1 + Math.floor(Math.random() * LEAP);
    let next = this.step + (Math.random() < 0.5 ? -hop : hop);
    // Turn back at either end of the scale
    if (next < 0 || next >= SCALE.length) next = 2 * this.step - next;
    this.step = next;
    // A thick line is a heavier string: the same wander, an octave down and within the lower notes
    const midi = low ? SCALE[next % LOW_NOTES] - 12 : SCALE[next];
    this.play(midi + (KEYS[this.page] ?? 0), 0, 1);
  }

  /**
   * One particular note: `step` counts up the scale and wraps round, so stepping through a
   * row of things one by one plays a run, the same run every time.
   */
  pluckStep(step: number, low = false, level = 0.7): void {
    if (!this.enabled) return;
    const at = ((step % SCALE.length) + SCALE.length) % SCALE.length;
    const midi = low ? SCALE[at % LOW_NOTES] - 12 : SCALE[at];
    this.play(midi + (KEYS[this.page] ?? 0), 0, level);
  }

  /** The surface noise of a record: on while one is playing (and sound is on), off otherwise. */
  crackle(on: boolean): void {
    this.crackleWanted = on;
    this.syncCrackle();
  }

  private syncCrackle(): void {
    const want = this.crackleWanted && this.enabled;
    if (want && !this.crackleSource) {
      // Only ever switched on by a click, so the audio is allowed to start
      if (!this.context) {
        this.context = new AudioContext();
        this.output = this.build(this.context);
      }
      const context = this.context;
      if (context.state === 'suspended') void context.resume();
      const source = context.createBufferSource();
      source.buffer = this.surface(context);
      source.loop = true;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, context.currentTime);
      gain.gain.linearRampToValueAtTime(1, context.currentTime + 0.6);
      // Straight out, round the echo, which would smear the clicks
      source.connect(gain).connect(context.destination);
      source.start();
      this.crackleSource = source;
      this.crackleGain = gain;
    } else if (!want && this.crackleSource && this.context) {
      const { currentTime } = this.context;
      const source = this.crackleSource;
      this.crackleGain!.gain.cancelScheduledValues(currentTime);
      this.crackleGain!.gain.setValueAtTime(this.crackleGain!.gain.value, currentTime);
      this.crackleGain!.gain.linearRampToValueAtTime(0, currentTime + 0.4);
      source.stop(currentTime + 0.45);
      this.crackleSource = null;
      this.crackleGain = null;
    }
  }

  private surfaceBuffer: AudioBuffer | null = null;

  /**
   * A few seconds of a record's surface, made up: a low, warm hiss, the odd soft pop, and
   * now and then a sharper tick of dust. Very quiet; it should be felt more than heard.
   */
  private surface(context: AudioContext): AudioBuffer {
    if (this.surfaceBuffer) return this.surfaceBuffer;
    const rate = context.sampleRate;
    const length = Math.floor(rate * 6);
    const buffer = context.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    let hiss = 0;
    for (let i = 0; i < length; i++) {
      hiss += (Math.random() * 2 - 1 - hiss) * 0.08;
      data[i] = hiss * 0.012;
    }
    const pops = 70;
    for (let p = 0; p < pops; p++) {
      const at = Math.floor(Math.random() * (length - rate * 0.01));
      const sharp = Math.random() < 0.25;
      const size = (sharp ? 0.09 : 0.035) * (0.4 + Math.random() * 0.6);
      const decay = sharp ? 0.0006 : 0.0018;
      const span = Math.floor(rate * decay * 6);
      const sign = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < span; i++) {
        const t = i / rate;
        data[at + i] += sign * size * Math.exp(-t / decay) * Math.cos(t * (sharp ? 9000 : 2400));
      }
    }
    // Fade the ends together so the loop doesn't click where it joins
    const edge = Math.floor(rate * 0.05);
    for (let i = 0; i < edge; i++) {
      const k = i / edge;
      data[i] = data[i] * k + data[length - edge + i] * (1 - k);
    }
    this.surfaceBuffer = context.createBuffer(1, length - edge, rate);
    this.surfaceBuffer.getChannelData(0).set(data.subarray(0, length - edge));
    return this.surfaceBuffer;
  }

  private play(midi: number, delay: number, level: number): void {
    // Browsers only allow audio to start from a click or key, which is where this is called from
    if (!this.context) {
      this.context = new AudioContext();
      this.output = this.build(this.context);
    }
    const context = this.context;
    if (context.state === 'suspended') void context.resume();
    const source = context.createBufferSource();
    source.buffer = this.string(context, midi);
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(this.output!);
    source.start(context.currentTime + delay);
  }

  /** Master volume, a soft top end, and a faint echo to give the strings some room. */
  private build(context: AudioContext): GainNode {
    const input = context.createGain();
    input.gain.value = VOLUME;
    const soften = context.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 1500;
    soften.Q.value = 0.4;
    const echo = context.createDelay(1);
    echo.delayTime.value = 0.27;
    const feedback = context.createGain();
    feedback.gain.value = 0.28;
    const wet = context.createGain();
    wet.gain.value = 0.25;
    input.connect(soften);
    soften.connect(context.destination);
    soften.connect(echo);
    echo.connect(feedback).connect(echo);
    echo.connect(wet).connect(context.destination);
    return input;
  }

  /**
   * A plucked string (Karplus-Strong): a burst of noise goes round a loop one wavelength long,
   * losing a little brightness each time, which leaves a note that mellows as it fades.
   */
  private string(context: AudioContext, midi: number): AudioBuffer {
    const cached = this.strings.get(midi);
    if (cached) return cached;
    const rate = context.sampleRate;
    const length = Math.floor(rate * 2.4);
    const buffer = context.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    const period = Math.round(rate / frequency(midi));
    const loop = new Float32Array(period);
    // Heavily smoothed noise gives a soft fingertip rather than a pick. It goes round twice
    // so the smoothing wraps cleanly from the end of the loop back to the start.
    const noise = Float32Array.from({ length: period }, () => Math.random() * 2 - 1);
    let previous = 0;
    for (let i = 0; i < period * 2; i++) {
      previous += (noise[i % period] - previous) * 0.22;
      loop[i % period] = previous;
    }
    const mean = loop.reduce((sum, value) => sum + value, 0) / period;
    for (let i = 0; i < period; i++) loop[i] -= mean;
    // Smoothing takes away loudness, so bring every note back up to the same peak
    const peak = loop.reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;
    for (let i = 0; i < period; i++) loop[i] *= 0.7 / peak;
    for (let i = 0, at = 0; i < length; i++, at = (at + 1) % period) {
      const value = loop[at];
      data[i] = value * Math.min(i / (rate * 0.014), 1) * Math.min((length - i) / (rate * 0.2), 1);
      loop[at] = 0.997 * (0.5 * value + 0.5 * loop[(at + 1) % period]);
    }
    this.strings.set(midi, buffer);
    return buffer;
  }
}
