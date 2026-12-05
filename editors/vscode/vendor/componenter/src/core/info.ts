// Names, descriptions and categories of components.
import { language } from './i18n.ts';
import { CATEGORIES_KO, infoKo, type Category } from './ko.ts';

export type { Category } from './ko.ts';
export interface Info { name: string; desc: string; cat: Category }

const CATEGORIES_EN: Record<Category, string> = {
	display: 'Name & display', durability: 'Durability & stacking', combat: 'Combat', equip: 'Equipment', use: 'Food & use', enchant: 'Enchanting & crafting', contents: 'Contents', block: 'Blocks', entity: 'Entities', misc: 'Other',
};
export const categories = (): Record<Category, string> => (language() === 'ko' ? CATEGORIES_KO : CATEGORIES_EN);

const EN: Record<string, string> = {
	custom_name: 'A name like one given in an anvil: shown in italics and can be changed in an anvil.',
	item_name: 'Replaces the default name of the item. Cannot be removed in an anvil and is not shown in italics.',
	lore: 'Lines of description shown in the tooltip.',
	rarity: 'Determines the default color of the name.',
	item_model: 'ID of the item model definition to show.',
	custom_model_data: 'Values used by item models of a resource pack.',
	tooltip_display: 'Hides the whole tooltip or the parts of certain components.',
	tooltip_style: 'Changes the background and border textures of the tooltip.',
	hide_tooltip: 'Hides the tooltip completely.',
	hide_additional_tooltip: 'Hides additional descriptions of certain items.',
	enchantment_glint_override: 'Forces the enchantment glint on or off.',
	dyed_color: 'Color of dyeable items such as leather armor.',
	map_color: 'Color of the markings on the map item.',
	max_stack_size: 'How many of the item fit in a slot. Must be 1 together with durability.',
	max_damage: 'Durability of the item. Needs damage, and max_stack_size must be 1.',
	damage: 'Durability that was already used up.',
	unbreakable: 'The item does not lose durability.',
	repairable: 'Materials that repair the item in an anvil.',
	repair_cost: 'Additional experience levels for anvil operations.',
	break_sound: 'Sound played when the item breaks.',
	attribute_modifiers: 'Changes attack damage, armor, movement speed and more. Replaces the default attributes of the item.',
	weapon: 'Durability lost per attack and how long shields are disabled.',
	attack_range: 'Minimum and maximum distance of attacks.',
	minimum_attack_charge: 'Part of the attack charge that is required to attack.',
	damage_type: 'Damage type of attacks with this item.',
	blocks_attacks: 'Lets the item block attacks like a shield.',
	kinetic_weapon: 'Deals damage based on movement speed, like a spear.',
	piercing_weapon: 'Attacks by stabbing through several targets.',
	swing_animation: 'Animation when attacking or interacting.',
	attack_animation: 'Animation when attacking.',
	interact_animation: 'Animation when interacting.',
	intangible_projectile: 'The fired projectile can only be picked up in creative mode.',
	charged_projectiles: 'Projectiles loaded in a crossbow.',
	death_protection: 'Protects from death like a totem of undying.',
	damage_resistant: 'The item is not destroyed by certain damage.',
	fire_resistant: 'The item does not burn in fire or lava.',
	equippable: 'Lets the item be worn in a slot. Requires slot.',
	glider: 'Lets the wearer glide like with an elytra. Needs equippable.',
	trim: 'Material and pattern of an armor trim.',
	mob_visibility: 'Changes the distance from which certain mobs notice the wearer.',
	food: 'Hunger and saturation restored by eating. Needs consumable since 1.21.2.',
	consumable: 'Lets the item be eaten or drunk.',
	use_cooldown: 'Time until the item can be used again.',
	use_remainder: 'Item that is left after use.',
	use_effects: 'Movement speed and sprinting while using the item.',
	potion_contents: 'Potion type, color and effects.',
	potion_duration_scale: 'Scales the duration of potion effects.',
	suspicious_stew_effects: 'Effects of a suspicious stew.',
	ominous_bottle_amplifier: 'Level of the Bad Omen effect.',
	tool: 'Mining speed and drops by block.',
	instrument: 'Sound of a goat horn.',
	jukebox_playable: 'Lets the item be played in a jukebox.',
	lodestone_tracker: 'Location a compass points to.',
	cooking_fuel: 'Burn time as furnace fuel.',
	brewing_fuel: 'Uses as brewing stand fuel.',
	compostable: 'Lets the item be composted.',
	villager_food: 'Nutrition for villagers.',
	dispense_behavior: 'What happens when the item is dispensed.',
	block_transformer: 'Transforms blocks the item is used on.',
	enchantments: 'Enchantments of the item and their levels.',
	stored_enchantments: 'Enchantments stored in an enchanted book.',
	enchantable: 'Enchantability in an enchanting table.',
	provides_trim_material: 'Lets the item be used as an armor trim material.',
	provides_banner_patterns: 'Lets the item be used in the pattern slot of a loom.',
	provides_pottery_pattern: 'Lets the item be used as a pattern of a decorated pot.',
	dye: 'Color of the item as a dye.',
	recipes: 'Recipes unlocked by a knowledge book.',
	container: 'Items in a chest, shulker box or other container.',
	container_loot: 'Loot table that fills the container when it is first opened.',
	bundle_contents: 'Items in a bundle.',
	lock: 'The container can only be opened while holding a matching item.',
	written_book_content: 'Title, author and pages. Requires title and author.',
	writable_book_content: 'Pages of a book and quill.',
	fireworks: 'Flight duration and explosions of a firework rocket.',
	firework_explosion: 'Shape and colors of a firework star.',
	map_id: 'Number of the map to show.',
	map_decorations: 'Icons shown on the map.',
	profile: 'Skin of a player head.',
	custom_data: 'Free data that is not used by the game. Useful to tell items apart.',
	can_break: 'Blocks that can be broken in adventure mode.',
	can_place_on: 'Blocks this can be placed on in adventure mode.',
	block_state: 'State of the placed block.',
	block_entity_data: 'NBT of the placed block.',
	banner_patterns: 'Patterns of a banner or shield.',
	base_color: 'Base color of a shield.',
	bees: 'Bees in a hive.',
	pot_decorations: 'Patterns on the four sides of a decorated pot.',
	note_block_sound: 'Sound of a note block below this head.',
	debug_stick_state: 'Property selected by the debug stick for each block.',
	sign_text_front: 'Text on the front of a sign. Requires four lines.',
	sign_text_back: 'Text on the back of a sign. Requires four lines.',
	waxed: 'The block is placed waxed.',
	entity_data: 'NBT of the spawned entity. Requires id.',
	bucket_entity_data: 'NBT of the entity in a bucket.',
	sulfur_cube_content: 'Item held by a sulfur cube.',
};

const words = (s: string) => s.replace(/_/g, ' ');
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export function info(id: string): Info | undefined {
	const ko = infoKo(id);
	if (!ko || language() === 'ko') return ko;
	const [mob, part] = id.split('/');
	if (part) return { cat: ko.cat, name: capital(`${words(mob)} ${words(part)}`), desc: `${capital(words(part))} of the spawned or placed ${words(mob)}.` };
	return { cat: ko.cat, name: capital(words(id)), desc: EN[id] ?? '' };
}
