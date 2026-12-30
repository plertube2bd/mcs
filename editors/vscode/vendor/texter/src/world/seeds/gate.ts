/**
 * Whether a value of the climate can be right at a place, for many seeds: the noise itself, without the little that its place is moved
 * by another one, in WebAssembly. Most seeds fail at the first of these, long before their biomes are computed. Nothing of the page here.
 */
import { full } from '../../item/core/data.ts';
import { isObj, num, type Val } from '../../item/core/value.ts';
import { factorOf, octavesOf, read } from '../noise/core.ts';
import { md5 } from '../noise/math.ts';
import { FROM, PARAMETERS, type Entry } from '../realm/climate.ts';
import type { SeedWorld } from './search.ts';

const DEPTH = PARAMETERS.indexOf('depth');

export const u = (n: number): number[] => { const out: number[] = []; do { const b = n & 127; n >>>= 7; out.push(n ? b | 128 : b); } while (n); return out; };
export const s = (n: bigint): number[] => { const out: number[] = []; for (;;) { const b = Number(n & 127n); n >>= 7n; if ((n === 0n && !(b & 64)) || (n === -1n && b & 64)) { out.push(b); return out; } out.push(b | 128); } };
const I32 = 0x7f, I64 = 0x7e, F64 = 0x7c, VOID = 0x40, END = 0x0b, GRADS = 256, RECORDS = 1024;
const GRADIENT = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 1, 1, 0, 0, -1, 1, -1, 1, 0, 0, -1, -1];

/** `value(seed, noise, x, z, y)`. A noise is its name, how many octaves it has, and for each its name, both frequencies and how much it counts. */
function moduleOf(): Uint8Array {
  const get = (n: number) => [0x20, n], set = (n: number) => [0x21, n], tee = (n: number) => [0x22, n], i = (n: number) => [0x41, ...s(BigInt(n))], l = (n: bigint) => [0x42, ...s(BigInt.asIntN(64, n))], f = (n: number) => [0x44, ...new Uint8Array(new Float64Array([n]).buffer)], call = (n: number) => [0x10, n];
  const LO = [0x23, 0], HI = [0x23, 1], setLO = [0x24, 0], setHI = [0x24, 1], add = 0x6a, and = 0x71, addL = 0x7c, mulL = 0x7e, andL = 0x83, xorL = 0x85, shlL = 0x86, shrL = 0x88, rotL = 0x89, addF = 0xa0, subF = 0xa1, mulF = 0xa2, floor = 0x9c;
  const loadL = (at: number) => [0x29, 3, ...u(at)], loadF = (at: number) => [0x2b, 3, ...u(at)], byte = [0x2d, 0, 0], put = [0x3a, 0, 0];
  const MIX = 0, NEXT = 1, DOT = 2, SMOOTH = 3, LERP = 4, PERLIN = 5, NAMED = 6;
  const shaken = (n: bigint, by: bigint) => [...get(0), ...get(0), ...l(n), shrL, xorL, ...l(by), mulL, ...set(0)];
  const mix = [...shaken(30n, 0xbf58476d1ce4e5b9n), ...shaken(27n, 0x94d049bb133111ebn), ...get(0), ...get(0), ...l(31n), shrL, xorL];
  // 0 lo, 1 hi ^ lo, 2 what comes of it.
  const next = [...LO, ...set(0), ...HI, ...set(1), ...get(0), ...get(1), addL, ...l(17n), rotL, ...get(0), addL, ...get(1), ...get(0), xorL, ...tee(1), ...l(28n), rotL, ...setHI, ...get(0), ...l(49n), rotL, ...get(1), xorL, ...get(1), ...l(21n), shlL, xorL, ...setLO];
  const dot = [...get(0), ...i(255), and, ...byte, ...i(15), and, ...i(24), 0x6c, ...set(0), ...get(0), ...loadF(GRADS), ...get(1), mulF, ...get(0), ...loadF(GRADS + 8), ...get(2), mulF, addF, ...get(0), ...loadF(GRADS + 16), ...get(3), mulF, addF];
  const smooth = [...get(0), ...get(0), mulF, ...get(0), mulF, ...get(0), ...get(0), ...f(6), mulF, ...f(15), subF, mulF, ...f(10), addF, mulF], lerp = [...get(1), ...get(0), ...get(2), ...get(1), subF, mulF, addF];
  const offset = [...call(NEXT), ...l(11n), shrL, 0xba, ...f(2 ** -45), mulF];
  // 0 x, 1 z, 2 y; 3 X, 4 Y, 5 Z, 6 i, 7 j, 8 what is at i, 9 how many are left, 10 product, 11 to 13 the smooth ones, 14 aa, 15 ab, 16 ba, 17 bb.
  const at = (n: number) => [...get(n), ...i(255), and, ...byte], corner = (p: number, z: number, x: number, y: number) => [...get(p), ...get(5), add, ...i(z), add, ...get(0), ...f(x), subF, ...get(2), ...f(y), subF, ...get(1), ...f(z), subF, ...call(DOT)];
  const whole = (v: number, to: number) => [...get(v), floor, 0xaa, ...set(to), ...get(v), ...get(v), floor, subF, ...set(v)];
  const perlin = [
    ...get(0), ...offset, addF, ...set(0), ...get(2), ...offset, addF, ...set(2), ...get(1), ...offset, addF, ...set(1),
    0x03, VOID, ...get(6), ...get(6), ...put, ...get(6), ...i(1), add, ...tee(6), ...i(256), 0x49, 0x0d, 0, END, ...i(0), ...set(6),
    0x03, VOID,
    ...i(256), ...get(6), 0x6b, 0xad, ...set(9),
    0x03, VOID, ...call(NEXT), ...l(0xffffffffn), andL, ...get(9), mulL, ...tee(10), ...l(0xffffffffn), andL, ...l(1n << 32n), ...get(9), 0x7d, ...get(9), 0x82, 0x54, 0x0d, 0, END,
    ...get(6), ...get(10), ...l(32n), shrL, 0xa7, add, ...set(7),
    ...get(6), ...byte, ...set(8), ...get(6), ...get(7), ...byte, ...put, ...get(7), ...get(8), ...put,
    ...get(6), ...i(1), add, ...tee(6), ...i(256), 0x49, 0x0d, 0, END,
    ...whole(0, 3), ...whole(2, 4), ...whole(1, 5), ...get(0), ...call(SMOOTH), ...set(11), ...get(2), ...call(SMOOTH), ...set(12), ...get(1), ...call(SMOOTH), ...set(13),
    ...at(3), ...get(4), add, ...tee(7), ...i(255), and, ...byte, ...set(14), ...get(7), ...i(1), add, ...i(255), and, ...byte, ...set(15),
    ...get(3), ...i(1), add, ...set(3), ...at(3), ...get(4), add, ...tee(7), ...i(255), and, ...byte, ...set(16), ...get(7), ...i(1), add, ...i(255), and, ...byte, ...set(17),
    ...get(13), ...[0, 1].flatMap((z) => [...get(12), ...get(11), ...corner(14, z, 0, 0), ...corner(16, z, 1, 0), ...call(LERP), ...get(11), ...corner(15, z, 0, 1), ...corner(17, z, 1, 1), ...call(LERP), ...call(LERP)]), ...call(LERP),
  ];
  // The random numbers of a name: that of 0 and 1, by the record at 2.
  const named = [...get(0), ...get(2), ...loadL(0), xorL, ...setLO, ...get(1), ...get(2), ...loadL(8), xorL, ...setHI];
  // 0 seed, 1 record, 2 x, 3 z, 4 y; 5 a, 6 b, 7 c, 8 d, 9 end, 10 sum.
  const half = (lo: number, hi: number, frequency: number) => [...get(lo), ...get(hi), ...get(1), ...call(NAMED), ...get(2), ...get(1), ...loadF(frequency), mulF, ...get(3), ...get(1), ...loadF(frequency), mulF, ...get(4), ...get(1), ...loadF(frequency), mulF, ...call(PERLIN)], pair = (lo: number, hi: number) => [...call(NEXT), ...set(lo), ...call(NEXT), ...set(hi)];
  const value = [
    ...get(0), ...l(0x6a09e667f3bcc909n), xorL, ...tee(0), ...call(MIX), ...setLO, ...get(0), ...l(0x9e3779b97f4a7c15n), addL, ...call(MIX), ...setHI, ...pair(5, 6), ...get(5), ...get(6), ...get(1), ...call(NAMED), ...pair(5, 6), ...pair(7, 8),
    ...get(1), ...get(1), 0x28, 2, 16, ...i(40), 0x6c, add, ...set(9),
    0x03, VOID, ...get(1), ...i(24), add, ...set(1), ...half(5, 6, 16), ...half(7, 8, 24), addF, ...get(1), ...loadF(32), mulF, ...get(10), addF, ...set(10), ...get(1), ...i(16), add, ...tee(1), ...get(9), 0x49, 0x0d, 0, END,
    ...get(10),
  ];
  const text = (t: string) => [t.length, ...[...t].map((c) => c.charCodeAt(0))], section = (id: number, body: number[]) => [id, ...u(body.length), ...body], list = (all: number[][]) => [...u(all.length), ...all.flat()], type = (of: number[], to: number[]) => [0x60, of.length, ...of, to.length, ...to], body = (locals: number[][], code: number[]) => { const all = [...list(locals), ...code, END]; return [...u(all.length), ...all]; };
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, list([type([I64], [I64]), type([], [I64]), type([I32, F64, F64, F64], [F64]), type([F64], [F64]), type([F64, F64, F64], [F64]), type([F64, F64, F64], [F64]), type([I64, I64, I32], []), type([I64, I32, F64, F64, F64], [F64])])),
    ...section(3, [8, 0, 1, 2, 3, 4, 5, 6, 7]), ...section(5, [1, 0, 1]), ...section(6, list([[I64, 1, ...l(0n), END], [I64, 1, ...l(0n), END]])),
    ...section(7, list([[...text('memory'), 2, 0], [...text('value'), 0, 7]])),
    ...section(10, list([body([], mix), body([[2, I64]], next), body([], dot), body([], smooth), body([], lerp), body([[6, I32], [2, I64], [3, F64], [4, I32]], perlin), body([], named), body([[4, I64], [1, I32], [1, F64]], value)]))]);
}
export interface Climate { /** Where it begins in the memory. */ at: number; scale: number; /** How far the value may be from that of the game when places are not moved. */ off: number; /** The noise by which they are moved. */ moved?: number }
export class Gates {
  private readonly value?: (seed: bigint, record: number, x: number, z: number, y: number) => number;
  private readonly climates = new Map<string, Climate | undefined>();
  private memory?: DataView;
  private end = RECORDS;
  constructor(private readonly w: SeedWorld) {
    try {
      const { value, memory } = new WebAssembly.Instance(new WebAssembly.Module(moduleOf() as BufferSource)).exports as unknown as { value: Gates['value']; memory: WebAssembly.Memory };
      this.memory = new DataView(memory.buffer);
      GRADIENT.forEach((g, n) => this.memory!.setFloat64(GRADS + n * 8, g, true));
      this.value = value;
    } catch { /* Then the biomes tell alone. */ }
  }
  /** A value of the climate, when it is a noise that is only moved by another one, as in the worlds of the game. */
  of(name: string): Climate | undefined {
    if (!this.climates.has(name)) this.climates.set(name, this.value && this.read(name));
    return this.climates.get(name);
  }
  private readonly records = new Map<string, { at: number; octaves: { frequency: number; amplitude: number }[]; factor: number } | undefined>();
  private noise(id: string) {
    if (this.records.has(id)) return this.records.get(id);
    const json = this.w.noises[id], noise = json && read(json, this.w.version), octaves = noise ? octavesOf(noise).filter((o) => o.amplitude) : [], factor = noise ? factorOf(noise) : 0, m = this.memory!, at = this.end, put = (to: number, t: string) => { const [a, b] = md5(t); m.setBigUint64(to, a, true); m.setBigUint64(to + 8, b, true); };
    if (!octaves.length || at + 24 + octaves.length * 40 > 60000) { this.records.set(id, undefined); return undefined; }
    put(at, id);
    m.setUint32(at + 16, octaves.length, true);
    octaves.forEach((o, i) => { const to = at + 24 + i * 40; put(to, 'octave_' + o.index); m.setFloat64(to + 16, o.frequency, true); m.setFloat64(to + 24, o.frequency * 1.0181268882175227, true); m.setFloat64(to + 32, o.amplitude * factor, true); });
    this.end = at + 24 + octaves.length * 40;
    const out = { at, octaves, factor };
    this.records.set(id, out);
    return out;
  }
  /** What a function is that is only kept or named by others. */
  private bare(v: Val | undefined): Val | undefined { for (let n = 0; n < 8; n++) { if (typeof v === 'string') v = this.w.functions[full(v)]; else if (isObj(v) && /(^|:)(cache|cache_2d|flat_cache|cache_once|interpolated)$/.test(String(v.type))) v = (v.input ?? v.argument) as Val; else break; } return v; }
  private read(name: string): Climate | undefined {
    const v = this.bare(this.w.router[name]);
    if (!isObj(v) || !/(^|:)(shifted_)?noise$/.test(String(v.type)) || num(v.y_scale) !== 0 || typeof v.noise !== 'string' || (v.shift_y ?? 0) !== 0) return undefined;
    const by = [v.shift_x, v.shift_z].map((x) => (x === undefined || x === 0 ? undefined : this.bare(x))), kinds = by.map((x) => (isObj(x) ? String(x.type).replace(/^minecraft:/, '') : '')), from = isObj(by[0]) ? by[0].noise ?? by[0].argument : undefined, is = this.noise(full(v.noise));
    if (!is) return undefined;
    if (!by[0] && !by[1]) return { at: is.at, scale: num(v.xz_scale) ?? 1, off: 1e-6 };
    if (kinds[0] !== 'shift_a' || kinds[1] !== 'shift_b' || typeof from !== 'string' || (isObj(by[1]) && (by[1].noise ?? by[1].argument) !== from)) return undefined;
    // It is moved by up to 4 times that noise, which is seldom more than 1, and changes by less than twice as much as the place does.
    const moved = this.noise(full(from));
    return moved && { at: is.at, scale: num(v.xz_scale) ?? 1, moved: moved.at, off: is.octaves.reduce((n, o) => n + Math.min(2, o.frequency * 6 * 2) * Math.abs(o.amplitude * is.factor) * 1.5, 0) };
  }
  /** Of a block, but not quite. */
  at(c: Climate, seed: bigint, x: number, z: number): number { return this.value!(seed, c.at, Math.floor(x / 4) * 4 * c.scale, Math.floor(z / 4) * 4 * c.scale, 0); }
  /** How far a place is moved. */
  move(c: Climate, seed: bigint, x: number, z: number): [number, number] { const a = Math.floor(x / 4), b = Math.floor(z / 4); return c.moved === undefined ? [0, 0] : [4 * this.value!(seed, c.moved, a, b, 0), 4 * this.value!(seed, c.moved, b, 0, a)]; }
  /** As the game has it. */
  exact(c: Climate, seed: bigint, x: number, z: number, [dx, dz]: [number, number]): number { return this.value!(seed, c.at, Math.floor(x / 4) * 4 * c.scale + dx, Math.floor(z / 4) * 4 * c.scale + dz, 0); }
}

/** The order in which the values are looked at: those that take the least first. */
const ORDER = ['temperature', 'humidity', 'erosion', 'weirdness', 'continentalness'] as const;
/** Whether one of some biomes may be at a place: one box of the list of the game has to have all values, of which each leaves some of the boxes. */
export class Boxes {
  /** For each value, the ranges of all up to it, without those that are the same. */
  private readonly steps: { climate: Climate; exact: boolean; all: Float64Array[] }[] = [];
  /** Whether it tells anything. */
  readonly some: boolean;
  constructor(private readonly gates: Gates, entries: readonly Entry[], ids: ReadonlySet<string>) {
    const all = entries.filter((e) => ids.has(e.biome) && e.ranges[DEPTH][0] <= 0 && e.ranges[DEPTH][1] >= 0), own: number[] = [];
    // Only for a list like that of the game, which has a biome for every climate.
    if (entries.length >= 1000 && all.length) for (const p of ORDER) {
      const climate = gates.of(FROM[p]), i = PARAMETERS.indexOf(p);
      if (!climate) continue;
      own.push(i);
      const seen = new Map<string, Float64Array>();
      for (const e of all) { const r = own.flatMap((k) => { const [a, b] = e.ranges[k]; return [a <= -1 ? -Infinity : a - 0.0002, b >= 1 ? Infinity : b + 0.0002]; }); seen.set(r.join(), Float64Array.from(r)); }
      this.steps.push({ climate, exact: climate.off > 0.12, all: [...seen.values()] });
    }
    this.some = this.steps.length > 0;
  }
  may(seed: bigint, x: number, z: number): boolean {
    const low: number[] = [], high: number[] = [];
    let moved: [number, number] | undefined;
    next: for (const { climate: c, exact, all } of this.steps) {
      if (exact) moved ??= this.gates.move(c, seed, x, z);
      const v = exact ? this.gates.exact(c, seed, x, z, moved!) : this.gates.at(c, seed, x, z), off = exact ? 1e-6 : c.off, n = low.length;
      low.push(v - off); high.push(v + off);
      box: for (const r of all) { for (let k = n; k >= 0; k--) if (high[k] < r[2 * k] || low[k] > r[2 * k + 1]) continue box; continue next; }
      return false;
    }
    return true;
  }
}
