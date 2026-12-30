/** The world in which a biome is shown: the ground of the game, as it is where there are such biomes, with what grows there. Nothing of the page here. */
import { compareVersions, full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { ChunkWorld, groundOf, type WorldSpec } from '../chunks/build.ts';
import { plantsOf, type Library } from '../chunks/plants.ts';
import type { Sky } from '../chunks/sky.ts';
import { formFor } from '../density/core.ts';
import { compile } from '../density/evaluate.ts';
import type { Ground, Lookup } from '../ground/ground.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { FROM, PARAMETERS, placesOf, type Entry } from '../realm/climate.ts';
import { fallOf, sceneOf, shownColors, stepsOf } from './core.ts';
import type { Time } from './picture.ts';

type Span = [number, number];
export interface Files { functions: Presets; noises: Presets; settings: Presets; rules: Presets; warmths: Record<string, number>; plants: { placed: Record<string, Val>; features: Record<string, Val>; states: Record<string, Val> } }

/** The biome of the game whose places are taken: itself, or for another one that with the most of the same features. */
export function likeOf(json: Obj, id: string, presets: Presets, version: string): string {
  const own = short(full(id));
  if (id.startsWith('minecraft:') && preset(presets, own, version)) return own;
  const has = new Set(stepsOf(json).flat().filter(Boolean)), t = num(json.temperature) ?? 0.5, { world, ocean } = sceneOf(json, id);
  let best = { name: 'plains', near: -Infinity };
  for (const name of presetNames(presets, version)) {
    const other = preset(presets, name, version)!, scene = sceneOf(other, 'minecraft:' + name);
    if (scene.world !== world || scene.ocean !== ocean) continue;
    const all = stepsOf(other).flat().filter((x): x is string => !!x), same = all.filter((x) => has.has(x)).length, near = same / Math.max(1, new Set([...all, ...has]).size) - Math.abs((num(other.temperature) ?? 0.5) - t) * 0.1;
    if (near > best.near) best = { name, near };
  }
  return best.name;
}
/** Where a biome is: from where to where the climate goes at most of its places at the surface; `below` when it is only in caves. */
export interface Realm { continents?: Span; erosion?: Span; /** Without its sign, by which the ground is the same. */ ridges?: Span; below: boolean }
export function realmOf(name: string, entries: readonly Entry[] | undefined): Realm {
  const own = (entries ?? []).filter((e) => e.biome === 'minecraft:' + name), at = (k: (typeof PARAMETERS)[number]) => PARAMETERS.indexOf(k), top = own.filter((e) => e.ranges[at('depth')][0] <= 0);
  if (!top.length) return { below: own.length > 0 };
  // How much of the world each of its entries has; the functions seldom go beyond 1, and nearly always stay within 0.8.
  const [c, e, w] = [at('continentalness'), at('erosion'), at('weirdness')], cut = ([a, b]: Span): Span => { if (b < -0.8 || a > 0.8) return [a, b]; const x = Math.max(-0.8, Math.min(0.8, a)), y = Math.max(-0.8, Math.min(0.8, b)); return [x, y]; }, size = (r: Span) => Math.max(0.01, cut(r)[1] - cut(r)[0]), shares = top.map((x) => PARAMETERS.reduce((n, k, i) => (k === 'depth' ? n : n * size(x.ranges[i])), 1));
  const most = (i: number, of = (r: Span): Span => r): Span => {
    const steps = Array.from({ length: 81 }, (_, n) => n / 50 - 0.8), heights = steps.map((v) => top.reduce((n, x, j) => { const r = of(x.ranges[i]), [a, b] = cut(r); return v >= a - 1e-9 && v <= b + 1e-9 ? n + shares[j] / Math.max(0.02, b - a) : n; }, 0)), all = heights.reduce((a, b) => a + b, 0);
    if (!all) { const r = of(top[0].ranges[i]); return r; }
    const place = (part: number) => { let n = 0; for (const [j, x] of heights.entries()) { n += x; if (n >= all * part) return steps[j]; } return steps.at(-1)!; };
    return [place(0.15), place(0.85)];
  }, all = (i: number, of: (r: Span) => Span): Span => { const r = top.map((x) => of(x.ranges[i])); return [Math.min(...r.map((x) => x[0])), Math.max(...r.map((x) => x[1]))]; };
  const ridges = all(w, ([a, b]) => (a >= 0 ? [a, b] : b <= 0 ? [-b, -a] : [0, Math.max(-a, b)]));
  return { continents: most(c), /* The banks of a river are low. */ erosion: ridges[1] < 0.15 ? [0.1, 0.45] : most(e), ridges, below: false };
}
/** A function of the climate that stays between two values, and goes up and down there as it did. */
function within(v: Val, [low, high]: Span, old: boolean): Val {
  const two = (type: string, a: Val, b: Val): Val => ({ type: 'minecraft:' + type, ...(old ? { argument1: a, argument2: b } : { left: a, right: b }) });
  return { type: 'minecraft:clamp', input: two('add', (low + high) / 2, two('mul', (high - low) / 2, v)), min: low, max: high } as Val;
}
export interface Setting { json: Obj; id: string; version: string; seed: string; like: string; realm: Realm; world: 'overworld' | 'nether' | 'end'; library: Library }
/** The noise settings: those of the dimension. For what is only in caves the world ends at the height of the sea: so one is below the ground. */
export function settingsOf(files: Files, s: Setting): Obj {
  const json = preset(files.settings, s.world === 'nether' ? 'nether' : s.world === 'end' ? 'end' : 'overworld', s.version)!;
  return s.realm.below && isObj(json.noise) ? { ...json, noise: { ...json.noise, height: 128 } } : json;
}
export function functionsOf(files: Files, s: Setting): Record<string, Val> {
  const all = Object.fromEntries(presetNames(files.functions, s.version).map((n) => ['minecraft:' + n, preset(files.functions, n, s.version) as Val])), old = compareVersions(s.version, '26.3') < 0;
  if (s.world !== 'overworld') return all;
  const { continents, erosion, ridges } = s.realm, put = (name: string, span: Span | undefined) => { const id = 'minecraft:overworld/' + name; if (span && all[id] !== undefined) all[id] = within(all[id], span, old); };
  put('continents', continents);
  put('erosion', erosion);
  // A river goes through land: one looks for it, and the land stays as it is.
  if (ridges && ridges[0] > 0.05) put('ridges', ridges);
  return all;
}
/** The rules of the ground know only the biomes of the game: another one has the ground of the one it is like. */
export function specOf(files: Files, s: Setting): Omit<WorldSpec, 'look'> {
  const { version, json } = s, all = (of: Presets, before = '') => Object.fromEntries(presetNames(of, version).filter((n) => n.startsWith(before)).map((n) => ['minecraft:' + n.slice(before.length), preset(of, n, version)!])), { fall, snowFrom } = fallOf(json), t = num(json.temperature) ?? 0.5, lies = stepsOf(json).flat().includes('minecraft:freeze_top_layer');
  return { form: formFor(version), version, seed: s.seed, functions: functionsOf(files, s), noises: all(files.noises),
    // Only whether it is cold enough for snow somewhere makes another world.
    ground: { json: settingsOf(files, s), rules: all(files.rules), conditions: all(files.rules, 'condition/'), warmths: { ...Object.fromEntries(Object.entries(files.warmths).map(([k, v]) => ['minecraft:' + k, v])), ['minecraft:' + s.like]: t < 0.15 ? 0 : t >= 0.45 ? 0.5 : t }, biome: 'minecraft:' + s.like,
      flora: { plants: plantsOf(json, s.library), ...(s.world !== 'overworld' || !lies || fall === 'none' ? {} : fall === 'snow' ? { snowFrom: -64 } : snowFrom! < 320 ? { snowFrom } : {}), ...(json.temperature_modifier === 'frozen' ? { patchy: true } : {}) } } };
}
const baseOf = (spec: Omit<WorldSpec, 'look'>, step: number) => ({ form: spec.form, version: spec.version, seed: spec.seed, step, functionOf: (id: string) => spec.functions[id], noiseOf: (id: string) => spec.noises[id] }) as Lookup;
export const groundIn = (spec: Omit<WorldSpec, 'look'>, step = 1): Ground => groundOf(spec, baseOf(spec, step));
/** Where one begins: on land, or for an ocean or a river on water; in the End where there is such a biome. `y`: how high the ground and what is around it is there. */
export function startOf(spec: Omit<WorldSpec, 'look'>, ground: Ground, s: Setting): { x: number; y: number; z: number } {
  const { ocean } = sceneOf(s.json, s.id), { sea, bottom } = ground.shape, router = (spec.ground!.json.noise_router ?? {}) as Obj, end = s.world === 'end' && s.like !== 'the_end', river = !!s.realm.ridges && s.realm.ridges[1] < 0.15;
  const at = (x: number, z: number) => ground.surfaceOf(x, z).y, places = end ? placesOf({ type: 'minecraft:the_end' }, undefined, (name) => compile(router[FROM[name as keyof typeof FROM] ?? name] ?? router[name] ?? 0, baseOf(spec, 1)).at, () => []) : undefined;
  let found = { x: 0, y: sea, z: 0 };
  for (let n = 0; n < 260; n++) {
    const far = Math.sqrt(n) * (end ? 90 : 60), x = Math.round(Math.cos(n * 2.4) * far) + (end ? 2400 : 0), z = Math.round(Math.sin(n * 2.4) * far), y = at(x, z);
    if (places && places.at(x, undefined, z) !== 'minecraft:' + s.like) continue;
    if (y < bottom || (s.world === 'overworld' && (ocean ? y >= sea - (river ? 1 : 5) : y < sea))) continue;
    found = { x, y, z };
    break;
  }
  let high = found.y;
  for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) high = Math.max(high, at(found.x + i * 12, found.z + k * 12));
  // Above the trees, if there are not only a few.
  const trees = Math.max(0, ...(spec.ground!.flora?.plants ?? []).filter((p) => p.count >= 0.3).flatMap((p) => p.of.flatMap(([n, of]) => (n > 0.05 ? of.map((g) => (g.kind === 'tree' ? g.base + g.more[0] + g.more[1] / 2 : g.kind === 'bamboo' ? 14 : 0)) : []))));
  return { ...found, y: Math.max(high, s.world === 'overworld' ? sea : bottom) + trees };
}
/** Where one begins below a roof: in a wide cave with ground to stand on, and `yaw`, the way one sees furthest there, past what grows. */
export function caveOf(spec: Omit<WorldSpec, 'look'>, ground: Ground): { x: number; y: number; z: number; yaw: number } | undefined {
  const { bottom, top, sea, fluid } = ground.shape, solid = (x: number, y: number, z: number) => ground.solid(x, y, z) > 0, low = fluid === 'minecraft:lava' ? sea : bottom + 8;
  const all: { x: number; y: number; z: number; yaw: number; score: number }[] = [];
  for (let n = 0; n < 70; n++) {
    const x = Math.round(Math.cos(n * 2.4) * Math.sqrt(n) * 26), z = Math.round(Math.sin(n * 2.4) * Math.sqrt(n) * 26);
    for (let y = top - 6, from = 0; y > low; y -= 2) {
      if (!solid(x, y, z)) { from ||= y; continue; }
      const room = from ? from - y : 0;
      from = 0;
      if (room < 9) continue;
      const eye = y + Math.min(6, Math.round(room * 0.6));
      for (let k = 0; k < 8; k++) {
        const yaw = (k * Math.PI) / 4;
        let far = 0, land = 0;
        while (far < 72 && !solid(Math.round(x + Math.sin(yaw) * far), eye - Math.round(far * 0.08), Math.round(z - Math.cos(yaw) * far))) { far += 4; for (let d = 2; d < 26; d += 4) if (eye - d >= low && solid(Math.round(x + Math.sin(yaw) * far), eye - d, Math.round(z - Math.cos(yaw) * far))) { land++; break; } }
        const score = land * 4 + Math.min(room, 30) * 0.5;
        all.push({ x, y: eye, z, yaw, score });
      }
    }
  }
  const world = new ChunkWorld({ ...spec, look: { style: 'voxel', level: 0, most: 1, range: [0, 128], whole: true } }), clear = (c: (typeof all)[number]) => {
    let n = 0;
    for (; n < 30; n += 2) for (const side of [-2, 0, 2]) if (world.grownAt(Math.round(c.x + Math.sin(c.yaw) * n + Math.cos(c.yaw) * side), c.y - Math.round(n * 0.1), Math.round(c.z - Math.cos(c.yaw) * n + Math.sin(c.yaw) * side))) return n;
    return n;
  };
  let best: (typeof all)[number] | undefined, most = -1;
  for (const c of all.sort((a, b) => b.score - a.score).slice(0, 40)) { const free = clear(c); if (free > most) { best = c; most = free; } if (free >= 30) break; }
  return best;
}
/** The files of the game, with those of the workspace before them. */
export function libraryOf({ plants }: Files, own: Record<'features' | 'shapes' | 'newShapes', Map<string, unknown>>): Library {
  const of = (all: Record<string, Val>, ...mine: Map<string, unknown>[]) => (id: string): Val | undefined => { for (const m of mine) { const v = m.get(id); if (v != null) return v as Val; } return id.startsWith('minecraft:') ? all[id.slice(10)] : undefined; };
  return { placed: of(plants.placed, own.features), feature: of(plants.features, own.newShapes, own.shapes), state: of(plants.states) };
}
/** The features that others name, by the files of the workspace: what they are made of is asked for too. */
export function namedIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') { if (/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) && !v.startsWith('minecraft:')) out.add(v); } else if (Array.isArray(v)) for (const x of v) namedIn(x, out); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (['feature', 'features', 'default', 'data', 'vegetation_feature', 'feature_true', 'feature_false', 'cap_feature'].includes(k) || (x && typeof x === 'object')) namedIn(x, out);
  return out;
}

type Color = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Color;
export const tintsOf = (json: Obj, version: string): Color[] => { const c = shownColors(json, version); return [rgb(c.grass!), rgb(c.foliage!), rgb(c.water!)]; };
/** A sky at another time of the day. */
export function skyAt(sky: Sky, time: Time, dull: boolean): Sky {
  const mix = (a: readonly number[], b: readonly number[], t: number) => a.map((x, i) => x + (b[i] - x) * t) as Color, light = sky.light ?? [1, 1, 1];
  const now = time === 'day' ? sky : time === 'sunset' ? { ...sky, over: mix(sky.over, [0.27, 0.24, 0.43], 0.45), mist: mix(sky.mist, [0.94, 0.55, 0.32], 0.75), light: light.map((x, i) => x * [0.95, 0.78, 0.68][i]) as unknown as Color } : { ...sky, over: mix(sky.over, [0.02, 0.025, 0.06], 0.95), mist: mix(sky.mist, [0.05, 0.065, 0.13], 0.93), light: light.map((x, i) => x * [0.3, 0.34, 0.48][i]) as unknown as Color };
  if (!dull) return now;
  // Rain and snow take the color away.
  const gray = (c: readonly number[]) => { const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return mix(c, [g * 0.86, g * 0.88, g * 0.93], 0.7); };
  return { ...now, over: gray(now.over), mist: gray(now.mist), light: (now.light ?? [1, 1, 1]).map((x) => x * 0.86) as unknown as Color };
}
