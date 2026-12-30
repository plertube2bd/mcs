/** Flat worlds: the layers from the bottom of the dimension on. Nothing of the page here. */
import { full } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';

export interface Layer { block: string; height: number }
export const layersOf = (settings: Val | undefined): Layer[] => (isObj(settings) && Array.isArray(settings.layers) ? settings.layers : []).map((l) => (isObj(l) ? { block: full(typeof l.block === 'string' && l.block ? l.block : 'minecraft:air'), height: Math.max(0, num(l.height) ?? 0) } : { block: 'minecraft:air', height: 0 }));
export const heightOf = (layers: Layer[]) => layers.reduce((a, l) => a + l.height, 0);
/** What is at a height, and the number of its layer; undefined above them. `bottom`: of the dimension. */
export function layerAt(layers: Layer[], bottom: number): (y: number) => number | undefined {
  const tops: number[] = [];
  let top = bottom;
  for (const l of layers) tops.push((top += l.height));
  return (y) => { if (y < bottom) return undefined; const i = tops.findIndex((t) => y < t); return i < 0 ? undefined : i; };
}
/** A flat world in one line, as the game writes and reads it where one is made: its layers from below and its biome. */
export function flatCode(settings: Obj): string {
  return layersOf(settings).map((l) => (l.height === 1 ? l.block : `${l.height}*${l.block}`)).join(',') + ';' + full(typeof settings.biome === 'string' && settings.biome ? settings.biome : 'minecraft:plains');
}
/** The settings with the layers and the biome of such a line, the rest as it is; undefined for one that the game does not take. */
export function readFlatCode(code: string, settings: Obj): Obj | undefined {
  const [list, biome, ...more] = code.trim().split(';'), id = /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/;
  if (more.length || !list || (biome !== undefined && !id.test(biome.trim()))) return undefined;
  const layers = list.split(',').map((x) => { const m = /^\s*(?:(\d+)\*)?(\S+)\s*$/.exec(x); return m && id.test(m[2]) ? { block: full(m[2]), height: Number(m[1] ?? 1) } : undefined; });
  return layers.some((l) => !l) ? undefined : { ...settings, biome: full(biome?.trim() || 'minecraft:plains'), layers: layers as unknown as Val };
}
/** Noise settings that have the heights of the dimension and nothing else: what is in them comes from the layers. */
export const settingsOf = (bottom: number, height: number): Obj => ({ noise: { min_y: bottom, height }, sea_level: -100000, default_block: 'minecraft:stone', default_fluid: 'minecraft:water', noise_router: { final_density: -1 } });
/** Moves a layer to another place: before the one with the number `to`. */
export const moved = <T>(list: readonly T[], from: number, to: number): T[] => { const out = [...list], [x] = out.splice(from, 1); out.splice(to > from ? to - 1 : to, 0, x); return out; };
