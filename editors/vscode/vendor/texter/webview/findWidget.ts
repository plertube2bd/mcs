import { escapeRegex, replacementFor, type FindOptions, type Hit } from '../src/text/find.ts';
import type { Action } from '../src/text/shortcuts.ts';
import { el } from './dom.ts';
import { arrowIcon, chevronIcon, closeIcon, replaceAllIcon, replaceIcon, selectionIcon } from './icons.ts';
import { isPressed, withShortcut } from './shortcuts.ts';
import { S } from './strings.ts';

/**
 * The find widget, as in the text editor of VS Code, for any editor that says how to find and replace in it:
 * the text component editor and the calculator. The match that is current is the one that is selected.
 */

export interface Match extends Hit { from: number; to: number }
export interface Range { from: number; to: number }

export interface FindEngine {
  /** In the scope, if there is one; undefined when the regular expression is not written correctly. */
  matches(options: FindOptions, all?: boolean): Match[] | undefined;
  selection(): Range;
  /** Selects the match and shows it, or just draws the matches anew. */
  select(match: Match | undefined): void;
  scope(): Range | null;
  setScope(range: Range | null): void;
  /** Replaces one match, then selects the next one after what was put there. */
  replaceOne(match: Match, text: string, options: FindOptions): void;
  replaceAll(edits: { match: Match; text: string }[]): void;
  /** What is selected, when it is text on one line that can be looked for; otherwise ''. */
  selectedText(): string;
  hasFocus(): boolean;
  locked(): boolean;
  /** After the widget is hidden: takes away what it drew and gives the focus back. */
  closed(): void;
}

export interface FindWidget {
  dom: HTMLElement;
  isOpen(): boolean;
  open(replacing: boolean): void;
  close(): void;
  refresh(): void;
  options(): FindOptions;
}

export function findWidget(engine: FindEngine): FindWidget {
  let shown = false;
  const on = { matchCase: false, wholeWord: false, regex: false, preserveCase: false };

  const actions: { button: HTMLButtonElement; label: string; action: Action }[] = [];
  function action(name: Action, label: string, content: Node | string, className: string, onclick: () => void) {
    const button = el('button', { type: 'button', className, 'aria-label': label, onclick }, content);
    actions.push({ button, label, action: name });
    return button;
  }
  function option(name: keyof typeof on, label: string, text: string, changed: () => void) {
    const button = action(name, label, el('span', {}, text), 'findoption ' + name, () => toggle());
    const toggle = () => {
      on[name] = !on[name];
      button.setAttribute('aria-pressed', String(on[name]));
      changed();
    };
    button.setAttribute('aria-pressed', 'false');
    return { button, toggle };
  }
  const queryChanged = () => engine.select(matches()[0]);

  const find = el('input', { type: 'text', spellcheck: false, placeholder: S.find, 'aria-label': S.find, oninput: queryChanged, onkeydown: (e: KeyboardEvent) => onKey(e, false) });
  const matchCase = option('matchCase', S.matchCase, 'Aa', queryChanged);
  const wholeWord = option('wholeWord', S.wholeWord, 'ab', queryChanged);
  const regex = option('regex', S.regex, '.*', queryChanged);
  const count = el('span', { className: 'count', role: 'status' });
  const previous = action('findPrevious', S.previousMatch, arrowIcon('up'), 'findbutton', () => step(-1));
  const next = action('findNext', S.nextMatch, arrowIcon('down'), 'findbutton', () => step(1));
  const inSelection = action('findInSelection', S.findInSelection, selectionIcon(), 'findbutton', () => toggleScope());
  const closeButton = action('closeFind', S.close, closeIcon(), 'findbutton', () => close());

  const replacement = el('input', { type: 'text', spellcheck: false, placeholder: S.replace, 'aria-label': S.replaceWith, onkeydown: (e: KeyboardEvent) => onKey(e, true) });
  const preserveCase = option('preserveCase', S.preserveCase, 'AB', () => {});
  const one = action('replaceOne', S.replace, replaceIcon(), 'findbutton', () => replaceOne());
  const all = action('replaceAll', S.replaceAll, replaceAllIcon(), 'findbutton', () => replaceAll());
  const replaceRow = el('div', { className: 'findrow', hidden: true }, el('div', { className: 'findbox' }, replacement, preserveCase.button), one, all);
  const expand = action('replace', S.toggleReplace, chevronIcon(), 'findexpand', () => {
    showReplace(replaceRow.hidden);
    (replaceRow.hidden ? find : replacement).focus();
  });
  expand.setAttribute('aria-expanded', 'false');
  const dom = el('div', { className: 'findbar', role: 'search', hidden: true, onkeydown: (e: KeyboardEvent) => {
    // For the buttons; the fields have done so before.
    if (e.defaultPrevented) return;
    if (isPressed('closeFind', e)) close();
    else return;
    e.preventDefault();
  } },
    expand,
    el('div', { className: 'findrows' },
      el('div', { className: 'findrow' },
        el('div', { className: 'findbox' }, find, matchCase.button, wholeWord.button, regex.button),
        count, previous, next, inSelection, closeButton),
      replaceRow));

  // ---------- matches ----------

  const options = (): FindOptions => ({ query: find.value, matchCase: on.matchCase, wholeWord: on.wholeWord, regex: on.regex });
  const search = (): Match[] | undefined => (shown ? engine.matches(options()) : []);
  const matches = (): Match[] => search() ?? [];
  function current(): number {
    const { from, to } = engine.selection();
    return matches().findIndex(m => m.from === from && m.to === to);
  }

  function step(by: 1 | -1) {
    const found = matches();
    const at = current();
    const { from, to } = engine.selection();
    if (at >= 0) engine.select(found[(at + by + found.length) % found.length]);
    else if (by > 0) engine.select(found.find(m => m.from >= to) ?? found[0]);
    else engine.select(found.filter(m => m.to <= from).pop() ?? found[found.length - 1]);
  }

  function toggleScope() {
    const { from, to } = engine.selection();
    if (!engine.scope() && from === to) return;
    engine.setScope(engine.scope() ? null : { from, to });
    if (matches().length && current() < 0) engine.select(matches()[0]);
    else engine.select(undefined);
  }

  // ---------- replacing ----------

  function replaceOne() {
    const match = matches()[Math.max(0, current())];
    if (engine.locked() || !match) return;
    engine.replaceOne(match, replacementFor(replacement.value, match, on), options());
  }
  function replaceAll() {
    // Every one, not only as many as are shown.
    const found = (shown ? engine.matches(options(), true) : []) ?? [];
    if (engine.locked() || !found.length) return;
    engine.replaceAll(found.map(match => ({ match, text: replacementFor(replacement.value, match, on) })));
  }

  // ---------- keys and state ----------

  function onKey(e: KeyboardEvent, replacing: boolean) {
    const keys: [Action, () => void][] = [
      ...(replacing
        ? [['replaceOne', replaceOne], ['replaceAll', replaceAll]] as [Action, () => void][]
        : [['findNext', () => step(1)], ['findPrevious', () => step(-1)],
          // As in VS Code, replacing also works from the find box, but not by keys that move between matches there.
          ...(e.ctrlKey || e.altKey || e.metaKey ? [['replaceOne', replaceOne], ['replaceAll', replaceAll]] as [Action, () => void][] : [])] as [Action, () => void][]),
      ['closeFind', close], ['find', () => open(false)], ['replace', () => open(true)],
      ['matchCase', matchCase.toggle], ['wholeWord', wholeWord.toggle], ['regex', regex.toggle], ['preserveCase', preserveCase.toggle], ['findInSelection', toggleScope],
    ];
    const hit = keys.find(([name]) => isPressed(name, e));
    if (hit) hit[1]();
    // In a dialog, Enter would confirm the dialog.
    else if (e.key !== 'Enter') return;
    e.preventDefault();
  }

  function showReplace(show: boolean) {
    replaceRow.hidden = !show;
    expand.setAttribute('aria-expanded', String(show));
  }
  function open(replacing: boolean) {
    const fromText = engine.hasFocus() || !shown;
    shown = true;
    dom.hidden = false;
    // What is selected is looked for.
    const text = engine.selectedText();
    if (replacing) showReplace(true);
    if (fromText && text && current() < 0) {
      find.value = on.regex ? escapeRegex(text) : text;
      engine.select(undefined);
    } else if (fromText) engine.select(current() < 0 ? matches()[0] : undefined);
    const field = replacing && find.value ? replacement : find;
    field.focus();
    field.select();
    refresh();
  }
  function close() {
    shown = false;
    dom.hidden = true;
    engine.closed();
  }

  function refresh() {
    if (!shown) return;
    const found = search(), at = current(), any = !!found?.length;
    count.textContent = !find.value || !found ? (found ? '' : S.badRegex) : !any ? S.noMatches : `${at < 0 ? '?' : at + 1}/${found.length}`;
    dom.classList.toggle('nothing', !!find.value && !any);
    find.setAttribute('aria-invalid', String(!found));
    for (const b of [previous, next]) b.disabled = !any;
    for (const b of [one, all]) b.disabled = engine.locked() || !any;
    const { from, to } = engine.selection();
    inSelection.disabled = from === to && !engine.scope();
    inSelection.setAttribute('aria-pressed', String(!!engine.scope()));
    for (const { button, label, action } of actions) button.title = withShortcut(label, action);
  }

  return { dom, isOpen: () => shown, open, close, refresh, options };
}
