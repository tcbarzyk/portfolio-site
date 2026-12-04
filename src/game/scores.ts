const KEY = 'rhythm-best-scores';
/** The mods each best score was set with, as their tags. */
const MODS_KEY = 'rhythm-best-mods';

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
