/** Biomes: where their values are in each version, how their climate looks, what lives there, and in which order their features are. Nothing of the page or VS Code here. */
import { compareVersions, full, short } from '../../item/core/data.ts';
import { get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { attribute, css } from '../dimension/core.ts';
import type { Presets } from '../presets.ts';

/** From these versions on, colors are written as #rrggbb and those of the air are attributes; and mobs are an attribute. */
export const ATTRIBUTES = '1.21.11', SPAWNS = '26.3';
const since = (version: string, first: string) => compareVersions(version, first) >= 0;
/** The biomes of the game as the other presets are; what several of them have is there once. */
export function unpacked({ biomes, parts }: { biomes: Presets; parts: Val[] }): Presets {
  const made: Val[] = [], open = (v: Val): Val => (typeof v === 'string' && /^@\d+$/.test(v) ? (made[Number(v.slice(1))] ??= open(parts[Number(v.slice(1))])) : Array.isArray(v) ? v.map(open) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x as Val)])) as Obj : v);
  return Object.fromEntries(Object.entries(biomes).map(([n, l]) => [n, l.map(({ s, json }) => ({ s, json: json && (open(json) as Obj) }))]));
}

// ---- attributes --------------------------------------------------------------------------------------------

/** Where an attribute is, or would be; its key may be there without minecraft:. */
export function attributePath(json: Obj, id: string): Path { const all = isObj(json.attributes) ? json.attributes : {}; return ['attributes', id in all && !('minecraft:' + id in all) ? id : 'minecraft:' + id]; }
const modified = (v: Val | undefined): v is Obj => isObj(v) && 'argument' in v && 'modifier' in v;

// ---- colors ------------------------------------------------------------------------------------------------

export const COLORS = ['sky', 'fog', 'water', 'water_fog', 'grass', 'foliage', 'dry_foliage'] as const;
export type Part = (typeof COLORS)[number];
const AIR: Partial<Record<Part, string>> = { sky: 'visual/sky_color', fog: 'visual/fog_color', water_fog: 'visual/water_fog_color' };
/** Those there are in a version. */
export const colorsOf = (version: string): readonly Part[] => COLORS.filter((c) => c !== 'dry_foliage' || since(version, '1.21.5'));
export function colorPath(json: Obj, part: Part, version: string): Path { const id = AIR[part]; return id && since(version, ATTRIBUTES) ? attributePath(json, id) : ['effects', part + '_color']; }
/** Whether the file has to say it: else the climate or the dimension does. */
export const needed = (part: Part, version: string) => part === 'water' || (!!AIR[part] && !since(version, ATTRIBUTES));
/** What the file says, as #rrggbb. */
export function ownColor(json: Obj, part: Part, version: string): string | undefined { const v = get(json, colorPath(json, part, version)) as Val | undefined; return css(modified(v) ? v.argument : v)?.toLowerCase(); }
export function withColor(json: Obj, part: Part, version: string, hex: string | undefined): Obj {
  const path = colorPath(json, part, version), v = get(json, path) as Val | undefined;
  if (hex === undefined) { const next = set(json, path, undefined) as Obj; return isObj(next.attributes) && !Object.keys(next.attributes).length ? set(next, ['attributes'], undefined) as Obj : next; }
  return set(path.length > 1 && !isObj(get(json, path.slice(0, 1))) ? { ...json, [path[0]]: {} } : json, modified(v) ? [...path, 'argument'] : path, since(version, ATTRIBUTES) ? hex : parseInt(hex.slice(1), 16)) as Obj;
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), hexOf = (c: readonly number[]) => '#' + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
/** The colors of the corners of the color maps of the game: hot and dry, cold, hot and wet. Between them they are mixed, nearly as in its pictures. */
const MAPS = { grass: ['#bfb755', '#80b497', '#47cd33'], foliage: ['#aea42a', '#60a17b', '#1abf00'] };
export function climateColor(map: keyof typeof MAPS, temperature: number, downfall: number): string {
  const t = Math.max(0, Math.min(1, temperature)), r = Math.max(0, Math.min(1, downfall)) * t, [dry, cold, wet] = MAPS[map].map(rgb);
  return hexOf(dry.map((_, i) => dry[i] * (t - r) + cold[i] * (1 - t) + wet[i] * r));
}
/** What is seen, also where the file says nothing; `air`: the colors of the dimension. */
export function shownColors(json: Obj, version: string, air: Partial<Record<Part, string>> = {}): Record<Part, string | undefined> {
  const t = num(json.temperature) ?? 0.5, d = num(json.downfall) ?? 0.5, own = (p: Part) => ownColor(json, p, version), modifier = get(json, ['effects', 'grass_color_modifier']);
  let grass = own('grass') ?? climateColor('grass', t, d);
  if (modifier === 'swamp') grass = '#6a7039'; else if (modifier === 'dark_forest') grass = hexOf(rgb(grass).map((x, i) => (x + [0x28, 0x34, 0x0a][i]) / 2));
  return { sky: own('sky') ?? air.sky ?? '#78a7ff', fog: own('fog') ?? air.fog ?? '#c0d8ff', water: own('water') ?? '#3f76e4', water_fog: own('water_fog') ?? air.water_fog ?? '#050533', grass, foliage: own('foliage') ?? climateColor('foliage', t, d), dry_foliage: own('dry_foliage') };
}

// ---- climate -----------------------------------------------------------------------------------------------

export type Fall = 'none' | 'rain' | 'snow';
/** What falls from the sky at the height of the sea, and from which height on it is snow: above 80 it gets colder by 1 every 800 blocks. */
export function fallOf(json: Obj): { fall: Fall; snowFrom?: number } {
  if (json.has_precipitation !== true) return { fall: 'none' };
  const t = num(json.temperature) ?? 0.5;
  return t < 0.15 ? { fall: 'snow' } : { fall: 'rain', snowFrom: Math.round(80 + (t - 0.15) * 800) };
}

// ---- mobs --------------------------------------------------------------------------------------------------

export const CATEGORIES = ['monster', 'creature', 'ambient', 'axolotls', 'underground_water_creature', 'water_creature', 'water_ambient', 'misc'] as const;
const NATURAL = 'gameplay/natural_mob_spawns';
/** Where the lists of mobs are, by category; undefined where the file has none yet. */
export function spawnsPath(json: Obj, version: string): Path {
  if (!since(version, SPAWNS)) return ['spawners'];
  const path = attributePath(json, NATURAL), v = get(json, path) as Val | undefined;
  return [...path, ...(modified(v) || v === undefined ? ['argument'] : []), 'spawns_by_category'];
}
export interface Mob { type: string; weight: number; /** From how many to how many at once; undefined where the number is worked out in another way. */ count?: [number, number] }
/** From how many to how many an int provider gives, for those that a field of two numbers can show. */
export function spanOf(v: Val | undefined): [number, number] | undefined {
  if (typeof v === 'number') return [v, v];
  if (!isObj(v)) return undefined;
  const type = typeof v.type === 'string' ? short(v.type) : '';
  if (type === 'constant' && num(v.value) !== undefined) return [num(v.value)!, num(v.value)!];
  const low = num(v.min_inclusive), high = num(v.max_inclusive);
  return type === 'uniform' && low !== undefined && high !== undefined ? [low, high] : undefined;
}
export function mobOf(v: Val, version: string): Mob {
  const o = isObj(v) ? v : {};
  return { type: typeof o.type === 'string' ? full(o.type) : '', weight: num(o.weight) ?? 0, count: since(version, SPAWNS) ? spanOf(o.count) : [num(o.minCount) ?? 1, num(o.maxCount) ?? 1] };
}
/** The entry with something else in it. */
export function withMob(v: Val, change: Partial<Mob>, version: string): Obj {
  const next: Obj = { ...(isObj(v) ? v : {}) };
  if (change.type !== undefined) next.type = change.type;
  if (change.weight !== undefined) next.weight = change.weight;
  if (change.count) { const [a, b] = change.count; if (!since(version, SPAWNS)) { next.minCount = a; next.maxCount = b; } else next.count = a === b ? a : { type: 'minecraft:uniform', min_inclusive: a, max_inclusive: b }; }
  return next;
}
export const newMob = (type: string, version: string) => withMob({ type, weight: 10 }, { count: [1, 4] }, version);
export function mobsOf(json: Obj, category: string, version: string): Val[] { const v = get(json, [...spawnsPath(json, version), category]); return Array.isArray(v) ? v : []; }
/** With another list for a category; what has to be around it comes with it. */
export function withMobs(json: Obj, category: string, list: Val[], version: string): Obj {
  const path = spawnsPath(json, version), first = path.slice(0, 2);
  let next = json;
  if (since(version, SPAWNS) && get(next, first) === undefined) next = { ...next, attributes: { ...(isObj(next.attributes) ? next.attributes : {}), [first[1]]: { argument: { spawns_by_category: {}, spawn_costs: {} }, modifier: 'overlay' } } };
  if (!isObj(get(next, path))) next = set(next, path, {}) as Obj;
  return set(next, [...path, category], list) as Obj;
}

// ---- features ----------------------------------------------------------------------------------------------

export const STEPS = ['raw_generation', 'lakes', 'local_modifications', 'underground_structures', 'surface_structures', 'strongholds', 'underground_ores', 'underground_decoration', 'fluid_springs', 'vegetal_decoration', 'top_layer_modification'] as const;
/** The IDs of each step; what is written out has none, and a tag is one of its own. */
export const stepsOf = (json: Obj): (string | undefined)[][] => (Array.isArray(json.features) ? json.features : []).map((s) => (Array.isArray(s) ? s.map((x) => (typeof x === 'string' ? full(x) : undefined)) : typeof s === 'string' ? [s] : []));
/** With another list for a step; the steps before it are there too then. */
export function withStep(json: Obj, step: number, list: Val): Obj { const all = Array.isArray(json.features) ? [...json.features] : []; while (all.length <= step) all.push([]); all[step] = list; while (all.length && Array.isArray(all.at(-1)) && !(all.at(-1) as Val[]).length) all.pop(); return { ...json, features: all }; }

/** Of all biomes of a dimension the game needs one order of the features of each step: which come right after which, and in which biome. */
export class Order {
  private readonly after = new Map<string, Map<string, string>>();
  add(biome: string, json: Obj) { for (const [step, ids] of stepsOf(json).entries()) for (let i = 1; i < ids.length; i++) { const [a, b] = [ids[i - 1], ids[i]]; if (!a || !b || a === b) continue; const key = `${step} ${a}`; let to = this.after.get(key); if (!to) this.after.set(key, (to = new Map())); if (!to.has(b)) to.set(b, biome); } }
  /** The biome by which one has to be before the other, if there is one. */
  before(step: number, a: string, b: string): string | undefined {
    const seen = new Set([a]), next: [string, string][] = [...this.after.get(`${step} ${a}`) ?? []];
    for (const [id, biome] of next) { if (id === b) return biome; if (seen.has(id)) continue; seen.add(id); for (const [n] of this.after.get(`${step} ${id}`) ?? []) if (!seen.has(n)) next.push([n, biome]); }
    return undefined;
  }
  /** Pairs of a biome that are the other way round in others, and features that are there twice: with these the game makes no world. */
  wrong(json: Obj): { step: number; at: number; first: string; then?: string; biome?: string }[] {
    const out: ReturnType<Order['wrong']> = [];
    for (const [step, ids] of stepsOf(json).entries()) for (let j = 0; j < ids.length; j++) {
      const b = ids[j];
      if (!b) continue;
      if (ids.indexOf(b) < j) { out.push({ step, at: j, first: b }); continue; }
      for (let i = 0; i < j; i++) { const a = ids[i], biome = a && this.before(step, b, a); if (biome) { out.push({ step, at: j, first: b, then: a, biome }); break; } }
    }
    return out;
  }
  /** The list of a step in the order that the others have; what they do not know stays behind what it was behind. */
  sorted(step: number, list: Val[]): Val[] {
    const out: Val[] = [], id = (v: Val) => (typeof v === 'string' ? full(v) : undefined);
    for (const v of list) {
      const own = id(v);
      if (own && out.some((x) => id(x) === own)) continue;
      const at = own ? out.findIndex((x) => { const other = id(x); return !!other && !!this.before(step, own, other); }) : -1;
      if (at < 0) out.push(v); else out.splice(at, 0, v);
    }
    return out;
  }
}

// ---- the picture -------------------------------------------------------------------------------------------

export type Tree = 'oak' | 'birch' | 'spruce' | 'jungle' | 'acacia' | 'dark_oak' | 'cherry' | 'mangrove' | 'pale_oak' | 'cactus' | 'crimson' | 'warped' | 'chorus' | 'mushroom';
const TREES: [RegExp, Tree][] = [[/cherry/, 'cherry'], [/mangrove/, 'mangrove'], [/pale_garden|pale_oak/, 'pale_oak'], [/dark_forest|dark_oak/, 'dark_oak'], [/mushroom_island/, 'mushroom'], [/bamboo|jungle/, 'jungle'], [/savanna|acacia/, 'acacia'], [/birch/, 'birch'], [/taiga|spruce|grove|snowy|pine/, 'spruce'], [/cactus/, 'cactus'], [/crimson/, 'crimson'], [/warped/, 'warped'], [/chorus/, 'chorus']];
export interface Scene { world: 'overworld' | 'nether' | 'end'; tree?: Tree; /** Whether snow lies on the ground. */ snow: boolean; ocean: boolean; ground: 'grass' | 'sand' | 'red_sand' | 'stone' | 'mycelium' | 'nether' | 'end' }
/** What a biome looks like, by its features and its ID. */
export function sceneOf(json: Obj, id: string): Scene {
  const steps = stepsOf(json), plants = (steps[9] ?? []).filter((x): x is string => !!x).map(short), all = steps.flat().filter((x): x is string => !!x).map(short), name = short(full(id)).split('/').pop()!, has = (r: RegExp) => all.some((x) => r.test(x));
  const world = has(/nether|glowstone|basalt|soul|crimson|warped|magma_cube|ore_quartz|ore_ancient_debris/) && !has(/^ore_coal/) ? 'nether' : has(/chorus|end_spike|end_gateway|end_island|end_platform/) || /(^|_)end($|_)/.test(name) ? 'end' : 'overworld';
  const wooded = plants.filter((x) => /tree|dark_forest|bamboo|fungi|chorus|cactus|birch|mushroom_island|pale_garden/.test(x)), tree = wooded.map((x) => TREES.find(([r]) => r.test(x))?.[1]).find((x) => x) ?? (wooded.some((x) => /tree/.test(x)) ? 'oak' : undefined);
  const ocean = /ocean|(^|_)river/.test(name) || has(/kelp|^seagrass_(normal|warm|cold|deep)/), desert = /desert|beach/.test(name) || has(/desert_well/), red = /badlands/.test(name) || all.includes('ore_gold_extra');
  return { world, tree, ocean, snow: world === 'overworld' && fallOf(json).fall === 'snow' && all.includes('freeze_top_layer'), ground: world === 'nether' ? 'nether' : world === 'end' ? 'end' : red ? 'red_sand' : desert ? 'sand' : tree === 'mushroom' ? 'mycelium' : /stony|peaks|gravelly|void/.test(name) ? 'stone' : 'grass' };
}

/** Which attributes of old versions are values of `effects`. */
export const SOUNDS = ['ambient_sound', 'mood_sound', 'additions_sound', 'music', 'music_volume'] as const;
export const attributesNow = (version: string) => since(version, ATTRIBUTES);
export { attribute };
