/** The find box of VS Code (Ctrl+F), with adding and removing what is found where it has replacing. */
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';
import { type FindOptions, matcher } from '../core.ts';

export interface Found { /** In the order they are gone through. */ ids: string[]; /** Those that can be added. */ add: string[]; /** Those in the tag. */ remove: string[] }
export interface Finder { box: HTMLElement; open(): void; close(): void; /** After the page was drawn. */ refresh(): void; step(by: number): void; readonly isOpen: boolean }

export function finder(page: {
  find(test: (id: string) => boolean, valuesOnly: boolean): Found;
  names(id: string): string | undefined;
  add(ids: string[]): void;
  remove(ids: string[]): void;
  /** Marks what is found; `reveal` also scrolls to the current one. */
  mark(ids: Set<string>, current: string | undefined, reveal: boolean): void;
}): Finder {
  const options: FindOptions = { case: false, word: false, regex: false };
  let isOpen = false, valuesOnly = false, current: string | undefined;
  let found: Found = { ids: [], add: [], remove: [] };

  const button = (text: string, onclick: () => void, cls = 'find-icon') => h('button', { type: 'button', class: cls, onclick }, text);
  const input = h('input', { type: 'text', spellcheck: false, oninput: () => search(true), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); step(e.shiftKey ? -1 : 1); } } });
  const count = h('span', { class: 'find-count', role: 'status' });
  const toggle = (key: keyof FindOptions, text: string, cls: string) => { const b: HTMLButtonElement = button(text, () => { options[key] = !options[key]; search(true); input.focus(); }, 'find-toggle ' + cls); return b; };
  const byCase = toggle('case', 'Aa', ''), byWord = toggle('word', 'ab', 'word'), byRegex = toggle('regex', '.*', 'regex');
  const up = button('↑', () => step(-1)), down = button('↓', () => step(1)), inside = button('≡', () => { valuesOnly = !valuesOnly; search(true); }), shut = button('✕', () => close());
  const addAll = button('', () => act('add', found.add), 'find-act'), removeAll = button('', () => act('remove', found.remove), 'find-act');
  const addOne = button('+', () => one('add')), removeOne = button('−', () => one('remove'));
  const acts = h('div', { class: 'find-row' }, h('div', { class: 'find-acts' }, addAll, removeAll), addOne, removeOne);
  const box = h('div', { class: 'find', role: 'search', hidden: true, onkeydown: (e: KeyboardEvent) => {
    const key = e.altKey && !e.ctrlKey && !e.metaKey ? ({ KeyC: byCase, KeyW: byWord, KeyR: byRegex, KeyL: inside } as Record<string, HTMLButtonElement>)[e.code] : undefined;
    if (key) { e.preventDefault(); key.click(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  } }, h('div', { class: 'find-rows' }, h('div', { class: 'find-row' }, h('div', { class: 'find-input' }, input, byCase, byWord, byRegex), count, up, down, inside, shut), acts));

  function name(b: HTMLElement, text: string) { b.title = text; b.setAttribute('aria-label', text); }
  function label() {
    input.placeholder = tr('tag.find');
    input.setAttribute('aria-label', tr('tag.find'));
    name(byCase, tr('tag.find.case') + ' (Alt+C)');
    name(byWord, tr('tag.find.word') + ' (Alt+W)');
    name(byRegex, tr('tag.find.regex') + ' (Alt+R)');
    name(up, tr('tag.find.previous') + ' (Shift+Enter)');
    name(down, tr('tag.find.next') + ' (Enter)');
    name(inside, tr('tag.find.inside') + ' (Alt+L)');
    name(shut, tr('tag.find.close') + ' (Esc)');
    name(addOne, tr('tag.find.addOne'));
    name(removeOne, tr('tag.find.removeOne'));
    for (const [b, on] of [[byCase, options.case], [byWord, options.word], [byRegex, options.regex], [inside, valuesOnly]] as const) b.setAttribute('aria-pressed', String(on));
    const { ids, add, remove } = found, at = current === undefined ? -1 : ids.indexOf(current);
    count.textContent = ids.length ? `${at + 1}/${ids.length}` : tr('tag.find.none');
    count.classList.toggle('none', !ids.length && !!input.value);
    up.disabled = down.disabled = !ids.length;
    addAll.textContent = tr('tag.find.add', add.length);
    removeAll.textContent = tr('tag.find.remove', remove.length);
    addAll.disabled = !add.length;
    removeAll.disabled = !remove.length;
    addOne.disabled = current === undefined || !add.includes(current);
    removeOne.disabled = current === undefined || !remove.includes(current);
  }
  function search(reveal: boolean) {
    const test = isOpen && input.value ? matcher(input.value, options) : () => false;
    box.classList.toggle('invalid', !test);
    input.title = test ? '' : tr('tag.find.invalid');
    found = test && isOpen && input.value ? page.find((id) => test(id, page.names(id)), valuesOnly) : { ids: [], add: [], remove: [] };
    if (current === undefined || !found.ids.includes(current)) current = found.ids[0];
    label();
    page.mark(new Set(found.ids), current, reveal);
  }
  function step(by: number) {
    const { ids } = found;
    if (!ids.length) return;
    current = ids[(ids.indexOf(current!) + by + ids.length) % ids.length];
    label();
    page.mark(new Set(ids), current, true);
  }
  const act = (kind: 'add' | 'remove', ids: string[]) => page[kind](ids);
  /** The current one, then on to the next it can be done with. */
  function one(kind: 'add' | 'remove') {
    const { ids } = found, at = ids.indexOf(current!), rest = [...ids.slice(at + 1), ...ids.slice(0, at)], now = current!;
    current = rest.find((x) => found[kind].includes(x)) ?? now;
    act(kind, [now]);
    search(true);
  }
  function close() { isOpen = false; box.hidden = true; search(false); }
  return {
    box, close, step, refresh: () => { if (isOpen) search(false); },
    open() { isOpen = true; box.hidden = false; search(true); input.focus(); input.select(); },
    get isOpen() { return isOpen; },
  };
}
