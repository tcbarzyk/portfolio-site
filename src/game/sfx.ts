import { SFX, type HitSound } from './effectsConfig';
import { HIT_SOUNDS, loadSettings, VOLUME_STEPS } from './settings';

export type Sound = keyof typeof SFX.sounds | 'perfect' | 'good' | 'holdEnd';

/**
 * One tone. `to` slides the pitch over its length; `at` delays its start, in
 * seconds. A wave of 'noise' plays filtered hiss, with `frequency` as the cutoff.
 */
export interface Voice {
  wave: OscillatorType | 'noise';
  frequency: number;
  to?: number;
  at?: number;
  /** Seconds to swell to full loudness. */
  attack?: number;
  length: number;
  gain: number;
}

/** Soft sound effects, made on the spot so there are no files to load. */
class SoundEffects {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private level: number | null = null;
  private chosen: HitSound | null = null;

  /** 0 to 1. Read from the saved settings until set. */
  set volume(level: number) {
    this.level = level;
    if (this.master) this.master.gain.value = level * SFX.master;
  }

  get volume(): number {
    return (this.level ??= loadSettings().sfxVolume / VOLUME_STEPS);
  }

  /** Which hit sound to use. Read from the saved settings until set. */
  set hit(name: HitSound) {
    this.chosen = name;
  }

  get hit(): HitSound {
    return (this.chosen ??= HIT_SOUNDS[loadSettings().hitSound]);
  }

  play(sound: Sound): void {
    const context = this.ready();
    if (!context) return;
    const hit: Voice[] = SFX.hits[this.hit];
    if (sound === 'perfect') this.voices(context, hit, 1);
    else if (sound === 'good') this.voices(context, hit.slice(0, 1), SFX.goodLevel);
    else if (sound === 'holdEnd') this.voices(context, hit, SFX.holdEndLevel);
    else this.voices(context, SFX.sounds[sound], 1);
  }

  private voices(context: AudioContext, voices: Voice[], level: number): void {
    for (const voice of voices) this.voice(context, voice, level);
  }

  /** The context, if a sound made now would be heard now. */
  private ready(): AudioContext | null {
    if (this.volume === 0 || typeof AudioContext === 'undefined') return null;
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.master.gain.value = this.volume * SFX.master;
      const soften = this.context.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = SFX.softness;
      this.master.connect(soften).connect(this.context.destination);
    }
    if (this.context.state === 'running') return this.context;
    // Browsers hold audio back until a click or key press. Anything scheduled
    // meanwhile would all sound at once, so it is dropped instead
    void this.context.resume();
    return null;
  }

  private voice(context: AudioContext, voice: Voice, level: number): void {
    const { wave, frequency, to, at = 0, attack = 0.003, length } = voice;
    const start = context.currentTime + at;
    const gain = context.createGain();
    // Easing in avoids the click of a tone that starts at full strength
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(voice.gain * level, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    gain.connect(this.master!);
    if (wave === 'noise') {
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      source.buffer = this.hiss(context);
      filter.type = 'lowpass';
      filter.frequency.value = frequency;
      source.connect(filter).connect(gain);
      source.start(start);
      source.stop(start + length);
      return;
    }
    const source = context.createOscillator();
    source.type = wave;
    source.frequency.setValueAtTime(frequency, start);
    if (to) source.frequency.exponentialRampToValueAtTime(to, start + length);
    source.connect(gain);
    source.start(start);
    source.stop(start + length);
  }

  private hiss(context: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const buffer = context.createBuffer(1, context.sampleRate / 2, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    return (this.noise = buffer);
  }
}

export const sfx = new SoundEffects();
