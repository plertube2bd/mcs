/** What the seeds are looked through in: a dimension of the open data packs or of the game, with all it names. Nothing of the page or VS Code here. */
import { middleOf } from './middle.ts';
import DENSITIES from '../../../data/world/densities.json';
import NOISES from '../../../data/world/noises.json';
import SETTINGS from '../../../data/world/settings.json';
import REALMS from '../../../data/world/realms.json';
import CLIMATES from '../../../data/world/climates.json';
import TAGS from '../../../data/world/tags.json';
import BIOMES from '../../../data/world/biomes.json';
import DIMENSIONS from '../../../data/world/dimensions.json';
import RULES from '../../../data/world/rules.json';
import WARMTHS from '../../../data/world/warmths.json';
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import type { WorldSpec } from '../chunks/build.ts';
import { roofedAt } from '../chunks/places.ts';
import { plantsOf, type Library, type Plant } from '../chunks/plants.ts';
import { skyOf, type Sky } from '../chunks/sky.ts';
import { fallOf, stepsOf, unpacked } from '../biome/core.ts';
import { groundIn, tintsOf } from '../biome/world.ts';
import { formFor } from '../density/core.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { entryOf, listOf, type Reports } from '../realm/climate.ts';
import { game as grown } from '../feature/game.ts';
import { game } from '../structure/game.ts';
import { entriesOf } from '../structure/spread.ts';
import { orderOf, rareOf } from './features.ts';
import type { WorldFiles } from './protocol.ts';
import type { SeedWorld } from './search.ts';

const all = <T extends Val>(of: Presets, version: string, own: Record<string, T>, prefix = ''): Record<string, T> => ({ ...Object.fromEntries(presetNames(of, version).filter((n) => n.startsWith(prefix)).map((n) => ['minecraft:' + n.slice(prefix.length), preset(of, n, version) as unknown as T])), ...own });
const VANILLA = ['overworld', 'the_nether', 'the_end'];
/** The dimensions there are: those of the game, and of the data packs. Only those with noise have what can be looked for. */
export function dimensionsOf(files: WorldFiles, version: string): Record<string, Obj> {
  const out: Record<string, Obj> = {};
  for (const n of VANILLA) { const v = files.dimensions['minecraft:' + n] ?? preset(REALMS as unknown as Presets, n, version); if (v) out['minecraft:' + n] = v; }
  for (const [id, v] of Object.entries(files.dimensions)) out[id] = v;
  return Object.fromEntries(Object.entries(out).filter(([, v]) => isObj(v.generator) && String(v.generator.type).endsWith('noise')));
}
/** All that the game itself can make: flat ones and others too. */
export const allDimensions = (files: WorldFiles, version: string): string[] => [...new Set([...Object.keys(dimensionsOf(files, version)), ...Object.entries(files.dimensions).filter(([, v]) => isObj(v.generator)).map(([id]) => id)])];
/** What the chunks of the game are drawn with: the heights, the light and the colors of the biomes. It needs nothing of how the dimension is made. */
export function lookOf(files: WorldFiles, version: string, dimension: string): { bottom: number; top: number; daylight: boolean; /** Whether days and nights change there. */ cycle: boolean; sky: Sky; tints: Record<string, [number, number, number][]> } | undefined {
  const d = files.dimensions[dimension] ?? (dimension.startsWith('minecraft:') ? preset(REALMS as unknown as Presets, short(dimension), version) as Obj | undefined : undefined);
  if (!d) return undefined;
  const type = (typeof d.type === 'string' ? all<Obj>(DIMENSIONS as unknown as Presets, version, files.types)[full(d.type)] : isObj(d.type) ? d.type : undefined) ?? {}, bottom = num(type.min_y) ?? 0, tints: Record<string, [number, number, number][]> = {};
  for (const id of [...presetNames(VANILLA_BIOMES, version).map((n) => 'minecraft:' + n), ...Object.keys(files.biomes)]) { const json = biomeOf(id, files, version); if (json) try { tints[id] = tintsOf(json, version) as [number, number, number][]; } catch { /* the usual ones then */ } }
  return { bottom, top: bottom + (num(type.height) ?? 256), daylight: type.has_skylight !== false, cycle: type.has_skylight !== false && type.fixed_time === undefined && type.has_fixed_time !== true, sky: skyOf(type), tints };
}
/** The biomes of a tag, or a list of them as it is written. */
export function biomesOf(v: Val | undefined, files: WorldFiles, version: string, seen = new Set<string>()): string[] {
  if (Array.isArray(v)) return [...new Set(v.flatMap((x) => biomesOf(x as Val, files, version, seen)))];
  const id = typeof v === 'string' ? v : isObj(v) && typeof v.id === 'string' ? v.id : '';
  if (!id.startsWith('#')) return id ? [full(id)] : [];
  const tag = full(id.slice(1));
  if (seen.has(tag)) return [];
  seen.add(tag);
  const own = files.tags[tag], vanilla = tag.startsWith('minecraft:') ? preset(TAGS as unknown as Presets, short(tag), version)?.values : undefined;
  return biomesOf([...(own?.replace === true || !Array.isArray(vanilla) ? [] : vanilla), ...(Array.isArray(own?.values) ? own.values : [])] as Val, files, version, seen);
}
export const structuresOf = (files: WorldFiles, version: string) => all<Obj>(game.structures, version, files.structures);
export const biomeTags = (files: WorldFiles, version: string) => Object.keys(all<Obj>(TAGS as unknown as Presets, version, files.tags));
/** The height at which the game looks for the biome of a structure, when it is not on the surface. */
function heightOf(s: Obj): number | undefined {
  if (typeof s.project_start_to_heightmap === 'string') return undefined;
  const v = isObj(s.start_height) ? s.start_height : isObj(s.height) ? s.height : undefined, one = (x: Val | undefined): number | undefined => (isObj(x) ? num(x.absolute) ?? (num(x.above_bottom) !== undefined ? -64 + num(x.above_bottom)! : num(x.below_top) !== undefined ? 319 - num(x.below_top)! : undefined) : undefined);
  if (!v) return undefined;
  const a = one(v) ?? one(v.value as Val) ?? one(v.min_inclusive as Val), b = one(v.max_inclusive as Val);
  return a === undefined ? undefined : b === undefined ? a : Math.round((a + b) / 2);
}
const VANILLA_BIOMES = unpacked(BIOMES as unknown as { parts: Val[]; biomes: Presets });
/** A biome of the open data packs or of the game. */
export const biomeOf = (id: string, files: WorldFiles, version: string): Obj | undefined => files.biomes[id] ?? (id.startsWith('minecraft:') ? preset(VANILLA_BIOMES, short(id), version) : undefined);
/** Rare features, with the number that the game counts each of them with in this dimension. */
function rareIn(there: Iterable<string>, files: WorldFiles, version: string, span: [number, number]): SeedWorld['rare'] {
  const biomes = [...there].map((id) => { const v = biomeOf(id, files, version)?.features; return { id, steps: (Array.isArray(v) ? v : []).map((l) => (Array.isArray(l) ? l : [l]).filter((x): x is string => typeof x === 'string' && !x.startsWith('#')).map(full)) }; }), out: SeedWorld['rare'] = {};
  const shape = (id: string) => files.features[id] ?? (id.startsWith('minecraft:') ? preset(grown.shapes, short(id), version) : undefined);
  orderOf(biomes.map((b) => b.steps)).forEach((l, step) => l.forEach((id, index) => { const json = files.placed[id] ?? (id.startsWith('minecraft:') ? preset(grown.placed, short(id), version) : undefined), rare = rareOf(json, shape, span); if (rare) out[id] = { ...rare, index, step, biomes: biomes.filter((b) => b.steps[step]?.includes(id)).map((b) => b.id) }; }));
  return out;
}
export function worldOf(files: WorldFiles, version: string, dimension: string): SeedWorld | undefined {
  const d = dimensionsOf(files, version)[dimension], g = d && isObj(d.generator) ? d.generator : undefined;
  if (!g) return undefined;
  const settings = typeof g.settings === 'string' ? all<Obj>(SETTINGS as unknown as Presets, version, files.settings)[full(g.settings)] : isObj(g.settings) ? g.settings : undefined, source = (isObj(g.biome_source) ? g.biome_source : {}) as Obj, sets = all<Obj>(game.sets, version, files.sets);
  const entries = String(source.type).endsWith('multi_noise') ? (typeof source.preset === 'string' ? listOf(CLIMATES as unknown as Reports, source.preset, version) : Array.isArray(source.biomes) ? source.biomes.map((x) => entryOf(x as Val)) : undefined) : undefined;
  const there = new Set(entries ? entries.map((e) => e.biome) : String(source.type).endsWith('the_end') ? ['the_end', 'end_highlands', 'end_midlands', 'small_end_islands', 'end_barrens'].map(full) : biomesOf((source.biomes ?? source.biome) as Val, files, version));
  const shape = isObj(settings?.noise) ? settings.noise : undefined, structures = Object.fromEntries(Object.entries(structuresOf(files, version)).map(([id, s]) => { const y = heightOf(s); return [id, { biomes: biomesOf(s.biomes as Val, files, version), ...(y === undefined ? {} : { y }), middle: middleOf(s, version) }]; }));
  return {
    form: formFor(version), version, functions: all<Val>(DENSITIES as unknown as Presets, version, files.functions), noises: all<Obj>(NOISES as unknown as Presets, version, files.noises), router: isObj(settings?.noise_router) ? settings.noise_router : {}, source, entries, tagged: typeof source.biomes === 'string' ? biomesOf(source.biomes, files, version) : [],
    // Those of which nothing can be in this dimension are not here at all.
    sets: Object.entries(sets).map(([id, s]) => ({ id, placement: s.placement as Val, entries: entriesOf(s) })).filter((s) => s.entries.some((e) => structures[e.id]?.biomes.some((b) => there.has(b)))), structures, rare: rareIn(there, files, version, [num(shape?.min_y) ?? -64, (num(shape?.min_y) ?? -64) + (num(shape?.height) ?? 384) - 1]),
  };
}
/** A dimension with all it is drawn from. `roofed`: one is in caves, as in the Nether. */
export interface Scene { spec: WorldSpec; sky: Sky; shape: { bottom: number; top: number; sea: number; fluid: string }; roofed: boolean }
/** What a dimension looks like for a seed, with its ground, what that is made of and what grows there. */
export function sceneOf(w: SeedWorld, files: WorldFiles, dimension: string, seed: string): Scene | undefined {
  const d = dimensionsOf(files, w.version)[dimension], g = d && isObj(d.generator) ? d.generator : undefined;
  if (!g) return undefined;
  const settings = typeof g.settings === 'string' ? all<Obj>(SETTINGS as unknown as Presets, w.version, files.settings)[full(g.settings)] : isObj(g.settings) ? g.settings : undefined, type = typeof d.type === 'string' ? all<Obj>(DIMENSIONS as unknown as Presets, w.version, files.types)[full(d.type)] : isObj(d.type) ? d.type : undefined;
  if (!settings) return undefined;
  const { flora, warmths } = growthOf(w, files), router = (isObj(settings.noise_router) ? settings.noise_router : {}) as Record<string, Val>;
  const spec: WorldSpec = { form: w.form, version: w.version, seed, functions: w.functions, noises: w.noises, layers: { ...Object.fromEntries(Object.entries(router).map(([k, v]) => ['router ' + k, v])), ...Object.fromEntries(Object.keys(w.functions).map((id) => [id, id])) }, ground: { json: settings, rules: all<Val>(RULES as unknown as Presets, w.version, files.rules), conditions: all<Val>(RULES as unknown as Presets, w.version, files.conditions, 'condition/'), warmths, biome: { source: w.source, entries: w.entries, tagged: w.tagged }, flora } };
  const { shape, solid } = groundIn(spec, 8);
  return { spec, sky: skyOf(type ?? {}), shape: { bottom: shape.bottom, top: shape.top, sea: shape.sea, fluid: shape.fluid }, roofed: roofedAt(solid, { low: shape.bottom, high: shape.top }) };
}
/** What grows in the biomes of a dimension, and how warm they are. It is the same for all seeds. */
const grownIn = new WeakMap<SeedWorld, { flora: NonNullable<NonNullable<WorldSpec['ground']>['flora']>; warmths: Record<string, number> }>();
function growthOf(w: SeedWorld, files: WorldFiles) {
  const known = grownIn.get(w);
  if (known) return known;
  const find = (of: Presets, own: Record<string, Obj>) => (id: string): Val | undefined => own[id] ?? (id.startsWith('minecraft:') ? preset(of, id.slice(10), w.version) : undefined), library: Library = { placed: find(grown.placed, files.placed), feature: find(grown.shapes, files.features), state: find(grown.states, files.states ?? {}) };
  const plants = new Map<string, Plant>(), by: Record<string, { snowFrom?: number; patchy?: boolean; tints: [number, number, number][] }> = {}, warmths: Record<string, number> = {};
  for (const id of biomesIn(w)) {
    const json = biomeOf(id, files, w.version);
    if (!json) continue;
    // What several of them have is there once, as the game has it: a patch does not end where a biome does.
    for (const p of plantsOf(json, library, (id) => !!w.rare[full(id)])) { const key = JSON.stringify(p), own = plants.get(key); if (own) own.biomes!.push(id); else plants.set(key, { ...p, biomes: [id] }); }
    const { fall, snowFrom } = fallOf(json), lies = stepsOf(json).flat().includes('minecraft:freeze_top_layer');
    by[id] = { tints: tintsOf(json, w.version) as [number, number, number][], ...(!lies || fall === 'none' ? {} : fall === 'snow' ? { snowFrom: -2048 } : { snowFrom }), ...(json.temperature_modifier === 'frozen' ? { patchy: true } : {}) };
    warmths[id] = num(json.temperature) ?? 0.5;
  }
  const is = { flora: { plants: [...plants.values()], by }, warmths: { ...Object.fromEntries(Object.entries(WARMTHS as Record<string, number>).map(([k, v]) => ['minecraft:' + k, v])), ...warmths } };
  grownIn.set(w, is);
  return is;
}
/** The biomes that a dimension has. */
export function biomesIn(w: SeedWorld): string[] { return [...new Set(w.entries ? w.entries.map((e) => e.biome) : String(w.source && isObj(w.source) ? w.source.type : '').endsWith('the_end') ? ['the_end', 'end_highlands', 'end_midlands', 'small_end_islands', 'end_barrens'].map(full) : isObj(w.source) && typeof w.source.biome === 'string' ? [full(w.source.biome)] : w.tagged.length ? w.tagged : isObj(w.source) && Array.isArray(w.source.biomes) ? w.source.biomes.map((x) => full(String(x))) : [])].sort(); }
