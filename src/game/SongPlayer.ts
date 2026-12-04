/** Short silence before the audio starts. */
export const LEAD_IN_SECONDS = 0.5;
const FADE_SECONDS = 0.3;
/** Delay and fade-in when starting partway through a song. */
const RESUME_DELAY_SECONDS = 0.05;
const RESUME_FADE_SECONDS = 0.15;

/** Plays one song and reports the position the listener is currently hearing. */
export class SongPlayer {
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private startAt = 0;
  private level = 1;

  /**
   * `rate` is how fast the song plays. Positions are always in seconds as they
   * pass, so at double speed a song is half as long.
   */
  constructor(
    private readonly context: AudioContext,
    private readonly rate = 1,
  ) {}

  /** 0 to 1. */
  set volume(level: number) {
    this.level = level;
    this.gain?.gain.setValueAtTime(level, this.context.currentTime);
  }

  /** `source` is a URL, or a way to fetch the file's bytes. */
  async load(source: string | (() => Promise<ArrayBuffer>)): Promise<AudioBuffer> {
    if (typeof source !== 'string') return this.context.decodeAudioData(await source());
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Could not load ${source} (${response.status})`);
    return this.context.decodeAudioData(await response.arrayBuffer());
  }

  /** Play from `from` seconds into the song; a negative position waits that long first. */
  play(buffer: AudioBuffer, from = -LEAD_IN_SECONDS): void {
    this.stop();
    this.gain = this.context.createGain();
    this.gain.connect(this.context.destination);
    this.gain.gain.value = this.level;
    this.source = this.context.createBufferSource();
    this.source.buffer = buffer;
    this.source.playbackRate.value = this.rate;
    this.source.connect(this.gain);
    const offset = Math.max(from, 0);
    const when = this.context.currentTime + (from < 0 ? -from : RESUME_DELAY_SECONDS);
    if (offset > 0) {
      this.gain.gain.setValueAtTime(0, when);
      this.gain.gain.linearRampToValueAtTime(this.level, when + RESUME_FADE_SECONDS);
    }
    this.startAt = when - offset;
    this.source.start(when, offset * this.rate);
  }

  stop(): void {
    if (!this.source || !this.gain) return;
    const end = this.context.currentTime + FADE_SECONDS;
    this.gain.gain.setValueAtTime(this.level, this.context.currentTime);
    this.gain.gain.linearRampToValueAtTime(0, end);
    this.source.stop(end);
    this.source = null;
    this.gain = null;
  }

  /** Song position in seconds at a `performance.now()` timestamp. Negative during the lead-in. */
  timeAt(performanceTime: number): number {
    const now = performance.now();
    const stamp = this.context.getOutputTimestamp?.();
    let audible: number | null = null;
    // The output timestamp accounts for device latency and advances smoothly,
    // but some browsers report zeros or leave it unimplemented
    if (stamp?.contextTime && stamp.performanceTime) {
      const estimate = stamp.contextTime + (now - stamp.performanceTime) / 1000;
      if (Math.abs(estimate - this.context.currentTime) < 0.5) audible = estimate;
    }
    audible ??= this.context.currentTime - (this.context.outputLatency || this.context.baseLatency || 0);
    return audible - (now - performanceTime) / 1000 - this.startAt;
  }
}
