/** The world in chunks of 16 × 16 blocks, as the game shows it: what each is made of and the faces of its blocks that can be seen. It runs beside the page. Nothing of the page here. */
import type { Obj, Path, Val } from '../../item/core/value.ts';
import type { Form } from '../density/core.ts';
import { compile, type At, type Problem } from '../density/evaluate.ts';
import { forgetFar, heat, ORANGE, seenOf, stoneAt, surface, tint, type Color, type Columns, type Style } from '../density/mesh.ts';
import { sampler, type Noise, type Threshold } from '../noise/core.ts';
import { faceOf, HIGH, type Palette } from '../noise/views.ts';
import { colorOf } from '../ground/colors.ts';
import { AIR, FLUID, Ground, LAVA, SOLID, type Column, type Hit, type Lookup } from '../ground/ground.ts';
import { colored, TURF } from '../ground/views.ts';
import { BLOCKS, Flora, lookOf, numberOf, smallOf, TINT, type Floor } from './flora.ts';
import type { Plant } from './plants.ts';
import { bender, type Bends } from './bends.ts';
import { Climates, placesOf, remembering, type Entry, type Places } from '../realm/climate.ts';
import { layerAt, type Layer } from '../realm/flat.ts';
import { Carver, isFlat } from '../carver/carve.ts';
import { worldSeed } from '../structure/random.ts';

/** All that a world is made from, as it can be sent. */
export interface WorldSpec {
  form: Form; version: string; seed: string;
  functions: Record<string, Val>; noises: Record<string, Obj>;
  /** Noise settings with their files; `biome`: one for all of it, or where they are. `lit`: the rule whose blocks are looked for. */
  ground?: { json: Obj; rules: Record<string, Val>; conditions: Record<string, Val>; warmths: Record<string, number>; biome: string | { source: Val; entries?: Entry[]; tagged: string[] }; flat?: { layers: Layer[]; bottom: number }; lit?: Path;
    /** What a carver takes out of it; `alone`: only its holes are there, and nothing else of the world is computed; `lava`: below which height there is some in them then. */
    carve?: { json: Obj; index: number; bottom: number; top: number; sea: number; alone?: boolean; lava?: number; /** The walls of its holes have a color. */ mark?: boolean; /** What it was before: what one of both carves is there, and colored. */ before?: Obj; /** One cave that is brought out: of each of its columns x, z, the lowest block and the one above the highest. */ chosen?: number[] };
    /** What grows on it; `snowFrom`: from which height on snow lies there, and `patchy`: whether not all water is ice then. */
    flora?: { plants: Plant[]; snowFrom?: number; patchy?: boolean; /** The same for each biome, in a world of several, with the colors of its grass, leaves and water, from 0 to 1. */ by?: Record<string, { snowFrom?: number; patchy?: boolean; tints: Color[] }> } };
  /** Or only a function, which is ground where it is above 0. */
  density?: { json: Val; low: number; high: number };
  /** Or the values of a noise as heights: a step in it is so many blocks, and `tall`, its highest value, is `high` steps high. */
  noise?: { noise: Noise; id: string; hidden: number[]; y: number; step: number; tall: number; high: number; palette: Palette; mark?: Threshold };
  look?: Look;
  /** Functions that are shown by themselves, by any names. */
  layers?: Record<string, Val>;
}
/** How it is shown. `level`: the value whose surface it is; `most`: the value that has the full color; `range`: the heights from the first color to the last; `whole`: also what cannot be seen from the sky, as in a world with a roof. */
export interface Look { style: Style; level: number; most: number; range: [number, number]; whole: boolean }
/** What a world is cut to: the ends are not in it. */
export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
/** The corners of faces, four for each: where they are in the chunk, in sixteenths of a block, and which side it is; their colors; and that of what hangs over the edge, as grass does. */
export interface Faces { places: Int16Array; colors: Uint8Array; caps: Uint8Array; count: number; /** Of each face which block it is of, by its number in `blocks` of the chunk, and which side: 6 to 8 for plants, as their form. */ skins: Uint16Array; /** The color that its biome gives it, nothing where it has none of its own, and whether snow lies on its edge. */ tints: Uint8Array; /** The light of each corner. */ lights: Uint8Array }
/** In the fourth place of the tints of a face: all of it has the color, whatever block it is. */
export const TONED = 128;
/** No block that is known: only its color is shown. */
export const BARE = 65535;
/** What stands in a chunk that is not of the ground: `cells`: places in it that have a block of a structure, as `cellOf` has them; `bends`: where the ground goes along with structures, the same for all chunks of these. */
export interface Edit { stamp: number; cells: Int32Array; bends?: Bends; /** Columns where nothing grows. */ bare: Uint8Array }
/** A place in a chunk or just beside it, and whether nothing can be seen through the block there. */
export const cellOf = (i: number, y: number, k: number, whole: boolean) => (((i + 1) * 18 + k + 1) * 4096 + y + 2048) * 2 + (whole ? 1 : 0);
export interface Chunk { /** Which edit it was made with. */ edit?: number; x: number; z: number; solid: Faces; water: Faces; low: number; high: number; /** The blocks that are seen from above, and how many. */ counts: [string, number][]; /** The names of the blocks of its faces. */ blocks: string[] }

/** So far to the sides one looks for the sky, for places below an overhang. */
export const BESIDE_SKY = 12;
/** In flat pictures: a place that the sky is not seen from, and one that it is. */
export const CAVE = 65534, SKY = 65535;
/** Which places of columns beside each other the light of the sky gets to: below an overhang it is as light as beside it. */
export function litOf(columns: readonly { kinds: ArrayLike<number> }[], m: number): Uint8Array {
  const wide = columns.length, light = new Uint8Array(wide * m);
  for (let i = 0; i < wide; i++) { let sky = true; for (let j = m - 1; j >= 0; j--) { const is = columns[i].kinds[j]; if (is === SOLID) sky = false; else if (is === AIR && sky) light[i * m + j] = 1; } }
  for (let j = 0; j < m; j++) for (const way of [1, -1]) for (let i = way > 0 ? 1 : wide - 2; i >= 0 && i < wide; i += way) if (columns[i].kinds[j] === AIR && light[(i - way) * m + j]) light[i * m + j] = 1;
  return light;
}
/** Columns of blocks beside each other, as one sees them where the world is cut: `ids`: which of the blocks is there, one more than its number, from below, column by column. */
export interface Slice { m: number; from: number; ids: Uint16Array; marks: Uint8Array; blocks: string[] }
/** So many columns are made at once, and what else a cell can be: with snow on it; a small plant, or the upper half or the hanging one of one; within water. */
export const SLICE = 32, SNOWY = 1, PLANT = 2, UPPER = 4, HANGING = 8, WET = 16;

/** What a face is of, for its texture: `snow`: some lies on its edge. */
interface Skin { block: string; tint?: Color; snow?: boolean; /** All of it has that color, also what has none by itself. */ toned?: boolean }
class Builder {
  private places = new Int16Array(4 * 4 * 1024);
  private colors = new Uint8Array(4 * 4 * 1024);
  private caps = new Uint8Array(4 * 4 * 1024);
  private skins = new Uint16Array(2 * 1024);
  private tints = new Uint8Array(4 * 1024);
  private lights = new Uint8Array(4 * 1024);
  /** The blocks of a chunk, for both of its parts. */
  constructor(private readonly names?: Map<string, number>) {}
  count = 0;
  low = 32767;
  high = -32768;
  private room() {
    if ((this.count + 1) * 16 <= this.places.length) return;
    const grow = <T extends Int16Array | Uint8Array | Uint16Array>(a: T, b: T) => { b.set(a); return b; };
    this.skins = grow(this.skins, new Uint16Array(this.skins.length * 2)); this.tints = grow(this.tints, new Uint8Array(this.tints.length * 2)); this.lights = grow(this.lights, new Uint8Array(this.lights.length * 2));
    this.places = grow(this.places, new Int16Array(this.places.length * 2)); this.colors = grow(this.colors, new Uint8Array(this.colors.length * 2)); this.caps = grow(this.caps, new Uint8Array(this.caps.length * 2));
  }
  /** `light`: of each corner, in the order of `SIDES`. */
  add(side: Side, x: number, y: number, z: number, c: Color, light: readonly number[], shade: number, alpha: number, cap?: Color, sunk = 0, bits = 0, skin?: Skin) {
    this.room();
    // The two halves meet along the line between the corners that are more alike.
    const from = light[0] + light[2] < light[1] + light[3] ? 1 : 0;
    let i = this.count * 16;
    this.dress(skin, SIDES.indexOf(side));
    for (let n = 0; n < 4; n++, i += 4) {
      this.lights[this.count * 4 + n] = light[(n + from) % 4] * shade * 255;
      const k = (n + from) % 4, p = side.corners[k], l = light[k] * shade;
      this.places[i] = (x + p[0]) * 16; this.places[i + 1] = (y + p[1]) * 16 - (p[1] ? sunk : 0); this.places[i + 2] = (z + p[2]) * 16; this.places[i + 3] = side.axis + bits;
      this.colors[i] = c[0] * l; this.colors[i + 1] = c[1] * l; this.colors[i + 2] = c[2] * l; this.colors[i + 3] = alpha;
      if (cap) { this.caps[i] = cap[0] * l; this.caps[i + 1] = cap[1] * l; this.caps[i + 2] = cap[2] * l; this.caps[i + 3] = 255; }
    }
    this.count++;
    this.low = Math.min(this.low, y); this.high = Math.max(this.high, y + 1);
  }
  /** One of any form; `axis`: 3 for a net, 4 for a smooth surface, 5 for a wall, 6 to 8 for plants. */
  face(corners: readonly (readonly number[])[], axis: number, colors: readonly (readonly number[])[], alpha: number, cap?: Color, skin?: Skin, light = 1) {
    this.room();
    this.dress(skin, axis & 15);
    this.lights.fill(light * 255, this.count * 4, this.count * 4 + 4);
    let i = this.count * 16;
    for (let n = 0; n < 4; n++, i += 4) {
      const p = corners[n], c = colors[n];
      this.places[i] = Math.round(p[0] * 16); this.places[i + 1] = Math.round(p[1] * 16); this.places[i + 2] = Math.round(p[2] * 16); this.places[i + 3] = axis;
      this.colors[i] = c[0]; this.colors[i + 1] = c[1]; this.colors[i + 2] = c[2]; this.colors[i + 3] = alpha;
      if (cap) { this.caps[i] = cap[0]; this.caps[i + 1] = cap[1]; this.caps[i + 2] = cap[2]; this.caps[i + 3] = 255; }
      this.low = Math.min(this.low, p[1]); this.high = Math.max(this.high, p[1]);
    }
    this.count++;
  }
  private dress(skin: Skin | undefined, side: number) {
    const n = this.count, names = this.names;
    let id = BARE;
    if (skin && names) { id = names.get(skin.block) ?? names.size; if (id === names.size) names.set(skin.block, id); }
    this.skins[n * 2] = id; this.skins[n * 2 + 1] = side;
    for (let c = 0; c < 3; c++) this.tints[n * 4 + c] = Math.min(255, (skin?.tint?.[c] ?? 0) * 255);
    this.tints[n * 4 + 3] = skin?.toned ? TONED : skin?.snow ? 255 : 0;
  }
  done(): Faces { return { skins: this.skins.slice(0, this.count * 2), tints: this.tints.slice(0, this.count * 4), lights: this.lights.slice(0, this.count * 4), places: this.places.slice(0, this.count * 16), colors: this.colors.slice(0, this.count * 16), caps: this.caps.slice(0, this.count * 16), count: this.count }; }
}
/** A side of a block: the way it looks, how much light it has in the game, and its corners. */
interface Side { way: readonly [number, number, number]; axis: number; light: number; corners: readonly (readonly [number, number, number])[] }
const SIDES: Side[] = [
  { way: [0, 1, 0], axis: 1, light: 1, corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { way: [0, -1, 0], axis: 1, light: 0.5, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { way: [1, 0, 0], axis: 0, light: 0.6, corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { way: [-1, 0, 0], axis: 0, light: 0.6, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { way: [0, 0, 1], axis: 2, light: 0.8, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { way: [0, 0, -1], axis: 2, light: 0.8, corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];
/** Of each corner of each side, the three places beside it that take light from it. */
const BESIDE = SIDES.map(({ way, corners }) => corners.map((c) => {
  const out = [0, 1, 2].filter((a) => !way[a]).map((a) => { const d = [...way]; d[a] = c[a] ? 1 : -1; return d; });
  return [out[0], out[1], [0, 1, 2].map((a) => out[0][a] + out[1][a] - way[a])] as const;
}));
const FULL = [1, 1, 1, 1], WHITE: Color = [255, 255, 255], SNOW: Color = [240, 247, 250], ICE: Color = [150, 186, 246], /** That of grass, less the color of its biome. */ LAWN: Color = [188, 188, 188], GRASS: Color = [108, 156, 80], DIRT: Color = [134, 96, 67], STONE: Color = [127, 127, 127], DEEP: Color = [80, 80, 85], DARK: Color = [26, 26, 30];
const times = (c: Color, t: Color): Color => [c[0] * t[0], c[1] * t[1], c[2] * t[2]];
/** Whose sides are others below snow. */
const TURFY = ['minecraft:grass_block', 'minecraft:podzol', 'minecraft:mycelium'];
/** So far into the chunks around it one looks for caves that are open to the sky there. */
const MARGIN = 6;
/** So many blocks there are between the walls of slices. */
export const WALL = 64;
const through = <T,>(work: Generator<unknown, T>): T => { for (;;) { const r = work.next(); if (r.done) return r.value; } };

/** Where the biomes of a world are; `functions`: of its router. */
export function placesIn(spec: WorldSpec, functions: (name: string) => At): Places {
  const { biome } = spec.ground!;
  if (typeof biome === 'string') return { at: () => biome, climate: () => [], entry: () => -1 };
  return placesOf(biome.source, biome.entries && new Climates(biome.entries), functions, () => biome.tagged);
}
/** Walls of holes that a carver makes, and those it makes new or no more. */
const MARKED: Color = [0.82, 0.58, 1], MADE: Color = [0.55, 1, 0.5], GONE: Color = [1, 0.5, 0.45], /** The cave that is brought out, and all others then. */ CHOSEN: Color = [1, 0.8, 0.4], OTHER: Color = [0.36, 0.37, 0.42];
/** The ground of a world; `base`: its files, and how closely one looks. */
export function groundOf(spec: WorldSpec, base: Lookup): Ground {
  const g = spec.ground!, { json, flat } = g, hits = flat?.layers.map((l, i): Hit => ({ block: l.block, path: ['generator', 'settings', 'layers', i] }));
  const world: Lookup = { ...base, ruleOf: (id) => g.rules[id], conditionOf: (id) => g.conditions[id], warmth: (id) => g.warmths[id] ?? 0.5, ...(flat ? { flat: { at: layerAt(flat.layers, flat.bottom), hits: hits! } } : {}) };
  const places = typeof g.biome === 'string' ? undefined : placesIn(spec, (name) => compile(((json.noise_router ?? {}) as Obj)[name] ?? 0, base).at);
  const ground = new Ground(json, world, places ? remembering((x, y, z) => places.at(x, y, z)) : g.biome as string), c = g.carve;
  if (c) {
    const is = new Carver(c.json, spec.version, worldSeed(spec.seed), c.index, c), was = c.before && new Carver(c.before, spec.version, worldSeed(spec.seed), c.index, c);
    const dug = was ? (x: number, y: number, z: number) => is.has(x, y, z) || was.has(x, y, z) : (x: number, y: number, z: number) => is.has(x, y, z), own = c.chosen && new Map<string, number[]>();
    for (let i = 0; c.chosen && i < c.chosen.length; i += 4) { const key = `${c.chosen[i]} ${c.chosen[i + 1]}`, all = own!.get(key) ?? []; all.push(c.chosen[i + 2], c.chosen[i + 3]); own!.set(key, all); }
    const chosen = (x: number, y: number, z: number) => { const all = own!.get(`${x} ${z}`); if (all) for (let i = 0; i < all.length; i += 2) if (y >= all[i] && y < all[i + 1]) return true; return false; };
    // Above the ground there is only air, whatever is carved.
    ground.carved = { has: c.alone ? (x, y, z) => dug(x, y, z) && y <= ground.topOf(x, z) : dug, first: isFlat(spec.version), lava: c.alone ? c.lava : is.plan?.lava, alone: c.alone, none: (x, z) => !is.chunk(x, z) && !was?.chunk(x, z), ...(own ? { tone: (x: number, y: number, z: number) => (!is.has(x, y, z) ? undefined : chosen(x, y, z) ? CHOSEN : OTHER) } : was ? { tone: (x: number, y: number, z: number) => { const a = was.has(x, y, z), b = is.has(x, y, z); return a && b ? undefined : b ? MADE : a ? GONE : undefined; } } : c.mark ? { tone: (x: number, y: number, z: number) => (is.has(x, y, z) ? MARKED : undefined) } : {}) };
  }
  return ground;
}
export class ChunkWorld {
  readonly low: number;
  readonly high: number;
  readonly problems: Problem[];
  private readonly solid: At;
  private readonly ground?: Ground;
  private readonly known: Columns = new Map();
  private readonly whole: Columns = new Map();
  private readonly look: Look;
  private readonly flora?: Flora;
  constructor(private readonly spec: WorldSpec, bends?: Bends) {
    const { form, version, seed, density } = spec, base = { form, version, seed, step: 1, functionOf: (id: string) => spec.functions[id], noiseOf: (id: string) => spec.noises[id] };
    this.look = spec.look ?? { style: 'voxel', level: 0, most: 1, range: [0, 256], whole: false };
    // Another surface is where the value less that is 0.
    const { style, level } = this.look, by = style === 'surface' || style === 'slices' ? level : 0, less = (f: At): At => (by ? (x, y, z) => f(x, y, z) - by : f);
    if (spec.noise) { const n = spec.noise, f = sampler(n.noise, n.id, seed, n.step, new Set(n.hidden)); this.problems = []; this.solid = f; this.low = -1; this.high = 1; return; }
    if (density) { const f = compile(density.json, base); this.problems = f.problems; this.solid = less(f.at); this.low = density.low; this.high = density.high; return; }
    this.ground = groundOf(spec, base as Lookup);
    if (bends) { const g = this.ground, plain = g.solid, more = bender(bends), { bottom, top } = g.shape; g.solid = (x, y, z) => (y < bottom || y >= top ? -1 : plain(x, y, z) + more(x, y, z)); }
    this.problems = this.ground.problems;
    this.solid = less(this.ground.solid);
    this.low = this.ground.shape.bottom;
    this.high = this.ground.shape.top;
    if (spec.ground!.flora) this.flora = new Flora(spec.ground!.flora.plants, (x, z, above) => this.floors(x, z)[above ? 1 : 0], spec.ground!.flora.by && ((x, z) => this.biomeAt(x, z)));
  }
  private places?: Places;
  private readonly biomes = new Map<number, string>();
  /** The biome at the surface, which is the same in cells of four blocks. */
  private biomeAt(x: number, z: number): string {
    const a = Math.floor(x / 4), b = Math.floor(z / 4), key = (a + 2 ** 24) * 2 ** 25 + b + 2 ** 24;
    let id = this.biomes.get(key);
    if (id !== undefined) return id;
    const { spec } = this;
    this.places ??= placesIn(spec, (name) => compile(((spec.ground!.json.noise_router ?? {}) as Obj)[name] ?? 0, { form: spec.form, version: spec.version, seed: spec.seed, step: 8, functionOf: (id: string) => spec.functions[id], noiseOf: (id: string) => spec.noises[id] }).at);
    if (this.biomes.size > 200000) this.biomes.clear();
    this.biomes.set(key, (id = this.places.at(a * 4 + 2, undefined, b * 4 + 2)));
    return id;
  }
  /** The colors of grass, leaves and water at a place: between biomes they go over into each other. */
  private tintsAt(x: number, z: number): Color[] | undefined {
    const by = this.spec.ground?.flora?.by;
    if (!by) return undefined;
    const all = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]].map(([a, b]) => by[this.biomeAt(x + a, z + b)]?.tints).filter((t) => t !== undefined);
    return all.length ? all.every((t) => t === all[0]) ? all[0] : [0, 1, 2].map((n) => [0, 1, 2].map((c) => all.reduce((s, t) => s + t[n][c], 0) / all.length) as unknown as Color) : undefined;
  }

  private readonly grownIn = new Map<string, Map<number, number>>();
  /** Whether a tree or the like is at a place. */
  grownAt(x: number, y: number, z: number): boolean {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16), key = `${cx} ${cz}`, at = (i: number, y: number, k: number) => ((y + 2048) * 18 + i + 1) * 18 + k + 1;
    let all = this.grownIn.get(key);
    if (!all) this.grownIn.set(key, (all = this.flora?.cells(cx, cz, at).blocks ?? new Map()));
    return all.has(at(x - cx * 16, y, z - cz * 16));
  }
  private readonly around = new Map<string, { blocks: Map<number, number>; ground: Map<number, number>; small: Map<number, number> }>();
  /** What grows in a chunk, by the height and the column; for small plants eight times the number of the block and whether it is an upper half (1) or hangs (2). */
  private growth(cx: number, cz: number) {
    const key = `${cx} ${cz}`, at = (i: number, y: number, k: number) => ((y + 2048) * 18 + i + 1) * 18 + k + 1;
    let g = this.around.get(key);
    if (g || !this.flora) return g;
    if (this.around.size > 400) this.around.clear();
    const { blocks, ground, small: hung } = this.flora.cells(cx, cz, at), small = new Map<number, number>(), leaves = new Set<number>();
    for (const n of blocks.keys()) leaves.add(n % 324);
    const put = (i: number, y: number, k: number, block: string, hangs = false) => { const p = smallOf(block); if (!p || blocks.has(at(i, y, k))) return; small.set(at(i, y, k), numberOf(block) * 8 + (hangs ? 2 : 0)); if (p.tall && !hangs) small.set(at(i, y + 1, k), numberOf(block) * 8 + 1); };
    for (let n = 0; n < hung.length; n += 4) put(hung[n], hung[n + 1], hung[n + 2], BLOCKS[hung[n + 3]], true);
    this.flora.small(cx, cz, (i, floor, k, block) => { if (!/mushroom/.test(block) || this.look.whole || leaves.has((i + 1) * 18 + k + 1) || /mycelium|podzol/.test(floor.block)) put(i, floor.y, k, block); });
    this.around.set(key, (g = { blocks, ground, small }));
    return g;
  }
  /** The world as it is cut along x, or along z, at a place of the other: the same blocks, plants and snow that chunks have. */
  slice(plane: 'xy' | 'zy', place: number, part: number): Slice {
    const ground = this.ground!, { shape } = ground, flora = this.spec.ground!.flora, u0 = part * SLICE, side = MARGIN, from = this.low, high = this.high - from, columns = Array.from({ length: SLICE + 2 * side }, (_, i) => { const u = u0 + i - side, x = plane === 'xy' ? u : place, z = plane === 'xy' ? place : u, values = this.column(x, z); return ground.column(x, z, from, 1, high, (j) => values[j]); });
    const room = 24, inner = columns[0].kinds.length, m = inner + room, light = litOf(columns, inner), ids = new Uint16Array(SLICE * m), marks = new Uint8Array(SLICE * m), blocks: string[] = [], known = new Map<string, number>();
    const idOf = (block: string) => { let n = known.get(block); if (n === undefined) known.set(block, (n = blocks.push(block))); return n; }, clear = shape.fluid === 'minecraft:water', cold = (y: number) => flora?.snowFrom !== undefined && y >= flora.snowFrom;
    for (let i = 0; i < SLICE; i++) {
      const c = columns[i + side], x = plane === 'xy' ? u0 + i : place, z = plane === 'xy' ? place : u0 + i, cx = Math.floor(x / 16), cz = Math.floor(z / 16), a = x - cx * 16, b = z - cz * 16;
      const g = this.growth(cx, cz), at = (y: number) => ((y + 2048) * 18 + a + 1) * 18 + b + 1, icy = !flora?.patchy || Math.sin(x / 23 + Math.sin(z / 31)) + Math.sin(z / 19 + x / 41) > -0.3;
      let sky = true;
      for (let j = m - 1; j >= 0; j--) {
        const y = from + j, n = i * m + j, is = j < inner ? c.kinds[j] : AIR, tree = g?.blocks.get(at(y)), small = g?.small.get(at(y));
        if (is === SOLID) {
          const other = g?.ground.get(at(y));
          ids[n] = idOf(other === undefined ? c.block(j).block : BLOCKS[other]);
          if (sky && cold(y + 1)) marks[n] = SNOWY;
          sky = false;
        } else if (tree !== undefined) { ids[n] = idOf(BLOCKS[tree]); if (sky && cold(y + 1)) marks[n] = SNOWY; sky = false; } else if (is === LAVA) { ids[n] = idOf('minecraft:lava'); sky = false; } else if (is !== AIR) {
          const plant = small === undefined ? undefined : BLOCKS[small >> 3];
          ids[n] = idOf(plant ?? (sky && clear && cold(y) && icy && (j + 1 >= inner || c.kinds[j + 1] === AIR) ? 'minecraft:ice' : shape.fluid));
          if (plant) marks[n] = PLANT | WET | (small! & 1 ? UPPER : 0) | (small! & 2 ? HANGING : 0);
          sky = false;
        } else if (small !== undefined) { ids[n] = idOf(BLOCKS[small >> 3]); marks[n] = PLANT | (small & 1 ? UPPER : 0) | (small & 2 ? HANGING : 0) | (light[(i + side) * inner + j] ? 0 : 32); } else ids[n] = j >= inner || light[(i + side) * inner + j] ? SKY : CAVE;
      }
    }
    return { m, from, ids, marks, blocks };
  }
  private readonly standing = new Map<number, [Floor[], Floor[]]>();
  /** What there is to stand on at a place, from above, and what there is to hang from; of a world with a sky only the ground below it. */
  private floors(x: number, z: number): [Floor[], Floor[]] {
    const key = (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25, ground = this.ground!, { low, high } = this, wet = ground.shape.fluid === 'minecraft:water';
    let is = this.standing.get(key);
    if (is) return is;
    if (this.standing.size > 60000) this.standing.clear();
    is = [[], []];
    if (!this.look.whole) { const s = ground.surfaceOf(x, z); if (s.hit) is[0].push({ y: s.y + 1, block: s.hit.block, water: Math.max(0, ground.shape.sea - s.y - 1) }); } else {
      const values = this.column(x, z), m = high - low, c = ground.column(x, z, low, 1, m, (j) => values[j]);
      for (let j = m - 2, water = 0; j > 0; j--) {
        const at = c.kinds[j], over = c.kinds[j + 1];
        if (at === FLUID) { water++; continue; }
        if (at === SOLID && over !== SOLID && over !== LAVA && (wet || over !== FLUID)) is[0].push({ y: low + j + 1, block: c.block(j).block, water });
        if (at === SOLID && !c.kinds[j - 1]) is[1].push({ y: low + j - 1, block: c.block(j).block, water: 0 });
        water = 0;
      }
    }
    this.standing.set(key, is);
    return is;
  }
  /** A column of nothing but ground. */
  private full?: Float32Array;
  /** All values of a column; they are kept. */
  private column(x: number, z: number): Float32Array {
    // Every third value, and those between where the ground begins or ends.
    const key = (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25, m = this.high - this.low;
    if (this.ground?.carved?.alone) return (this.full ??= new Float32Array(m + 1).fill(1));
    let c = this.whole.get(key);
    if (!c) {
      if (this.whole.size > 60000) { let n = 20000; for (const k of this.whole.keys()) { if (!n--) break; this.whole.delete(k); } }
      const ask = (j: number) => { const v = this.solid(x, this.low + j, z); return Number.isNaN(v) ? -1 : Math.max(-1e6, Math.min(1e6, v)); };
      c = new Float32Array(m + 1).fill(-1);
      for (let j = 0, last = 0; j <= m; last = j, j = j < m ? Math.min(m, j + 3) : m + 1) {
        const v = (c[j] = ask(j)), under = c[last];
        for (let b = last + 1; b < j; b++) c[b] = under > 0 !== v > 0 ? ask(b) : under + ((v - under) * (b - last)) / (j - last);
      }
      this.whole.set(key, c);
    }
    return c;
  }
  /** The values of a chunk and of what is around it, up to 17 to each side: from the height `y` on, `m` of them. */
  private values(cx: number, cz: number): { y: number; m: number; value(i: number, j: number, k: number): number } {
    const { low, high } = this;
    if (this.look.whole) {
      const all = Array.from({ length: 19 * 19 }, (_, n) => this.column(cx * 16 + Math.floor(n / 19) - 1, cz * 16 + (n % 19) - 1));
      return { y: low, m: high - low, value: (i, j, k) => all[(i + 1) * 19 + k + 1][j] };
    }
    const wide = 16 + 2 * MARGIN, room = { x: cx * 16 - MARGIN, y: low, z: cz * 16 - MARGIN, n: wide - 1, m: high - low, step: 1, round: true, square: true, sea: this.ground?.shape.sea };
    if (this.known.size > 60000) forgetFar(this.known, room, 30000);
    const v = through(seenOf(this.solid, room, this.known)), rows = v.m + 1;
    return { y: v.y, m: v.m, value: (i, j, k) => v.values[((i + MARGIN) * wide + k + MARGIN) * rows + j] };
  }

  /** The worlds whose ground goes along with some structures, of which the last ones are kept. */
  private readonly bent = new Map<string, ChunkWorld>();
  chunk(cx: number, cz: number, edit?: Edit): Chunk {
    if (edit?.bends && this.ground) {
      let w = this.bent.get(edit.bends.id);
      if (!w) { for (const k of this.bent.keys()) { if (this.bent.size < 4) break; this.bent.delete(k); } this.bent.set(edit.bends.id, (w = new ChunkWorld(this.spec, edit.bends))); }
      return w.chunk(cx, cz, { ...edit, bends: undefined });
    }
    if (this.spec.noise) return this.hills(cx, cz, (x, z) => { const { noise: n } = this.spec; return (this.solid(x * n!.step, n!.y, z * n!.step) / n!.tall) * n!.high; });
    const { style } = this.look;
    if (style === 'voxel') return { ...this.blocks(cx, cz, edit), edit: edit?.stamp ?? 0 };
    const v = this.values(cx, cz);
    if (style === 'height') {
      // The highest ground of each column, where the value would be 0.
      const tops = new Map<number, number>(), top = (x: number, z: number) => {
        const i = x - cx * 16, k = z - cz * 16, key = i * 32 + k, known = tops.get(key);
        if (known !== undefined) return known;
        let j = v.m;
        while (j >= 0 && !(v.value(i, j, k) > 0)) j--;
        const here = v.value(i, j, k), over = j < v.m ? v.value(i, j + 1, k) : -1, y = j < 0 ? NaN : v.y + j + (over <= 0 && over > -1e5 && here < 1e5 ? here / (here - over) : 0);
        tops.set(key, y);
        return y;
      };
      return this.hills(cx, cz, top);
    }
    return this.skin(cx, cz, v, style === 'slices');
  }
  /** A net over heights, each face with the color of its height, or of its value. */
  private hills(cx: number, cz: number, at: (x: number, z: number) => number): Chunk {
    const out = new Builder(), heights = new Float64Array(17 * 17), { noise } = this.spec, [from, to] = this.look.range;
    for (let i = 0; i <= 16; i++) for (let k = 0; k <= 16; k++) heights[k * 17 + i] = at(cx * 16 + i, cz * 16 + k);
    const values = noise ? heights.map((h) => (h / noise.high) * noise.tall) : heights;
    for (let i = 0; i < 16; i++) for (let k = 0; k < 16; k++) {
      const p = k * 17 + i, [a, b, c, d] = [heights[p], heights[p + 17], heights[p + 18], heights[p + 1]];
      if (Number.isNaN(a + b + c + d)) continue;
      let color: readonly number[] | undefined;
      if (noise) color = faceOf(values, p, 17, noise.tall, noise.high / HIGH, noise.palette, noise.mark);
      else { const dx = d - a, dz = b - a, light = Math.max(0.4, Math.min(1.12, (0.75 + dx * 0.4 - dz * 0.3) / Math.hypot(1, dx, dz) + 0.2)); color = tint(((a + b + c + d) / 4 - from) / (to - from)).map((x) => Math.min(255, x * light)); }
      if (color) out.face([[i, a, k], [i, b, k + 1], [i + 1, c, k + 1], [i + 1, d, k]], 3, [color, color, color, color], 255);
    }
    return this.made(cx, cz, out, new Builder(), []);
  }
  /** The surface where the value is `level`, smooth; with `slices` it can be looked through, to walls that show the values. */
  private skin(cx: number, cz: number, v: ReturnType<ChunkWorld['values']>, slices: boolean): Chunk {
    const out = new Builder(), clear = new Builder(), n = 17, values = new Float32Array((n + 1) ** 2 * (v.m + 1));
    for (let i = 0; i <= n; i++) for (let k = 0; k <= n; k++) for (let j = 0; j <= v.m; j++) values[(i * (n + 1) + k) * (v.m + 1) + j] = v.value(i - 1, j, k - 1);
    const mesh = through(surface({ x: 0, y: v.y, z: 0, n, m: v.m, step: 1, values, known: 0 }, 0, false, slices ? () => ORANGE : stoneAt)), to = slices ? clear : out;
    for (let f = 0; f < mesh.faces.length; f += 6) {
      const four = [mesh.faces[f], mesh.faces[f + 1], mesh.faces[f + 2], mesh.faces[f + 5]];
      to.face(four.map((q) => [mesh.places[q * 3] - 1, v.y + mesh.places[q * 3 + 1], mesh.places[q * 3 + 2] - 1]), 4, four.map((q) => [mesh.colors[q * 4], mesh.colors[q * 4 + 1], mesh.colors[q * 4 + 2]]), slices ? 130 : 255);
    }
    if (slices) {
      const { most, level } = this.look, { low, high } = this, colorAt = (x: number, y: number, z: number) => heat((this.solid(cx * 16 + x, y, cz * 16 + z) + level) / most);
      for (const along of [0, 1]) {
        // A wall every so many blocks, and none where one begins. In the air it can be looked through.
        const from = (along ? cx : cz) * 16;
        if ((from - WALL / 2) % WALL) continue;
        const put = (a: number, y: number) => (along ? [0, y, a] : [a, y, 0]), color = (a: number, y: number) => { const p = put(a, y); return colorAt(p[0], y, p[2]); };
        for (let a = 0; a < 16; a += 2) {
          let under = [color(a, low), color(a + 2, low)];
          for (let y = low; y < high; y += 2) { const next = [color(a, y + 2), color(a + 2, y + 2)]; const p = put(a + 1, y + 1), solid = this.solid(cx * 16 + p[0], p[1], cz * 16 + p[2]) > 0; (solid ? out : clear).face([put(a, y), put(a + 2, y), put(a + 2, y + 2), put(a, y + 2)], 5, [under[0], under[1], next[1], next[0]], solid ? 255 : 70); under = next; }
        }
      }
    }
    return this.made(cx, cz, out, clear, []);
  }
  private made(x: number, z: number, solid: Builder, water: Builder, counts: [string, number][], names?: Map<string, number>): Chunk {
    return { blocks: [...names?.keys() ?? []], x, z, solid: solid.done(), water: water.done(), low: Math.min(solid.low, water.low), high: Math.max(solid.high, water.high), counts };
  }

  /**
   * What is seen of the ground where the world is cut by a box, in one of its chunks: the blocks at its sides, its top and its bottom. Caves that
   * are not known of from the sky are dark there: nothing is behind them.
   */
  cut(cx: number, cz: number, box: Box): Chunk {
    const names = new Map<string, number>(), lit = this.spec.ground?.lit, out = new Builder(names), water = new Builder(names), { ground, look } = this, { low, high } = this, x0 = cx * 16, z0 = cz * 16, v = this.values(cx, cz), m = high - low, plain = look.style !== 'voxel', clear = !ground || ground.shape.fluid === 'minecraft:water';
    const y0 = Math.max(0, box.y0 - low), y1 = Math.min(m, box.y1 - low);
    if (look.style === 'height' || look.style === 'slices' || this.spec.noise) return this.made(cx, cz, out, water, []);
    for (let i = 0; i < 16; i++) for (let k = 0; k < 16; k++) {
      const x = x0 + i, z = z0 + k;
      if (x < box.x0 || x >= box.x1 || z < box.z0 || z >= box.z1) continue;
      const sides = [x === box.x1 - 1 && 2, x === box.x0 && 3, z === box.z1 - 1 && 4, z === box.z0 && 5].filter((n): n is number => !!n), values = this.column(x, z), c = ground && !plain ? ground.column(x, z, low, 1, m, (j) => values[j]) : undefined;
      const known = (j: number) => { const n = j - (v.y - low); return n < 0 ? 1 : n > v.m ? -1 : v.value(i, n, k); };
      let deep = 0, sky = true;
      for (let j = m - 1; j >= y0; j--) {
        const solid = values[j] > 0, kind = c ? c.kinds[j] : solid ? SOLID : 0;
        if (solid) { deep = sky && !deep ? 1 : deep + 1; } else if (deep) { sky = false; deep = 99; }
        if (j >= y1) continue;
        const faces = [...sides, ...(j === y1 - 1 && y1 < m ? [0] : []), ...(j === y0 ? [1] : [])];
        if (!faces.length) continue;
        const y = low + j;
        if (kind === FLUID && clear) { for (const f of faces) water.add(SIDES[f], i, y, k, colorOf('minecraft:water'), FULL, f ? 0.9 : 1, 150, undefined, 0, 0, { block: 'minecraft:water', tint: this.tintsAt(x, z)?.[2] }); continue; }
        // One that is open to the sky has its own ground behind it.
        if (!kind) { if (known(j) > 0 && !ground?.carved) for (const f of faces) out.add(SIDES[f], i, y, k, DARK, FULL, 1, 255); continue; }
        const molten = kind === LAVA || kind === FLUID, hit = !molten && c ? c.block(j) : undefined, color = molten ? colorOf('minecraft:lava') : hit ? colored(hit, this.spec.ground?.lit) : plain ? stoneAt(y) : deep === 1 ? GRASS : deep < 5 ? DIRT : y < 0 ? DEEP : STONE;
        const turf = !plain && (hit ? TURF.includes(hit.block) : !c && deep === 1), earth = turf ? (hit?.block.includes('nylium') ? colorOf('minecraft:netherrack') : DIRT) : color;
        for (const f of faces) out.add(SIDES[f], i, y, k, f && turf ? earth : color, FULL, molten ? 1 : SIDES[f].light, 255, f > 1 && turf ? color : undefined, 0, 0, lit || (!molten && !hit) ? undefined : { block: molten ? 'minecraft:lava' : hit!.block, tint: hit?.block === 'minecraft:grass_block' ? this.tintsAt(x, z)?.[0] : undefined });
      }
    }
    return this.made(cx, cz, out, water, [], names);
  }

  private blocks(cx: number, cz: number, edit?: Edit): Chunk {
    const holes = this.ground?.carved, alone = !!holes?.alone;
    if (alone && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => holes!.none(cx + a, cz + b))) return this.made(cx, cz, new Builder(), new Builder(), []);
    const v = this.values(cx, cz), { m, value } = v, { ground } = this, x0 = cx * 16, z0 = cz * 16;
    // What there is in the chunk, and in what is just beside it.
    const kinds = new Uint8Array(18 * 18 * m), columns: Column[] = [], at = (i: number, j: number, k: number) => ((i + 1) * 18 + k + 1) * m + j;
    for (let i = -1; i <= 16; i++) for (let k = -1; k <= 16; k++) {
      const first = at(i, 0, k);
      if (ground) { const c = ground.column(x0 + i, z0 + k, v.y, 1, m, (j) => value(i, j, k)); columns[(i + 1) * 18 + k + 1] = c; kinds.set(c.kinds, first); } else for (let j = 0; j < m; j++) kinds[first + j] = value(i, j, k) > 0 ? SOLID : 0;
    }
    // What a structure has there is drawn with it: here it only hides what is behind.
    const hidden = new Set<number>();
    for (const c of edit?.cells ?? []) { const cell = c >> 1, j = (cell % 4096) - 2048 - v.y, p = Math.floor(cell / 4096) * m + j; if (j < 0 || j >= m) continue; kinds[p] = c & 1 ? SOLID : 0; if (c & 1) hidden.add(p); else hidden.delete(p); }
    // Below there is ground that is not looked at, and above there is the sky.
    const kind = (i: number, j: number, k: number) => (j < 0 || (alone && j >= m) ? SOLID : j >= m ? 0 : kinds[at(i, j, k)]), dark = (i: number, j: number, k: number) => { const is = kind(i, j, k); return is === SOLID ? 1 : 0; };
    const names = new Map<string, number>(), out = new Builder(names), water = new Builder(names), counts = new Map<string, number>(), lit = this.spec.ground?.lit, fluid = ground?.shape.fluid ?? 'minecraft:water', clear = fluid === 'minecraft:water', wet = colorOf(clear ? fluid : 'minecraft:lava');
    const lightOf = (s: number, i: number, j: number, k: number) => BESIDE[s].map(([a, b, c]) => {
      const p = dark(i + a[0], j + a[1], k + a[2]), q = dark(i + b[0], j + b[1], k + b[2]), o = p && q ? 1 : dark(i + c[0], j + c[1], k + c[2]);
      return 1 - 0.2 * (p + q + o);
    });
    const { whole } = this.look, flora = this.flora && this.spec.ground!.flora, places = (i: number, y: number, k: number) => ((y + 2048) * 18 + i + 1) * 18 + k + 1, grown = this.without(this.flora?.cells(cx, cz, places), edit), leaves = new Int16Array(18 * 18).fill(-9999);
    if (grown) for (const at of grown.blocks.keys()) { const spot = at % 324, y = Math.floor(at / 324) - 2048; if (y > leaves[spot]) leaves[spot] = y; }
    // Snow lies on what is seen from the sky, and there is less light below leaves.
    const covered = (i: number, y: number, k: number) => (leaves[(i + 1) * 18 + k + 1] >= y ? 1 : 0), own = (i: number, k: number) => (flora?.by ? flora.by[this.biomeAt(x0 + i, z0 + k)] : flora), cold = (y: number, i: number, k: number) => { const from = own(i, k)?.snowFrom; return from !== undefined && y >= from; }, icy = (x: number, z: number) => !own(x - x0, z - z0)?.patchy || Math.sin(x / 23 + Math.sin(z / 31)) + Math.sin(z / 19 + x / 41) > -0.3;
    const tones = new Map<number, Color[] | undefined>(), tonesAt = (i: number, k: number) => { const n = i * 16 + k; if (!tones.has(n)) tones.set(n, this.tintsAt(x0 + i, z0 + k)); return tones.get(n); };
    const under = (i: number, y: number, k: number) => SIDES[0].corners.map(([a, , c]) => 1 - 0.075 * (covered(i, y, k) + covered(i + (a ? 1 : -1), y, k) + covered(i, y, k + (c ? 1 : -1)) + covered(i + (a ? 1 : -1), y, k + (c ? 1 : -1))));
    for (let i = 0; i < 16; i++) for (let k = 0; k < 16; k++) {
      const column = columns[(i + 1) * 18 + k + 1];
      let sky = true, deep = 0;
      for (let j = m - 1; j >= 0; j--) {
        const is = kinds[at(i, j, k)];
        if (!is) { if (!sky) deep = 99; continue; }
        if (hidden.size && hidden.has(at(i, j, k))) { sky = false; deep++; continue; }
        const y = v.y + j, melts = is === LAVA || (is === FLUID && !clear);
        if (is === FLUID && clear) {
          const top = kind(i, j + 1, k) !== FLUID;
          if (sky && top && cold(y, i, k) && icy(x0 + i, z0 + k)) out.add(SIDES[0], i, y, k, ICE, FULL, 1, 255, undefined, 0, 0, { block: 'minecraft:ice' });
          else for (let s = 0; s < 6; s++) { const w = SIDES[s].way; if (kind(i + w[0], j + w[1], k + w[2]) === 0 && (s || top)) { const t = tonesAt(i, k)?.[2]; water.add(SIDES[s], i, y, k, t ? times(WHITE, t) : flora ? WHITE : wet, FULL, s ? 0.9 : 1, 150, undefined, top ? 2 : 0, flora && !t ? TINT.water * 16 : 0, { block: 'minecraft:water', tint: t }); } }
          if (sky) counts.set(fluid, (counts.get(fluid) ?? 0) + 1);
          sky = false;
          continue;
        }
        let hit: Hit | undefined, color: Color | undefined, cap: Color | undefined, side: Color | undefined, tinted = false, white = false;
        for (let s = 0; s < 6; s++) {
          const w = SIDES[s].way, next = kind(i + w[0], j + w[1], k + w[2]);
          if (melts ? next !== 0 : next === SOLID || next === LAVA || (next === FLUID && !clear)) continue;
          if (!color) {
            if (melts) color = colorOf('minecraft:lava');
            else if (column) {
              hit = column.block(j);
              const other = grown?.ground.get(places(i, y, k));
              if (other !== undefined) hit = { block: BLOCKS[other] };
              color = colored(hit, lit);
              if (TURF.includes(hit.block)) { cap = color; side = colored({ block: hit.block.includes('nylium') ? 'minecraft:netherrack' : 'minecraft:dirt', path: hit.path }, lit); }
              if (flora && hit.block === 'minecraft:grass_block') { const t = tonesAt(i, k)?.[0]; tinted = !t; color = cap = t ? times(LAWN, t) : LAWN; }
              if (sky && cold(y + 1, i, k) && !melts && !covered(i, y, k)) { side ??= color; color = cap = SNOW; tinted = false; white = true; }
            } else { color = deep === 0 ? GRASS : deep < 4 ? DIRT : y < 0 ? DEEP : STONE; if (!deep) { cap = GRASS; side = DIRT; } }
          }
          // What is looked for in the rules is only a color.
          const id = melts ? 'minecraft:lava' : lit ? undefined : hit?.block ?? (deep === 0 ? 'minecraft:grass_block' : deep < 4 ? 'minecraft:dirt' : y < 0 ? 'minecraft:deepslate' : 'minecraft:stone'), skin: Skin | undefined = id === undefined ? undefined : white && !s ? { block: 'minecraft:snow_block' } : white && TURFY.includes(id) ? { block: `${id}[snowy=true]` } : { block: id, ...(id === 'minecraft:grass_block' ? { tint: tonesAt(i, k)?.[0] } : {}), snow: white };
          const tone = holes?.tone?.(x0 + i + w[0], y + w[1], z0 + k + w[2]);
          if (tone && skin) { skin.tint = skin.tint ? times(skin.tint, tone) : tone; skin.toned = true; }
          if (melts) out.add(SIDES[s], i, y, k, color, FULL, 1, 255, undefined, 0, 0, skin); else {
            let light: readonly number[] = lightOf(s, i, j, k);
            if (grown && !whole) { if (!s) { const more = under(i, y, k); light = light.map((l, n) => l * more[n]); } else if (covered(i + w[0], y, k + w[2])) light = light.map((l) => l * 0.82); }
            out.add(SIDES[s], i, y, k, tone ? times(s && side ? side : color, tone) : s && side ? side : color, light, SIDES[s].light, 255, s > 1 ? cap : undefined, 0, tinted ? (s ? TINT.cap : TINT.grass) * 16 : 0, skin);
          }
        }
        if (whole ? kind(i, j + 1, k) !== SOLID : sky) { const id = melts ? 'minecraft:lava' : hit?.block ?? 'minecraft:grass_block'; counts.set(id, (counts.get(id) ?? 0) + 1); }
        sky = false;
        deep++;
      }
    }
    if (this.flora && grown) this.grow(cx, cz, grown, out, places, (i, y, k) => kind(i, y - v.y, k) === SOLID, cold, covered, tonesAt, edit?.bare);
    return this.made(cx, cz, out, water, [...counts], names);
  }
  /** What grows, less what would be where a structure is. */
  private without(g: ReturnType<Flora['cells']> | undefined, edit?: Edit) {
    if (!g || !edit?.bare.some((v) => v)) return g;
    const { bare } = edit, small: number[] = [];
    for (let n = 0; n < g.small.length; n += 4) if (!bare[(g.small[n] + 1) * 18 + g.small[n + 2] + 1]) small.push(...g.small.slice(n, n + 4));
    return { blocks: new Map([...g.blocks].filter(([k]) => !bare[k % 324])), ground: new Map([...g.ground].filter(([k]) => !bare[k % 324])), small };
  }
  /** Trees and small plants of a chunk. */
  private grow(cx: number, cz: number, grown: ReturnType<Flora['cells']>, out: Builder, places: (i: number, y: number, k: number) => number, solid: (i: number, y: number, k: number) => boolean, cold: (y: number, i: number, k: number) => boolean, covered: (i: number, y: number, k: number) => number, tonesAt: (i: number, k: number) => Color[] | undefined, bare?: Uint8Array) {
    /** With the color of its own biome it needs none from outside. */
    const toned = (c: Color, tint: number, i: number, k: number): [Color, number] => { const t = tint === TINT.grass || tint === TINT.foliage ? tonesAt(i, k)?.[tint - 1] : undefined; return t ? [times(c, t), 0] : [c, tint]; };
    const { blocks } = grown, there = (i: number, y: number, k: number) => (blocks.has(places(i, y, k)) || solid(i, y, k) ? 1 : 0);
    for (const [at, n] of blocks) {
      const k = (at % 18) - 1, i = (Math.floor(at / 18) % 18) - 1, y = Math.floor(at / 324) - 2048;
      if (i < 0 || i > 15 || k < 0 || k > 15 || solid(i, y, k)) continue;
      const is = lookOf(BLOCKS[n]), [own, tint] = toned(is.color, is.tint, i, k), bits = tint * 16 + (is.leaf ? 128 : 0), white = !covered(i, y + 1, k) && cold(y + 1, i, k);
      for (let s = 0; s < 6; s++) {
        const w = SIDES[s].way;
        if (there(i + w[0], y + w[1], k + w[2])) continue;
        const light = BESIDE[s].map(([a, b, c]) => { const p = there(i + a[0], y + a[1], k + a[2]), q = there(i + b[0], y + b[1], k + b[2]), o = p && q ? 1 : there(i + c[0], y + c[1], k + c[2]); return 1 - 0.16 * (p + q + o); });
        const tone = is.tint === TINT.grass || is.tint === TINT.foliage ? tonesAt(i, k)?.[is.tint - 1] : undefined;
        if (white && !s) out.add(SIDES[0], i, y, k, SNOW, light, 1, 255, undefined, 0, 0, { block: 'minecraft:snow_block' }); else out.add(SIDES[s], i, y, k, own, light, SIDES[s].light, 255, white && s > 1 ? SNOW : undefined, 0, bits, { block: BLOCKS[n], tint: tone, snow: white });
      }
    }
    const plant = (i: number, y: number, k: number, block: string, hangs = false) => {
      const p = smallOf(block);
      if (!p || solid(i, y, k) || blocks.has(places(i, y, k))) return;
      const l = covered(i, y, k) && !this.look.whole ? 0.74 : 1, dim = (c: Color): Color => [c[0] * l, c[1] * l, c[2] * l], [own, tint] = toned(p.color, p.tint, i, k), color = dim(own), four = [color, color, color, color], head = p.head && dim(p.head), bits = tint * 16, tone = p.tint === TINT.grass || p.tint === TINT.foliage ? tonesAt(i, k)?.[p.tint - 1] : undefined, skinOf = (upper: boolean): Skin => ({ block: p.tall ? `${block}[half=${upper ? 'upper' : 'lower'}]` : block, tint: tone });
      if (p.form === 8) { const h = y + 1 / 16; out.face([[i, h, k], [i, h, k + 1], [i + 1, h, k + 1], [i + 1, h, k]], 8 + bits, four, 255, head, skinOf(false), l); return; }
      const cross = (y: number, more: number, head?: Color, upper = false) => { for (const [a, b] of [[0, 1], [1, 0]]) out.face([[i, y, k + a], [i + 1, y, k + b], [i + 1, y + 1, k + b], [i, y + 1, k + a]], p.form + bits + more, four, 255, head, skinOf(upper), l); };
      if (p.tall && !hangs) { cross(y, 128, p.head && head); cross(y + 1, 0, head, true); } else cross(y, 0, head);
    };
    for (let n = 0; n < grown.small.length; n += 4) plant(grown.small[n], grown.small[n + 1], grown.small[n + 2], BLOCKS[grown.small[n + 3]], true);
    this.flora!.small(cx, cz, (i, floor, k, block) => { if (bare?.[(i + 1) * 18 + k + 1]) return; if (!/mushroom/.test(block) || this.look.whole || covered(i, floor.y, k) || /mycelium|podzol/.test(floor.block)) plant(i, floor.y, k, block); });
  }
}
