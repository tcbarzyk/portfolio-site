const KEY = 'rhythm-best-scores';

function read(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** The best score saved in this browser for a song, or 0. */
export function bestScore(id: string): number {
  return Number(read()[id]) || 0;
}

/** Keep `score` if it beats the saved one. Returns true when it did. */
export function saveScore(id: string, score: number): boolean {
  if (score <= bestScore(id)) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: score }));
  } catch {
    // Storage can be unavailable; the score just isn't kept
  }
  return true;
}
