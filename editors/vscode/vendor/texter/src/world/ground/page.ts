/** The page of Noise SettER and of DimensionER, also for rules and conditions in files of their own: its parts at the left, each with its values below, and at the right the world they make. */
import { stepper } from '../../item/webview/keys.ts';
import { Shelf } from '../feature/view.ts';
import { Skins } from '../chunks/skins.ts';
import type { Looks } from '../feature/looks.ts';
import { Works } from '../seeds/works.ts';
import type { WorldFiles } from '../seeds/protocol.ts';
import { lookOf, sceneOf, worldOf, type Scene } from '../seeds/world.ts';
import type { SeedWorld } from '../seeds/search.ts';
import { worldSeed } from '../structure/random.ts';
import type { Template } from '../structure/template.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { exactly } from '../seeds/exact.ts';
import { fileOf, PREVIEW, previewOf, withFiles } from '../real/preview.ts';
import { LENS } from '../chunks/camera.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Field, Issue, Resolved } from '../../item/core/engine.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { form } from '../../item/webview/form.ts';
import BIOMES from '../../../data/world/biomes.json';
import WARMTHS from '../../../data/world/warmths.json';
import CLIMATES from '../../../data/world/climates.json';
import TYPES from '../../../data/world/dimensions.json';
import PRESETS from '../../../data/world/presets.json';
import REALMS from '../../../data/world/realms.json';
import TAGS from '../../../data/world/tags.json';
import DENSITIES from '../../../data/world/densities.json';
import NOISES from '../../../data/world/noises.json';
import RULES from '../../../data/world/rules.json';
import SETTINGS from '../../../data/world/settings.json';
import { all, boxed, formFor, refsOf as functionRefs } from '../density/core.ts';
import { compile, type Compiled, type Problem } from '../density/evaluate.ts';
import { stageOf } from '../chunks/stage.ts';
import { heat, tint, type Style } from '../density/mesh.ts';
import { layerOf } from '../tiles/build.ts';
import { Sheets, type Sheet, type Told } from '../tiles/sheet.ts';
import { BELOW, LEFT, placeAt, shade, type Cut, type Plane } from '../density/views.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { slider } from '../webview/slider.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { mixed, SKIES, skyOf, withBiome, type Sky } from '../chunks/sky.ts';
import type { Look, WorldSpec } from '../chunks/build.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { coordinate as placeField } from '../webview/coordinate.ts';
import { paces, walk } from '../webview/walk.ts';
import { colorOf } from './colors.ts';
import { Ground, shapeOf, type Lookup } from './ground.ts';
import { Climates, entryOf, listOf, PARAMETERS, placesOf, remembering, type Entry, type Places, type Reports } from '../realm/climate.ts';
import { biomeColor } from '../realm/colors.ts';
import { unpacked } from '../biome/core.ts';
import { heightOf, layerAt, layersOf, settingsOf } from '../realm/flat.ts';
import { dimensionsIn, inward, OVERWORLD, outward, partOf as presetPart, presetKind, type PresetKind } from '../preset/part.ts';
import { presetPanel, titled } from '../preset/panel.ts';
import { generatorOf, realmPanel, sourceOf } from '../realm/panel.ts';
import { blockOf, blockState, make, refsOf, ruleKey, textOf, unreached } from './rules.ts';
import { ruleList } from './list.ts';
import { nameFor } from '../webview/known.ts';
import { Parts } from '../webview/parts.ts';

type Struct = Extract<Resolved, { kind: 'struct' }>;
const presets = SETTINGS as unknown as Presets, functions = DENSITIES as unknown as Presets, noises = NOISES as unknown as Presets, rules = RULES as unknown as Presets, biomeFiles = unpacked(BIOMES as never), warmths = WARMTHS as Record<string, number>, types = TYPES as unknown as Presets, realms = REALMS as unknown as Presets, reports = CLIMATES as unknown as Reports;
function keep(key: string, value?: string): string | null {
  try { if (value !== undefined) localStorage.setItem('ground.' + key, value); return localStorage.getItem('ground.' + key); } catch { return null; }
}
const PARTS = { base: 'base', geometry: 'cube', router: 'router', rules: 'layers', spawn: 'target' } as const, MODES = ['layers', 'world', 'biomes', 'section', 'density', 'climate'] as const;
type Part = keyof typeof PARTS;
type Mode = (typeof MODES)[number];
let part: Part = (Object.keys(PARTS) as Part[]).find((p) => p === keep('part')) ?? 'base', mode: Mode = MODES.find((m) => m === keep('mode')) ?? 'world';
let seed = keep('seed') ?? '0', biome = keep('biome') ?? '';
/** What the page draws: noise settings, or those of the game around the rule or the condition that the file is. */
let shell: Shell;
type What = 'settings' | 'rule' | 'condition' | 'realm';
/** The file as it is, where the page draws something around it. */
let outer: Shell;
/** Of a preset the page draws a dimension: `outer` is that one, as if it were a file, and `whole` is the file. */
let whole_: Shell, presetIs: PresetKind | undefined, presetPart_: Shell | undefined, dimension: string | undefined;
const dimensionNow = (): string | undefined => { if (presetIs === 'flat') return OVERWORLD; const all = dimensionsIn(whole_.draft); return dimension !== undefined && all.includes(dimension) ? dimension : all[0]; };
let what: What = 'settings', world = keep('world') ?? '', facade: Shell | undefined, wrapped: { of: Obj; by: string; all: Obj } | undefined;
const whatOf = (file: string): What => (/[\\/]worldgen[\\/]material_rule[\\/]/.test(file) ? 'rule' : /[\\/]worldgen[\\/]material_condition[\\/]/.test(file) ? 'condition' : presetKind(file) || /(^|[\\/])data[\\/][^\\/]+[\\/]dimension[\\/]/.test(file) ? 'realm' : 'settings');
/** Where the file is in the settings that are drawn. */
const inside = (version = shell.version): Path => (what === 'settings' || what === 'realm' ? [] : what === 'rule' ? [ruleKey(version)] : [ruleKey(version), 'if_true']);
/** Where a condition holds there is this block. */
const MARK = 'minecraft:lime_concrete';
/** The world of the game that a rule is shown in. */
const worldNow = (now: Shell) => (preset(presets, world, now.version) ? world : /nether/.test(now.id) ? 'nether' : /(^|[:/_])end($|[/_])/.test(now.id) ? 'end' : 'overworld');
function around(given: Shell): Shell {
  what = whatOf(given.file);
  whole_ = given;
  presetIs = presetKind(given.file);
  const now = outer = presetIs ? presetPart_ ??= presetPart(given, presetIs, dimensionNow) : given;
  if (what === 'settings') return now;
  return (facade ??= {
    get saved() { return outer.saved; },
    get draft() {
      if (what === 'realm') { const by = `${now.version} ${revision} ${partsAt}`; if (wrapped?.of !== now.draft || wrapped.by !== by) wrapped = { of: now.draft, by, all: realmSettings() }; return wrapped.all; }
      const by = now.version + worldNow(now);
      if (wrapped?.of !== now.draft || wrapped.by !== by) wrapped = { of: now.draft, by, all: { ...preset(presets, worldNow(now), now.version)!, [ruleKey(now.version)]: what === 'rule' ? now.draft : { type: 'minecraft:condition', if_true: now.draft, then_run: { type: 'minecraft:block', result_state: blockState(MARK, now.version) } } } };
      return wrapped.all;
    },
    get engine() { return now.engine; }, get version() { return now.version; }, get id() { return now.id; }, get file() { return now.file; }, get issues() { return now.issues; }, set issues(x) { now.issues = x; },
    host: now.host, rootOf: now.rootOf, recheck: now.recheck,
    root() { return now.rootOf('worldgen/noise_settings', this.draft); },
    change(next, redraw, hold) {
      if (what === 'realm') return;
      const own = get(next, inside(now.version)) as Val | undefined;
      // A file is no ID: that of a rule is in a list then.
      if (isObj(own)) now.change(own, redraw, hold); else if (what === 'rule') now.change({ ...make('sequence', now.version) as Obj, sequence: own === undefined ? [] : [own] }, redraw, hold); else setTimeout(() => redrawAll());
    },
    set(path, value, redraw) { this.change(set(this.draft, path, value) as Obj, redraw); },
    send(m) { const n = inside(now.version).length; now.send((m as Obj).type === 'editDensity' ? { ...(m as Obj), path: ((m as Obj).path as Path).slice(n) } : m); },
  });
}
const redrawAll = () => redraw();
/** The game's own files of the same sort. */
const ownPresets = (): Presets => (what === 'settings' ? presets : presetIs ? Object.fromEntries(Object.entries(PRESETS as unknown as Presets).filter(([k]) => k.startsWith('flat/') === (presetIs === 'flat')).map(([k, v]) => [k.replace(/^flat\//, ''), v])) : what === 'realm' ? realms : Object.fromEntries(Object.entries(rules).filter(([k]) => k.startsWith('condition/') === (what === 'condition')).map(([k, v]) => [k.replace(/^condition\//, ''), v])));
const modesNow = (): readonly Mode[] => MODES.filter((m) => (m === 'layers' ? presetIs === 'flat' : what === 'settings' ? m !== 'biomes' : what === 'realm' && generatorOf(outer.draft) === 'noise' ? m !== 'density' : m === 'world' || m === 'section'));

// ---- dimensions ---------------------------------------------------------------------------------------------

const typeOf = (): Obj => { const v = outer.draft.type, id = typeof v === 'string' ? full(v) : 'minecraft:overworld', t = files.types.get(id) ?? (id.startsWith('minecraft:') ? preset(types, short(id), outer.version) : undefined); return isObj(t) ? t : preset(types, 'overworld', outer.version)!; };
const heights = () => { const t = typeOf(); return { bottom: num(t.min_y) ?? -64, height: num(t.height) ?? 384 }; };
/** The noise settings that a dimension names or has. */
function ownSettings(): Obj | undefined {
  const v = get(outer.draft, ['generator', 'settings']) as Val | undefined;
  if (typeof v !== 'string') return isObj(v) ? v : undefined;
  const id = full(v), s = files.settings.get(id) ?? (id.startsWith('minecraft:') ? preset(presets, short(id), outer.version) : undefined);
  return isObj(s) ? s : undefined;
}
/** Those that the world of the dimension is drawn from: not beyond the heights of the dimension, and of a flat world nothing but these. */
function realmSettings(): Obj {
  const { bottom, height } = heights();
  if (generatorOf(outer.draft) !== 'noise') return settingsOf(bottom, height);
  const s = ownSettings() ?? preset(presets, 'overworld', outer.version)!, own = shapeOf(s, outer.version), low = Math.max(own.bottom, bottom), high = Math.min(own.top, bottom + height);
  return { ...s, noise: { ...(isObj(s.noise) ? s.noise : {}), min_y: low, height: Math.max(16, high - low) } };
}
const layers = () => (generatorOf(outer.draft) === 'flat' ? layersOf(get(outer.draft, ['generator', 'settings']) as Val | undefined) : []);
let climates: { of: unknown; made: Climates | undefined } = { of: undefined, made: undefined };
/** The entries of the source of the biomes: those in the file, or a list of the game. */
function climatesNow(): Climates | undefined {
  const source = get(outer.draft, ['generator', 'biome_source']) as Val | undefined;
  if (sourceOf(outer.draft) !== 'multi_noise' || !isObj(source)) return undefined;
  const of = typeof source.preset === 'string' ? listOf(reports, source.preset, outer.version) : source.biomes;
  if (of !== climates.of) climates = { of, made: Array.isArray(of) ? new Climates(typeof source.preset === 'string' ? of as Entry[] : (of as Val[]).map(entryOf)) : undefined };
  return climates.made;
}
let where: { places: Places; biome: (x: number, y: number, z: number) => string; id: string } | undefined, count = 0;
/** The biomes of the dimension at each place. */
function biomesNow() {
  if (where) return where;
  const generator = isObj(outer.draft.generator) ? outer.draft.generator : {}, settings = isObj(generator.settings) ? generator.settings : {}, source: Val | undefined = generatorOf(outer.draft) === 'noise' ? generator.biome_source : { type: 'minecraft:fixed', biome: typeof settings.biome === 'string' ? settings.biome : 'minecraft:plains' };
  const places = placesOf(source, climatesNow(), (name) => ready(['noise_router', name], 8).at, tagged);
  return (where = { places, biome: remembering((x, y, z) => places.at(x, y, z)), id: String(++count) });
}
/** The biomes of a tag: those of the game, and what the data pack adds or has in their place. */
function tagged(tag: string, seen = new Set<string>()): string[] {
  if (seen.has(tag)) return [];
  seen.add(tag);
  const own = files.tags.get(tag), game = tag.startsWith('minecraft:') ? preset(TAGS as unknown as Presets, short(tag), outer.version)?.values : undefined, values = [...(isObj(own) && own.replace === true ? [] : Array.isArray(game) ? game : []), ...(isObj(own) && Array.isArray(own.values) ? own.values : [])];
  return [...new Set(values.map((v) => String(isObj(v) ? v.id : v)).flatMap((v) => (v.startsWith('#') ? tagged(full(v.slice(1)), seen) : [full(v)])))];
}
let atHeight: 'surface' | 'y' = 'surface';
const heightAsked = () => (atHeight === 'y' ? cut.y : undefined);
const PROBLEMS = () => CLIMATE.flatMap((k) => ready(['noise_router', k], 8).problems);
/** The sources of biomes that are open in Biome SourcER: of a preset, those of all its dimensions. */
const sources = new Parts(() => whole_);
let sourceLater: ReturnType<typeof setTimeout> | undefined;
const panel = realmPanel({
  shell: () => outer, redraw: () => redraw(), home: () => home(),
  file: (kind, id) => files[kind].get(id) ?? undefined, game: (kind, id) => vanilla(kind === 'types' ? types : kind === 'biomes' ? biomeFiles : presets, id),
  climates: () => climatesNow(), bottom: () => heights().bottom,
  editSource: () => sources.open(presetIs ? outward(presetIs, dimensionNow() ?? OVERWORLD, ['generator', 'biome_source']) : ['generator', 'biome_source'], short(outer.id), 'biomeSources', 'biomeSource'),
  start: (kind) => (kind === 'noise' ? preset(realms, 'overworld', outer.version)!.generator : kind === 'flat' ? preset(realms, 'flat/classic_flat', outer.version)!.generator : { type: 'minecraft:debug' }) as Obj,
});
/** What PresetER has above that. */
const preset_ = presetPanel({
  shell: () => whole_, kind: () => presetIs!, dimension: () => dimensionNow(), redraw: () => redraw(),
  choose(to) { if (to === dimensionNow()) return; dimension = to; forget(); home(); },
  start: (id) => clone(preset(realms, id.replace(/^minecraft:/, ''), outer.version) ?? preset(realms, 'overworld', outer.version)!) as Obj,
  tag: (id) => files[presetIs === 'world' ? 'worldTags' : 'flatTags'].get(id),
});
/** A command that goes to the middle of the picture, on the ground there. */
const command = () => { const g = groundFor(1), y = g.surfaceOf(cut.x, cut.z).y; return `/execute in ${outer.id} run tp @s ${cut.x} ${Math.max(y, g.shape.sea - 1, g.shape.bottom) + 1} ${cut.z}`; };
/** In these there is only a look from above. */
const cutNow = (): Cut => (mode === 'biomes' || mode === 'climate' ? { ...cut, plane: 'xz' } : cut);
const key = (p: Path) => JSON.stringify(p), at = (p: Path) => get(shell.draft, p) as Val | undefined;
/** What editors of its functions have not saved yet, and the settings with that: the pictures show them. */
let parts: { path: Path; json: Val }[] = [], partsAt = 0;
const live = (): Obj => parts.reduce<Obj>((all, p) => (get(all, p.path) === undefined ? all : set(all, p.path, p.json) as Obj), shell.draft);
/** The function that is shown as values, and the rule whose blocks are brought out. */
let target: Path = ['noise_router', 'final_density'], lit: Path | undefined;
const put = (path: Path, value: Val | undefined, redraw = true, hold?: string) => shell.change(set(shell.draft, path, value) as Obj, redraw, hold);
const button = (cls: string, title: string, onclick: (e: MouseEvent) => void, ...content: (Node | string)[]) => { const b = h('button', { type: 'button', class: cls, title, 'aria-label': title, onclick }); b.append(...content); return b; };

// ---- what other files have ----------------------------------------------------------------------------------

const KINDS = ['functions', 'noises', 'rules', 'conditions', 'biomes', 'settings', 'types', 'tags', 'worldTags', 'flatTags'] as const;
type Kind = (typeof KINDS)[number];
const files = Object.fromEntries(KINDS.map((k) => [k, new Map<string, Val | null>()])) as Record<Kind, Map<string, Val | null>>;
let asked = new Set<string>(), revision = 0, late = false;
let asking: ReturnType<typeof setTimeout> | undefined;
const vanilla = (all: Presets, id: string, folder = '') => (id.startsWith('minecraft:') ? preset(all, folder + short(id), shell.version) as Val | undefined : undefined);
const lookup = (step: number): Lookup => ({
  form: formFor(shell.version), version: shell.version, seed, step,
  functionOf: (id) => files.functions.get(id) ?? vanilla(functions, id), noiseOf: (id) => { const v = files.noises.get(id) ?? vanilla(noises, id); return isObj(v) ? v : undefined; },
  ruleOf: (id) => files.rules.get(id) ?? vanilla(rules, id), conditionOf: (id) => files.conditions.get(id) ?? vanilla(rules, id, 'condition/'),
  ...(what === 'realm' && generatorOf(outer.draft) !== 'noise' ? { flat: { at: layerAt(layers(), heights().bottom), hits: layers().map((l, i) => ({ block: l.block, path: ['generator', 'settings', 'layers', i] })) } } : {}),
  warmth: (id) => { const v = files.biomes.get(id); return (isObj(v) ? num(v.temperature) : undefined) ?? warmths[short(id)] ?? 0.5; },
});
function ask() { clearTimeout(asking); asking = setTimeout(askNow, 120); }
/** Asks for the files that are named and not known yet, also by those that are. */
function askNow() {
  const want = Object.fromEntries(KINDS.map((k) => [k, [] as string[]])) as Record<Kind, string[]>, seen = new Set<string>(), world = lookup(1);
  const need = (kind: Kind, id: string): boolean => { const k = kind + id; if (!asked.has(k)) { asked.add(k); want[kind].push(id); } if (seen.has(k)) return false; seen.add(k); return true; };
  const rule = (v: Val | undefined, condition = false) => {
    const refs = refsOf(v, undefined, condition);
    for (const id of refs.noises) need('noises', id);
    for (const f of refs.functions) density(f);
    for (const id of refs.rules) if (need('rules', id)) rule(world.ruleOf(id));
    for (const id of refs.conditions) if (need('conditions', id)) rule(world.conditionOf(id), true);
  };
  const density = (v: Val | undefined) => { const refs = functionRefs(v, world.form); for (const id of refs.noises) need('noises', id); for (const id of refs.functions) if (need('functions', id)) density(world.functionOf(id)); };
  if (presetIs) { const kind = presetIs === 'world' ? 'worldTags' as const : 'flatTags' as const, tags = (id: string, seen = new Set<string>()) => { if (seen.has(id)) return; seen.add(id); need(kind, id); const v = files[kind].get(id); if (isObj(v) && Array.isArray(v.values)) for (const x of v.values.map((y) => String(isObj(y) ? y.id : y))) if (x.startsWith('#')) tags(full(x.slice(1)), seen); }; for (const id of presetIs === 'world' ? ['minecraft:normal', 'minecraft:extended'] : ['minecraft:visible']) tags(id); }
  if (what === 'realm') {
    const settings = get(outer.draft, ['generator', 'settings']);
    if (typeof outer.draft.type === 'string') need('types', full(outer.draft.type));
    if (typeof settings === 'string') need('settings', full(settings));
    const checkers = get(outer.draft, ['generator', 'biome_source', 'biomes']), tags = (id: string, seen = new Set<string>()) => { if (seen.has(id)) return; seen.add(id); need('tags', id); const v = files.tags.get(id); if (isObj(v) && Array.isArray(v.values)) for (const x of v.values.map((y) => String(isObj(y) ? y.id : y))) if (x.startsWith('#')) tags(full(x.slice(1)), seen); };
    if (typeof checkers === 'string' && checkers.startsWith('#')) tags(full(checkers.slice(1)));
    for (const id of new Set([...(climatesNow()?.entries.map((e) => e.biome) ?? []), ...[get(outer.draft, ['generator', 'biome_source', 'biome']), get(outer.draft, ['generator', 'settings', 'biome']), ...(Array.isArray(checkers) ? checkers : [])].filter((x): x is string => typeof x === 'string').map(full)])) need('biomes', id);
  }
  const all = live();
  if (what !== 'realm' || generatorOf(outer.draft) === 'noise') for (const r of routes()) density(get(all, r.path) as Val | undefined);
  rule(all[ruleKey(shell.version)]);
  if (what !== 'realm') need('biomes', full(biomeNow()));
  if (KINDS.some((k) => want[k].length)) shell.send({ type: 'files', ...want });
}

// ---- the parts ----------------------------------------------------------------------------------------------

const picker = presetPicker({ files: () => ownPresets(), version: () => shell.version, json: () => { const v = what === 'settings' ? shell.draft : what === 'realm' ? whole_.draft : outer.draft, own = presetIs === 'flat' ? get(v, ['settings', 'structure_overrides']) : undefined; return !isObj(v) ? {} : Array.isArray(own) ? set(v, ['settings', 'structure_overrides'], [...own].sort()) as Obj : v; }, choose(next) { lit = undefined; biome = ''; if (what === 'settings' || what === 'realm') { whole_.change(next); home(); } else put(inside(), next); } });
/** In PresetER the dimensions are at the left, and the one that is edited is below its picture. */
const own_ = h('div', { class: 'part-values preset-own' }), typing = () => left.contains(document.activeElement) || values.contains(document.activeElement);
const nav = h('nav', { class: 'part-list', role: 'tablist' }), values = h('div', { class: 'part-values' }), left = h('section', { class: 'ground-parts' }, nav, values), right = h('section', { class: 'noise-view' });
const partName = (p: Part) => ({ base: tr('ground.base'), geometry: 'Noise Geometry', router: 'Noise Router', rules: 'Surface Rules', spawn: 'Spawn Target' })[p];
const partOf = (path: Path): Part => { const k = String(path[0]); return k === 'noise' ? 'geometry' : k === 'noise_router' || k === 'aquifers' || k === 'debug_functions' ? 'router' : k === ruleKey(shell.version) ? 'rules' : k === 'spawn_target' ? 'spawn' : 'base'; };
const redraw = () => draw(shell, left.parentElement!);
const structAt = (path: Path): Struct | undefined => {
  let r = shell.engine.resolve(shell.root(), shell.draft);
  for (const k of path) { const f: Field | undefined = r.kind === 'struct' ? r.fields.find((x) => x.key === k) : undefined; if (!f) return undefined; r = shell.engine.resolve(f.type, get(shell.draft, path.slice(0, path.indexOf(k) + 1))); }
  return r.kind === 'struct' ? r : undefined;
};
const fieldAt = (path: Path) => structAt(path.slice(0, -1))?.fields.find((f) => f.key === path.at(-1));

/** A value with its name above it, and its key beside that. */
function labelled(path: Path, name: string, control: HTMLElement, about?: string): HTMLElement {
  return h('div', { class: 'dim-field field-of' }, h('div', { class: 'dim-label', title: about ?? fieldAt(path)?.desc ?? '' }, h('span', {}, name), h('code', {}, String(path.at(-1)))), control);
}
function check(path: Path, name: string): HTMLElement {
  const box = h('input', { type: 'checkbox', checked: at(path) === true, 'data-path': key(path), onchange: () => put(path, box.checked) });
  return h('div', { class: 'dim-field' }, h('label', { class: 'round-check', title: [path.at(-1), fieldAt(path)?.desc].filter(Boolean).join('\n\n') }, box, name));
}
/** A block by its ID, with its color, and its states below. */
function blockField(path: Path, value: Val | undefined): HTMLElement {
  const id = blockOf(value) ?? '', dot = h('i', { class: 'swatch' }), paintDot = (v: string) => { dot.style.background = v ? `rgb(${colorOf(full(v)).join(',')})` : 'none'; };
  paintDot(id);
  const states = shell.engine.data.blockStates(id) ?? {}, names = isObj(value) && 'Name' in value ? ['Name', 'Properties'] : ['id', 'properties'], own = isObj(value) && isObj(value[names[1]]) ? value[names[1]] as Obj : {};
  // Without states, an ID is enough where the version takes one.
  const write = (block: string, props: Obj): Val => (typeof value === 'string' && !Object.keys(props).length ? block : { [typeof value === 'string' ? 'id' : names[0]]: block, ...(Object.keys(props).length ? { [typeof value === 'string' ? 'properties' : names[1]]: props } : {}) });
  return h('div', { class: 'block-field' }, h('div', { class: 'block-id' }, dot, combo(id, () => shell.engine.data.ids('block').map((v) => ({ value: v })), {
    'data-path': key(path), 'aria-label': tr('ground.block'),
    onvalue: (v, done) => { const next = v.trim(); if (next && next !== id) { paintDot(next); put(path, write(next, {}), false, 'block ' + key(path)); } if (done) setTimeout(redraw); },
  })), Object.keys(states).length ? h('div', { class: 'block-states' }, ...Object.entries(states).map(([k, options]) => {
    const pick = h('select', { 'aria-label': k, onchange: () => { const { [k]: _, ...rest } = own; put(path, write(id, pick.value ? { ...rest, [k]: pick.value } : rest)); } }, h('option', { value: '' }, '–'), ...options.map((o) => h('option', { value: o }, o)));
    pick.value = typeof own[k] === 'string' ? own[k] as string : '';
    return h('label', { class: 'field-of small-field' }, h('span', {}, k), pick);
  })) : undefined);
}
const whole = (path: Path, name: string, range: [number, number], or = 0) => slider(name, num(at(path)) ?? or, [...range, 1], path, (v) => put(path, v, false, 'n ' + key(path)));

function base(): HTMLElement[] {
  const has = (k: string) => fieldAt([k]);
  return [
    whole(['sea_level'], tr('ground.seaLevel'), [-64, 320], 63),
    ...(has('default_block') ? [labelled(['default_block'], tr('ground.defaultBlock'), blockField(['default_block'], at(['default_block'])))] : []),
    labelled(['default_fluid'], tr('ground.defaultFluid'), blockField(['default_fluid'], at(['default_fluid']))),
    ...([['aquifers_enabled', tr('ground.aquifers')], ['ore_veins_enabled', tr('ground.oreVeins')], ['disable_mob_generation', tr('ground.noMobs')], ['legacy_random_source', tr('ground.legacyRandom')]] as const).filter(([k]) => has(k)).map(([k, name]) => check([k], name)),
  ];
}
function geometry(): HTMLElement[] {
  const has = (k: string) => fieldAt(['noise', k]), bottom = num(at(['noise', 'min_y'])) ?? 0, high = num(at(['noise', 'height'])) ?? 0;
  /** Only every sixteenth height is right. */
  const height = (k: string, name: string, low: number, most: number) => { const el = whole(['noise', k], name, [low, most]); el.querySelector<HTMLInputElement>('input[type=range]')!.step = '16'; return el; };
  const size = (k: string, name: string) => { const path: Path = ['noise', k], pick = h('select', { 'data-path': key(path), onchange: () => put(path, Number(pick.value)) }, ...[1, 2, 3, 4].map((n) => h('option', { value: String(n) }, tr('ground.cell', n * 4)))); pick.value = String(num(at(path)) ?? 1); return labelled(path, name, pick); };
  return [
    height('min_y', tr('ground.minY'), -64, 320), height('height', tr('ground.height'), 0, 384),
    h('p', { class: 'hint', id: 'span' }, tr('ground.span', bottom, bottom + high - 1)),
    ...(has('size_horizontal') ? [size('size_horizontal', tr('ground.sizeHorizontal')), size('size_vertical', tr('ground.sizeVertical'))] : []),
  ];
}

/** The functions of the settings, in groups. */
const GROUPS: [string, Path[]][] = [
  ['terrain', ['final_density', 'chunk_surface_level', 'preliminary_surface_level', 'initial_density_without_jaggedness'].map((k) => ['noise_router', k])],
  ['climate', ['temperature', 'vegetation', 'continents', 'erosion', 'depth', 'ridges'].map((k) => ['noise_router', k])],
  ['water', [...['barrier', 'fluid_level_floodedness', 'fluid_level_spread', 'lava'].map((k) => ['noise_router', k]), ...['barrier', 'fluid_level_floodedness', 'fluid_level_spread', 'lava', 'exclusion', 'surface_level'].map((k) => ['aquifers', k])]],
  ['ores', ['vein_toggle', 'vein_ridged', 'vein_gap'].map((k) => ['noise_router', k])],
];
const CLIMATE = GROUPS[1][1].map((p) => p[1] as string);
function routes(): { path: Path; group: string }[] {
  const known = new Map<string, Set<string>>();
  for (const k of ['noise_router', 'aquifers']) known.set(k, new Set(k === 'aquifers' && !isObj(at([k])) ? [] : structAt([k])?.fields.map((f) => f.key) ?? []));
  return GROUPS.flatMap(([group, paths]) => paths.filter(([a, b]) => known.get(a as string)!.has(b as string)).map((path) => ({ path, group })));
}
function eye(path: Path): HTMLElement {
  const b = button('icon eye', tr('ground.show'), () => { target = path; mode = 'density'; keep('mode', mode); view(); }, icon('eye'));
  b.dataset.eye = key(path);
  return b;
}
/** The way to the function of an ID: to its file, or, of one of the game, to what it is, which is written into this file for that. */
function editFunction(path: Path, value: string): HTMLElement | undefined {
  const id = full(value), text = (title: string, onclick: () => void) => h('button', { type: 'button', class: 'secondary textER', title, onclick }, tr('ground.editInDensitER'));
  if (files.functions.get(id) != null) return text(id, () => shell.send({ type: 'open', kind: 'functions', id }));
  // One that is only the ID of another one is that one.
  let own = vanilla(functions, id);
  for (let i = 0; typeof own === 'string' && i < 20; i++) own = lookup(1).functionOf(full(own));
  const contents = own;
  if (contents === undefined || contents === null || typeof contents === 'string') return undefined;
  return text(tr('ground.importTip', short(id)), () => { put(path, clone(boxed(contents, formFor(shell.version)))); shell.send({ type: 'editDensity', path }); });
}
/** Where the rules name a noise. */
function noisesOf(id: string, path: Path = [ruleKey(shell.version)], v = at(path)): Path[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => noisesOf(id, [...path, i], x));
  if (!isObj(v)) return [];
  return [...(typeof v.type === 'string' && short(v.type) === 'noise_threshold' && typeof v.noise === 'string' && full(v.noise) === id ? [[...path, 'noise']] : []), ...['sequence', 'if_true', 'then_run', 'invert'].flatMap((k) => (v[k] === undefined ? [] : noisesOf(id, [...path, k], v[k] as Val)))];
}
/** The way to a noise in NoisER, as in DensitER. */
function editNoise(id: string): HTMLElement | undefined {
  const own = files.noises.get(id) != null, json = own ? undefined : vanilla(noises, id), many = own ? 0 : noisesOf(id).length;
  if (!own && json == null) return undefined;
  return h('button', { type: 'button', class: 'secondary textER', title: own ? id : tr('density.copyNoiseTip', short(id)), onclick: () => shell.send(own ? { type: 'open', kind: 'noises', id } : { type: 'copy', kind: 'noises', id, json }) }, tr('density.openNoise'), many > 1 ? ` (${many})` : '');
}
/** One function: its ID or a number, or the way to what is written out here. */
function route(path: Path): HTMLElement {
  const v = at(path), inline = isObj(v), id = typeof v === 'string' ? full(v) : undefined;
  const open = id ? editFunction(path, id) : undefined;
  const control = inline ? h('div', { class: 'union-row' }, h('button', { type: 'button', class: 'secondary textER', 'data-path': key(path), onclick: () => shell.send({ type: 'editDensity', path }) }, tr('ground.editInDensitER')), h('small', { class: 'hint' }, `(${all(v, formFor(shell.version)).length})`), h('span', { class: 'grow' }), button('icon danger', tr('ground.toZero'), () => put(path, 0), '✕'))
    : h('div', { class: 'id-field' }, combo(v === undefined ? '' : String(v), () => shell.engine.data.ids('worldgen/density_function').map((x) => ({ value: x })), {
      'data-path': key(path), 'aria-label': String(path[1]),
      onvalue: (text, done) => { const t = text.trim(), next: Val = t !== '' && Number.isFinite(Number(t)) ? Number(t) : t; if (t && next !== at(path)) put(path, next, false, 'id ' + key(path)); if (done) setTimeout(redraw); },
    }), open, typeof v === 'string' || !fieldAt(path) ? undefined : button('icon', tr('ground.writeOut'), () => { put(path, { type: 'minecraft:constant', [formFor(shell.version) === 'new' ? 'value' : 'argument']: num(v) ?? 0 }); }, '+'));
  return h('div', { class: 'route', 'data-field': key(path) }, h('div', { class: 'route-head' }, h('code', { title: named('ground.route.', String(path[1])) }, String(path[1])), h('span', { class: 'grow' }), eye(path)), h('div', { class: 'field-of' }, control), h('small', { class: 'hint' }, named('ground.route.', String(path[1]))));
}
function router(): HTMLElement[] {
  const list = routes(), aquifers = fieldAt(['aquifers']), debug = fieldAt(['debug_functions']);
  return [...GROUPS.flatMap(([g]) => {
    const own = list.filter((r) => r.group === g), there = g === 'water' && aquifers ? h('label', { class: 'round-check' }, (() => { const box = h('input', { type: 'checkbox', checked: isObj(at(['aquifers'])), onchange: () => put(['aquifers'], box.checked ? clone(preset(presets, 'overworld', shell.version)!.aquifers!) : undefined) }); return box; })(), tr('ground.aquifers')) : undefined;
    return own.length || there ? [h('h3', {}, named('ground.group.', g)), ...(there ? [there] : []), ...own.map((r) => route(r.path))] : [];
  }), ...(debug ? [h('details', { class: 'debug' }, h('summary', {}, `Debug Functions (${Array.isArray(at(['debug_functions'])) ? (at(['debug_functions']) as Val[]).length : 0})`), at(['debug_functions']) === undefined ? h('button', { type: 'button', class: 'secondary', onclick: () => put(['debug_functions'], []) }, '+ ' + tr('dimension.add')) : form(shell.host, debug.type, ['debug_functions']))] : [])];
}
const rulesOf = ruleList({
  shell: () => shell, button, put, redraw: () => redraw(), blockField, lit: () => lit,
  light(path) { lit = lit && key(lit) === key(path) ? undefined : path; if (mode !== 'world' && mode !== 'section') { mode = 'world'; keep('mode', mode); } redraw(); },
  editFunction, editNoise, known: (kind, id) => files[kind].get(id) != null, contents: (kind, id) => (kind === 'rules' ? lookup(1).ruleOf(id) : lookup(1).conditionOf(id)), whole: () => what !== 'settings',
});
const debugOpen = () => !!values.querySelector<HTMLDetailsElement>('.debug')?.open;

function draw(now: Shell, body: HTMLElement) {
  shell = now;
  if (what === 'rule' || what === 'condition') part = 'rules';
  if (!modesNow().includes(mode)) mode = 'world';
  if (at(target) === undefined) target = ['noise_router', 'final_density'];
  if (lit && at(lit) === undefined) lit = undefined;
  picker.show();
  const scroll = values.dataset.part === part ? left.scrollTop : 0, open = debugOpen(), active = document.activeElement as HTMLElement | null, focus = active && values.contains(active) ? active.dataset.path : undefined;
  const bad = new Set(shell.issues.filter((i) => i.severity === 'error').map((i) => partOf(i.path)));
  nav.replaceChildren(...(Object.keys(PARTS) as Part[]).map((p) => { const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(p === part), 'data-part': p, class: bad.has(p) ? 'has-error' : '', onclick: () => { part = p; keep('part', p); redraw(); } }); b.append(icon(PARTS[p]), h('span', { class: 'grow' }, partName(p)), icon('chevron')); return b; }));
  nav.hidden = what !== 'settings';
  const spawn = fieldAt(['spawn_target']);
  values.dataset.part = part;
  const down = right.scrollTop;
  if (presetIs) { own_.replaceChildren(...(presetIs === 'world' ? preset_.draw() : [])); values.replaceChildren(...(presetIs === 'flat' ? [h('h2', {}, 'Flat Preset'), panel.flat(), ...preset_.draw()] : dimensionNow() === undefined ? [] : [preset_.id(), ...panel.draw(true)]).filter((x): x is HTMLElement => !!x)); }
  else if (what === 'realm') values.replaceChildren(...panel.draw().filter((x): x is HTMLElement => !!x)); else values.replaceChildren(h('h2', {}, what === 'condition' ? tr('ground.condition') : partName(part)), ...(what === 'condition' ? [rulesOf.condition(inside())] : part === 'base' ? base() : part === 'geometry' ? geometry() : part === 'router' ? router() : part === 'rules' ? rulesOf.draw(ruleKey(shell.version)) : spawn ? [form(shell.host, spawn.type, ['spawn_target'])] : []));
  if (open) { const d = values.querySelector<HTMLDetailsElement>('.debug'); if (d) d.open = true; }
  if (!right.childElementCount) { if (presetIs === 'flat') mode = 'layers'; buildView(); home(false); if (presetIs === 'world') { left.append(own_); right.append(values); } }
  right.scrollTop = down;
  body.className = `noise density ground${what === 'realm' ? ' realm' : ''}${presetIs ? ` preset-${presetIs}` : ''}`;
  if (left.parentElement !== body) body.replaceChildren(picker.el, left, between, right, rulesOf.box);
  share();
  left.scrollTop = scroll;
  if (what === 'realm') { sources.tell(); panel.shown(); }
  if (focus) { const el = values.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"]`); if (el && el.getAttribute('role') !== 'combobox') el.focus({ preventScroll: true }); }
  rulesOf.follow();
  ask();
  view();
}
/** Between the parts and the picture: dragged, it gives one of them more room. */
const between: HTMLElement = divider((part) => share(part));
let wide = Number(keep('share'));
function share(to?: number | null) {
  if (to !== undefined) { wide = to === null ? 0 : Math.max(0.1, Math.min(0.9, to)); keep('share', String(wide)); }
  left.parentElement!.style.setProperty('--left', `${((wide || 0.38) * 100).toFixed(2)}%`);
  between.title = tr('world.divider');
  if (to !== undefined) soon();
}

// ---- the world ----------------------------------------------------------------------------------------------

const STYLES: Style[] = ['voxel', 'height', 'surface', 'slices'];
const cut: Cut = { plane: 'xy', x: 0, y: 64, z: 0, size: 256 }, scene = { size: 128, seamless: keep('seamless') !== 'off', style: STYLES.find((s) => s === keep('style')) ?? 'voxel', level: 0 }, turn: Turn = { yaw: 0.62, pitch: 0.5 };
/** Dry land of the game's worlds is where most biomes are; in the Nether and the End there are others. */
const biomeNow = () => biome || (blockOf(shell.draft.default_fluid) === 'minecraft:lava' ? 'minecraft:nether_wastes' : shell.draft[ruleKey(shell.version)] === 'minecraft:end' || /end_stone/.test(JSON.stringify(shell.draft[ruleKey(shell.version)] ?? '')) ? 'minecraft:the_end' : 'minecraft:plains');
/** To the height of the sea, or the middle of a world without one. */
function home(again = true) {
  const s = shapeOf(shell.draft, shell.version), sea = s.sea > s.bottom && s.sea < s.top ? s.sea : Math.round((s.bottom + s.top) / 2);
  Object.assign(cut, { x: 0, y: what === 'realm' && generatorOf(outer.draft) !== 'noise' ? s.bottom + heightOf(layers()) : sea, z: 0, size: Math.max(64, Math.min(1024, s.top - s.bottom)) });
  scene.size = 128;
  stage.home();
  if (again) { showTools(); soon(); }
}
const canvas = h('canvas', { class: 'noise-canvas cut', tabIndex: 0 }), spaceCanvas = h('canvas', { class: 'noise-canvas space', tabIndex: 0 }), climate = h('div', { class: 'climate-maps' }), modes = h('div', { class: 'noise-modes', role: 'tablist' });
const which = h('select', { id: 'target' }), worlds = h('select', { id: 'world' }), legend = h('div', { class: 'legend' }), spot = h('span', { class: 'hint' }), tools = h('div', { class: 'noise-tools' }), trouble = h('p', { class: 'hint warn' });
/** What there is of a world, as it can be asked for. */
const idNow = (lit?: Path) => { const { version } = shell, draft = live(); return [draft[ruleKey(version)], draft.default_block, draft.default_fluid, draft.sea_level, draft.aquifers, draft.aquifers_enabled, draft.noise_router, draft.noise, ...(what === 'realm' ? [outer.draft, files.types.size, files.tags.size] : [biomeNow()]), seed, revision, version, lit].map(nameFor).join(); };
let telling: ReturnType<typeof setTimeout> | undefined;
/** The blocks of the game. */
const shelf = new Shelf(), skins = new Skins(shelf, (blocks) => shell.send({ type: 'looks', version: shell.version, blocks }));
/** In DimensionER structures and features stand in the world too: for these all files of the data packs are needed. */
let worldFiles: WorldFiles | undefined, filesAsked = false, standing: { by: string; files: WorldFiles; world?: SeedWorld; scene?: Scene } | undefined;
function standingNow() {
  if (!worldFiles) return undefined;
  const by = idNow();
  if (standing?.by !== by) {
    const files = { ...worldFiles, dimensions: { ...worldFiles.dimensions, [shell.id]: outer.draft } }, numbered = String(worldSeed(seed));
    standing = { by, files };
    try { const w = worldOf(files, shell.version, shell.id); if (w) Object.assign(standing, { world: w, scene: sceneOf(w, files, shell.id, numbered) }); } catch { /* not one that can be used yet */ }
  }
  return standing;
}
const works = new Works({ skins, templates: (ids) => shell.send({ type: 'templates', version: shell.version, ids }), world: () => standingNow()?.world, files: () => standingNow()!.files, scene: () => standingNow()?.scene, id: idNow, seed: () => String(worldSeed(seed)), told: () => stage.draw() });
for (const k of ['structures', 'features'] as const) works.show[k] = keep('stand.' + k) !== 'off';
function worksNow() {
  if (what !== 'realm' || lit || scene.style !== 'voxel' || generatorOf(outer.draft) !== 'noise') return undefined;
  if (!filesAsked) { filesAsked = true; shell.send({ type: 'worldFiles' }); }
  return standingNow()?.scene ? works : undefined;
}
/** What the game needs to make the world as it is here now: the file that is edited, and for noise settings a dimension of their own with one biome. */
let looked: { by: string; is: ReturnType<typeof lookOf> } | undefined;
/** The preset itself is not what the world is made from here: one of the game stands in its place, as the game makes no world with one that is not finished. */
const presetFile = (): Record<string, string> => (presetIs ? { [fileOf(presetIs === 'world' ? 'worldgen/world_preset' : 'worldgen/flat_level_generator_preset', full(whole_.id))]: JSON.stringify(preset(PRESETS as unknown as Presets, presetIs === 'world' ? 'normal' : 'flat/classic_flat', shell.version)) } : {});
let exactBy: { by: string; is: { dimension: string; extra: Record<string, string>; files: WorldFiles } } | undefined;
function exactOf() {
  const by = [shell.version, what, shell.id, outer.draft, what === 'settings' ? biomeNow() : '', filesRev].map(nameFor).join();
  if (exactBy?.by === by || !worldFiles) return exactBy?.is;
  if (what === 'realm') return (exactBy = { by, is: { dimension: shell.id, extra: { [fileOf('dimension', full(shell.id))]: JSON.stringify(outer.draft), ...presetFile() }, files: withFiles(worldFiles, { dimensions: { [shell.id]: outer.draft } }) } }).is;
  const s = shapeOf(outer.draft, shell.version), like = s.fluid === 'minecraft:lava' ? 'the_nether' : s.block === 'minecraft:end_stone' ? 'the_end' : 'overworld', p = previewOf(preset(types, like, shell.version)!, s, full(shell.id), { type: 'minecraft:fixed', biome: full(biomeNow()) });
  return (exactBy = { by, is: { dimension: PREVIEW, extra: { ...p.files, [fileOf('worldgen/noise_settings', full(shell.id))]: JSON.stringify(outer.draft) }, files: withFiles(worldFiles, p) } }).is;
}
/** Goes up when files of the data packs have changed. */
let filesRev = 0;
const exact = exactly({
  shelf, post: (m) => shell.send(m as never), version: () => shell.version, seed: () => String(worldSeed(seed)), dimension: () => exactOf()!.dimension, structures: () => what === 'realm', saved: () => false, extra: () => exactOf()!.extra, patience: 1200,
  look: () => { const e = exactOf()!; if (looked?.by !== exactBy!.by) looked = { by: exactBy!.by, is: lookOf(e.files, shell.version, e.dimension) }; return looked.is; }, id: () => { exactOf(); return `${exactBy!.by} ${worldSeed(seed)}`; }, keep: (n, v) => keep('real.' + n, v), told: () => stage.draw(),
});
function exactNow() {
  if ((what !== 'realm' && what !== 'settings') || lit || scene.style !== 'voxel' || !scene.seamless) return undefined;
  if (!filesAsked) { filesAsked = true; shell.send({ type: 'worldFiles' }); }
  return worldFiles ? exact : undefined;
}
/** What grows in the biomes of a dimension. */
const grownNow = () => (worksNow() ? standing?.scene?.spec.ground?.flora : undefined);
const stage = stageOf({
  skins, works: worksNow, exact: exactNow, canvas: spaceCanvas, turn, place: cut, scene, id: () => idNow(lit) + (grownNow() ? ' grown' : ''), at: () => groundFor(8).solid, spec: (look) => { const s = specNow(look), flora = grownNow(); return flora && s.ground ? { ...s, ground: { ...s.ground, flora } } : s; }, sky: () => skyNow(),
  reach: () => { const s = shapeOf(live(), shell.version); return { low: s.bottom, high: s.top, sea: s.sea, ...(what === 'realm' && generatorOf(outer.draft) !== 'noise' ? { ground: s.bottom + heightOf(layers()) } : {}) }; },
  told: () => { stage.draw(); telling ??= setTimeout(() => { telling = undefined; showLegend(); }, 100); },
});
/** Those of the biomes, until a file that has one is changed. */
const skies = new Map<string, Sky>();
let skyHere: { at: string; is: Sky } | undefined;
/** As in the game, that of the biomes around the place, which goes before that of the dimension type; both also while they are changed in their own editors. */
function realmSky(): Sky {
  const x = Math.floor(cut.x / 4), y = Math.floor(stage.height() / 4), z = Math.floor(cut.z / 4), { biome, id } = biomesNow(), at = `${id} ${x} ${y} ${z}`;
  if (skyHere?.at === at) return skyHere.is;
  const of = (b: string) => { let s = skies.get(b); if (!s) { const own = files.biomes.get(b) ?? vanilla(biomeFiles, b); skies.set(b, (s = skyOf(withBiome(typeOf(), isObj(own) ? own : undefined)))); } return s; };
  const is = mixed(Array.from({ length: 25 }, (_, n) => of(full(biome((x + (n % 5) - 2) * 4, y * 4, (z + Math.floor(n / 5) - 2) * 4)))));
  skyHere = { at, is };
  return is;
}
/** Of settings alone, the one that goes with their blocks. */
const skyNow = (): Sky => { if (what === 'realm') return realmSky(); const s = shapeOf(live(), shell.version); return s.fluid === 'minecraft:lava' ? SKIES.nether : s.block === 'minecraft:end_stone' ? SKIES.end : SKIES.day; };
/** What the world is made from, for those who make its chunks. */
function specNow(look?: Look): WorldSpec {
  const { version } = shell, own = <T,>(all: Presets, mine: Map<string, Val | null>, before = '') => Object.fromEntries([...presetNames(all, version).filter((n) => n.startsWith(before)).map((n) => ['minecraft:' + n.slice(before.length), preset(all, n, version)]), ...[...mine].filter(([, v]) => v !== null)]) as Record<string, T>;
  const temperatures = Object.fromEntries([...Object.entries(warmths).map(([k, v]) => ['minecraft:' + k, v]), ...[...files.biomes].flatMap(([k, v]) => (isObj(v) && num(v.temperature) !== undefined ? [[k, num(v.temperature)!]] : []))]) as Record<string, number>;
  const source = what === 'realm' && generatorOf(outer.draft) === 'noise' ? get(outer.draft, ['generator', 'biome_source']) as Val : undefined, tag = isObj(source) && typeof source.biomes === 'string' && source.biomes.startsWith('#') ? tagged(full(source.biomes.slice(1))) : [];
  return { look, form: formFor(version), version, seed, functions: own<Val>(functions, files.functions), noises: own<Obj>(noises, files.noises),
    ground: { json: live(), rules: own<Val>(rules, files.rules), conditions: own<Val>(rules, files.conditions, 'condition/'), warmths: temperatures, biome: source !== undefined ? { source, entries: climatesNow()?.entries as Entry[] | undefined, tagged: tag } : what === 'realm' ? biomesNow().biome(0, 0, 0) : full(biomeNow()), ...(what === 'realm' && !source ? { flat: { layers: layers(), bottom: heights().bottom } } : {}), ...(lit ? { lit } : {}) } };
}
let waiting = false;

const grounds = new Map<number, Ground>(), made = new Map<string, Compiled & { problems: Problem[] }>();
const forget = () => { skies.clear(); skyHere = undefined; grounds.clear(); made.clear(); where = undefined; };
const detailOf = (step: number) => (step >= 8 ? 8 : step >= 4 ? 4 : 1);
function groundFor(step: number): Ground { const n = detailOf(step); let g = grounds.get(n); if (!g) grounds.set(n, (g = new Ground(live(), lookup(n), what === 'realm' ? biomesNow().biome : full(biomeNow())))); return g; }
function ready(path: Path, step: number): Compiled & { problems: Problem[] } { const n = detailOf(step), id = key(path) + n; let c = made.get(id); if (!c) made.set(id, (c = compile((get(live(), path) as Val | undefined) ?? 0, lookup(n)))); return c; }

function buildView() {
  shell.send({ type: 'settings' });
  // Other files may have been changed while the window was away.
  window.addEventListener('focus', () => { shell.send({ type: 'settings' }); asked = new Set(); ask(); });
  for (const el of [left, values]) el.addEventListener('focusout', () => setTimeout(() => { if (late && !typing()) { late = false; redraw(); } }));
  const go = h('button', { type: 'button', class: 'secondary go', hidden: what !== 'realm' || !!presetIs, title: tr('realm.commandTip'), onclick: async () => { await navigator.clipboard.writeText(command()); go.textContent = tr('realm.copied'); setTimeout(() => { go.textContent = tr('realm.command'); }, 1500); } }, tr('realm.command'));
  right.append(h('div', { class: 'view-title' }, h('h2', {}, presetIs === 'world' ? 'Dimension Configuration' : presetIs === 'flat' ? 'Layer Editor' : what === 'realm' ? 'Dimension Preview' : 'World Preview'), h('span', { class: 'grow' }), go), h('div', { class: 'view-head' }, modes, h('span', { class: 'grow' }), h('span', { class: 'field-of' }, which), h('label', { class: 'field-of worlds' }, h('span', {}, tr('ground.previewWorld')), worlds)), h('div', { class: 'noise-stage' }, canvas, spaceCanvas, climate, pile), trouble, legend, tools);
  new ResizeObserver(() => soon()).observe(canvas);
  new ResizeObserver(() => { if (mode === 'layers') soon(); }).observe(pile);
  stage.active = () => mode === 'world';
  new ResizeObserver(() => stage.draw()).observe(spaceCanvas);
  new ResizeObserver(() => { if (mode === 'climate') soon(); }).observe(climate);
  // Along the picture, or over the ground in 3D.
  walk(() => mode === 'world', (right, ahead, up, whole) => {
    if (mode === 'world') {
      const far = stage.stride();
      stage.go(right * far, ahead * far, up * far);
    } else {
      const to = placeAt(cutNow(), right * cut.size, -ahead * cut.size);
      Object.assign(cut, { x: cut.x + whole(to[0] - cut.x, 0), y: cut.y + whole(to[1] - cut.y, 1), z: cut.z + whole(to[2] - cut.z, 2) });
    }
    showTools();
    soon();
  }, () => stage.stride());
  let hold: { x: number; y: number; cut: Cut; turn: Turn } | undefined;
  spaceCanvas.onmousedown = canvas.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  spaceCanvas.onpointerdown = (e) => { if (e.button === 1) return; spaceCanvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, cut: { ...cut }, turn: { ...turn } }; };
  spaceCanvas.onpointermove = (e) => {
    if (!hold) return;
    const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    Object.assign(turn, turned(hold.turn, dx, dy, stage.lowest(), 1.5));
    stage.draw();
  };
  spaceCanvas.onpointerup = (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 4 && exactNow()?.on) void exact.point(e, spaceCanvas, stage.camera(), turn, 1 / LENS); hold = undefined; };
  spaceCanvas.onpointercancel = () => { hold = undefined; };
  spaceCanvas.after(exact.cover, exact.told);
  speedWheel(spaceCanvas);
  let from: { x: number; y: number; cut: Cut; moved: boolean } | undefined;
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, cut: { ...cutNow() }, moved: false }; };
  canvas.onpointermove = (e) => {
    const r = canvas.getBoundingClientRect();
    if (!from) { point(e.clientX - r.left, e.clientY - r.top); return; }
    if (!from.moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 4) return;
    from.moved = true;
    const k = scale(), [x, y, z] = placeAt(from.cut, (from.x - e.clientX) / k, (from.y - e.clientY) / k);
    Object.assign(cut, { x: Math.round(x), y: Math.round(y), z: Math.round(z) });
    showTools(); soon();
  };
  canvas.onpointerup = (e) => {
    const still = from && !from.moved, r = canvas.getBoundingClientRect();
    from = undefined;
    if (still && mode === 'biomes') { const p = sheet.at(e.clientX - r.left, e.clientY - r.top), { places } = biomesNow(); if (p && climatesNow()) { panel.choose(places.entry(p.x, heightAsked(), p.z), places.climate(p.x, heightAsked(), p.z)); redraw(); } return; }
    if (!still || mode !== 'section' || what === 'realm') return;
    // A block tells which rule put it there.
    const path = sheet.at(e.clientX - r.left, e.clientY - r.top)?.hit?.path;
    if (path && what !== 'condition') { part = 'rules'; keep('part', part); rulesOf.reveal(path); redraw(); rulesOf.scrollTo(path); }
  };
  canvas.onpointercancel = () => { from = undefined; };
  canvas.onpointerleave = () => { spot.textContent = ''; };
  const step = stepper();
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const by = step(e), r = canvas.getBoundingClientRect(), k = scale(); if (by) zoom(2 ** by, (e.clientX - r.left - LEFT - (r.width - LEFT) / 2) / k, (e.clientY - r.top - (r.height - BELOW) / 2) / k); }, { passive: false });
}
const scale = () => (canvas.clientHeight - BELOW) / cut.size;
function zoom(by: number, u = 0, v = 0) {
  if (mode === 'world') { stage.wheel(Math.log2(by)); showTools(); stage.draw(); soon(); return; }
  const next = Math.max(16, Math.min(65536, cut.size * by)), k = 1 - next / cut.size, [x, y, z] = placeAt(cutNow(), u * k, v * k);
  Object.assign(cut, { x: Math.round(x), y: Math.round(y), z: Math.round(z), size: next });
  showTools(); soon();
}
function soon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; show(); });
}
const modeName = (m: Mode) => ({ layers: 'Layers', world: tr('ground.view.world'), biomes: tr('realm.biomes'), section: tr('ground.view.section'), density: tr('density.view.density'), climate: tr('ground.view.climate') })[m];
function view() {
  modes.replaceChildren(...modesNow().map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === mode), 'data-mode': m, onclick: () => { mode = m; if (presetIs !== 'flat') keep('mode', m); view(); } }, modeName(m))));
  which.parentElement!.hidden = mode !== 'density';
  worlds.parentElement!.hidden = what === 'settings' || what === 'realm';
  worlds.replaceChildren(...presetNames(presets, shell.version).map((n) => h('option', { value: n }, n)));
  worlds.value = worldNow(shell);
  worlds.onchange = () => { world = worlds.value; keep('world', world); biome = ''; forget(); home(); ask(); view(); };
  which.replaceChildren(...routes().map((r) => h('option', { value: key(r.path) }, r.path.join('.').replace('noise_router.', ''))));
  which.value = key(target);
  which.setAttribute('aria-label', tr('density.shown'));
  which.onchange = () => { target = JSON.parse(which.value); view(); };
  for (const b of values.querySelectorAll<HTMLElement>('[data-eye]')) b.setAttribute('aria-pressed', String(mode === 'density' && b.dataset.eye === key(target)));
  canvas.hidden = mode === 'world' || mode === 'climate' || mode === 'layers';
  pile.hidden = mode !== 'layers';
  spaceCanvas.hidden = mode !== 'world';
  exact.cover.style.display = mode === 'world' && exactNow() ? '' : 'none';
  climate.hidden = mode !== 'climate';
  canvas.setAttribute('aria-label', modeName(mode));
  spaceCanvas.setAttribute('aria-label', modeName('world'));
  showTools();
  soon();
}
function tell(problems: Problem[]) {
  trouble.textContent = problems.map((p) => (p.kind === 'cycle' ? tr('density.cycle', p.id) : p.kind === 'noise' ? tr('density.noNoise', p.id) : p.kind === 'function' ? tr('density.noFunction', p.id) : p.kind === 'rule' ? tr('ground.noRule', p.id) : tr('density.noKind', p.id))).slice(0, 3).join('  ');
}
/** The pictures in 2D, in tiles that are made once. */
const sheets = new Sheets();
let told: Told | undefined;
const sheet = sheets.sheet(canvas, (t) => { told = t; canvas.dataset.step = String(t.step); canvas.dataset.left = String(t.all - t.have); showLegend(); });
const smalls = new Map<string, Sheet>();
function show() {
  if (!shell) return;
  spot.textContent = '';
  if (mode !== 'climate') for (const s of smalls.values()) s.rest();
  if (mode === 'world' || mode === 'climate' || mode === 'layers') sheet.rest();
  if (mode === 'layers') { stage.chunks.rest(); showLayers(); return; }
  if (mode === 'world') { showWorld(); return; }
  stage.chunks.rest();
  sheets.world(idNow(), () => ({ ...specNow(), layers: { settings: live() } }));
  if (mode === 'climate') { showClimate(); return; }
  const { sea, bottom, fluid } = shapeOf(live(), shell.version);
  if (mode === 'biomes') { sheet.draw({ cut: { ...cut, plane: 'xz' }, of: 'biomes', surface: atHeight === 'surface', axes: true }); tell(PROBLEMS()); return; }
  if (mode === 'density') { sheet.draw({ cut: { ...cut }, of: 'values', layer: layerOf('settings', target), axes: true }); tell(ready(target, 8).problems); return; }
  sheet.draw({ cut: { ...cut }, of: cut.plane === 'xz' ? 'ground' : 'section', axes: true, lit, fluid, ...(sea > bottom ? { sea } : {}) });
  tell(groundFor(8).problems);
}
/** The layers of a flat world on each other, as high as they are; thin ones are never too thin to be seen. */
const pile = h('div', { class: 'layer-pile' });
function showLayers() {
  const all = layers(), { bottom } = heights(), H = pile.clientHeight, air = Math.round(H * 0.11), room = Math.max(40, H - air - 14), least = Math.min(16, room / Math.max(1, all.length)), total = heightOf(all) || 1;
  // What the thin ones take more than their share, the others give.
  let left = room, high = total;
  const thin = new Set<number>();
  for (let again = true; again;) { again = false; all.forEach((l, i) => { if (!thin.has(i) && (l.height / high) * left < least) { thin.add(i); left -= least; high -= l.height; again = true; } }); }
  const tall = all.map((l, i) => (thin.has(i) ? least : (l.height / Math.max(1, high)) * left)), marks: HTMLElement[] = [];
  let y = bottom + heightOf(all), px = air, last = -Infinity;
  const mark = (at: number) => { if (at - last < 17) return; last = at; const m = h('span', { class: 'pile-mark' }, String(y)); m.style.top = `${at}px`; marks.push(m); };
  mark(px);
  const boxes = all.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => {
    const c = colorOf(l.block), el = h('button', { type: 'button', class: 'pile-layer', title: `${l.block} × ${l.height}\nY ${y - l.height} ~ ${y - 1}`, onclick: () => { const card = values.querySelector<HTMLElement>(`[data-field="${CSS.escape(key(['generator', 'settings', 'layers', i]))}"]`); card?.scrollIntoView({ block: 'nearest' }); card?.focus(); } }, tall[i] >= 15 ? `${titled(l.block)} × ${l.height}` : '');
    el.style.cssText = `height:${tall[i]}px;background:rgb(${c.map(Math.round).join(',')});color:${c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 140 ? '#1c1c1c' : '#fff'};font-size:${tall[i] > 60 ? 1.25 : tall[i] > 24 ? 1 : 0.85}em`;
    y -= l.height; px += tall[i];
    mark(px);
    return el;
  });
  const sky = h('div', { class: 'pile-air' });
  sky.style.height = `${air}px`;
  pile.replaceChildren(h('div', { class: 'pile-marks' }, ...marks), h('div', { class: 'pile-layers' }, sky, ...boxes));
  legend.replaceChildren(h('div', { class: 'legend-text' }, h('span', {}, tr('realm.total', heightOf(all))), h('span', {}, `Y ${bottom} ~ ${bottom + Math.max(0, heightOf(all) - 1)}`)));
  trouble.textContent = '';
}
function showWorld() {
  if (!stage.possible()) { trouble.textContent = tr('density.no3d'); return; }
  stage.world();
  tell(groundFor(8).problems);
  showLegend();
}
/** The functions that choose the biomes, from above at the same place. */
function showClimate() {
  const list = routes().filter((r) => r.path[0] === 'noise_router' && CLIMATE.includes(String(r.path[1]))), same = [...climate.children].map((e) => (e as HTMLElement).dataset.map).join() === list.map((r) => key(r.path)).join();
  if (!same) {
    for (const s of smalls.values()) sheets.drop(s);
    smalls.clear();
    climate.replaceChildren(...list.map((r) => {
      const c = h('canvas', {}), far = h('small', { class: 'hint' });
      smalls.set(key(r.path), sheets.sheet(c, (t) => { far.textContent = `±${t.most}`; }));
      return h('button', { type: 'button', class: 'climate-map', 'data-map': key(r.path), title: named('ground.route.', String(r.path[1])), onclick: () => { target = r.path; cut.plane = 'xz'; mode = 'density'; keep('mode', mode); view(); } }, c, h('span', {}, h('code', {}, String(r.path[1])), far));
    }));
  }
  for (const r of list) smalls.get(key(r.path))!.draw({ cut: { ...cut, plane: 'xz' }, of: 'values', layer: layerOf('settings', r.path), axes: false });
  tell(list.flatMap((r) => ready(r.path, 8).problems));
  showLegend();
}
/** Where a condition holds is said, and not the block that shows it. */
const blockName = (id: string) => (what === 'condition' && id === MARK ? tr('ground.holds') : short(id));
const css = (c: readonly number[]) => `rgb(${c.map(Math.round).join(',')})`;
function showLegend() {
  if (mode === 'biomes') { showBiomes(); return; }
  const line = (...x: (HTMLElement | string)[]) => h('div', { class: 'legend-text' }, ...x.map((y) => (typeof y === 'string' ? h('span', {}, y) : y)));
  if (mode === 'density' || mode === 'climate') {
    legend.replaceChildren(h('div', { class: 'legend-bar' }, ...Array.from({ length: 32 }, (_, i) => { const s = h('i'); s.style.background = css(shade((i / 31) * 2 - 1)); return s; })), mode === 'climate' ? line('−', '+') : line(`${-(told?.most ?? 1)}`, spot, `${told?.most ?? 1}`));
    return;
  }
  if (mode === 'world' && exactNow() && exact.sole) { legend.replaceChildren(); return; }
  if (mode === 'world' && scene.style !== 'voxel') {
    const { have, all } = stage.chunks.state(), { most, range } = stage.look(), cells = tr('density.chunks', have, all), bar = (color: (v: number) => readonly number[]) => h('div', { class: 'legend-bar' }, ...Array.from({ length: 32 }, (_, i) => { const s = h('i'); s.style.background = css(color(i / 31)); return s; }));
    legend.replaceChildren(...(scene.style === 'height' ? [bar(tint), line(`Y ${range[0]}`, cells, `Y ${range[1]}`)] : scene.style === 'slices' ? [bar((v) => heat(v * 2 - 1)), line(`${-most}`, cells, `${most}`)] : [line('', cells)]));
    return;
  }
  const state = mode === 'world' ? stage.chunks.state() : undefined, counts = state?.counts ?? told?.counts ?? new Map<string, number>(), total = [...counts.values()].reduce((a, b) => a + b, 0) || 1, list = [...counts].filter(([, n]) => n / total >= 0.0005).sort((a, b) => b[1] - a[1]), step = told?.step;
  legend.replaceChildren(line(mode === 'world' ? `Voxel terrain${stage.within() ? '' : ` · ${tr('world.blocks', scene.size)}`}` : `${what === 'realm' ? '' : short(biomeNow()) + ' · '}${tr('world.blocks', cut.size)}`, spot, state ? tr('density.chunks', state.have, state.all) : step ? tr('density.cells', step) : ''),
    h('div', { class: 'block-legend' }, ...list.slice(0, 8).map(([id, n]) => { const dot = h('i', { class: 'swatch' }); dot.style.background = css(colorOf(id)); return h('span', { title: id }, dot, `${blockName(id)} ${((n / total) * 100).toFixed(n / total < 0.1 ? 1 : 0)}%`); })));
}
/** Which biomes there are on the map, and how much of it they have. */
function showBiomes() {
  const all = [...told?.counts ?? []].sort((a, b) => b[1] - a[1]), total = all.reduce((n, x) => n + x[1], 0) || 1;
  legend.replaceChildren(h('div', { class: 'legend-text' }, h('span', {}, tr('world.blocks', cut.size.toLocaleString('en-US'))), spot, h('span', {}, told ? tr('density.cells', told.step) : '')),
    h('div', { class: 'block-legend' }, ...all.slice(0, 14).map(([id, n]) => { const dot = h('i', { class: 'swatch' }); dot.style.background = css(biomeColor(id)); return h('span', { title: id }, dot, `${short(id)} ${((n / total) * 100).toFixed(n / total < 0.1 ? 1 : 0)}%`); }), all.length > 14 ? h('span', {}, `+${all.length - 14}`) : undefined));
}
/** What is under the mouse. */
function point(px: number, py: number) {
  if (mode === 'biomes') {
    const p = sheet.at(px, py), climate = p && climatesNow() ? biomesNow().places.climate(p.x, heightAsked(), p.z) : undefined;
    spot.textContent = p ? `X ${p.x}  Z ${p.z}  ·  ${p.hit ? short(p.hit.block) : ''}` : '';
    canvas.title = climate ? PARAMETERS.map((k, i) => `${k}  ${climate[i].toFixed(3)}`).join('\n') : '';
    return;
  }
  if (mode === 'section') {
    const p = sheet.at(px, py);
    spot.textContent = p ? `X ${p.x}  Y ${p.y}  Z ${p.z}${p.hit ? `  ·  ${blockName(p.hit.block)}` : ''}${p && what === 'realm' ? `  ·  ${short(biomesNow().biome(p.x, p.y, p.z))}` : ''}` : '';
    canvas.title = p?.hit?.path && what !== 'realm' ? tr('ground.toRule') : '';
    return;
  }
  canvas.title = '';
  if (mode !== 'density' || px < LEFT || py > canvas.clientHeight - BELOW) { spot.textContent = ''; return; }
  const k = scale(), [x, y, z] = placeAt(cut, (px - LEFT - (canvas.clientWidth - LEFT) / 2) / k, (py - (canvas.clientHeight - BELOW) / 2) / k).map(Math.floor), v = ready(target, 1).at(x, y, z);
  spot.textContent = `X ${x}  Y ${y}  Z ${z}  ·  ${Number.isFinite(v) ? v.toFixed(4) : String(v)}`;
}
function showTools() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.type !== 'checkbox' && tools.contains(active)) return;
  if (mode === 'layers') { tools.replaceChildren(); return; }
  const coordinate = (k: 'x' | 'y' | 'z') => placeField(k, tr('noise.middle'), Math.round(k === 'y' && mode === 'world' ? stage.height() : cut[k]), () => (mode === 'world' ? Math.max(200, stage.stride()) : cut.size), (v) => { if (k === 'y' && mode === 'world') stage.height_ = v; else cut[k] = v; soon(); });
  const seedField = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = seedField.value; keep('seed', seed); forget(); soon(); } });
  const plane = h('select', { 'aria-label': tr('density.plane'), onchange: () => { cut.plane = plane.value as Plane; soon(); } }, h('option', { value: 'xy' }, tr('density.plane.xy')), h('option', { value: 'zy' }, tr('density.plane.zy')), h('option', { value: 'xz' }, tr('density.plane.xz')));
  plane.value = cut.plane;
  const seamless = h('input', { type: 'checkbox', checked: scene.seamless, onchange: () => { scene.seamless = seamless.checked; keep('seamless', scene.seamless ? 'on' : 'off'); turn.pitch = Math.max(stage.lowest(), turn.pitch); showTools(); soon(); } });
  const solid = mode === 'world', ground = (solid && scene.style === 'voxel') || mode === 'section';
  const style = h('select', { 'aria-label': tr('density.style'), onchange: () => { scene.style = style.value as Style; keep('style', scene.style); showTools(); soon(); } }, h('option', { value: 'voxel' }, tr('density.style.voxel')), h('option', { value: 'height' }, tr('density.style.height')), h('option', { value: 'surface' }, tr('density.style.surface')), h('option', { value: 'slices' }, tr('density.style.slices')));
  style.value = scene.style;
  const level = h('input', { type: 'text', inputMode: 'decimal', value: String(scene.level), oninput: () => { const v = Number(level.value), ok = !!level.value.trim() && Number.isFinite(v); level.classList.toggle('bad', !ok); if (ok) { scene.level = v; soon(); } } });
  const biomes = combo(biomeNow(), () => shell.engine.data.ids('worldgen/biome').map((v) => ({ value: v })), { 'aria-label': tr('ground.biome'), onvalue: (v, done) => { const id = v.trim(); if (!done || !id || id === biome) return; biome = id; keep('biome', id); grounds.clear(); ask(); setTimeout(() => { (document.activeElement as HTMLElement | null)?.blur(); showTools(); soon(); }); } });
  const height = h('select', { 'aria-label': tr('realm.level'), onchange: () => { atHeight = height.value as typeof atHeight; showTools(); soon(); } }, h('option', { value: 'surface' }, tr('realm.surface')), h('option', { value: 'y' }, tr('realm.atY')));
  height.value = atHeight;
  exact.cover.style.display = solid && exactNow() ? '' : 'none';
  const cutField = (): HTMLElement[] => { if (!exact.on) return []; const c = h('input', { type: 'checkbox', checked: exact.cut !== undefined, onchange: () => { exact.cut = c.checked ? Math.floor(stage.height()) : undefined; showTools(); stage.draw(); } }); return [h('label', { class: 'round-check', title: tr('seed.exact.cutTip') }, c, 'Cut'), ...(exact.cut === undefined ? [] : [placeField('y', tr('seed.exact.cutTip'), exact.cut, () => 200, (v) => { exact.cut = v; stage.draw(); })])]; };
  tools.replaceChildren(
    ...(solid && stage.within() ? [] : [h('span', { class: 'size' }, button('tool', tr('noise.closer'), () => zoom(0.5), '+'), tr('world.blocks', (solid ? scene.size : cut.size).toLocaleString('en-US')), button('tool', tr('noise.further'), () => zoom(2), '−'))]),
    h('button', { type: 'button', class: 'secondary', onclick: () => home() }, tr('noise.fit')),
    ...(solid ? [h('span', { class: 'field-of' }, style)] : []), ...(solid && (scene.style === 'surface' || scene.style === 'slices') ? [h('label', { class: 'field-of', title: tr('density.levelTip') }, tr('density.level'), level)] : []),
    ...(mode === 'biomes' ? [h('span', { class: 'field-of', title: tr('realm.levelTip') }, height)] : []),
    ...(ground && what !== 'realm' ? [h('span', { class: 'field-of biome', title: tr('ground.biomeTip') }, tr('ground.biome'), biomes)] : []),
    ...(solid || mode === 'climate' || mode === 'biomes' ? [] : [h('span', { class: 'field-of' }, plane)]), coordinate('x'), ...(mode === 'climate' || (mode === 'biomes' && atHeight === 'surface') ? [] : [coordinate('y')]), coordinate('z'),
    ...(solid && exactNow() ? [exact.el, ...cutField(), exact.lights()] : []), ...(solid ? [speedField()] : []), ...(solid && !(exactNow() && exact.sole) && what === 'realm' && scene.seamless && scene.style === 'voxel' && generatorOf(outer.draft) === 'noise' ? (['structures', 'features'] as const).map((k) => { const c = h('input', { type: 'checkbox', checked: works.show[k], onchange: () => { works.show[k] = c.checked; keep('stand.' + k, c.checked ? 'on' : 'off'); stage.draw(); } }); return h('label', { class: 'round-check' }, c, k === 'structures' ? 'Structure' : 'Feature'); }) : []), ...(solid ? [h('label', { class: 'round-check', title: tr('density.seamlessTip') }, seamless, tr('density.seamless'))] : []), h('label', { class: 'field-of', title: tr('noise.seedTip') }, tr('noise.seed'), seedField), ...(what === 'realm' && !presetIs ? [h('button', { type: 'button', class: 'secondary', onclick: () => shell.send({ type: 'seeds', seed, dimension: shell.id }) }, 'World RenderER')] : []));
}

/** What the definitions do not tell of a dimension. */
function realmProblems(): Issue[] {
  const out: Issue[] = [], add = (path: Path, message: string, severity: 'error' | 'warning' = 'error') => out.push({ path, severity, code: 'world', message }), { bottom, height } = heights(), kind = generatorOf(outer.draft), list = get(outer.draft, ['generator', 'biome_source', 'biomes']);
  if (kind === 'noise') {
    const s = ownSettings(), own = s && shapeOf(s, outer.version);
    if (own && (own.bottom < bottom || own.top > bottom + height)) add(['generator', 'settings'], tr('realm.tooHigh', own.bottom, own.top - 1, bottom, bottom + height - 1), 'warning');
    if (Array.isArray(list) && !list.length) add(['generator', 'biome_source'], tr('realm.noBiomes'));
  }
  if (kind === 'flat' && heightOf(layers()) > height) add(['generator', 'settings', 'layers'], tr('realm.tooThick', heightOf(layers()), height), 'warning');
  return out;
}

worldPage({
  resource: (now) => ({ settings: 'worldgen/noise_settings', rule: 'worldgen/material_rule', condition: 'worldgen/material_condition', realm: { world: 'worldgen/world_preset', flat: 'worldgen/flat_level_generator_preset', none: 'dimension' }[presetKind(now.file) ?? 'none'] })[whatOf(now.file)],
  start(now) { const is = whatOf(now.file), of = presetKind(now.file); if (of) return clone(preset(PRESETS as unknown as Presets, of === 'world' ? 'normal' : 'flat/classic_flat', now.version)!) as Obj; return is === 'realm' ? clone(preset(realms, 'overworld', now.version)!) as Obj : is === 'settings' ? clone(preset(presets, 'overworld', now.version)!) as Obj : make(is === 'rule' ? 'sequence' : 'stone_depth', now.version) as Obj; },
  draw(now, body) { forget(); draw(around(now), body); },
  place: (path) => (presetIs ? inward(presetIs, dimensionNow() ?? OVERWORLD, path) ?? path : [...inside(), ...path]),
  reveal(path) { if (presetIs === 'world' && path[0] === 'dimensions' && path[1] !== undefined) { dimension = String(path[1]); forget(); } if (what === 'realm') return; const to = [...inside(), ...path]; part = partOf(to); if (part === 'rules' && what !== 'condition') rulesOf.reveal(to); },
  follow(now) {
    shell = around(now);
    forget();
    const span = document.getElementById('span'), low = num(at(['noise', 'min_y'])) ?? 0;
    if (span) span.textContent = tr('ground.span', low, low + (num(at(['noise', 'height'])) ?? 0) - 1);
    if (what === 'realm') { sources.tell(); panel.sync(); if (presetIs) preset_.sync(); } else rulesOf.sync();
    picker.show();
    ask();
    soon();
  },
  receive(m, now) {
    shell = around(now);
    // The lists are drawn anew when it rests for a moment, and not with each step of what is dragged there.
    if (sources.receive(m)) { clearTimeout(sourceLater); sourceLater = setTimeout(() => { if (typing() && document.hasFocus() && document.activeElement instanceof HTMLInputElement) late = true; else redraw(); }, 200); return; }
    if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); stage.sight = Math.max(2, Math.min(32, Number(m.renderDistance) || 16)); }
    if (m.type === 'parts') { partsAt++; parts = m.parts.map((p: { path: Path; json: Val }) => ({ ...p, path: [...inside(), ...p.path] })); forget(); ask(); soon(); }
    if (m.type === 'itemLook') { preset_.looks(m as never); return; }
    if (m.type === 'looks') { if (m.version === shell.version) void shelf.add(m as unknown as Looks).then(() => stage.draw()); return; }
    if (m.type === 'templates') { works.take(String(m.version), m.is as Record<string, Template | null>, m.names as string[] | undefined); return; }
    if (m.type === 'worldFiles') { const next = m.files as WorldFiles; if (!presetIs) delete (what === 'realm' ? next.dimensions : next.settings)[full(shell.id)]; if (JSON.stringify(next) !== JSON.stringify(worldFiles)) { worldFiles = next; filesRev++; standing = undefined; } showTools(); soon(); return; }
    if (m.type === 'realLooks') { exact.learn(m as never); return; }
    if (m.type === 'real' || m.type === 'realChunks') { const was = `${exact.on} ${exact.sole}`; exact.take(m as never); if (`${exact.on} ${exact.sole}` !== was) showTools(); return; }
    if (m.type === 'stale') { filesAsked = false; asked.delete(m.kind + m.id); if (m.listed) { files[m.kind as Kind].delete(m.id); redraw(); } askNow(); }
    if (m.type === 'copied' && what === 'realm' && m.kind === 'biomes') {
      const same = (v: Val | undefined) => typeof v === 'string' && full(v) === m.from;
      let next: Val = outer.draft;
      for (const p of [['generator', 'biome_source', 'biome'], ['generator', 'settings', 'biome']]) if (same(get(next, p) as Val)) next = set(next, p, m.to);
      const list = get(next, ['generator', 'biome_source', 'biomes']);
      if (Array.isArray(list)) next = set(next, ['generator', 'biome_source', 'biomes'], list.map((x) => (same(x) ? m.to : isObj(x) && same(x.biome) ? { ...x, biome: m.to } : x)));
      outer.change(next as Obj);
      return;
    }
    if (m.type === 'copied' && what === 'realm') { const path: Path = m.kind === 'types' ? ['type'] : ['generator', 'settings']; if (full(String(get(outer.draft, path))) === m.from) outer.change(set(outer.draft, path, m.to) as Obj); return; }
    if (m.type === 'copied' && m.kind === 'noises') { let next: Val = shell.draft; for (const path of noisesOf(m.from)) next = set(next, path, m.to); shell.change(next as Obj); return; }
    if (m.type !== 'files') return;
    let changed = false, ground = false;
    // Of these the ground takes only so much: another color of the sky makes no other world.
    const taken = (kind: Kind, v: Val | null | undefined) => JSON.stringify(!isObj(v) || kind === 'worldTags' || kind === 'flatTags' ? null : kind === 'types' ? [v.min_y, v.height] : kind === 'biomes' ? v.temperature : v);
    for (const kind of KINDS) for (const [id, v] of Object.entries((m[kind] ?? {}) as Record<string, Val | null>)) if (!files[kind].has(id) || JSON.stringify(files[kind].get(id)) !== JSON.stringify(v)) { const was = files[kind].get(id); if (v !== null || !!was) { changed = true; ground ||= taken(kind, was) !== taken(kind, v); } files[kind].set(id, v); }
    if (!changed) return;
    if (ground) revision++;
    forget();
    // The buttons to other files come with them.
    if (typing() || rulesOf.open()) { late = true; ask(); soon(); } else redraw();
  },
  problems(now) {
    shell = around(now);
    if (presetIs === 'flat') return realmProblems().map((i) => ({ ...i, path: outward('flat', OVERWORLD, i.path) }));
    if (presetIs) {
      const kept = dimension, all = dimensionsIn(now.draft), out: Issue[] = all.flatMap((k) => { dimension = k; return realmProblems().map((i) => ({ ...i, path: outward('world', k, i.path) })); });
      dimension = kept;
      if (!all.some((k) => full(k) === OVERWORLD)) out.push({ path: ['dimensions'], severity: 'error', code: 'world', message: tr('preset.noOverworld') });
      return out;
    }
    if (what === 'realm') return realmProblems();
    const out: Issue[] = [], noise = what === 'settings' && isObj(now.draft.noise) ? now.draft.noise : {}, from = inside(), low = num(noise.min_y), high = num(noise.height), rule = ruleKey(now.version);
    const add = (path: Path, message: string, severity: 'error' | 'warning' = 'error') => out.push({ path, severity, code: 'world', message });
    if (low !== undefined && low % 16) add(['noise', 'min_y'], tr('ground.sixteen'));
    if (high !== undefined && high % 16) add(['noise', 'height'], tr('ground.sixteen'));
    if (low !== undefined && high !== undefined && low + high > 2032) add(['noise', 'height'], tr('ground.tooHigh'));
    if (what !== 'condition') for (const p of unreached(at([rule]), [rule])) add(p.slice(from.length), tr('ground.unreached', textOf(at(p))), 'warning');
    return out;
  },
});
