/** The random numbers of the game that its structures are placed with. */
const L = (n: bigint) => BigInt.asIntN(64, n), MASK = (1n << 48n) - 1n;
/** That of java.util.Random, which the game has for structures. */
export class Rng {
  private high = 0;
  private low = 0;
  constructor(seed: bigint | number = 0) { this.seed(BigInt(seed)); }
  seed(seed: bigint) { const s = (seed ^ 0x5deece66dn) & MASK; this.high = Number(s >> 24n); this.low = Number(s & 0xffffffn); }
  /** As many bits as are asked for, up to 32. */
  next(bits: number): number {
    // The state times 0x5DEECE66D and 11 more, in halves of 24 bits.
    const low = this.low * 0xece66d + 11;
    this.high = (this.high * 0xece66d + this.low * 0x5de + Math.floor(low / 0x1000000)) % 0x1000000;
    this.low = low % 0x1000000;
    return Math.floor((this.high * 0x1000000 + this.low) / 2 ** (48 - bits));
  }
  int(n: number): number {
    if (n <= 0) return 0;
    if ((n & (n - 1)) === 0) return Math.floor((n * this.next(31)) / 2 ** 31);
    for (;;) { const v = this.next(31), r = v % n; if (v - r + (n - 1) < 2 ** 31) return r; }
  }
  /** Any whole number of 32 bits. */
  whole(): number { return this.next(32) | 0; }
  long(): bigint { return L((BigInt(this.whole()) << 32n) + BigInt(this.whole())); }
  float(): number { return this.next(24) / 2 ** 24; }
  double(): number { return (this.next(26) * 2 ** 27 + this.next(27)) / 2 ** 53; }
  shuffled<T>(of: readonly T[]): T[] { const out = [...of]; for (let i = out.length; i > 1; i--) { const j = this.int(i); [out[i - 1], out[j]] = [out[j], out[i - 1]]; } return out; }
}
/** The seed of what is in a region, for a salt. */
export const saltSeed = (seed: bigint, x: number, z: number, salt: number) => L(BigInt(x) * 341873128712n + BigInt(z) * 132897987541n + seed + BigInt(salt));
/** The random numbers of the structure that begins in a chunk. */
export function startOf(seed: bigint, x: number, z: number): Rng { const r = new Rng(seed), a = r.long(), b = r.long(); r.seed(L(L(BigInt(x) * a) ^ L(BigInt(z) * b) ^ seed)); return r; }
/** The seed of a place, as processors have it. */
export function placeSeed(x: number, y: number, z: number): bigint { const n = L(BigInt(Math.imul(x, 3129871)) ^ L(BigInt(z) * 116129781n) ^ BigInt(y)); return L(L(n * n) * 42317861n + n * 11n) >> 16n; }
/** The seed of a world that is written: a number, or a text, whose number is that of Java. */
export function worldSeed(text: string): bigint { const t = text.trim(); if (/^[-+]?\d{1,19}$/.test(t)) return L(BigInt(t)); let h = 0; for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0; return BigInt(h); }
