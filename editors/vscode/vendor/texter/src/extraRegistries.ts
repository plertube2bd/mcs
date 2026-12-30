/**
 * The registries of the game that data/item/registries.json has not (types of conditions and providers, biomes,
 * structures, …): data/enchantment/registries.json, made by tools/enchantment/build-schema.mjs from misode/mcmeta for
 * the definitions of the enchantment, advancement and item component editors, by the same versions.
 */
export type RegistryFile = Record<string, { v: string; g: Record<string, string> }>;

/** Older names the definitions use for the same registries. */
const ALIASES: Record<string, string> = { biome: 'worldgen/biome', weighed_sound_event: 'sound_event' };

/** The registries of the item data with the others, and the older names of some. */
export function withExtraRegistries(reg: RegistryFile, extra: RegistryFile): RegistryFile {
  const out: RegistryFile = { ...extra, ...reg };
  for (const [name, same] of Object.entries(ALIASES)) if (!out[name] && out[same]) out[name] = out[same];
  return out;
}
