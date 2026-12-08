import type { Chart, Theme } from './chart';
import { saveSongs, type StoredSong } from './library';
import { parseOsu, UnsupportedMap, type OsuMap } from './osu';
import { themeFromImage } from './palette';
import { TempoMap } from './timing';
import { readZip, type ZipEntry } from './zip';

/** Colors for a song with no picture to take them from. */
const THEMES: Theme[] = [
  { lanes: ['253, 224, 138', '253, 190, 140', '251, 160, 160', '240, 150, 200'], accent: '251, 146, 120', background: '0, 0, 0' },
  { lanes: ['163, 230, 160', '110, 231, 183', '94, 214, 214', '125, 190, 250'], accent: '52, 211, 153', background: '0, 0, 0' },
  { lanes: ['94, 234, 212', '103, 232, 249', '147, 197, 253', '167, 139, 250'], accent: '129, 140, 248', background: '0, 0, 0' },
  { lanes: ['244, 114, 182', '232, 121, 249', '192, 132, 252', '129, 140, 248'], accent: '232, 121, 249', background: '0, 0, 0' },
];

const MAX_FILE_BYTES = 250 * 1024 * 1024;
/** Silence left after the last note, if the audio runs that long. */
const TAIL_SECONDS = 2;
/** Most notes a second, on average, for each difficulty; anything busier is insane. */
const DENSITY: [Chart['difficulty'], number][] = [
  ['easy', 2],
  ['medium', 3.5],
  ['hard', 5.5],
];

export interface ImportReport {
  /** Ids of the songs saved, easiest first within a title. */
  added: string[];
  /** Why each difficulty left out was, in a few words. */
  skipped: string[];
}

/** A short stable fingerprint (FNV-1a). */
export function fingerprint(data: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (const byte of data) hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Where a preview starts in a map that doesn't say, as a share of the song. */
const PREVIEW_AT = 0.4;

const normalized = (name: string) => name.replace(/\\/g, '/').toLowerCase();

/** A file a map names, looked for beside the map. */
function beside(entries: ZipEntry[], map: ZipEntry, file: string): ZipEntry | undefined {
  const folder = normalized(map.name).replace(/[^/]*$/, '');
  return entries.find((entry) => normalized(entry.name) === folder + normalized(file));
}

/** Length of an audio file in seconds. Rejects if this browser can't play it. */
async function audioLength(data: ArrayBuffer): Promise<number> {
  const context = new OfflineAudioContext(1, 1, 44100);
  // Decoding consumes the buffer it is given
  return (await context.decodeAudioData(data.slice(0))).duration;
}

function rate(map: OsuMap, tempo: TempoMap): Chart['difficulty'] {
  const first = tempo.secondsAt(map.notes[0].beat);
  const last = tempo.secondsAt(map.notes.at(-1)!.beat);
  const density = map.notes.length / Math.max(last - first, 1);
  return DENSITY.find(([, most]) => density <= most)?.[0] ?? 'insane';
}

export function toSong(
  map: OsuMap,
  id: string,
  audioKey: string,
  duration: number,
  theme: Theme,
  added: number,
): StoredSong {
  const tempo = new TempoMap(map.offset, map.tempo);
  const lastSound = Math.max(...map.notes.map((note) => tempo.secondsAt(note.beat + (note.length ?? 0))));
  if (lastSound > duration + TAIL_SECONDS) throw new UnsupportedMap('runs past the end of its audio');
  const end = Math.max(Math.min(lastSound + TAIL_SECONDS, duration), lastSound + 0.5);
  return {
    id,
    title: map.title,
    detail: [map.artist, map.version].filter(Boolean).join(' / '),
    artist: map.artist,
    version: map.version,
    mapper: map.mapper,
    preview: map.preview !== null && map.preview < duration ? map.preview : duration * PREVIEW_AT,
    kiai: map.kiai,
    breaks: map.breaks,
    difficulty: rate(map, tempo),
    beatsPerBar: map.beatsPerBar,
    offset: map.offset,
    tempo: map.tempo,
    endBeat: tempo.beatAt(end),
    notes: map.notes,
    theme,
    audioKey,
    added,
  };
}

/** Save every playable difficulty in an .osz file to the browser's library. */
export async function importFile(file: File): Promise<ImportReport> {
  if (!/\.(osz|zip)$/i.test(file.name)) throw new Error('only .osz files can be imported');
  if (file.size > MAX_FILE_BYTES) throw new Error('the file is too large');
  const entries = readZip(await file.arrayBuffer());
  const maps = entries.filter((entry) => /\.osu$/i.test(entry.name));
  if (maps.length === 0) throw new Error('no osu! maps inside');

  const found: StoredSong[] = [];
  const skipped: string[] = [];
  const audio = new Map<string, ArrayBuffer>();
  /** Each audio file is unpacked and checked once, however many difficulties use it. */
  const tracks = new Map<ZipEntry, Promise<{ key: string; duration: number }>>();
  const track = (entry: ZipEntry) => {
    let result = tracks.get(entry);
    if (!result) {
      result = entry.read().then(async (bytes) => {
        const key = `${fingerprint(bytes)}-${bytes.length}`;
        const duration = await audioLength(bytes.buffer).catch(() => {
          throw new UnsupportedMap('this browser cannot play its audio');
        });
        audio.set(key, bytes.buffer);
        return { key, duration };
      });
      tracks.set(entry, result);
    }
    return result;
  };

  /** Likewise each background, for the colors taken from it. */
  const images = new Map<ZipEntry, Promise<Theme | null>>();
  const colors = (entry: ZipEntry) => {
    let result = images.get(entry);
    if (!result) images.set(entry, (result = entry.read().then(themeFromImage, () => null)));
    return result;
  };

  const added = Date.now();
  for (const entry of maps) {
    try {
      const bytes = await entry.read();
      const map = parseOsu(new TextDecoder().decode(bytes));
      const source = beside(entries, entry, map.audioFile);
      if (!source) throw new UnsupportedMap('its audio file is missing');
      const { key, duration } = await track(source);
      const slug = map.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-|-$/g, '');
      const image = map.imageFile ? beside(entries, entry, map.imageFile) : undefined;
      // Without a colorful background, borrow a built-in song's colors, the same for every difficulty
      const theme = (image && (await colors(image))) || THEMES[parseInt(key.slice(0, 8), 16) % THEMES.length];
      found.push(toSong(map, `${slug || 'song'}-${fingerprint(bytes)}`, key, duration, theme, added));
    } catch (error) {
      console.warn(entry.name, error);
      skipped.push(error instanceof Error ? error.message : 'could not be read');
    }
  }

  if (found.length > 0) {
    const used = new Set(found.map((song) => song.audioKey));
    await saveSongs(found, new Map([...audio].filter(([key]) => used.has(key))));
  }
  found.sort((a, b) => a.title.localeCompare(b.title) || a.notes.length - b.notes.length);
  return { added: found.map((song) => song.id), skipped };
}
