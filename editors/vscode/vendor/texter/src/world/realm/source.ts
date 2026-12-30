/** The kinds of sources of biomes, and what a new one of each has. */
import type { Obj } from '../../item/core/value.ts';

export const SOURCES = ['multi_noise', 'fixed', 'checkerboard', 'the_end'], LISTS = ['overworld', 'nether'];
export const sourceStart = (kind: string): Obj => ({ type: 'minecraft:' + kind, ...(kind === 'multi_noise' ? { preset: 'minecraft:overworld' } : kind === 'fixed' ? { biome: 'minecraft:plains' } : kind === 'checkerboard' ? { biomes: ['minecraft:plains', 'minecraft:desert'], scale: 2 } : {}) });
