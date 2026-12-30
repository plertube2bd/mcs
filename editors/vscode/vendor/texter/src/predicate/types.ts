/** The types of conditions in the groups the list of new conditions shows them in. */
export const CATEGORIES: [string, string[]][] = [
  ['logic', ['all_of', 'any_of', 'inverted', 'alternative', 'reference']],
  ['entity', ['entity_properties', 'entity_scores', 'damage_source_properties', 'killed_by_player']],
  ['world', ['location_check', 'weather_check', 'time_check', 'environment_attribute_check', 'match_block', 'block_state_property', 'survives_explosion']],
  ['item', ['match_tool', 'table_bonus', 'enchantment_active_check']],
  ['number', ['random_chance', 'random_chance_with_looting', 'random_chance_with_enchanted_bonus', 'value_check', 'int_value_check', 'float_value_check']],
];
/** Conditions a newer version may have come last. */
export const OTHER = 'other';
/** Those of world generation. */
const WORLD: Record<string, [string, string[]][]> = {
  block: [
    ['logic', ['all_of', 'any_of', 'not', 'true']],
    ['block', ['matching_blocks', 'matching_block_tag', 'matching_fluids', 'would_survive', 'solid', 'replaceable', 'has_sturdy_face', 'unobstructed', 'volume_match']],
    ['place', ['matching_biomes', 'height_range', 'below_heightmap', 'inside_world_bounds']],
  ],
  rule: [['logic', ['all_of', 'any_of', 'not', 'always_true']], ['block', ['tag_match', 'block_match', 'blockstate_match', 'random_block_match', 'random_blockstate_match']], ['place', ['height_match']]],
};
export const categoriesOf = (dialect: string) => WORLD[dialect] ?? CATEGORIES;
export const categoryOf = (type: string, dialect = 'loot') => categoriesOf(dialect).find(([, types]) => types.includes(type))?.[0] ?? OTHER;
