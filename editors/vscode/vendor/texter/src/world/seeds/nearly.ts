/** What was found out about seeds that do not have all that is asked: for each a number whose bits tell which of the conditions fit. Nothing of the page here. */
export interface Near { seed: string; /** Which of the conditions fit. */ mask: number }
export const countOf = (mask: number) => { let n = 0; for (let v = mask; v; v = (v & (v - 1)) >>> 0) n++; return n; };
/** How many of some conditions so many percent of them are. */
export const needOf = (percent: number, conditions: number) => Math.max(1, Math.ceil((percent * conditions) / 100 - 1e-9));
/** All of them are kept, two or four bytes for each, so that another share of the conditions is shown without computing anew. */
export class Nearly {
  /** By the lower 48 bits, for each 16 upper ones. */
  private readonly lows = new Map<string, Uint16Array | Uint32Array>();
  private readonly some = new Map<string, number>();
  /** How many there are of each kind. */
  private readonly kinds = new Map<number, number>();
  seen = 0;
  constructor(private readonly conditions: number) {}
  private count(mask: number) { this.kinds.set(mask, (this.kinds.get(mask) ?? 0) + 1); this.seen++; }
  put(low: string, from: number, step: number, masks: Uint32Array) {
    let all = this.lows.get(low);
    if (!all) this.lows.set(low, (all = this.conditions > 16 ? new Uint32Array(65536) : new Uint16Array(65536)));
    masks.forEach((m, i) => { all[from + i * step] = m; this.count(m); });
  }
  add(seed: string, mask: number) { if (!this.some.has(seed)) { this.some.set(seed, mask); this.count(mask); } }
  private get whole() { return this.conditions >= 32 ? 0xffffffff : 2 ** this.conditions - 1; }
  /** How many have so many conditions, but not all. */
  many(need: number): number { let n = 0; for (const [m, c] of this.kinds) if (m !== this.whole && countOf(m) >= need) n += c; return n; }
  /** The best of them: those with more conditions first, and of these what fewer seeds have by chance. */
  best(need: number, most: number): Near[] {
    const often = Array.from({ length: this.conditions }, (_, i) => { let n = 0.5; for (const [m, c] of this.kinds) if ((m >>> i) & 1) n += c; return -Math.log2(n / (this.seen + 1)); }), score = (m: number) => often.reduce((n, v, i) => n + ((m >>> i) & 1 ? v : 0), 0);
    const kinds = [...this.kinds].filter(([m]) => m !== this.whole && countOf(m) >= need).map(([m, c]) => ({ m, c, n: countOf(m), s: score(m) })).sort((a, b) => b.n - a.n || b.s - a.s), order = new Map<number, number>();
    let room = most;
    for (const k of kinds) { if (room <= 0) break; order.set(k.m, order.size); room -= k.c; }
    const out: Near[][] = Array.from(order, () => []), take = (m: number, seed: () => string) => { const i = order.get(m); if (i !== undefined && out[i].length < most) out[i].push({ seed: seed(), mask: m }); };
    if (order.size) { for (const [s, m] of this.some) take(m, () => s); for (const [low, all] of this.lows) { const own = BigInt(low); for (let k = 0; k < 65536; k++) if (all[k]) take(all[k], () => String(BigInt.asIntN(64, own | (BigInt(k) << 48n)))); } }
    return out.flat().slice(0, most);
  }
}
