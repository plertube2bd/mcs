/** Puts what grows into chunks: trees block by block, nearly as the game makes them, and small plants on the ground. The same place has always the same. Nothing of the page here. */
import { short } from '../../item/core/data.ts';
import { colorOf } from '../ground/colors.ts';
import { Dice } from '../feature/numbers.ts';
import { Space } from '../feature/space.ts';
import { growTree } from '../feature/tree.ts';
import type { Grow, Plant, Span } from './plants.ts';

type Color = readonly [number, number, number];
/** What takes its color from the biome: with these, a color is only how light it is. */
export const TINT = { none: 0, grass: 1, foliage: 2, water: 3, cap: 4 } as const;
export interface Look { color: Color; tint: number; /** Leaves have holes, and are darker below each other. */ leaf?: boolean }
const gray = (n: number): Color => [n, n, n], rgb = (s: string) => [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as unknown as Color;
const LEAVES: Record<string, string> = { birch_leaves: '5c7a3d', spruce_leaves: '446b44', cherry_leaves: 'e3a7c2', pale_oak_leaves: '747a72', mangrove_leaves: '6a9134', azalea_leaves: '5a7230', flowering_azalea_leaves: '6a7238', red_poplar_leaves: 'a8452a', orange_poplar_leaves: 'c5742a', yellow_poplar_leaves: 'cfa238', nether_wart_block: '821312', warped_wart_block: '167778' };
const LOGS: Record<string, string> = { oak_log: '6d5533', spruce_log: '3b2511', birch_log: 'd9d7d0', jungle_log: '554419', acacia_log: '676157', dark_oak_log: '3c2f1a', cherry_log: '37212c', mangrove_log: '54443a', pale_oak_log: '584d4a', poplar_log: '8b8470', crimson_stem: '5d1a1e', warped_stem: '3a3b4e', mangrove_roots: '4b3c26', mushroom_stem: 'cbc4b9' };
export function lookOf(block: string): Look {
  const id = short(block);
  if (LEAVES[id]) return { color: rgb(LEAVES[id]), tint: TINT.none, leaf: true };
  if (id.endsWith('_leaves')) return { color: gray(186), tint: TINT.foliage, leaf: true };
  return { color: LOGS[id] ? rgb(LOGS[id]) : id === 'cactus' ? [88, 127, 43] : id === 'brown_mushroom_block' ? [149, 111, 81] : id === 'red_mushroom_block' ? [200, 46, 45] : id === 'chorus_plant' ? [93, 57, 93] : id === 'shroomlight' ? [241, 153, 78] : id === 'melon' ? [111, 145, 30] : id === 'pumpkin' ? [195, 114, 24] : colorOf(block), tint: TINT.none };
}
/** Those that hang from above. */
const HANGS = /cave_vines|spore_blossom|weeping_vines|hanging_roots|pale_hanging_moss/;
/** A small plant: `form` 6 is one of blades, 7 one of stalks, 8 one that lies on the ground; `head`: its flower; `tall`: two blocks high. */
export interface Small { form: 6 | 7 | 8; color: Color; tint: number; head?: Color; tall?: boolean }
const GREEN: Color = [72, 118, 44], FLOWERS: Record<string, string> = { dandelion: 'ffd83d', poppy: 'd8322a', blue_orchid: '2fb4e8', allium: 'b878ed', azure_bluet: 'eef0dc', oxeye_daisy: 'f2f2ea', cornflower: '466aeb', lily_of_the_valley: 'f7f7f2', orange_tulip: 'e8842a', red_tulip: 'd3352c', pink_tulip: 'e6b7dd', white_tulip: 'ececec', sunflower: 'f5c52b', lilac: 'c99fd1', rose_bush: 'c1271f', peony: 'e4b5e6', torchflower: 'ee9a35', closed_eyeblossom: '7b7f86', open_eyeblossom: 'e8893a', wither_rose: '2b2b26', red_mushroom: 'd12a26', brown_mushroom: '9a7257', crimson_fungus: 'a3282c', warped_fungus: '1ca08c', sweet_berry_bush: 'a5282c', firefly_bush: 'c9c25a', cactus_flower: 'e77fb0' };
const SMALL: Record<string, Small> = {
  short_grass: { form: 6, color: gray(190), tint: TINT.grass }, tall_grass: { form: 6, color: gray(180), tint: TINT.grass, tall: true }, fern: { form: 6, color: gray(170), tint: TINT.grass }, large_fern: { form: 6, color: gray(165), tint: TINT.grass, tall: true }, bush: { form: 6, color: gray(160), tint: TINT.grass },
  dead_bush: { form: 6, color: [122, 86, 44], tint: 0 }, short_dry_grass: { form: 6, color: [190, 160, 96], tint: 0 }, tall_dry_grass: { form: 6, color: [184, 152, 88], tint: 0 }, red_shrub: { form: 6, color: [156, 62, 44], tint: 0 },
  seagrass: { form: 6, color: [48, 122, 40], tint: 0 }, tall_seagrass: { form: 6, color: [44, 116, 38], tint: 0, tall: true }, crimson_roots: { form: 6, color: [146, 30, 42], tint: 0 }, warped_roots: { form: 6, color: [22, 138, 124], tint: 0 }, nether_sprouts: { form: 6, color: [22, 150, 134], tint: 0 }, sea_pickle: { form: 7, color: [110, 122, 48], tint: 0 },
  sugar_cane: { form: 7, color: [148, 192, 101], tint: 0 }, bamboo: { form: 7, color: [96, 142, 34], tint: 0 }, kelp_plant: { form: 7, color: [86, 130, 42], tint: 0 }, kelp: { form: 7, color: [86, 130, 42], tint: 0 }, twisting_vines: { form: 7, color: [20, 143, 124], tint: 0 }, twisting_vines_plant: { form: 7, color: [20, 143, 124], tint: 0 },
  cave_vines: { form: 7, color: [92, 122, 40], tint: 0, head: [232, 150, 40] }, cave_vines_plant: { form: 7, color: [92, 122, 40], tint: 0, head: [232, 150, 40] }, weeping_vines: { form: 7, color: [118, 10, 6], tint: 0 }, weeping_vines_plant: { form: 7, color: [118, 10, 6], tint: 0 }, spore_blossom: { form: 6, color: [104, 126, 50], tint: 0, head: [214, 104, 156] }, hanging_roots: { form: 6, color: [161, 115, 91], tint: 0 }, pale_hanging_moss: { form: 7, color: [106, 112, 105], tint: 0 },
  azalea: { form: 6, color: [98, 122, 48], tint: 0 }, flowering_azalea: { form: 6, color: [98, 122, 48], tint: 0, head: [200, 92, 190] }, big_dripleaf: { form: 6, color: [110, 140, 52], tint: 0 }, small_dripleaf: { form: 6, color: [96, 124, 48], tint: 0 },
  lily_pad: { form: 8, color: [32, 128, 48], tint: 0 }, leaf_litter: { form: 8, color: [123, 83, 52], tint: 0 }, pink_petals: { form: 8, color: [246, 181, 219], tint: 0 }, wildflowers: { form: 8, color: [240, 214, 92], tint: 0 }, moss_carpet: { form: 8, color: [89, 109, 45], tint: 0 }, pale_moss_carpet: { form: 8, color: [106, 112, 105], tint: 0 },
};
export function smallOf(block: string): Small | undefined {
  const id = short(block);
  return SMALL[id] ?? (FLOWERS[id] ? { form: 6, color: GREEN, tint: 0, head: rgb(FLOWERS[id]), tall: ['sunflower', 'lilac', 'rose_bush', 'peony'].includes(id) } : undefined);
}
/** On what a plant stands. */
const EARTH = /grass_block|dirt|podzol|mycelium|mud$|moss_block|farmland/, SAND = /sand$|terracotta/;
export function holds(plant: string, ground: string): boolean {
  const p = short(plant), g = short(ground);
  if (/cactus/.test(p)) return /sand$/.test(g);
  if (/dead_bush|dry_grass/.test(p)) return SAND.test(g) || EARTH.test(g);
  if (/sugar_cane/.test(p)) return EARTH.test(g) || /sand$/.test(g);
  if (/^(crimson|warped)_|nether_sprouts|twisting/.test(p)) return /nylium|soul_soil/.test(g) || EARTH.test(g);
  if (/seagrass|kelp|sea_pickle|lily_pad/.test(p)) return true;
  if (HANGS.test(p)) return true;
  if (/chorus/.test(p)) return g === 'end_stone';
  if (/mushroom/.test(p)) return !/ice$|water|lava|sand$/.test(g);
  if (/melon|pumpkin|leaf_litter|carpet/.test(p)) return EARTH.test(g);
  return EARTH.test(g);
}
const WET = /seagrass|kelp|sea_pickle/;

/** Random numbers that begin at a place. */
export function dice(a: number, b: number, c: number): () => number {
  let s = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(c + 1, 0xc2b2ae3d)) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}
const pick = <T,>(of: readonly (readonly [T, number])[], r: number): T | undefined => { let at = r * of.reduce((n, x) => n + x[1], 0); for (const [v, n] of of) { at -= n; if (at < 0) return v; } return of.at(-1)?.[0]; };

/** Puts one block of a tree; leaves do not take the place of a log. */
type Put = (x: number, y: number, z: number, block: string, leaf?: boolean) => void;
/** Grows what is more than a small plant, from the block above the ground on. */
export function grow(g: Grow, x: number, y: number, z: number, r: () => number, put: Put) {
  const whole = (n: number) => Math.floor(r() * n), within = ([a, b]: Span) => a + whole(b - a + 1);
  if (g.kind === 'column') { const n = Math.max(0, within(g.height)); for (let i = 0; i < n; i++) put(x, y + i, z, g.block); return; }
  if (g.kind === 'mushroom') {
    const n = 5 + whole(3), hat = g.red ? 'minecraft:red_mushroom_block' : 'minecraft:brown_mushroom_block', R = g.red ? 2 : 3;
    if (g.red) for (let j = n - 3; j <= n; j++) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const edge = Math.max(Math.abs(a), Math.abs(b)), corner = Math.abs(a) === R && Math.abs(b) === R; if (j === n ? edge < R : edge === R && !corner) put(x + a, y + j, z + b, hat); }
    else for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (Math.abs(a) + Math.abs(b) < 2 * R) put(x + a, y + n, z + b, hat);
    for (let j = 0; j < n; j++) put(x, y + j, z, 'minecraft:mushroom_stem');
    return;
  }
  if (g.kind === 'fungus') {
    const n = (4 + whole(10)) * (whole(12) ? 1 : 2), hats = Math.min(whole(1 + Math.floor(n / 3)) + 5, n);
    for (let j = 0; j < n; j++) put(x, y + j, z, g.stem);
    for (let j = n - hats; j <= n; j++) { const R = j < n - whole(3) ? 2 : 1; for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const edge = Math.max(Math.abs(a), Math.abs(b)) === R, corner = Math.abs(a) === R && Math.abs(b) === R; if (j === n ? !corner || R < 2 : edge ? r() < (corner ? 0.7 : 0.98) : false) put(x + a, y + j, z + b, r() < 0.04 ? 'minecraft:shroomlight' : g.hat, true); } }
    return;
  }
  if (g.kind === 'chorus') {
    const branch = (a: number, b: number, c: number, deep: number) => { const n = 1 + whole(4) + (deep ? 0 : 1); for (let j = 0; j < n; j++) put(a, b + j, c, 'minecraft:chorus_plant'); if (deep > 3) return; for (let i = whole(4) + (deep ? 0 : 1); i > 0; i--) { const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][whole(4)]; if (Math.abs(a + dx - x) < 7 && Math.abs(c + dz - z) < 7) branch(a + dx, b + n - 1, c + dz, deep + 1); } };
    branch(x, y, z, 0);
    return;
  }
  if (g.kind !== 'tree') return;
  const space = new Space(SOIL), tree = growTree(g.config, { space, r: new Dice(Math.floor(r() * 2 ** 31)), lib: NAMED, version: '', span: { bottom: -64, top: 320 } }, [0, 0, 0]);
  if (tree) for (const [list, leaf] of [[tree.roots, false], [tree.logs, false], [tree.leaves, true]] as const) for (const [a, b, c] of list) put(x + a, y + b, z + c, space.get(a, b, c).id, leaf);
}
const SOIL = { id: 'minecraft:grass_block' }, NAMED = { placed: () => undefined, feature: () => undefined, state: () => undefined };

/** Where there is ground at a place, from above: the height of the first block over it, what it is, and how deep the water on it is. For what is above a cave, that of the last block below it. */
export interface Floor { y: number; block: string; water: number }
export const BLOCKS: string[] = [], numbers = new Map<string, number>();
export const numberOf = (block: string) => { let n = numbers.get(block); if (n === undefined) numbers.set(block, (n = BLOCKS.push(block) - 1)); return n; };

export class Flora {
  private readonly made = new Map<string, number[]>();
  /** `floors`: what there is to stand on at a place, from above. */
  constructor(private readonly plants: readonly Plant[], private readonly floors: (x: number, z: number, above: boolean) => readonly Floor[], /** Which biome is at a place, in a world of several. */ private readonly biomeAt?: (x: number, z: number) => string) {}
  /** Whether a plant grows in the biome of a place, and whether it may in a chunk. */
  private grows(p: Plant, x: number, z: number): boolean { return !p.biomes || !this.biomeAt || p.biomes.includes(this.biomeAt(x, z)); }
  private near(p: Plant, cx: number, cz: number): boolean { return !p.biomes || [[8, 8], [0, 0], [15, 0], [0, 15], [15, 15]].some(([a, b]) => this.grows(p, cx * 16 + a, cz * 16 + b)); }
  /** Whether there is water beside the ground of a place. */
  private shore(x: number, y: number, z: number): boolean { return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const f = this.floors(x + a, z + b, false)[0]; return !!f && f.water > 0 && f.y + f.water === y; }); }
  /** Trees and the like that stand in a chunk, as x, y, z, the number of the block, and what it is there: 0 for a block, 1 for one in place of the ground, 2 for a small plant. */
  private trees(cx: number, cz: number): number[] {
    const key = `${cx} ${cz}`, known = this.made.get(key);
    if (known) return known;
    if (this.made.size > 1500) for (const k of [...this.made.keys()].slice(0, 500)) this.made.delete(k);
    const out: number[] = [], logs = new Set<string>(), stems = new Set<string>();
    this.plants.forEach((p, n) => {
      if (!p.of.some(([, g]) => g.some((x) => x.kind !== 'block')) || !this.near(p, cx, cz)) return;
      const r = dice(cx, cz, n * 7 + 3), many = Math.floor(p.count) + (r() < p.count % 1 ? 1 : 0);
      for (let i = 0; i < many; i++) {
        const ax = cx * 16 + Math.floor(r() * 16), az = cz * 16 + Math.floor(r() * 16);
        if (!this.grows(p, ax, az)) continue;
        for (let t = 0; t < p.tries; t++) {
          const at = () => (p.spread ? Math.floor(r() * (p.spread + 1)) - Math.floor(r() * (p.spread + 1)) : 0), x = ax + at(), z = az + at(), all = pick(p.of.map(([w, g]) => [g, w] as const), r()), one = r();
          if (!all?.some((g) => g.kind !== 'block')) continue;
          const floors = this.floors(x, z, !!p.hangs), floor = p.layers ? floors[Math.floor(one * floors.length)] : floors[0];
          if (!floor) continue;
          for (const g of all) {
            if (g.kind === 'block') continue;
            if (g.kind === 'patch') {
              const way = p.hangs ? 1 : -1, R = g.radius[0] + Math.floor(r() * (g.radius[1] - g.radius[0] + 1));
              if (floor.water) continue;
              for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
                const edge = r(), grows = r(), kind = r();
                if (a * a + b * b > R * R + 1 || (a * a + b * b > (R - 1) ** 2 && edge < 0.4)) continue;
                const on = this.floors(x + a, z + b, !!p.hangs).find((f) => Math.abs(f.y - floor.y) < 4 && !f.water);
                if (!on) continue;
                out.push(x + a, on.y + way, z + b, numberOf(g.ground), 1);
                const block = grows < g.chance ? pick(g.of, kind) : undefined;
                if (block && smallOf(block)) for (let j = 0, n = HANGS.test(block) && block.includes('vines') ? 1 + Math.floor(kind * 97) % 5 : 1; j < n; j++) out.push(x + a, on.y - j * way, z + b, numberOf(block), 2);
              }
              continue;
            }
            if (p.hangs) { if (g.kind === 'column') for (let j = 0, n = Math.min(12, g.height[0] + Math.floor(r() ** 2 * (g.height[1] - g.height[0] + 1))); j < n; j++) out.push(x, floor.y - j, z, numberOf(g.block), 2); continue; }
            const needs = g.kind === 'column' ? g.block : g.kind === 'fungus' ? 'minecraft:crimson_fungus' : g.kind === 'chorus' ? 'minecraft:chorus_plant' : g.kind === 'mushroom' ? 'minecraft:red_mushroom' : 'minecraft:oak_sapling', wet = WET.test(needs), roots = g.kind === 'tree' && g.trunk === 'upwards_branching';
            if ((wet ? floor.water < 2 : floor.water > (roots ? 4 : 0)) || !(holds(needs, floor.block) || (roots && floor.water))) continue;
            // Cane stands beside water, and a cactus alone.
            if (needs.endsWith('sugar_cane') && !this.shore(x, floor.y, z)) continue;
            const spot = `${x} ${floor.y} ${z}`;
            if (logs.has(spot)) continue;
            if (g.kind === 'tree' || g.kind === 'mushroom') {
              // As much room as it needs, without the logs of another one.
              const room = g.kind === 'tree' && ['blob', 'fancy', 'bush'].includes(g.crown) && g.trunk !== 'mega_jungle' ? 1 : 2;
              let near = false;
              for (let a = -room; a <= room && !near; a++) for (let b = -room; b <= room; b++) if (stems.has(`${x + a} ${z + b}`)) near = true;
              if (near) continue;
            }
            logs.add(spot);
            if (g.kind === 'bamboo') { const n = 6 + Math.floor(r() * 9); for (let j = 0; j < n; j++) out.push(x, floor.y + j, z, numberOf('minecraft:bamboo'), 2); continue; }
            const most = wet ? floor.y + floor.water - 1 : Infinity;
            grow(g, x, floor.y, z, r, (a, b, c, block, leaf) => { if (!leaf && b > floor.y) stems.add(`${a} ${c}`); if (b < most) out.push(a, b, c, numberOf(block), smallOf(block) ? 2 : 0); });
          }
        }
      }
    });
    this.made.set(key, out);
    return out;
  }
  /** All blocks of trees that are in a chunk or beside it, by `key`; a log goes before leaves. `ground`: what is there in place of the ground; `small`: small plants, as i, y, k and the number of the block. */
  cells(cx: number, cz: number, key: (i: number, y: number, k: number) => number): { blocks: Map<number, number>; ground: Map<number, number>; small: number[] } {
    const out = new Map<number, number>(), ground = new Map<number, number>(), small: number[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const all = this.trees(cx + a, cz + b);
      for (let n = 0; n < all.length; n += 5) {
        const i = all[n] - cx * 16, k = all[n + 2] - cz * 16;
        if (i < -1 || i > 16 || k < -1 || k > 16) continue;
        const at = key(i, all[n + 1], k), was = out.get(at);
        if (all[n + 4] === 1) { ground.set(at, all[n + 3]); continue; }
        if (all[n + 4] === 2) { if (i >= 0 && i < 16 && k >= 0 && k < 16) small.push(i, all[n + 1], k, all[n + 3]); continue; }
        if (was === undefined || (lookOf(BLOCKS[was]).leaf && !lookOf(BLOCKS[all[n + 3]]).leaf)) out.set(at, all[n + 3]);
      }
    }
    return { blocks: out, ground, small };
  }
  /** The small plants of a chunk. */
  small(cx: number, cz: number, put: (i: number, floor: Floor, k: number, block: string) => void) {
    const taken = new Set<string>();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.plants.forEach((p, n) => {
      if (!p.of.some(([, g]) => g.some((x) => x.kind === 'block')) || ((a || b) && !p.spread) || !this.near(p, cx + a, cz + b)) return;
      const r = dice(cx + a, cz + b, n * 7 + 5), many = Math.floor(p.count) + (r() < p.count % 1 ? 1 : 0), of = p.of.map(([w, g]) => [g, w] as const);
      for (let i = 0; i < many; i++) {
        const ax = a * 16 + Math.floor(r() * 16), az = b * 16 + Math.floor(r() * 16);
        if (!this.grows(p, cx * 16 + ax, cz * 16 + az)) continue;
        for (let t = 0; t < p.tries; t++) {
          // As many numbers are taken whatever comes of them: so a patch is the same in all of its chunks.
          const m = p.spread + 1, x = ax + (p.spread ? Math.floor(r() * m) - Math.floor(r() * m) : 0), z = az + (p.spread ? Math.floor(r() * m) - Math.floor(r() * m) : 0), which = r(), one = r(), layer = r();
          if (x < 0 || x > 15 || z < 0 || z > 15) continue;
          const g = pick(of, which)?.find((y) => y.kind === 'block'), block = g?.kind === 'block' ? pick(g.of, one) : undefined, all = this.floors(cx * 16 + x, cz * 16 + z, !!p.hangs), floor = p.layers ? all[Math.floor(layer * all.length)] : all[0];
          if (!block || !floor || taken.has(`${x} ${floor.y} ${z}`)) continue;
          const lily = block.endsWith('lily_pad'), wet = WET.test(block);
          if (lily ? !floor.water : wet ? floor.water < (block.endsWith('tall_seagrass') ? 3 : 2) : floor.water || !holds(block, floor.block)) continue;
          if (block.endsWith('firefly_bush') && !this.shore(cx * 16 + x, floor.y, cz * 16 + z)) continue;
          taken.add(`${x} ${floor.y} ${z}`);
          put(x, lily ? { ...floor, y: floor.y + floor.water } : floor, z, block);
        }
      }
    });
  }
}
