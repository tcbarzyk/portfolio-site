/** The keys that play the lanes, and what to call them. */

export interface LaneKey {
  /** `KeyboardEvent.code`: where the key is, whatever the layout prints on it. */
  code: string;
  /** Short enough to sit on a pad. */
  label: string;
}

export const DEFAULT_KEYS: LaneKey[] = ['D', 'F', 'J', 'K'].map((label) => ({ code: `Key${label}`, label }));

const STORAGE_KEY = 'rhythm-keys';
/** Keys that already mean something, or that the browser keeps for itself. */
const RESERVED = /^(Escape|Enter|NumpadEnter|Backspace|Delete|Backquote|Tab|CapsLock|(Control|Alt|Meta|OS)(Left|Right)?|F\d+)$/;
const NAMES: Record<string, string> = {
  Space: 'SPC',
  ShiftLeft: 'LSH',
  ShiftRight: 'RSH',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
};

export function assignable(code: string): boolean {
  return code !== '' && !RESERVED.test(code);
}

/** The key as its owner's layout prints it, where that is a single character. */
export function laneKey({ code, key }: Pick<KeyboardEvent, 'code' | 'key'>): LaneKey {
  const numpad = code.startsWith('Numpad') && key.length === 1;
  const label = NAMES[code] ?? (numpad ? `N${key}` : key.length === 1 ? key.toUpperCase() : code.replace(/^(Key|Digit)/, '').slice(0, 3).toUpperCase());
  return { code, label };
}

export function loadKeys(): LaneKey[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(stored) && stored.length === DEFAULT_KEYS.length) {
      const keys = stored as LaneKey[];
      const sound = keys.every((key) => typeof key?.code === 'string' && typeof key.label === 'string' && assignable(key.code));
      if (sound && new Set(keys.map((key) => key.code)).size === keys.length) return keys;
    }
  } catch {
    // Storage can be unavailable or hold something unreadable; the defaults apply
  }
  return DEFAULT_KEYS;
}

export function saveKeys(keys: LaneKey[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Without storage the change only lasts as long as this screen
  }
}

export function keyNames(keys: LaneKey[]): string {
  return keys.map((key) => key.label).join(' ');
}
