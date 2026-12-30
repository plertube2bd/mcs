/** The left side of PresetER: where the preset is found in the game, and the dimensions of a world type; below them is what DimensionER has for one of these. */
import { isDelete } from '../../item/webview/keys.ts';
import type { TextureData } from '../../item/ext/assets.ts';
import { full, short } from '../../item/core/data.ts';
import { tr } from '../../item/core/i18n.ts';
import type { Look } from '../../item/core/look.ts';
import { isObj, type Obj, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { show, SIZE } from '../../item/webview/look.ts';
import { flatCode, layersOf, readFlatCode } from '../realm/flat.ts';
import { copied, copyButton } from '../seeds/copy.ts';
import { icon } from '../webview/icons.ts';
import type { Shell } from '../webview/shell.ts';
import { dimensionsIn, LISTS, nameKey, OVERWORLD, VANILLA, type PresetKind } from './part.ts';

export interface PresetHost {
  shell(): Shell; kind(): PresetKind;
  /** The key of the dimension that is edited; it goes to another one. */
  dimension(): string | undefined; choose(dimension: string | undefined): void;
  /** What a new dimension of an ID has. */
  start(id: string): Obj;
  /** What the data packs have for a tag of presets, undefined while it is not known. */
  tag(id: string): Val | null | undefined;
  redraw(): void;
}
/** minecraft:grass_block is Grass Block. */
export const titled = (id: string) => short(full(id)).replace(/^.*[/:]/, '').split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const ID = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
export function presetPanel(host: PresetHost) {
  const shell = () => host.shell(), copy = (text: string | (() => string)) => copyButton((m) => void navigator.clipboard.writeText(m.text).then(copied), text);
  const card = (name: string, image: string, ...content: (HTMLElement | undefined)[]) => h('section', { class: 'realm-card' }, h('h3', {}, icon(image), name), ...content);
  const line = (name: string, text: string, tip: string) => h('div', { class: 'copy-line', title: tip }, h('span', {}, name), h('code', {}, text), copy(text));

  // ---- where it is found

  /** Whether it is in a tag: by the game, or by a data pack, also through other tags. */
  function listed(tag: string, seen = new Set<string>()): 'game' | 'pack' | undefined {
    if (seen.has(tag)) return undefined;
    seen.add(tag);
    const own = host.tag(tag), id = full(shell().id), game = LISTS[host.kind()].find((l) => l.tag === tag)?.game as readonly string[] | undefined, values = isObj(own as Val) && Array.isArray((own as Obj).values) ? (own as Obj).values as Val[] : [];
    if (!(isObj(own as Val) && (own as Obj).replace === true) && game?.some((n) => 'minecraft:' + n === id)) return 'game';
    return values.map((v) => String(isObj(v) ? v.id : v)).some((v) => (v.startsWith('#') ? listed(full(v.slice(1)), seen) : full(v) === id)) ? 'pack' : undefined;
  }
  function lists(): HTMLElement[] {
    const kind = host.kind(), registry = kind === 'world' ? 'worldgen/world_preset' : 'worldgen/flat_level_generator_preset';
    return LISTS[kind].map(({ tag }) => {
      const is = listed(tag), box = h('input', { type: 'checkbox', checked: !!is, disabled: is === 'game', onchange: () => { box.disabled = true; shell().send({ type: 'listPreset', registry, tag, id: full(shell().id), on: box.checked }); } });
      return h('div', { class: 'list-line' }, h('label', { class: 'round-check', title: `#${tag}` }, box, tag === 'minecraft:extended' ? tr('preset.listAlt') : kind === 'world' ? tr('preset.listWorld') : tr('preset.listFlat')),
        host.tag(tag) ? h('button', { type: 'button', class: 'secondary textER', title: `#${tag}`, onclick: () => shell().send({ type: 'openTag', registry, tag }) }, tr('component.editInTagER')) : undefined);
    });
  }

  // ---- the item of a flat preset

  const looks = new Map<string, { look: Look; textures: Record<string, TextureData> } | null>(), wanted = new Set<string>();
  let slot: { canvas: HTMLCanvasElement; id: string } | undefined;
  function showItem() {
    if (!slot) return;
    const { canvas, id } = slot, key = `${shell().version} ${id}`, is = looks.get(key);
    if (is) void show(canvas, is.look, is.textures);
    else {
      canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
      if (is === undefined && !wanted.has(key) && ID.test(id)) { wanted.add(key); shell().send({ type: 'itemLook', version: shell().version, id }); }
    }
  }
  function flatCard(): HTMLElement {
    const now = typeof shell().draft.display === 'string' ? shell().draft.display as string : '', canvas = h('canvas', { width: SIZE, height: SIZE, class: 'item-slot' });
    slot = { canvas, id: now ? full(now) : '' };
    showItem();
    const settings = () => (isObj(shell().draft.settings) ? shell().draft.settings as Obj : {}), code = h('input', { type: 'text', class: 'flat-code', spellcheck: false, 'aria-label': 'Preset Code', value: flatCode(settings()) });
    code.oninput = () => { const next = readFlatCode(code.value, settings()); code.classList.toggle('invalid', !next); };
    code.onchange = () => { const next = readFlatCode(code.value, settings()); if (next) shell().set(['settings'], next); else { code.value = flatCode(settings()); code.classList.remove('invalid'); } };
    codeField = code;
    return card('Preset', 'base', h('div', { class: 'item-line' }, canvas, h('div', { class: 'field-of grow' }, combo(now, () => shell().engine.data.ids('item').map((v) => ({ value: v })), { 'data-path': '["display"]', 'aria-label': 'Display Item', onvalue: (v, done) => { const id = v.trim(); if (id && id !== shell().draft.display) { shell().change({ ...shell().draft, display: id }, false, 'display'); slot!.id = full(id); showItem(); } if (done) setTimeout(host.redraw); } }))),
      ...lists(), line('Name', nameKey('flat', shell().id), tr('preset.nameTip')),
      h('div', { class: 'copy-line', title: tr('preset.codeTip') }, h('span', {}, 'Code'), code, copy(() => flatCode(settings()))));
  }
  let codeField: HTMLInputElement | undefined;

  // ---- the dimensions of a world type

  function change(all: [string, Val][], to: string | undefined) { host.choose(to); shell().change({ ...shell().draft, dimensions: Object.fromEntries(all) }); }
  const entries = () => Object.entries(isObj(shell().draft.dimensions) ? shell().draft.dimensions as Obj : {}) as [string, Val][];
  function remove(k: string) { const rest = entries().filter(([x]) => x !== k); change(rest, dimensionsIn({ dimensions: Object.fromEntries(rest) })[0]); }
  let adding = false;
  function dimensions(): HTMLElement[] {
    const now = host.dimension(), all = dimensionsIn(shell().draft), has = (id: string) => all.find((k) => full(k) === id);
    const bad = new Set(shell().issues.filter((i) => i.severity === 'error' && i.path[0] === 'dimensions').map((i) => String(i.path[1])));
    const cards = all.map((k) => {
      const id = full(k), known = VANILLA.includes(id) ? short(id) : 'other', open = () => { host.choose(k); host.redraw(); }, el = h('div', { class: `dimension-card ${known}${bad.has(k) ? ' has-error' : ''}`, role: 'tab', tabIndex: 0, 'aria-selected': String(k === now), 'data-dimension': id, onclick: open }, icon({ overworld: 'overview', the_nether: 'nether', the_end: 'end' }[known] ?? 'visuals'), h('span', { class: 'grow' }, h('strong', {}, titled(id)), h('small', { class: 'hint' }, id)),
        id === OVERWORLD ? undefined : h('button', { type: 'button', class: 'icon danger', title: tr('realm.remove'), 'aria-label': tr('realm.remove'), onclick: (e: Event) => { e.stopPropagation(); remove(k); } }, icon('trash')), icon('chevron'));
      el.onkeydown = (e) => { if (e.target !== el) return; if (isDelete(e) && id !== OVERWORLD) { e.preventDefault(); remove(k); } if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
      return el;
    });
    const field = () => combo('', () => [...VANILLA, ...shell().engine.data.ids('dimension')].filter((x, i, l) => l.indexOf(x) === i && !has(x)).map((v) => ({ value: v })), { placeholder: 'namespace:name', 'aria-label': tr('preset.addDimension'), onvalue: (v, done) => { const id = v.trim() && full(v.trim()); if (!done) return; adding = false; if (!id || !ID.test(id)) { setTimeout(host.redraw); return; } const there = has(id); if (there) { host.choose(there); setTimeout(host.redraw); } else change([...entries(), [id, host.start(id)]], id); } });
    const plus = h('button', { type: 'button', class: 'dimension-add', onclick: () => { adding = true; host.redraw(); setTimeout(() => document.querySelector<HTMLInputElement>('.dimension-new input')?.focus()); } }, '+ ' + tr('preset.addDimension'));
    return [h('h2', {}, 'Dimensions'), h('div', { class: 'dimension-list', role: 'tablist' }, ...cards), adding ? h('div', { class: 'field-of dimension-new' }, field()) : plus];
  }
  /** The ID of the dimension that is edited; that of the game's own world stays. */
  function idField(): HTMLElement | undefined {
    const now = host.dimension();
    if (now === undefined || full(now) === OVERWORLD) return undefined;
    const name = h('input', { type: 'text', spellcheck: false, value: now, 'aria-label': 'ID', 'data-path': '["id"]' });
    name.oninput = () => { const id = full(name.value.trim()), there = dimensionsIn(shell().draft).find((k) => full(k) === id); name.classList.toggle('invalid', !ID.test(id) || (id !== full(now) && !!there)); };
    name.onchange = () => { const id = full(name.value.trim()); if (name.classList.contains('invalid') || id === full(now)) { name.value = now; name.classList.remove('invalid'); return; } change(entries().map(([k, v]) => [k === now ? id : k, v]), id); };
    return card('Dimension ID', 'visuals', h('div', { class: 'field-of dimension-id' }, name));
  }
  function worldCard(): HTMLElement {
    return card('World Type', 'overview', ...lists(), line('Name', nameKey('world', shell().id), tr('preset.nameTip')), line('Server', `level-type=${full(shell().id).replace(':', '\\:')}`, tr('preset.serverTip')));
  }
  return {
    draw(): HTMLElement[] { slot = codeField = undefined; return host.kind() === 'world' ? [...dimensions(), worldCard()] : [flatCard()]; },
    id: idField,
    /** After something else was typed. */
    sync() { if (codeField && codeField !== document.activeElement && isObj(shell().draft.settings) && layersOf(shell().draft.settings as Val)) codeField.value = flatCode(shell().draft.settings as Obj); },
    looks(m: { version: string; id: string; look: Look | null; textures: Record<string, TextureData> }) { looks.set(`${m.version} ${m.id}`, m.look ? { look: m.look, textures: m.textures } : null); showItem(); },
  };
}
