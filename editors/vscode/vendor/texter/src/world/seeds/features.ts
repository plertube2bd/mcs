/**
 * Where features such as patches of pumpkins, dungeons and sulfur springs are tried: at which places of a chunk is told by the seed
 * alone, but whether something can be there is not. Those are left out that are tried so often, or after so much that depends on the
 * ground, that the seed tells next to nothing. Nothing of the page here.
 */
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { listOf } from '../feature/numbers.ts';
import { Random } from '../noise/math.ts';

type Count = number | [low: number, high: number] | { of: [value: number, weight: number][] };
type Step = { chance: number } | { count: Count };
export interface Rare {
  index: number; step: number;
  /** What comes before the place in the chunk: one of so many, or so many times. */
  before: Step[];
  /** The heights it is tried at, and how far it goes up or down from there; its biome counts there and not at the surface. */
  height?: { low: number; high: number; plateau?: number }; scan?: number;
  /** How often it is tried around the middle, and how far to the sides and up and down. `loose`: what the first ones do changes where the next are, so that it may be anywhere there. */
  scatter?: { tries: number; wide: number; high: number; even?: boolean; loose?: boolean };
  /** How far its middle is from where it is put, as with lakes, which begin at a corner and may be anywhere in 16 blocks. */ shift?: number;
  /** So many numbers below 2 are taken by one that cannot be there; nothing for those after which the next are not known. */ quiet?: number;
  /** How many there are for each chunk. */ many: number;
}

/** The features of each step in the order in which the game makes them, which is the same for all biomes of a dimension. */
export function orderOf(biomes: readonly string[][][]): string[][] {
  interface Node { id: string; index: number; step: number; next: Set<Node> }
  const ids = new Map<string, number>(), nodes = new Map<string, Node>(), after = (a: Node, b: Node) => a.step - b.step || a.index - b.index;
  let steps = 0;
  for (const all of biomes) {
    const list: Node[] = [];
    steps = Math.max(steps, all.length);
    all.forEach((l, step) => { for (const id of l) { if (!ids.has(id)) ids.set(id, ids.size); const name = `${step} ${id}`; let n = nodes.get(name); if (!n) nodes.set(name, (n = { id, index: ids.get(id)!, step, next: new Set() })); list.push(n); } });
    list.forEach((n, i) => { if (i + 1 < list.length) n.next.add(list[i + 1]); });
  }
  // From behind: what comes after others is there first.
  const done = new Set<Node>(), open = new Set<Node>(), out: Node[] = [];
  const go = (n: Node) => { if (done.has(n) || open.has(n)) return; open.add(n); for (const m of [...n.next].sort(after)) go(m); open.delete(n); done.add(n); out.push(n); };
  for (const n of [...nodes.values()].sort(after)) go(n);
  out.reverse();
  return Array.from({ length: steps }, (_, step) => out.filter((n) => n.step === step).map((n) => n.id));
}
const kind = (m: Val) => (isObj(m) && typeof m.type === 'string' ? short(m.type) : '');
/** Up to how far an offset goes that is the most likely in the middle; undefined for others. */
const evenly = (v: Val | undefined): number | undefined => (isObj(v) && kind(v) === 'trapezoid' && !num(v.plateau) && num(v.min) === -(num(v.max) ?? NaN) ? num(v.max) : v === 0 ? 0 : undefined);
const countOf = (v: Val | undefined): Count | undefined => {
  if (typeof v === 'number') return v;
  if (!isObj(v)) return undefined;
  const c = isObj(v.value) ? v.value : v, low = num(c.min_inclusive), high = num(c.max_inclusive);
  if (kind(v) === 'constant') return num(v.value);
  if (kind(v) === 'uniform') return low === undefined || high === undefined ? undefined : [low, high];
  if (kind(v) !== 'weighted_list') return undefined;
  const all = listOf(v.distribution).map((e): [number, number] => (isObj(e) ? [num(e.data) ?? NaN, num(e.weight) ?? 1] : [NaN, 1]));
  return all.length && all.every(([n]) => Number.isFinite(n)) ? { of: all } : undefined;
};
/** How likely it is that there are none, one, two … after these steps; nothing when there may be too many. */
function numbersOf(before: Step[]): number[] | undefined {
  let of = [0, 1];
  for (const s of before) {
    const one: number[] = [];
    if ('chance' in s) { one[0] = 1 - 1 / s.chance; one[1] = 1 / s.chance; } else { const c = s.count, all: [number, number][] = typeof c === 'number' ? [[c, 1]] : Array.isArray(c) ? Array.from({ length: Math.max(0, c[1] - c[0] + 1) }, (_, i): [number, number] => [c[0] + i, 1]) : c.of, sum = all.reduce((n, [, w]) => n + w, 0); for (const [n, w] of all) one[n] = (one[n] ?? 0) + w / sum; }
    if ((of.length - 1) * (one.length - 1) > 64) return undefined;
    // So many of them, one after the other.
    const out: number[] = [];
    let many = [1];
    for (let n = 0; n < of.length; n++) { many.forEach((p, k) => { out[k] = (out[k] ?? 0) + p * (of[n] ?? 0); }); const next: number[] = []; many.forEach((p, a) => one.forEach((q, b) => { next[a + b] = (next[a + b] ?? 0) + p * q; })); many = Array.from(next, (x) => x ?? 0); }
    of = Array.from(out, (x) => x ?? 0);
  }
  return of;
}
/** Whether a block is always the same, for which no random numbers are taken. */
const fixed = (v: Val | undefined): boolean => typeof v === 'string' || (isObj(v) && (v.type === undefined || kind(v) === 'simple_state_provider'));
const PATCHES = ['random_patch', 'flower', 'no_bonemeal_flower'];
/** How far the parts of a feature are from its middle, by the offsets written in it. */
function spreadIn(v: Val | undefined): number {
  if (Array.isArray(v)) return Math.max(0, ...v.map(spreadIn));
  if (!isObj(v)) return 0;
  const own = /^(random_)?offset$/.test(kind(v)) ? Math.max(evenly((v.xz_spread ?? v.x) as Val) ?? 0, evenly(v.z as Val) ?? 0) : PATCHES.includes(kind(v)) ? num(isObj(v.config) ? v.config.xz_spread : undefined) ?? 7 : 0;
  return Math.max(own, ...Object.values(v).map((x) => spreadIn(x as Val)));
}
/** What a placed feature is here, when the seed tells enough of where it is. `span`: the lowest and the highest block of the dimension. */
export function rareOf(json: Obj | undefined, shape: (id: string) => Val | undefined, [bottom, top]: readonly [number, number] = [-64, 319]): Omit<Rare, 'index' | 'step'> | undefined {
  const all = listOf(json?.placement).filter(isObj), at = all.findIndex((m) => kind(m) === 'in_square');
  if (at < 0) return undefined;
  const before: Step[] = [];
  for (const m of all.slice(0, at)) { const count = kind(m) === 'count' ? countOf(m.count as Val) : undefined; if (kind(m) === 'rarity_filter') before.push({ chance: num(m.chance) ?? 1 }); else if (count !== undefined) before.push({ count }); else return undefined; }
  const numbers = numbersOf(before);
  if (!numbers) return undefined;
  const v = typeof json!.feature === 'string' ? shape(full(json!.feature)) : json!.feature as Val, c = isObj(v) ? (isObj(v.config) ? v.config : v) : {}, is = kind(v as Val), block = is === 'simple_block' && fixed(c.to_place as Val), y = (a: Val | undefined) => (isObj(a) ? num(a.absolute) ?? (num(a.above_bottom) !== undefined ? bottom + num(a.above_bottom)! : num(a.below_top) !== undefined ? top - num(a.below_top)! : undefined) : undefined);
  // `blind`: after this it is not known which random numbers come next.
  let height: Rare['height'], scan: number | undefined, scatter: Rare['scatter'], blind = false;
  const rest = all.slice(at + 1);
  for (let i = 0; i < rest.length; i++) {
    const m = rest[i], k = kind(m);
    if (k === 'height_range') { const h = isObj(m.height) ? m.height : {}, low = y(h.min_inclusive as Val), high = y(h.max_inclusive as Val); if (low !== undefined && high !== undefined && /^(uniform|trapezoid)$/.test(kind(h))) height = { low, high, ...(kind(h) === 'trapezoid' ? { plateau: num(h.plateau) ?? 0 } : {}) }; else blind = true; } else if (k === 'environment_scan') scan = (num(m.max_steps) ?? 0) * (m.direction_of_search === 'down' ? -1 : 1);
    else if (k === 'count') {
      const next = rest[i + 1], wide = evenly((next?.xz_spread ?? next?.x) as Val), high = evenly((next?.y_spread ?? next?.y) as Val);
      if (typeof m.count === 'number' && next && /^(random_)?offset$/.test(kind(next)) && wide !== undefined && high !== undefined && (next.xz_spread !== undefined || evenly(next.z as Val) === wide)) { if (scatter) return undefined; scatter = { tries: m.count, wide, high, even: true, ...(block && !blind ? {} : { loose: true }) }; i++; } else blind = true;
    } else if (/^(random_)?offset$/.test(k)) { if ((m.xz_spread ?? m.x ?? 0) !== 0 || (m.z ?? 0) !== 0) return undefined; if (typeof (m.y_spread ?? m.y ?? 0) !== 'number') blind = true; }
  }
  if (!scatter && PATCHES.includes(is)) { const inner = isObj(c.feature) ? c.feature : {}, one = isObj(inner.feature) ? inner.feature : undefined, to = one && isObj(one.config) ? one.config.to_place : undefined; scatter = { tries: num(c.tries) ?? 128, wide: num(c.xz_spread) ?? 7, high: num(c.y_spread) ?? 3, ...(!blind && one && kind(one) === 'simple_block' && fixed(to as Val) ? {} : { loose: true }) }; }
  // Some have their parts around the middle by themselves.
  const wide = scatter || is === 'root_system' ? 0 : is === 'seagrass' || is === 'sea_pickle' ? 7 : is === 'scattered_ore' ? Math.max(0, Math.min(7, (num(c.size) ?? 1) - 1)) : spreadIn(v as Val);
  if (wide) scatter = { tries: 1, wide, high: 0, loose: true };
  const quiet = blind || scatter ? undefined : is === 'monster_room' ? 2 : is === 'root_system' || is === 'spring_feature' || block ? 0 : undefined;
  // How likely one is at any one place: from a third on it tells nothing.
  const many = numbers.reduce((n, p, k) => n + p * k, 0), some = 1 - numbers[0], room = scatter ? (scatter.loose ? (2 * scatter.wide + 1) ** 2 : Math.min(scatter.tries, (2 * scatter.wide + 1) ** 2)) : 1, part = quiet !== undefined ? many / 256 : (some * room) / 256 + (some - (numbers[1] ?? 0));
  if (!(many > 0) || part > 0.35) return undefined;
  return { before, many, ...(height ? { height } : {}), ...(scan ? { scan } : {}), ...(scatter ? { scatter } : {}), ...(is === 'lake' ? { shift: 8, scatter: { tries: 1, wide: 7, high: 0, loose: true } } : is === 'geode' ? { shift: 5 } : {}), ...(quiet !== undefined ? { quiet } : {}) };
}

/** The random numbers of the game for what grows: those of the noises, read as those of Java. */
class Dice {
  private readonly r: Random;
  constructor(seed: bigint) { this.r = Random.of(seed); }
  int(n: number): number { if ((n & (n - 1)) === 0) return Math.floor((n * this.r.bits(31)) / 2 ** 31); for (;;) { const a = this.r.bits(31), b = a % n; if (a - b + (n - 1) < 2 ** 31) return b; } }
  float(): number { return this.r.bits(24) * 2 ** -24; }
  long(): bigint { const a = BigInt(this.r.bits(32) | 0), b = BigInt(this.r.bits(32) | 0); return BigInt.asIntN(64, (a << 32n) + b); }
}
/** What a seed has for all chunks. */
export class Growth {
  private readonly a: bigint;
  private readonly b: bigint;
  constructor(private readonly seed: bigint) { const r = new Dice(seed); this.a = r.long() | 1n; this.b = r.long() | 1n; }
  /** Where a chunk has a feature. */
  in(f: Rare, x: number, z: number): Try[] {
    const r = new Dice(BigInt.asIntN(64, (BigInt.asIntN(64, BigInt(x * 16) * this.a + BigInt(z * 16) * this.b) ^ this.seed) + BigInt(f.index + 10000 * f.step))), out: Try[] = [], { height: h, scatter: s } = f, shift = f.shift ?? 0;
    const between = (a: number, b: number) => (b <= a ? a : a + r.int(b - a + 1));
    /** Whether the random numbers that come next are known. */
    let sure = true;
    const go = (i: number): void => {
      if (!sure) { out.push({ x: x * 16 + 8, z: z * 16 + 8, wide: 8, maybe: true, blocks: [] }); return; }
      const b = f.before[i];
      if (b && 'chance' in b) { if (r.float() < Math.fround(1 / b.chance)) go(i + 1); return; }
      if (b) {
        const c = b.count;
        let n = 0;
        if (typeof c === 'number') n = c; else if (Array.isArray(c)) n = between(c[0], c[1]); else { let at = r.int(c.of.reduce((a, [, w]) => a + w, 0)); for (const [v, w] of c.of) { at -= w; if (at < 0) { n = v; break; } } }
        for (let k = 0; k < n && !out.at(-1)?.maybe; k++) go(i + 1);
        return;
      }
      const px = r.int(16) + x * 16, pz = r.int(16) + z * 16;
      let y: number | undefined;
      if (h) { if (h.plateau === undefined || h.plateau >= h.high - h.low) y = between(h.low, h.high); else { const side = Math.floor((h.high - h.low - h.plateau) / 2); y = h.low + between(0, h.high - h.low - side) + between(0, side); } }
      const blocks: [number, number][] = [];
      if (!s) blocks.push([px + shift, pz + shift]); else if (!s.loose) {
        // Either from the least on, or one less another: as likely, but other numbers.
        const off = (far: number) => (far === 0 && s.even ? 0 : s.even ? -far + r.int(far + 1) + r.int(far + 1) : r.int(far + 1) - r.int(far + 1));
        for (let n = Math.min(256, s.tries); n; n--) { const a = off(s.wide); off(s.high); blocks.push([px + a, pz + off(s.wide)]); }
      }
      out.push({ x: px, z: pz, blocks, ...(s?.loose ? { wide: s.wide, ...(shift ? { shift } : {}) } : {}), ...(y === undefined ? {} : { ys: Array.from({ length: Math.ceil(Math.abs(f.scan ?? 0) / 4) + 1 }, (_, i) => y! + Math.sign(f.scan ?? 0) * Math.min(i * 4, Math.abs(f.scan ?? 0))) }) });
      if (f.quiet === undefined) sure = false; else for (let n = f.quiet; n; n--) r.int(2);
    };
    go(0);
    return out;
  }
}
/** One that is tried: the block whose biome counts, with the heights it may be at, and the places of it. `wide`: it may be anywhere so far around; `maybe`: whether it is there at all is not known. */
export interface Try { x: number; z: number; ys?: number[]; blocks: [number, number][]; wide?: number; /** How far the middle of that is from here. */ shift?: number; maybe?: boolean }
export const reachOf = (f: Rare) => Math.max((f.scatter?.wide ?? 0) + (f.shift ?? 0), f.quiet === undefined && f.before.some((b) => 'count' in b) ? 8 : 0);

/** How likely a chunk's own features are at such a place, for each of the 256 blocks their middle may be at. */
function hitOf(f: Rare, cx: number, cz: number, at: { x: number; z: number; radius: number }): number {
  const s = f.scatter, shift = f.shift ?? 0, far = at.radius + 0.01, dx = cx * 16 - at.x, dz = cz * 16 - at.z;
  // Of a wide circle a chunk is in it or not.
  if (at.radius > 64) return Math.hypot(dx + 8, dz + 8) <= at.radius ? 1 : 0;
  const w = s?.wide ?? 0, share = (k: number) => (w + 1 - Math.abs(k)) / (w + 1) ** 2;
  let sum = 0;
  for (let i = 0; i < 16; i++) for (let k = 0; k < 16; k++) {
    const x = dx + i, z = dz + k;
    if (!s) { if (Math.hypot(x + shift, z + shift) <= far) sum++; } else if (s.loose) { if (Math.hypot(Math.max(0, Math.abs(x + shift) - w), Math.max(0, Math.abs(z + shift) - w)) <= far) sum++; } else if (Math.hypot(Math.max(0, Math.abs(x) - w), Math.max(0, Math.abs(z) - w)) <= far) {
      let q = 0;
      for (let a = -w; a <= w; a++) for (let b = -w; b <= w; b++) if (Math.hypot(x + a, z + b) <= far) q += share(a) * share(b);
      sum += 1 - (1 - q) ** s.tries;
    }
  }
  return sum / 256;
}
/** What part of all seeds tries a feature within a radius of a place, whatever the biome is; and the chunks it may be from. */
export function shareOf(f: Rare, at: { x: number; z: number; radius: number }): { part: number; chunks: string[] } {
  const far = at.radius + reachOf(f), numbers = numbersOf(f.before) ?? [0, 1], chunks: string[] = [];
  let none = 1;
  for (let x = Math.floor((at.x - far) / 16); x <= Math.floor((at.x + far) / 16); x++) for (let z = Math.floor((at.z - far) / 16); z <= Math.floor((at.z + far) / 16); z++) {
    const hit = hitOf(f, x, z, at), near = Math.hypot(Math.max(0, x * 16 - at.x, at.x - x * 16 - 16), Math.max(0, z * 16 - at.z, at.z - z * 16 - 16)) <= at.radius;
    // After the first one the others may be anywhere in the chunk, unless it is known how they go on.
    const own = numbers.reduce((n, p, k) => n + p * (k === 0 ? 0 : f.quiet !== undefined ? 1 - (1 - hit) ** k : k === 1 || !near ? hit : 1), 0);
    if (own > 0) { chunks.push(`${x} ${z}`); none *= 1 - own; }
  }
  return { part: 1 - none, chunks };
}
