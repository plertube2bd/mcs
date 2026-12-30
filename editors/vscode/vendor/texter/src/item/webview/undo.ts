/**
 * Ctrl+Z and Ctrl+Y, wherever the focus is. What was typed into a field and is not in the file yet, such as a wrong number
 * or a search, is taken back first; then the steps of the editor. The history of the browser itself is never used: it does
 * not know of the steps, and VS Code runs it on its own once a key was heard.
 */
import { refocus } from './dom.ts';

/** A field that is no input, such as that of a formula: how what is in it is read and written. */
export interface Written { read(): string; write(text: string): void }
const others = new WeakMap<Element, Written>();
export const writtenField = (el: HTMLElement, how: Written) => { others.set(el, how); };
type Field = HTMLElement;
const NOT_TYPED = ['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'file'];
const isField = (el: unknown): el is Field => el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && others.has(el)) || (el instanceof HTMLInputElement && !NOT_TYPED.includes(el.type));
const textIn = (el: Field): string => others.get(el)?.read() ?? (el as HTMLInputElement).value;
export interface Steps {
  undo(): void;
  redo(): void;
  /** What is edited: another object, or another number, after each change. */
  now(): unknown;
  /** Something is open whose fields are all that can be undone; without it, any open dialog is. */
  only?(): boolean;
  /** Where the keys can be set. */
  pressed?(e: KeyboardEvent): 'undo' | 'redo' | undefined;
}

/** The field that something is being typed into right now. */
let during: EventTarget | undefined;
let last: { by: unknown; at: number } | undefined;
/** Whether a change goes on with the one before it: the same field, typed or dragged without a rest. They are one step. */
export function goesOn(): boolean {
  if (!during) { last = undefined; return false; }
  const by = (during as HTMLElement).dataset?.path ?? during, at = Date.now(), is = !!last && last.by === by && at - last.at < 800;
  last = { by, at };
  return is;
}
/** Z and Y by their places too, for where the keys write other letters. */
export function keyOf(e: KeyboardEvent): 'undo' | 'redo' | undefined {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return undefined;
  const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : '';
  return key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : undefined;
}

/** Texts of a field that the file has not taken. `of`: what was edited then. */
interface Loose { of: unknown; value: string; past: string[]; future: string[]; at: number }
export function undoKeys(steps: Steps) {
  const loose = new WeakMap<Field, Loose>();
  let own = false, heard = 0;
  const known = (el: Field) => { let l = loose.get(el); if (!l) loose.set(el, (l = { of: steps.now(), value: textIn(el), past: [], future: [], at: 0 })); return l; };
  document.addEventListener('focusin', (e) => { if (isField(e.target)) { const l = known(e.target); if (!l.past.length && !l.future.length) l.value = textIn(e.target); } });
  document.addEventListener('input', (e) => {
    const el = e.target!, before = steps.now();
    during = el;
    setTimeout(() => {
      if (during === el) during = undefined;
      if (own || !isField(el)) return;
      const l = known(el), now = steps.now(), was = l.value;
      l.value = textIn(el);
      if (now !== before || l.of !== now) { l.past = []; l.of = now; }
      if (now === before && was !== l.value && (!l.past.length || Date.now() - l.at > 800)) l.past.push(was);
      l.future = [];
      l.at = Date.now();
    });
  }, true);
  /** Takes back, or does again, what was typed only. */
  function typed(el: Field, back: boolean): boolean {
    const l = loose.get(el);
    if (!l || l.of !== steps.now()) return false;
    const to = (back ? l.past : l.future).pop();
    if (to === undefined) return false;
    (back ? l.future : l.past).push(textIn(el));
    l.value = to;
    l.at = 0;
    own = true;
    const other = others.get(el);
    if (other) other.write(to); else { (el as HTMLInputElement).value = to; el.dispatchEvent(new Event('input', { bubbles: true })); }
    setTimeout(() => { own = false; });
    return true;
  }
  function go(what: 'undo' | 'redo') {
    const el = document.activeElement;
    if (isField(el) && !(el as HTMLInputElement).readOnly && typed(el, what === 'undo')) return;
    if (steps.only ? steps.only() : document.querySelector('dialog[open]')) return;
    last = undefined;
    const fields = () => [...document.querySelectorAll<HTMLElement>('input, textarea, select, [contenteditable="true"]')], input = isField(el) || el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? el as HTMLElement : undefined, all = fields(), at = input ? all.indexOf(input) : -1, path = input?.dataset.path;
    // Fields that have the focus are often left as they are when the page is drawn: it comes back afterwards.
    input?.blur();
    steps[what]();
    if (!input || (document.activeElement && document.activeElement !== document.body && document.activeElement.tagName !== 'DIALOG')) return;
    const now = fields(), next = input.isConnected ? input : path ? now.find((x) => x.dataset.path === path) : now.length === all.length ? now[at] : undefined;
    if (next && next.tagName === input.tagName) { refocus(next); if (others.has(next)) getSelection()?.collapse(next, next.childNodes.length); }
  }
  document.addEventListener('keydown', (e) => {
    const what = steps.pressed ? steps.pressed(e) : keyOf(e);
    if (!what) return;
    // Not heard by VS Code either, which would run the history of the browser.
    e.preventDefault();
    e.stopPropagation();
    heard = Date.now();
    if (!e.isComposing) go(what);
  }, true);
  // From the menu of VS Code.
  document.addEventListener('beforeinput', (e) => {
    if (!/^history/.test(e.inputType)) return;
    e.preventDefault();
    if (Date.now() - heard > 1000) go(e.inputType === 'historyUndo' ? 'undo' : 'redo');
  }, true);
}
