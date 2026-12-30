/** Caves and canyons as the game carves them: the same blocks for a seed. Nothing of the page here. */
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { compareVersions } from '../../item/core/data.ts';
import { Rng } from '../structure/random.ts';
import { anchorOf, typeOf, weights, type Span } from '../feature/numbers.ts';

const f32 = Math.fround, PI = f32(Math.PI), HALF = f32(Math.PI / 2), TURN = f32(Math.PI * 2), TABLE = Float32Array.from({ length: 65536 }, (_, i) => (i % 16384 ? Math.sin(i / 10430.378350470453) : [0, 1, 0, -1][i / 16384]));
/** The sine that the game reads from a table, in the way of the version. */
let exact = true;
const spot = (v: number) => ((Math.floor(v) % 65536) + 65536) % 65536;
const sin = (v: number) => (!exact ? TABLE[Math.trunc(f32(v * f32(10430.378))) & 65535] : v < 0 ? -TABLE[spot(-v * 10430.378350470453 + 0.5)] : TABLE[spot(v * 10430.378350470453 + 0.5)]);
const cos = (v: number) => (!exact ? TABLE[Math.trunc(f32(f32(v * f32(10430.378)) + 16384)) & 65535] : TABLE[spot(Math.abs(v) * 10430.378350470453 + 16384.5)]);

/** With those that are spread as a bell. */
class Dice extends Rng {
  /** The second of two numbers of a bell. The game keeps it also when it takes another seed. */
  spare?: number;
  normal(): number {
    if (this.spare !== undefined) { const v = this.spare; this.spare = undefined; return v; }
    for (;;) { const a = 2 * this.double() - 1, b = 2 * this.double() - 1, s = a * a + b * b; if (s >= 1 || s === 0) continue; const k = Math.sqrt((-2 * Math.log(s)) / s); this.spare = b * k; return a * k; }
  }
  /** Both ends are in it. */
  within(a: number, b: number): number { return this.int(b - a + 1) + a; }
}
const one = (v: Val | undefined, r: Dice): Val | undefined => { const all = weights(v), sum = all.reduce((n, x) => n + x.weight, 0); if (!sum) return undefined; let at = r.int(sum); for (const x of all) if ((at -= x.weight) < 0) return x.data; return undefined; };
function intOf(v: Val | undefined, r: Dice): number {
  if (typeof v === 'number') return v;
  if (!isObj(v)) return 0;
  const a = num(v.min_inclusive) ?? num(v.min) ?? 0, b = num(v.max_inclusive) ?? num(v.max) ?? 0;
  switch (typeOf(v)) {
    case 'constant': return num(v.value) ?? 0;
    case 'uniform': return r.within(a, b);
    case 'biased_to_bottom': return a + r.int(r.int(b - a + 1) + 1);
    case 'very_biased_to_bottom': return a + r.int(r.int(r.int(b - a + 1) + 1) + 1);
    case 'clamped': return Math.max(a, Math.min(b, intOf(v.source, r)));
    case 'clamped_normal': return Math.trunc(Math.max(a, Math.min(b, f32((num(v.mean) ?? 0) + f32(f32(r.normal()) * (num(v.deviation) ?? 0))))));
    case 'trapezoid': return spread(a, b, num(v.plateau) ?? 0, r, true);
    case 'weighted_list': return intOf(one(v.distribution, r), r);
    default: return 0;
  }
}
function spread(a: number, b: number, plateau: number, r: Dice, even = false): number {
  if (even && !plateau && a === -b) return r.int(b + 1) - r.int(b + 1);
  const span = b - a;
  if (even ? plateau === span : plateau >= span) return r.within(a, b);
  const low = Math.trunc((span - plateau) / 2);
  return a + r.within(0, span - low) + r.within(0, low);
}
function floatOf(v: Val | undefined, r: Dice, or = 0): number {
  if (typeof v === 'number') return f32(v);
  if (!isObj(v)) return or;
  const n = (k: string) => f32(num(v[k]) ?? 0);
  switch (typeOf(v)) {
    case 'constant': return n('value');
    case 'uniform': return f32(f32(r.float() * f32(n('max_exclusive') - n('min_inclusive'))) + n('min_inclusive'));
    case 'clamped_normal': return Math.max(n('min'), Math.min(n('max'), f32(n('mean') + f32(f32(r.normal()) * n('deviation')))));
    case 'trapezoid': { const span = f32(n('max') - n('min')), low = f32(f32(span - n('plateau')) / 2), high = f32(span - low); return f32(f32(n('min') + f32(r.float() * high)) + f32(r.float() * low)); }
    default: return or;
  }
}
function heightOf(v: Val | undefined, r: Dice, world: Span): number {
  if (!isObj(v)) return 0;
  const kind = typeOf(v);
  if (!kind) return anchorOf(v, world) ?? 0;
  if (kind === 'constant') return anchorOf(v.value, world) ?? 0;
  if (kind === 'weighted_list') return heightOf(one(v.distribution, r), r, world);
  const a = anchorOf(v.min_inclusive, world) ?? 0, b = anchorOf(v.max_inclusive, world) ?? 0, inner = num(v.inner) ?? 1, between = (p: number, q: number) => (p >= q ? p : r.within(p, q));
  if (kind === 'uniform') return a > b ? a : r.within(a, b);
  if (kind === 'trapezoid') return a > b ? a : spread(a, b, num(v.plateau) ?? 0, r);
  if (b - a - inner + 1 <= 0) return a;
  if (kind === 'biased_to_bottom') return r.int(r.int(b - a - inner + 1) + inner) + a;
  if (kind === 'very_biased_to_bottom') { const x = between(a + inner, b), y = between(a, x - 1); return between(a, y - 1 + inner); }
  return a;
}

/** What a file says, in the form that all versions have here. */
export interface Plan { kind: 'cave' | 'canyon'; probability: number; json: Obj; /** Below it the holes were filled with lava, before 26.3. */ lava?: number }
const BIASED = (most: number): Obj => ({ type: 'minecraft:very_biased_to_bottom', min_inclusive: 0, max_inclusive: most }), WIDE = (max: number, plateau: number): Obj => ({ type: 'minecraft:trapezoid', min: 0, max, plateau });
/** Before 26.3 the values were in `config`, and some were in the game. */
export const isFlat = (version: string) => compareVersions(version, '26.3') >= 0;
export function planOf(json: Obj, version: string, world: Span): Plan | undefined {
  const type = typeOf(json), flat = isFlat(version), c = flat ? json : isObj(json.config) ? json.config : {}, probability = f32(num(c.probability) ?? 0);
  if (type !== 'cave' && type !== 'canyon' && !(type === 'nether_cave' && !flat)) return undefined;
  const kind = type === 'canyon' ? 'canyon' : 'cave', nether = type === 'nether_cave', lava = flat ? undefined : nether ? world.bottom + 32 : anchorOf(c.lava_level, world), more = lava === undefined ? {} : { lava };
  if (flat) return { kind, probability, json: c };
  if (kind === 'canyon') return { kind, probability, json: { ...c, shape: { ...(isObj(c.shape) ? c.shape : {}), y_scale: c.yScale } } as Obj, ...more };
  return { kind, probability, json: { ...c, room_vertical_radius_multiplier: c.yScale, ...(nether ? { count: BIASED(9), thickness: WIDE(6, 2), start_vertical_radius_multiplier: 5 } : { count: BIASED(14), thickness: WIDE(3, 1), weird_thickness_bias: true }) } as Obj, ...more };
}

/** One hole of a tunnel: where it is, how wide and how high, and which one of so many it is. */
export interface Hole { x: number; y: number; z: number; wide: number; high: number; i: number }
/** A tunnel, or a room, which has one hole; `split`: where it goes on as two others. */
export interface Tunnel { of: number; size: number; holes: Hole[]; room?: boolean; split?: { at: number; to: Tunnel[] } }
/** What begins in a chunk. `least`: how high the floor is within a hole, from -1 to 1; `widths`: of a canyon, by the height. */
export interface Start { x: number; z: number; caves: { least: number; tunnels: Tunnel[] }[]; widths?: Float32Array }
const RANGE = 112, MOST = 400000;

/** All that a carver does in a world. `index`: which of the carvers of its biome it is, by which the game changes the seed. */
export class Carver {
  readonly plan?: Plan;
  readonly low: number;
  readonly high: number;
  private readonly starts = new Map<string, Start | null>();
  private readonly masks = new Map<string, Uint8Array | null>();
  private last?: { x: number; z: number; mask: Uint8Array | null };
  private readonly fine: boolean;
  /** With numbers of a bell the game makes what begins in a chunk otherwise for each chunk that it comes to. */
  readonly torn: boolean;
  constructor(json: Obj, version: string, readonly seed: bigint, readonly index: number, readonly world: Span) {
    this.plan = planOf(json, version, world);
    this.fine = isFlat(version);
    const own = this.plan?.json, shape = isObj(own?.shape) ? { ...own.shape, horizontal_radius_factor: 0 } : 0;
    this.torn = JSON.stringify({ ...own, shape }).includes('clamped_normal');
    this.low = world.bottom + 1; this.high = world.top - 8;
  }
  /** What begins in a chunk, if anything does. */
  start(x: number, z: number): Start | null {
    const key = `${x} ${z}`, known = this.starts.get(key);
    if (known !== undefined) return known;
    const is = this.make(x, z, {});
    if (this.starts.size > 200000) this.starts.clear();
    this.starts.set(key, is);
    return is;
  }
  private make(x: number, z: number, kept: { spare?: number }): Start | null {
    const { plan } = this, r = new Dice(this.seed + BigInt(this.index)), a = r.long(), b = r.long();
    r.spare = kept.spare;
    r.seed(BigInt.asIntN(64, BigInt.asIntN(64, BigInt(x) * a) ^ BigInt.asIntN(64, BigInt(z) * b) ^ BigInt.asIntN(64, this.seed + BigInt(this.index))));
    exact = this.fine;
    const is = plan && r.float() <= plan.probability ? (plan.kind === 'cave' ? this.caves(r, x, z, plan.json) : this.canyon(r, x, z, plan.json)) : null;
    kept.spare = r.spare;
    return is;
  }
  private caves(r: Dice, cx: number, cz: number, c: Obj): Start {
    const out: Start = { x: cx, z: cz, caves: [] };
    let left = MOST;
    for (let n = intOf(c.count, r); n > 0 && left > 0; n--) {
      const x = cx * 16 + r.int(16), y = heightOf(c.y, r, this.world), z = cz * 16 + r.int(16), wide = floatOf(c.horizontal_radius_multiplier, r), high = floatOf(c.vertical_radius_multiplier, r), first = floatOf(c.start_vertical_radius_multiplier, r, 1), least = floatOf(c.floor_level, r), tunnels: Tunnel[] = [];
      let many = 1;
      if (!r.int(4)) { const flat = floatOf(c.room_vertical_radius_multiplier, r), size = f32(1 + f32(r.float() * 6)), w = 1.5 + f32(sin(Math.PI / 2) * size); tunnels.push({ of: 1, size, room: true, holes: [{ x: x + 1, y, z, wide: w, high: w * flat, i: 0 }] }); many += r.int(4); }
      for (let i = 0; i < many; i++) {
        const yaw = f32(r.float() * TURN), pitch = f32(f32(r.float() - 0.5) / 4);
        let size = floatOf(c.thickness, r);
        if (c.weird_thickness_bias === true && !r.int(10)) size = f32(size * f32(f32(f32(r.float() * r.float()) * 3) + 1));
        const of = RANGE - r.int(RANGE / 4);
        tunnels.push(this.tunnel(r.long(), x, y, z, wide, high, size, yaw, pitch, 0, of, first));
        left -= RANGE;
      }
      out.caves.push({ least, tunnels });
    }
    return out;
  }
  private tunnel(seed: bigint, x: number, y: number, z: number, wide: number, high: number, size: number, yaw: number, pitch: number, from: number, of: number, first: number): Tunnel {
    const r = new Dice(seed), at = r.int(Math.trunc(of / 2)) + Math.trunc(of / 4), steep = !r.int(6), out: Tunnel = { of, size, holes: [] };
    let dy = 0, dp = 0;
    for (let i = from; i < of; i++) {
      const w = 1.5 + f32(sin(f32(f32(PI * i) / of)) * size), h = w * first, flat = cos(pitch);
      x += f32(cos(yaw) * flat); y += sin(pitch); z += f32(sin(yaw) * flat);
      pitch = f32(pitch * (steep ? f32(0.92) : f32(0.7))); pitch = f32(pitch + f32(dp * f32(0.1))); yaw = f32(yaw + f32(dy * f32(0.1)));
      dp = f32(dp * f32(0.9)); dy = f32(dy * 0.75);
      dp = f32(dp + f32(f32(f32(r.float() - r.float()) * r.float()) * 2)); dy = f32(dy + f32(f32(f32(r.float() - r.float()) * r.float()) * 4));
      if (i === at && size > 1) {
        const next = (turn: number) => { const s = r.long(), t = f32(f32(r.float() * 0.5) + 0.5); return this.tunnel(s, x, y, z, wide, high, t, f32(yaw + turn), f32(pitch / 3), i, of, 1); };
        const a = next(-HALF);
        out.split = { at: i, to: [a, next(HALF)] };
        return out;
      }
      if (r.int(4)) out.holes.push({ x, y, z, wide: w * wide, high: h * high, i });
    }
    return out;
  }
  private canyon(first: Dice, cx: number, cz: number, c: Obj): Start {
    const s = isObj(c.shape) ? c.shape : {}, x0 = cx * 16 + first.int(16), y0 = heightOf(c.y, first, this.world), z0 = cz * 16 + first.int(16);
    let yaw = f32(first.float() * TURN), pitch = floatOf(c.vertical_rotation, first);
    const scale = floatOf(s.y_scale, first), size = floatOf(s.thickness, first), of = Math.trunc(f32(RANGE * floatOf(s.distance_factor, first))), r = new Dice(first.long()), H = this.world.top - this.world.bottom, widths = new Float32Array(H), smooth = Math.max(1, num(s.width_smoothness) ?? 1), usual = f32(num(s.vertical_radius_default_factor) ?? 0), middle = f32(num(s.vertical_radius_center_factor) ?? 0), out: Tunnel = { of, size, holes: [] };
    let x = x0, y = y0, z = z0, dy = 0, dp = 0;
    for (let i = 0, w = 1; i < H; i++) { if (!i || !r.int(smooth)) w = f32(1 + f32(r.float() * r.float())); widths[i] = f32(w * w); }
    for (let i = 0; i < of; i++) {
      let w = 1.5 + f32(sin(f32(f32(i * PI) / of)) * size), h = w * scale;
      w *= floatOf(s.horizontal_radius_factor, r);
      const mid = f32(1 - f32(Math.abs(f32(0.5 - f32(i / of))) * 2)); h = f32(usual + f32(middle * mid)) * h * f32(f32(r.float() * 0.25) + 0.75);
      const flat = cos(pitch), up = sin(pitch);
      x += f32(cos(yaw) * flat); y += up; z += f32(sin(yaw) * flat);
      pitch = f32(pitch * f32(0.7)); pitch = f32(pitch + f32(dp * f32(0.05))); yaw = f32(yaw + f32(dy * f32(0.05)));
      dp = f32(dp * f32(0.8)); dy = f32(dy * 0.5);
      dp = f32(dp + f32(f32(f32(r.float() - r.float()) * r.float()) * 2)); dy = f32(dy + f32(f32(f32(r.float() - r.float()) * r.float()) * 4));
      if (r.int(4)) out.holes.push({ x, y, z, wide: w, high: h, i });
    }
    return { x: cx, z: cz, caves: [{ least: 0, tunnels: [out] }], widths };
  }

  /** The blocks of a chunk that are gone, from the bottom of the world column by column; null if there are none. `only`: of one start. */
  chunk(cx: number, cz: number, only?: Start): Uint8Array | null {
    const key = `${cx} ${cz}`, known = only ? undefined : this.masks.get(key);
    if (known !== undefined) return known;
    const { bottom, top } = this.world, H = top - bottom, midX = cx * 16 + 8, midZ = cz * 16 + 8, x0 = cx * 16, z0 = cz * 16;
    let out: Uint8Array | null = null;
    const dig = (h: Hole, least: number, widths?: Float32Array) => {
      const far = 16 + h.wide * 2;
      if (Math.abs(h.x - midX) > far || Math.abs(h.z - midZ) > far) return;
      const xa = Math.max(Math.floor(h.x - h.wide) - x0 - 1, 0), xb = Math.min(Math.floor(h.x + h.wide) - x0, 15), ya = Math.max(Math.floor(h.y - h.high) - 1, this.low), yb = Math.min(Math.floor(h.y + h.high) + 1, this.high), za = Math.max(Math.floor(h.z - h.wide) - z0 - 1, 0), zb = Math.min(Math.floor(h.z + h.wide) - z0, 15);
      for (let x = xa; x <= xb; x++) {
        const a = (x0 + x + 0.5 - h.x) / h.wide;
        for (let z = za; z <= zb; z++) {
          const b = (z0 + z + 0.5 - h.z) / h.wide, side = a * a + b * b;
          if (side >= 1) continue;
          for (let y = yb; y > ya; y--) {
            const c = (y - 0.5 - h.y) / h.high;
            if (widths ? side * widths[y - bottom - 1] + (c * c) / 6 >= 1 : c <= least || side + c * c >= 1) continue;
            (out ??= new Uint8Array(256 * H))[(x * 16 + z) * H + y - bottom] = 1;
          }
        }
      }
    };
    /** As the game does, one leaves a tunnel as soon as what is left of it cannot come here. */
    const go = (t: Tunnel, least: number, widths?: Float32Array) => {
      if (t.room) { dig(t.holes[0], least); return; }
      for (const h of t.holes) { const a = h.x - midX, b = h.z - midZ, more = t.of - h.i, reach = f32(f32(t.size + 2) + 16); if (a * a + b * b - more * more > reach * reach) return; dig(h, least, widths); }
      for (const s of t.split?.to ?? []) go(s, least, widths);
    };
    for (const s of only ? [only] : this.near(cx, cz)) for (const c of s.caves) for (const t of c.tunnels) go(t, c.least, s.widths);
    if (only) return out;
    if (this.masks.size > 1500) { let n = 500; for (const k of this.masks.keys()) { if (!n--) break; this.masks.delete(k); } }
    this.masks.set(key, out);
    return out;
  }
  /** What begins so near that it may come to a chunk. */
  *near(cx: number, cz: number): Generator<Start> { if (!this.plan) return; const kept = {}; for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) { const s = this.torn ? this.make(cx + a, cz + b, kept) : this.start(cx + a, cz + b); if (s) yield s; } }
  /** Whether a chunk was looked at already. */
  known(cx: number, cz: number): boolean { return this.masks.has(`${cx} ${cz}`); }
  /** Whether a block is gone. */
  has(x: number, y: number, z: number): boolean {
    const { bottom, top } = this.world, cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    if (y < bottom || y >= top) return false;
    if (this.last?.x !== cx || this.last.z !== cz) this.last = { x: cx, z: cz, mask: this.chunk(cx, cz) };
    return !!this.last.mask?.[((x - cx * 16) * 16 + z - cz * 16) * (top - bottom) + y - bottom];
  }
  /** The `skip`th start from a chunk on, the nearest first; it has something to be seen. */
  find(cx: number, cz: number, skip = 0, far = 80): Start | undefined {
    if (!this.plan?.probability) return undefined;
    for (let d = 0; d <= far; d++) for (let a = -d; a <= d; a++) for (let b = -d; b <= d; b += Math.abs(a) === d ? 1 : Math.max(1, 2 * d)) { const s = this.start(cx + a, cz + b); if (s?.caves.some((c) => c.tunnels.some((t) => t.holes.length)) && skip-- <= 0) return s; }
    return undefined;
  }
}
/** All holes of a start, for what is shown of its way. */
export function* tunnelsOf(s: Start): Generator<Tunnel> { const go = function* (t: Tunnel): Generator<Tunnel> { yield t; for (const x of t.split?.to ?? []) yield* go(x); }; for (const c of s.caves) for (const t of c.tunnels) yield* go(t); }

/** How large the holes of a plan get at their widest: many of them, by chance. `room`: one at the beginning of tunnels. */
export interface Size { wide: number; high: number; least: number }
export function sizesOf(plan: Plan, world: Span, many = 400): { tunnels: Size[]; rooms: Size[] } {
  const r = new Dice(7), c = plan.json, s = isObj(c.shape) ? c.shape : {}, tunnels: Size[] = [], rooms: Size[] = [];
  for (let i = 0; i < many; i++) {
    if (plan.kind === 'canyon') { const w = 1.5 + floatOf(s.thickness, r); tunnels.push({ wide: w * floatOf(s.horizontal_radius_factor, r), high: w * floatOf(s.y_scale, r) * ((num(s.vertical_radius_default_factor) ?? 0) + (num(s.vertical_radius_center_factor) ?? 0)) * (0.75 + r.float() * 0.25), least: 0 }); continue; }
    let w = floatOf(c.thickness, r);
    if (c.weird_thickness_bias === true && !r.int(10)) w *= r.float() * r.float() * 3 + 1;
    const least = floatOf(c.floor_level, r), room = 2.5 + r.float() * 6;
    tunnels.push({ wide: (1.5 + w) * floatOf(c.horizontal_radius_multiplier, r), high: (1.5 + w) * floatOf(c.vertical_radius_multiplier, r), least });
    rooms.push({ wide: room, high: room * floatOf(c.room_vertical_radius_multiplier, r), least });
  }
  return { tunnels, rooms };
}
