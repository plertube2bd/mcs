/** The colors of blocks in the pictures of the ground, about as their textures are. */
import { short } from '../../item/core/data.ts';

const KNOWN: Record<string, string> = {
  stone: '7f7f7f', deepslate: '505055', granite: '956755', diorite: 'bdbdbe', andesite: '888989', tuff: '6c6d66', calcite: 'dfe0dc', dripstone_block: '866b5c', bedrock: '3a3a3a', smooth_basalt: '48484e', basalt: '51515a', blackstone: '2a2429', obsidian: '0f0a18', magma_block: '8e3f1f',
  grass_block: '6c9c50', dirt: '866043', coarse_dirt: '77553b', podzol: '5b3f18', mycelium: '6f6365', rooted_dirt: '90684d', mud: '3c393d', clay: 'a0a6b3', gravel: '837f7e', moss_block: '596d2d', farmland: '8f6646', dirt_path: '94793f', pale_moss_block: '6a7069',
  sand: 'dbcfa3', red_sand: 'be6621', sandstone: 'd8cb9b', red_sandstone: 'ba631d', suspicious_sand: 'd9cc9f', snow_block: 'f9fefe', snow: 'f9fefe', powder_snow: 'f8fdfd', ice: '91b7fd', packed_ice: '8db4fa', blue_ice: '74a7fd', frosted_ice: '8cb5fc',
  terracotta: '985e43', netherrack: '612626', soul_sand: '513e32', soul_soil: '4b392e', crimson_nylium: '821f1f', warped_nylium: '2b7265', nether_wart_block: '720302', warped_wart_block: '167778', glowstone: 'ab8354', end_stone: 'dbde9e', sculk: '0d1d24',
  water: '3f76e4', lava: 'd45a12', air: '000000', copper_ore: '7c7d78', deepslate_copper_ore: '5c5d59', raw_copper_block: '9a6b4f', iron_ore: '88817a', deepslate_iron_ore: '6a635e', raw_iron_block: 'a6886b', coal_ore: '696969', gold_ore: '91866a', diamond_ore: '798d8c', emerald_ore: '6c8873', redstone_ore: '8c6d6d', lapis_ore: '6b7487',
  cobblestone: '807f80', mossy_cobblestone: '6e775f', prismarine: '639c97', white_concrete: 'cfd5d6', oak_planks: 'a2824e', amethyst_block: '8561bf', sponge: 'c3c04a', slime_block: '6fc05b', honey_block: 'fbb934', sulfur: 'd8c94a', cinnabar: 'a83a30',
};
const DYES: Record<string, string> = { white: 'e9ecec', light_gray: '8e8e86', gray: '3e4447', black: '141519', brown: '724728', red: 'a12722', orange: 'f07613', yellow: 'f8c527', lime: '70b919', green: '546d1b', cyan: '158991', light_blue: '3aafd9', blue: '35399d', purple: '792aac', magenta: 'bd44b3', pink: 'ed8dac' };
/** Terracotta is dyed darker than wool is. */
const CLAY: Record<string, string> = { white: 'd1b2a1', light_gray: '876b62', gray: '3a2a24', black: '251710', brown: '4d3323', red: '8f3d2f', orange: 'a25426', yellow: 'ba8523', lime: '687635', green: '4c532a', cyan: '575b5b', light_blue: '716d8a', blue: '4a3c5b', purple: '764656', magenta: '96586d', pink: 'a24e4f' };
const hex = (s: string): [number, number, number] => [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number];
const made = new Map<string, [number, number, number]>();
export function colorOf(block: string): [number, number, number] {
  let c = made.get(block);
  if (!c) made.set(block, (c = find(short(block))));
  return c;
}
function find(id: string): [number, number, number] {
  if (KNOWN[id]) return hex(KNOWN[id]);
  const dye = Object.keys(DYES).sort((a, b) => b.length - a.length).find((d) => id.startsWith(d + '_'));
  if (dye) return hex(id.endsWith('_terracotta') ? CLAY[dye] : DYES[dye]);
  // Of a family that is known: polished_andesite, mossy_stone_bricks, red_sandstone_slab.
  const part = Object.keys(KNOWN).filter((k) => k.length > 3 && id.includes(k)).sort((a, b) => b.length - a.length)[0];
  if (part) return hex(KNOWN[part]);
  if (/leaves|vine|sapling/.test(id)) return [72, 120, 48];
  if (/log|wood|planks|stem/.test(id)) return [140, 108, 66];
  // Any other has a color of its own, always the same.
  let h = 7;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [90 + (h % 110), 90 + ((h >> 8) % 110), 90 + ((h >> 16) % 110)];
}
