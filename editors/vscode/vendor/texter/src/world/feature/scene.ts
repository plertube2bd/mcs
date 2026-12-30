/** What a feature is shown in: the ground it is made for, or rock all around it, and how it is put there. Nothing of the page here. */
import { short } from '../../item/core/data.ts';
import { isObj, type Obj, type Val } from '../../item/core/value.ts';
import { build, configOf, placesOf, resolved } from './build.ts';
import { chancesOf, Dice, listOf, typeOf } from './numbers.ts';
import { AIR, block, provided, Space, stateOf, type Block, type Library, type Place, type World } from './space.ts';

/** `ground`: on it; `rock`: within it; `ceiling`: below one; `cave`: between a floor and a ceiling; `water`: on the ground of the sea; `shore`: beside water; `wall`: at one; `none`: there is nothing to be seen. */
export type Stage = 'ground' | 'shore' | 'wall' | 'rock' | 'ceiling' | 'cave' | 'water' | 'none';
const STAGES: Record<string, Stage> = {
  tree: 'ground', huge_fungus: 'ground', ore: 'rock', scattered_ore: 'rock', no_surface_ore: 'rock', emerald_ore: 'rock', replace_single_block: 'rock', geode: 'rock', netherrack_replace_blobs: 'rock', spring_feature: 'rock',
  vines: 'wall', weeping_vines: 'ceiling', glowstone_blob: 'ceiling', dripstone_cluster: 'cave', speleothem_cluster: 'cave', large_dripstone: 'cave', large_speleothem: 'cave',
  kelp: 'water', seagrass: 'water', sea_pickle: 'water', coral_tree: 'water', coral_claw: 'water', coral_mushroom: 'water', iceberg: 'water', blue_ice: 'water', underwater_magma: 'water',
  fossil: 'none', template: 'none', freeze_top_layer: 'none', fill_layer: 'none', no_op: 'none',
};
/** All features within one, itself first. */
export function* within(ref: Val | undefined, lib: Library, seen = new Set<string>(), bare = false): Generator<Obj> {
  if (typeof ref === 'string') { if (seen.has((bare ? 'b' : '') + ref)) return; seen.add((bare ? 'b' : '') + ref); }
  const v = resolved(ref, { lib }, bare);
  if (!v) return;
  yield v;
  if (!('type' in v)) { yield* within(v.feature, lib, seen, true); return; }
  const c = configOf(v);
  for (const f of listOf(c.features)) yield* within(isObj(f) && !('type' in f) ? (f.data !== undefined ? f.data as Val : 'chance' in f ? f.feature as Val : f) : f, lib, seen);
  if (typeof c.features === 'string') yield* within(c.features, lib, seen);
  for (const k of ['default', 'feature', 'feature_true', 'feature_false', 'vegetation_feature', 'cap_feature']) if (c[k] !== undefined) yield* within(c[k] as Val, lib, seen);
}
/** Where it is made to be. */
export function stageOf(v: Val | undefined, lib: Library): Stage {
  const all = [...within(v, lib)], kinds = all.filter((x) => 'type' in x).map(typeOf), text = JSON.stringify(all);
  const known = kinds.map((k) => STAGES[k]).find((s) => s && s !== 'none');
  if (known) return known;
  if (kinds.length && kinds.every((k) => STAGES[k] === 'none' || /selector$|^(overlay|sequence)$/.test(k))) return 'none';
  if (kinds.includes('vegetation_patch') && /"surface":"ceiling"/.test(text)) return 'ceiling';
  if (/"direction":"down"/.test(text) || /weeping_vines|glowstone/.test(text)) return 'ceiling';
  if (/sugar_cane|firefly_bush/.test(text) && all.length < 5) return 'shore';
  return /"(minecraft:)?(kelp|kelp_plant|seagrass|tall_seagrass|sea_pickle|[a-z]+_coral(_block)?)"/.test(text) || /coral/.test(text) ? 'water' : 'ground';
}
/** The block it stands on, or is in. */
export function groundOf(v: Val | undefined, lib: Library, stage: Stage): Block {
  const all = [...within(v, lib)], text = JSON.stringify(all), has = (r: RegExp) => r.test(text);
  if (stage === 'rock') {
    for (const f of all) for (const t of listOf(configOf(f).targets)) if (isObj(t) && isObj(t.target)) { const x = t.target, tag = String(x.tag ?? ''); if (/block_match|blockstate/.test(String(x.predicate_type))) return stateOf(x.block ?? x.block_state) ?? block('stone'); if (/nether|netherrack/.test(tag)) return block('netherrack'); if (/deepslate/.test(tag)) return block('deepslate'); return block('stone'); }
    for (const f of all) { const s = stateOf(configOf(f).target); if (s) return s; }
    return block(has(/netherrack/) ? 'netherrack' : 'stone');
  }
  for (const f of all) { const s = stateOf(configOf(f).valid_base_block); if (s) return s; }
  if (stage === 'ceiling') return block(has(/weeping|glowstone|nether_wart/) ? 'netherrack' : 'stone');
  if (stage === 'cave') return block(has(/sulfur/) ? 'sulfur' : 'stone');
  if (stage === 'water') return block('sand');
  if (has(/chorus|end_stone|end_gateway|end_spike|end_podium|obsidian/)) return block('end_stone');
  if (has(/"(minecraft:)?(cactus|dead_bush|short_dry_grass|tall_dry_grass)"|desert_well|sandstone/)) return block('sand');
  if (has(/warped_|twisting/) && !has(/"crimson_nylium"/)) return block('warped_nylium');
  if (has(/crimson_|nether_sprouts/)) return block('crimson_nylium');
  if (has(/soul_fire/)) return block('soul_soil');
  if (has(/basalt|blackstone|delta|magma_block|fire"/)) return block('netherrack');
  if (has(/packed_ice|snow_block|powder_snow|_on_snow/)) return block('snow_block');
  if (has(/mangrove|mud"/)) return block('mud');
  if (has(/clay_pool|dripleaf|glow_lichen|sculk|monster_room|spawner/)) return block('stone');
  if (has(/red_mushroom|brown_mushroom/) && all.some((f) => /huge_/.test(typeOf(f))) && all.length < 4) return block('mycelium');
  return block('grass_block');
}
/** How high a cave is, for what is on its ceiling. */
export const ROOM = 14;
export interface Shown { space: Space; stage: Stage; /** Where it began. */ at: Place; ok: boolean }
export interface Ask { ref: Val | undefined; lib: Library; version: string; seed: number; stage?: Stage; /** Half of the rock is air, for what goes there. */ open?: boolean }
const make = (stage: Stage, ground: Block, open = false): Space => {
  switch (stage) {
    case 'rock': return new Space(ground, 0, open ? (_, __, z) => (z > 0 ? AIR : ground) : () => ground);
    case 'ceiling': return new Space(ground, 0, (_, y) => (y >= ROOM ? ground : AIR));
    case 'cave': return new Space(ground, 0, (_, y) => (y < 0 || y >= ROOM ? ground : AIR));
    case 'water': return new Space(ground, 0, (_, y) => (y < 0 ? ground : y < ROOM ? block('water') : AIR));
    case 'shore': return new Space(ground, 0, (x, y, z) => (y >= 0 ? AIR : y === -1 && Math.abs(x + Math.round(Math.sin(z / 3))) < 1 ? block('water') : ground));
    case 'wall': return new Space(ground, 0, (_, y, z) => (y < 0 || (z < 0 && y < ROOM) ? ground : AIR));
    default: return new Space(ground);
  }
};
const START: Record<Stage, Place> = { ground: [0, 0, 0], shore: [0, 0, 0], wall: [0, 6, 0], rock: [0, 0, 0], ceiling: [0, ROOM - 1, 0], cave: [0, 0, 0], water: [0, 0, 0], none: [0, 0, 0] };
/** One feature, by itself. Some do not come up each time: the next seeds are tried then. */
export function show({ ref, lib, version, seed, stage = stageOf(ref, lib), open }: Ask): Shown {
  const ground = groundOf(ref, lib, stage), floats = [...within(ref, lib)].some((f) => typeOf(f) === 'iceberg'), at: Place = floats ? [0, ROOM, 0] : START[stage];
  let space = make(stage, ground, open);
  if (stage === 'none') return { space, stage, at, ok: false };
  for (let n = 0; n < 24; n++) {
    space = make(stage, ground, open);
    const w: World = { space, r: new Dice(seed + n * 7919), lib, version, span: { bottom: -64, top: 320 } };
    // What spreads from others of its kind has to have one to begin at.
    for (const f of within(ref, lib)) if (typeOf(f) === 'random_neighbor_spread') { const seedling = configOf(f).accepted_neighbors, b = typeof seedling === 'string' && !seedling.startsWith('#') ? stateOf(seedling) : undefined; if (b && b.id !== ground.id) space.set(...at, b); }
    build(ref, w, at);
    if (space.blocks.size) return { space, stage, at, ok: true };
  }
  return { space, stage, at, ok: false };
}

/** What a block state provider gives, on a square of ground: a block at each place, where it gives one. One that has rules is for the ground itself. */
export function fieldOf(ref: Val | undefined, lib: Library, version: string, seed: number, wide: number): Shown {
  const rules = (v: Val | undefined, deep = 0): boolean => { const x = typeof v === 'string' ? lib.state(v.includes(':') ? v : 'minecraft:' + v) : v; return isObj(x) && deep < 8 && (/^rule_based/.test(typeOf(x)) || rules(x.source as Val, deep + 1)); };
  const under = rules(ref), y = under ? -1 : 0, space = make('ground', block('grass_block')), w: World = { space, r: new Dice(seed), lib, version, span: { bottom: -64, top: 320 } }, from = -Math.floor(wide / 2);
  // All of them are asked for before one is put there: none has the others around it.
  const all: [Place, Block][] = [];
  for (let x = from; x < from + wide; x++) for (let z = from; z < from + wide; z++) { const b = provided(ref, w, [x, y, z]); if (b) all.push([[x, y, z], b]); }
  for (const [p, b] of all) space.set(...p, b);
  return { space, stage: 'ground', at: [0, 0, 0], ok: all.length > 0 };
}
/** How often it gives each block, over a square that is large enough for its noise. */
export function sharesOf(ref: Val | undefined, lib: Library, version: string, seed: number): { id: string; share: number }[] {
  const by = new Map<string, number>(), { space } = fieldOf(ref, lib, version, seed, 128);
  let all = 0;
  for (const b of space.blocks.values()) { all++; by.set(b.id, (by.get(b.id) ?? 0) + 1); }
  return [...by].map(([id, n]) => ({ id, share: n / all })).sort((a, b) => b.share - a.share);
}

// ---- placed in a chunk -------------------------------------------------------------------------------------

export interface Chunk extends Shown { /** How many places came of each modifier. */ counts: number[]; places: number; below: boolean }
/** Whether it is put at heights of its own, and not on the ground. */
export const isDeep = (placement: Val | undefined) => listOf(placement).some((m) => typeOf(m) === 'height_range') && !listOf(placement).some((m) => typeOf(m) === 'heightmap');
/** A placed feature as it is put into one chunk; `span`: from where to where the world goes. */
export function chunkOf(json: Obj, lib: Library, version: string, seed: number, span: { bottom: number; top: number }): Chunk {
  const natural = stageOf(json, lib), deep = isDeep(json.placement), stage: Stage = deep ? 'rock' : natural === 'rock' ? 'ground' : natural === 'ceiling' || natural === 'cave' ? 'ground' : natural, ground = groundOf(json, lib, deep ? 'rock' : stage), space = make(stage, ground), w: World = { space, r: new Dice(seed), lib, version, span }, counts: number[] = [];
  const places = placesOf(json.placement, w, [0, 0, 0], counts).slice(0, 4000);
  for (const p of places) { if (space.blocks.size > 60000) break; build(json.feature, w, p, true); }
  return { space, stage, at: [0, 0, 0], ok: space.blocks.size > 0, counts, places: places.length, below: deep };
}
/** Of many seeds: how many blocks of each kind come of it, and how large it gets. */
export interface Stats { runs: number; blocks: { id: string; mean: number; least: number; most: number }[]; total: { mean: number; least: number; most: number }; size: { mean: Place; most: Place } }
export function statsOf(ask: Ask, runs = 200): Stats | undefined {
  const by = new Map<string, number[]>(), totals: number[] = [], sizes: Place[] = [], until = performance.now() + 250;
  let n = 0;
  for (; n < runs && (n < 8 || performance.now() < until); n++) {
    const { space, ok } = show({ ...ask, seed: ask.seed + n * 101 });
    if (!ok) { totals.push(0); continue; }
    const here = new Map<string, number>(), low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
    let total = 0;
    for (const [key, b] of space.blocks) { if (/(^|:)(cave_)?air$/.test(b.id)) continue; total++; here.set(b.id, (here.get(b.id) ?? 0) + 1); const p = [Math.floor(key / 4194304), Math.floor(key / 2048) % 2048, key % 2048]; p.forEach((v, i) => { low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v); }); }
    totals.push(total);
    if (total) sizes.push(high.map((v, i) => v - low[i] + 1) as unknown as Place);
    for (const [id, m] of here) { const l = by.get(id) ?? []; l[n] = m; by.set(id, l); }
  }
  if (!sizes.length) return undefined;
  const about = (l: number[]) => { const all = Array.from({ length: n }, (_, i) => l[i] ?? 0); return { mean: all.reduce((a, b) => a + b, 0) / n, least: Math.min(...all), most: Math.max(...all) }; };
  return { runs: n, blocks: [...by].map(([id, l]) => ({ id, ...about(l) })).sort((a, b) => b.mean - a.mean), total: about(totals), size: { mean: [0, 1, 2].map((i) => sizes.reduce((a, s) => a + s[i], 0) / sizes.length) as unknown as Place, most: [0, 1, 2].map((i) => Math.max(...sizes.map((s) => s[i]))) as unknown as Place } };
}
export const nameOf = (id: string) => short(id).split('_').map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' ');
export { chancesOf };
