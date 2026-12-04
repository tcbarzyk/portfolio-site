// Scores out of the fixed maximum; those kept under the older rules don't compare
const KEY = 'rhythm-best-v2';
/** Marks for each best score: any award, and the mods it was set with. */
const MODS_KEY = 'rhythm-best-v2-tags';

function read<T = number>(key = KEY): Record<string, T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** The best score saved in this browser for a song, or 0. */
export function bestScore(id: string): number {
  return Number(read()[id]) || 0;
}

export function bestTags(id: string): string {
  return String(read<string>(MODS_KEY)[id] ?? '');
}

/** Keep `score` if it beats the saved one. Returns true when it did. */
export function saveScore(id: string, score: number, tags = ''): boolean {
  if (score <= bestScore(id)) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: score }));
    localStorage.setItem(MODS_KEY, JSON.stringify({ ...read<string>(MODS_KEY), [id]: tags }));
  } catch {
    // Storage can be unavailable; the score just isn't kept
  }
  return true;
}
