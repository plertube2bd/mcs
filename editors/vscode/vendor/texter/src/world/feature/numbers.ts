/** The numbers that features and placements take by chance: one of them, or how likely each is. Nothing of the page here. */
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { short } from '../../item/core/data.ts';

/** Random numbers that begin at a seed. */
export class Dice {
  private s: number;
  constructor(seed: number) { this.s = (Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) ^ 0x2545f491) >>> 0; for (let i = 0; i < 3; i++) this.float(); }
  float(): number { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }
  /** From 0 to one less than `n`. */
  int(n: number): number { return n > 0 ? Math.floor(this.float() * n) : 0; }
  /** Both ends are in it. */
  between(a: number, b: number): number { return a >= b ? a : a + this.int(b - a + 1); }
  bool(): boolean { return this.float() < 0.5; }
  normal(mean: number, deviation: number): number { return mean + deviation * Math.sqrt(-2 * Math.log(1 - this.float())) * Math.cos(2 * Math.PI * this.float()); }
}
/** The number of a seed that may also be a text. */
export const seedOf = (text: string) => { const n = Number(text); if (text.trim() && Number.isSafeInteger(n)) return n | 0; let h = 0; for (const c of text) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h; };

export const typeOf = (v: Val | undefined): string => (isObj(v) && typeof v.type === 'string' ? short(v.type) : '');
export const listOf = (v: Val | undefined): Val[] => (Array.isArray(v) ? v : []);
export const weights = (v: Val | undefined): { data: Val | undefined; weight: number }[] => listOf(v).filter(isObj).map((x) => ({ data: x.data, weight: Math.max(0, num(x.weight) ?? 1) }));
export function choose<T>(r: Dice, of: readonly { data: T; weight: number }[]): T | undefined { let at = r.float() * of.reduce((n, x) => n + x.weight, 0); for (const x of of) { at -= x.weight; if (at < 0) return x.data; } return undefined; }
const ends = (v: Obj): [number, number] => [num(v.min_inclusive) ?? num(v.min) ?? 0, num(v.max_inclusive) ?? num(v.max) ?? 0];

/** One whole number of a provider. */
export function intOf(v: Val | undefined, r: Dice, or = 0): number {
  if (typeof v === 'number') return v;
  if (!isObj(v)) return or;
  const [a, b] = ends(v);
  switch (typeOf(v)) {
    case 'constant': return num(v.value) ?? or;
    case 'uniform': return r.between(a, b);
    case 'biased_to_bottom': return a + r.int(r.int(b - a + 1) + 1);
    case 'very_biased_to_bottom': return a + r.int(r.int(r.int(b - a + 1) + 1) + 1);
    case 'clamped': return Math.max(a, Math.min(b, intOf(v.source, r)));
    case 'clamped_normal': return Math.trunc(Math.max(a, Math.min(b, r.normal(num(v.mean) ?? 0, num(v.deviation) ?? 0))));
    case 'trapezoid': { const span = b - a, flat = num(v.plateau) ?? 0; if (flat >= span) return r.between(a, b); const low = Math.trunc((span - flat) / 2); return a + r.between(0, span - low) + r.between(0, low); }
    case 'weighted_list': return intOf(choose(r, weights(v.distribution)), r, or);
    default: return or;
  }
}
export function floatOf(v: Val | undefined, r: Dice, or = 0): number {
  if (typeof v === 'number') return v;
  if (!isObj(v)) return or;
  switch (typeOf(v)) {
    case 'constant': return num(v.value) ?? or;
    case 'uniform': { const a = num(v.min_inclusive) ?? 0; return a + r.float() * ((num(v.max_exclusive) ?? a) - a); }
    case 'clamped_normal': return Math.max(num(v.min) ?? 0, Math.min(num(v.max) ?? 0, r.normal(num(v.mean) ?? 0, num(v.deviation) ?? 0)));
    case 'trapezoid': { const a = num(v.min) ?? 0, span = (num(v.max) ?? 0) - a, low = (span - (num(v.plateau) ?? 0)) / 2; return a + r.float() * (span - low) + r.float() * low; }
    default: return or;
  }
}
/** How likely each number of a provider is, from the least on; undefined when it is not known. */
export interface Chances { from: number; of: number[] }
const flat = (a: number, b: number): Chances => ({ from: a, of: a >= b ? [1] : Array.from({ length: b - a + 1 }, () => 1 / (b - a + 1)) });
const added = (p: Chances, q: Chances): Chances => { const of = new Array(p.of.length + q.of.length - 1).fill(0) as number[]; p.of.forEach((x, i) => { if (x) q.of.forEach((y, k) => { of[i + k] += x * y; }); }); return { from: p.from + q.from, of }; };
/** The sum of several, each as often as it says. */
export function mixed(all: readonly { of: Chances; share: number }[]): Chances {
  if (!all.length) return { from: 0, of: [] };
  const from = Math.min(...all.map((x) => x.of.from)), to = Math.max(...all.map((x) => x.of.from + x.of.of.length)), of = new Array(to - from).fill(0) as number[];
  for (const x of all) x.of.of.forEach((p, i) => { of[x.of.from - from + i] += p * x.share; });
  return { from, of };
}
const trapezoid = (a: number, b: number, plateau: number): Chances => { const span = b - a; if (span <= 0) return flat(a, a); if (plateau >= span) return flat(a, b); const low = Math.trunc((span - plateau) / 2); return added(flat(a, a + span - low), flat(0, low)); };
export function chancesOf(v: Val | undefined): Chances | undefined {
  if (typeof v === 'number') return flat(v, v);
  if (!isObj(v)) return undefined;
  const [a, b] = ends(v);
  if (b - a > 5000) return undefined;
  switch (typeOf(v)) {
    case 'constant': return flat(num(v.value) ?? 0, num(v.value) ?? 0);
    case 'uniform': return flat(a, b);
    case 'biased_to_bottom': case 'very_biased_to_bottom': { let p = flat(a, b).of; for (let n = typeOf(v) === 'biased_to_bottom' ? 1 : 2; n > 0; n--) { const next = p.map(() => 0); p.forEach((x, i) => { for (let k = 0; k <= i; k++) next[k] += x / (i + 1); }); p = next; } return { from: a, of: p }; }
    case 'trapezoid': return trapezoid(a, b, num(v.plateau) ?? 0);
    case 'clamped': { const p = chancesOf(v.source); if (!p) return undefined; const of = new Array(Math.max(1, b - a + 1)).fill(0) as number[]; p.of.forEach((x, i) => { of[Math.max(0, Math.min(of.length - 1, p.from + i - a))] += x; }); return { from: a, of }; }
    case 'clamped_normal': { const r = new Dice(7), of = new Array(Math.max(1, b - a + 1)).fill(0) as number[]; for (let i = 0; i < 20000; i++) of[Math.max(0, Math.min(of.length - 1, intOf(v, r) - a))] += 1 / 20000; return { from: a, of }; }
    case 'weighted_list': { const all = weights(v.distribution), sum = all.reduce((n, x) => n + x.weight, 0) || 1, parts = all.flatMap((x) => { const of = chancesOf(x.data); return of ? [{ of, share: x.weight / sum }] : []; }); return parts.length ? mixed(parts) : undefined; }
    default: return undefined;
  }
}
export const meanOf = (c: Chances | undefined): number | undefined => c && c.of.reduce((n, p, i) => n + p * (c.from + i), 0);

// ---- heights -----------------------------------------------------------------------------------------------

/** From where to where a world goes; `top` is the first height above it. */
export interface Span { bottom: number; top: number; sea?: number }
export function anchorOf(v: Val | undefined, { bottom, top, sea = 63 }: Span): number | undefined {
  if (!isObj(v)) return undefined;
  const absolute = num(v.absolute), above = num(v.above_bottom), below = num(v.below_top), off = num(v.relative_to_sea_level);
  return absolute ?? (above !== undefined ? bottom + above : below !== undefined ? top - 1 - below : off !== undefined ? sea + off : undefined);
}
/** How likely each height is. */
export function heightsOf(v: Val | undefined, world: Span): Chances | undefined {
  if (!isObj(v)) return undefined;
  const kind = typeOf(v);
  if (!kind) { const y = anchorOf(v, world); return y === undefined ? undefined : flat(y, y); }
  if (kind === 'constant') { const y = anchorOf(v.value, world); return y === undefined ? undefined : flat(y, y); }
  if (kind === 'weighted_list') { const all = weights(v.distribution), sum = all.reduce((n, x) => n + x.weight, 0) || 1; return mixed(all.flatMap((x) => { const of = heightsOf(x.data, world); return of ? [{ of, share: x.weight / sum }] : []; })); }
  const a = anchorOf(v.min_inclusive, world), b = anchorOf(v.max_inclusive, world), inner = num(v.inner) ?? 1;
  if (a === undefined || b === undefined || Math.abs(b - a) > 5000) return undefined;
  if (a > b) return flat(a, a);
  switch (kind) {
    case 'uniform': return flat(a, b);
    case 'trapezoid': return trapezoid(a, b, num(v.plateau) ?? 0);
    case 'biased_to_bottom': { const n = b - a - inner + 1; if (n <= 0) return flat(a, a); const of = new Array(b - a + 1).fill(0) as number[]; for (let i = 0; i < n; i++) for (let k = 0; k < i + inner; k++) of[k] += 1 / n / (i + inner); return { from: a, of }; }
    case 'very_biased_to_bottom': {
      if (b - a - inner + 1 <= 0) return flat(a, a);
      const of = new Array(b - a + inner + 1).fill(0) as number[], first = flat(a + inner, b);
      // Between two that were found before, each time nearer to the bottom.
      const second = new Array(b - a + 1).fill(0) as number[];
      first.of.forEach((p, i) => { const to = first.from + i - 1; if (to <= a) second[0] += p; else for (let y = a; y <= to; y++) second[y - a] += p / (to - a + 1); });
      second.forEach((p, i) => { if (!p) return; const to = a + i - 1 + inner; if (to <= a) of[0] += p; else for (let y = a; y <= to; y++) of[y - a] += p / (to - a + 1); });
      while (of.length > 1 && !of.at(-1)) of.pop();
      return { from: a, of };
    }
    default: return undefined;
  }
}
/** One of them. */
export function oneOf(c: Chances, r: Dice): number { let at = r.float(); for (const [i, p] of c.of.entries()) { at -= p; if (at < 0) return c.from + i; } return c.from + Math.max(0, c.of.length - 1); }
export { added };
