/** What grows in a biome, by its features: how much of it there is in a chunk, how it stands together, and how trees are made. Nothing of the page here. */
import { full } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';

export type Span = readonly [number, number];
export type Grow =
  /** `config`: its values, by which it is grown. */
  | { kind: 'tree'; trunk: string; base: number; more: Span; log: string; crown: string; config: Obj }
  /** Small ones; one of them, as often as its number says. */
  | { kind: 'block'; of: [string, number][] }
  | { kind: 'column'; block: string; height: Span }
  | { kind: 'fungus'; stem: string; hat: string } | { kind: 'mushroom'; red: boolean } | { kind: 'chorus' } | { kind: 'bamboo' }
  /** Another ground around a place, and what is on it, or hangs from it. */
  | { kind: 'patch'; ground: string; radius: Span; chance: number; of: [string, number][] };
/** `count`: how many places there are in a chunk; at each `tries` of them within `spread` blocks. `layers`: on each ground there is above the other, as in the Nether and in caves. Of `of`, one is chosen by its share; what is in it grows together. */
export interface Plant { count: number; tries: number; spread: number; layers: boolean; /** From what is above, in caves. */ hangs?: boolean; of: [number, Grow[]][]; /** Where it grows, in a world of several biomes; else everywhere. */ biomes?: string[] }
/** The files that a biome names; undefined for one that is not known. */
export interface Library { placed(id: string): Val | undefined; feature(id: string): Val | undefined; state(id: string): Val | undefined }

const typeOf = (v: Val | undefined) => (isObj(v) && typeof v.type === 'string' ? full(v.type).replace(/^minecraft:/, '') : '');
/** Before 26.4 the values of a feature are in its config. */
const valuesOf = (v: Obj): Obj => (isObj(v.config) ? v.config : v);
/** The number that a provider gives on average, and from where to where it goes. */
export function meanOf(v: Val | undefined): number {
  if (typeof v === 'number') return v;
  if (!isObj(v)) return 0;
  const o = isObj(v.value) ? v.value : v, low = num(o.min_inclusive) ?? num(o.min), high = num(o.max_inclusive) ?? num(o.max);
  switch (typeOf(v)) {
    case 'constant': return num(v.value) ?? 0;
    case 'weighted_list': { const list = (Array.isArray(v.distribution) ? v.distribution : []).filter(isObj), all = list.reduce((n, x) => n + (num(x.weight) ?? 1), 0); return list.reduce((n, x) => n + meanOf(x.data) * (num(x.weight) ?? 1), 0) / (all || 1); }
    case 'biased_to_bottom': return low !== undefined && high !== undefined ? low + (high - low) / 4 : 0;
    case 'clamped': return Math.max(low ?? -Infinity, Math.min(high ?? Infinity, meanOf(v.source)));
    case 'clamped_normal': return num(v.mean) ?? 0;
    default: return low !== undefined && high !== undefined ? (low + high) / 2 : 0;
  }
}
export function spanOf(v: Val | undefined, or: Span = [0, 0]): Span {
  if (typeof v === 'number') return [v, v];
  if (!isObj(v)) return or;
  if (typeOf(v) === 'weighted_list') { const all = (Array.isArray(v.distribution) ? v.distribution : []).filter(isObj).map((x) => spanOf(x.data)); return all.length ? [Math.min(...all.map((x) => x[0])), Math.max(...all.map((x) => x[1]))] : or; }
  const o = isObj(v.value) ? v.value : v, low = num(o.min_inclusive) ?? num(o.min), high = num(o.max_inclusive) ?? num(o.max);
  return low !== undefined && high !== undefined ? [low, high] : num(v.value) !== undefined ? [num(v.value)!, num(v.value)!] : or;
}
/** The blocks a provider gives, with how often. */
function blocksOf(v: Val | undefined, lib: Library, deep = 0): [string, number][] {
  if (deep > 6 || v === undefined) return [];
  if (typeof v === 'string') { const known = lib.state(full(v)); return known === undefined ? [[full(v), 1]] : blocksOf(known, lib, deep + 1); }
  if (!isObj(v)) return [];
  const id = v.id ?? v.Name;
  if (typeof id === 'string') return [[full(id), 1]];
  const some = (list: Val | undefined, by = 1) => (Array.isArray(list) ? list : []).flatMap((x) => { const own = isObj(x) && 'data' in x ? x : { data: x, weight: 1 }; return blocksOf(own.data, lib, deep + 1).map(([b, n]): [string, number] => [b, n * (num(own.weight) ?? 1) * by]); });
  switch (typeOf(v)) {
    case 'weighted': case 'weighted_state_provider': return some(v.entries);
    // Which of them there are depends on the place; here they are mixed.
    case 'noise_threshold': case 'noise_threshold_provider': return [...blocksOf(v.default_state ?? v.default, lib, deep + 1).map(([b, n]): [string, number] => [b, n * 6]), ...some(v.high_states), ...some(v.low_states, 0.3)];
    default: return [...blocksOf(v.state ?? v.source ?? v.fallback ?? v.default, lib, deep + 1), ...some(v.states)];
  }
}
const first = (v: Val | undefined, lib: Library, or: string) => blocksOf(v, lib)[0]?.[0] ?? or;

interface Made { of: [number, Grow[]][]; tries?: number; spread?: number }
/** What a feature is, by itself or as an ID, also of one with a placement; `bare`: it is the ID of one without, which may have the same name. */
function made(ref: Val | undefined, lib: Library, deep = 0, bare = false): Made {
  if (deep > 12 || ref === undefined) return { of: [] };
  if (typeof ref === 'string') { const id = full(ref); return made((bare ? undefined : lib.placed(id)) ?? lib.feature(id), lib, deep + 1); }
  if (!isObj(ref)) return { of: [] };
  if (!('type' in ref)) return made(ref.feature, lib, deep + 1, true);
  const c = valuesOf(ref), next = (v: Val | undefined) => made(v, lib, deep + 1), one = (...g: Grow[]): Made => ({ of: [[1, g]] }), scaled = (m: Made, by: number): [number, Grow[]][] => { const all = m.of.reduce((n, x) => n + x[0], 0) || 1; return m.of.length ? m.of.map(([n, g]) => [(n / all) * by, g]) : [[by, []]]; };
  switch (typeOf(ref)) {
    case 'random_selector': {
      // Each is asked in its turn, and the last one is what is left.
      let left = 1;
      const out: [number, Grow[]][] = [];
      for (const x of Array.isArray(c.features) ? c.features : []) if (isObj(x)) { const p = left * Math.max(0, Math.min(1, num(x.chance) ?? 0)); out.push(...scaled(next(x.feature), p)); left -= p; }
      out.push(...scaled(next(c.default), left));
      return { of: out };
    }
    case 'weighted_random_selector': return { of: (Array.isArray(c.features) ? c.features : []).flatMap((x) => (isObj(x) ? scaled(next(x.data), num(x.weight) ?? 1) : [])) };
    case 'simple_random_selector': return { of: (Array.isArray(c.features) ? c.features : []).flatMap((x) => scaled(next(x), 1)) };
    case 'random_boolean_selector': return { of: [...scaled(next(c.feature_true), 1), ...scaled(next(c.feature_false), 1)] };
    // All of them at the same place; of each the one there is most of.
    case 'overlay': case 'sequence': return one(...(Array.isArray(c.features) ? c.features : []).flatMap((x) => [...next(x).of].sort((a, b) => b[0] - a[0])[0]?.[1] ?? []).filter((g) => g.kind !== 'block'));
    case 'random_patch': case 'flower': case 'no_bonemeal_flower': { const m = next(c.feature); return { of: m.of, tries: (num(c.tries) ?? 128) / ((num(c.y_spread) ?? 3) + 1), spread: num(c.xz_spread) ?? 7 }; }
    case 'simple_block': return one({ kind: 'block', of: blocksOf(c.to_place, lib) });
    case 'nether_forest_vegetation': return { of: one({ kind: 'block', of: blocksOf(c.state_provider, lib) }).of, tries: (num(c.spread_width) ?? 8) ** 2, spread: num(c.spread_width) ?? 8 };
    case 'block_column': { const l = (Array.isArray(c.layers) ? c.layers : []).filter(isObj)[0]; return l ? one({ kind: 'column', block: first(l.provider, lib, 'minecraft:cactus'), height: spanOf(l.height, [1, 3]) }) : { of: [] }; }
    case 'kelp': return one({ kind: 'column', block: 'minecraft:kelp_plant', height: [1, 10] });
    case 'seagrass': return one({ kind: 'block', of: [['minecraft:tall_seagrass', (num(c.probability) ?? 0.3) * 10], ['minecraft:seagrass', 10 - (num(c.probability) ?? 0.3) * 10]] });
    case 'vegetation_patch': case 'waterlogged_vegetation_patch': return one({ kind: 'patch', ground: first(c.ground_state, lib, 'minecraft:moss_block'), radius: spanOf(c.xz_radius, [3, 5]), chance: num(c.vegetation_chance) ?? 0, of: next(c.vegetation_feature).of.flatMap(([n, g]) => g.flatMap((x): [string, number][] => (x.kind === 'block' ? x.of.map(([b, m]) => [b, m * n]) : x.kind === 'column' ? [[x.block, n]] : []))) });
    case 'bamboo': return one({ kind: 'bamboo' });
    case 'chorus_plant': return one({ kind: 'chorus' });
    case 'huge_red_mushroom': case 'huge_brown_mushroom': return one({ kind: 'mushroom', red: typeOf(ref) === 'huge_red_mushroom' });
    case 'huge_fungus': return one({ kind: 'fungus', stem: first(c.stem_state ?? c.stem_provider, lib, 'minecraft:crimson_stem'), hat: first(c.hat_state ?? c.hat_provider, lib, 'minecraft:nether_wart_block') });
    case 'tree': {
      const t = isObj(c.trunk_placer) ? c.trunk_placer : {}, f = isObj(c.foliage_placer) ? c.foliage_placer : {};
      return one({ kind: 'tree', trunk: typeOf(t).replace(/_trunk_placer$/, ''), base: num(t.base_height) ?? 5, more: [num(t.height_rand_a) ?? 0, num(t.height_rand_b) ?? 0], log: first(c.trunk_provider, lib, 'minecraft:oak_log'),
        crown: typeOf(f).replace(/_foliage_placer$/, ''), config: c });
    }
    default: return { of: [] };
  }
}
/** How often a place that is moved up or down by some blocks is right on the ground again: only there something grows. */
function levelOf(v: Val | undefined): number { const [a, b] = spanOf(v), m = Math.max(Math.abs(a), Math.abs(b)); return a > 0 || b < 0 || !m ? 1 : isObj(v) && typeOf(v) === 'trapezoid' && a === -b && !(num(v.plateau) ?? 0) ? 1 / (m + 1) : 1 / (b - a + 1); }
/** A feature with its placement; undefined for one below the ground, or that nothing grows of. */
export function plantOf(ref: Val, lib: Library): Plant | undefined {
  const placed = typeof ref === 'string' ? lib.placed(full(ref)) : ref;
  if (!isObj(placed)) return undefined;
  const m = made(placed.feature, lib, 0, true), steps = (Array.isArray(placed.placement) ? placed.placement : []).filter(isObj);
  let count = 1, tries = 1, level = 1, spread = 0, square = false, layers = false, deep = false, rare = 8, hangs: boolean | undefined;
  for (const s of steps) {
    let n: number | undefined;
    switch (typeOf(s)) {
      case 'height_range': deep = true; break;
      // Any height will do for one that looks for ground from there; without that it has to be right on it.
      case 'block_predicate_filter': if (deep && hangs === undefined && tries === 1) rare = 60; break;
      case 'environment_scan': hangs = s.direction_of_search === 'up'; layers = true; break;
      case 'count': n = meanOf(s.count); break;
      case 'count_on_every_layer': n = meanOf(s.count); layers = square = true; count *= n; n = undefined; break;
      case 'rarity_filter': count /= num(s.chance) ?? 1; break;
      case 'noise_threshold_count': n = (num(s.above_noise) ?? 0) * 0.85 + (num(s.below_noise) ?? 0) * 0.15; break;
      case 'noise_based_count': n = (num(s.noise_to_count_ratio) ?? 0) * Math.max(0.12, (num(s.noise_offset) ?? 0) + 0.1); break;
      case 'in_square': square = true; break;
      case 'offset': case 'random_offset': { const span = spanOf(s.x ?? s.xz_spread); spread = Math.max(spread, Math.abs(span[0]), Math.abs(span[1])); level *= levelOf(s.y ?? s.y_spread); break; }
    }
    if (n !== undefined) { if (square) tries *= n; else count *= n; }
  }
  // What is at any height below the ground is not looked for, but what stands or hangs in caves is; of the places many are in none.
  if (deep && hangs === undefined) return undefined;
  if (deep) count /= rare;
  const of = m.of.filter(([n]) => n > 0);
  if (!of.some(([, g]) => g.length) || count <= 0) return undefined;
  return { count, tries: Math.max(1, Math.round(tries * (m.tries ?? 1) * (deep || layers ? 1 : level))), spread: Math.max(spread, m.spread ?? 0), layers, ...(hangs ? { hangs } : {}), of };
}
/** All that grows on the ground of a biome. */
/** `less`: which features are shown in another way. */
export function plantsOf(biome: Obj, lib: Library, less?: (id: string) => boolean): Plant[] {
  const step = Array.isArray(biome.features) ? biome.features[9] : undefined;
  return (Array.isArray(step) ? step : []).filter((f) => !less || typeof f !== 'string' || !less(f)).flatMap((f) => plantOf(f, lib) ?? []);
}
