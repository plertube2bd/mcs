/** The functions of item modifiers by what they are for, in the order of the list. A function of none is under `other`. */
export const CATEGORIES: [string, string[]][] = [
  ['basic', ['set_count', 'limit_count', 'set_item', 'set_components', 'set_damage', 'set_custom_data', 'set_nbt', 'set_custom_model_data', 'toggle_tooltips', 'discard']],
  ['text', ['set_name', 'set_lore', 'copy_name', 'set_book_cover', 'set_written_book_pages', 'set_writable_book_pages']],
  ['enchant', ['enchant_randomly', 'enchant_with_levels', 'set_enchantments', 'set_attributes']],
  ['special', ['set_potion', 'set_random_potion', 'set_stew_effect', 'set_ominous_bottle_amplifier', 'set_banner_pattern', 'set_random_dyes', 'set_fireworks', 'set_firework_explosion', 'set_instrument', 'fill_player_head', 'exploration_map']],
  ['contents', ['set_contents', 'modify_contents', 'set_loot_table']],
  ['loot', ['apply_bonus', 'enchanted_count_increase', 'looting_enchant', 'explosion_decay', 'furnace_smelt']],
  ['copy', ['copy_components', 'copy_custom_data', 'copy_nbt', 'copy_state']],
  ['flow', ['filtered', 'sequence', 'reference']],
];
export const OTHER = 'other';
export const categoryOf = (type: string) => CATEGORIES.find(([, list]) => list.includes(type))?.[0] ?? OTHER;
