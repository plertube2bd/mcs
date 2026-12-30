/**
 * Looks for seeds whose world has structures, biomes and slime chunks where they are asked for. Where structures are tried depends on
 * the lower 48 bits of a seed only, and takes next to no time; the biomes depend on all of it. So what has the first is looked for, and
 * then the upper bits are changed until the biomes are right too. It runs beside the page. Nothing of the page here.
 */
import { full } from '../../item/core/data.ts';
import type { Obj, Val } from '../../item/core/value.ts';
import { compile, type At } from '../density/evaluate.ts';
import type { Form } from '../density/core.ts';
import { Climates, FROM, PARAMETERS, placesOf, type Entry, type Places } from '../realm/climate.ts';
import { Rng, startOf } from '../structure/random.ts';
import { read, rings, spots, type Spread } from '../structure/spread.ts';
import { Boxes, Gates } from './gate.ts';
import { keyOf, keysOf } from './pillars.ts';
import { placeOf, type Middle } from './middle.ts';
import { Growth, reachOf, shareOf, type Rare, type Try } from './features.ts';

/** Places are chunks, but blocks for features. `radius`: how many of them around it there may be one; `not`: there is none. */
export type Filter = { not?: boolean; x: number; z: number; radius: number } & ({ kind: 'structure'; id: string } | { kind: 'biome'; ids: string[]; /** A height, for those that are in caves; else the surface. */ y?: number } | { kind: 'slime' } | { kind: 'pillars'; /** Of the ten of the End, in the order of their places; null for those that are not known. */ heights: (number | null)[] } | { kind: 'feature'; id: string });
export interface SetFile { id: string; placement: Val; entries: { id: string; weight: number }[] }
/** What a dimension is computed from. `structures`: in which biomes each may be, and at which height that is looked at if it is not the surface. */
export interface SeedWorld {
  form: Form; version: string; functions: Record<string, Val>; noises: Record<string, Obj>; router: Obj; source: Val; entries?: Entry[]; /** The biomes of the source, if they are given as a tag. */ tagged: string[];
  sets: SetFile[]; structures: Record<string, { biomes: string[]; y?: number; /** Where in its chunk. */ middle: Middle }>;
  /** Those features that few chunks have, and in which biomes each is. */
  rare: Record<string, Rare & { biomes: string[] }>;
}
export interface Found { seed: string; /** The game may have made it by itself for a world without a seed of its own. */ likely?: boolean; /** For each filter, a block that is as it was asked. */ at: ([number, number] | null)[] }

const LOW = (1n << 48n) - 1n, signed = (n: bigint) => BigInt.asIntN(64, n);
/** Slimes appear in one of ten chunks, whatever the biome. */
export const isSlime = (seed: bigint, x: number, z: number) => new Rng(signed(seed + BigInt(Math.imul(Math.imul(x, x), 4987142)) + BigInt(Math.imul(x, 5947611)) + BigInt(Math.imul(z, z)) * 4392871n + BigInt(Math.imul(z, 389711))) ^ 987234911n).int(10) === 0;
/** The biomes of a world of a seed. A value of the climate is computed when it is asked for, as most seeds fail at the first. */
export class Biomes {
  private places?: Places;
  private readonly functions = new Map<string, At>();
  constructor(private readonly w: SeedWorld, private readonly climates: Climates | undefined, private readonly seed: string) {}
  value(name: string): At { let f = this.functions.get(name); if (!f) { const { form, version, functions, noises, router } = this.w; this.functions.set(name, (f = compile(router[name] ?? 0, { form, version, seed: this.seed, step: 8, functionOf: (id) => functions[id], noiseOf: (id) => noises[id] }).at)); } return f; }
  /** Of the middle of a chunk. */
  at(x: number, z: number, y?: number): string { return this.of(x * 16 + 8, z * 16 + 8, y); }
  /** Of a block. */
  of(x: number, z: number, y?: number): string { this.places ??= placesOf(this.w.source, this.climates, (name) => (a, b, c) => this.value(name)(a, b, c), () => this.w.tagged); return this.places.at(x, y, z); }
}
/** Whether the biome is right for a feature where it is tried; that of a place that is not known is not looked at. */
export const fits = (there: string[], p: Try, biomes: Biomes) => p.maybe || (p.ys ?? [undefined]).some((y) => there.includes(biomes.of(p.x, p.z, y)));
/** Which places are looked at within a radius: all chunks when it is small, else some of them on a grid. */
export function grid(radius: number): [number, number][] {
  const step = Math.max(1, Math.ceil(radius / 5)), n = Math.floor(radius / step), out: [number, number][] = [];
  for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) if (Math.hypot(i, k) * step <= radius + 0.01) out.push([i * step + 0, k * step + 0]);
  return out.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
}

/** Seeds that have nothing to do with each other. */
export const anySeed = (n: number) => { let x = BigInt(n + 1) * 0x9e3779b97f4a7c15n; x = BigInt.asUintN(64, (x ^ (x >> 31n)) * 0xbf58476d1ce4e5b9n); return signed(x ^ (x >> 29n)); };
/** What part of the seeds has a biome as it is asked for, by some of them; at least one of so many. */
export function biomeShare(w: SeedWorld, f: Filter, times = 400): number { const s = new Search(w, [f]); let n = 0; for (let i = 0; i < times; i++) if (s.check(anySeed(i))) n++; return Math.max(1, n) / times; }
type Biome = Extract<Filter, { kind: 'biome' }>;
/** Between what the values of a climate have to be for one of these biomes, those that are asked for least often first. */
/** A block at which one of some biomes has to be. */
interface Gate { boxes: Boxes; x: number; z: number }
interface Hull { name: string; low: number; high: number; order: number }
interface Placed { filter: Filter & { kind: 'structure' }; n: number; sets: { set: SetFile; spread: Spread; zone?: Spread; weights: number[]; whiches: Set<number> }[]; boxes?: Boxes }
/** What is asked for, made ready to look through many seeds. */
export class Search {
  private readonly climates?: Climates;
  private readonly orders?: Set<number>;
  private readonly gates: Gates;
  /** Whether features tell more than biomes, and are looked at first. */
  private rare = false;
  /** Those of places that are the same for all seeds. */
  private readonly fixed: Gate[] = [];
  private readonly slimes: { f: Filter; n: number; at: [number, number][] }[] = [];
  private readonly placed: Placed[] = [];
  private readonly biomes: { f: Biome; n: number; ids: Set<string>; at: [number, number][]; hull: Hull[] }[] = [];
  private readonly grown: { f: Filter & { kind: 'feature' }; n: number; is?: Rare & { biomes: string[] } }[] = [];
  /** Whether other upper bits may make a seed right. */
  private readonly deep: boolean;
  constructor(private readonly w: SeedWorld, private readonly filters: readonly Filter[]) {
    if (w.entries?.length) this.climates = new Climates(w.entries);
    this.gates = new Gates(w);
    const orders = filters.flatMap((f) => (f.kind === 'pillars' && !f.not ? [f.heights] : []));
    if (orders.length) this.orders = new Set(keysOf(orders[0]).filter((k) => orders.slice(1).every((h) => keysOf(h).includes(k))));
    const spreads = new Map(w.sets.map((s) => [s.id, read(s.placement)]));
    filters.forEach((f, n) => {
      if (f.kind === 'pillars') return;
      if (f.kind === 'slime') this.slimes.push({ f, n, at: grid(f.radius) });
      else if (f.kind === 'feature') this.grown.push({ f, n, is: w.rare[full(f.id)] });
      else if (f.kind === 'biome') { const ids = new Set(f.ids.map(full)); this.biomes.push({ f, n, ids, at: grid(f.radius), hull: this.hullOf(ids, f) }); } else {
        const sets = w.sets.filter((s) => s.entries.some((e) => e.id === full(f.id))).map((set) => { const spread = spreads.get(set.id)!; return { set, spread, zone: spread.zone && spreads.get(spread.zone.set), weights: set.entries.map((e) => e.weight), whiches: new Set(set.entries.flatMap((e, i) => (e.id === full(f.id) ? [i] : []))) }; });
        // Of one set alone, whose biome is looked at on the surface.
        const only = sets.length === 1 && sets[0].spread.kind !== 'concentric_rings' ? [...sets[0].whiches].map((i) => w.structures[sets[0].set.entries[i].id]) : [];
        this.placed.push({ filter: f, n, sets, ...(only.length && only.every((s) => s && s.y === undefined) && !f.not ? { boxes: this.boxesOf(new Set(only.flatMap((s) => s.biomes))) } : {}) });
      }
    });
    for (const b of this.biomes) if (b.at.length === 1 && b.f.y === undefined && !b.f.not) this.fixed.push(...this.gateAt(this.boxesOf(b.ids), b.f.x * 16 + 8, b.f.z * 16 + 8));
    // Those that few seeds have come first.
    this.placed.sort((a, b) => a.filter.radius - b.filter.radius);
    this.biomes.sort((a, b) => a.at.length - b.at.length);
    const share = new Map(this.grown.map((g) => [g, g.is ? shareOf(g.is, g.f).part : 0]));
    this.grown.sort((a, b) => share.get(a)! - share.get(b)!);
    this.rare = this.grown.some((g) => !g.f.not && share.get(g)! < 0.2);
    this.deep = (this.placed.length > 0 || this.slimes.length > 0 || !!this.orders) && (this.biomes.length > 0 || this.grown.length > 0 || this.placed.some((p) => this.asksBiome(p)));
  }
  private asksBiome(p: Placed) { return p.sets.some((s) => s.spread.kind !== 'concentric_rings' && s.set.entries.some((e) => this.w.structures[e.id])); }
  /** For the lists of the game, which have a biome for every climate, one value alone may tell that it is none of these. */
  private hullOf(ids: Set<string>, f: Biome): Hull[] {
    const all = this.w.entries?.filter((e) => ids.has(e.biome)) ?? [];
    if (f.not || !all.length || (this.w.entries?.length ?? 0) < 1000) return [];
    return PARAMETERS.flatMap((p, i): Hull[] => {
      if (p === 'depth') return [];
      const low = Math.min(...all.map((e) => e.ranges[i][0])), high = Math.max(...all.map((e) => e.ranges[i][1])), wide = (Math.min(1, high) - Math.max(-1, low)) / 2;
      return wide > 0.97 ? [] : [{ name: FROM[p], low: low <= -1 ? -Infinity : low - 0.0002, high: high >= 1 ? Infinity : high + 0.0002, order: wide * [1, 1.1, 1.6, 1.2, 1.3][i] }];
    }).sort((a, b) => a.order - b.order);
  }
  private boxesOf(ids: Set<string>): Boxes | undefined { const b = this.w.entries && new Boxes(this.gates, this.w.entries, ids); return b?.some ? b : undefined; }
  private gateAt(boxes: Boxes | undefined, x: number, z: number): Gate[] { return boxes ? [{ boxes, x: Math.floor(x / 4) * 4, z: Math.floor(z / 4) * 4 }] : []; }
  /** Whether the climate may be right at all of these places. */
  private open(gates: readonly Gate[], seed: bigint): boolean { return gates.every((g) => g.boxes.may(seed, g.x, g.z)); }
  /** Where a structure is tried, without looking at the biome: the chunks within reach. */
  private tried(p: Placed, seed: bigint): { x: number; z: number; set: Placed['sets'][number] }[] {
    const { x, z, radius: r } = p.filter, near = (q: { x: number; z: number }) => Math.hypot(q.x - x, q.z - z) <= r + 0.01;
    return p.sets.flatMap((s) => (s.spread.kind === 'concentric_rings' ? rings(s.spread, seed).filter((q) => Math.hypot(q.x - x, q.z - z) <= r + 7) : spots(s.spread, [1], seed, [x - r, z - r], [x + r, z + r], s.zone).filter(near)).map((q) => ({ x: q.x, z: q.z, set: s })));
  }
  /** Which structure of a set there is in a chunk: another one is chosen while the biome is not right for it. */
  private which(s: Placed['sets'][number], seed: bigint, x: number, z: number, biomes: Biomes): number {
    const { entries } = s.set, fits = (i: number) => { const b = this.w.structures[entries[i].id]; return !b || b.biomes.includes(biomes.of(...placeOf(b.middle, seed, x, z), b.y)); };
    if (s.spread.kind === 'concentric_rings') return 0;
    if (entries.length === 1) return fits(0) ? 0 : -1;
    const r = startOf(seed, x, z), left = entries.map((e, i) => ({ i, w: e.weight }));
    for (let sum = left.reduce((n, e) => n + e.w, 0); left.length && sum > 0;) { let at = r.int(sum), k = 0; for (; k < left.length - 1; k++) { at -= left[k].w; if (at < 0) break; } const e = left[k]; if (fits(e.i)) return e.i; left.splice(k, 1); sum -= e.w; }
    return -1;
  }
  /** The structure of a set that there is in a chunk where one is tried; none when no biome is right. */
  structureAt(set: SetFile, seed: string, x: number, z: number, biomes: Biomes): string | undefined { const i = this.which({ set, spread: read(set.placement), weights: [], whiches: new Set() }, BigInt(seed), x, z, biomes); return set.entries[i]?.id; }
  /** What does not depend on the upper bits, or nothing when it is not as asked. `at` gets the places. */
  private lower(seed: bigint, at: Found['at']): boolean {
    if (this.orders && !this.orders.has(keyOf(seed))) return false;
    for (const s of this.slimes) { const q = s.at.find(([i, k]) => isSlime(seed, s.f.x + i, s.f.z + k)); if (!!q === !!s.f.not) return false; at[s.n] = q ? [(s.f.x + q[0]) * 16, (s.f.z + q[1]) * 16] : null; }
    for (const p of this.placed) if (!p.filter.not && !this.quick(p, seed)) return false;
    return true;
  }
  /** Where a feature is tried near a place: the block that is nearest, and the middle, whose biome counts. */
  private near(is: Rare, f: { x: number; z: number; radius: number; not?: boolean }, growth: Growth): { block: [number, number]; try: Try }[] {
    const far = f.radius + reachOf(is), out: { block: [number, number]; try: Try }[] = [];
    for (let x = Math.floor((f.x - far) / 16); x <= Math.floor((f.x + far) / 16); x++) for (let z = Math.floor((f.z - far) / 16); z <= Math.floor((f.z + far) / 16); z++) {
      for (const p of growth.in(is, x, z)) {
        // That there is none cannot be told by one that may be elsewhere.
        if (Math.abs(p.x - f.x) > far || Math.abs(p.z - f.z) > far || (f.not && p.wide)) continue;
        const shift = p.shift ?? 0, near = (at: number, middle: number) => Math.max(middle + shift - p.wide!, Math.min(middle + shift + p.wide!, at)), blocks: [number, number][] = p.wide ? [[near(f.x, p.x), near(f.z, p.z)]] : p.blocks;
        const block = blocks.map((b) => ({ b, d: Math.hypot(b[0] - f.x, b[1] - f.z) })).filter((b) => b.d <= f.radius + 0.01).sort((a, b) => a.d - b.d)[0]?.b;
        if (block) out.push({ block, try: p });
      }
    }
    return out;
  }
  private quick(p: Placed, seed: bigint): boolean { return this.tried(p, seed).length > 0; }
  /** So many seeds were looked at whole. */
  tests = 0;
  private upper(seed: bigint, at: Found['at'], gates = this.fixed): boolean {
    this.tests++;
    if (!this.rare && !this.open(gates, signed(seed))) return false;
    const own = signed(seed), biomes = new Biomes(this.w, this.climates, String(own));
    // Few chunks have a rare feature, and that takes no noise to tell; its biome is looked at after that.
    if (this.grown.length) {
      const growth = new Growth(own), rare = this.grown.map((g) => ({ g, at: g.is ? this.near(g.is, g.f, growth) : [] }));
      if (rare.some(({ g, at }) => !g.f.not && !at.length) || (this.rare && !this.open(gates, own))) return false;
      for (const { g, at: all } of rare) { const q = all.find((p) => fits(g.is!.biomes, p.try, biomes)); if (!!q === !!g.f.not) return false; at[g.n] = q ? q.block : null; }
    }
    // One place tells most of all, so its values are looked at first.
    for (const b of this.biomes) if (b.at.length === 1 && b.hull.length) { const x = b.f.x * 16 + 8, z = b.f.z * 16 + 8; for (const h of b.hull) { const v = biomes.value(h.name)(Math.floor(x / 4) * 4, 0, Math.floor(z / 4) * 4); if (v < h.low || v > h.high) return false; } }
    for (const b of this.biomes) { const q = b.at.find(([i, k]) => b.ids.has(biomes.at(b.f.x + i, b.f.z + k, b.f.y))); if (!!q === !!b.f.not) return false; at[b.n] = q ? [(b.f.x + q[0]) * 16, (b.f.z + q[1]) * 16] : null; }
    for (const p of this.placed) { const q = this.tried(p, own).find((t) => t.set.whiches.has(this.which(t.set, own, t.x, t.z, biomes))); if (!!q === !!p.filter.not) return false; at[p.n] = q ? [q.x * 16, q.z * 16] : null; }
    return true;
  }
  /**
   * How many of the seeds that are looked at whole are as asked, by the biomes that others have at these places: so there is something
   * wrong with what is asked when many more than that were looked at. Nothing when a biome never was there.
   */
  *odds(times: number): Generator<undefined, number | undefined> {
    const parts: { part: number; not?: boolean; is(seed: bigint, biomes: Biomes): boolean }[] = [];
    for (const g of this.grown) if (g.is) { const r = g.is, h = r.height; parts.push({ part: shareOf(r, g.f).part, not: g.f.not, is: (seed, b) => r.biomes.includes(b.of(g.f.x, g.f.z, h && Math.round(h.low + (h.high - h.low) * (Number(BigInt.asUintN(20, seed)) / 2 ** 20)))) }); }
    for (const b of this.biomes) parts.push({ part: 1, not: b.f.not, is: (_, of) => b.at.some(([i, k]) => b.ids.has(of.at(b.f.x + i, b.f.z + k, b.f.y))) });
    for (const p of this.placed) if (p.sets.length === 1 && !p.filter.not) parts.push({ part: 1, is: (seed, b) => p.sets[0].whiches.has(this.which(p.sets[0], seed, p.filter.x, p.filter.z, b)) });
    const hits = parts.map(() => 0);
    for (let n = 0; n < times; n++) { const seed = anySeed(n), b = new Biomes(this.w, this.climates, String(seed)); parts.forEach((p, i) => { if (p.is(seed, b)) hits[i]++; }); yield; }
    let all = 1;
    for (const [i, p] of parts.entries()) { if (!hits[i] && !p.not) return undefined; const v = (p.part * hits[i]) / times; all *= p.not ? 1 - v : v; }
    return all;
  }
  /** Whether a seed is as asked, and where. */
  check(seed: bigint): Found | undefined { const at: Found['at'] = this.filters.map(() => null); return this.lower(signed(seed), at) && this.upper(seed, at) ? { seed: String(signed(seed)), at } : undefined; }
  /** For the lower bits of a seed: what tells for each 16 upper ones whether all of it is as asked, or nothing when the lower ones are not. */
  above(low: bigint): ((high: bigint) => Found | undefined) | undefined {
    const base: Found['at'] = this.filters.map(() => null), own = low & LOW;
    if (!this.lower(signed(own), base)) return undefined;
    // Where the structures are is the same for all of these, and so is where the climate has to be right.
    const gates = [...this.fixed, ...this.placed.flatMap((p) => { const all = p.boxes ? this.tried(p, signed(own)) : []; const is = all.length === 1 && p.sets[0].whiches.size === 1 ? this.w.structures[p.sets[0].set.entries[[...p.sets[0].whiches][0]].id] : undefined; return is ? this.gateAt(p.boxes, ...placeOf(is.middle, signed(own), all[0].x, all[0].z)) : []; })];
    return (high) => {
      const is = signed(own | ((high & 0xffffn) << 48n)), at = [...base];
      return this.upper(is, at, gates) ? { seed: String(is), at } : undefined;
    };
  }
  /** The same, but it is told which of the filters fit, a bit for each, and none is left out; `at` is where they do. With `misses` it is 0 as soon as more than so many do not fit, which takes a small part of the time. */
  nearly(low: bigint, misses?: number): ((high: bigint, at?: Found['at']) => number) | undefined {
    const base: Found['at'] = this.filters.map(() => null), own = low & LOW;
    if (this.filters.length > 32 || !this.lower(signed(own), base)) return undefined;
    type Of = { seed: bigint; biomes: Biomes; growth?: Growth };
    const parts: { n: number; not?: boolean; is(o: Of): [number, number] | undefined }[] = [
      ...this.grown.map((g) => ({ n: g.n, not: g.f.not, is: (o: Of) => (g.is ? this.near(g.is, g.f, (o.growth ??= new Growth(o.seed))).find((p) => fits(g.is!.biomes, p.try, o.biomes))?.block : undefined) })),
      ...this.placed.map((p) => {
        const all = this.tried(p, signed(own)), one = all.length === 1 && p.sets[0].whiches.size === 1 ? this.w.structures[p.sets[0].set.entries[[...p.sets[0].whiches][0]].id] : undefined, gates = one ? this.gateAt(p.boxes, ...placeOf(one.middle, signed(own), all[0].x, all[0].z)) : [];
        return { n: p.n, not: p.filter.not, is: (o: Of): [number, number] | undefined => { if (!this.open(gates, o.seed)) return undefined; const q = all.find((t) => t.set.whiches.has(this.which(t.set, o.seed, t.x, t.z, o.biomes))); return q && [q.x * 16, q.z * 16]; } };
      }),
      ...this.biomes.map((b) => { const gates = b.at.length === 1 && b.f.y === undefined ? this.gateAt(this.boxesOf(b.ids), b.f.x * 16 + 8, b.f.z * 16 + 8) : []; return { n: b.n, not: b.f.not, is: (o: Of): [number, number] | undefined => { if (!this.open(gates, o.seed)) return undefined; const q = b.at.find(([i, k]) => b.ids.has(o.biomes.at(b.f.x + i, b.f.z + k, b.f.y))); return q && [(b.f.x + q[0]) * 16, (b.f.z + q[1]) * 16]; } }; }),
    ], rest = this.filters.reduce((m, _, n) => (parts.some((p) => p.n === n) ? m : m | (1 << n)), 0) >>> 0;
    let first: typeof parts | undefined;
    return (high, at) => {
      const seed = signed(own | ((high & 0xffffn) << 48n)), o: Of = { seed, biomes: new Biomes(this.w, this.climates, String(seed)) };
      let mask = rest, left = misses ?? 0;
      if (misses !== undefined) { first ??= this.quickly(parts, (i) => { const other = signed(own | (BigInt(i * 1601) << 48n)); return { seed: other, biomes: new Biomes(this.w, this.climates, String(other)) }; }); for (const p of first) if (!!p.is(o) !== !!p.not) mask |= 1 << p.n; else if (--left < 0) return 0; return mask >>> 0; }
      if (at) at.splice(0, at.length, ...base);
      for (const p of parts) { const q = p.is(o); if (at) at[p.n] = q ?? null; if (!!q !== !!p.not) mask |= 1 << p.n; }
      return mask >>> 0;
    };
  }
  private readonly pace = new Map<number, number>();
  /** First what soon tells that a seed is none: by how long each of them takes, and how many of some seeds it leaves out. */
  private quickly<O, P extends { n: number; not?: boolean; is(o: O): unknown }>(parts: readonly P[], of: (i: number) => O): P[] {
    for (const p of parts) {
      if (this.pace.has(p.n)) continue;
      let out = 0, from = 0;
      // The first ones take longer, until the browser knows the code.
      for (let i = 0; i < 60; i++) { if (i === 30) { from = performance.now(); out = 0; } if (!!p.is(of(i)) === !!p.not) out++; }
      this.pace.set(p.n, (performance.now() - from) / (out + 0.5));
    }
    return [...parts].sort((a, b) => this.pace.get(a.n)! - this.pace.get(b.n)!);
  }
  /** One with the same lower bits as a seed that does not fit, and so with the same places of structures: a search goes on after the first of these. */
  other(seed: bigint): Found | undefined {
    const at: Found['at'] = this.filters.map(() => null);
    if (!this.deep || !this.lower(signed(seed), at)) return undefined;
    for (let k = 1n; k < 400n; k++) { const is = signed((seed & LOW) | (((((seed >> 48n) & 0xffffn) + k) & 0xffffn) << 48n)); if (this.upper(is, at)) return { seed: String(is), at: [...at] }; }
    return undefined;
  }
  /** Looks through seeds from one on, every `step`th. `made`: which seed each number stands for, when only some are asked for. `ms`: for so long; `skip`: those that are known already. How many were looked at, and what was found. */
  run(from: bigint, step: number, ms: number, skip?: ReadonlySet<bigint>, made?: (n: bigint) => bigint): { next: bigint; checked: number; found: Found[] } {
    const until = performance.now() + ms, found: Found[] = [];
    if (made) {
      let n = from, checked = 0;
      for (; checked % 64 || !checked || performance.now() < until; n += BigInt(step)) { checked++; const seed = made(n); if (skip?.has(seed)) continue; const f = this.check(seed); if (f) found.push({ ...f, likely: true }); }
      return { next: n, checked, found };
    }
    let seed = from, checked = 0;
    for (let n = 0; ; n++) {
      if (n % 64 === 0 && n && performance.now() > until) break;
      const at: Found['at'] = this.filters.map(() => null);
      if (this.lower(signed(seed), at)) {
        // What is rare below is kept, and its upper bits are tried.
        for (let k = 0n; k < (this.deep ? 400n : 1n); k++) {
          const is = signed(k ? (seed & LOW) | (((((seed >> 48n) & 0xffffn) + k) & 0xffffn) << 48n) : seed);
          if (skip?.has(is)) continue;
          checked++;
          if (this.upper(is, at)) { found.push({ seed: String(is), at: [...at] }); break; }
          if (performance.now() > until + 400) break;
        }
        if (performance.now() > until) { seed += BigInt(step); break; }
      } else checked++;
      seed += BigInt(step);
    }
    return { next: seed, checked, found };
  }
}
