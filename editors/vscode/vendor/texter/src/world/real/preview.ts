/** The dimension in which the editors show what is not one by itself, such as noise settings and biomes: the files of it, as a pack has them. Nothing of the page here. */
import { clone, type Obj, type Val } from '../../item/core/value.ts';

export const PREVIEW = 'editer:preview';
/** The name of a file in a pack; nothing for an ID that is none. */
export const fileOf = (folder: string, id: string) => { const [space, name] = id.includes(':') ? id.split(':') : ['minecraft', id]; return `data/${space}/${folder}/${name}.json`; };
/** `type`: one like that of the game, as high as the settings are. */
export function previewOf(type: Obj, span: { bottom: number; top: number }, settings: Val, source: Val): { files: Record<string, string>; dimensions: Record<string, Obj>; types: Record<string, Obj> } {
  const low = Math.floor(span.bottom / 16) * 16, height = Math.max(16, Math.ceil((span.top - low) / 16) * 16), own: Obj = { ...clone(type) as Obj, min_y: low, height, logical_height: height }, dimension: Obj = { type: PREVIEW, generator: { type: 'minecraft:noise', settings, biome_source: source } };
  return { files: { [fileOf('dimension_type', PREVIEW)]: JSON.stringify(own), [fileOf('dimension', PREVIEW)]: JSON.stringify(dimension) }, dimensions: { [PREVIEW]: dimension }, types: { [PREVIEW]: own } };
}
/** All files a world is made of, with some more. */
export const withFiles = <T extends { dimensions: Record<string, Obj>; types: Record<string, Obj>; biomes: Record<string, Obj> }>(all: T, more: { dimensions?: Record<string, Obj>; types?: Record<string, Obj>; biomes?: Record<string, Obj> }): T => ({ ...all, dimensions: { ...all.dimensions, ...more.dimensions }, types: { ...all.types, ...more.types }, biomes: { ...all.biomes, ...more.biomes } });
