/** What the song list looked like when last left. */
export interface MenuMemory {
  /** Sections folded away. */
  closed: string[];
  /** Key of the song showing its difficulties. */
  open: string | null;
  /** Key of the highlighted row. */
  selected: string | null;
}

const KEY = 'rhythm-menu';

export function loadMenu(): MenuMemory {
  const fresh: MenuMemory = { closed: [], open: null, selected: null };
  try {
    const stored: Partial<MenuMemory> = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
    return {
      closed: Array.isArray(stored.closed) ? stored.closed.map(String) : fresh.closed,
      open: typeof stored.open === 'string' ? stored.open : null,
      selected: typeof stored.selected === 'string' ? stored.selected : null,
    };
  } catch {
    return fresh;
  }
}

export function saveMenu(memory: MenuMemory): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Storage can be unavailable; the list just opens as new
  }
}
