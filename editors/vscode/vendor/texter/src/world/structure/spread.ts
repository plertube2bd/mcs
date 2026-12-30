/** Where the structures of a set begin, as the game computes it; whether the biome is right is not looked at. Nothing of the page here. */
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { listOf } from '../feature/numbers.ts';
import { Rng, saltSeed, startOf } from './random.ts';

export type Kind = 'random_spread' | 'concentric_rings' | '';
export interface Spread { kind: Kind; spacing: number; separation: number; triangular: boolean; salt: number; frequency: number; method: string; zone?: { set: string; chunks: number }; distance: number; spread: number; count: number }
export interface Spot { x: number; z: number; /** Which of the set it is; its number in the list. */ which: number; /** For rings, which of them. */ ring?: number }
export function read(v: Val | undefined): Spread {
  const o = isObj(v) ? v : {}, n = (k: string, or: number) => num(o[k]) ?? or, z = isObj(o.exclusion_zone) ? o.exclusion_zone : undefined, kind = short(String(o.type ?? ''));
  return { kind: kind === 'random_spread' || kind === 'concentric_rings' ? kind : '', spacing: Math.max(1, Math.round(n('spacing', 1))), separation: Math.max(0, Math.round(n('separation', 0))), triangular: o.spread_type === 'triangular', salt: n('salt', 0), frequency: n('frequency', 1), method: String(o.frequency_reduction_method ?? 'default'), ...(z && typeof z.other_set === 'string' ? { zone: { set: full(z.other_set), chunks: n2(z.chunk_count) } } : {}), distance: Math.max(0, n('distance', 0)), spread: Math.max(0, Math.round(n('spread', 0))), count: Math.max(0, Math.round(n('count', 0))) };
}
const n2 = (v: Val | undefined) => num(v) ?? 0;
/** The chunk of a region in which there may be one. */
export function inRegion(s: Spread, seed: bigint, rx: number, rz: number): [number, number] {
  const r = new Rng(saltSeed(seed, rx, rz, s.salt)), room = s.spacing - s.separation, one = () => (s.triangular ? Math.floor((r.int(room) + r.int(room)) / 2) : r.int(room)), x = one(), z = one();
  return [rx * s.spacing + x, rz * s.spacing + z];
}
/** Whether there can be one around a chunk at all: the last chunks of each region stay empty, so that there is some room between two. */
export function roomFor(s: Spread, x: number, z: number, radius: number): boolean {
  if (s.kind !== 'random_spread') return true;
  const room = s.spacing - s.separation, fits = (v: number) => ((v % s.spacing) + s.spacing) % s.spacing < room;
  if (room <= 0) return false;
  for (let i = -radius; i <= radius; i++) if (fits(x + i)) for (let k = -radius; k <= radius; k++) if (fits(z + k) && Math.hypot(i, k) <= radius + 0.01) return true;
  return false;
}
/** Whether it is one of those that are left where not all are made. */
export function lucky(s: Spread, seed: bigint, x: number, z: number): boolean {
  if (s.frequency >= 1) return true;
  if (s.frequency <= 0) return false;
  switch (s.method) {
    case 'legacy_type_1': { const r = new Rng(L((BigInt(x >> 4) ^ BigInt((z >> 4) << 4)) ^ seed)); r.whole(); return r.int(Math.trunc(1 / s.frequency)) === 0; }
    case 'legacy_type_2': return new Rng(saltSeed(seed, x, z, 10387320)).float() < s.frequency;
    case 'legacy_type_3': return startOf(seed, x, z).double() < s.frequency;
    default: return new Rng(saltSeed(seed, s.salt, x, z)).float() < s.frequency;
  }
}
const L = (n: bigint) => BigInt.asIntN(64, n);
/** Which of a set begins in a chunk: one by chance, by their weights. */
export function whichOf(weights: readonly number[], seed: bigint, x: number, z: number): number {
  if (weights.length < 2) return 0;
  const r = startOf(seed, x, z), sum = weights.reduce((a, b) => a + b, 0);
  let at = r.int(sum);
  for (const [i, w] of weights.entries()) { at -= w; if (at < 0) return i; }
  return 0;
}
/** Those of the rings, from the middle on. */
export function rings(s: Spread, seed: bigint, most = 4096): Spot[] {
  const out: Spot[] = [], r = new Rng(seed);
  if (!s.count || !s.spread) return out;
  let turn = r.double() * Math.PI * 2, spread = s.spread, inRing = 0, ring = 0;
  for (let i = 0; i < Math.min(s.count, most); i++) {
    const far = 4 * s.distance + s.distance * ring * 6 + (r.double() - 0.5) * (s.distance * 2.5);
    out.push({ x: Math.round(Math.cos(turn) * far), z: Math.round(Math.sin(turn) * far), which: 0, ring });
    r.long();
    turn += (Math.PI * 2) / spread;
    if (++inRing === spread) { ring++; inRing = 0; spread += Math.floor((2 * spread) / (ring + 1)); spread = Math.min(spread, s.count - i); turn += r.double() * Math.PI * 2; }
  }
  return out;
}
/** All that begin between two chunks. `other`: another set, near which there are none. */
export function spots(s: Spread, weights: readonly number[], seed: bigint, [x0, z0]: readonly [number, number], [x1, z1]: readonly [number, number], other?: Spread): Spot[] {
  if (s.kind === 'concentric_rings') return rings(s, seed).filter((p) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1).map((p) => ({ ...p, which: whichOf(weights, seed, p.x, p.z) }));
  if (s.kind !== 'random_spread' || s.separation >= s.spacing) return [];
  const out: Spot[] = [];
  for (let i = Math.floor(x0 / s.spacing); i <= Math.floor(x1 / s.spacing); i++) for (let k = Math.floor(z0 / s.spacing); k <= Math.floor(z1 / s.spacing); k++) {
    const [x, z] = inRegion(s, seed, i, k);
    if (x < x0 || x > x1 || z < z0 || z > z1 || !lucky(s, seed, x, z)) continue;
    if (s.zone && other && near(other, seed, x, z, s.zone.chunks)) continue;
    out.push({ x, z, which: whichOf(weights, seed, x, z) });
  }
  return out;
}
const near = (s: Spread, seed: bigint, x: number, z: number, far: number) => spots({ ...s, zone: undefined }, [1], seed, [x - far, z - far], [x + far, z + far]).length > 0;
/** So many are tried on a square kilometre, and on 64 chunks; nothing for rings, which have only so many in a world. */
export function density(s: Spread): { km: number; chunks: number } | undefined { return s.kind === 'random_spread' ? { km: (s.frequency * 1e6) / (s.spacing * 16) ** 2, chunks: (s.frequency * 64) / s.spacing ** 2 } : undefined; }
/** How far the middle and the edges of a ring are from the middle of the world, in chunks. */
export const ringAt = (s: Spread, ring: number): [number, number, number] => { const m = 4 * s.distance + 6 * s.distance * ring; return [m - 1.25 * s.distance, m, m + 1.25 * s.distance]; };
export const entriesOf = (set: Obj) => listOf(set.structures).filter(isObj).map((x) => ({ id: typeof x.structure === 'string' ? full(x.structure) : '', weight: Math.max(0, num(x.weight) ?? 1) }));
