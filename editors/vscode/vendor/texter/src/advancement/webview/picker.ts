/** Chooses the trigger of a new criterion: the common ones first, then all of the version, with a search. */
import { L } from '../core/texts.ts';
import { COMMON, triggersFor } from '../core/triggers.ts';
import { store } from './store.ts';
import { closeMenu, h, popup, t, tr } from './ui.ts';

export function pickTrigger(x: number, y: number, pick: (trigger: string) => void) {
  const all = triggersFor(store.version.version);
  const common = COMMON.map(id => all.find(x => x.id === id)).filter((x): x is NonNullable<typeof x> => !!x);
  const rest = all.filter(x => !COMMON.includes(x.id));
  const search = h('input', { type: 'text', class: 'pickersearch', placeholder: tr(L('advancement.searchTriggers')), spellcheck: 'false' });
  const list = h('div', { class: 'pickerlist', role: 'listbox' });
  const choose = (id: string) => { closeMenu(); pick('minecraft:' + id); };
  const item = (x: (typeof all)[number]) => h('button', { class: 'menuitem pickeritem', role: 'option', title: tr(x.doc), onclick: () => choose(x.id) },
    h('span', { class: 'plus' }, '＋'), h('span', { class: 'tname' }, x.id), h('span', { class: 'tdoc' }, tr(x.doc)));
  const draw = () => {
    const q = search.value.trim().toLowerCase().replace(/^minecraft:/, '');
    const match = (x: (typeof all)[number]) => !q || x.id.includes(q) || tr(x.doc).toLowerCase().includes(q);
    const a = common.filter(match), b = rest.filter(match);
    list.replaceChildren(
      ...(a.length ? [h('div', { class: 'pickerhead' }, tr(L('advancement.common'))), ...a.map(item)] : []),
      ...(b.length ? [h('div', { class: 'pickerhead' }, tr(L('advancement.allTriggers'))), ...b.map(item)] : []),
      ...(!a.length && !b.length ? [h('div', { class: 'note pickerhead' }, tr(L('advancement.none')))] : []),
    );
  };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); (list.querySelector('.pickeritem') as HTMLButtonElement | null)?.click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); (list.querySelector('.pickeritem') as HTMLElement | null)?.focus(); }
    else if (e.key === 'Escape') closeMenu();
  });
  list.addEventListener('keydown', e => {
    const items = [...list.querySelectorAll<HTMLElement>('.pickeritem')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) search.focus(); else items[i - 1].focus(); }
  });
  draw();
  popup(x, y, h('div', { class: 'menu picker', role: 'dialog', 'aria-label': t('advancement.addCriterion') }, search, list));
  search.focus();
}
