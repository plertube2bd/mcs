/**
 * Finds the lower 48 bits of a seed from where structures are, without looking at all of them. A place within a region is the rest of
 * a random number of Java by the room there is, and the lowest bits of that rest depend only on the lowest bits of the seed: so these
 * are found first, among a million. For each of them only those numbers are gone through that put one structure where it is; the random
 * numbers of Java can be computed backwards, which gives the seed, and all other structures are held against it. Nothing of the page here.
 */
import { compareVersions, full } from '../../item/core/data.ts';
import { read, type Spread } from '../structure/spread.ts';
import { shareOf } from './features.ts';
import { keysOf, lowsWith } from './pillars.ts';
import { grid, type Filter, type SeedWorld } from './search.ts';

const M = 0x5deece66dn, BACK = 0xdfe05bcb1365n, MASK = (1n << 48n) - 1n, REGION = [341873128712n, 132897987541n] as const, cut = (n: bigint) => BigInt.asUintN(48, n);
/**
 * One that says something about a seed: the random numbers begin with (seed + c) ^ x. `ok`: which places within the region are right,
 * `n` rows of `n`. Others are a slime chunk, whose only number has to be 0, and the chance by which only some are made.
 */
export interface Clue { c: bigint; x: bigint; n: number; triangular?: boolean; ok?: Uint8Array; single?: boolean; /** Below which number of 24 bits. */ limit?: number; skip?: boolean; /** What part of all seeds has it. */ part: number }
export interface Plan {
  clues: Clue[]; /** The one whose numbers are gone through. */ first: Clue;
  /** How many of the lowest bits are found first, and which of them are possible; `split`: each processor takes some of these, and not a part of what is above each. */
  bits: number; lows: number[]; split?: boolean;
  /** How many numbers there are to go through, how many bits the clues tell, and so how many of the lower 48 bits may be left. */
  total: number; known: number; left: number;
}
const isPower = (n: number) => (n & (n - 1)) === 0, evenBits = (n: number) => 31 - Math.clz32(n & -n), MOST = 4;
/** How many of the lowest bits of the places of a clue depend only on the lowest bits of the seed. */
const lowOf = (c: Clue) => (c.limit !== undefined || c.triangular || c.skip || isPower(c.n) ? 0 : Math.min(MOST, evenBits(c.n)));

/** What a condition tells of the lower bits; `known` alone is for one that cannot be written as a clue. */
export function cluesOf(w: SeedWorld, f: Filter): { clues: Clue[]; known: number; /** The places of the world that it is about: another about the same tells little more. */ about?: string[] } {
  if (f.not) return { clues: [], known: 0 };
  if (f.kind === 'pillars') return { clues: [], known: 16 - Math.log2(Math.max(1, keysOf(f.heights).length)), about: ['pillars'] };
  if (f.kind === 'slime' && !f.radius) { const { x, z } = f; return { clues: [{ c: cut(BigInt(Math.imul(Math.imul(x, x), 4987142)) + BigInt(Math.imul(x, 5947611)) + BigInt(Math.imul(z, z)) * 4392871n + BigInt(Math.imul(z, 389711))), x: M ^ 987234911n, n: 10, single: true, part: 0.1 }], known: Math.log2(10), about: [`slime ${x} ${z}`] }; }
  if (f.kind === 'slime') { const all = grid(f.radius); return { clues: [], known: -Math.log2(1 - 0.9 ** all.length), about: all.map(([i, k]) => `slime ${f.x + i} ${f.z + k}`) }; }
  if (f.kind !== 'structure') return { clues: [], known: 0 };
  const sets = w.sets.filter((s) => s.entries.some((e) => e.id === full(f.id)));
  if (sets.length !== 1) return { clues: [], known: 0 };
  const s = read(sets[0].placement), n = s.spacing - s.separation;
  if (s.kind !== 'random_spread' || n <= 0 || n > 256) return { clues: [], known: 0 };
  // Within the radius there may be places of several regions: then it is one or the other, which is no clue by itself.
  const regions = new Map<string, { rx: number; rz: number; at: [number, number][] }>(), r = Math.min(64, f.radius);
  for (let i = -r; i <= r; i++) for (let k = -r; k <= r; k++) {
    if (Math.hypot(i, k) > f.radius + 0.01) continue;
    const x = f.x + i, z = f.z + k, rx = Math.floor(x / s.spacing), rz = Math.floor(z / s.spacing), a = x - rx * s.spacing, b = z - rz * s.spacing, key = `${rx} ${rz}`;
    if (a >= n || b >= n) continue;
    const own = regions.get(key) ?? { rx, rz, at: [] };
    own.at.push([a, b]);
    regions.set(key, own);
  }
  const partOf = ({ at }: { at: [number, number][] }) => { const one = (v: number) => (s.triangular ? (triangle(n)[v]) : 1 / n); return at.reduce((t, [a, b]) => t + one(a) * one(b), 0) * Math.max(0, Math.min(1, s.frequency)); };
  const all = [...regions.values()], none = all.reduce((t, g) => t * (1 - partOf(g)), 1), known = none < 1 ? -Math.log2(1 - none) : 0, about = [...regions.keys()].map((k) => `${sets[0].id} ${k}`);
  if (all.length !== 1) return { clues: [], known, about };
  const [{ rx, rz, at }] = all, ok = new Uint8Array(n * n);
  for (const [a, b] of at) ok[a * n + b] = 1;
  const clues: Clue[] = n > 1 ? [{ c: cut(BigInt(rx) * REGION[0] + BigInt(rz) * REGION[1] + BigInt(s.salt)), x: M, n, triangular: s.triangular, ok, part: partOf(all[0]) / Math.min(1, s.frequency) }] : [];
  if (at.length === 1 && s.frequency < 1 && s.frequency > 0) clues.push(...chanceOf(s, rx * s.spacing + at[0][0], rz * s.spacing + at[0][1]));
  return { clues, known, about };
}
/**
 * How many bits of a seed each condition tells: `low` of its lower 48 bits, by structures and slime chunks, `high` of all 64, by features,
 * and `biomes` of all 64 too, by the part of the seeds that `biome` gives. What is about the same place counts once.
 */
export function bitsOf(w: SeedWorld, filters: readonly Filter[], biome?: (f: Filter) => number | undefined): { each: number[]; low: number; high: number; biomes: number } {
  const all = filters.map((f, i): { i: number; known: number; about?: string[] } => {
    // Biomes are as large that those nearby are mostly the same.
    if (f.kind === 'biome') return { i, known: -Math.log2(biome?.(f) ?? 1), about: [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => `biome ${Math.floor(f.x / 8) + a} ${Math.floor(f.z / 8) + b}`)) };
    if (f.kind !== 'feature') return { i, ...cluesOf(w, f) };
    const is = f.not ? undefined : w.rare[full(f.id)], s = is && shareOf(is, f);
    return { i, known: s && s.part > 0 ? -Math.log2(s.part) : 0, about: s?.chunks.map((c) => `${full(f.id)} ${c}`) };
  }), seen = new Set<string>(), sum = { low: 0, high: 0, biomes: 0 };
  for (const c of [...all].sort((a, b) => b.known - a.known)) {
    if (!c.about || c.about.some((x) => seen.has(x))) continue;
    const { kind } = filters[c.i];
    for (const x of kind === 'biome' ? c.about.slice(4, 5) : c.about) seen.add(x);
    sum[kind === 'feature' ? 'high' : kind === 'biome' ? 'biomes' : 'low'] += c.known;
  }
  return { each: all.map((c) => c.known), ...sum };
}
/** How often half of the sum of two numbers below n is each number. */
function triangle(n: number): number[] { const out = Array<number>(n).fill(0); for (let v = 0; v <= 2 * n - 2; v++) out[v >> 1] += (Math.min(v, 2 * n - 2 - v) + 1) / (n * n); return out; }
/** Whether one is made at all; the third way of the game takes too many steps for a clue, and is looked at afterwards. */
function chanceOf(s: Spread, x: number, z: number): Clue[] {
  const limit = Math.ceil(s.frequency * 2 ** 24), part = s.frequency;
  switch (s.method) {
    case 'legacy_type_1': return [{ c: 0n, x: M ^ cut(BigInt(x >> 4) ^ BigInt((z >> 4) << 4)), n: Math.trunc(1 / s.frequency), single: true, skip: true, part }];
    case 'legacy_type_2': return [{ c: cut(BigInt(x) * REGION[0] + BigInt(z) * REGION[1] + 10387320n), x: M, n: 1, limit, part }];
    case 'legacy_type_3': return [];
    default: return [{ c: cut(BigInt(s.salt) * REGION[0] + BigInt(x) * REGION[1] + BigInt(z)), x: M, n: 1, limit, part }];
  }
}

/** Which lowest bits of a seed are possible. */
function lowsOf(clues: Clue[], bits: number, from?: Iterable<number>): number[] {
  const mask = (1 << bits) - 1, m = Number(M & 0xffffffffn) | 0, all = clues.filter((c) => lowOf(c) > 0).map((c) => {
    const k = lowOf(c), side = 1 << k, ok = new Uint8Array(side * side);
    if (c.single) ok[0] = 1; else for (let a = 0; a < c.n; a++) for (let b = 0; b < c.n; b++) if (c.ok![a * c.n + b]) ok[(a % side) * side + (b % side)] = 1;
    return { c: Number(c.c & BigInt(mask)), x: Number(c.x & BigInt(mask)), side, ok, single: !!c.single, part: ok.reduce((n, v) => n + v, 0) / (c.single ? side : side * side) };
  }).filter((c) => c.part < 1).sort((a, b) => a.part - b.part);
  const out: number[] = [], fits = (low: number) => {
    for (const { c, x, side, ok, single } of all) {
      const s = (Math.imul((low + c) ^ x, m) + 11) | 0, a = (s >>> 17) & (side - 1);
      if (single) { if (a) return false; continue; }
      if (!ok[a * side + (((Math.imul(s, m) + 11) >>> 17) & (side - 1))]) return false;
    }
    return true;
  };
  if (from) { for (const low of from) if (fits(low & mask)) out.push(low); } else for (let low = 0; low <= mask; low++) if (fits(low)) out.push(low);
  return out;
}
/** For the lowest bits of a number: from which on, how far apart and how many of those there are that put the first clue at `a`. */
function runOf(first: Clue, bits: number, low: number, a: number): { from: number; step: number; count: number } | undefined {
  const all = 2 ** (48 - bits), { n } = first;
  if (isPower(n) && !first.single) { const wide = all / n; return wide >= 1 ? { from: a * wide, step: 1, count: wide } : undefined; }
  // (low >> 17) + t * 2 ^ (bits - 17) has the rest a by n.
  const side = 2 ** Math.min(evenBits(n), bits - 17), have = Math.floor(low / 2 ** 17), step = n / side;
  if ((a - have) % side) return undefined;
  for (let t = 0; t < step; t++) if ((((have + t * 2 ** (bits - 17)) % n) + n) % n === a) return { from: t, step, count: Math.ceil((all - t) / step) };
  return undefined;
}
const rowsOf = (c: Clue) => (c.single ? [0] : Array.from({ length: c.n }, (_, a) => a).filter((a) => c.ok!.subarray(a * c.n, a * c.n + c.n).some((v) => v)));
const lowNumber = (c: Clue, bits: number, low: number) => Number(((((BigInt(low) + c.c) ^ c.x) * M + 11n)) & ((1n << BigInt(bits)) - 1n));

/** How a search for these conditions goes; nothing when they tell too little for it. */
export function planOf(w: SeedWorld, filters: readonly Filter[]): Plan | { known: number } {
  const all = filters.map((f) => cluesOf(w, f)), clues = all.flatMap((c) => c.clues), known = bitsOf(w, filters.filter((f) => f.kind !== 'feature')).low, able = clues.filter((c) => !c.triangular && c.limit === undefined && !c.skip && c.n > 1);
  // The pillars of the End tell the lowest 32 bits but for some, which is far more than structures do.
  const orders = filters.flatMap((f) => (f.kind === 'pillars' && !f.not ? [keysOf(f.heights)] : [])).sort((a, b) => a.length - b.length)[0], split = !!orders && orders.length <= 16;
  if (known < 2 || (!able.length && !split)) return { known };
  const least = 17 + Math.max(0, ...clues.map(lowOf)), bits = split ? 32 : least, lows = lowsOf(clues, least, split ? lowsWith(orders) : undefined), costOf = (c: Clue) => (isPower(c.n) && !c.single ? rowsOf(c).length / c.n : rowsOf(c).length / c.n);
  const first = [...able].sort((a, b) => costOf(a) - costOf(b))[0] ?? { c: 0n, x: M, n: 1, ok: new Uint8Array([1]), part: 1 };
  // For a few of them it is counted, for many it is about the same.
  const some = lows.slice(0, 64), rows = rowsOf(first), each = some.reduce((n, low) => n + rows.reduce((t, a) => t + (runOf(first, bits, lowNumber(first, bits, low), a)?.count ?? 0), 0), 0) / Math.max(1, some.length);
  return { clues: clues.filter((c) => c !== first).sort((a, b) => a.part - b.part), first, bits, lows, ...(split ? { split } : {}), total: each * lows.length, known, left: 2 ** Math.max(0, 48 - known) };
}
/** How many bits of a seed the world is made of: before 1.18 the upper 16 were left out by most of it. */
export const seedBits = (version: string): 48 | 64 => (compareVersions(version, '1.18') >= 0 ? 64 : 48);
/** What one processor does in a second: numbers gone through, seeds looked at whole, and seeds looked at one after the other. */
export interface Pace { states: number; tests: number; seeds: number; /** Seeds that the game may have made, of which each has to be computed first. */ made: number }
/** How many seconds it takes at the most to look at all seeds that are left. */
export function longest(plan: Plan | { known: number }, bits: 48 | 64, pace: Pace, hands: number): number {
  return isPlan(plan) ? plan.total / (pace.states * hands) + (Math.max(1, plan.left) * 2 ** (bits - 48)) / (pace.tests * hands) : 2 ** bits / (pace.seeds * hands);
}
export const isPlan = (p: Plan | { known: number }): p is Plan => 'lows' in p;

// ---- the part that has to be fast --------------------------------------------------------------------------

/** Numbers as WebAssembly has them. */
const u = (n: number): number[] => { const out: number[] = []; do { const b = n & 127; n >>>= 7; out.push(n ? b | 128 : b); } while (n); return out; };
const s = (n: bigint): number[] => { const out: number[] = []; for (;;) { const b = Number(n & 127n); n >>= 7n; if ((n === 0n && !(b & 64)) || (n === -1n && b & 64)) { out.push(b); return out; } out.push(b | 128); } };
const I32 = 0x7f, I64 = 0x7e, VOID = 0x40, RECORD = 32, ROOM = 4096, OUT = 16, RECORDS = OUT + ROOM * 8;
/**
 * `check(seed, record)` tells whether a seed has a clue, and `scan` goes through the numbers of the first clue: `s1` is that of x and
 * `s2` that of z, which go on by `d1` and `d2`. Those that have all clues are put at `OUT`; it stops when there is no more room.
 */
function moduleOf(): Uint8Array {
  const get = (n: number) => [0x20, n], set = (n: number) => [0x21, n], i = (n: number) => [0x41, ...s(BigInt(n))], l = (n: bigint) => [0x42, ...s(n)], load = (at: number) => [0x28, 2, at], long = (at: number) => [0x29, 3, at], byte = [0x2d, 0, 0], G = [0x23, 0], setG = [0x24, 0], hits = [0x23, 1], setHits = [0x24, 1];
  const add = 0x6a, mul32 = 0x6c, rem = 0x70, and32 = 0x71, shr32 = 0x76, addL = 0x7c, subL = 0x7d, mulL = 0x7e, andL = 0x83, xorL = 0x85, shrL = 0x88, wrap = 0xa7, wide = 0xad, END = 0x0b, IF = 0x04, ELSE = 0x05, RETURN = 0x0f, mask = [...l(MASK), andL], step = [...l(M), mulL, ...l(11n), addL, ...mask];
  // The number below n of the state: by its upper bits where n is a power of two.
  const below = (state: number[], n: number[], power: number[]) => [...power, IF, I32, ...state, ...l(17n), shrL, ...n, wide, mulL, ...l(31n), shrL, wrap, ELSE, ...state, ...l(17n), shrL, wrap, ...n, rem, END];
  const next = [...G, ...step, ...setG, ...below(G, get(0), get(1))];
  const flag = (r: number[], n: number) => [...r, ...load(20), ...i(n), and32], one = [...get(0), ...load(16), ...flag(get(0), 1), 0x10, 0];
  const place = [...one, ...set(1), ...flag(get(0), 2), IF, VOID, ...get(1), ...one, add, ...i(1), shr32, ...set(1), END, ...get(1)];
  const check = [
    ...get(0), ...get(1), ...long(0), addL, ...get(1), ...long(8), xorL, ...mask, ...setG,
    ...flag(get(1), 8), IF, VOID, ...G, ...step, ...l(24n), shrL, wrap, ...get(1), ...load(24), 0x49, RETURN, END,
    ...flag(get(1), 16), IF, VOID, ...i(1), ...i(0), 0x10, 0, 0x1a, END,
    ...get(1), 0x10, 1, ...set(2),
    ...flag(get(1), 4), IF, VOID, ...get(2), 0x45, RETURN, END,
    ...get(1), ...load(24), ...get(2), ...get(1), ...load(16), mul32, add, ...get(1), 0x10, 1, add, ...byte,
  ];
  // 0 s1, 1 s2, 2 d1, 3 d2, 4 count, 5 n, 6 row, 7 power, 8 c, 9 x, 10 records, 11 their end; 12 i, 13 record, 14 seed.
  const scan = [
    ...i(0), ...setHits,
    0x02, VOID, 0x03, VOID,
    ...get(12), ...get(4), 0x4f, 0x0d, 1,
    0x02, VOID,
    ...get(6), ...below(get(1), get(5), get(7)), add, ...byte, 0x45, 0x0d, 0,
    ...get(0), ...l(11n), subL, ...l(BACK), mulL, ...mask, ...get(9), xorL, ...get(8), subL, ...mask, ...set(14),
    ...get(10), ...set(13),
    0x02, VOID, 0x03, VOID, ...get(13), ...get(11), 0x4f, 0x0d, 1, ...get(14), ...get(13), 0x10, 2, 0x45, 0x0d, 2, ...get(13), ...i(RECORD), add, ...set(13), 0x0c, 0, END, END,
    ...hits, ...i(8), mul32, ...get(14), 0x37, 3, OUT,
    ...hits, ...i(1), add, ...setHits,
    END,
    ...get(0), ...get(2), addL, ...mask, ...set(0), ...get(1), ...get(3), addL, ...mask, ...set(1), ...get(12), ...i(1), add, ...set(12),
    ...hits, ...i(ROOM), 0x4f, 0x0d, 1,
    0x0c, 0, END, END,
    ...get(12),
  ];
  const text = (t: string) => [t.length, ...[...t].map((c) => c.charCodeAt(0))], section = (id: number, body: number[]) => [id, ...u(body.length), ...body], list = (all: number[][]) => [...u(all.length), ...all.flat()], type = (of: number[], to: number[]) => [0x60, of.length, ...of, to.length, ...to], body = (locals: number[][], code: number[]) => { const all = [...list(locals), ...code, END]; return [...u(all.length), ...all]; };
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, list([type([I32, I32], [I32]), type([I32], [I32]), type([I64, I32], [I32]), type([I64, I64, I64, I64, I32, I32, I32, I32, I64, I64, I32, I32], [I32])])),
    ...section(3, [4, 0, 1, 2, 3]), ...section(5, [1, 0, 32]), ...section(6, list([[I64, 1, ...l(0n), END], [I32, 1, ...i(0), END]])),
    ...section(7, list([[...text('memory'), 2, 0], [...text('hits'), 3, 1], [...text('scan'), 0, 3], [...text('check'), 0, 2]])),
    ...section(10, list([body([], next), body([[1, I32]], place), body([[1, I32]], check), body([[1, I32], [1, I32], [1, I64]], scan)]))]);
}
interface Fast { memory: WebAssembly.Memory; hits: WebAssembly.Global; scan(...a: (bigint | number)[]): number; check(seed: bigint, record: number): number }
let compiled: WebAssembly.Module | undefined;

/** One of `parts` that go through a plan together: each takes its share of every run. */
export class Cracker {
  private readonly fast: Fast;
  private readonly end: number;
  private readonly row: number;
  private readonly rows: number[];
  private lowAt = 0;
  private rowAt = 0;
  private at = 0;
  /** So many numbers it went through. */
  done = 0;
  private readonly plan: Plan;
  constructor(all: Plan, private readonly part: number, private readonly parts: number) {
    const plan = this.plan = all.split ? { ...all, lows: all.lows.filter((_, i) => i % parts === part) } : all;
    if (all.split) { this.part = 0; this.parts = 1; }
    compiled ??= new WebAssembly.Module(moduleOf() as BufferSource);
    this.fast = new WebAssembly.Instance(compiled).exports as unknown as Fast;
    const { memory } = this.fast, { clues, first } = plan, tables = [...clues, first].reduce((n, c) => n + (c.ok?.length ?? 1), 0), size = RECORDS + clues.length * RECORD + tables;
    if (size > memory.buffer.byteLength) memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536));
    const view = new DataView(memory.buffer), bytes = new Uint8Array(memory.buffer);
    let table = this.end = RECORDS + clues.length * RECORD;
    clues.forEach((c, i) => {
      const r = RECORDS + i * RECORD;
      view.setBigUint64(r, c.c, true); view.setBigUint64(r + 8, c.x, true); view.setUint32(r + 16, c.n, true);
      view.setUint32(r + 20, (isPower(c.n) ? 1 : 0) + (c.triangular ? 2 : 0) + (c.single ? 4 : 0) + (c.limit !== undefined ? 8 : 0) + (c.skip ? 16 : 0), true);
      view.setUint32(r + 24, c.limit ?? table, true);
      if (c.ok) { bytes.set(c.ok, table); table += c.ok.length; }
    });
    this.row = table;
    bytes.set(first.ok ?? [1], table);
    this.rows = rowsOf(first);
  }
  get over(): boolean { return this.lowAt >= this.plan.lows.length; }
  /** Goes on for so long, and gives the lower bits of the seeds that have all clues. */
  run(ms: number): bigint[] {
    const until = performance.now() + ms, { plan: { first, bits, lows }, fast, rows, part, parts } = this, out: bigint[] = [], far = 1n << BigInt(bits);
    while (!this.over && performance.now() < until && out.length < ROOM) {
      const low = lowNumber(first, bits, lows[this.lowAt]), a = rows[this.rowAt], run = runOf(first, bits, low, a);
      const from = run ? Math.floor((run.count * part) / parts) + this.at : 0, left = run ? Math.floor((run.count * (part + 1)) / parts) - from : 0;
      if (!run || left <= 0) { this.at = 0; if (++this.rowAt >= rows.length) { this.rowAt = 0; this.lowAt++; } continue; }
      const s1 = cut(BigInt(low) + BigInt(run.from + run.step * from) * far), d1 = cut(BigInt(run.step) * far), n = first.single ? 1 : first.n;
      const went = fast.scan(s1, cut(s1 * M + 11n), d1, cut(d1 * M), Math.min(left, 1 << 23), n, this.row + (first.single ? 0 : a * n), !first.single && isPower(n) ? 1 : 0, first.c, first.x, RECORDS, this.end);
      const have = fast.hits.value as number, view = new DataView(fast.memory.buffer);
      for (let i = 0; i < have; i++) out.push(view.getBigUint64(OUT + i * 8, true));
      this.at += went;
      this.done += went;
    }
    return out;
  }
}

/**
 * The game takes the seed of a world for which none is written from the random numbers of Java too, which have only 48 bits: so to the
 * lower bits of a seed there belong only one or two whole ones.
 */
export function randomSeeds(low: bigint): bigint[] {
  const b = BigInt.asIntN(32, low), want = Number(((low - b) >> 32n) & 0xffffn), out: bigint[] = [], state = BigInt.asUintN(32, b) << 16n, back = Number(BigInt.asIntN(32, BACK));
  // Which of the 65536 numbers before the second half fit is told by their lowest 32 bits, whose steps are the same for all: so they are put in order once.
  if (!steps) { steps = Float64Array.from({ length: 65536 }, (_, y) => (Math.imul(y, back) >>> 0) * 65536 + y).sort(); }
  const begin = ((want * 65536 - Math.imul(Number(BigInt.asIntN(32, state)) - 11, back)) % 4294967296 + 4294967296) % 4294967296;
  let from = 0, to = 65536;
  while (from < to) { const m = (from + to) >> 1; if (Math.floor(steps[m] / 65536) < begin) from = m + 1; else to = m; }
  for (let n = 0; n < 65536; n++) {
    const at = steps[(from + n) & 65535], p = Math.floor(at / 65536);
    if ((p - begin + 4294967296) % 4294967296 >= 65536) break;
    out.push(BigInt.asIntN(64, ((cut((state + BigInt(at % 65536) - 11n) * BACK) >> 16n) << 32n) + b));
  }
  return out;
}
let steps: Float64Array | undefined;
/** Whether the game may have made a seed by itself. */
export const isRandom = (seed: bigint) => randomSeeds(BigInt.asUintN(48, seed)).includes(seed);
/** The seed that the random numbers of Java make when they are at one of their 2^48 states. */
export function randomSeed(state: bigint): bigint { const a = cut(state * M + 11n), b = cut(a * M + 11n); return BigInt.asIntN(64, (BigInt.asIntN(32, a >> 16n) << 32n) + BigInt.asIntN(32, b >> 16n)); }
