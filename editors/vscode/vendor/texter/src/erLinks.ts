/** Which editor edits the files of a registry. Nothing of VS Code here: the pages ask it too. */
/** `section`: what its command is called; `name`: as users know it; `blank`: it takes an empty file as a new one. */
export interface Link { section: string; name: string; blank: boolean }
const link = (section: string, name: string, blank = true): Link => ({ section, name, blank });
export const LINKS: Record<string, Link> = {
  loot_table: link('loots', 'LootER'), predicate: link('predicates', 'PredicatER'), item_modifier: link('modifiers', 'ModifiER'), enchantment: link('enchantments', 'EnchantER'), dialog: link('dialogs', 'DialogER'),
  recipe: link('recipes', 'RecipER', false), advancement: link('advancements', 'AdvancementER', false),
  timeline: link('timelines', 'TimelinER'), world_clock: link('timelines', 'TimelinER'),
  dimension_type: link('dimensionTypes', 'Dimension TypER'), dimension: link('dimensions', 'DimensionER'),
  'worldgen/biome': link('biomes', 'BiomER'), 'worldgen/configured_feature': link('features', 'FeaturER'), 'worldgen/feature': link('features', 'FeaturER'), 'worldgen/placed_feature': link('features', 'FeaturER'), 'worldgen/block_state_provider': link('features', 'FeaturER'),
  'worldgen/structure': link('structures', 'StructurER'), 'worldgen/structure_set': link('structures', 'StructurER'), 'worldgen/template_pool': link('structures', 'TemplatER'), 'worldgen/processor_list': link('structures', 'TemplatER'),
  'worldgen/noise': link('noises', 'NoisER'), 'worldgen/density_function': link('densities', 'DensitER'), 'worldgen/noise_settings': link('noiseSettings', 'Noise SettER'), 'worldgen/material_rule': link('noiseSettings', 'Noise SettER'), 'worldgen/material_condition': link('noiseSettings', 'Noise SettER'),
  'worldgen/configured_carver': link('carvers', 'CarvER'), 'worldgen/carver': link('carvers', 'CarvER'), 'worldgen/world_preset': link('presets', 'PresetER'), 'worldgen/flat_level_generator_preset': link('presets', 'PresetER'),
};
/** Before a registry where the file of an ID is meant, and not a tag: both go the same way through the pages. */
export const FILE = 'file:';
/** An ID that can have a file; a tag has a # and is none. */
export const isId = (v: unknown): v is string => typeof v === 'string' && /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(v);
/** The folders of a registry in a namespace, that of a version first: before 1.21 some had an s. */
const PLURAL = new Set(['loot_table', 'predicate', 'item_modifier', 'recipe', 'advancement']);
export const foldersOf = (registry: string, old: boolean): string[] => (!PLURAL.has(registry) ? [registry] : old ? [registry + 's', registry] : [registry, registry + 's']);
