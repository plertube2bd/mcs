/**
 * The ten pillars of the End: each has another height, and in which order they stand is told by 16 bits of the seed, which depend on its
 * lowest 32 alone. So only 65536 of these are left, and a structure or two tell the rest. Nothing of the page here.
 */
export const HEIGHTS = Array.from({ length: 10 }, (_, i) => 76 + i * 3);
/** Where each of them stands. */
export const PLACES = HEIGHTS.map((_, i): [x: number, z: number] => { const a = 2 * (-Math.PI + (Math.PI / 10) * i); return [Math.floor(42 * Math.cos(a)), Math.floor(42 * Math.sin(a))]; });
/** Those with a cage of iron bars around their crystal. */
export const CAGED = [79, 82];
const M = 0xdeece66d | 0, back = (() => { let x = 1; for (let i = 0; i < 5; i++) x = Math.imul(x, 2 - Math.imul(M, x)); return x; })();

let table: Uint8Array | undefined;
/** For each of the 65536 orders, the height of every pillar, as a number from 0 to 9: they are shuffled with the random numbers of Java. */
function orders(): Uint8Array {
  if (table) return table;
  const out = new Uint8Array(655360), list = new Uint8Array(10);
  for (let key = 0; key < 65536; key++) {
    let high = 0x5de, low = 0xece66d ^ key;
    const next = () => { const l = low * 0xece66d + 11; high = (high * 0xece66d + low * 0x5de + Math.floor(l / 0x1000000)) % 0x1000000; low = l % 0x1000000; return Math.floor((high * 0x1000000 + low) / 2 ** 17); };
    for (let i = 0; i < 10; i++) list[i] = i;
    for (let i = 10; i > 1; i--) {
      let j: number;
      if ((i & (i - 1)) === 0) j = Math.floor((i * next()) / 2 ** 31); else for (;;) { const v = next(); j = v % i; if (v - j + (i - 1) < 2 ** 31) break; }
      const was = list[i - 1]; list[i - 1] = list[j]; list[j] = was;
    }
    out.set(list, key * 10);
  }
  return (table = out);
}
/** The heights that a seed gives them. */
export const heightsOf = (seed: bigint): number[] => { const at = keyOf(seed) * 10; return [...orders().subarray(at, at + 10)].map((v) => 76 + v * 3); };
/** Which of the 65536 orders a seed has. */
export function keyOf(seed: bigint): number { const s = Number(BigInt.asIntN(32, seed)) ^ M, a = (Math.imul(s, M) + 11) | 0; return ((Math.imul(a, M) + 11) >>> 16) & 0xffff; }
const known = new Map<string, number[]>();
/** The orders that have these heights; those that are not known are left out. */
export function keysOf(heights: readonly (number | null)[]): number[] {
  const by = JSON.stringify(heights), was = known.get(by);
  if (was) return was;
  const all = orders(), out: number[] = [], asked = heights.flatMap((h, i) => (h === null ? [] : [[i, (h - 76) / 3] as const]));
  next: for (let key = 0; key < 65536; key++) { for (const [i, v] of asked) if (all[key * 10 + i] !== v) continue next; out.push(key); }
  if (known.size > 100) known.clear();
  known.set(by, out);
  return out;
}
/** The lowest 32 bits of all seeds with one of these orders: 65536 for each. */
export function* lowsWith(keys: readonly number[]): Generator<number> {
  for (const key of keys) for (let y = 0; y < 65536; y++) { const a = Math.imul(((key << 16) | y) - 11, back); yield (Math.imul(a - 11, back) ^ M) >>> 0; }
}
