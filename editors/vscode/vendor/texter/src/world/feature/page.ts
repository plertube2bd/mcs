/** The page of FeaturER: at the left the values of a feature, laid out for its type, or how one is placed; at the right the feature itself, slices of it, at which heights it is, and what it comes to. */
import { isDelete } from '../../item/webview/keys.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Ref } from '../../item/core/engine.ts';
import { clone, get, isObj, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { Parts } from '../webview/parts.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { paces, walk } from '../webview/walk.ts';
import { configOf, inline } from './build.ts';
import { game } from './game.ts';
import { boundsOf, heightChart, slice, type Axis, type Series } from './chart.ts';
import { button, fieldsOf, key, label, round, title } from './fields.ts';
import { listOf, seedOf, typeOf, type Span } from './numbers.ts';
import { lookKey, type Looks } from './looks.ts';
import { chunkOf, fieldOf, nameOf, sharesOf, show, stageOf, statsOf, within, type Shown } from './scene.ts';
import { isAir, placeOf, stateOf, type Block, type Library, type Place } from './space.ts';
import { outcomeOf } from './placing.ts';
import { ModelView, Shelf } from './view.ts';

let shell: Shell;
const placedIn = (s: Shell) => (s.part ? s.part === 'placed' : /\/worldgen\/placed_feature\//.test(s.file.replace(/\\/g, '/'))), isPlaced = () => placedIn(shell), statesIn = (s: Shell) => !s.part && /\/worldgen\/block_state_provider\//.test(s.file.replace(/\\/g, '/')), isStates = () => statesIn(shell), at = (p: Path) => get(shell.draft, p) as Val | undefined;
function keep(name: string, value?: string): string | null { try { if (value !== undefined) localStorage.setItem('feature.' + name, value); return localStorage.getItem('feature.' + name); } catch { return null; } }

// ---- the files that are named ------------------------------------------------------------------------------

const files = { features: new Map<string, Val | null>(), shapes: new Map<string, Val | null>(), newShapes: new Map<string, Val | null>(), states: new Map<string, Val | null>() };
type Kind = keyof typeof files;
const asked = new Set<string>();
const shapes = (): Kind => (inline(shell.version) ? 'newShapes' : 'shapes');
const vanilla = (all: Presets, id: string) => (id.startsWith('minecraft:') ? preset(all, id.slice(10), shell.version) : undefined);
const library: Library = {
  placed: (id) => files.features.get(id) ?? vanilla(game.placed, id), feature: (id) => files.newShapes.get(id) ?? files.shapes.get(id) ?? vanilla(game.shapes, id), state: (id) => files.states.get(id) ?? vanilla(game.states, id),
};
function ask() {
  const want: Record<Kind, string[]> = { features: [], shapes: [], newShapes: [], states: [] }, need = (kind: Kind, id: string) => { if (id.startsWith('#') || asked.has(kind + id)) return; asked.add(kind + id); want[kind].push(id); };
  const look = (v: unknown, k = '') => { if (typeof v === 'string') { if (/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v)) { need('features', v); need(shapes(), v); } } else if (Array.isArray(v)) for (const x of v) look(x, k); else if (v && typeof v === 'object') for (const [n, x] of Object.entries(v)) if (n !== 'type' && (typeof x === 'object' || ['feature', 'default', 'features', 'data', 'feature_true', 'feature_false', 'vegetation_feature', 'cap_feature'].includes(n))) look(x, n); };
  // Where a provider may stand an ID is that of one, and not a block.
  const given = (v: unknown, k = '') => { if (typeof v === 'string') { if (/provider$|^(source|fallback|then|default|contents|rim|barrier|fluid|block|state)$/.test(k) && /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(v) && (!full(v).startsWith('minecraft:') || vanilla(game.states, full(v)))) need('states', full(v)); } else if (Array.isArray(v)) for (const x of v) given(x, k); else if (v && typeof v === 'object') for (const [n, x] of Object.entries(v)) given(x, n); };
  for (const v of [shell.draft, ...files.features.values(), ...files.shapes.values(), ...files.newShapes.values(), ...files.states.values()]) { if (!isStates()) look(v); if (shell.engine.data.atLeast('26.3')) given(v); }
  // Those that place this one.
  if (!isPlaced() && !isStates()) for (const id of shell.engine.data.ids('worldgen/placed_feature')) if (!id.startsWith('minecraft:')) need('features', full(id));
  if (Object.values(want).some((l) => l.length)) shell.send({ type: 'files', ...want });
}

// ---- the values --------------------------------------------------------------------------------------------

let follow: (() => void)[] = [];
const open = new Set<string>(), shelf = new Shelf(), redraw = () => draw(shell, document.getElementById('body')!);
const WORLDS: Record<string, Span> = { overworld: { bottom: -64, top: 320 }, the_nether: { bottom: 0, top: 128 }, the_end: { bottom: 0, top: 256 } };
let world = '';
/** The world whose heights are shown: that which the feature is for, until another is chosen. */
const spanNow = (): Span => WORLDS[world || (/nether|basalt|soul_|crimson|warped|glowstone|debris|quartz/.test(shell.id + JSON.stringify(shell.draft)) ? 'the_nether' : 'overworld')];
/** Noises, conditions and features written out here that are open in tabs of their own. */
const parts = new Parts(() => shell);
const F = fieldsOf({
  shell: () => shell, redraw, shelf, library: () => library, span: spanNow, follow: (run) => { follow.push(run); }, open,
  example: (type) => (/placer$|_size$/.test(type) ? exampleIn(game.shapes, (x) => full(String(x.type)) === full(type)) : undefined),
  rows: (path, draw, fresh) => rows(path, () => [], fresh, (p, i) => [h('small', { class: 'step-number' }, String(i + 1)), h('div', { class: 'grow' }, draw(p))]),
  part: (path, name, placed) => parts.open(path, `${short(shell.id)} ${name}`, 'features', placed ? 'placed' : 'feature'),
  condition: (path, name, root) => parts.open(path, `${short(shell.id)} ${name}`, 'worldPredicates', root),
  noise: (path, name) => parts.open(path, `${short(shell.id)} ${name}`, 'noises'),
  feature: (path, placed) => (placed ? placedPanel(path) : shapePanel(path)),
  states: () => [...new Set([...shell.engine.data.ids('worldgen/block_state_provider').map(full), ...presetNames(game.states, shell.version).map(full)])],
  opensState(id) { const own = files.states.get(id) != null, json = own ? undefined : vanilla(game.states, id); return own || json ? h('button', { type: 'button', class: 'secondary textER', title: own ? id : tr('feature.copyTip'), onclick: () => shell.send(own ? { type: 'open', kind: 'states', id } : { type: 'copy', kind: 'states', id, json }) }, tr('feature.edit')) : undefined; },
  opener(path, id) {
    const last = String(path.at(-1)), bare = last === 'feature' && isObj(get(shell.draft, path.slice(0, -1))) && 'placement' in (get(shell.draft, path.slice(0, -1)) as Obj), kind: Kind = bare ? shapes() : 'features', own = files[kind].get(id) != null, json = own ? undefined : bare ? vanilla(game.shapes, id) : vanilla(game.placed, id);
    return own || json ? h('button', { type: 'button', class: 'secondary textER', title: own ? id : tr('feature.copyTip'), onclick: () => shell.send(own ? { type: 'open', kind, id } : { type: 'copy', kind, id, json }) }, tr('feature.edit')) : undefined;
  },
});
const card = (name: string, ...content: (HTMLElement | undefined)[]) => h('section', { class: 'feature-card' }, h('h2', {}, name), ...content);

/** How the values of each type are grouped; what is not named here comes after them. */
const GROUPS: Record<string, [string, string[]][]> = {
  scattered_ore: [['Scattered Ore Configuration', ['size', 'discard_chance_on_air_exposure']]], ore: [['Ore Configuration', ['size', 'discard_chance_on_air_exposure']]],
  geode: [['Layers', ['layers']], ['Blocks', ['blocks']], ['Crack', ['crack']], ['Shape', ['outer_wall_distance', 'distribution_points', 'point_offset', 'noise_multiplier', 'min_gen_offset', 'max_gen_offset']], ['Crystals', ['use_potential_placements_chance', 'use_alternate_layer0_chance', 'placements_require_layer0_alternate']]],
  disk: [['Shape', ['radius', 'half_height']], ['Blocks', ['state', 'state_provider', 'target', 'targets']]],
  vegetation_patch: [['Patch', ['surface', 'xz_radius', 'depth', 'vertical_range', 'extra_edge_column_chance', 'extra_bottom_block_chance']], ['Ground', ['ground_state', 'replaceable']], ['Vegetation', ['vegetation_chance', 'vegetation_feature']]],
  random_patch: [['Patch', ['tries', 'xz_spread', 'y_spread']], ['Feature', ['feature']]],
  block_column: [['Column', ['direction', 'layers', 'prioritize_tip']], ['Condition', ['allowed_placement']]],
  single_block_pillar: [['Pillar', ['block', 'direction', 'chance_to_continue']], ['Condition', ['can_replace']], ['Cap', ['cap_feature']]],
  lake: [['Lake', ['fluid', 'state', 'barrier']], ['Conditions', ['can_place_feature', 'can_replace_with_air_or_fluid', 'can_replace_with_barrier']]],
  delta_feature: [['Size', ['size', 'rim_size']], ['Blocks', ['contents', 'rim']]],
  crevasse: [['Size', ['max_width', 'max_length', 'carve_depth', 'fill_depth', 'min_footprint']], ['Path', ['twistiness', 'turn_factor', 'tapering']], ['Blocks', ['surface_block', 'fill_block']], ['Conditions', ['carvable_blocks', 'acceptable_barrier']]],
  dripstone_cluster: [['Size', ['radius', 'height', 'height_deviation', 'max_stalagmite_stalactite_height_diff', 'floor_to_ceiling_search_range']], ['Density', ['density', 'wetness', 'chance_of_dripstone_column_at_max_distance_from_center', 'chance_of_speleothem_at_max_distance_from_center', 'max_distance_from_edge_affecting_chance_of_dripstone_column', 'max_distance_from_edge_affecting_chance_of_speleothem', 'max_distance_from_center_affecting_height_bias']], ['Blocks', ['base_block', 'pointed_block', 'dripstone_block_layer_thickness', 'speleothem_block_layer_thickness', 'replaceable_blocks']]],
  large_dripstone: [['Column', ['column_radius', 'height_scale', 'max_column_radius_to_cave_height_ratio', 'floor_to_ceiling_search_range']], ['Tips', ['stalactite_bluntness', 'stalagmite_bluntness']], ['Wind', ['wind_speed', 'min_radius_for_wind', 'min_bluntness_for_wind']], ['Blocks', ['base_block', 'replaceable_blocks']]],
  pointed_dripstone: [['Chances', ['chance_of_taller_dripstone', 'chance_of_taller_generation', 'chance_of_directional_spread', 'chance_of_spread_radius2', 'chance_of_spread_radius3']], ['Blocks', ['base_block', 'pointed_block', 'replaceable_blocks']]],
  huge_fungus: [['Blocks', ['stem_state', 'hat_state', 'decor_state']], ['Ground', ['valid_base_block', 'replaceable_blocks', 'planted']]],
  huge_brown_mushroom: [['Mushroom', ['foliage_radius', 'cap_provider', 'stem_provider']], ['Ground', ['can_place_on']]],
  basalt_columns: [['Columns', ['height', 'reach', 'column_count', 'column_reach', 'cluster_reach', 'block']], ['Conditions', ['can_replace', 'continue_through', 'cannot_place_on']]],
  random_neighbor_spread: [['Spread', ['attempts', 'xz_offset', 'y_offset']], ['Blocks', ['block', 'accepted_neighbors', 'can_replace']]],
  root_system: [['Tree', ['feature', 'required_vertical_space_for_tree', 'allowed_tree_position', 'allowed_vertical_water_for_tree', 'level_test_distance', 'max_level_deviation']], ['Roots', ['root_state_provider', 'root_radius', 'root_placement_attempts', 'root_column_max_height', 'root_replaceable']], ['Hanging Roots', ['hanging_root_state_provider', 'hanging_root_radius', 'hanging_roots_vertical_span', 'hanging_root_placement_attempts']]],
  fossil: [['Structures', ['fossil_structures', 'overlay_structures']], ['Processors', ['fossil_processors', 'overlay_processors']], ['Condition', ['max_empty_corners_allowed']]],
  spring_feature: [['Spring', ['state', 'requires_block_below', 'rock_count', 'hole_count']], ['Blocks', ['valid_blocks']]],
  multiface_growth: [['Growth', ['block', 'search_range', 'chance_of_spreading']], ['Sides', ['can_place_on_floor', 'can_place_on_wall', 'can_place_on_ceiling']], ['Blocks', ['can_be_placed_on']]],
  sculk_patch: [['Charge', ['charge_count', 'amount_per_charge', 'spread_attempts']], ['Rounds', ['spread_rounds', 'growth_rounds']], ['Growths', ['extra_rare_growths', 'catalyst_chance']]],
  fallen_tree: [['Log', ['trunk_provider', 'log_length']]],
};
const AS: Record<string, string> = { no_surface_ore: 'ore', waterlogged_vegetation_patch: 'vegetation_patch', flower: 'random_patch', no_bonemeal_flower: 'random_patch', ice_patch: 'disk', speleothem_cluster: 'dripstone_cluster', large_speleothem: 'large_dripstone', speleothem: 'pointed_dripstone', huge_red_mushroom: 'huge_brown_mushroom', stepped_column_cluster: 'basalt_columns', glow_lichen: 'multiface_growth' };
const typesOf = () => shell.engine.data.ids(inline(shell.version) ? 'worldgen/feature_type' : 'worldgen/feature').map(full);

/** Another type: with the values that one of the game has, for something to be there to begin with. */
function changeType(path: Path, to: string) {
  const type = full(to), like = presetNames(game.shapes, shell.version).map((n) => preset(game.shapes, n, shell.version)!).find((x) => full(String(x.type)) === type) ?? exampleIn(game.shapes, (x) => typeOf(x) === short(type) && !('predicates' in x));
  if (like) { shell.change(path.length ? set(shell.draft, path, clone(like)) as Obj : clone(like) as Obj); return; }
  shell.host.set([...path, 'type'], type, false);
  const s = F.structOf(F.refAt(path) ?? shell.root(), at(path)), v = at(path);
  if (s && isObj(v)) { let next: Obj = { type }; for (const f of s.fields) if (f.key !== 'type' && !f.optional) next = { ...next, [f.key]: shell.engine.generate(f.type) }; shell.change(path.length ? set(shell.draft, path, next) as Obj : next, false); }
  redraw();
}
/** A provider in a file of its own. */
const statesPanel = (): HTMLElement[] => [card('Block State Provider', F.blocks('Type', [], shell.root()))];
function shapePanel(path: Path): HTMLElement[] {
  const v = at(path), kind = typeOf(v), c = isObj(v) && !inline(shell.version) ? [...path, 'config'] : path, ref = F.refAt(c) ?? shell.root();
  const pick = h('div', { class: 'type-field field-of', 'data-field': key([...path, 'type']) }, h('span', {}, 'Feature Type'), combo(isObj(v) && typeof v.type === 'string' ? full(v.type) : '', () => typesOf().map((value) => ({ value })), { 'aria-label': 'Feature Type', 'data-path': key([...path, 'type']), onvalue: (t, done) => { const id = t.trim(); if (done && id && full(id) !== full(String((at(path) as Obj)?.type ?? '')) && typesOf().includes(full(id))) setTimeout(() => changeType(path, id)); } }), named('feature.type.', kind, '') ? h('small', { class: 'hint' }, named('feature.type.', kind)) : undefined);
  if (!kind) return [pick];
  const special = SPECIAL[AS[kind] ?? kind]?.(c, ref, kind);
  if (special) return [pick, ...special];
  const s = F.structOf(ref, at(c)), groups = GROUPS[AS[kind] ?? kind] ?? [[title(kind), []]], all = s?.fields.filter((f) => f.key !== 'type' && f.key !== 'config').map((f) => f.key) ?? [], used = new Set(groups.flatMap(([, k]) => k)), rest = all.filter((k) => !used.has(k));
  const cards = groups.map(([name, keys]) => [name, keys.filter((k) => all.includes(k))] as const).filter(([, keys]) => keys.length).map(([name, keys]) => card(name, ...F.struct(ref, c, keys).flatMap((el, i) => (keys.length === 1 && el.classList.contains('group') ? [...el.children].slice(1) as HTMLElement[] : [el]))));
  return [pick, ...cards, ...(rest.length ? [card(cards.length ? 'Other' : title(kind) + ' Configuration', ...F.struct(ref, c, rest))] : []), ...(!all.length ? [h('p', { class: 'hint' }, tr('feature.noValues'))] : [])];
}
type Special = (c: Path, ref: Ref, kind: string) => HTMLElement[];
/** Those with more than fields. */
const SPECIAL: Record<string, Special> = {
  ore: (c, ref) => [card('Ore Configuration', ...F.struct(ref, c, ['size', 'discard_chance_on_air_exposure', 'state', 'target'])), ...targets([...c, 'targets'])],
  scattered_ore: (c, ref) => [card('Scattered Ore Configuration', ...F.struct(ref, c, ['size', 'discard_chance_on_air_exposure'])), ...targets([...c, 'targets'])],
  replace_single_block: (c) => targets([...c, 'targets']),
  tree: (c, ref) => tree(c, ref),
  fallen_tree: (c, ref) => [card('Log', ...F.struct(ref, c, ['trunk_provider', 'log_length'])), decorators('Log Decorators', [...c, 'log_decorators']), decorators('Stump Decorators', [...c, 'stump_decorators'])],
  random_selector: (c) => {
    const list = () => listOf(at([...c, 'features'])), shares = () => { let left = 1; const out = list().map((x) => { const p = left * Math.max(0, Math.min(1, Number((x as Obj)?.chance) || 0)); left -= p; return p; }); return [...out, left]; };
    return [card('Features', F.weighted([...c, 'features'], (p) => [F.reference(p, true)], () => shell.engine.data.ids('worldgen/placed_feature')[0] ?? 'minecraft:oak_checked', 'chance', ['feature'], shares)), card('Default', F.following(h('span', { class: 'default-share share' }), (el) => { el.textContent = `${(shares().at(-1)! * 100).toFixed(1)}%`; }), F.reference([...c, 'default'], true))];
  },
  weighted_random_selector: (c) => [card('Features', F.weighted([...c, 'features'], (p) => [F.reference(p, true)], () => shell.engine.data.ids('worldgen/placed_feature')[0] ?? 'minecraft:oak_checked'))],
  random_boolean_selector: (c) => [card('50%', F.reference([...c, 'feature_true'], true, 'Feature True')), card('50%', F.reference([...c, 'feature_false'], true, 'Feature False'))],
  simple_random_selector: (c, ref) => featureList(c, ref, true), sequence: (c, ref) => featureList(c, ref, false), overlay: (c, ref) => featureList(c, ref, false),
  block_column: (c, ref) => [card('Column', ...F.struct(ref, c, ['direction', 'prioritize_tip'])), card('Layers', ...rows([...c, 'layers'], (p, r) => F.struct(r, p), () => ({ height: 1, provider: (inline(shell.version) ? { id: 'minecraft:stone' } : { type: 'minecraft:simple_state_provider', state: { Name: 'minecraft:stone' } }) as Obj }))), card('Condition', ...F.struct(ref, c, ['allowed_placement']))],
};
/** A list whose entries can be moved: dragged, or taken away with Del. */
let dragged: { from: string; i: number } | undefined;
function rows(path: Path, body: (p: Path, ref: Ref) => (HTMLElement | undefined)[], fresh: () => Val, head?: (p: Path, i: number) => (HTMLElement | undefined)[], extra?: HTMLElement): HTMLElement[] {
  const list = () => listOf(at(path)), name = key(path), mark = (el?: HTMLElement, below = false) => { for (const x of document.querySelectorAll('.list-row')) x.classList.remove('over', 'under'); el?.classList.add(below ? 'under' : 'over'); };
  return [...list().map((_, i) => {
    const p = [...path, i], grip = h('span', { class: 'grip', draggable: true, title: tr('ground.drag') }, '⠿'), gone = () => { parts.moved(path, (k) => (k === i ? undefined : k > i ? k - 1 : k)); F.put(path, list().filter((_, k) => k !== i)); }, ref = F.refAt(p);
    const row = h('div', { class: 'list-row', tabIndex: 0, 'data-field': key(p) }, h('div', { class: 'list-head' }, grip, ...(head?.(p, i) ?? [h('span', { class: 'grow' }, String(i + 1))]), button('icon danger', tr('biome.remove'), gone, '✕')), ...(ref ? body(p, ref) : []));
    const under = (e: DragEvent) => { const r = row.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    grip.ondragstart = (e) => { dragged = { from: name, i }; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', String(i)); e.dataTransfer!.setDragImage(row, 8, 8); };
    grip.ondragend = () => { dragged = undefined; mark(); };
    row.ondragover = (e) => { if (dragged?.from !== name) return; e.preventDefault(); mark(row, under(e)); };
    row.ondrop = (e) => { if (dragged?.from !== name) return; e.preventDefault(); const { i: from } = dragged, to = under(e) ? i + 1 : i, next = [...list()], [x] = next.splice(from, 1); dragged = undefined; mark(); const end = to > from ? to - 1 : to; parts.moved(path, (k) => (k === from ? end : k - (k > from ? 1 : 0) + (k - (k > from ? 1 : 0) >= end ? 1 : 0))); next.splice(end, 0, x); F.put(path, next); };
    row.onkeydown = (e) => { if (isDelete(e) && e.target === row) { e.preventDefault(); gone(); } };
    return row;
  }), extra ?? h('button', { type: 'button', class: 'add-wide', onclick: () => F.put(path, [...list(), fresh()]) }, '+ ' + tr('dimension.add'))];
}
function targets(path: Path): HTMLElement[] {
  const now = inline(shell.version), list = rows(path, (p, ref) => [F.condition('Target Rule', [...p, 'target'], 'rule'), h('div', { class: 'provider field-of' }, h('span', { class: 'label' }, 'Block State'), F.state([...p, 'state'], F.refAt([...p, 'state'])))], () => ({ target: { predicate_type: 'minecraft:tag_match', tag: 'minecraft:stone_ore_replaceables' }, state: now ? 'minecraft:redstone_ore' : { Name: 'minecraft:redstone_ore' } }));
  return [h('section', { class: 'targets' }, h('h2', {}, 'Targets'), ...list)];
}
function featureList(c: Path, ref: Ref, even: boolean): HTMLElement[] {
  const path = [...c, 'features'];
  if (!Array.isArray(at(path))) return [card('Features', ...F.struct(ref, c))];
  return [card('Features', ...rows(path, () => [], () => shell.engine.data.ids('worldgen/placed_feature')[0] ?? 'minecraft:oak_checked', (p, i) => [h('small', { class: 'step-number' }, even ? `${(100 / listOf(at(path)).length).toFixed(1)}%` : String(i + 1)), h('div', { class: 'grow' }, F.reference(p, true))]))];
}
/** The parts of a tree, each with what it is now; one that is opened shows its values. */
function tree(c: Path, ref: Ref): HTMLElement[] {
  const s = F.structOf(ref, at(c)), out: HTMLElement[] = [], fields = new Map(s?.fields.map((f) => [f.key, f]) ?? []), rest = new Set(fields.keys());
  const block = (p: Path) => { const v = at(p), b = stateOf(v) ?? (isObj(v) ? stateOf(v.state as Val) ?? stateOf((v.source as Obj)?.state as Val ?? v.source as Val) : undefined); return b && b.id && !(typeof v === 'string' && library.state(full(v)) !== undefined) ? nameOf(b.id) : typeof v === 'string' ? (full(v).startsWith('minecraft:') ? title(v) : v) : title(typeOf(v)); };
  const part = (k: string, about: (p: Path) => string) => { const f = fields.get(k), p = [...c, k]; rest.delete(k); if (!f) return; const none = at(p) === undefined; out.push(F.folded(label(k), p, () => (at(p) === undefined ? 'None' : about(p)), () => [none ? h('button', { type: 'button', class: 'add-wide', onclick: () => { const like = k === 'root_placer' ? configOf(preset(game.shapes, 'mangrove', shell.version) ?? {}).root_placer as Val : undefined; F.put(p, like ? clone(like) : shell.engine.generate(f.type)); } }, '+ ' + tr('dimension.add')) : F.field(f, p)], f.optional && !none ? F.remover(p, k) : undefined)); };
  part('trunk_provider', block);
  part('trunk_placer', (p) => title(typeOf(at(p))));
  part('foliage_provider', block);
  part('foliage_placer', (p) => title(typeOf(at(p))));
  part('root_placer', (p) => title(typeOf(at(p))));
  part('minimum_size', (p) => title(typeOf(at(p))));
  if (fields.has('decorators')) { rest.delete('decorators'); const p = [...c, 'decorators']; out.push(F.folded('Decorators', p, () => `${listOf(at(p)).length} Entries`, () => decorated(p))); }
  for (const k of ['below_trunk_provider', 'dirt_provider']) part(k, block);
  return [h('section', { class: 'parts' }, h('h2', {}, 'Tree Configuration'), ...out), ...(rest.size ? [card('Other', ...F.struct(ref, c, [...rest].filter((k) => k !== 'type')))] : [])];
}
const DECORATORS: Record<string, Obj> = { leave_vine: { probability: 0.25 }, cocoa: { probability: 0.2 }, beehive: { probability: 0.05 } };
function decorated(path: Path): HTMLElement[] {
  const kinds = shell.engine.data.ids('worldgen/tree_decorator_type');
  return rows(path, (p, ref) => F.struct(ref, p), () => ({ type: 'minecraft:beehive', probability: 0.05 }), (p) => [h('span', { class: 'grow field-of' }, F.choice([...p, 'type'], full(String((at(p) as Obj)?.type ?? '')), kinds, (k) => { const like = exampleIn(game.shapes, (x) => typeOf(x) === short(k) && 'type' in x && !('trunk_provider' in x)); F.put(p, DECORATORS[short(k)] ? { type: k, ...DECORATORS[short(k)] } : like ?? { type: k }, false, 'new'); const r = F.refAt(p); if (r) F.fill(p, r); redraw(); }))]);
}
const decorators = (name: string, path: Path) => card(name, ...decorated(path));
/** A value somewhere in the features of the game for which that is so. */
function exampleIn(all: Presets, is: (v: Obj) => boolean): Obj | undefined {
  const find = (v: unknown): Obj | undefined => { if (Array.isArray(v)) { for (const x of v) { const f = find(x); if (f) return f; } return undefined; } if (!isObj(v as Val)) return undefined; if (is(v as Obj)) return v as Obj; for (const x of Object.values(v as Obj)) { const f = find(x); if (f) return f; } return undefined; };
  for (const n of presetNames(all, shell.version)) { const f = find(preset(all, n, shell.version)); if (f) return clone(f) as Obj; }
  return undefined;
}

// ---- a placement -------------------------------------------------------------------------------------------

function placedPanel(path: Path): HTMLElement[] {
  const list = [...path, 'placement'], kinds = shell.engine.data.ids('worldgen/placement_modifier_type'), fresh = (k: string): Obj => exampleIn(game.placed, (x) => typeOf(x) === short(k) && !('predicate_type' in x)) ?? { type: k };
  const add = h('div', { class: 'field-of' }, combo('', () => kinds.map((value) => ({ value, hint: named('feature.modifier.', short(value), '') })), { placeholder: '+ ' + tr('feature.addModifier'), 'aria-label': tr('feature.addModifier'), onvalue: (v, done) => { const k = v.trim() && full(v.trim()); if (done && kinds.map(full).includes(k)) setTimeout(() => { F.put(list, [...listOf(at(list)), fresh(k)], false, 'new'); const p = [...list, listOf(at(list)).length - 1], r = F.refAt(p); if (r) F.fill(p, r); redraw(); }); } }));
  const steps = () => outcomeOf(at(list), spanNow());
  const pipeline = rows(list, (p, ref) => F.struct(ref, p, undefined, []).filter((x) => x.childElementCount), () => ({}), (p, i) => [
    h('small', { class: 'step-number' }, String(i + 1)), h('span', { class: 'grow field-of', title: named('feature.modifier.', typeOf(at(p)), '') }, F.choice([...p, 'type'], full(String((at(p) as Obj)?.type ?? '')), kinds, (k) => { F.put(p, fresh(k), false, 'new'); const r = F.refAt(p); if (r) F.fill(p, r); redraw(); })),
    F.following(h('span', { class: 'count-after', title: tr('feature.countAfter') }), (el) => { const n = steps().steps[i]; el.textContent = n === undefined ? '' : `× ${n < 0.01 && n > 0 ? n.toPrecision(2) : round(n)}`; }),
  ], add);
  return [card('Feature', F.reference([...path, 'feature'], false)), h('section', { class: 'pipeline' }, h('h2', {}, 'Placement'), ...pipeline)];
}

// ---- the picture -------------------------------------------------------------------------------------------

type Mode = 'space' | 'slice' | 'heights' | 'stats';
let mode = (keep('mode') ?? 'space') as Mode, seed = keep('seed') ?? '0', exposed = false, halved: boolean | undefined, wide_ = Number(keep('field')) || 32, axis: Axis = (keep('axis') as Axis) || 'z', level: number | undefined, which = '';
const canvas = h('canvas', { class: 'noise-canvas space', tabIndex: 0, 'aria-label': 'Feature Preview' }), cut = h('canvas', { class: 'slice-canvas' }), chart = h('div', { class: 'chart-box' }), stats = h('div', { class: 'stats' }), empty = h('p', { class: 'hint nothing' }), modes = h('div', { class: 'noise-modes', role: 'tablist' }), tools = h('div', { class: 'noise-tools' }), facts = h('div', { class: 'facts' }), right = h('section', { class: 'noise-view' });
const view = new ModelView(canvas, shelf);
let shown: { by: string; is: Shown } | undefined, fitted = '';
/** What is asked for of the extension only once. */
const looked = new Set<string>();
function lookFor(blocks: Iterable<Block>) {
  const want = new Map<string, Block>();
  for (const b of blocks) { const k = lookKey(b); if (!isAir(b) && !looked.has(k)) { looked.add(k); want.set(k, b); } }
  if (want.size) shell.send({ type: 'looks', version: shell.version, blocks: [...want.values()], known: [...shelf.textures()] });
}
const has = (r: RegExp) => [...within(shell.draft, library)].some((f) => r.test(typeOf(f)));
/** The feature as it is now, by itself or in a chunk. */
function shownNow(): Shown {
  const by = JSON.stringify([shell.draft, shell.version, seed, exposed, spanNow(), files.features.size, files.shapes.size, files.newShapes.size, wide_, changes]);
  if (shown?.by === by) return shown.is;
  const is = isStates() ? fieldOf(shell.draft, library, shell.version, seedOf(seed), wide_) : isPlaced() ? chunkOf(shell.draft, library, shell.version, seedOf(seed), spanNow()) : show({ ref: shell.draft, lib: library, version: shell.version, seed: seedOf(seed), open: exposed });
  shown = { by, is };
  return is;
}
let changes = 0;
/** The next seed whose chunk has something of it, from one on; the same if there is none for a while. */
function findSeed(from: number): string {
  if (!isPlaced()) return String(from);
  for (let n = 0, until = performance.now() + 150; n < 400 && performance.now() < until; n++) if (chunkOf(shell.draft, library, shell.version, seedOf(String(from + n)), spanNow()).ok) return String(from + n);
  return String(from);
}
/** The ground around it, one layer of it, for one to see that it is there. */
function baseOf({ space, stage, ok }: Shown): [Place, Block][] {
  const b = boundsOf(space.blocks), chunk = isPlaced();
  if ((!b || !ok) && !chunk) return [];
  if (stage === 'rock' || stage === 'none') return [];
  const [x0, x1, z0, z1] = chunk ? [0, 15, 0, 15] : [b!.low[0] - 2, b!.high[0] + 2, b!.low[2] - 2, b!.high[2] + 2], out: [Place, Block][] = [];
  const lay = (x: number, y: number, z: number) => { if (!space.has(x, y, z)) { const s = space.base(x, y, z); if (!isAir(s)) out.push([[x, y, z], s]); } };
  for (let x = Math.max(-48, x0); x <= Math.min(64, x1); x++) for (let z = Math.max(-48, z0); z <= Math.min(64, z1); z++) {
    if (stage === 'ceiling') { lay(x, 14, z); continue; }
    lay(x, -1, z);
    // Where something goes deeper, the ground beside it does too.
    if (b && b.low[1] < -1) for (let y = -2; y >= Math.max(b.low[1] - 1, -12); y--) if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, k]) => space.has(x + i, y, z + k)) || space.has(x, y + 1, z)) lay(x, y, z);
    if (stage === 'wall' && z === -1) for (let y = 0; y < 14; y++) lay(x, y, z);
  }
  return out;
}
const only = (blocks: ReadonlyMap<number, Block>): ReadonlyMap<number, Block> => { const half = halved ?? has(/^geode$/); if (!half) return blocks; const b = boundsOf(blocks); if (!b) return blocks; const mid = Math.floor((b.low[2] + b.high[2]) / 2); return new Map([...blocks].filter(([k]) => placeOf(k)[2] <= mid)); };

/** Where this feature is placed: in files of the game, or of the workspace. */
function placings(): { name: string; json: Obj }[] {
  if (isStates()) return [];
  if (isPlaced()) return [{ name: shell.id, json: shell.draft }];
  const mine: { name: string; json: Obj }[] = [], like = new Set([shell.id]);
  // One that is still as one of the game is placed as that is.
  const same = presetPickerName();
  if (same) like.add('minecraft:' + same);
  for (const [id, v] of files.features) if (isObj(v as Val) && typeof (v as Obj).feature === 'string' && like.has(full(String((v as Obj).feature)))) mine.push({ name: id, json: v as Obj });
  for (const n of presetNames(game.placed, shell.version)) { const v = preset(game.placed, n, shell.version)!; if (typeof v.feature === 'string' && like.has(full(v.feature)) && files.features.get('minecraft:' + n) == null) mine.push({ name: 'minecraft:' + n, json: v }); }
  return mine;
}
const presetPickerName = () => { const v = picker.el.querySelector('select')?.value; return v && v !== '{}' ? v : ''; };
const seriesOf = () => placings().flatMap(({ name, json }): Series[] => { const o = outcomeOf(json.placement, spanNow()); return o.heights ? [{ name, of: o.heights, each: o.each }] : []; });

function look() {
  const placed = isPlaced(), stage = placed || isStates() ? 'ground' : stageOf(shell.draft, library), series = seriesOf(), can: Record<Mode, boolean> = { space: stage !== 'none', slice: stage !== 'none', heights: series.length > 0, stats: stage !== 'none' || placed }, body = document.getElementById('body')!;
  const none = !Object.values(can).some(Boolean) || (placed && !series.length && stageOf(shell.draft, library) === 'none');
  body.classList.toggle('alone', none);
  if (none) return;
  if (placed && stageOf(shell.draft, library) === 'none') can.space = can.slice = false;
  const now = can[mode] ? mode : (Object.keys(can) as Mode[]).find((m) => can[m])!;
  modes.replaceChildren(...(['space', 'slice', 'heights', 'stats'] as const).filter((m) => can[m]).map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === now), 'data-mode': m, onclick: () => { mode = m; keep('mode', m); look(); showTools(); } }, { space: '3D', slice: tr('feature.mode.slice'), heights: tr('feature.mode.heights'), stats: tr('feature.mode.stats') }[m])));
  canvas.hidden = now !== 'space'; cut.hidden = now !== 'slice'; chart.hidden = now !== 'heights'; stats.hidden = now !== 'stats';
  empty.textContent = '';
  if (now === 'heights') { const all = series.filter((s) => !which || s.name === which); heightChart(chart, all.length ? all : series, spanNow()); }
  let s = now === 'heights' ? undefined : shownNow();
  // One begins with a chunk where it is.
  if (s && !s.ok && placed && begun !== shell.id + changes) { begun = shell.id + changes; seed = findSeed(seedOf(seed)); s = shownNow(); showTools(); }
  if (s) lookFor([...s.space.blocks.values(), s.space.ground]);
  if (now === 'space' && s) {
    const by = `${placed} ${typeOf(shell.draft)} ${s.stage}`, blocks = only(s.space.blocks);
    view.show({ blocks, base: baseOf(s) }, by !== fitted);
    if (by !== fitted) { fitted = by; view.turn.pitch = s.stage === 'ceiling' ? -0.35 : 0.42; }
    if (!s.ok) empty.textContent = placed ? tr('feature.noneHere') : tr('feature.nothing');
  }
  if (now === 'slice' && s) { const b = boundsOf(s.space.blocks), n = 'xyz'.indexOf(axis), mid = b ? Math.floor((b.low[n] + b.high[n]) / 2) : 0; if (level === undefined || (b && (level < b.low[n] || level > b.high[n]))) level = mid; slice(cut, s.space.blocks, axis, level, shelf); }
  if (now === 'stats') showStats();
  showFacts(now, s);
}
function showFacts(now: Mode, s: Shown | undefined) {
  const out: [string, string][] = [], placed = isPlaced();
  if (placed || (now === 'heights' && seriesOf().length)) { const all = placings().filter((p) => !which || now !== 'heights' || p.name === which).map((p) => outcomeOf(p.json.placement, spanNow())), each = all.reduce((n, o) => n + o.each, 0); out.push([tr('feature.tries'), (all.every((o) => o.sure) ? '' : '≤ ') + (each && each < 0.01 ? each.toPrecision(2) : round(each))]); }
  if (s && now !== 'heights') { let n = 0; for (const b of s.space.blocks.values()) if (!isAir(b)) n++; const b = boundsOf(s.space.blocks); out.push(['Blocks', n.toLocaleString('en-US')]); if (b && !placed && !isStates()) out.push(['Size', b.high.map((v, i) => v - b.low[i] + 1).join(' × ')]); }
  facts.replaceChildren(...out.map(([k, v]) => h('div', {}, h('small', {}, k), h('strong', {}, v))));
}
let begun = '';
let counting: ReturnType<typeof setTimeout> | undefined, counted = '';
/** Many of them, and what they come to. */
function showStats() {
  const by = JSON.stringify([shell.draft, shell.version, exposed, changes, spanNow(), isStates() && seed]);
  if (by === counted && stats.childElementCount) return;
  clearTimeout(counting);
  counting = setTimeout(() => {
    counted = by;
    const head = (...k: string[]) => h('div', { class: 'stat head' }, ...k.map((x) => h('span', {}, x)));
    if (isPlaced()) {
      const by = new Map<string, number>(), until = performance.now() + 350;
      let runs = 0, hit = 0;
      for (; runs < 100 && (runs < 4 || performance.now() < until); runs++) { const c = chunkOf(shell.draft, library, shell.version, runs * 131 + 7, spanNow()); if (c.ok) hit++; for (const b of c.space.blocks.values()) if (!isAir(b)) by.set(b.id, (by.get(b.id) ?? 0) + 1); }
      stats.replaceChildren(h('p', { class: 'hint' }, tr('feature.chunks', runs, ((hit / runs) * 100).toFixed(0))), head('Block', tr('feature.each')), ...[...by].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id, n]) => h('div', { class: 'stat' }, h('span', { class: 'stat-name' }, F.picture(() => ({ id })), nameOf(id)), h('span', {}, round(n / runs)))));
      return;
    }
    if (isStates()) {
      const all = sharesOf(shell.draft, library, shell.version, seedOf(seed)), most = all[0]?.share ?? 1;
      stats.replaceChildren(head('Block', tr('feature.share')), ...all.slice(0, 60).map((b) => { const bar = h('i', { class: 'stat-bar' }); bar.style.width = `${(b.share / most) * 100}%`; return h('div', { class: 'stat' }, h('span', { class: 'stat-name' }, F.picture(() => ({ id: b.id })), nameOf(b.id)), h('span', {}, `${(b.share * 100).toFixed(1)}%`), bar); }));
      return;
    }
    const s = statsOf({ ref: shell.draft, lib: library, version: shell.version, seed: 1, open: exposed });
    if (!s) { stats.replaceChildren(h('p', { class: 'hint' }, tr('feature.nothing'))); return; }
    const most = Math.max(...s.blocks.map((b) => b.mean));
    stats.replaceChildren(h('p', { class: 'hint' }, tr('feature.runs', s.runs)), h('div', { class: 'facts' }, h('div', {}, h('small', {}, 'Blocks'), h('strong', {}, `⌀ ${round(s.total.mean)}`), h('small', {}, `${s.total.least} ~ ${s.total.most}`)), h('div', {}, h('small', {}, 'Size'), h('strong', {}, s.size.mean.map((v) => round(v)).join(' × ')), h('small', {}, `≤ ${s.size.most.join(' × ')}`))), head('Block', '⌀', 'Min ~ Max'), ...s.blocks.slice(0, 40).map((b) => { const bar = h('i', { class: 'stat-bar' }); bar.style.width = `${(b.mean / most) * 100}%`; return h('div', { class: 'stat' }, h('span', { class: 'stat-name' }, F.picture(() => ({ id: b.id })), nameOf(b.id)), h('span', {}, round(b.mean)), h('span', {}, `${b.least} ~ ${b.most}`), bar); }));
  }, stats.childElementCount ? 120 : 0);
}
function showTools() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.type === 'text' && tools.contains(active)) return;
  const now = [...modes.children].find((b) => b.getAttribute('aria-selected') === 'true')?.getAttribute('data-mode') as Mode | undefined, solid = now === 'space', placed = isPlaced();
  const field = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = field.value; keep('seed', seed); soon(); } });
  const check = (label: string, is: boolean, change: (v: boolean) => void, tip = '') => { const c = h('input', { type: 'checkbox', checked: is, onchange: () => { change(c.checked); look(); } }); return h('label', { class: 'round-check', title: tip }, c, label); };
  const worlds = h('select', { 'aria-label': 'Dimension', onchange: () => { world = worlds.value; look(); redraw(); } }, ...Object.keys(WORLDS).map((w) => h('option', { value: w }, title(w)))), now2 = spanNow();
  worlds.value = Object.keys(WORLDS).find((w) => WORLDS[w] === now2)!;
  const all = now === 'heights' ? seriesOf() : [], pick = h('select', { 'aria-label': 'Placed Feature', onchange: () => { which = pick.value; look(); } }, h('option', { value: '' }, tr('feature.all')), ...all.map((s) => h('option', { value: s.name }, s.name)));
  if (which && !all.some((s) => s.name === which)) which = '';
  pick.value = which;
  const b = now === 'slice' ? boundsOf(shownNow().space.blocks) : undefined, n = 'xyz'.indexOf(axis), ways = h('select', { 'aria-label': 'Axis', onchange: () => { axis = ways.value as Axis; level = undefined; keep('axis', axis); look(); showTools(); } }, ...['x', 'y', 'z'].map((a) => h('option', { value: a }, a.toUpperCase()))), bar = h('input', { type: 'range', min: String(b?.low[n] ?? 0), max: String(b?.high[n] ?? 0), step: '1', 'aria-label': 'Layer', oninput: () => { level = Number(bar.value); spot.textContent = bar.value; look(); } }), spot = h('span', { class: 'hint' }, String(level ?? 0));
  ways.value = axis;
  bar.value = String(level ?? 0);
  tools.replaceChildren(
    ...(solid ? [h('button', { type: 'button', class: 'secondary', onclick: () => { Object.assign(view.turn, { yaw: 0.72, pitch: fitted.endsWith('ceiling') ? -0.35 : 0.42 }); view.fit(); } }, tr('noise.fit'))] : []),
    ...(solid ? [speedField()] : []), ...(now === 'slice' ? [h('span', { class: 'field-of' }, ways), bar, spot] : []),
    ...(now === 'heights' && all.length > 1 ? [h('span', { class: 'field-of' }, pick)] : []), ...(placed || now === 'heights' ? [h('span', { class: 'field-of' }, worlds)] : []),
    ...(now === 'space' || now === 'slice' ? [h('label', { class: 'field-of' }, 'Seed', field), button('icon shuffle', tr('feature.shuffle'), () => { seed = findSeed(Math.floor(Math.random() * 1e6)); keep('seed', seed); look(); showTools(); }, icon('shuffle'))] : []),
    ...(isStates() && (solid || now === 'slice') ? [fieldSize()] : []),
    ...(solid && !isStates() ? [check(tr('feature.half'), halved ?? has(/^geode$/), (v) => { halved = v; })] : []), ...(!placed && now !== 'heights' && has(/ore$/) ? [check(tr('feature.exposed'), exposed, (v) => { exposed = v; }, tr('feature.exposedTip'))] : []));
}
/** How wide the ground is on which a provider is shown. */
function fieldSize(): HTMLElement {
  const text = h('small', { class: 'hint' }), bar = h('input', { type: 'range', min: '8', max: '96', step: '8', 'aria-label': 'Size', oninput: () => { wide_ = Number(bar.value); keep('field', bar.value); tell(); fitted = ''; soon(); } }), tell = () => { text.textContent = `${bar.value} × ${bar.value}`; };
  bar.value = String(wide_); tell();
  return h('label', { class: 'field-of field-size' }, 'Size', bar, text);
}
let later: ReturnType<typeof setTimeout> | undefined;
const soon = () => { later ??= setTimeout(() => { later = undefined; look(); }, 30); };
function buildView() {
  shell.send({ type: 'settings' });
  window.addEventListener('focus', () => shell.send({ type: 'settings' }));
  right.append(h('h2', {}, isPlaced() ? 'Placed Feature Preview' : isStates() ? 'Provider Preview' : 'Feature Preview'), h('div', { class: 'view-head' }, modes), h('div', { class: 'noise-stage' }, canvas, cut, chart, stats, empty), facts, tools);
  new ResizeObserver(() => view.draw()).observe(canvas);
  for (const el of [cut, chart]) new ResizeObserver(() => { if (el.clientWidth) soon(); }).observe(el);
  walk(() => !canvas.hidden, (right, ahead, up) => { if (!canvas.hidden && canvas.clientWidth) view.go(right, ahead, up); }, () => view.stride());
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

const picker = presetPicker({ files: () => (isPlaced() ? game.placed : isStates() ? game.states : game.shapes), version: () => shell.version, json: () => shell.draft, choose(json) { fitted = ''; level = undefined; which = ''; shell.change(json); } }), left = h('section', { class: 'feature-values' });
const between: HTMLElement = divider((part) => share(part));
let wide = Number(keep('share'));
function share(to?: number | null) {
  if (to !== undefined) { wide = to ?? 0; keep('share', String(wide)); }
  left.parentElement!.style.setProperty('--left', `${((wide || 0.48) * 100).toFixed(2)}%`);
  between.title = tr('world.divider');
}
function draw(now: Shell, body: HTMLElement) {
  shell = now;
  // Where the common form shows one.
  Object.assign(shell.host, { predicateRoots: ['block', 'rule'], editPredicate: (path: Path, root: 'block' | 'rule') => parts.open(path, `${short(shell.id)} ${label(String(path.at(-1)))}`, 'worldPredicates', root) });
  const scroll = left.scrollTop, active = document.activeElement as HTMLElement | null, focus = active && left.contains(active) ? active.dataset.path ?? active.dataset.field : undefined;
  follow = [];
  picker.show();
  parts.tell();
  left.replaceChildren(h('h2', { class: 'feature-title' }, isPlaced() ? 'Placed Feature' : isStates() ? 'Provider' : 'Feature'), ...(isPlaced() ? placedPanel([]) : isStates() ? statesPanel() : shapePanel([])));
  body.classList.add('feature');
  if (!right.childElementCount) buildView();
  if (left.parentElement !== body) body.replaceChildren(picker.el, left, between, right);
  share();
  look();
  showTools();
  left.scrollTop = scroll;
  if (focus) { const el = left.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"], [data-field="${CSS.escape(focus)}"]`); if (el && el.getAttribute('role') !== 'combobox') el.focus({ preventScroll: true }); }
  lookFor(blocksIn(shell.draft));
  ask();
}
/** All blocks that are written in the file, for their pictures. */
function* blocksIn(v: unknown): Generator<Block> {
  if (Array.isArray(v)) for (const x of v) yield* blocksIn(x);
  else if (v && typeof v === 'object') { const s = stateOf(v as Val); if (s) yield s; for (const [k, x] of Object.entries(v)) if (typeof x === 'string' && /state|provider|block|data|contents|rim$/.test(k)) { if (/^[a-z0-9_:/.-]+$/.test(x)) yield { id: full(x) }; } else yield* blocksIn(x); }
}

worldPage({
  resource: (now) => (placedIn(now) ? 'worldgen/placed_feature' : statesIn(now) ? 'worldgen/block_state_provider' : inline(now.version) ? 'worldgen/feature' : 'worldgen/configured_feature'),
  start(now) { shell = now; if (isStates()) return clone(preset(game.states, 'flower_plain', now.version) ?? { type: 'minecraft:simple_state_provider', state: { Name: 'minecraft:stone' } }) as Obj; return clone(preset(isPlaced() ? game.placed : game.shapes, isPlaced() ? 'ore_redstone' : 'oak', now.version)!) as Obj; },
  draw,
  follow(now) { shell = now; parts.tell(); for (const f of follow) f(); picker.show(); lookFor(blocksIn(shell.draft)); soon(); },
  reveal(path) { for (let i = 1; i <= path.length; i++) open.add(key(path.slice(0, i))); },
  receive(m, now) {
    shell = now;
    if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); return; }
    if (parts.receive(m)) return;
    if (m.type === 'looks') { void shelf.add(m as unknown as Looks).then(() => { for (const f of follow) f(); view.draw(); soon(); }); return; }
    if (m.type === 'stale' && m.kind in files) { asked.delete(m.kind + m.id); ask(); return; }
    if (m.type === 'copied') { const replace = (v: Val): Val => (typeof v === 'string' ? (full(v) === m.from ? m.to : v) : Array.isArray(v) ? v.map(replace) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' ? x : replace(x as Val)])) as Obj : v); shell.change(replace(shell.draft) as Obj); return; }
    if (m.type !== 'files') return;
    let changed = false;
    for (const kind of Object.keys(files) as Kind[]) for (const [id, v] of Object.entries((m[kind] ?? {}) as Record<string, Val | null>)) { if (JSON.stringify(files[kind].get(id) ?? null) !== JSON.stringify(v)) changed = true; files[kind].set(id, v); }
    if (!changed) return;
    changes++;
    ask();
    if (left.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) { soon(); return; }
    redraw();
  },
});
