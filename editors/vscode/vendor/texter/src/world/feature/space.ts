/** The blocks that a feature is built into: a flat ground with air above, which knows only what is other than that. Nothing of the page here. */
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { read, seeded, type Sampler } from '../noise/core.ts';
import { choose, Dice, intOf, listOf, typeOf, weights } from './numbers.ts';

/** A block with its state. */
export interface Block { id: string; p?: Readonly<Record<string, string>> }
export type Place = readonly [number, number, number];
export const AIR: Block = { id: 'minecraft:air' };
export const block = (id: string, p?: Record<string, string>): Block => ({ id: full(id), ...(p ? { p } : {}) });
export const isAir = (b: Block) => /(^|:)(cave_|void_)?air$/.test(b.id);
/** Those that others take the place of, and that nothing stands on. */
const SOFT = /(^|_)(grass|fern|vine|vines|flower|bush|sapling|roots|mushroom|fungus|sprouts|carpet|petals|litter|snow|lichen|vein|seagrass|kelp|dandelion|poppy|orchid|allium|bluet|tulip|daisy|cornflower|valley|lily_pad|azalea|moss_carpet|propagule|wildflowers|plant)$/;
export const isSoft = (b: Block) => isAir(b) || isFluid(b) || SOFT.test(short(b.id));
export const isFluid = (b: Block) => /:(water|lava|bubble_column)$/.test(b.id);
export const isLeaf = (b: Block) => /_leaves$/.test(b.id);

const FAR = 1024;
export const keyOf = (x: number, y: number, z: number) => ((x + FAR) * 2048 + y + FAR) * 2048 + z + FAR;
export const placeOf = (key: number): [number, number, number] => [Math.floor(key / 4194304) - FAR, (Math.floor(key / 2048) % 2048) - FAR, (key % 2048) - FAR];
/** `surface`: the first height with air; `fill`: what is there else, such as stone all around for what is below the ground. */
export class Space {
  readonly blocks = new Map<number, Block>();
  constructor(readonly ground: Block, readonly surface = 0, readonly fill?: (x: number, y: number, z: number) => Block) {}
  get(x: number, y: number, z: number): Block { return this.blocks.get(keyOf(x, y, z)) ?? this.base(x, y, z); }
  base(x: number, y: number, z: number): Block { return this.fill ? this.fill(x, y, z) : y < this.surface ? this.ground : AIR; }
  set(x: number, y: number, z: number, b: Block) { if (Math.abs(x) >= FAR || Math.abs(y) >= FAR || Math.abs(z) >= FAR) return; this.blocks.set(keyOf(x, y, z), b); }
  has(x: number, y: number, z: number) { return this.blocks.has(keyOf(x, y, z)); }
  /** The first free height at a place. */
  top(x: number, z: number): number { let y = this.surface; while (!isSoft(this.get(x, y, z)) && y < FAR) y++; while (y > -FAR && isSoft(this.get(x, y - 1, z)) && y > this.surface - 64) y--; return y; }
}

/** The files that a feature names; undefined for one that is not known. */
export interface Library { placed(id: string): Val | undefined; feature(id: string): Val | undefined; state(id: string): Val | undefined }
export interface World { space: Space; r: Dice; lib: Library; version: string; /** From where to where it goes, for heights. */ span: { bottom: number; top: number }; /** How deep one is in features that name others. */ deep?: number }

const properties = (v: Val | undefined): Record<string, string> | undefined => (isObj(v) && Object.keys(v).length ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])) : undefined);
/** A block state as it is written: an ID, or an object with Name, or id since 26.3. */
export function stateOf(v: Val | undefined): Block | undefined {
  if (typeof v === 'string') return { id: full(v) };
  const id = isObj(v) ? v.id ?? v.Name : undefined;
  if (typeof id !== 'string') return undefined;
  const p = properties((v as Obj).properties ?? (v as Obj).Properties);
  return { id: full(id), ...(p ? { p } : {}) };
}
const noises = new Map<string, Sampler>();
/** The noise of a block state provider at a place, as the game has it: it has a seed of its own, whatever that of the world is. */
function noiseAt(v: Obj, key: 'noise' | 'slow_noise', scale: 'scale' | 'slow_scale', version: string, [x, y, z]: Place): number {
  const json = isObj(v[key]) ? v[key] : {}, seed = num(v.seed) ?? 0, name = `${seed} ${JSON.stringify(json)}`, k = num(v[scale]) ?? 1;
  let n = noises.get(name);
  if (!n) { if (noises.size > 60) noises.clear(); noises.set(name, (n = seeded(read(json, version || '1.21'), seed))); }
  return n(x * k, y * k, z * k);
}
/** One of a list, by a value from -1 to 1. */
const byNoise = (l: Val[], value: number): Val | undefined => l[Math.floor(Math.max(0, Math.min(0.9999, (1 + value) / 2)) * l.length)];
/** Both ends of a range, which is a number, two of them, or an object. */
export const rangeOf = (v: Val | undefined): [number, number] => (isObj(v) ? [num(v.min_inclusive) ?? 1, num(v.max_inclusive) ?? 1] : Array.isArray(v) ? [num(v[0]) ?? 1, num(v[1]) ?? 1] : [num(v) ?? 1, num(v) ?? 1]);
const AXES = ['x', 'y', 'z'];
/** What a block state provider gives at a place. */
export function provided(v: Val | undefined, w: World, [x, y, z]: Place, deep = 0): Block | undefined {
  if (deep > 12) return undefined;
  if (typeof v === 'string') { const known = w.lib.state(full(v)); return known === undefined ? { id: full(v) } : provided(known, w, [x, y, z], deep + 1); }
  const own = stateOf(v);
  if (own || !isObj(v)) return own;
  const next = (n: Val | undefined) => provided(n, w, [x, y, z], deep + 1), states = listOf(v.states), { r } = w, pick = (l: Val[]) => (l.length ? stateOf(l[r.int(l.length)]) : undefined);
  switch (typeOf(v).replace(/_(state_)?provider$|_block_provider$/, '')) {
    case 'simple': return next(v.state);
    case 'weighted': case 'weighted_state': return next(choose(r, weights(v.entries)));
    case 'rotated': { const b = next(v.state); return b && { ...b, p: { ...b.p, axis: AXES[r.int(3)] } }; }
    case 'randomized_int': case 'randomized_int_state': { const b = next(v.source); return b && typeof v.property === 'string' ? { ...b, p: { ...b.p, [v.property]: String(intOf(v.values, r)) } } : b; }
    case 'rule_based': case 'rule_based_state': { for (const rule of listOf(v.rules)) if (isObj(rule) && test(rule.if_true, w, [x, y, z])) return next(rule.then); return next(v.fallback); }
    case 'noise': return stateOf(byNoise(states, noiseAt(v, 'noise', 'scale', w.version, [x, y, z])));
    case 'dual_noise': {
      // A slow noise says how many of them are here, and which.
      const slow = (p: Place) => noiseAt(v, 'slow_noise', 'slow_scale', w.version, p), [low, high] = rangeOf(v.variety), t = Math.max(0, Math.min(1, (slow([x, y, z]) + 1) / 2)), many = Math.trunc(low + t * (high + 1 - low));
      return stateOf(byNoise(Array.from({ length: Math.max(1, many) }, (_, i) => byNoise(states, slow([x + i * 54545, y, z + i * 34234])) ?? ''), noiseAt(v, 'noise', 'scale', w.version, [x, y, z])));
    }
    case 'noise_threshold': return noiseAt(v, 'noise', 'scale', w.version, [x, y, z]) < (num(v.threshold) ?? 0) ? pick(listOf(v.low_states)) : r.float() < (num(v.high_chance) ?? 0) ? pick(listOf(v.high_states)) : stateOf(v.default_state);
    case 'random_block': return Array.isArray(v.blocks) ? pick(v.blocks) : typeof v.blocks === 'string' ? sampleOf(v.blocks) : undefined;
    case 'copy_properties': return next(v.source);
    default: return undefined;
  }
}
/** One of the blocks of a tag, or a block. */
export const sampleOf = (v: string): Block => { if (!v.startsWith('#')) return { id: full(v) }; const t = short(v.slice(1)); return { id: 'minecraft:' + (/coral_block/.test(t) ? 'brain_coral_block' : /wall_coral/.test(t) ? 'brain_coral_fan' : /coral/.test(t) ? 'brain_coral' : /flower/.test(t) ? 'poppy' : /log/.test(t) ? 'oak_log' : /leaves/.test(t) ? 'oak_leaves' : /ice/.test(t) ? 'packed_ice' : 'stone') }; };

/** Whether a block is in a tag: for those that matter here, by what they are for. */
export function tagged(tag: string, b: Block): boolean {
  const t = short(tag.replace(/^#/, '')), id = short(b.id);
  if (/(^|_)air$/.test(t)) return isAir(b);
  if (/^(replaceable|replaceable_by_trees|replaceable_plants)/.test(t)) return isSoft(b) || (/trees/.test(t) && isLeaf(b));
  if (/leaves/.test(t)) return isLeaf(b);
  if (/^logs|_logs$/.test(t)) return /_(log|stem|wood|hyphae)$/.test(id);
  if (/^ice$/.test(t)) return /ice$/.test(id);
  if (/deepslate/.test(t)) return /deepslate|tuff/.test(id);
  if (/stone_ore/.test(t)) return /^(stone|granite|diorite|andesite)$/.test(id);
  if (/^sand|sand$/.test(t)) return /sand$/.test(id);
  if (/dirt|grass|soil|azalea|bamboo|supports|mushroom_grow|valid_spawn/.test(t) && !/not_/.test(t)) return /dirt|grass_block|podzol|mycelium|moss_block|mud|nylium|sand|clay|gravel|farmland/.test(id);
  if (/cannot_replace|features_cannot|geode_invalid|invalid/.test(t)) return /bedrock|chest|spawner|end_portal|water|lava|air|ice/.test(id) && !isAir(b);
  return !isSoft(b);
}
const among = (v: Val | undefined, b: Block): boolean => (typeof v === 'string' ? (v.startsWith('#') ? tagged(v, b) : full(v) === b.id) : listOf(v).some((x) => typeof x === 'string' && among(x, b)));
export { among };
/** Whether a block predicate is true at a place; what cannot be known here is. */
export function test(v: Val | undefined, w: World, [x, y, z]: Place): boolean {
  if (!isObj(v)) return true;
  const o = listOf(v.offset).map((n) => num(n) ?? 0), at: Place = [x + (o[0] ?? 0), y + (o[1] ?? 0), z + (o[2] ?? 0)], b = w.space.get(...at);
  switch (typeOf(v)) {
    case 'all_of': return listOf(v.predicates).every((p) => test(p, w, [x, y, z]));
    case 'any_of': return listOf(v.predicates).some((p) => test(p, w, [x, y, z]));
    case 'not': return !test(v.predicate, w, [x, y, z]);
    case 'matching_blocks': return among(v.blocks, b);
    case 'matching_block_tag': return typeof v.tag === 'string' && tagged(v.tag, b);
    case 'matching_fluids': return listOf(typeof v.fluids === 'string' ? [v.fluids] : v.fluids).some((f) => (/empty/.test(String(f)) ? !isFluid(b) : isFluid(b) && (String(f).startsWith('#') ? short(b.id) === short(String(f).slice(1)) : full(String(f)).replace('flowing_', '') === b.id)));
    case 'solid': return !isSoft(b);
    case 'replaceable': return isSoft(b);
    case 'has_sturdy_face': return !isSoft(b) && !isLeaf(b);
    case 'would_survive': { const below = w.space.get(at[0], at[1] - 1, at[2]), s = stateOf(v.state); return s && /_wall_|vine|lichen|hanging|spore_blossom/.test(s.id) ? true : !isSoft(below) && !(s && /cactus/.test(s.id) && !/sand$|cactus$/.test(below.id)); }
    case 'volume_match': { const a = listOf(v.min).map((n) => num(n) ?? 0), c = listOf(v.max).map((n) => num(n) ?? 0); for (let i = a[0] ?? 0; i <= (c[0] ?? 0); i++) for (let j = a[1] ?? 0; j <= (c[1] ?? 0); j++) for (let k = a[2] ?? 0; k <= (c[2] ?? 0); k++) if (!test(v.match, w, [x + i, y + j, z + k])) return false; return true; }
    default: return true;
  }
}
