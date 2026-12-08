import type { Chart } from './chart';
import { PREVIEW } from './effectsConfig';
import { loadSettings, MUSIC_LEVEL, VOLUME_STEPS } from './settings';

interface Playing {
  id: string;
  /** Abandons the preview, fading out whatever is sounding. */
  stop: () => void;
}

/** Plays a snippet of the highlighted song, over and over, in the song list. */
export class SongPreview {
  private current: Playing | null = null;

  /**
   * Preview this song, or nothing if it names no moment to preview. One already
   * sounding under the same `id` carries on.
   */
  play(chart: Chart | undefined, id = chart?.id ?? ''): void {
    if (chart && this.current?.id === id) return;
    this.stop();
    const volume = (loadSettings().volume / VOLUME_STEPS) * PREVIEW.level * MUSIC_LEVEL;
    if (!chart || chart.preview === undefined || volume === 0) return;
    this.current = { id, stop: start(chart, chart.preview, volume) };
  }

  stop(): void {
    this.current?.stop();
    this.current = null;
  }
}

/** Returns the way to stop it. */
function start(chart: Chart, from: number, volume: number): () => void {
  let stopped = false;
  let audio: HTMLAudioElement | null = null;
  let url = '';
  let timer: number | undefined;

  /** Move the volume to `level` over the fade time, then carry on. */
  const fade = (level: number, then?: () => void) => {
    window.clearInterval(timer);
    const element = audio!;
    const initial = element.volume;
    const began = performance.now();
    timer = window.setInterval(() => {
      const progress = Math.min((performance.now() - began) / (PREVIEW.fade * 1000), 1);
      element.volume = initial + (level - initial) * progress;
      if (progress < 1) return;
      window.clearInterval(timer);
      then?.();
    }, 30);
  };

  const loop = () => {
    const element = audio!;
    element.currentTime = from;
    element
      .play()
      .then(() => {
        if (stopped) return;
        fade(volume, () => {
          // Counted on the audio's own clock, which waits if loading stalls
          timer = window.setInterval(() => {
            if (!element.ended && element.currentTime - from < PREVIEW.seconds) return;
            fade(0, loop);
          }, 100);
        });
      })
      // Browsers refuse sound before the page has been clicked or typed in
      .catch((error) => console.warn(error));
  };

  // A moment's wait, so running down the list doesn't load every song on the way
  const wait = window.setTimeout(async () => {
    try {
      const source = typeof chart.audio === 'string' ? chart.audio : null;
      const data = typeof chart.audio === 'string' ? null : await chart.audio();
      if (stopped) return;
      if (data) url = URL.createObjectURL(new Blob([data]));
      audio = new Audio(source ?? url);
      audio.volume = 0;
      audio.addEventListener('loadedmetadata', () => !stopped && loop(), { once: true });
    } catch (error) {
      console.warn(error);
    }
  }, PREVIEW.delay * 1000);

  return () => {
    stopped = true;
    window.clearTimeout(wait);
    window.clearInterval(timer);
    if (!audio) return;
    const element = audio;
    fade(0, () => {
      element.pause();
      element.removeAttribute('src');
      element.load();
      if (url) URL.revokeObjectURL(url);
    });
  };
}
