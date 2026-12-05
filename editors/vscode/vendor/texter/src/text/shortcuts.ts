import { base } from 'w3c-keyname';

/** Keyboard shortcuts of the editor, as they are written in the settings. */

export const DEFAULT_SHORTCUTS = {
  save: 'Ctrl+S',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y | Ctrl+Shift+Z',
  bold: 'Ctrl+B',
  italic: 'Ctrl+I',
  underlined: 'Ctrl+U',
  strikethrough: 'Ctrl+Shift+X',
  obfuscated: 'Ctrl+Shift+O',
  clear: 'Ctrl+\\',
  pastePlain: 'Ctrl+Shift+V',
  find: 'Ctrl+F',
  replace: 'Ctrl+H',
  findNext: 'Enter',
  findPrevious: 'Shift+Enter',
  replaceOne: 'Enter',
  replaceAll: 'Ctrl+Alt+Enter',
  closeFind: 'Escape',
  matchCase: 'Alt+C',
  wholeWord: 'Alt+W',
  regex: 'Alt+R',
  preserveCase: 'Alt+P',
  findInSelection: 'Alt+L',
};
export type Action = keyof typeof DEFAULT_SHORTCUTS;
/** As written in the settings; anything may be in there. */
export type ShortcutSettings = Partial<Record<Action, unknown>>;
export const ACTIONS = Object.keys(DEFAULT_SHORTCUTS) as Action[];

/** These only work in the find bar, where keys such as Enter are free. */
const IN_BAR = new Set<Action>(['findNext', 'findPrevious', 'replaceOne', 'replaceAll', 'closeFind', 'matchCase', 'wholeWord', 'regex', 'preserveCase', 'findInSelection']);

/** "mod" is Ctrl, or Cmd on a Mac. */
export interface Combo { mod: boolean; shift: boolean; alt: boolean; key: string }
export type Shortcuts = Record<Action, Combo[]>;

const NAMES: Record<string, string> = {
  esc: 'escape', del: 'delete', ins: 'insert', return: 'enter', spacebar: 'space', ' ': 'space', '+': 'plus',
  left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown', pgup: 'pageup', pgdn: 'pagedown',
};
const KEY = /^([^\s|]|f([1-9]|1\d|2[0-4])|enter|escape|tab|space|plus|backspace|delete|insert|home|end|pageup|pagedown|arrow(left|right|up|down))$/;
const keyName = (key: string) => NAMES[key.toLowerCase()] ?? key.toLowerCase();

function parseCombo(text: string): Combo | undefined {
  // The last plus of "Ctrl++" is a key.
  const parts = text.trim().replace(/(^|\+)\s*\+$/, '$1plus').split('+').map(p => p.trim().toLowerCase());
  const key = keyName(parts.pop()!);
  const combo: Combo = { mod: false, shift: false, alt: false, key };
  for (const p of parts) {
    if (p === 'ctrl' || p === 'cmd') combo.mod = true;
    else if (p === 'shift') combo.shift = true;
    else if (p === 'alt' || p === 'option') combo.alt = true;
    else return undefined;
  }
  return KEY.test(key) ? combo : undefined;
}

/** Whether typing still works with it. */
function usable(action: Action, { mod, alt, key }: Combo): boolean {
  if (mod || alt || /^f\d+$/.test(key)) return true;
  return IN_BAR.has(action) && ['enter', 'escape', 'tab', 'pageup', 'pagedown', 'arrowup', 'arrowdown'].includes(key);
}

/** Undefined when it is not written correctly. Empty text means no shortcut. */
export function parseShortcut(action: Action, text: string): Combo[] | undefined {
  if (text.trim() === '') return [];
  const combos = text.split('|').map(parseCombo);
  return combos.every(c => c && usable(action, c)) ? (combos as Combo[]) : undefined;
}

export function readShortcuts(settings: ShortcutSettings): Shortcuts {
  const read = (a: Action) => {
    const set = settings[a];
    return (typeof set === 'string' ? parseShortcut(a, set) : undefined) ?? parseShortcut(a, DEFAULT_SHORTCUTS[a])!;
  };
  return Object.fromEntries(ACTIONS.map(a => [a, read(a)])) as Shortcuts;
}

const LABELS: Record<string, string> = { plus: '+', pageup: 'PageUp', pagedown: 'PageDown', arrowleft: 'Left', arrowright: 'Right', arrowup: 'Up', arrowdown: 'Down' };

export function showShortcut(combos: Combo[], mac: boolean): string {
  const [c] = combos;
  if (!c) return '';
  return [...(c.mod ? [mac ? 'Cmd' : 'Ctrl'] : []), ...(c.alt ? ['Alt'] : []), ...(c.shift ? ['Shift'] : []), LABELS[c.key] ?? c.key[0].toUpperCase() + c.key.slice(1)].join('+');
}

export type KeyPress = Pick<KeyboardEvent, 'key' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing'>;

export function pressed(combos: Combo[], e: KeyPress, mac: boolean): boolean {
  // Keys that only go to the input method.
  if (e.keyCode === 229 || (e.isComposing && !e.ctrlKey && !e.metaKey)) return false;
  const [mod, other] = mac ? [e.metaKey, e.ctrlKey] : [e.ctrlKey, e.metaKey];
  const typed = keyName(e.key);
  // The key itself, whatever it types in another layout or together with Shift.
  const plain = keyName(base[e.keyCode] ?? '');
  return !other && combos.some(c => c.mod === mod && c.alt === e.altKey
    && (c.key === typed || c.key === plain)
    // Symbols such as ? need Shift themselves.
    && (c.shift === e.shiftKey || (c.key === typed && c.key !== plain && !/^[a-z]$/.test(c.key))));
}
