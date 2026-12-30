/** The ground as noise settings make it: where there are stone, water and air, and what the rules put on it. Nothing of the page here. */
import { compareVersions, full } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { compile, type At, type Problem, type World } from '../density/evaluate.ts';
import * as N from '../noise/core.ts';
import { Random, seedOf } from '../noise/math.ts';
import { Aquifer } from './aquifer.ts';
import { blockOf, kindOf, ruleKey } from './rules.ts';

export interface Lookup extends World {
  ruleOf(id: string): Val | undefined; conditionOf(id: string): Val | undefined;
  /** How warm a biome is, for whether it snows. */
  warmth(biome: string): number;
  /** A flat world: the number of the layer at a height, and what the layers are made of. */
  flat?: { at(y: number): number | undefined; hits: Hit[] };
}
/** One biome for all of it, or one for each place. */
export type Biomes = string | ((x: number, y: number, z: number) => string);
export interface Shape { bottom: number; top: number; sea: number; block: string; fluid: string; aquifers: boolean }
export function shapeOf(json: Obj, version: string): Shape {
  const noise = isObj(json.noise) ? json.noise : {}, bottom = num(noise.min_y) ?? 0;
  return { bottom, top: bottom + (num(noise.height) ?? 256), sea: num(json.sea_level) ?? 63, block: blockOf(json.default_block) ?? 'minecraft:stone', fluid: blockOf(json.default_fluid) ?? 'minecraft:water', aquifers: compareVersions(version, '26.3') >= 0 ? isObj(json.aquifers) : json.aquifers_enabled === true };
}
export const AIR = 0, SOLID = 1, FLUID = 2, LAVA = 3;
/** A column of the world, in cells of some blocks each, from below: what is there, and which block the rules make of what is solid. */
export interface Column { kinds: Uint8Array; block(j: number): Hit }
/** A block, and the rule that puts it there: its path in the file, or that of the reference it comes from. */
export interface Hit { block: string; path?: Path }

const NONE = -32768, FAR = 32000;
/** What a condition is asked about. `above` and `below`: how many blocks of ground there are to the next air, itself among them. */
interface Place { x: number; y: number; z: number; above: number; below: number; /** The height of the water over it. */ water: number | undefined; /** How deep the surface goes here. */ depth: number; second(): number; least(): number }
type Rule = (p: Place) => Hit | undefined;
type Test = (p: Place) => boolean;

export class Ground {
  readonly shape: Shape;
  readonly problems: Problem[] = [];
  private readonly density: At;
  private readonly rule: Rule;
  private readonly surface: N.Sampler;
  private readonly surface2: N.Sampler;
  private readonly at: (x: number, y: number, z: number) => Random;
  private readonly noises = new Map<string, N.Sampler>();
  private readonly level: (x: number, z: number) => number;
  private readonly aquifer?: Aquifer;
  private bands?: Hit[];
  private readonly plain: Hit;
  constructor(json: Obj, private readonly world: Lookup, readonly biome: Biomes) {
    this.shape = shapeOf(json, world.version);
    this.plain = { block: this.shape.block };
    const router = isObj(json.noise_router) ? json.noise_router : {};
    const flat = world.flat, layer = (y: number) => { const i = flat!.at(y); return i === undefined || /(^|[_:])air$/.test(flat!.hits[i].block) ? undefined : flat!.hits[i]; };
    // How far it is to where a flat world ends or begins, so that the place of its surface is known also between the places looked at.
    const { bottom, top } = this.shape, far: number[] = [];
    if (flat) {
      const solid = Array.from({ length: top - bottom }, (_, i) => !!layer(bottom + i));
      let last = -Infinity;
      solid.forEach((v, i) => { if (i && v !== solid[i - 1]) last = i; far.push(i - last + 0.5); });
      for (let i = solid.length - 1, next = Infinity; i >= 0; i--) { if (i < solid.length - 1 && solid[i] !== solid[i + 1]) next = i; const d = Math.min(1000, far[i], next - i + 0.5); far[i] = solid[i] ? d : -d; }
    }
    this.density = flat ? (_, y) => { const i = Math.max(0, Math.min(far.length - 1, Math.floor(y) - bottom)); return far[i] ?? -1; } : this.function(router.final_density);
    this.surface = this.noise('minecraft:surface');
    this.surface2 = this.noise('minecraft:surface_secondary');
    this.at = this.random().places();
    this.level = this.levelOf(router);
    if (this.shape.aquifers) this.aquifer = this.aquiferOf(isObj(json.aquifers) ? json.aquifers : router, router);
    this.rule = flat ? (p) => { for (let y = p.y; y >= bottom; y--) { const l = layer(y); if (l) return l; } return undefined; } : this.compile(json[ruleKey(world.version)], [ruleKey(world.version)], []) ?? (() => undefined);
  }
  private random() { return Random.of(seedOf(this.world.seed)); }
  /** The random numbers of a name, by places. */
  private randomOf(name: string) { return this.random().named()(full(name)).places(); }
  private function(v: Val | undefined): At { const f = compile(v ?? 0, this.world); for (const p of f.problems) this.bad(p); return f.at; }
  private bad(p: Problem) { if (!this.problems.some((x) => x.kind === p.kind && x.id === p.id)) this.problems.push(p); }
  private noise(id: string): N.Sampler {
    let s = this.noises.get(id);
    if (!s) { const json = this.world.noiseOf(id); if (!json) this.bad({ kind: 'noise', id }); this.noises.set(id, (s = json ? N.sampler(N.read(json, this.world.version), id, this.world.seed) : () => 0)); }
    return s;
  }
  /** About where the ground begins, before there are caves in it. */
  private levelOf(router: Obj): (x: number, z: number) => number {
    const now = router.chunk_surface_level ?? router.preliminary_surface_level;
    if (now !== undefined) { const f = this.function(now); return (x, z) => f(x, 0, z); }
    const f = this.function(router.initial_density_without_jaggedness), { bottom, top } = this.shape;
    return (x, z) => { for (let y = top - (top % 8); y >= bottom; y -= 8) if (f(x, y, z) > 0.390625) return y; return bottom; };
  }
  /** Before 26.3 the router has their functions, and there are none where the deep dark is. */
  private aquiferOf(from: Obj, router: Obj): Aquifer {
    const [barrier, floodedness, spread, lava] = ['barrier', 'fluid_level_floodedness', 'fluid_level_spread', 'lava'].map((k) => this.function(from[k])), old = from === router, erosion = this.function(old ? router.erosion : 0), depth = this.function(old ? router.depth : 0);
    return new Aquifer({ barrier, floodedness, spread, lava, exclusion: old ? (x, y, z) => (erosion(x, y, z) < -0.225 && depth(x, y, z) > 0.9 ? 1 : -1) : this.function(from.exclusion), surface: old ? (x, _, z) => this.level(x, z) : this.function(from.surface_level) }, this.randomOf('minecraft:aquifer'), this.shape.sea, this.shape.fluid === 'minecraft:lava');
  }
  /** Whether there is ground, with nothing beyond the heights of the world. */
  solid: At = (x, y, z) => (y < this.shape.bottom || y >= this.shape.top ? -1 : this.density(x, y, z));

  /** What is carved out of it: before its surface was made or, until 26.3, afterwards, with lava below a height; or `alone`, in ground that has nothing else. */
  carved?: { has(x: number, y: number, z: number): boolean; first: boolean; lava?: number; alone?: boolean; /** Nothing is carved in a chunk. */ none(cx: number, cz: number): boolean; /** The color of the walls around a hole, from 0 to 1. */ tone?(x: number, y: number, z: number): readonly [number, number, number] | undefined };
  private roofs = { from: NaN, all: new Map<number, boolean>() };
  /** Whether there is ground above a height, looked at roughly: once for each 4 × 4 blocks. */
  private roofed(x: number, z: number, from: number): boolean {
    const a = Math.floor(x / 4), b = Math.floor(z / 4), key = (a + 2 ** 25) * 2 ** 26 + b + 2 ** 25;
    if (from !== this.roofs.from || this.roofs.all.size > 100000) this.roofs = { from, all: new Map() };
    let is = this.roofs.all.get(key);
    if (is === undefined) { is = false; for (let y = from; y < this.shape.top && !is; y += 16) is = this.solid(a * 4, y, b * 4) > 0; this.roofs.all.set(key, is); }
    return is;
  }
  /** `value`: how dense a cell is; `from`: the height of the first one. Above the last, the world is looked at roughly. */
  column(x: number, z: number, from: number, step: number, cells: number, value: (j: number) => number, roof?: boolean): Column {
    const { shape } = this, { bottom, top, sea } = shape, kinds = new Uint8Array(cells), above = new Int16Array(cells), below = new Int16Array(cells), water = new Int16Array(cells).fill(NONE), end = from + cells * step;
    // Where only the block on top is asked for, it is that of the ground as it was.
    const holes = roof === undefined ? this.carved : undefined;
    if (holes?.alone) { for (let j = 0; j < cells; j++) kinds[j] = !holes.has(x, from + j * step, z) ? SOLID : holes.lava !== undefined && from + j * step < holes.lava ? LAVA : AIR; const deep: Hit = { block: 'minecraft:deepslate' }; return { kinds, block: (j) => (this.plain.block === 'minecraft:stone' && from + j * step < 0 ? deep : this.plain) }; }
    let over = roof ?? this.roofed(x, z, end) ? FAR : 0, height = !over && end < sea ? sea : NONE;
    /** Above this height there is no fluid. */
    const dry = this.aquifer ? Math.max(sea, this.aquifer.over(x, z)) : Infinity;
    for (let j = cells - 1; j >= 0; j--) {
      const y = from + j * step, inside = y >= bottom && y < top, density = !inside || (holes?.first && holes.has(x, y, z)) ? -1 : value(j);
      // Without aquifers, everything below the sea is full of it, and lava is deep down.
      const is = density > 0 ? 'solid' : !inside || y > dry ? 'air' : this.aquifer ? this.aquifer.fluid(x, y, z, density) : y < Math.min(-54, sea) ? 'lava' : y < sea ? 'fluid' : 'air';
      if (is === 'solid') { kinds[j] = SOLID; above[j] = over = over ? Math.min(FAR, over + step) : 1; water[j] = height; continue; }
      kinds[j] = is === 'fluid' ? FLUID : is === 'lava' ? LAVA : AIR;
      // Below a fluid the ground is counted on, as the game does.
      if (is === 'air') { over = 0; height = NONE; } else if (height === NONE) height = Math.min(y + step, Math.max(sea, y + 1));
    }
    const late = holes && !holes.first ? Array.from(kinds, (k, j) => (k === SOLID && holes.has(x, from + j * step, z) ? j : -1)).filter((j) => j >= 0) : [];
    for (let j = 0, under = FAR; j < cells; j++) { if (kinds[j] === SOLID) below[j] = under = under ? Math.min(FAR, under + step) : 1; else under = 0; }
    for (const j of late) { const y = from + j * step, is = holes!.lava !== undefined && y < holes!.lava ? 'lava' : y > dry ? 'air' : this.aquifer ? this.aquifer.fluid(x, y, z, -1) : y < sea ? 'fluid' : 'air'; if (is !== 'solid') kinds[j] = is === 'fluid' ? FLUID : is === 'lava' ? LAVA : AIR; }
    const done = new Map<number, Hit>();
    let depth: number | undefined, second: number | undefined, least: number | undefined;
    const self = this, place: Place = {
      x, y: 0, z, above: 0, below: 0, water: undefined, depth: 0,
      second: () => (second ??= self.surface2(x, 0, z)),
      least: () => (least ??= Math.floor(self.level(x, z)) + place.depth - 8),
    };
    return { kinds, block: (j) => {
      let b = done.get(j);
      if (b === undefined) {
        depth ??= Math.trunc(this.surface(x, 0, z) * 2.75 + 3 + this.at(x, 0, z).double() * 0.25);
        // Of several blocks in a cell, the one on top is what is seen of the ground.
        Object.assign(place, { depth, y: Math.min(top - 1, from + j * step + step - 1), above: above[j], below: below[j], water: water[j] === NONE ? undefined : water[j] });
        done.set(j, (b = this.rule(place) ?? this.plain));
      }
      return b;
    } };
  }

  private readonly columns = new Map<number, Column & { from: number }>();
  /** The column of a place from the bottom of the world to its top, in cells that begin at multiples of `step`; it is kept. */
  whole(x: number, z: number, step: number): Column & { from: number } {
    const key = (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25;
    if (step !== this.wide || this.columns.size > 6000) { this.columns.clear(); this.wide = step; }
    let c = this.columns.get(key);
    if (!c) { const from = Math.floor(this.shape.bottom / step) * step; this.columns.set(key, (c = { from, ...this.column(x, z, from, step, Math.ceil((this.shape.top - from) / step), (j) => this.solid(x, from + j * step, z)) })); }
    return c;
  }
  private wide = 0;
  private readonly surfaces = new Map<number, { y: number; hit?: Hit }>();
  private readonly tops = new Map<number, number>();
  /** Only how high it is. */
  topOf(x: number, z: number): number {
    const key = (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25, { bottom, top } = this.shape;
    if (this.tops.size > 300000) this.tops.clear();
    let h = this.tops.get(key);
    if (h === undefined) {
      h = bottom - 1;
      for (let y = top - 1; y >= bottom; y -= this.world.flat ? 1 : 8) if (this.solid(x, y, z) > 0) { h = y; while (!this.world.flat && h + 1 < top && h < y + 7 && this.solid(x, h + 1, z) > 0) h++; break; }
      this.tops.set(key, h);
    }
    return h;
  }
  /** The highest ground of a place, below the bottom if there is none, and its block; it is kept. */
  surfaceOf(x: number, z: number): { y: number; hit?: Hit } {
    const key = (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25, { bottom } = this.shape;
    if (this.surfaces.size > 300000) this.surfaces.clear();
    let s = this.surfaces.get(key);
    if (!s) {
      const h = this.topOf(x, z);
      this.surfaces.set(key, (s = { y: h, ...(h < bottom ? {} : { hit: this.column(x, z, h - 7, 1, 8, (j) => this.solid(x, h - 7 + j, z), false).block(7) }) }));
    }
    return s;
  }

  /** The same below a height, for a world with a roof: the ground of the first cave from there on down. */
  floorOf(x: number, z: number, from: number): { y: number; hit?: Hit } {
    const { bottom, top } = this.shape, solid = (y: number) => this.solid(x, y, z) > 0;
    let y = Math.min(top - 1, Math.floor(from));
    while (y >= bottom && solid(y)) y -= 2;
    while (y >= bottom && !solid(y)) y -= 2;
    if (y < bottom) return { y: bottom - 1 };
    if (y + 1 < top && solid(y + 1)) y++;
    return { y, hit: this.column(x, z, y - 7, 1, 8, (j) => this.solid(x, y - 7 + j, z), false).block(7) };
  }

  private height(v: Val | undefined): number {
    const { bottom, top, sea } = this.shape, o = isObj(v) ? v : {};
    return num(o.absolute) ?? (o.above_bottom !== undefined ? bottom + (num(o.above_bottom) ?? 0) : o.below_top !== undefined ? top - 1 - (num(o.below_top) ?? 0) : o.relative_to_sea_level !== undefined ? sea + (num(o.relative_to_sea_level) ?? 0) : 0);
  }
  private compile(v: Val | undefined, path: Path, open: string[]): Rule | undefined {
    if (typeof v === 'string') {
      const id = full(v), rule = this.world.ruleOf(id);
      if (open.includes(id) || rule === undefined || rule === null) { this.bad({ kind: open.includes(id) ? 'cycle' : 'rule', id }); return undefined; }
      return this.compile(rule, path, [...open, id]);
    }
    if (!isObj(v)) return undefined;
    // Within a rule of another file it is the reference that is told.
    const to = (...p: Path) => (open.length ? path : [...path, ...p]), hit = (id: string | undefined): Hit | undefined => (id === undefined ? undefined : { block: id, path });
    switch (kindOf(v)) {
      case 'block': { const id = hit(blockOf(v.result_state)); return () => id; }
      case 'sequence': { const all = (Array.isArray(v.sequence) ? v.sequence : []).map((x, i) => this.compile(x, to('sequence', i), open)).filter((x): x is Rule => !!x); return (p) => { for (const r of all) { const b = r(p); if (b) return b; } return undefined; }; }
      case 'condition': { const test = this.test(v.if_true, []), then = this.compile(v.then_run, to('then_run'), open); return then && ((p) => (test(p) ? then(p) : undefined)); }
      case 'bandlands': { const offset = this.noise('minecraft:clay_bands_offset'); return (p) => (this.bands ??= this.clay().map((b) => hit(b)!))[((p.y + Math.round(offset(p.x, 0, p.z) * 4)) % 192 + 192) % 192]; }
      case 'ore_vein': {
        const [density, rich, gap] = [v.density, v.richness, v.filler_gap].map((f) => this.function(f)), at = this.randomOf('minecraft:ore'), raw = num(v.raw_ore_chance) ?? 0, [ore, block, filler] = [v.ore_block, v.raw_ore_block, v.filler_block].map((b) => hit(blockOf(b)));
        return ({ x, y, z }) => {
          const d = density(x, y, z);
          if (d <= 0) return undefined;
          const r = at(x, y, z);
          return r.float() > d ? undefined : r.float() < rich(x, y, z) && gap(x, y, z) < 0 ? (r.float() < raw ? block : ore) : filler;
        };
      }
      default: this.bad({ kind: 'kind', id: kindOf(v) || '?' }); return undefined;
    }
  }
  private test(v: Val | undefined, open: string[]): Test {
    if (typeof v === 'string') {
      const id = full(v), c = this.world.conditionOf(id);
      if (open.includes(id) || c === undefined || c === null) { this.bad({ kind: open.includes(id) ? 'cycle' : 'rule', id }); return () => false; }
      return this.test(c, [...open, id]);
    }
    if (!isObj(v)) return () => false;
    const n = (k: string) => num(v[k]) ?? 0, times = n('surface_depth_multiplier'), stone = v.add_stone_depth === true;
    switch (kindOf(v)) {
      case 'biome': { const all = new Set((typeof v.biome_is === 'string' ? [v.biome_is] : Array.isArray(v.biome_is) ? v.biome_is : []).map((x) => full(String(x)))), biome = this.biome; if (typeof biome !== 'string') return (p) => all.has(biome(p.x, p.y, p.z)); const is = all.has(full(biome)); return () => is; }
      case 'stone_depth': { const offset = n('offset'), deep = v.add_surface_depth === true, range = n('secondary_depth_range'), ceiling = v.surface_type === 'ceiling'; return (p) => (ceiling ? p.below : p.above) <= 1 + offset + (deep ? p.depth : 0) + (range ? Math.trunc(((p.second() + 1) / 2) * range) : 0); }
      case 'y_above': { const y = this.height(v.anchor); return (p) => p.y + (stone ? p.above : 0) >= y + p.depth * times; }
      case 'water': { const offset = n('offset'); return (p) => p.water === undefined || p.y + (stone ? p.above : 0) >= p.water + offset + p.depth * times; }
      case 'noise_threshold': { const s = this.noise(typeof v.noise === 'string' ? full(v.noise) : '?'), low = n('min_threshold'), high = n('max_threshold'), all = v.is_3d === true; return (p) => { const x = s(p.x, all ? p.y : 0, p.z); return x >= low && x <= high; }; }
      case 'vertical_gradient': {
        const low = this.height(v.true_at_and_below), high = this.height(v.false_at_and_above), at = this.randomOf(String(v.random_name ?? ''));
        return ({ x, y, z }) => y <= low || (y < high && at(x, y, z).float() < 1 - (y - low) / (high - low));
      }
      case 'above_preliminary_surface': return (p) => p.y >= p.least();
      // The ground is four blocks higher at one side than at the other: to the south, or to the west.
      case 'steep': return ({ x, y, z }) => (this.solid(x, y + 2, z + 1) > 0 && this.solid(x, y - 1, z - 1) <= 0) || (this.solid(x - 1, y + 2, z) > 0 && this.solid(x + 1, y - 1, z) <= 0);
      case 'hole': return (p) => p.depth <= 0;
      case 'temperature': { const { biome, world } = this, snow = this.shape.sea + 17, kept = new Map<string, number>(), of = (b: string) => { let w = kept.get(b); if (w === undefined) kept.set(b, (w = world.warmth(b))); return w; }; return (p) => { const warm = of(typeof biome === 'string' ? full(biome) : biome(p.x, p.y, p.z)); return (p.y > snow ? warm - ((p.y - snow) * 0.05) / 40 : warm) < 0.15; }; }
      case 'not': { const t = this.test(v.invert, open); return (p) => !t(p); }
      default: this.bad({ kind: 'kind', id: kindOf(v) || '?' }); return () => false;
    }
  }
  /** The bands of the badlands, as the game lays them for a seed. */
  private clay(): string[] {
    const r = this.random().named()('minecraft:clay_bands'), T = (c: string) => `minecraft:${c}terracotta`, out = new Array<string>(192).fill(T(''));
    for (let i = 0; i < 192; i++) { i += r.int(5) + 1; if (i < 192) out[i] = T('orange_'); }
    const lay = (least: number, c: string) => { for (let n = 6 + r.int(10); n > 0; n--) { const high = least + r.int(3), from = r.int(192); for (let i = 0; from + i < 192 && i < high; i++) out[from + i] = T(c); } };
    lay(1, 'yellow_'); lay(2, 'brown_'); lay(1, 'red_');
    for (let n = 9 + r.int(7), i = 0, k = 0; k < n && i < 192; i += r.int(16) + 4, k++) {
      out[i] = T('white_');
      if (i > 1 && r.bool()) out[i - 1] = T('light_gray_');
      if (i + 1 < 192 && r.bool()) out[i + 1] = T('light_gray_');
    }
    return out;
  }
}
