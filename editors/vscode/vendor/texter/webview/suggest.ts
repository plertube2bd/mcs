import { fitting, type Completion, type Completions, type Context } from '../src/text/completions.ts';
import { el } from './dom.ts';
import { vscode } from './host.ts';

/** Completions for an input, which come up while writing, and a list of them that stays below it. */

const DELAY = 60;
const MOST_SHOWN = 300;
/** After these, something else can follow, so the completions come up again. */
const TRIGGER = /[\s[\]{}=!,:/."']$/;
const waiting = new Map<number, (answer: Completions) => void>();
let last = 0;
let listsShown = false;

/** Whether lists are shown; for the next form. */
export function setListsShown(shown: boolean) {
  listsShown = shown;
}

export function receiveCompletions(id: number, answer: Completions) {
  const take = waiting.get(id);
  waiting.delete(id);
  take?.(answer);
}

export interface Suggest {
  /** Comes up below the input; it has to be put anywhere in the form. */
  popup: HTMLElement;
  /** Empty when lists are not shown. */
  list: HTMLElement[];
  destroy(): void;
}

export interface SuggestOptions {
  /** What the field is completed as; undefined when there is nothing to complete. */
  around?(): Context | undefined;
  /** Offered in any case, for the whole input. */
  always?(): string[];
  /** Whether there is a list that stays. It shows everything until something is typed. */
  list?: boolean;
  onAnswer?(answer: Completions): void;
}

let count = 0;

export function suggest(input: HTMLInputElement, { around, always, list: withList = false, onAnswer }: SuggestOptions): Suggest {
  const number = count++;
  const box = (className: string, id: string) => {
    const dom: HTMLElement = el('div', { className, role: 'listbox', id, tabIndex: -1, 'aria-label': input.ariaLabel ?? '', onmousedown: (e: Event) => {
      // Keeps the focus in the input, but lets the scrollbar be dragged.
      if (e.target !== dom) e.preventDefault();
    } });
    return dom;
  };
  const popup = box('choices popup', `suggest${number}`);
  popup.hidden = true;
  const list = withList && listsShown ? box('choices', `list${number}`) : undefined;
  /** What fits into the empty input. */
  let everything: Completion[] = [];
  /** What fits where the cursor is. */
  let items: Completion[] = [];
  let shown: Completion[] = [];
  let active = -1;
  let typed = false;
  let timer: number | undefined;
  let question = 0;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', popup.id);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';

  const cursor = () => input.selectionStart ?? input.value.length;

  // ---------- asking ----------

  /** With what is offered in any case first, and only once. */
  function withAlways(answer: Completion[], end: number): Completion[] {
    const own = (always?.() ?? []).map((text): Completion => ({ label: text, filter: text, start: 0, end, text, cursor: text.length }));
    return [...own, ...answer.filter(i => !own.some(o => o.text === i.text && i.start === 0))];
  }
  function send(text: string, at: number, listing: boolean, take: (answer: Completions) => void): number | undefined {
    const command = around?.();
    if (!command) {
      take({ items: [] });
      return undefined;
    }
    const id = ++last;
    waiting.set(id, answer => {
      take(answer);
      onAnswer?.(answer);
    });
    // The list and the popup are asked for apart from each other.
    vscode.postMessage({ type: 'complete', id, question: { context: command, input: number * 2 + Number(listing), text, cursor: at } });
    return id;
  }
  function ask(delay = DELAY) {
    clearTimeout(timer);
    waiting.delete(question);
    timer = window.setTimeout(() => {
      question = send(input.value, cursor(), false, answer => {
        items = withAlways(answer.items, input.value.length);
        showPopup();
        if (typed) drawList();
      }) ?? 0;
    }, delay);
  }

  // ---------- the list that stays ----------

  function drawList() {
    if (!list) return;
    const listed = (typed ? fitting(items, input.value, cursor()) : everything).slice(0, MOST_SHOWN);
    list.replaceChildren(...listed.map(item => el('div', {
      className: 'choice', role: 'option', title: item.label, 'aria-selected': String(!typed && item.text === input.value),
      onclick: () => {
        if (typed) return accept(item);
        // Until something is typed, what is picked is for the whole input.
        accept({ ...item, start: 0, end: input.value.length });
        typed = false;
        hide();
        drawList();
      },
    }, item.label)));
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }

  // ---------- the popup ----------

  function showPopup() {
    const text = input.value;
    shown = fitting(items, text, cursor()).slice(0, MOST_SHOWN);
    const complete = items.some(i => i.end > i.start && text.slice(i.start, i.end) === i.text);
    const first = shown[0];
    const written = first ? text.slice(first.start, cursor()) : '';
    // As in VS Code, the first one is chosen already; but not in place of something that is right as it is.
    active = first && written && !complete && first.filter.toLowerCase().startsWith(written.toLowerCase()) ? 0 : -1;
    popup.replaceChildren(...shown.map((item, i) => el('div', { className: 'choice', role: 'option', id: `${popup.id}-${i}`, title: item.label, onclick: () => accept(item) }, item.label)));
    const open = shown.length > 0 && document.activeElement === input;
    popup.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (open) place();
    mark();
  }
  function place() {
    const at = input.getBoundingClientRect();
    const below = window.innerHeight - at.bottom - 8, up = below < 160 && at.top > below;
    popup.style.left = `${at.left}px`;
    popup.style.width = `${at.width}px`;
    popup.style.maxHeight = `${Math.min(220, up ? at.top - 8 : below)}px`;
    popup.style.top = up ? '' : `${at.bottom + 2}px`;
    popup.style.bottom = up ? `${window.innerHeight - at.top + 2}px` : '';
  }
  function hide() {
    clearTimeout(timer);
    waiting.delete(question);
    popup.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function mark() {
    [...popup.children].forEach((n, i) => n.setAttribute('aria-selected', String(i === active)));
    const node = popup.hidden ? undefined : popup.children[active];
    if (node) input.setAttribute('aria-activedescendant', node.id);
    else input.removeAttribute('aria-activedescendant');
    node?.scrollIntoView({ block: 'nearest' });
  }
  function accept(item: Completion) {
    input.value = input.value.slice(0, item.start) + item.text + input.value.slice(Math.min(item.end, input.value.length));
    input.focus();
    const at = item.start + item.cursor;
    input.setSelectionRange(at, at);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // It is right now, unless it is only the beginning of something.
    if (!TRIGGER.test(input.value.slice(0, at))) {
      hide();
      items = withAlways([], input.value.length);
    }
  }

  // ---------- events ----------

  const listening = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(name: K, f: (e: HTMLElementEventMap[K]) => void) => input.addEventListener(name, f, { signal: listening.signal });
  on('input', () => {
    typed = input.value !== '';
    if (!typed) drawList();
    // What was chosen may not fit any more.
    popup.hidden = true;
    ask();
  });
  on('click', () => ask());
  on('blur', hide);
  on('keydown', e => {
    if (e.isComposing) return;
    const open = !popup.hidden;
    if (e.key === ' ' && e.ctrlKey) ask(0);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open) ask(0);
      else {
        const by = e.key === 'ArrowDown' ? 1 : -1;
        active = active < 0 ? (by > 0 ? 0 : shown.length - 1) : (active + by + shown.length) % shown.length;
        mark();
      }
    } else if ((e.key === 'Enter' || e.key === 'Tab') && open && active >= 0 && !e.shiftKey) accept(shown[active]);
    else if (e.key === 'Escape' && open) hide();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  // Elsewhere in the text, other things fit.
  on('keyup', e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !popup.hidden) ask(); });
  // Also says whether there is anybody to ask.
  let listQuestion: number | undefined;
  if (list || onAnswer) {
    everything = withAlways([], 0);
    drawList();
    listQuestion = send('', 0, true, answer => {
      everything = withAlways(answer.items, 0);
      if (!typed) drawList();
    });
  }
  requestAnimationFrame(() => { if (!typed) drawList(); });

  return {
    popup,
    list: list ? [list] : [],
    destroy: () => {
      clearTimeout(timer);
      waiting.delete(question);
      if (listQuestion !== undefined) waiting.delete(listQuestion);
      listening.abort();
    },
  };
}
