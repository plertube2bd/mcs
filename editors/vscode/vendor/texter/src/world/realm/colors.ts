/** The colors of biomes on maps and charts: near to what one sees there, and different from those they lie beside. */
import { full, short } from '../../item/core/data.ts';

const KNOWN: Record<string, string> = {
  plains: '8fb05c', sunflower_plains: 'b9bb4e', snowy_plains: 'e6eef2', ice_spikes: 'b6dcec', desert: 'e2cd8c', swamp: '5b6d3c', mangrove_swamp: '53764a', forest: '4f7f37', flower_forest: '7f9f55', birch_forest: '7fa468', dark_forest: '33502a', pale_garden: 'aab0a4', dappled_forest: 'a88f42',
  old_growth_birch_forest: '92b57c', old_growth_pine_taiga: '6b6038', old_growth_spruce_taiga: '4a5a3c', taiga: '46705a', snowy_taiga: 'a9c4c0', savanna: 'b6a857', savanna_plateau: 'a5975a', windswept_hills: '7d8a7a', windswept_gravelly_hills: '99978f', windswept_forest: '5d7f5d', windswept_savanna: 'c4a95c',
  jungle: '3f8a1f', sparse_jungle: '68a03a', bamboo_jungle: '7bb52c', badlands: 'c9692f', eroded_badlands: 'e0823c', wooded_badlands: 'a86a41', meadow: '72b478', cherry_grove: 'e9a8c6', grove: 'c3d8d2', snowy_slopes: 'd6e2ec', frozen_peaks: 'c2d6ee', jagged_peaks: 'f4f6fa', stony_peaks: 'a8a39c',
  river: '4c7fd0', frozen_river: 'a5bfe6', beach: 'ece0ac', snowy_beach: 'e8e4d2', stony_shore: '8d8f94', warm_ocean: '3fb2c8', lukewarm_ocean: '3a8fc4', deep_lukewarm_ocean: '2c6ea4', ocean: '3866b4', deep_ocean: '274a90', cold_ocean: '33589e', deep_cold_ocean: '243f7c', frozen_ocean: '8ea8d8', deep_frozen_ocean: '6c86bc',
  mushroom_fields: 'a07ca4', dripstone_caves: '7c6552', lush_caves: '86a62e', deep_dark: '12303a', sulfur_caves: 'd4c634', ice_caves: '7fc3dc', nether_wastes: '7a2f2c', warped_forest: '1f8078', crimson_forest: 'b02c34', soul_sand_valley: '5d4a3e', basalt_deltas: '54525c',
  the_end: 'd8d49c', end_highlands: 'c4b8d0', end_midlands: 'a99fc0', small_end_islands: '6a6088', end_barrens: '8c84a4', the_void: '22242a',
};
const made = new Map<string, [number, number, number]>();
/** Of one that is not of the game a color of its own, always the same. */
export function biomeColor(biome: string): [number, number, number] {
  const id = full(biome);
  let c = made.get(id);
  if (c) return c;
  const known = id.startsWith('minecraft:') ? KNOWN[short(id)] : undefined;
  if (known) c = [0, 2, 4].map((i) => parseInt(known.slice(i, i + 2), 16)) as [number, number, number];
  else {
    let n = 7;
    for (const x of id) n = (Math.imul(n, 31) + x.charCodeAt(0)) >>> 0;
    const hue = n % 360, sat = 0.45 + ((n >>> 9) % 30) / 100, light = 0.45 + ((n >>> 15) % 22) / 100, a = sat * Math.min(light, 1 - light);
    c = [0, 8, 4].map((k) => { const x = (k + hue / 30) % 12; return Math.round(255 * (light - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)))); }) as [number, number, number];
  }
  made.set(id, c);
  return c;
}
export const css = (c: readonly number[]) => `rgb(${c.join(',')})`;
