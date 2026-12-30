/** The environment attributes of dimension types and biomes: those there are at the left, and those the file has as cards. */
import { tr } from '../../item/core/i18n.ts';
import { full, short, writtenKey } from '../../item/core/data.ts';
import type { Field, Resolved } from '../../item/core/engine.ts';
import { clone, isObj, type Obj, type Path } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { form } from '../../item/webview/form.ts';
import { named, type Shell } from './shell.ts';

type Struct = Extract<Resolved, { kind: 'struct' }>;
const ATTRIBUTE = 'minecraft:environment_attribute', GROUPS = ['visual', 'audio', 'gameplay'] as const, pathOf = (p: Path) => JSON.stringify(p);
const attributeName = (id: string) => named('dimension.attribute.', short(id), short(id));
let search = '';
const folded = new Set<string>();
export const fold = (id: string) => folded.add(full(id)), unfold = (id: string) => folded.delete(full(id));

/** `given`: files of the game, whose values a new one starts with; `groups`: which of them there are to be. */
export function attributeCards(shell: Shell, f: Field, given: (Obj | undefined)[], redraw: () => void, groups: readonly string[] = GROUPS): HTMLElement[] {
  const { engine, draft } = shell, all: Obj = isObj(draft.attributes) ? draft.attributes : {}, map = engine.resolve(f.type, all) as Struct;
  const known = Object.entries(engine.data.raw.schema.disp[ATTRIBUTE]).filter(([k, ds]) => !k.startsWith('%') && ds.some((d) => engine.data.active(d)) && (engine.data.registry('environment_attribute')?.has(k) ?? true)).map(([k]) => k).sort();
  const keyOf = (id: string) => (full(id) in all ? full(id) : short(id) in all ? short(id) : undefined);
  const card = (key: string) => [...document.querySelectorAll<HTMLElement>('[data-card]')].find((x) => x.dataset.card === key);
  const add = (id: string) => {
    const has = keyOf(id);
    if (has === undefined) {
      const d = engine.dynFor(map, id) ?? map.dyn[0];
      const start = given.map((v) => (v?.attributes as Obj | undefined)?.[full(id)]).find((v) => v !== undefined);
      folded.delete(full(id));
      shell.set(['attributes', writtenKey(full(id))], start === undefined ? engine.generate(engine.dynType(d, id)) : clone(start));
    }
    const el = card(has ?? writtenKey(full(id)));
    el?.scrollIntoView({ block: 'nearest' });
  };
  const rows = () => {
    const q = search.trim().toLowerCase(), found = known.filter((id) => !q || id.includes(q) || attributeName(id).toLowerCase().includes(q));
    return groups.flatMap((g) => {
      const ids = found.filter((id) => id.startsWith(g + '/'));
      return ids.length ? [h('h3', {}, named('dimension.group.', g)), ...ids.map((id) => {
        const key = keyOf(id);
        return h('div', { class: `comp${key === undefined ? '' : ' on'}` }, h('button', { type: 'button', class: 'comp-main', title: id, onclick: () => add(id) }, h('span', { class: 'comp-name' }, attributeName(id)), h('span', { class: 'comp-id' }, id)),
          key === undefined ? undefined : h('button', { type: 'button', class: 'icon danger', title: tr('dimension.removeAttribute'), onclick: () => remove(key) }, '✕'));
      })] : [];
    });
  };
  // Of the attributes as they are now: values that were typed changed them without drawing the page.
  const remove = (key: string) => { const { [key]: _, ...rest } = isObj(shell.draft.attributes) ? shell.draft.attributes : {}; shell.set(['attributes'], Object.keys(rest).length ? rest : undefined); };
  const list = h('div', { id: 'side-list' }, ...rows());
  const box = h('input', { type: 'search', class: 'pill', placeholder: tr('dimension.searchAttributes'), 'aria-label': tr('dimension.searchAttributes'), value: search, oninput: () => { search = box.value; const r = rows(); list.replaceChildren(...(r.length ? r : [h('p', { class: 'hint' }, tr('component.noResults'))])); } });
  const cards = Object.keys(all).filter((k) => groups === GROUPS || (groups as readonly string[]).includes(short(full(k)).split('/')[0])).map((key) => {
    const d = engine.dynFor(map, key) ?? map.dyn[0], shut = folded.has(full(key));
    return h('article', { class: `card${shut ? ' collapsed' : ''}`, 'data-card': key },
      h('div', { class: 'card-head' },
        h('button', { type: 'button', class: 'icon fold', title: shut ? tr('component.expand') : tr('component.collapse'), 'aria-expanded': String(!shut), onclick: () => { if (shut) folded.delete(full(key)); else folded.add(full(key)); redraw(); } }, shut ? '▸' : '▾'),
        h('div', { class: 'card-title' }, h('strong', {}, attributeName(key)), h('code', {}, short(key))),
        h('button', { type: 'button', class: 'icon danger', title: tr('dimension.removeAttribute'), onclick: () => remove(key) }, '✕')),
      shut ? undefined : h('div', { class: 'card-body', 'data-field': pathOf(['attributes', key]) }, form(shell.host, engine.dynType(d, key), ['attributes', key])));
  });
  return [h('div', { class: 'attributes' }, h('div', { class: 'attribute-list' }, box, list), h('div', { class: 'attribute-cards' }, ...(cards.length ? cards : [h('p', { class: 'hint' }, tr('dimension.noAttributes'))])))];
}
