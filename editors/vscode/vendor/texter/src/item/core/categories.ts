// The category of each component; their names and descriptions are in lang/en_us.json and lang/ko_kr.json.

export const CATEGORY_LIST = ['display', 'durability', 'combat', 'equip', 'use', 'enchant', 'contents', 'block', 'entity', 'misc'] as const;
export type Category = typeof CATEGORY_LIST[number];

export const CATEGORY: Record<string, Category> = {
	custom_name: 'display', item_name: 'display', lore: 'display', rarity: 'display', item_model: 'display', custom_model_data: 'display', tooltip_display: 'display', tooltip_style: 'display', hide_tooltip: 'display', hide_additional_tooltip: 'display', enchantment_glint_override: 'display', dyed_color: 'display', map_color: 'display',
	max_stack_size: 'durability', max_damage: 'durability', damage: 'durability', unbreakable: 'durability', repairable: 'durability', repair_cost: 'durability', break_sound: 'durability',
	attribute_modifiers: 'combat', weapon: 'combat', attack_range: 'combat', minimum_attack_charge: 'combat', damage_type: 'combat', blocks_attacks: 'combat', kinetic_weapon: 'combat', piercing_weapon: 'combat', swing_animation: 'combat', attack_animation: 'combat', interact_animation: 'combat', intangible_projectile: 'combat', charged_projectiles: 'combat', death_protection: 'combat', damage_resistant: 'combat', fire_resistant: 'combat',
	equippable: 'equip', glider: 'equip', trim: 'equip', mob_visibility: 'equip',
	food: 'use', consumable: 'use', use_cooldown: 'use', use_remainder: 'use', use_effects: 'use', potion_contents: 'use', potion_duration_scale: 'use', suspicious_stew_effects: 'use', ominous_bottle_amplifier: 'use', tool: 'use', instrument: 'use', jukebox_playable: 'use', lodestone_tracker: 'use', cooking_fuel: 'use', brewing_fuel: 'use', compostable: 'use', villager_food: 'use', dispense_behavior: 'use', block_transformer: 'use',
	enchantments: 'enchant', stored_enchantments: 'enchant', enchantable: 'enchant', provides_trim_material: 'enchant', provides_banner_patterns: 'enchant', provides_pottery_pattern: 'enchant', dye: 'enchant', recipes: 'enchant',
	container: 'contents', container_loot: 'contents', bundle_contents: 'contents', lock: 'contents', written_book_content: 'contents', writable_book_content: 'contents', fireworks: 'contents', firework_explosion: 'contents', map_id: 'contents', map_decorations: 'contents', profile: 'contents',
	can_break: 'block', can_place_on: 'block', block_state: 'block', block_entity_data: 'block', banner_patterns: 'block', base_color: 'block', bees: 'block', pot_decorations: 'block', note_block_sound: 'block', debug_stick_state: 'block', sign_text_front: 'block', sign_text_back: 'block', waxed: 'block',
	entity_data: 'entity', bucket_entity_data: 'entity', sulfur_cube_content: 'entity',
	custom_data: 'misc',
};
