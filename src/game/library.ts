import type { Chart } from './chart';
import { TempoMap } from './timing';

const DATABASE = 'rhythm-library';
const SONGS = 'songs';
const AUDIO = 'audio';

/** An imported song as saved in the browser. Its audio is kept apart, as difficulties share it. */
export interface StoredSong extends Omit<Chart, 'audio' | 'imported'> {
  audioKey: string;
  /** Milliseconds since 1970, which orders the list. */
  added: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SONGS, { keyPath: 'id' });
      request.result.createObjectStore(AUDIO);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Run `work` in one transaction, so a change is saved whole or not at all. It
 * returns a function that reads the result once the transaction is done.
 */
async function transact<T>(
  mode: IDBTransactionMode,
  work: (songs: IDBObjectStore, audio: IDBObjectStore) => () => T,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction([SONGS, AUDIO], mode);
      const result = work(transaction.objectStore(SONGS), transaction.objectStore(AUDIO));
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () => reject(transaction.error ?? new Error('storage failed'));
    });
  } finally {
    database.close();
  }
}

function chartFrom({ audioKey, added, ...song }: StoredSong): Chart {
  return {
    ...song,
    imported: true,
    audio: async () => {
      const data = await transact('readonly', (_, audio) => {
        const request = audio.get(audioKey);
        return () => request.result as ArrayBuffer | undefined;
      });
      if (!data) throw new Error(`The audio for ${song.title} is missing`);
      return data;
    },
  };
}

/** A record that is damaged, or from another version of the game, is left out rather than breaking the list. */
function usable(song: StoredSong): boolean {
  try {
    new TempoMap(song.offset, song.tempo);
    return song.notes.length > 0 && song.theme.lanes.length === 4 && Number.isFinite(song.endBeat);
  } catch {
    return false;
  }
}

let cache: Chart[] = [];

/** The imported songs as last read, for use before `loadImported` resolves. */
export function imported(): Chart[] {
  return cache;
}

/** Read the imported songs, oldest first. Keeps the last list if storage can't be read. */
export async function loadImported(): Promise<Chart[]> {
  try {
    const stored = await transact('readonly', (songs) => {
      const request = songs.getAll();
      return () => request.result as StoredSong[];
    });
    cache = stored
      .filter(usable)
      .sort((a, b) => a.added - b.added || a.title.localeCompare(b.title) || a.notes.length - b.notes.length)
      .map(chartFrom);
  } catch (error) {
    console.error(error);
  }
  return cache;
}

/** Save songs and the audio they point to. A song saved before is replaced. */
export async function saveSongs(songs: StoredSong[], files: Map<string, ArrayBuffer>): Promise<void> {
  await transact('readwrite', (store, audio) => {
    for (const [key, data] of files) audio.put(data, key);
    for (const song of songs) store.put(song);
    return () => undefined;
  });
}

/** Delete a song, along with its audio once nothing else uses it. */
export async function removeSong(id: string): Promise<void> {
  await transact('readwrite', (songs, audio) => {
    const request = songs.getAll();
    request.onsuccess = () => {
      const all = request.result as StoredSong[];
      const gone = all.find((song) => song.id === id);
      if (!gone) return;
      songs.delete(id);
      if (!all.some((song) => song.id !== id && song.audioKey === gone.audioKey)) audio.delete(gone.audioKey);
    };
    return () => undefined;
  });
}
