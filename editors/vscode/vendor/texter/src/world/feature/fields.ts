/** The fields of FeaturER: for each type of value one that shows what it does. What has none of its own gets the common form. */
import { isDelete } from '../../item/webview/keys.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import { rangeText, type Field, type Ref, type Resolved } from '../../item/core/engine.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { form } from '../../item/webview/form.ts';
import { icon } from '../webview/icons.ts';
import { slider } from '../webview/slider.ts';
import type { Shell } from '../webview/shell.ts';
import { read } from '../noise/core.ts';
import { chancesOf, heightsOf, listOf, meanOf, typeOf, weights, type Chances, type Span } from './numbers.ts';
import { rangeOf, stateOf, type Block, type Library } from './space.ts';
import type { Shelf } from './view.ts';

type Struct = Extract<Resolved, { kind: 'struct' }>;
export const key = (p: Path) => JSON.stringify(p);
/** The names of the values are those of the game, in every language. */
export const title = (k: string) => short(k).replace(/_(trunk|foliage|root)_placer$|_feature_size$|_(state_)?provider$/, '').split(/[_/]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
/** A key of the file as a name. */
export const label = (k: string) => k.split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
export const button = (cls: string, name: string, onclick: (e: MouseEvent) => void, ...content: (Node | string)[]) => { const b = h('button', { type: 'button', class: cls, title: name, 'aria-label': name, onclick }); b.append(...content); return b; };
const same = (a: Val | undefined, b: Val | undefined) => JSON.stringify(a) === JSON.stringify(b);
const round = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.0+$|(\.\d*[1-9])0+$/, '$1');
export { round };

export interface Hooks {
  shell(): Shell; redraw(): void; shelf: Shelf; library(): Library; span(): Span;
  /** What is shown anew after each change, without the forms being drawn. */
  follow(run: () => void): void;
  /** Whether something that is folded is open; it stays so while the page is there. */
  open: Set<string>;
  /** A feature that is written out here. */
  feature(path: Path, placed: boolean): HTMLElement[];
  /** The button that opens a feature that is named, if there is something to open. */
  opener(path: Path, id: string): HTMLElement | undefined;
  /** The block state providers there are by their IDs, and the button that opens one. */
  states(): string[]; opensState(id: string): HTMLElement | undefined;
  /** A list whose entries can be dragged to other places. */
  rows(path: Path, draw: (p: Path) => HTMLElement, fresh: () => Val): HTMLElement[];
  /** Opens a feature that is written out here in a tab of its own. */
  part(path: Path, name: string, placed: boolean): void;
  /** Opens a condition that is written out here in PredicatER. */
  condition(path: Path, name: string, root: 'block' | 'rule'): void;
  /** Opens a noise that is written out here in NoisER. */
  noise(path: Path, name: string): void;
  /** A value of this type from the features of the game. */
  example(type: string): Obj | undefined;
}
/** What the game takes for values that are left out. */
const DEFAULTS: Record<string, Val> = {
  filling: 1.7, inner_layer: 2.2, middle_layer: 3.2, outer_layer: 4.2, generate_crack_chance: 1, base_crack_size: 2, crack_point_offset: 2, use_potential_placements_chance: 0.35, use_alternate_layer0_chance: 0, placements_require_layer0_alternate: true, noise_multiplier: 0.05, min_gen_offset: -16, max_gen_offset: 16,
  outer_wall_distance: { type: 'minecraft:uniform', min_inclusive: 4, max_inclusive: 5 }, distribution_points: { type: 'minecraft:uniform', min_inclusive: 3, max_inclusive: 4 }, point_offset: { type: 'minecraft:uniform', min_inclusive: 1, max_inclusive: 2 },
  tries: 128, xz_spread: 7, y_spread: 3, radius: 2, height: 1, limit: 1, lower_size: 0, middle_size: 1, upper_size: 1, upper_limit: 1, foliage_radius: 2, search_range: 10, chance_of_spreading: 0.5, rock_count: 4, hole_count: 1, requires_block_below: true, chance_to_continue: 1, floor_to_ceiling_search_range: 30,
  chance_of_taller_dripstone: 0.2, chance_of_taller_generation: 0.2, chance_of_directional_spread: 0.7, chance_of_spread_radius2: 0.5, chance_of_spread_radius3: 0.5, min_height_for_leaves: 1, trunk_width: 1, ignore_vines: false, force_dirt: false, include_interior: true, include_edges: true, plateau: 0, noise_offset: 0,
};
/** What something new begins with, for there to be something to see. */
const FIRST: Record<string, Val> = { chance: 0.5, xz_size: 3, y_size: 3, bend_length: 2, extra_branch_steps: 2, extra_branch_length: 2, place_branch_per_log_probability: 0.5, branch_count: 2, branch_horizontal_length: 3, branch_start_offset_from_top: { min_inclusive: -4, max_inclusive: -3 }, branch_end_offset_from_top: 0, branch_amount: 3, probability: 0.25 };
const BARS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const barOf = (i: number) => BARS[i] ?? (i % 2 ? '#7c7c7c' : '#a0a0a0');

const nameOfKey = label;
export function fieldsOf(hooks: Hooks) {
  const shell = () => hooks.shell(), at = (p: Path) => get(shell().draft, p) as Val | undefined, engine = () => shell().engine, ids = (registry: string) => engine().data.ids(registry), options = (registry: string) => ids(registry).map((value) => ({ value }));
  const put = (path: Path, value: Val | undefined, redraw = true, hold?: string) => shell().change(set(shell().draft, path, value) as Obj, redraw, hold);
  const following = <T extends Element>(el: T, what: (el: T) => void): T => { const run = () => what(el); run(); hooks.follow(run); return el; };
  const structOf = (ref: Ref, v: Val | undefined): Struct | undefined => { const r = engine().resolve(ref, v); if (r.kind === 'struct') return r; if (r.kind === 'union') { const m = r.members.map((x) => engine().resolve(x, v)).find((x) => x.kind === 'struct'); return m?.kind === 'struct' ? m : undefined; } return undefined; };
  const nameOf = (ref: Ref) => (engine().named(ref) ?? '').split('::').pop()!;
  const choice = (path: Path, value: string, all: readonly string[], change: (v: string) => void, label = 'Type') => { const s = h('select', { 'data-path': key(path), 'aria-label': label, onchange: () => change(s.value) }, ...[...new Set([...all, value])].filter(Boolean).map((v) => h('option', { value: v }, title(v)))); s.value = value; return s; };
  const remover = (path: Path, name: string) => button('icon danger', tr('component.removeValue', name), () => put(path, undefined), '✕');
  /** A field that is not there yet: what it would be, to be added. */
  const adder = (f: Field, path: Path, label: string) => { const or = DEFAULTS[f.key]; return h('button', { type: 'button', class: 'add-value', title: f.desc ?? f.key, 'data-path': key(path), onclick: () => put(path, or !== undefined ? clone(or) : engine().generate(f.type)) }, `+ ${label}`, typeof or === 'number' || typeof or === 'boolean' ? h('small', {}, ` ${or}`) : undefined); };

  // ---- numbers ---------------------------------------------------------------------------------------------

  function numeric(label: string, path: Path, r: Extract<Resolved, { kind: 'number' }>, tool?: HTMLElement, lead: HTMLElement[] = []): HTMLElement {
    const [a, b] = r.range ?? [null, null], whole = r.num !== 'float' && r.num !== 'double', v = num(at(path)) ?? 0, low = a !== null && a > -1e4 ? a : Math.min(0, v), high = b !== null && b - low <= 1024 ? b : Math.max(low + (whole ? 10 : 1), whole ? 10 : 1);
    const el = slider(label, v, [low, high, whole ? 1 : 0], path as (string | number)[], (n) => put(path, whole ? Math.round(n) : Number(n.toFixed(4)), false, key(path)), tool, lead);
    if (r.range) el.title = `${path.at(-1)} (${rangeText(r.range)})`; else el.title = String(path.at(-1));
    return el;
  }
  const small = (label: string, path: Path, whole = true) => { const f = h('input', { type: 'text', inputMode: 'decimal', value: String(num(at(path)) ?? ''), 'aria-label': label, 'data-path': key(path), oninput: () => { const n = Number(f.value), ok = !!f.value.trim() && Number.isFinite(n) && (!whole || Number.isInteger(n)); f.classList.toggle('invalid', !ok); if (ok) put(path, n, false, key(path)); } }); f.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); f.value = String(Number(((Number(f.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (whole ? (e.shiftKey ? 10 : 1) : 0.1)).toFixed(4))); f.dispatchEvent(new Event('input')); }; return h('label', { class: 'small-number' }, h('span', {}, label), f); };
  /** How likely each number is, as small bars. */
  function chart(chances: () => Chances | undefined): SVGSVGElement {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'chances');
    svg.setAttribute('viewBox', '0 0 200 34');
    svg.setAttribute('preserveAspectRatio', 'none');
    return following(svg, () => {
      const c = chances();
      svg.replaceChildren();
      if (!c?.of.length) return;
      const n = Math.min(c.of.length, 100), per = c.of.length / n, bars = Array.from({ length: n }, (_, i) => c.of.slice(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per))).reduce((a, b) => a + b, 0)), most = Math.max(...bars) || 1, w = 200 / n;
      bars.forEach((v, i) => { const r = document.createElementNS(NS, 'rect'), high = Math.max(v ? 1.5 : 0, (v / most) * 33), from = c.from + Math.floor(i * per), t = document.createElementNS(NS, 'title'); for (const [k, x] of Object.entries({ x: i * w + w * 0.06, y: 34 - high, width: Math.max(0.6, w * 0.88), height: high })) r.setAttribute(k, x.toFixed(2)); t.textContent = `${from}${per > 1 ? '…' : ''}: ${(v * 100).toFixed(1)}%`; r.append(t); svg.append(r); });
    });
  }
  const about = (path: Path) => h('div', { class: 'about' }, chart(() => chancesOf(at(path))), following(h('small', { class: 'hint' }), (el) => { const c = chancesOf(at(path)), m = meanOf(c); el.textContent = m === undefined ? '' : `${c!.from} ~ ${c!.from + c!.of.length - 1} · ⌀ ${round(m)}`; }));
  /** Another kind of number provider, that gives about the same. */
  function asKind(v: Val | undefined, kind: string, whole: boolean): Val {
    if (kind === 'constant') return typeof v === 'number' ? v : whole ? Math.round(meanOf(chancesOf(v)) ?? num((v as Obj)?.min_inclusive) ?? 0) : num((v as Obj)?.min_inclusive) ?? num((v as Obj)?.mean) ?? 0;
    const o = isObj(v) ? v : {}, c = whole ? chancesOf(v) : undefined, a = num(o.min_inclusive) ?? num(o.min) ?? c?.from ?? (typeof v === 'number' ? v : 0), b = num(o.max_inclusive) ?? num(o.max_exclusive) ?? num(o.max) ?? (c ? c.from + c.of.length - 1 : typeof v === 'number' ? v + (whole ? 0 : 1) : a), type = 'minecraft:' + kind, mean = Number(((a + b) / 2).toFixed(2));
    switch (kind) {
      case 'trapezoid': return { type, min: a, max: b, plateau: 0 };
      case 'clamped_normal': return whole ? { type, min_inclusive: a, max_inclusive: b, mean, deviation: Math.max(1, Math.round((b - a) / 4)) } : { type, min: a, max: b, mean, deviation: Number(((b - a) / 4).toFixed(2)) };
      case 'clamped': return { type, min_inclusive: a, max_inclusive: b, source: v === undefined || typeOf(v) === 'clamped' ? a : clone(v) };
      case 'weighted_list': return { type, distribution: [{ data: v === undefined || typeOf(v) === 'weighted_list' ? a : clone(v), weight: 1 }] };
      default: return whole ? { type, min_inclusive: a, max_inclusive: b } : { type, min_inclusive: a, max_exclusive: b };
    }
  }
  function provider(label: string, path: Path, ref: Ref, whole: boolean, tool?: HTMLElement): HTMLElement {
    const v = at(path), r = engine().resolve(ref, v), range = r.kind === 'union' ? r.members.map((m) => engine().resolve(m, 0)).find((m) => m.kind === 'number') : r.kind === 'number' ? r : undefined, kinds = ids(whole ? 'int_provider_type' : 'float_provider_type').map(short), kind = typeof v === 'number' ? 'constant' : typeOf(v);
    const pick = choice([...path, '%type'], kind, ['constant', ...kinds.filter((k) => k !== 'constant')], (k) => put(path, asKind(at(path), k, whole)), label);
    pick.classList.add('kind');
    if (typeof v === 'number') return numeric(label, path, range?.kind === 'number' ? range : { kind: 'number', num: whole ? 'int' : 'float', attrs: {} }, tool, [pick]);
    const o = isObj(v) ? v : {}, head = h('div', { class: 'slider-head' }, h('span', { class: 'grow' }, label), pick, tool), n = (k: string, l = nameOfKey(k), w = whole) => (k in o ? small(l, [...path, k], w) : undefined);
    const body = kind === 'constant' ? [n('value', 'Value')] : kind === 'weighted_list' ? [weighted([...path, 'distribution'], (p) => [typeof at(p) === 'number' ? small('Value', p, whole) : provider('Value', p, ref, whole)], () => 1)] : [h('div', { class: 'numbers' }, n('min_inclusive', 'Min'), n('min', 'Min'), n('max_inclusive', 'Max'), n('max_exclusive', 'Max'), n('max', 'Max'), n('plateau', 'Plateau', whole), n('mean', 'Mean', false), n('deviation', 'Deviation', false)), ...(kind === 'clamped' ? [provider('Source', [...path, 'source'], ref, whole)] : [])];
    return h('div', { class: 'provider field-of', title: String(path.at(-1)), 'data-field': key(path) }, head, ...body, ...(whole && kind !== 'constant' ? [about(path)] : []));
  }

  // ---- heights ---------------------------------------------------------------------------------------------

  const ANCHORS = ['absolute', 'above_bottom', 'below_top', 'relative_to_sea_level'] as const, anchors = () => (engine().data.atLeast('26.3') ? ANCHORS : ANCHORS.slice(0, 3));
  function anchor(label: string, path: Path): HTMLElement {
    const v = at(path), o = isObj(v) ? v : {}, k = ANCHORS.find((a) => a in o) ?? (Object.keys(o)[0] ?? 'absolute');
    const pick = choice([...path, '%anchor'], k, anchors(), (to) => { const { bottom, top, sea = 63 } = hooks.span(), n = num(o[k]) ?? 0, y = k === 'above_bottom' ? bottom + n : k === 'below_top' ? top - 1 - n : k === 'relative_to_sea_level' ? sea + n : n; put(path, { [to]: to === 'absolute' ? y : to === 'above_bottom' ? y - bottom : to === 'below_top' ? top - 1 - y : y - sea }); }, label);
    return h('div', { class: 'anchor field-of' }, h('span', { class: 'grow' }, label), pick, small('', [...path, k]));
  }
  function heights(label: string, path: Path, ref: Ref, tool?: HTMLElement): HTMLElement {
    const v = at(path), kind = typeOf(v) || 'constant', plain = isObj(v) && !v.type;
    const pick = choice([...path, '%type'], kind, ids('height_provider_type').map(short), (k) => {
      const o = isObj(v) ? v : {}, one = plain ? clone(o) : (o.value as Val) ?? (o.min_inclusive as Val) ?? { absolute: 0 }, two = (o.max_inclusive as Val) ?? clone(one), type = 'minecraft:' + k;
      put(path, k === 'constant' ? { type, value: one } : k === 'weighted_list' ? { type, distribution: [{ data: v === undefined ? { absolute: 0 } : clone(v), weight: 1 }] } : { type, min_inclusive: one, max_inclusive: two });
    }, label);
    const extra = (k: string, or: number) => (k in (v as Obj) ? h('div', { class: 'row-of' }, small(nameOfKey(k), [...path, k]), remover([...path, k], k)) : h('button', { type: 'button', class: 'add-value', onclick: () => put([...path, k], or) }, '+ ' + title(k)));
    const body = plain ? [anchor('Y', path)] : kind === 'constant' ? [anchor('Y', [...path, 'value'])] : kind === 'weighted_list' ? [weighted([...path, 'distribution'], (p) => [heights('Height', p, ref)], () => ({ absolute: 0 }))] : [anchor('Max', [...path, 'max_inclusive']), anchor('Min', [...path, 'min_inclusive']), ...(kind === 'trapezoid' ? [extra('plateau', 0)] : /biased/.test(kind) ? [extra('inner', 1)] : [])];
    return h('div', { class: 'provider field-of', 'data-field': key(path) }, h('div', { class: 'slider-head' }, h('span', { class: 'grow' }, label), pick, tool), ...body, following(h('small', { class: 'hint' }), (el) => { const c = heightsOf(at(path), hooks.span()); el.textContent = c ? `Y ${c.from} ~ ${c.from + c.of.length - 1} · ⌀ ${round(meanOf(c)!)}` : ''; }));
  }

  // ---- shares ----------------------------------------------------------------------------------------------

  /** Entries of which one is chosen, each with its weight as a bar, as in LootER. `field`: where its weight or its chance is. */
  function weighted(path: Path, draw: (p: Path) => (HTMLElement | undefined)[], fresh: () => Val, field = 'weight', inner: Path = ['data'], shares?: () => number[]): HTMLElement {
    const list = () => listOf(at(path)), odds = shares ?? (() => { const w = weights(at(path)), all = w.reduce((n, x) => n + x.weight, 0) || 1; return w.map((x) => x.weight / all); }), chance = field === 'chance';
    const rows = list().map((_, i) => {
      const p = [...path, i, field], v = () => num(get(shell().draft, p) as Val) ?? 0, input = h('input', { type: 'text', inputMode: 'decimal', class: 'weight', value: String(v()), 'aria-label': title(field), 'data-path': key(p) }), bar = h('input', { type: 'range', class: 'weight-bar', min: '0', step: chance ? '0.001' : '1', 'aria-label': title(field), 'data-path': key([...p, '%bar']) }), dot = h('i', { class: 'dot' });
      let held = false;
      const top = () => { if (chance) return 1; const m = Math.max(0, ...list().map((x) => (isObj(x) ? num(x[field]) ?? 0 : 0))); return m <= 20 ? 20 : m <= 100 ? 100 : 10 ** Math.ceil(Math.log10(m)); };
      dot.style.background = bar.style.accentColor = barOf(i);
      input.oninput = () => { const n = Number(input.value), ok = !!input.value.trim() && Number.isFinite(n) && n >= 0 && (chance ? n <= 1 : Number.isInteger(n)); input.classList.toggle('invalid', !ok); if (ok) put(p, n, false, key(p)); };
      bar.onpointerdown = () => { held = true; };
      bar.onchange = bar.onpointerup = () => { held = false; };
      bar.oninput = () => { input.value = bar.value; put(p, Number(bar.value), false, key(p)); };
      following(bar, () => { if (!held) bar.max = String(top()); bar.value = String(v()); });
      hooks.follow(() => { if (document.activeElement !== input) input.value = String(v()); });
      const row = h('div', { class: 'entry field-of', tabIndex: 0, 'data-field': key([...path, i]) }, h('div', { class: 'entry-head' }, dot, h('div', { class: 'grow' }, ...draw([...path, i, ...inner])), input, following(h('span', { class: 'share' }), (el) => { el.textContent = `${((odds()[i] ?? 0) * 100).toFixed(1)}%`; }), button('icon danger', tr('biome.remove'), () => put(path, list().filter((_, k) => k !== i)), '✕')), bar);
      row.onkeydown = (e) => { if (isDelete(e) && e.target === row) { e.preventDefault(); put(path, list().filter((_, k) => k !== i)); } };
      return row;
    });
    const all = h('div', { class: 'share-bar' }, ...rows.map((_, i) => following(h('i'), (el) => { el.style.flexGrow = String(odds()[i] ?? 0); el.style.background = barOf(i); })));
    const add = h('button', { type: 'button', class: 'add-wide', onclick: () => put(path, [...list(), { ...(inner.length ? set({}, inner, fresh()) as Obj : fresh() as Obj), [field]: chance ? 0.1 : 1 }]) }, '+ ' + tr('dimension.add'));
    return h('div', { class: 'entries', 'data-field': key(path) }, ...rows, rows.length > 1 ? all : undefined, add);
  }

  // ---- blocks ----------------------------------------------------------------------------------------------

  /** A block as it looks from the front. */
  function picture(of: () => Block | undefined): HTMLCanvasElement {
    const c = h('canvas', { class: 'block-icon', width: 16, height: 16 });
    return following(c, () => {
      const b = of(), g = c.getContext('2d')!, i = b && hooks.shelf.icon(b, 4);
      g.clearRect(0, 0, 16, 16);
      if (!i) return;
      g.drawImage(hooks.shelf.sheet, i.x, i.y, 16, 16, 0, 0, 16, 16);
      if (i.tint) { g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${i.tint.map((x) => Math.round(x * 255)).join()})`; g.fillRect(0, 0, 16, 16); g.globalCompositeOperation = 'destination-in'; g.drawImage(hooks.shelf.sheet, i.x, i.y, 16, 16, 0, 0, 16, 16); g.globalCompositeOperation = 'source-over'; }
    });
  }
  /** One block with its state; it stays written as it was. */
  function state(path: Path, ref?: Ref): HTMLElement {
    const v = at(path), named = (id: string): Val => { const o = at(path); if (isObj(o) && 'Name' in o) return { Name: id }; if (isObj(o) && 'id' in o) return { id }; if (typeof o === 'string') return id; return engine().data.atLeast('26.3') ? { id } : { Name: id }; };
    const has = isObj(v) ? ('Properties' in v ? 'Properties' : 'properties') : 'properties', n = isObj(v) && isObj(v[has]) ? Object.keys(v[has] as Obj).length : 0, name = key([...path, '%state']), is = hooks.open.has(name);
    return h('div', { class: 'state field-of', 'data-field': key(path) }, h('div', { class: 'state-row' }, picture(() => stateOf(at(path))), combo(stateOf(v)?.id ?? '', () => options('block'), { 'aria-label': 'Block', 'data-path': key([...path, '%block']), onvalue: (t, done) => { const id = t.trim() && full(t.trim()); if (!done || !id || id === stateOf(at(path))?.id) return; put(path, named(id), false); setTimeout(hooks.redraw); } }), ref ? button(`icon${is ? ' on' : ''}`, `Properties (${n})`, () => { if (is) hooks.open.delete(name); else hooks.open.add(name); hooks.redraw(); }, n ? String(n) : '…') : undefined), is && ref ? h('div', { class: 'inner' }, form(shell().host, ref, path)) : undefined);
  }
  /** Those that choose by a noise, and what a new one begins with. */
  const NOISY = /^(noise|dual_noise|noise_threshold)(_provider)?$/, noisy = (kind: string, b: Obj, direct: boolean): Obj => {
    const wave = (n: number): Obj => (direct ? { base_octave: n } : { firstOctave: n, amplitudes: [1] }), all = { seed: 0, noise: wave(-3), scale: 1 }, one = () => clone(b) as Obj;
    return /threshold/.test(kind) ? { ...all, threshold: 0, high_chance: 0.5, default_state: one(), low_states: [one()], high_states: [one()] } : /dual/.test(kind) ? { variety: [1, 3], slow_noise: wave(-6), slow_scale: 1, ...all, states: [one()] } : { ...all, states: [one()] };
  };
  /** A noise in few words, and the way to NoisER. */
  function noise(label: string, path: Path): HTMLElement {
    const about = (v: Val | undefined) => { const n = read(isObj(v) ? v : {}, shell().version), many = n.amplitudes.length; return many ? `Octave ${n.first}${many > 1 ? ` ~ ${n.first + many - 1}` : ''}` : ''; };
    return h('div', { class: 'row-of field-of', title: String(path.at(-1)), 'data-field': key(path) }, h('span', { class: 'grow' }, label), following(h('small', { class: 'hint' }), (el) => { el.textContent = about(at(path)); }), h('button', { type: 'button', class: 'secondary textER', onclick: () => hooks.noise(path, label) }, tr('density.openNoise')));
  }
  /** From 26.3 an ID is that of a provider with a file of its own. */
  const isNamed = (v: Val | undefined): v is string => typeof v === 'string' && engine().data.atLeast('26.3');
  const plainKind = (v: Val | undefined) => (isNamed(v) ? 'named' : stateOf(v) ? 'block' : typeOf(v).replace(/^(simple|weighted|rotated|randomized_int|rule_based|noise|dual_noise|noise_threshold)(_block|_state)?(_provider)$/, '$1'));
  function blocks(label: string, path: Path, ref: Ref, tool?: HTMLElement): HTMLElement {
    const v = at(path), kinds = ids('worldgen/block_state_provider_type'), direct = engine().data.atLeast('26.3'), kind = plainKind(v), listed = [...(direct ? ['block', ...(path.length ? ['named'] : [])] : []), ...kinds.map((k) => short(k)).filter((k) => !direct || !/^simple/.test(k))], now = kind === 'block' || kind === 'named' ? kind : typeOf(v);
    const main = (from = v, deep = 0): Obj => { if (isNamed(from)) { const known = hooks.library().state(full(from)); return deep < 8 && known !== undefined ? main(known, deep + 1) : { id: 'minecraft:stone' }; } const v = from, s = stateOf(v) ?? stateOf(isObj(v) ? (v.state as Val) ?? (v.entries ? weights(v.entries)[0]?.data : undefined) ?? (v.source as Val) ?? (listOf(v.states)[0]) : undefined) ?? { id: 'minecraft:stone' }; return direct ? { id: s.id, ...(s.p ? { properties: { ...s.p } } : {}) } : { Name: s.id, ...(s.p ? { Properties: { ...s.p } } : {}) }; };
    const pick = choice([...path, '%type'], now, listed, (k) => { const type = 'minecraft:' + k, b = main(); if (k === 'named') { put(path, hooks.states()[0]); return; } if (k === 'block') { put(path, b); return; } if (/^(simple|rotated)/.test(k)) { put(path, { type, state: b }); return; } if (/^weighted/.test(k)) { put(path, { type, entries: [{ data: b, weight: 1 }] }); return; } if (NOISY.test(k)) { put(path, { type, ...noisy(k, b, direct) }); return; } const made = set(shell().draft, path, { type }) as Obj; shell().change(made, false); shell().host.set([...path, 'type'], type + '', true); fill(path, ref); hooks.redraw(); }, label);
    const body = kind === 'named' ? [h('div', { class: 'reference' }, h('div', { class: 'state-row' }, combo(String(v), () => hooks.states().map((value) => ({ value })), { 'aria-label': 'Block State Provider', 'data-path': key(path), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at(path)) put(path, id, false, key(path)); if (id && done) setTimeout(hooks.redraw); } }), hooks.opensState(full(String(v)))))] : kind === 'block' ? [state(path, stateRef(path))] : kind === 'simple' || kind === 'rotated' ? [state([...path, 'state'], refAt([...path, 'state']))] : kind === 'weighted' ? [weighted([...path, 'entries'], (p) => [state(p, refAt(p))], (): Obj => ({ [direct ? 'id' : 'Name']: 'minecraft:stone' }))] : NOISY.test(kind) || /^rule_based/.test(kind) ? struct(ref, path) : [form(shell().host, ref, path)];
    return h('div', { class: 'provider field-of', title: String(path.at(-1)), 'data-field': key(path) }, h('div', { class: 'slider-head' }, h('span', { class: 'grow' }, label), pick, tool), ...body);
  }
  /** The values that a type needs and that are not there. */
  function fill(path: Path, ref: Ref) { const v = at(path), s = structOf(ref, v); if (!s || !isObj(v)) return; let next: Obj = v; for (const f of s.fields) if (!f.optional && !(f.key in next)) next = { ...next, [f.key]: FIRST[f.key] !== undefined ? clone(FIRST[f.key]) : engine().generate(f.type) }; if (!same(next, v)) put(path, next, false, 'new'); }
  /** The types of places, by their paths: each is found from the one it is in, as finding the kind of a long list anew for each of its entries takes long. */
  let types: { of: Obj; by: unknown; names: unknown; is: Map<string, Ref | undefined> } | undefined;
  const refAt = (path: Path): Ref | undefined => {
    const draft = shell().draft, by = engine(), names = by.data.workspace;
    if (types?.of !== draft || types.by !== by || types.names !== names) types = { of: draft, by, names, is: new Map() };
    if (!path.length) return shell().root();
    const id = key(path);
    if (types.is.has(id)) return types.is.get(id);
    const to = path.slice(0, -1), within = refAt(to), ref = within && by.child(within, get(draft, to), path.at(-1)!);
    types.is.set(id, ref);
    return ref;
  };
  const stateRef = (path: Path): Ref | undefined => refAt(path);

  // ---- conditions ------------------------------------------------------------------------------------------

  /** A predicate or a rule test in few words. */
  function words(v: Val | undefined, deep = 0): string {
    if (!isObj(v)) return typeof v === 'string' ? short(v) : '';
    const kind = typeof v.predicate_type === 'string' ? short(v.predicate_type) : typeOf(v), one = (x: Val | undefined) => (Array.isArray(x) ? (x.length > 2 ? `${short(String(x[0]))} +${x.length - 1}` : x.map((y) => short(String(y))).join(', ')) : typeof x === 'string' ? (x.startsWith('#') ? '#' + short(x.slice(1)) : short(x)) : isObj(x) ? short(String(x.id ?? x.Name ?? '')) : ''), off = Array.isArray(v.offset) && v.offset.some(Boolean) ? ` @ ${v.offset.join(' ')}` : '', all = listOf(v.predicates ?? v.rules);
    if (kind === 'all_of' || kind === 'any_of') return deep > 1 ? `(${all.length})` : all.map((x) => words(x, deep + 1)).join(kind === 'all_of' ? ' & ' : ' | ');
    if (kind === 'not') return `! ${words((v.predicate ?? v.rule) as Val, deep + 1)}`;
    const what = one((v.blocks ?? v.tag ?? v.block ?? v.block_state ?? v.state ?? v.fluids ?? v.biomes) as Val), tag = v.tag !== undefined && !what.startsWith('#') ? '#' : '';
    return (/height/.test(kind) && v.min_inclusive !== undefined ? `Y ${typeof v.min_inclusive === 'number' ? `${v.min_inclusive} ~ ${v.max_inclusive}` : ''}` : what ? `${/survive/.test(kind) ? title(kind) + ': ' : ''}${tag}${what}` : title(kind || '?')) + off;
  }
  /** A condition in few words, and the way to PredicatER. */
  function condition(label: string, path: Path, root: 'block' | 'rule', tool?: HTMLElement): HTMLElement {
    return h('div', { class: 'condition field-of', title: String(path.at(-1)), 'data-field': key(path) }, h('span', { class: 'grow' }, h('small', {}, label), following(h('strong', {}), (el) => { el.textContent = words(at(path)); })), h('button', { type: 'button', class: 'secondary textER', onclick: () => hooks.condition(path, label, root) }, tr('component.editInPredicatER')), tool);
  }
  function folded(label: string, path: Path, about: () => string, body: () => (HTMLElement | undefined)[], tool?: HTMLElement): HTMLElement {
    const name = key(path), is = hooks.open.has(name);
    return h('div', { class: `folded-field${is ? ' open' : ''}`, 'data-field': name }, h('div', { class: 'fold-head' }, h('button', { type: 'button', class: 'fold-button', 'aria-expanded': String(is), 'data-path': key([...path, '%fold']), onclick: () => { if (is) hooks.open.delete(name); else hooks.open.add(name); hooks.redraw(); } }, h('span', { class: 'grow' }, h('small', {}, label), following(h('strong', {}), (el) => { el.textContent = about(); })), icon('chevron')), tool), ...(is ? [h('div', { class: 'inner' }, ...body())] : []));
  }

  // ---- features --------------------------------------------------------------------------------------------

  /** A feature that is named, or written out here. `placed`: it has a placement of its own. */
  function reference(path: Path, placed: boolean, label = ''): HTMLElement {
    const v = at(path), registry = placed ? 'worldgen/placed_feature' : engine().data.atLeast('26.3') ? 'worldgen/feature' : 'worldgen/configured_feature';
    if (isObj(v)) { const inner = 'type' in v ? v : isObj(v.feature) ? v.feature : undefined; return folded(label || tr('feature.inline'), path, () => { const o = at(path), f = isObj(o) ? ('type' in o ? o : o.feature) : undefined; return typeof f === 'string' ? short(f) : isObj(f) ? title(typeOf(f)) : ''; }, () => hooks.feature(path, !('type' in v)), h('span', { class: 'fold-tools' }, h('button', { type: 'button', class: 'secondary textER', onclick: () => { const o = at(path), f = isObj(o) && !('type' in o) ? o.feature : o; hooks.part(path, isObj(f) ? title(typeOf(f)) : typeof f === 'string' ? short(f) : 'Feature', isObj(o) && !('type' in o)); } }, tr('feature.edit')), inner || placed ? button('icon', tr('feature.useId'), () => put(path, ids(registry)[0] ?? 'minecraft:oak'), icon('trash')) : undefined)); }
    return h('div', { class: 'reference field-of', 'data-field': key(path) }, label ? h('span', {}, label) : undefined, h('div', { class: 'state-row' }, combo(typeof v === 'string' ? v : '', () => options(registry), { 'aria-label': label || 'Feature', 'data-path': key(path), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at(path)) put(path, id, false, key(path)); if (id && done) setTimeout(hooks.redraw); } }), typeof v === 'string' && v ? hooks.opener(path, full(v)) : undefined));
  }

  // ---- any field -------------------------------------------------------------------------------------------

  /** Each value of a struct, in the order that is asked for. `but`: those that are shown elsewhere. */
  function struct(ref: Ref, path: Path, only?: readonly string[], but: readonly string[] = []): HTMLElement[] {
    const s = structOf(ref, at(path));
    if (!s) return [form(shell().host, ref, path)];
    const fields = s.fields.filter((f) => !but.includes(f.key) && f.key !== 'type' && f.key !== 'predicate_type'), list = only ? only.flatMap((k) => fields.find((f) => f.key === k) ?? []) : fields;
    return list.map((f) => field(f, [...path, f.key]));
  }
  function typed(label: string, path: Path, ref: Ref, registry: string, tool?: HTMLElement, field = 'type'): HTMLElement[] {
    const v = at(path);
    return [h('div', { class: 'row-of field-of' }, h('span', { class: 'grow' }, label), choice([...path, field], typeof (v as Obj)?.[field] === 'string' ? full(String((v as Obj)[field])) : '', ids(registry), (k) => { const like = hooks.example(k), old = at(path); if (like) { put(path, { ...like, ...(isObj(old) && 'base_height' in old && 'base_height' in like ? { base_height: Math.max(num(old.base_height) ?? 0, num(like.base_height) ?? 0) } : {}) }, false, 'new'); } else { shell().host.set([...path, field], k, false); fill(path, ref); } hooks.redraw(); }, label), tool), ...struct(ref, path)];
  }
  function field(f: Field, path: Path, label = nameOfKey(f.key)): HTMLElement {
    const v = at(path);
    if (v === undefined) return f.optional ? adder(f, path, label) : adder(f, path, label);
    const tool = f.optional ? remover(path, f.key) : undefined, name = nameOf(f.type), r = engine().resolve(f.type, v);
    switch (name) {
      case 'IntProvider': return provider(label, path, f.type, true, tool);
      case 'FloatProvider': return provider(label, path, f.type, false, tool);
      case 'HeightProvider': return heights(label, path, f.type, tool);
      case 'VerticalAnchor': return anchor(label, path);
      case 'BlockStateProviderRef': case 'BlockStateProvider': case 'RuleBasedBlockStateProvider': return name === 'RuleBasedBlockStateProvider' ? folded(label, path, () => words((v as Obj).fallback as Val) || title(name), () => struct(f.type, path), tool) : blocks(label, path, f.type, tool);
      case 'BlockState': return h('div', { class: 'provider field-of', title: f.key }, h('div', { class: 'slider-head' }, h('span', { class: 'grow' }, label), tool), state(path, f.type));
      case 'NoiseParameters': return noise(label, path);
      case 'InclusiveRange': { const [a, b] = rangeOf(v), end = (i: number) => { const f = h('input', { type: 'text', inputMode: 'numeric', value: String(i ? b : a), 'aria-label': `${label} ${i ? 'Max' : 'Min'}`, 'data-path': key([...path, '%' + i]) }); f.oninput = () => { const n = Number(f.value), ok = !!f.value.trim() && Number.isInteger(n); f.classList.toggle('invalid', !ok); if (!ok) return; const now = rangeOf(at(path)); now[i] = n; put(path, isObj(at(path)) ? { min_inclusive: now[0], max_inclusive: now[1] } : now, false, key(path) + i); }; return h('label', { class: 'small-number' }, h('span', {}, i ? 'Max' : 'Min'), f); }; return h('div', { class: 'row-of field-of', title: f.key }, h('span', { class: 'grow' }, label), end(0), end(1), tool); }
      case 'BlockPredicate': return condition(label, path, 'block', tool);
      case 'RuleTest': return condition(label, path, 'rule', tool);
      case 'PlacedFeatureRef': case 'FeatureRef': return reference(path, true, label);
      case 'ConfiguredFeatureRef': return reference(path, false, label);
      case 'TrunkPlacer': return h('div', { class: 'group' }, ...typed(label, path, f.type, 'worldgen/trunk_placer_type'));
      case 'FoliagePlacer': return h('div', { class: 'group' }, ...typed(label, path, f.type, 'worldgen/foliage_placer_type'));
      case 'RootPlacer': return h('div', { class: 'group' }, ...typed(label, path, f.type, 'worldgen/root_placer_type', tool));
      case 'FeatureSize': return h('div', { class: 'group' }, ...typed(label, path, f.type, 'worldgen/feature_size_type'));
    }
    if (f.key === 'seed' && r.kind === 'number') return h('div', { class: 'row-of field-of', title: f.key }, h('span', { class: 'grow' }, label), small('', path), tool);
    // What stands where: if a condition is true there, a block.
    if (r.kind === 'list' && f.key === 'rules') return h('div', { class: 'provider field-of', 'data-field': key(path) }, h('div', { class: 'slider-head' }, h('span', { class: 'grow', title: f.key }, label), tool), ...hooks.rows(path, (p) => h('div', { class: 'rule' }, ...struct(refAt(p) ?? r.item, p)), () => ({ if_true: { type: 'minecraft:matching_blocks', blocks: 'minecraft:stone' }, then: (engine().data.atLeast('26.3') ? { id: 'minecraft:stone' } : { type: 'minecraft:simple_state_provider', state: { Name: 'minecraft:stone' } }) as Obj })));
    if (r.kind === 'list' && nameOf(r.item) === 'BlockState') return h('div', { class: 'provider field-of', 'data-field': key(path) }, h('div', { class: 'slider-head' }, h('span', { class: 'grow', title: f.key }, label), tool), ...hooks.rows(path, (p) => state(p, refAt(p)), () => { const last = listOf(at(path)).at(-1); return last === undefined ? (engine().data.atLeast('26.3') ? { id: 'minecraft:stone' } : { Name: 'minecraft:stone' }) : clone(last); }));
    if (r.kind === 'number') return numeric(label, path, r, tool);
    if (r.kind === 'bool') { const c = h('input', { type: 'checkbox', checked: v === true, 'data-path': key(path), onchange: () => put(path, c.checked, false) }); hooks.follow(() => { c.checked = at(path) === true; }); return h('div', { class: 'row-of' }, h('label', { class: 'round-check grow', title: f.key }, c, label), tool); }
    if (r.kind === 'enum') return h('div', { class: 'row-of field-of' }, h('span', { class: 'grow', title: f.key }, label), choice(path, String(v), r.values.map((x) => String(x.value)), (k) => put(path, k, false), label), tool);
    if (r.kind === 'struct' && !r.dyn.length && r.fields.length && r.fields.length < 12) return h('div', { class: 'group' }, h('h3', {}, label, h('span', { class: 'grow' }), tool), ...struct(f.type, path));
    if (r.kind === 'string') return h('div', { class: 'row-of field-of' }, h('span', { class: 'grow', title: f.key }, label), h('div', { class: 'wide' }, form(shell().host, f.type, path)), tool);
    return h('div', { class: 'provider field-of', 'data-field': key(path) }, h('div', { class: 'slider-head' }, h('span', { class: 'grow', title: f.key }, label), tool), form(shell().host, f.type, path));
  }
  return { condition, at, put, following, structOf, nameOf, choice, remover, field, struct, typed, reference, weighted, state, blocks, picture, folded, words, refAt, fill, provider, heights, options, ids };
}
export type Fields = ReturnType<typeof fieldsOf>;
