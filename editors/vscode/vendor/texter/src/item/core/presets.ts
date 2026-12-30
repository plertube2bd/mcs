// Sensible starting values for components. Anything that does not validate in the selected
// version is skipped, so entries may list several alternatives (newest first).
import type { Engine } from './engine.ts';
import { short } from './data.ts';
import { clone, type Obj, type Val } from './value.ts';

const text = (s: string, extra: Obj = {}): Val[] => [{ text: s, ...extra }, JSON.stringify({ text: s, ...extra })];

const PRESETS: Record<string, Val[]> = {
	attack_range: [{ max_reach: 4.5 }],
	attribute_modifiers: [
		[{ type: 'minecraft:attack_damage', id: 'example:attack_damage', amount: 5, operation: 'add_value', slot: 'mainhand' }],
		{ modifiers: [{ type: 'minecraft:generic.attack_damage', id: 'example:attack_damage', amount: 5, operation: 'add_value', slot: 'mainhand' }] },
		{ modifiers: [{ type: 'minecraft:generic.attack_damage', uuid: [0, 0, 0, 1], name: 'attack_damage', amount: 5, operation: 'add_value', slot: 'mainhand' }] },
	],
	banner_patterns: [[{ pattern: 'minecraft:stripe_bottom', color: 'red' }]],
	base_color: ['red'],
	blocks_attacks: [{ block_delay_seconds: 0.25, damage_reductions: [{ base: 0, factor: 1 }], item_damage: { threshold: 3, base: 1, factor: 1 }, block_sound: 'minecraft:item.shield.block', disabled_sound: 'minecraft:item.shield.break' }],
	break_sound: ['minecraft:entity.item.break'],
	brewing_fuel: [{ uses: 20, speed_multiplier: 1 }],
	bundle_contents: [[{ id: 'minecraft:stone', count: 1 }]],
	can_break: [[{ blocks: 'minecraft:stone' }], { predicates: [{ blocks: 'minecraft:stone' }] }],
	can_place_on: [[{ blocks: 'minecraft:stone' }], { predicates: [{ blocks: 'minecraft:stone' }] }],
	charged_projectiles: [[{ id: 'minecraft:arrow', count: 1 }]],
	consumable: [{ consume_seconds: 1.6, animation: 'eat' }],
	container: [[{ slot: 0, item: { id: 'minecraft:stone', count: 1 } }]],
	container_loot: [{ loot_table: 'minecraft:chests/simple_dungeon' }],
	cooking_fuel: [{ burn_time: 200, speed_multiplier: 1 }],
	custom_data: [{ example: { id: 'my_item' } }],
	custom_model_data: [{ strings: ['example'] }, 1],
	custom_name: text('Name'),
	item_name: text('Name'),
	lore: [[text('Description')[0]], [text('Description')[1]]],
	damage: [0],
	damage_resistant: [{ types: '#minecraft:is_fire' }],
	death_protection: [{ death_effects: [{ type: 'minecraft:clear_all_effects' }] }],
	dyed_color: [16711680, { rgb: 16711680 }],
	enchantable: [{ value: 10 }],
	enchantments: [{ 'minecraft:sharpness': 1 }, { levels: { 'minecraft:sharpness': 1 } }],
	stored_enchantments: [{ 'minecraft:sharpness': 1 }, { levels: { 'minecraft:sharpness': 1 } }],
	entity_data: [{ id: 'minecraft:pig' }],
	equippable: [{ slot: 'head' }],
	fireworks: [{ flight_duration: 1, explosions: [{ shape: 'small_ball', colors: [16711680] }] }],
	firework_explosion: [{ shape: 'small_ball', colors: [16711680] }],
	food: [{ nutrition: 4, saturation: 2.4 }],
	item_model: ['minecraft:diamond'],
	jukebox_playable: ['minecraft:cat', { song: 'minecraft:cat' }],
	kinetic_weapon: [{ delay_ticks: 10, damage_conditions: { max_duration_ticks: 200, min_relative_speed: 4.6 } }],
	lodestone_tracker: [{ target: { pos: [0, 64, 0], dimension: 'minecraft:overworld' }, tracked: false }],
	map_decorations: [{ target: { type: 'minecraft:target_x', x: 0, z: 0, rotation: 0 } }],
	max_damage: [100],
	max_stack_size: [64],
	minimum_attack_charge: [1],
	ominous_bottle_amplifier: [0],
	potion_contents: [{ potion: 'minecraft:swiftness' }],
	potion_duration_scale: [1],
	profile: [{ name: 'Steve' }],
	rarity: ['rare'],
	recipes: [['minecraft:stick']],
	repairable: [{ items: 'minecraft:diamond' }],
	suspicious_stew_effects: [[{ id: 'minecraft:speed', duration: 160 }]],
	swing_animation: [{ type: 'whack', duration: 6 }],
	attack_animation: [{ type: 'whack', duration: 6 }],
	interact_animation: [{ type: 'whack', duration: 6 }],
	tool: [{ rules: [{ blocks: '#minecraft:mineable/pickaxe', speed: 6, correct_for_drops: true }], default_mining_speed: 1, damage_per_block: 1 }],
	tooltip_display: [{ hidden_components: ['minecraft:attribute_modifiers'] }],
	tooltip_style: ['example:my_tooltip'],
	trim: [{ material: 'minecraft:diamond', pattern: 'minecraft:coast' }],
	use_cooldown: [{ seconds: 1 }],
	use_effects: [{ speed_multiplier: 0.2 }],
	use_remainder: [{ id: 'minecraft:bowl', count: 1 }],
	weapon: [{ item_damage_per_attack: 1 }],
	writable_book_content: [{ pages: ['Content'] }],
	written_book_content: [
		{ title: 'Title', author: 'Author', pages: [{ text: 'Content' }] },
		{ title: 'Title', author: 'Author', pages: ['{"text":"Content"}'] },
	],
	sign_text_front: [{ messages: ['', '', '', ''] }],
	sign_text_back: [{ messages: ['', '', '', ''] }],
};

/** Initial value for a newly added component: preset if valid, otherwise generated from the schema. */
export function initialValue(engine: Engine, id: string, components: Obj, itemId?: string): Val {
	const ref = engine.component(id, components, itemId);
	if (!ref) return {};
	for (const p of PRESETS[short(id)] ?? []) if (!engine.validate(ref, p).length) return clone(p);
	return engine.generate(ref);
}
export const presetIds = Object.keys(PRESETS);
