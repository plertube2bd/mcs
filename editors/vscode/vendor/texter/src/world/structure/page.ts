/** The page of StructurER and TemplatER: at the left the values of a structure, of a set of them, of a pool or of a list of processors; at the right what comes of them. */
import { isDelete } from '../../item/webview/keys.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import { clone, get, isObj, num, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { idButton, tagButton } from '../../item/webview/form.ts';
import type { Field, Resolved } from '../../item/core/engine.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { biomeColor } from '../realm/colors.ts';
import { game as grown } from '../feature/game.ts';
import { button, fieldsOf, key, label, round, title } from '../feature/fields.ts';
import { boundsOf } from '../feature/chart.ts';
import { listOf } from '../feature/numbers.ts';
import { lookKey, type Looks } from '../feature/looks.ts';
import { show } from '../feature/scene.ts';
import { isAir, keyOf, placeOf, stateOf, type Block, type Library as Grown, type Place } from '../feature/space.ts';
import { ModelView, Shelf } from '../feature/view.ts';
import { coordinate } from '../webview/coordinate.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { Parts } from '../webview/parts.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { slider } from '../webview/slider.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { paces, walk } from '../webview/walk.ts';
import { Board } from './board.ts';
import { alone, assemble, blocksOf, byGame, groundOf, isJigsaw, nameOf, reachOf, statsOf, typeOf, type Library, type Made, type Shown } from './build.ts';
import { game } from './game.ts';
import { kindOf } from './jigsaw.ts';
import { aboveOf, drawAbove, drawSpread, spotColor, type Above } from './pictures.ts';
import { likeTag, listFrom, typeOf as processorOf } from './processors.ts';
import { worldSeed } from './random.ts';
import { density, entriesOf, read, rings, ringAt, spots, type Spot } from './spread.ts';
import type { Template } from './template.ts';

let shell: Shell;
type Kind = 'structures' | 'sets' | 'pools' | 'processors';
const FOLDERS: Record<Kind, string> = { structures: 'worldgen/structure', sets: 'worldgen/structure_set', pools: 'worldgen/template_pool', processors: 'worldgen/processor_list' };
const kindIn = (s: Shell): Kind => (/\/worldgen\/structure_set\//.test(s.file.replace(/\\/g, '/')) ? 'sets' : /\/worldgen\/template_pool\//.test(s.file.replace(/\\/g, '/')) ? 'pools' : /\/worldgen\/processor_list\//.test(s.file.replace(/\\/g, '/')) ? 'processors' : 'structures'), kind = () => kindIn(shell), at = (p: Path) => get(shell.draft, p) as Val | undefined;
function keep(name: string, value?: string): string | null { try { if (value !== undefined) localStorage.setItem('structure.' + name, value); return localStorage.getItem('structure.' + name); } catch { return null; } }

// ---- the files that are named ------------------------------------------------------------------------------

const files: Record<Kind | 'features', Map<string, Val | null>> = { structures: new Map(), sets: new Map(), pools: new Map(), processors: new Map(), features: new Map() }, templates = new Map<string, Template | null>(), tags = new Map<string, Set<string>>();
const asked = new Set<string>(), want: Record<string, string[]> = {};
let installed = true, asking = false, changes = 0;
/** Asks for a file of the workspace, or of the game; many at once. */
function need(what: Kind | 'features' | 'templates' | 'blockTags', id: string) {
  if (asked.has(`${what} ${id}`)) return;
  asked.add(`${what} ${id}`);
  (want[what] ??= []).push(id);
  if (asking) return;
  asking = true;
  setTimeout(() => {
    asking = false;
    const { templates: t, blockTags: b, ...f } = want;
    for (const k of Object.keys(want)) delete want[k];
    if (Object.keys(f).length) shell.send({ type: 'files', ...f });
    if (t) shell.send({ type: 'templates', version: shell.version, ids: t });
    if (b) shell.send({ type: 'blockTags', version: shell.version, ids: b });
  });
}
const EMPTY: Template = { size: [1, 1, 1], palettes: [[]], blocks: [], jigsaws: [] }, NOTHING: Obj = { elements: [] };
const vanilla = (all: Presets, id: string) => (id.startsWith('minecraft:') ? preset(all, id.slice(10), shell.version) : undefined);
/** A file of the workspace, or of the game; undefined until that is known, and null when there is none. */
function fileOf(k: Kind, id: string): Val | null | undefined { const own = files[k].get(id); if (own === undefined) { need(k, id); return undefined; } return own ?? vanilla(game[k], id) ?? null; }
/** What was looked for and is not there. */
const lost = new Set<string>();
/** With a pool come its files, and the pools these lead to. */
const fetched = new WeakSet<object>();
const elementsOf = (e: Val | undefined): Obj[] => (!isObj(e) ? [] : kindOf(e) === 'list' ? listOf(e.elements).flatMap(elementsOf) : [e]);
function fetchAll(pool: Obj) { if (fetched.has(pool)) return; fetched.add(pool); for (const x of listOf(pool.elements)) if (isObj(x)) for (const e of elementsOf(x.element)) if (typeof e.location === 'string') need('templates', full(e.location)); if (typeof pool.fallback === 'string') need('pools', full(pool.fallback)); }
const flora: Grown = { placed: (id) => files.features.get(id) ?? vanilla(grown.placed, id), feature: (id) => vanilla(grown.shapes, id), state: (id) => vanilla(grown.states, id) };
const plants = new Map<string, ReadonlyMap<number, Block> | undefined>();
const library: Library = {
  pool(id) { const p = fileOf('pools', id); if (p === undefined) return undefined; if (!isObj(p)) { lost.add(id); return NOTHING; } fetchAll(p); return p; },
  template(id) { const t = templates.get(id); if (t === undefined) { need('templates', id); return undefined; } if (!t) { lost.add(id); return EMPTY; } return t; },
  processors: (id) => fileOf('processors', id) ?? undefined,
  tag(tag, b) { const t = tags.get(tag); if (!t) { need('blockTags', tag); return likeTag(tag, b); } return t.size ? t.has(b.id) : likeTag(tag, b); },
  feature(v, seed) {
    if (typeof v === 'string' && !v.startsWith('minecraft:')) need('features', v);
    const by = `${JSON.stringify(v)} ${seed & 3} ${shell.version} ${files.features.size}`;
    if (!plants.has(by)) { let is: ReadonlyMap<number, Block> | undefined; try { const s = show({ ref: typeof v === 'string' ? full(v) : v, lib: flora, version: shell.version, seed: (seed & 3) + 1 }); if (s.ok) is = new Map([...s.space.blocks].map(([k, b]) => { const [x, y, z] = placeOf(k); return [keyOf(x - s.at[0], y - s.at[1], z - s.at[2]), b]; })); } catch { /* it stays out */ } plants.set(by, is); }
    return plants.get(by);
  },
  names: () => ids('structure'),
};
const ids = (registry: string) => shell.engine.data.ids(registry).map(full), options = (registry: string) => ids(registry).map((value) => ({ value }));

// ---- the values --------------------------------------------------------------------------------------------

let follow: (() => void)[] = [], dragged: { from: string; i: number } | undefined;
const open = new Set<string>(), shelf = new Shelf(), redraw = () => draw(shell, document.getElementById('body')!), parts = new Parts(() => shell);
const F = fieldsOf({
  shell: () => shell, redraw, shelf, library: () => flora, span: () => ({ bottom: -64, top: 320 }), follow: (run) => { follow.push(run); }, open,
  example: () => undefined, rows: (path, body, fresh) => rows(path, (p) => [body(p)], fresh), feature: () => [], opener: () => undefined, states: () => [], opensState: () => undefined, noise: () => {}, part: (path, name, placed) => parts.open(path, `${short(shell.id)} ${name}`, 'features', placed ? 'placed' : 'feature'),
  condition: (path, name, root) => parts.open(path, `${short(shell.id)} ${name}`, 'worldPredicates', root),
});
const card = (name: string, ...content: (HTMLElement | undefined)[]) => h('section', { class: 'feature-card' }, h('h2', {}, name), ...content);
const stack = (name: string, tip: string, ...content: (HTMLElement | undefined)[]) => h('div', { class: 'stack field-of', title: tip }, h('span', {}, name), ...content);
/** A list whose entries can be dragged to other places. */
function rows(path: Path, body: (p: Path) => (HTMLElement | undefined)[], fresh: () => Val, head?: (p: Path, i: number) => (HTMLElement | undefined)[], add?: HTMLElement): HTMLElement[] {
  const list = () => listOf(at(path)), name = key(path), mark = (el?: HTMLElement, below = false) => { for (const x of document.querySelectorAll('.list-row')) x.classList.remove('over', 'under'); el?.classList.add(below ? 'under' : 'over'); };
  return [...list().map((_, i) => {
    const p = [...path, i], grip = h('span', { class: 'grip', draggable: true, title: tr('ground.drag') }, '⠿'), gone = () => { parts.moved(path, (k) => (k === i ? undefined : k > i ? k - 1 : k)); F.put(path, list().filter((_, k) => k !== i)); };
    const row = h('div', { class: 'list-row', tabIndex: 0, 'data-field': key(p) }, h('div', { class: 'list-head' }, grip, ...(head?.(p, i) ?? [h('span', { class: 'grow' }, String(i + 1))]), button('icon danger', tr('biome.remove'), gone, '✕')), ...body(p)), under = (e: DragEvent) => { const r = row.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    grip.ondragstart = (e) => { dragged = { from: name, i }; e.stopPropagation(); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', String(i)); e.dataTransfer!.setDragImage(row, 8, 8); };
    grip.ondragend = () => { dragged = undefined; mark(); };
    row.ondragover = (e) => { if (dragged?.from !== name) return; e.preventDefault(); mark(row, under(e)); };
    row.ondrop = (e) => { if (dragged?.from !== name) return; e.preventDefault(); const { i: from } = dragged, to = under(e) ? i + 1 : i, next = [...list()], [x] = next.splice(from, 1), end = to > from ? to - 1 : to; dragged = undefined; mark(); parts.moved(path, (k) => (k === from ? end : k - (k > from ? 1 : 0) + (k - (k > from ? 1 : 0) >= end ? 1 : 0))); next.splice(end, 0, x); F.put(path, next); };
    row.onkeydown = (e) => { if (isDelete(e) && e.target === row) { e.preventDefault(); gone(); } };
    return row;
  }), add ?? h('button', { type: 'button', class: 'add-wide', onclick: () => F.put(path, [...list(), fresh()]) }, '+ ' + tr('dimension.add'))];
}
/** The way to a file that is named: it is opened, or one of the game is copied first; `over`: in its place, where the name of it is in an .nbt file. `small`: as an icon. */
function opener(k: Kind, id: string, over = false, small = false): HTMLElement | undefined {
  if (!id || id === 'minecraft:empty') return undefined;
  const is = full(id), own = files[k].get(is) != null, json = own ? undefined : vanilla(game[k], is);
  need(k, is);
  const text = k === 'structures' || k === 'sets' ? tr('structure.edit') : tr('structure.editTemplate'), go = () => shell.send(own ? { type: 'open', kind: k, id: is } : { type: 'copy', kind: k, id: is, json, over });
  if (!own && !json) return undefined;
  return small ? button('icon', text, go, icon('open')) : h('button', { type: 'button', class: 'secondary textER', title: own ? is : over ? tr('structure.overTip') : tr('structure.copyTip'), onclick: go }, text);
}
/** The ID of a file, with the way to it below. */
function reference(name: string, path: Path, k: Kind, tool?: HTMLElement): HTMLElement {
  const v = at(path);
  return stack(name, String(path.at(-1)), h('div', { class: 'with-tool' }, combo(typeof v === 'string' ? v : '', () => options(FOLDERS[k]), { 'aria-label': name, 'data-path': key(path), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at(path)) F.put(path, id, false, key(path)); if (id && done) setTimeout(redraw); } }), tool), typeof v === 'string' ? opener(k, v) : undefined);
}
/** Biomes: a tag, or IDs. */
function biomes(name: string, path: Path): HTMLElement {
  const v = at(path), list = typeof v === 'string' ? [v] : listOf(v).map(String), tag = list.length === 1 && list[0].startsWith('#'), all = () => [...ids('tag/worldgen/biome').map((x) => ({ value: '#' + x })), ...options('worldgen/biome')];
  if (tag) return stack(name, String(path.at(-1)), h('div', { class: 'with-tool' }, combo(list[0], all, { 'aria-label': name, 'data-path': key(path), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at(path)) F.put(path, id, false, key(path)); if (done) setTimeout(redraw); } })), tagButton(shell.host, path, 'worldgen/biome'));
  const write = (next: string[]) => F.put(path, next.length === 1 && next[0].startsWith('#') ? next[0] : next);
  return stack(name, String(path.at(-1)), list.length ? h('div', { class: 'chips' }, ...list.map((id, i) => h('span', { class: 'chip' }, Object.assign(h('i', { class: 'dot' }), { style: `background: ${`rgb(${biomeColor(id).join()})`}` }), short(id), idButton(shell.host, Array.isArray(v) ? [...path, i] : path, 'worldgen/biome', id, true), h('button', { type: 'button', class: 'icon', 'aria-label': tr('biome.remove'), title: tr('biome.remove'), onclick: () => write(list.filter((_, k) => k !== i)) }, '✕')))) : undefined,
    combo('', () => all().filter((x) => !list.includes(x.value)), { placeholder: '+ Biome', 'aria-label': name, 'data-path': key(path), onvalue: (t, done) => { const id = t.trim(); if (done && id) write(id.startsWith('#') ? [id] : [...list, id]); } }));
}
/** One of a few words of the game. */
function words(name: string, path: Path, f: Field, or = ''): HTMLElement {
  const r = shell.engine.resolve(f.type, at(path)), all = r.kind === 'enum' ? r.values.map((x) => String(x.value)) : [], v = at(path), s = h('select', { 'aria-label': name, 'data-path': key(path), onchange: () => F.put(path, s.value === '' ? undefined : s.value, false) }, ...(f.optional ? [h('option', { value: '' }, or ? `${or}` : '-')] : []), ...[...new Set([...all, ...(typeof v === 'string' ? [v] : [])])].map((x) => h('option', { value: x }, x)));
  s.value = typeof v === 'string' ? v : '';
  F.following(s, () => { const now = at(path); s.value = typeof now === 'string' ? now : ''; });
  return stack(name, f.key, s);
}
const unit = (text: string) => h('span', { class: 'unit' }, text);
/** A number with its unit beside it. */
function amount(name: string, path: Path, range: [number, number], of = '', or = 0): HTMLElement {
  const el = slider(name, num(at(path)) ?? or, [range[0], range[1], 1], path as (string | number)[], (n) => F.put(path, Math.round(n), false, key(path)), of ? unit(of) : undefined);
  el.title = String(path.at(-1));
  return el;
}
/** A part of all, as so many of a hundred. */
function percent(name: string, path: Path, or = 1): HTMLElement {
  const show = (v: number) => String(Number((v * 100).toFixed(3))), now = () => num(at(path)) ?? or, field = h('input', { type: 'text', inputMode: 'decimal', class: 'number', value: show(now()), 'aria-label': name, 'data-path': key(path) }), bar = h('input', { type: 'range', min: '0', max: '1', step: '0.005', value: String(now()), 'aria-label': name });
  field.oninput = () => { const v = Number(field.value) / 100, ok = !!field.value.trim() && v >= 0 && v <= 1; field.classList.toggle('invalid', !ok); if (ok) { bar.value = String(v); F.put(path, Number(v.toFixed(5)), false, key(path)); } };
  bar.oninput = () => { field.value = show(Number(bar.value)); F.put(path, Number(bar.value), false, key(path)); };
  return h('div', { class: 'slider field-of', title: String(path.at(-1)) }, h('div', { class: 'slider-head' }, h('span', { class: 'grow' }, name), field, unit('%')), bar);
}
/** A choice of a few that are all seen. */
const segments = (name: string, all: [string, string][], now: string, choose: (v: string) => void) => h('div', { class: 'segments', role: 'radiogroup', 'aria-label': name }, ...all.map(([v, text]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === now), 'data-value': v, onclick: () => choose(v) }, text)));
const fieldsNow = (path: Path = []): Field[] => { const s = F.structOf(path.length ? F.refAt(path)! : shell.root(), path.length ? at(path) : shell.draft) as Extract<Resolved, { kind: 'struct' }> | undefined; return s?.fields ?? []; };
/** What is chosen of the type, which leaves what the other had and gives what it needs. */
const changeType = (path: Path, to: string) => { shell.host.set(path, full(to), true); };

function structurePanel(): HTMLElement[] {
  const d = shell.draft, all = fieldsNow(), field = (k: string) => all.find((f) => f.key === k), kinds = () => ids('worldgen/structure_type').map((value) => ({ value })), jig = isJigsaw(d);
  const type = h('div', { class: 'type-field field-of', 'data-field': key(['type']) }, h('span', {}, 'Structure Type'), combo(typeof d.type === 'string' ? full(d.type) : '', kinds, { 'aria-label': 'Structure Type', 'data-path': key(['type']), onvalue: (t, done) => { const id = t.trim(); if (done && id && full(id) !== full(String(shell.draft.type ?? '')) && ids('worldgen/structure_type').includes(full(id))) setTimeout(() => newStructure(id)); } }), named('structure.type.', typeOf(d), '') ? h('small', { class: 'hint' }, named('structure.type.', typeOf(d), '')) : undefined);
  const step = field('step'), adapt = field('terrain_adaptation'), used = new Set(['type', 'biomes', 'step', 'terrain_adaptation', 'spawn_overrides']);
  const generation = card('Generation', biomes('Biomes', ['biomes']), step && words('Generation Step', ['step'], step), adapt && words('Terrain Adaptation', ['terrain_adaptation'], adapt, 'none'));
  const cards: HTMLElement[] = [type, generation];
  if (jig) {
    for (const k of ['start_pool', 'size', 'max_distance_from_center', 'start_height', 'project_start_to_heightmap', 'start_jigsaw_name', 'use_expansion_hack', 'dimension_padding', 'liquid_settings', 'pool_aliases']) used.add(k);
    const f = (k: string) => { const x = field(k); return x && F.field(x, [k]); }, far = d.max_distance_from_center, wide = shell.engine.data.atLeast('1.21.9'), top = ['beard_thin', 'beard_box', 'bury'].includes(String(d.terrain_adaptation)) ? 116 : 128, pad = d.dimension_padding, project = field('project_start_to_heightmap');
    const swap = (name: string, is: boolean, change: (v: boolean) => void) => { const c = h('input', { type: 'checkbox', checked: is, onchange: () => change(c.checked) }); return h('label', { class: 'round-check' }, c, name); };
    cards.push(card('Jigsaw Configuration', reference('Start Pool', ['start_pool'], 'pools'), amount('Size', ['size'], [shell.engine.data.atLeast('1.20.3') ? 1 : 0, shell.engine.data.atLeast('1.20.3') ? 20 : 7]),
      isObj(far) ? amount('Max Distance From Center', ['max_distance_from_center', 'horizontal'], [1, top], 'blocks') : amount('Max Distance From Center', ['max_distance_from_center'], [1, top], 'blocks'),
      isObj(far) ? amount('Max Vertical Distance', ['max_distance_from_center', 'vertical'], [1, 4064], 'blocks', 4064) : undefined,
      wide ? swap(tr('structure.vertical'), isObj(far), (v) => { const n = reachOf(far)[0]; F.put(['max_distance_from_center'], v ? { horizontal: n, vertical: n } : n); }) : undefined,
      f('use_expansion_hack')), linked);
    cards.push(card('Start', f('start_height'), project && words('Project Start To Heightmap', ['project_start_to_heightmap'], project, '-'), f('start_jigsaw_name')));
    if (field('dimension_padding')) cards.push(card('Limits', words('Liquid Settings', ['liquid_settings'], field('liquid_settings')!, 'apply_waterlogging'), pad === undefined ? f('dimension_padding') : isObj(pad) ? amount('Dimension Padding (Top)', ['dimension_padding', 'top'], [0, 128], 'blocks') : amount('Dimension Padding', ['dimension_padding'], [0, 128], 'blocks'), isObj(pad) ? amount('Dimension Padding (Bottom)', ['dimension_padding', 'bottom'], [0, 128], 'blocks') : undefined, pad !== undefined ? swap(tr('structure.eachSide'), isObj(pad), (v) => { const n = isObj(pad) ? num(pad.bottom) ?? 0 : num(pad) ?? 0; F.put(['dimension_padding'], v ? { bottom: n, top: n } : n); }) : undefined));
    if (field('pool_aliases')) cards.push(aliasCard());
  }
  const rest = all.filter((f) => !used.has(f.key));
  if (rest.length) cards.push(card(title(typeOf(d) || 'other') + ' Configuration', ...rest.map((f) => F.field(f, [f.key]))));
  const spawns = field('spawn_overrides');
  if (spawns) cards.push(card('Spawn Overrides', ...spawnRows()));
  return cards;
}
/**
 * The pools of the other pieces: the jigsaw blocks in the .nbt files name them, and nothing in the structure does. A copy of one of
 * the game is put in its place by an alias, or, in versions without these, by its name.
 */
const linked = card('Connected Pools');
let linkedNow = '';
const canAlias = () => fieldsNow().some((f) => f.key === 'pool_aliases');
function showLinked(made?: Made) {
  const start = full(String(shell.draft.start_pool ?? '')), by = new Map<string, { n: number; depth: number }>();
  for (const p of made?.pieces ?? []) { if (!p.pool || p.pool === start) continue; const o = by.get(p.pool); if (o) o.n++; else by.set(p.pool, { n: 1, depth: p.depth }); }
  linked.hidden = !by.size;
  const is = JSON.stringify([shell.version, [...by].map(([id, o]) => [id, o, files.pools.get(id) != null])]);
  if (is === linkedNow) return;
  linkedNow = is;
  linked.replaceChildren(h('h2', {}, 'Connected Pools'), ...[...by].map(([id, { n, depth }]) => h('div', { class: 'linked-pool', 'data-pool': id }, Object.assign(h('i', { class: 'dot' }), { style: `background: ${colorAt(depth)}` }), h('span', { class: 'grow', title: id }, short(id)), h('small', {}, `×${n}`), opener('pools', id, !canAlias()))));
}
/** Another type: with the values that one of the game has, for something to be there to begin with. */
function newStructure(to: string) {
  const like = presetNames(game.structures, shell.version).map((n) => preset(game.structures, n, shell.version)!).find((x) => full(String(x.type)) === full(to)), old = shell.draft;
  if (like) shell.change({ ...clone(like) as Obj, ...Object.fromEntries(['biomes', 'step', 'spawn_overrides'].filter((k) => old[k] !== undefined).map((k) => [k, old[k]])) } as Obj); else changeType(['type'], to);
}
const poolBox = (path: Path, name: string) => { const v = at(path); return h('div', { class: 'grow' }, combo(typeof v === 'string' ? v : '', () => options('worldgen/template_pool'), { 'aria-label': name, 'data-path': key(path), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at(path)) F.put(path, id, false, key(path)); if (id && done) setTimeout(redraw); } })); };
function aliasCard(): HTMLElement {
  const alias = (p: Path): (HTMLElement | undefined)[] => {
    const v = at(p), kind = short(String(isObj(v) ? v.type ?? '' : '')), name = () => { const n = [...p, 'alias'], f = h('input', { type: 'text', spellcheck: false, value: String(at(n) ?? ''), 'aria-label': 'Alias', 'data-path': key(n), oninput: () => F.put(n, f.value.trim(), false, key(n)) }); return stack('Alias', 'alias', f); };
    return kind === 'direct' ? [name(), stack('Target', 'target', poolBox([...p, 'target'], 'Target'))] : kind === 'random' ? [name(), F.weighted([...p, 'targets'], (q) => [poolBox(q, 'Target')], () => 'minecraft:empty')] : [F.weighted([...p, 'groups'], (q) => [h('div', { class: 'alias-group' }, ...rows(q, alias, fresh, aliasHead))], () => [fresh()])];
  };
  const fresh = (): Obj => ({ type: 'minecraft:direct', alias: 'example:alias', target: 'minecraft:empty' }), aliasHead = (p: Path) => [h('div', { class: 'grow' }, F.choice([...p, 'type'], full(String((at(p) as Obj)?.type ?? '')), ids('worldgen/pool_alias_binding'), (k) => { const o = at(p) as Obj, name = o.alias ?? 'example:alias', target = o.target ?? 'minecraft:empty'; F.put(p, short(k) === 'direct' ? { type: k, alias: name, target } : short(k) === 'random' ? { type: k, alias: name, targets: [{ data: target, weight: 1 }] } : { type: k, groups: [{ data: [{ type: 'minecraft:direct', alias: name, target }], weight: 1 }] }); }))];
  return card('Pool Aliases', ...rows(['pool_aliases'], alias, fresh, aliasHead));
}
/** The mobs that are within it, for each of their categories. */
function spawnRows(): HTMLElement[] {
  const o = isObj(at(['spawn_overrides'])) ? at(['spawn_overrides']) as Obj : {}, all = ['monster', 'creature', 'ambient', 'axolotls', 'underground_water_creature', 'water_creature', 'water_ambient', 'misc'], entries = Object.keys(o), left = all.filter((k) => !(k in o)), add = h('select', { 'aria-label': 'Category', onchange: () => { if (add.value) F.put(['spawn_overrides', add.value], { bounding_box: 'piece', spawns: [] }); } }, h('option', { value: '' }, '+ ' + tr('dimension.add')), ...left.map((k) => h('option', { value: k }, title(k))));
  return [...entries.map((k) => {
    const p: Path = ['spawn_overrides', k], v = o[k], list = isObj(v) ? listOf(v.spawns) : [];
    return h('div', { class: 'list-row', tabIndex: 0, 'data-field': key(p), onkeydown: (e: KeyboardEvent) => { if (isDelete(e) && e.target === e.currentTarget) { e.preventDefault(); F.put(p, undefined); } } }, h('div', { class: 'list-head' }, h('strong', { class: 'grow' }, title(k)), F.choice([...p, 'bounding_box'], String((v as Obj)?.bounding_box ?? 'piece'), ['piece', 'full'], (x) => F.put([...p, 'bounding_box'], x, false), 'Bounding Box'), button('icon danger', tr('biome.remove'), () => F.put(p, undefined), '✕')),
      list.length ? F.weighted([...p, 'spawns'], (q) => [h('div', { class: 'mob' }, combo(String((at(q) as Obj)?.type ?? ''), () => options('entity_type'), { 'aria-label': 'Mob', 'data-path': key([...q, 'type']), onvalue: (t, done) => { if (done && t.trim()) F.put([...q, 'type'], t.trim(), false); } }), groupOf(q))], () => ({ type: 'minecraft:zombie' }), 'weight', []) : h('div', { class: 'row-of' }, h('small', { class: 'hint grow' }, tr('structure.noSpawns')), h('button', { type: 'button', class: 'add-value', onclick: () => F.put([...p, 'spawns'], [mob()]) }, '+ Mob')));
  }), ...(left.length ? [add] : [])];
}
const mob = (): Obj => ({ type: 'minecraft:zombie', weight: 1, ...(shell.engine.data.atLeast('26.3') ? { count: { min_inclusive: 1, max_inclusive: 2 } } : { minCount: 1, maxCount: 2 }) });
/** How many of a mob come at once, however that is written. */
function groupOf(p: Path): HTMLElement | undefined {
  const o = at(p);
  if (!isObj(o)) return undefined;
  const c = isObj(o.count) ? o.count : undefined, now = (): [number, number] => { const v = at(p) as Obj, x = isObj(v.count) ? v.count : undefined; return x ? [num(x.min_inclusive) ?? num(x.min) ?? 1, num(x.max_inclusive) ?? num(x.max) ?? 1] : typeof v.count === 'number' ? [v.count, v.count] : [num(v.minCount) ?? 1, num(v.maxCount) ?? 1]; }, [a, b] = now(), f = h('input', { type: 'text', class: 'group-field', value: a === b ? String(a) : `${a}-${b}`, 'aria-label': 'Group', title: 'Group', 'data-path': key([...p, 'count']) });
  f.oninput = () => { const m = /^(\d+)(?:\s*[-~]\s*(\d+))?$/.exec(f.value.trim()), low = Number(m?.[1]), high = Number(m?.[2] ?? m?.[1]), ok = !!m && low >= 1 && high >= low; f.classList.toggle('invalid', !ok); if (!ok) return; const v = at(p) as Obj; F.put(p, 'count' in v ? { ...v, count: c || low !== high ? { ...(c ?? {}), min_inclusive: low, max_inclusive: high } : low } : { ...v, minCount: low, maxCount: high }, false, key(p)); };
  return f;
}

function setPanel(): HTMLElement[] {
  const p: Path = ['placement'], s = read(at(p)), k = s.kind, all = fieldsNow(p), field = (n: string) => all.find((f) => f.key === n), zone = at([...p, 'exclusion_zone']);
  const list = card('Structures', F.weighted(['structures'], (q) => { const v = at([...q, 'structure']); return [h('div', { class: 'set-entry' }, h('div', { class: 'grow' }, combo(typeof v === 'string' ? v : '', () => options('worldgen/structure'), { 'aria-label': 'Structure', 'data-path': key([...q, 'structure']), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at([...q, 'structure'])) F.put([...q, 'structure'], id, false, key(q)); if (id && done) setTimeout(redraw); } })), typeof v === 'string' ? opener('structures', v) : undefined)]; }, () => ({ structure: ids('worldgen/structure').find((x) => !entriesOf(shell.draft).some((e) => e.id === x)) ?? 'minecraft:village_plains' }), 'weight', []));
  const type = segments('Placement Type', [['random_spread', 'Random Spread'], ['concentric_rings', 'Concentric Rings']], k, (to) => { const old = at(p) as Obj | undefined, salt = old?.salt ?? 0; F.put(p, to === 'random_spread' ? { type: 'minecraft:random_spread', salt, spacing: 34, separation: 8 } : { type: 'minecraft:concentric_rings', salt, distance: 32, spread: 3, count: 128, preferred_biomes: '#minecraft:stronghold_biased_to' }); fitted = ''; });
  const placement = card('Placement', type, ...(k === 'random_spread' ? [
    segments('Spread Type', [['linear', 'Linear'], ['triangular', 'Triangular']], s.triangular ? 'triangular' : 'linear', (v) => F.put([...p, 'spread_type'], v === 'linear' ? undefined : v)),
    amount('Spacing', [...p, 'spacing'], [1, 100], 'chunks'), amount('Separation', [...p, 'separation'], [0, 100], 'chunks'), ...(s.separation >= s.spacing ? [h('p', { class: 'hint warn' }, tr('structure.separation'))] : [])] : k === 'concentric_rings' ? [
    amount('Distance', [...p, 'distance'], [0, 128], 'chunks'), amount('Spread', [...p, 'spread'], [1, 32]), amount('Count', [...p, 'count'], [1, 256]), field('preferred_biomes') && biomes('Preferred Biomes', [...p, 'preferred_biomes'])] : [h('p', { class: 'hint' }, String((at(p) as Obj)?.type ?? ''))]));
  const method = field('frequency_reduction_method'), saltPath = [...p, 'salt'], salt = h('input', { type: 'text', inputMode: 'numeric', value: String(at(saltPath) ?? ''), 'aria-label': 'Salt', 'data-path': key(saltPath), oninput: () => { const n = Number(salt.value), ok = /^\d+$/.test(salt.value.trim()) && n < 2 ** 31; salt.classList.toggle('invalid', !ok); if (ok) F.put(saltPath, n, false, key(saltPath)); } });
  const rare = card('Frequency', percent('Frequency', [...p, 'frequency']), method && words('Frequency Reduction Method', [...p, 'frequency_reduction_method'], method, 'default'));
  const more = card('Other', stack('Salt', 'salt', h('div', { class: 'with-tool' }, salt, button('icon shuffle', tr('structure.newSalt'), () => F.put(saltPath, Math.floor(Math.random() * 2 ** 31)), icon('shuffle')))),
    isObj(zone) ? h('div', { class: 'group' }, h('h3', {}, 'Exclusion Zone', h('span', { class: 'grow' }), F.remover([...p, 'exclusion_zone'], 'exclusion_zone')), reference('Other Set', [...p, 'exclusion_zone', 'other_set'], 'sets'), amount('Chunk Count', [...p, 'exclusion_zone', 'chunk_count'], [1, 16], 'chunks')) : h('button', { type: 'button', class: 'add-value', onclick: () => F.put([...p, 'exclusion_zone'], { other_set: 'minecraft:villages', chunk_count: 10 }) }, '+ Exclusion Zone'),
    field('locate_offset') && F.field(field('locate_offset')!, [...p, 'locate_offset']));
  return [list, placement, rare, more];
}

/** Which entry of the pool is shown and has its values open. */
let picked = 0, compact = keep('compact') === '1', folded = true;
const NEW: Record<string, (old: Obj) => Obj> = {
  single: (o) => ({ element_type: 'minecraft:single_pool_element', location: o.location ?? 'minecraft:empty', processors: o.processors ?? 'minecraft:empty', projection: o.projection ?? 'rigid' }), legacy_single: (o) => ({ ...NEW.single(o), element_type: 'minecraft:legacy_single_pool_element' }),
  feature: (o) => ({ element_type: 'minecraft:feature_pool_element', feature: 'minecraft:oak', projection: o.projection ?? 'rigid' }), list: (o) => ({ element_type: 'minecraft:list_pool_element', elements: [o.location ? o : NEW.single({})], projection: o.projection ?? 'rigid' }), empty: () => ({ element_type: 'minecraft:empty_pool_element' }),
};
function elementFields(p: Path): (HTMLElement | undefined)[] {
  const v = at(p), e = isObj(v) ? v : {}, k = kindOf(e), f = fieldsNow(p), field = (n: string) => f.find((x) => x.key === n), kinds = ids('worldgen/structure_pool_element');
  const type = stack('Element Type', 'element_type', F.choice([...p, 'element_type'], full(String(e.element_type ?? '')), kinds, (to) => F.put(p, (NEW[short(to).replace('_pool_element', '')] ?? NEW.single)(e)), 'Element Type')), projection = field('projection') && words('Projection', [...p, 'projection'], field('projection')!), corner = field('corner_constraint') && F.field(field('corner_constraint')!, [...p, 'corner_constraint']);
  const where = [...p, 'location'], processors = [...p, 'processors'], list = at(processors);
  if (k === 'empty') return [type];
  if (k === 'list') return [type, projection, h('div', { class: 'group' }, h('h3', {}, 'Elements'), ...rows([...p, 'elements'], (q) => elementFields(q), () => NEW.single({}))), corner];
  if (k === 'feature') return [type, F.reference([...p, 'feature'], true, 'Feature'), projection, corner];
  return [type, stack('Location', 'location', combo(String(at(where) ?? ''), () => options('structure'), { 'aria-label': 'Location', 'data-path': key(where), onvalue: (t, done) => { const id = t.trim(); if (id && id !== at(where)) F.put(where, id, false, key(where)); if (id && done) setTimeout(redraw); } })),
    typeof list === 'string' ? reference('Processors', processors, 'processors', button('icon', tr('structure.inline'), () => F.put(processors, { processors: clone(listFrom(library.processors(full(list)))) }), icon('open'))) : h('div', { class: 'group' }, h('h3', {}, 'Processors', h('span', { class: 'grow' }), button('icon', tr('feature.useId'), () => F.put(processors, 'minecraft:empty'), icon('trash'))), ...processorRows(Array.isArray(list) ? processors : [...processors, 'processors'])),
    projection, field('override_liquid_settings') && words('Override Liquid Settings', [...p, 'override_liquid_settings'], field('override_liquid_settings')!, '-'), corner];
}
function poolPanel(): HTMLElement[] {
  const n = listOf(at(['elements'])).length;
  picked = Math.max(0, Math.min(n - 1, picked));
  const name = (i: number) => { const v = at(['elements', i, 'element']); return isObj(v) ? nameOf(v) : '?'; };
  const list = F.weighted(['elements'], (p) => {
    const i = p[1] as number, is = i === picked && !folded;
    return [h('button', { type: 'button', class: 'element-name', 'aria-expanded': String(is), 'data-element': String(i), title: name(i), onclick: () => { if (picked === i) folded = !folded; else { picked = i; folded = true; fitted = ''; } redraw(); } }, icon('chevron'), F.following(h('strong', {}), (el) => { el.textContent = name(i).split('/').at(-1)!; }), h('small', {}, [title(kindOf(at(p))), name(i).split('/').slice(0, -1).join('/')].filter(Boolean).join(' · ')))];
  }, () => NEW.single({}), 'weight', ['element']);
  // The values of the one that is chosen, right below it.
  const row = list.children[picked];
  if (n && row) row.classList.add('chosen');
  if (n && row && !folded) { row.append(h('div', { class: 'element-values' }, ...elementFields(['elements', picked, 'element']))); }
  // One line for each, without the bars.
  const elements = card('Elements', list), small = button('icon compact-mode', tr('biome.compact'), () => { compact = !compact; keep('compact', compact ? '1' : '0'); redraw(); }, icon('compact'));
  small.setAttribute('aria-pressed', String(compact));
  elements.classList.toggle('compact', compact);
  elements.firstElementChild!.append(h('span', { class: 'grow' }), small);
  return [elements, card('Fallback', reference('Fallback Pool', ['fallback'], 'pools'))];
}

const FRESH: Record<string, () => Obj> = {
  rule: () => ({ rules: [{ input_predicate: { predicate_type: 'minecraft:random_block_match', block: 'minecraft:cobblestone', probability: 0.5 }, location_predicate: { predicate_type: 'minecraft:always_true' }, output_state: stateNamed('minecraft:mossy_cobblestone') }] }), block_rot: () => ({ integrity: 0.9 }), block_ignore: () => ({ blocks: [stateNamed('minecraft:air')] }), block_age: () => ({ mossiness: 0.2 }), gravity: () => ({ heightmap: 'WORLD_SURFACE_WG', offset: -1 }), protected_blocks: () => ({ value: '#minecraft:features_cannot_replace' }),
  capped: () => ({ delegate: { processor_type: 'minecraft:rule', ...FRESH.rule() }, limit: 5 }),
};
/** A block as this version writes it. */
const stateNamed = (id: string): Val => (shell.engine.data.atLeast('26.4') ? id : shell.engine.data.atLeast('26.3') ? { id } : { Name: id });
const processorType = (p: Path) => F.choice([...p, 'processor_type'], full(String((at(p) as Obj)?.processor_type ?? '')), ids('worldgen/structure_processor'), (k) => F.put(p, { processor_type: k, ...(FRESH[short(k)]?.() ?? {}) }), 'Processor Type');
function processorFields(p: Path): (HTMLElement | undefined)[] {
  const kind = processorOf(at(p)), f = fieldsNow(p).filter((x) => x.key !== 'processor_type');
  const tip = named('structure.processor.', kind, ''), about = tip ? h('small', { class: 'hint' }, tip) : undefined;
  if (kind === 'rule') return [about, ...rows([...p, 'rules'], (q) => { const s = fieldsNow(q), one = (k: string, name: string) => { const x = s.find((y) => y.key === k); return x && F.field(x, [...q, k], name); }; return [F.condition('Input', [...q, 'input_predicate'], 'rule'), F.condition('Location', [...q, 'location_predicate'], 'rule'), one('position_predicate', 'Position'), h('div', { class: 'provider field-of' }, h('span', {}, 'Output'), F.state([...q, 'output_state'], F.refAt([...q, 'output_state']))), one('block_entity_modifier', 'Block Entity Modifier')]; }, () => (FRESH.rule().rules as Val[])[0])];
  if (kind === 'capped') return [about, ...f.filter((x) => x.key === 'limit').map((x) => F.field(x, [...p, x.key])), h('div', { class: 'group' }, h('h3', {}, 'Delegate'), processorType([...p, 'delegate']), ...processorFields([...p, 'delegate']))];
  if (kind === 'block_rot') return [about, percent('Integrity', [...p, 'integrity']), ...f.filter((x) => x.key !== 'integrity').map((x) => F.field(x, [...p, x.key]))];
  if (kind === 'block_age') return [about, percent('Mossiness', [...p, 'mossiness'])];
  return [about, ...f.map((x) => F.field(x, [...p, x.key]))];
}
const processorRows = (path: Path) => rows(path, processorFields, () => ({ processor_type: 'minecraft:rule', ...FRESH.rule() }), (p) => [h('div', { class: 'grow' }, processorType(p))]);
const processorPanel = () => [card('Processors', ...processorRows(['processors']))];

// ---- the picture -------------------------------------------------------------------------------------------

type Mode = 'space' | 'plan' | 'jigsaw' | 'stats' | 'map';
let mode = (keep('mode') ?? 'space') as Mode, seed = keep('seed') ?? '0', boxes = keep('boxes') !== 'off', depth: number | undefined, treated = true, joints = false, halved = false, sample = '', chosen: number | undefined, fitted = '', near: Spot | undefined;
const canvas = h('canvas', { class: 'noise-canvas space', tabIndex: 0, 'aria-label': 'Structure Preview' }), flat = h('canvas', { class: 'noise-canvas plan', tabIndex: 0, 'aria-label': 'Map' }), tree = h('div', { class: 'joint-tree' }), stats = h('div', { class: 'stats' }), empty = h('p', { class: 'hint nothing' }), modes = h('div', { class: 'noise-modes', role: 'tablist' }), over = h('button', { type: 'button', class: 'box-toggle', onclick: () => { boxes = !boxes; keep('boxes', boxes ? 'on' : 'off'); look(); } }), tip = h('div', { class: 'map-tip', hidden: true }), legend = h('div', { class: 'map-legend' }), tools = h('div', { class: 'noise-tools' }), facts = h('div', { class: 'facts big' }), heading = h('h2', {}), trouble = h('p', { class: 'hint warn' }), right = h('section', { class: 'noise-view' });
const view = new ModelView(canvas, shelf), looked = new Set<string>();
/** Asks for the models of blocks, each only once. */
function lookFor(blocks: Iterable<Block>) {
  const list = new Map<string, Block>(), seen = new Set<Block>();
  for (const b of blocks) { if (seen.has(b)) continue; seen.add(b); const k = lookKey(b); if (!isAir(b) && !looked.has(k)) { looked.add(k); list.set(k, b); } }
  const all = [...list.values()];
  for (let i = 0; i < all.length; i += 400) shell.send({ type: 'looks', version: shell.version, blocks: all.slice(i, i + 400), known: [...shelf.textures()] });
}
const seedNow = () => worldSeed(seed);
/** The piece colors, by how far they are from the first. */
const DEEP = ['#ffd166', '#5fb8d6', '#7bd389', '#f28f6b', '#bd8fe0', '#e06b9a', '#9ad0c2', '#c9b458'], colorAt = (n: number) => DEEP[n % DEEP.length], toneOf = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
/** Where a list of processors is used in the game, for there to be something to try it on. */
function samples(): string[] {
  const used = new Set<string>(), id = shell.id, same = presetNames(game.processors, shell.version).filter((n) => JSON.stringify(preset(game.processors, n, shell.version)) === JSON.stringify(shell.draft)), like = new Set([id, ...same.map((n) => 'minecraft:' + n)]);
  for (const all of [...files.pools.values()].filter(isObj).concat(presetNames(game.pools, shell.version).map((n) => preset(game.pools, n, shell.version)!))) for (const x of listOf((all as Obj).elements)) if (isObj(x)) for (const e of elementsOf(x.element)) if (typeof e.processors === 'string' && like.has(full(e.processors)) && typeof e.location === 'string') used.add(full(e.location));
  return [...used].sort();
}
const sampleNow = () => sample || samples().find((x) => /house|center|corner|room/.test(x.split('/').at(-1)!)) || samples()[0] || 'minecraft:village/plains/houses/plains_small_house_1';
interface Now { made: Made; shown: Shown; way: string; name: string; max: number }
let last: { by: string; is: Now } | undefined, above: { of: Shown; rev: number; is?: Above } | undefined;
/** What is shown as it is now: a structure, an entry of a pool, or what processors are tried on. */
function now(): Now {
  const k = kind(), by = JSON.stringify([shell.draft, shell.version, seed, changes, k === 'pools' ? picked : 0, k === 'processors' ? sampleNow() : '', depth, treated, joints]);
  if (last?.by === by) return last.is;
  lost.clear();
  const s = seedNow(), n = Number(BigInt.asIntN(31, s)), spot: Place = [n % 400, 0, (n >> 9) % 400];
  let made: Made, name = shell.id;
  if (k === 'pools') { const e = at(['elements', picked, 'element']); made = alone(isObj(e) ? e : {}, library); name = isObj(e) ? nameOf(e) : ''; } else if (k === 'processors') { name = sampleNow(); made = alone({ element_type: 'minecraft:single_pool_element', location: name, projection: 'rigid' }, library); } else made = assemble(shell.draft, library, s);
  // Chance is by the place of each block: another seed is another place.
  const alone1 = k === 'pools' || k === 'processors';
  if (alone1) made.pieces.forEach((p) => { p.at = [spot[0], 0, spot[2]]; p.box = { x0: p.box.x0 + spot[0], y0: p.box.y0, z0: p.box.z0 + spot[2], x1: p.box.x1 + spot[0], y1: p.box.y1, z1: p.box.z1 + spot[2] }; });
  const max = made.pieces.reduce((a, p) => Math.max(a, p.depth), 0), shown = made.missing.size ? { blocks: new Map<number, Block>(), counts: [] } : blocksOf(made, library, { depth, raw: !treated, keep: joints, seed: n, ...(k === 'processors' && treated ? { processors: listFrom(shell.draft) } : {}) });
  const is = { made, shown, way: k, name, max };
  // What is not there yet is not kept: it comes soon.
  last = { by, is };
  return is;
}
const canOf = (): Record<Mode, boolean> => { const k = kind(), d = shell.draft, jig = isJigsaw(d); return k === 'sets' ? { map: true, space: false, plan: false, jigsaw: false, stats: false } : k === 'structures' ? { map: false, space: true, plan: true, jigsaw: jig, stats: jig } : k === 'pools' ? { map: false, space: true, plan: true, jigsaw: true, stats: false } : { map: false, space: true, plan: false, jigsaw: false, stats: true }; };
const modeNow = (): Mode => { const can = canOf(); return can[mode] ? mode : (Object.keys(can) as Mode[]).filter((m) => can[m]).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0]; }, ORDER: Mode[] = ['map', 'space', 'plan', 'jigsaw', 'stats'];
const plan = new Board(flat, (v) => {
  if (kind() === 'sets') { const s = read(at(['placement'])), all = entriesOf(shell.draft); spotsNow = spotsIn(v.x0, v.z0, v.x1, v.z1); drawSpread(v, s, spotsNow, all.length, near); return; }
  const n = now();
  if (above?.of !== n.shown || above.rev !== shelf.rev) above = { of: n.shown, rev: shelf.rev, is: aboveOf(n.shown.blocks, (b) => shelf.color(b)) };
  drawAbove(v, { above: above.is, pieces: n.made.pieces.filter((p) => depth === undefined || p.depth <= depth), limits: boxes ? n.made.limits : undefined, boxes, chosen, grass: n.made.ground, color: (p) => colorAt(p.depth) });
}, () => showTools(), (p, click) => (kind() === 'sets' ? hoverMap(p) : hoverPlan(p, click)), [16, 1e6]);
let spotsNow: Spot[] = [];
function spotsIn(x0: number, z0: number, x1: number, z1: number): Spot[] {
  const s = read(at(['placement'])), all = entriesOf(shell.draft), other = s.zone && fileOf('sets', s.zone.set), chunk = (v: number) => Math.floor(v / 16);
  if (s.kind === 'concentric_rings') return spots(s, all.map((e) => e.weight), seedNow(), [-1e9, -1e9], [1e9, 1e9]);
  // From far away they are not to be told apart, and would be too many.
  if (s.kind === 'random_spread' && ((x1 - x0) * (z1 - z0)) / (s.spacing * 16) ** 2 > 40000) return [];
  return spots(s, all.map((e) => e.weight), seedNow(), [chunk(x0) - 1, chunk(z0) - 1], [chunk(x1) + 1, chunk(z1) + 1], isObj(other) ? read(other.placement as Val) : undefined);
}
function showTip(p: { px: number; py: number } | undefined, ...lines: string[]) { tip.hidden = !p || !lines.length; if (!p || !lines.length) return; tip.replaceChildren(...lines.map((x, i) => h(i ? 'small' : 'strong', {}, x))); tip.style.left = `${Math.min(p.px + 14, flat.clientWidth - 190)}px`; tip.style.top = `${Math.min(p.py + 14, flat.clientHeight - 60)}px`; }
function hoverMap(p: { x: number; z: number; px: number; py: number } | undefined) {
  const far = p ? Math.max(8, 14 * (plan.size / Math.max(1, flat.clientHeight))) : 0, found = p ? spotsNow.map((s) => ({ s, d: Math.hypot(s.x * 16 + 8 - p.x, s.z * 16 + 8 - p.z) })).filter((x) => x.d <= far).sort((a, b) => a.d - b.d)[0]?.s : undefined, all = entriesOf(shell.draft);
  if (found !== near) { near = found; plan.draw(); }
  if (found) showTip(p, all[found.which] ? short(all[found.which].id) : '', `X ${found.x * 16}  Z ${found.z * 16}`, tr('structure.away', Math.round(Math.hypot(found.x * 16, found.z * 16)).toLocaleString('en-US'))); else showTip(undefined);
}
function hoverPlan(p: { x: number; z: number; px: number; py: number } | undefined, click: boolean) {
  const { made } = now(), at = p ? made.pieces.map((q, i) => ({ q, i })).filter(({ q }) => (depth === undefined || q.depth <= depth) && p.x >= q.box.x0 && p.x < q.box.x1 + 1 && p.z >= q.box.z0 && p.z < q.box.z1 + 1).sort((a, b) => (a.q.box.x1 - a.q.box.x0) * (a.q.box.z1 - a.q.box.z0) - (b.q.box.x1 - b.q.box.x0) * (b.q.box.z1 - b.q.box.z0))[0] : undefined;
  if (click) { chosen = chosen === at?.i ? undefined : at?.i; look(); }
  if (at) showTip(p, nameOf(at.q.element), `Depth ${at.q.depth}`); else showTip(undefined);
}
/** The pools that other names stand for. */
function* targetsIn(v: unknown): Generator<string> { if (Array.isArray(v)) for (const x of v) yield* targetsIn(x); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if ((k === 'target' || k === 'data') && typeof x === 'string') yield full(x); else yield* targetsIn(x); }
/** The least and the most of what is there. */
const spanOf = (n: Now) => { const b = boundsOf(n.shown.blocks); return b && { size: b.high.map((v, i) => v - b.low[i] + 1), low: b.low, high: b.high }; };
function look() {
  const k = kind(), m = modeNow(), can = canOf(), body = document.getElementById('body')!;
  modes.replaceChildren(...(k === 'sets' ? [] : ORDER.filter((x) => can[x]).map((x) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(x === m), 'data-mode': x, onclick: () => { mode = x; keep('mode', x); look(); showTools(); } }, { space: '3D', plan: tr('structure.mode.plan'), jigsaw: 'Jigsaw', stats: tr('feature.mode.stats'), map: '' }[x]))));
  modes.hidden = k === 'sets';
  heading.replaceChildren(k === 'sets' ? 'Structure Distribution Preview' : k === 'structures' ? 'Structure Preview' : k === 'pools' ? 'Template Preview' : 'Processor Preview', ...(k === 'sets' ? [h('small', { class: 'heading-note' }, title(read(at(['placement'])).kind || 'unknown'))] : []));
  canvas.hidden = m !== 'space'; flat.hidden = m !== 'plan' && m !== 'map'; tree.hidden = m !== 'jigsaw'; stats.hidden = m !== 'stats'; legend.hidden = m !== 'map'; over.hidden = !(m === 'space' || m === 'plan') || k === 'processors';
  over.textContent = `Bounding Box: ${boxes ? 'ON' : 'OFF'}`;
  over.setAttribute('aria-pressed', String(boxes));
  empty.textContent = '';
  body.classList.toggle('sets', k === 'sets');
  if (flat.hidden) showTip(undefined);
  if (k === 'sets') { trouble.textContent = ''; showMap(); return; }
  if (k === 'structures' && byGame(shell.draft)) { showLinked(); empty.textContent = tr('structure.byGame'); view.show({ blocks: new Map() , bare: true }, true); view.frame([]); tree.replaceChildren(); facts.replaceChildren(); trouble.textContent = ''; plan.draw(); return; }
  if (k === 'structures') for (const id of targetsIn(shell.draft.pool_aliases)) need('pools', id);
  const n = now(), waiting = n.made.missing.size > 0;
  trouble.textContent = waiting ? '' : troubles();
  if (waiting) { empty.textContent = tr('structure.loading'); return; }
  if (k === 'structures') showLinked(n.made);
  lookFor(n.shown.blocks.values());
  const by = `${k} ${k === 'pools' ? picked : ''} ${k === 'processors' ? n.name : ''} ${typeOf(shell.draft)}`, fresh = by !== fitted;
  if (m === 'space') {
    view.close = n.made.pieces.length > 1 ? 0.7 : 1;
    const base = n.made.ground && n.shown.blocks.size ? groundOf(n.shown.blocks, n.made.pieces) : undefined, seen = n.made.pieces.map((p, i) => ({ p, i })).filter(({ p }) => depth === undefined || p.depth <= depth);
    if (base) lookFor(base.slice(0, 1).map(([, b]) => b).concat({ id: 'minecraft:dirt' }));
    if (shownBlocks !== n.shown.blocks || fresh) { shownBlocks = n.shown.blocks; view.show({ blocks: halved ? half(n.shown.blocks) : n.shown.blocks, ...(base ? { base: halved ? base.filter(([p]) => p[2] <= middleOf(n.shown.blocks)) : base } : {}) }, fresh); }
    const room = (b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }) => ({ low: [b.x0, b.y0, b.z0] as Place, high: [b.x1 + 1, b.y1 + 1, b.z1 + 1] as Place });
    view.frame(k === 'processors' ? [] : [...(boxes ? seen.map(({ p }) => ({ ...room(p.box), color: toneOf(colorAt(p.depth)), soft: true })) : []), ...(boxes && seen.length > 1 ? [{ ...room(seen.map(({ p }) => p.box).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), z1: Math.max(a.z1, b.z1) }))), color: toneOf('#5fb8d6') }] : []), ...(chosen !== undefined && n.made.pieces[chosen] ? [{ ...room(n.made.pieces[chosen].box), color: [1, 1, 1] as [number, number, number] }] : [])]);
    if (fresh) view.turn.pitch = 0.5;
  }
  if (m === 'plan') { if (fresh || planFor !== by) { planFor = by; fitPlan(); } plan.draw(); }
  if (fresh) { fitted = by; showTools(); }
  if (m === 'jigsaw') showJoints(n);
  if (m === 'stats') showStats();
  if (!n.shown.blocks.size) empty.textContent = m === 'space' && !n.made.pieces.length ? tr('structure.nothing') : '';
  showFacts(n);
}
let shownBlocks: ReadonlyMap<number, Block> | undefined, planFor = '';
const middleOf = (blocks: ReadonlyMap<number, Block>) => { const b = boundsOf(blocks); return b ? Math.floor((b.low[2] + b.high[2]) / 2) : 0; }, half = (blocks: ReadonlyMap<number, Block>) => { const mid = middleOf(blocks); return new Map([...blocks].filter(([k]) => placeOf(k)[2] <= mid)); };
function troubles(): string {
  const all = [...lost], none = all.filter((x) => x.startsWith('minecraft:'));
  if (none.length && !installed) return tr('structure.notInstalled');
  return all.length ? tr('structure.lost', all.slice(0, 3).join(', ') + (all.length > 3 ? ` +${all.length - 3}` : '')) : '';
}
function fitPlan() { const n = now(), b = spanOf(n); if (kind() === 'sets') { const s = read(at(['placement'])); plan.x = plan.z = 0; plan.size = s.kind === 'concentric_rings' ? Math.max(200, ringAt(s, Math.min(2, Math.max(0, ...rings(s, 0n).map((p) => p.ring ?? 0))))[2] * 16 * 2.15) : (s.spacing * 16 * 4.2) / Math.sqrt(Math.max(0.1, Math.min(1, s.frequency))); return; } if (!b) return; plan.x = Math.round((b.low[0] + b.high[0]) / 2); plan.z = Math.round((b.low[2] + b.high[2]) / 2); plan.size = Math.max(16, b.size[2] * 1.25, (b.size[0] * 1.25 * flat.clientHeight) / Math.max(1, flat.clientWidth)); }
const fact = (name: string, value: string, note = '') => h('div', {}, h('small', {}, name), h('strong', {}, value), note ? h('small', { class: 'note' }, note) : undefined);
function showFacts(n: Now) {
  const b = spanOf(n), k = kind();
  let all = 0;
  for (const x of n.shown.blocks.values()) if (!isAir(x)) all++;
  facts.replaceChildren(...(k === 'structures' ? [fact('Pieces', n.made.pieces.filter((p) => depth === undefined || p.depth <= depth).length.toLocaleString('en-US')), fact('Depth', String(n.max))] : k === 'pools' ? [fact('Jigsaw Blocks', String(templateNow()?.jigsaws.length ?? 0))] : [fact(tr('structure.changed'), changedNow().reduce((a, x) => a + x.n, 0).toLocaleString('en-US'))]), fact('Blocks', all.toLocaleString('en-US')), ...(b ? [fact('Size', b.size.join(' × '))] : []));
}
const templateNow = () => { const e = at(['elements', picked, 'element']); return isObj(e) && typeof e.location === 'string' ? templates.get(full(e.location)) ?? undefined : undefined; };
/** What the processors make of which blocks, and how many. */
function changedNow(): { from: Block; to?: Block; n: number }[] {
  const n = now(), t = templates.get(full(sampleNow()));
  if (!t || n.made.missing.size) return [];
  const before = blocksOf(n.made, library, { raw: true }).blocks, after = blocksOf(n.made, library, { processors: listFrom(shell.draft) }).blocks, by = new Map<string, { from: Block; to?: Block; n: number }>();
  for (const [k, a] of before) { const b = after.get(k); if (isAir(a) || (b && b.id === a.id)) continue; const name = `${a.id} ${b?.id ?? ''}`, o = by.get(name); if (o) o.n++; else by.set(name, { from: { id: a.id }, ...(b && !isAir(b) ? { to: { id: b.id } } : {}), n: 1 }); }
  return [...by.values()].sort((a, b) => b.n - a.n);
}
function showStats() {
  const pic = (b: Block) => F.picture(() => b);
  if (kind() === 'processors') {
    const all = changedNow(), most = all[0]?.n ?? 1;
    lookFor(all.flatMap((x) => [x.from, ...(x.to ? [x.to] : [])]));
    stats.replaceChildren(...(all.length ? [h('div', { class: 'stat change head' }, h('span', {}, tr('structure.before')), h('span', {}, tr('structure.after')), h('span', {}, tr('structure.many')))] : [h('p', { class: 'hint' }, tr('structure.unchanged'))]), ...all.slice(0, 80).map((x) => h('div', { class: 'stat change' }, h('span', { class: 'stat-name' }, pic(x.from), title(x.from.id)), h('span', { class: 'stat-name' }, ...(x.to ? [pic(x.to), title(x.to.id)] : ['∅'])), h('span', {}, x.n.toLocaleString('en-US')), Object.assign(h('i', { class: 'stat-bar' }), { style: `width: ${(x.n / most) * 100}%` }))));
    return;
  }
  const by = JSON.stringify([shell.draft, shell.version, changes]);
  if (by === counted && stats.childElementCount) return;
  clearTimeout(counting);
  counting = setTimeout(() => {
    counted = by;
    const s = statsOf(shell.draft, library, 1, 400);
    if (!s) { counted = ''; stats.replaceChildren(h('p', { class: 'hint' }, tr('structure.loading'))); return; }
    const most = Math.max(...s.each.map((x) => x.mean), 0.01);
    stats.replaceChildren(h('p', { class: 'hint' }, tr('feature.runs', s.runs)), h('div', { class: 'facts big' }, fact('Pieces', `⌀ ${round(s.pieces[1])}`, `${s.pieces[0]} ~ ${s.pieces[2]}`), fact('Depth', `≤ ${s.depth}`), fact('Size', s.size.map((v) => v.toFixed(0)).join(' × '))), h('div', { class: 'stat head' }, h('span', {}, 'Piece'), h('span', {}, '⌀'), h('span', {}, tr('structure.share'))), ...s.each.slice(0, 200).map((x) => h('div', { class: 'stat', title: x.pool }, h('span', { class: 'stat-name' }, x.name), h('span', {}, round(x.mean)), h('span', {}, `${(x.share * 100).toFixed(0)}%`), Object.assign(h('i', { class: 'stat-bar' }), { style: `width: ${(x.mean / most) * 100}%` }))));
  }, stats.childElementCount ? 150 : 0);
}
let counting: ReturnType<typeof setTimeout> | undefined, counted = '';
/** The pieces below the one they are joined to; for an entry of a pool, its jigsaw blocks. */
const closed = new Set<number>();
let treeOf: Made | undefined;
function showJoints(n: Now) {
  if (kind() === 'pools') {
    const all = templateNow()?.jigsaws ?? [];
    tree.replaceChildren(...(all.length ? all.map((j) => h('div', { class: 'joint' }, h('div', { class: 'joint-head' }, h('strong', { class: 'grow' }, short(j.name)), h('span', { class: 'capsule' }, j.orientation), h('span', { class: 'capsule' }, j.joint)), h('dl', {}, h('dt', {}, 'Target'), h('dd', {}, short(j.target)), h('dt', {}, 'Pool'), h('dd', {}, short(j.pool), j.pool !== shell.id ? opener('pools', j.pool, true) : undefined), h('dt', {}, 'Final State'), h('dd', {}, short(j.final.id)), h('dt', {}, 'Priority'), h('dd', {}, `${j.select} / ${j.place}`)))) : [h('p', { class: 'hint' }, tr('structure.noJoints'))]));
    return;
  }
  if (treeOf === n.made) { mark(); return; }
  treeOf = n.made;
  const under = new Map<number, number[]>(), { pieces } = n.made;
  pieces.forEach((p, i) => { if (p.from !== undefined) under.set(p.from, [...(under.get(p.from) ?? []), i]); });
  const row = (i: number): HTMLElement => {
    const p = pieces[i], kids = under.get(i) ?? [], inner = h('div', { class: 'tree-inner', hidden: closed.has(i) }), dot = Object.assign(h('i', { class: 'dot' }), { style: `background: ${colorAt(p.depth)}` });
    const fold = kids.length ? button('icon fold', String(kids.length), () => { inner.hidden = !inner.hidden; if (inner.hidden) closed.add(i); else closed.delete(i); fold!.classList.toggle('shut', inner.hidden); }, icon('chevron')) : undefined;
    if (closed.has(i)) fold?.classList.add('shut');
    inner.append(...kids.map(row));
    return h('div', { class: 'tree-node' }, h('div', { class: 'tree-row' }, fold ?? h('span', { class: 'fold' }), h('button', { type: 'button', class: 'tree-name', 'data-piece': String(i), title: p.pool, onclick: () => { chosen = chosen === i ? undefined : i; mark(); view.draw(); } }, dot, h('span', {}, nameOf(p.element)), kids.length ? h('small', {}, `+${kids.length}`) : undefined), p.pool ? h('small', { class: 'tree-pool' }, short(p.pool)) : undefined, p.pool ? opener('pools', p.pool, p.pool !== full(String(shell.draft.start_pool ?? '')) && !canAlias(), true) : undefined), inner);
  };
  tree.replaceChildren(...(pieces.length ? [row(0)] : [h('p', { class: 'hint' }, tr('structure.nothing'))]));
  mark();
}
const mark = () => { for (const x of tree.querySelectorAll<HTMLElement>('[data-piece]')) x.classList.toggle('chosen', Number(x.dataset.piece) === chosen); };

/** The map of a set, with what it says in numbers. */
function showMap() {
  const s = read(at(['placement'])), all = entriesOf(shell.draft), d = density(s), by = `${s.kind} ${shell.id}`;
  if (fitted !== by) { fitted = by; fitPlan(); showTools(); }
  plan.draw();
  const mark = (color: string, text: string) => h('span', {}, Object.assign(h('i', { class: 'dot' }), { style: `background: ${color}` }), text);
  legend.replaceChildren(...(all.length > 1 ? all.map((e, i) => mark(spotColor(s, i, all.length), short(e.id))) : [mark(spotColor(s, 0, 1), tr('structure.spot'))]), ...(s.kind === 'random_spread' ? [mark('#4a90c9', tr('structure.room'))] : s.kind === 'concentric_rings' ? [mark('#5480a6', tr('structure.ring'))] : []));
  const n = (v: number) => (v >= 100 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v >= 1 ? v.toFixed(2) : v.toPrecision(3));
  if (s.kind === 'random_spread' && d) facts.replaceChildren(fact(tr('structure.grid'), `${(s.spacing * 16).toLocaleString('en-US')} m`, `${s.spacing} chunks`), fact(tr('structure.least'), `${(s.separation * 16).toLocaleString('en-US')} m`, `${s.separation} chunks`), fact(tr('structure.density'), n(d.km), tr('structure.perKm')), fact(tr('structure.density'), n(d.chunks), tr('structure.per64')));
  else if (s.kind === 'concentric_rings') { const list = rings(s, 0n), many = Math.max(-1, ...list.map((p) => p.ring ?? 0)) + 1, [a, , b] = ringAt(s, 0); facts.replaceChildren(fact(tr('structure.count'), s.count.toLocaleString('en-US')), fact(tr('structure.rings'), String(many)), fact(tr('structure.first'), `${Math.round(a * 16).toLocaleString('en-US')} ~ ${Math.round(b * 16).toLocaleString('en-US')} m`)); } else facts.replaceChildren();
}
function showTools() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.type === 'text' && tools.contains(active)) return;
  const m = modeNow(), k = kind(), field = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = field.value; keep('seed', seed); soon(); } }), check = (text: string, is: boolean, change: (v: boolean) => void, tip = '') => { const c = h('input', { type: 'checkbox', checked: is, onchange: () => { change(c.checked); look(); } }); return h('label', { class: 'round-check', title: tip }, c, text); };
  const waiting = k !== 'sets' && !byGame(shell.draft) ? now() : undefined, max = waiting?.max ?? 0, bar = h('input', { type: 'range', min: '0', max: String(max), step: '1', value: String(Math.min(max, depth ?? max)), 'aria-label': 'Depth', oninput: () => { const v = Number(bar.value); depth = v >= max ? undefined : v; spot.textContent = `${v} / ${max}`; soon(); } }), spot = h('span', { class: 'depth-number' }, `${Math.min(max, depth ?? max)} / ${max}`);
  const place = (n: 'x' | 'z') => coordinate(n, tr('noise.middle'), plan[n], () => plan.size, (v) => { plan[n] = v; plan.draw(); });
  tools.replaceChildren(
    ...(m === 'space' || m === 'plan' || m === 'map' ? [h('button', { type: 'button', class: 'secondary', onclick: () => { if (m === 'space') { Object.assign(view.turn, { yaw: 0.72, pitch: 0.5 }); view.fit(); } else { fitPlan(); plan.draw(); showTools(); } } }, tr('noise.fit'))] : []),
    ...(m === 'space' ? [speedField()] : []), ...(m === 'plan' || m === 'map' ? [place('x'), place('z')] : []),
    h('label', { class: 'field-of' }, 'Seed', field), button('icon shuffle', tr('feature.shuffle'), () => { seed = String(Math.floor(Math.random() * 1e6)); keep('seed', seed); chosen = undefined; look(); showTools(); }, icon('shuffle')),
    ...(k === 'sets' ? [h('button', { type: 'button', class: 'secondary', onclick: () => shell.send({ type: 'seeds', structure: entriesOf(shell.draft)[0]?.id, seed }) }, 'Seed ReversER')] : []),
    ...(k === 'structures' && max > 0 && (m === 'space' || m === 'plan') ? [h('label', { class: 'field-of depth-field' }, 'Depth', bar, spot)] : []),
    ...(k === 'processors' ? [h('div', { class: 'field-of sample-field' }, h('span', {}, 'Template'), combo(sampleNow(), () => { const used = samples(); return [...used, ...ids('structure').filter((x) => !used.includes(x))].map((value) => ({ value })); }, { 'aria-label': 'Template', onvalue: (t, done) => { if (done && t.trim() && full(t.trim()) !== sampleNow()) { sample = full(t.trim()); look(); setTimeout(showTools); } } }))] : []),
    ...(m === 'space' ? [check(tr('feature.half'), halved, (v) => { halved = v; shownBlocks = undefined; })] : []), ...(k !== 'sets' && (m === 'space' || m === 'plan') ? [check(tr('structure.treated'), treated, (v) => { treated = v; })] : []), ...(k === 'pools' && m === 'space' ? [check(tr('structure.joints'), joints, (v) => { joints = v; })] : []));
}
let later: ReturnType<typeof setTimeout> | undefined;
const soon = () => { later ??= setTimeout(() => { later = undefined; look(); }, 30); };
function buildView() {
  shell.send({ type: 'settings' });
  window.addEventListener('focus', () => shell.send({ type: 'settings' }));
  right.append(heading, modes, h('div', { class: 'noise-stage' }, canvas, flat, tree, stats, empty, over, tip), legend, trouble, facts, tools);
  new ResizeObserver(() => view.draw()).observe(canvas);
  walk(() => !canvas.hidden, (right, ahead, up, whole) => { if (!canvas.hidden) view.go(right, ahead, up); else if (!flat.hidden) plan.go(right, ahead, whole); }, () => view.stride());
  let hold: { x: number; y: number; turn: Turn } | undefined;
  canvas.onpointerdown = (e) => { if (e.button === 1) return; canvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, turn: { ...view.turn } }; };
  canvas.onpointermove = (e) => {
    if (!hold) return;
    const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    view.look(turned(hold.turn, dx, dy, -1.5, 1.5));
    view.draw();
  };
  canvas.onpointerup = canvas.onpointercancel = () => { hold = undefined; };
  speedWheel(canvas);
}

// ---- the page ----------------------------------------------------------------------------------------------

const picker = presetPicker({ files: () => game[kind()], version: () => shell.version, json: () => shell.draft, choose(json) { fitted = ''; depth = undefined; chosen = undefined; picked = 0; sample = ''; shell.change(json); } }), left = h('section', { class: 'feature-values' }), between: HTMLElement = divider((part) => share(part));
let wide = Number(keep('share'));
function share(to?: number | null) {
  if (to !== undefined) { wide = to ?? 0; keep('share', String(wide)); }
  left.parentElement!.style.setProperty('--left', `${((wide || 0.46) * 100).toFixed(2)}%`);
  between.title = tr('world.divider');
}
const START: Record<Kind, string> = { structures: 'village_plains', sets: 'villages', pools: 'village/plains/town_centers', processors: 'mossify_10_percent' };
function draw(state: Shell, body: HTMLElement) {
  shell = state;
  Object.assign(shell.host, { predicateRoots: ['block', 'rule'], editPredicate: (path: Path, root: 'block' | 'rule') => parts.open(path, `${short(shell.id)} ${label(String(path.at(-1)))}`, 'worldPredicates', root) });
  const scroll = left.scrollTop, active = document.activeElement as HTMLElement | null, focus = active && left.contains(active) ? active.dataset.path ?? active.dataset.field : undefined, k = kind();
  follow = [];
  picker.show();
  parts.tell();
  left.replaceChildren(h('h2', { class: 'feature-title' }, tr('structure.settings', { structures: 'Structure', sets: 'Structure Set', pools: 'Template Pool', processors: 'Processor List' }[k])), ...{ structures: structurePanel, sets: setPanel, pools: poolPanel, processors: processorPanel }[k]());
  body.classList.add('feature', 'structure');
  if (!right.childElementCount) buildView();
  if (left.parentElement !== body) body.replaceChildren(picker.el, left, between, right);
  share();
  look();
  showTools();
  left.scrollTop = scroll;
  if (focus) { const el = left.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"], [data-field="${CSS.escape(focus)}"]`); if (el && el.getAttribute('role') !== 'combobox') el.focus({ preventScroll: true }); }
  lookFor(blocksIn(shell.draft));
  // For a list of processors: the pools of the workspace, which may use it.
  if (k === 'processors') for (const id of ids('worldgen/template_pool')) if (!id.startsWith('minecraft:')) need('pools', id);
}
/** All blocks that are written in the file, for their pictures. */
function* blocksIn(v: unknown): Generator<Block> {
  if (Array.isArray(v)) for (const x of v) yield* blocksIn(x);
  else if (v && typeof v === 'object') { const s = stateOf(v as Val); if (s && ('Name' in v || 'id' in v)) yield s; for (const [k, x] of Object.entries(v)) if (typeof x === 'string') { if (/^(output_state|block)$/.test(k)) yield { id: full(x) }; } else yield* blocksIn(x); }
}

worldPage({
  resource: (s) => FOLDERS[kindIn(s)],
  start(s) { shell = s; const k = kindIn(s); return clone(preset(game[k], START[k], s.version) ?? preset(game[k], presetNames(game[k], s.version)[0], s.version)!) as Obj; },
  // A list of processors may be written without the object around it.
  box: (v) => ({ processors: Array.isArray(v) ? v : [] }),
  inner: (v) => v.processors as Val,
  draw,
  follow(s) { shell = s; parts.tell(); for (const f of follow) f(); picker.show(); lookFor(blocksIn(shell.draft)); soon(); },
  reveal(path) { if (kind() === 'pools' && path[0] === 'elements' && typeof path[1] === 'number') { picked = path[1]; folded = false; } for (let i = 1; i <= path.length; i++) open.add(key(path.slice(0, i))); },
  receive(m, s) {
    shell = s;
    if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); return; }
    if (parts.receive(m)) return;
    if (m.type === 'looks') { void shelf.add(m as unknown as Looks).then(() => { for (const f of follow) f(); view.draw(); if (!flat.hidden) plan.draw(); }); return; }
    if (m.type === 'templates') { installed = m.installed !== false; for (const [id, t] of Object.entries(m.is as Record<string, Template | null>)) { templates.set(id, t); for (const j of t?.jigsaws ?? []) if (kind() === 'structures') need('pools', j.pool); } changes++; soon(); return; }
    if (m.type === 'blockTags') { for (const [id, l] of Object.entries(m.is as Record<string, string[]>)) tags.set(id, new Set(l)); changes++; soon(); return; }
    if (m.type === 'stale') { const k = m.kind as string; if (k !== 'templates' && !(k in files)) return; asked.delete(`${k} ${m.id}`); need(k as Kind, String(m.id)); return; }
    if (m.type === 'copied') {
      const replace = (v: Val): Val => (typeof v === 'string' ? (full(v) === m.from ? m.to : v) : Array.isArray(v) ? v.map(replace) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ['type', 'element_type', 'location', 'alias', 'name'].includes(k) ? x : replace(x as Val)])) as Obj : v), next = replace(shell.draft) as Obj;
      // Named by a jigsaw block alone: from here on that name means the copy.
      if (kind() === 'structures' && m.kind === 'pools' && m.from !== m.to && JSON.stringify(next) === JSON.stringify(shell.draft) && canAlias()) next.pool_aliases = [...listOf(next.pool_aliases), { type: 'minecraft:direct', alias: String(m.from), target: String(m.to) }];
      if (m.from !== m.to) shell.change(next);
      return;
    }
    if (m.type !== 'files') return;
    let changed = false, shown = false;
    for (const k of Object.keys(files) as (Kind | 'features')[]) for (const [id, v] of Object.entries((m[k] ?? {}) as Record<string, Val | null>)) { const was = files[k].get(id); if (JSON.stringify(was ?? null) !== JSON.stringify(v)) shown = true; if (was === undefined || shown) changed = true; files[k].set(id, v); const pool = k === 'pools' && kind() === 'structures' ? v ?? vanilla(game.pools, id) : undefined; if (isObj(pool as Val)) fetchAll(pool as Obj); }
    if (!changed) return;
    changes++;
    // The ways to files of the workspace are there now.
    if (shown && !(left.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) redraw(); else soon();
  },
});
