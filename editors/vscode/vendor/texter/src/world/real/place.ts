/** What the game makes of a place alone: how far plants stand from the middle of their block, and which biome it is beside a border. Nothing of the page here. */
import { short } from '../../item/core/data.ts';

const I = (n: bigint) => BigInt.asIntN(64, n);
const LOWER = new Set(['short_grass', 'fern', 'short_dry_grass', 'tall_dry_grass', 'small_dripleaf']), LESS = new Set(['pointed_dripstone', 'sulfur_spike']);
const MOVED = new Set([...LOWER, ...LESS, 'mangrove_propagule', 'tall_seagrass', 'dandelion', 'golden_dandelion', 'torchflower', 'poppy', 'blue_orchid', 'allium', 'azure_bluet', 'red_tulip', 'orange_tulip', 'white_tulip', 'pink_tulip', 'oxeye_daisy', 'cornflower', 'wither_rose', 'lily_of_the_valley', 'sunflower', 'lilac', 'rose_bush', 'peony', 'tall_grass', 'large_fern', 'pitcher_plant', 'bamboo_sapling', 'bamboo', 'warped_roots', 'nether_sprouts', 'crimson_roots', 'hanging_roots', 'open_eyeblossom', 'closed_eyeblossom']);
export const isMoved = (id: string) => MOVED.has(short(id));
/** How far a block is moved at a place. */
export function shiftOf(id: string, x: number, z: number): [number, number, number] {
  const s = short(id);
  if (!MOVED.has(s)) return [0, 0, 0];
  const a = I(BigInt(Math.imul(x, 3129871)) ^ (BigInt(z) * 116129781n)), n = Number(BigInt.asUintN(12, I(I(a * a) * 42317861n + a * 11n) >> 16n)), most = LESS.has(s) ? 0.125 : 0.25, held = (v: number) => Math.max(-most, Math.min(most, v));
  return [held(((n & 15) / 15 - 0.5) * 0.5), LOWER.has(s) ? (((n >> 4) & 15) / 15 - 1) * (s === 'small_dripleaf' ? 0.1 : 0.2) : 0, held((((n >> 8) & 15) / 15 - 0.5) * 0.5)];
}
const next = (s: bigint, c: bigint) => I(s * (s * 6364136223846793005n + 1442695040888963407n) + c), fiddle = (s: bigint) => (Number(BigInt.asUintN(10, s >> 24n)) / 1024 - 0.5) * 0.9;
/** Which of the eight places around it, four blocks from each other, a block has its biome from. `zoom`: what the game makes of the seed for that. */
export function cornerOf(zoom: bigint, x: number, y: number, z: number): [number, number, number] {
  const i = (x - 2) >> 2, j = (y - 2) >> 2, k = (z - 2) >> 2, fx = ((x - 2) & 3) / 4, fy = ((y - 2) & 3) / 4, fz = ((z - 2) & 3) / 4;
  let best = Infinity, is = 0;
  for (let n = 0; n < 8; n++) {
    const a = BigInt(i + (n >> 2)), b = BigInt(j + ((n >> 1) & 1)), c = BigInt(k + (n & 1));
    let s = next(next(next(next(next(next(zoom, a), b), c), a), b), c);
    const dx = fiddle(s); s = next(s, zoom); const dy = fiddle(s); s = next(s, zoom); const dz = fiddle(s);
    const d = (fz - (n & 1) + dz) ** 2 + (fy - ((n >> 1) & 1) + dy) ** 2 + (fx - (n >> 2) + dx) ** 2;
    if (d < best) { best = d; is = n; }
  }
  return [i + (is >> 2), j + ((is >> 1) & 1), k + (is & 1)];
}
