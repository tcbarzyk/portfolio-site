/**
 * The songs that come with the game. `public/songs` holds their audio, and
 * `songs.json` their charts, as the importer reads them from an .osz file.
 */
import type { Chart } from './chart';

const FOLDER = '/songs/';

type Shipped = Omit<Chart, 'audio' | 'imported'> & { file: string };

let cache: Chart[] = [];

/** The built-in songs as last read, for use before `loadBuiltin` resolves. */
export function builtin(): Chart[] {
  return cache;
}

/** Read the charts once. A song's audio is only fetched when it is previewed or played. */
export async function loadBuiltin(): Promise<Chart[]> {
  if (cache.length > 0) return cache;
  try {
    const response = await fetch(`${FOLDER}songs.json`);
    if (!response.ok) throw new Error(`Could not load the built-in songs (${response.status})`);
    const songs = (await response.json()) as Shipped[];
    cache = songs.map(({ file, ...song }) => ({ ...song, audio: FOLDER + file }));
  } catch (error) {
    console.error(error);
  }
  return cache;
}
