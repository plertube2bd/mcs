/**
 * The criteria triggers of advancements and their conditions, by version.
 * Written from java/data/advancement/trigger.mcdoc of https://github.com/SpyglassMC/vanilla-mcdoc (MIT).
 * Only versions from 1.20.5 on are covered, as elsewhere in this extension.
 */
import { L, type Text } from './texts.ts';
import { atLeast } from './versions.ts';

export type FieldKind =
  /** An entity predicate: JSON before 26.3, a predicate (ID or inline) since. */
  | 'entity'
  /** A list of those. */
  | 'entities'
  /** A location predicate in its advancement form: loot conditions, or since 26.3 a predicate. */
  | 'location'
  /** A plain location predicate object. */
  | 'locationObject'
  | 'item'
  | 'items'
  | 'int'
  /** A number, or {min, max}: written as 5, 1..3, 2.., ..4 */
  | 'intRange'
  | 'doubleRange'
  /** One ID of a registry. */
  | 'id'
  /** One or more IDs or a #tag (the list references of 26.3). */
  | 'idList'
  /** Any other JSON. */
  | 'json';

export interface Field {
  key: string;
  kind: FieldKind;
  /** For id and idList. */
  registry?: string;
  since?: string;
  until?: string;
  required?: boolean;
  /** [Korean, English] */
  doc?: Text;
}

export interface Trigger {
  id: string;
  since?: string;
  until?: string;
  doc: Text;
  fields: Field[];
}

const player: Field = { key: 'player', kind: 'entity', doc: L('advancement.thePlayerWhoMust') };
const blockState: Field[] = [
  { key: 'block', kind: 'id', registry: 'block', until: '26.3' },
  { key: 'blocks', kind: 'idList', registry: 'block', since: '26.3' },
  { key: 'state', kind: 'json', doc: L('advancement.blockStates') },
];
const location: Field = { key: 'location', kind: 'location' };
const distance: Field[] = [
  { key: 'start_position', kind: 'locationObject', doc: L('advancement.whereThePlayerStarted') },
  { key: 'distance', kind: 'json', doc: L('advancement.distance') },
];
const itemUse: Field[] = [player, location];
const killed: Field[] = [player, { key: 'entity', kind: 'entity' }, { key: 'killing_blow', kind: 'json', doc: L('advancement.damageSourcePredicate') }];
const pickedUp: Field[] = [player, { key: 'item', kind: 'item' }, { key: 'entity', kind: 'entity' }];
const interact: Field[] = [player, { key: 'item', kind: 'item' }, { key: 'entity', kind: 'entity' }];
const recipeCrafted: Field[] = [
  player,
  { key: 'recipe_id', kind: 'id', registry: 'recipe', until: '26.3', required: true },
  { key: 'recipes', kind: 'idList', registry: 'recipe', since: '26.3', required: true },
  { key: 'ingredients', kind: 'items', doc: L('advancement.ingredients1To9') },
];
const arrow: Field[] = [
  player,
  { key: 'unique_entity_types', kind: 'intRange', doc: L('advancement.differentEntityTypesKilled') },
  { key: 'fired_from_weapon', kind: 'item', since: '1.21.2' },
  { key: 'victims', kind: 'entities' },
];

export const TRIGGERS: Trigger[] = [
  { id: 'allay_drop_item_on_block', doc: L('advancement.trigger.allay_drop_item_on_block'), fields: itemUse },
  { id: 'any_block_use', doc: L('advancement.trigger.any_block_use'), fields: itemUse },
  { id: 'avoid_vibration', doc: L('advancement.trigger.avoid_vibration'), fields: [player] },
  { id: 'bee_nest_destroyed', doc: L('advancement.trigger.bee_nest_destroyed'), fields: [
    player, ...blockState.filter(f => f.key !== 'state'), { key: 'state', kind: 'json', since: '26.3' },
    { key: 'num_bees_inside', kind: 'int', doc: L('advancement.beesThatWereInside') }, { key: 'item', kind: 'item' },
  ] },
  { id: 'bred_animals', doc: L('advancement.trigger.bred_animals'), fields: [player, { key: 'parent', kind: 'entity' }, { key: 'partner', kind: 'entity' }, { key: 'child', kind: 'entity' }] },
  { id: 'brewed_potion', doc: L('advancement.trigger.brewed_potion'), fields: [
    player, { key: 'potion', kind: 'id', registry: 'potion', until: '26.3' }, { key: 'potion', kind: 'json', since: '26.3', doc: L('advancement.potionsPredicate') },
  ] },
  { id: 'changed_dimension', doc: L('advancement.trigger.changed_dimension'), fields: [player, { key: 'from', kind: 'id', registry: 'dimension' }, { key: 'to', kind: 'id', registry: 'dimension' }] },
  { id: 'channeled_lightning', doc: L('advancement.trigger.channeled_lightning'), fields: [player, { key: 'victims', kind: 'entities' }] },
  { id: 'construct_beacon', doc: L('advancement.trigger.construct_beacon'), fields: [player, { key: 'level', kind: 'intRange', doc: L('advancement.tierOfTheBase') }] },
  { id: 'consume_item', doc: L('advancement.trigger.consume_item'), fields: [player, { key: 'item', kind: 'item' }] },
  { id: 'crafter_recipe_crafted', doc: L('advancement.trigger.crafter_recipe_crafted'), fields: recipeCrafted },
  { id: 'cured_zombie_villager', doc: L('advancement.trigger.cured_zombie_villager'), fields: [player, { key: 'zombie', kind: 'entity' }, { key: 'villager', kind: 'entity' }] },
  { id: 'default_block_use', doc: L('advancement.trigger.default_block_use'), fields: itemUse },
  { id: 'effects_changed', doc: L('advancement.trigger.effects_changed'), fields: [player, { key: 'effects', kind: 'json', doc: L('advancement.effects') }, { key: 'source', kind: 'entity' }] },
  { id: 'enchanted_item', doc: L('advancement.trigger.enchanted_item'), fields: [player, { key: 'item', kind: 'item' }, { key: 'levels', kind: 'intRange' }] },
  { id: 'enter_block', doc: L('advancement.trigger.enter_block'), fields: [player, ...blockState] },
  { id: 'entity_hurt_player', doc: L('advancement.trigger.entity_hurt_player'), fields: [player, { key: 'damage', kind: 'json', doc: L('advancement.damagePredicate') }] },
  { id: 'entity_killed_player', doc: L('advancement.trigger.entity_killed_player'), fields: killed },
  { id: 'fall_after_explosion', doc: L('advancement.trigger.fall_after_explosion'), fields: [player, ...distance, { key: 'cause', kind: 'entity' }] },
  { id: 'fall_from_height', doc: L('advancement.trigger.fall_from_height'), fields: [player, ...distance] },
  { id: 'filled_bucket', doc: L('advancement.trigger.filled_bucket'), fields: [player, { key: 'item', kind: 'item' }] },
  { id: 'fishing_rod_hooked', doc: L('advancement.trigger.fishing_rod_hooked'), fields: [player, { key: 'entity', kind: 'entity' }, { key: 'item', kind: 'item' }, { key: 'rod', kind: 'item' }] },
  { id: 'hero_of_the_village', doc: L('advancement.trigger.hero_of_the_village'), fields: [player] },
  { id: 'impossible', doc: L('advancement.trigger.impossible'), fields: [] },
  { id: 'inventory_changed', doc: L('advancement.trigger.inventory_changed'), fields: [
    player, { key: 'slots', kind: 'json', doc: L('advancement.slots') }, { key: 'items', kind: 'items' },
  ] },
  { id: 'item_durability_changed', doc: L('advancement.trigger.item_durability_changed'), fields: [player, { key: 'delta', kind: 'intRange' }, { key: 'durability', kind: 'intRange' }, { key: 'item', kind: 'item' }] },
  { id: 'item_used_on_block', doc: L('advancement.trigger.item_used_on_block'), fields: itemUse },
  { id: 'kill_mob_near_sculk_catalyst', doc: L('advancement.trigger.kill_mob_near_sculk_catalyst'), fields: killed },
  { id: 'killed_by_arrow', since: '1.21.2', doc: L('advancement.trigger.killed_by_arrow'), fields: arrow },
  { id: 'killed_by_crossbow', until: '1.21.2', doc: L('advancement.trigger.killed_by_crossbow'), fields: arrow },
  { id: 'levitation', doc: L('advancement.trigger.levitation'), fields: [player, { key: 'distance', kind: 'json' }, { key: 'duration', kind: 'intRange' }] },
  { id: 'lightning_strike', doc: L('advancement.trigger.lightning_strike'), fields: [player, { key: 'lightning', kind: 'entity' }, { key: 'bystander', kind: 'entity' }] },
  { id: 'location', doc: L('advancement.trigger.location'), fields: [player] },
  { id: 'nether_travel', doc: L('advancement.trigger.nether_travel'), fields: [player, ...distance] },
  { id: 'placed_block', doc: L('advancement.trigger.placed_block'), fields: itemUse },
  { id: 'player_generates_container_loot', doc: L('advancement.trigger.player_generates_container_loot'), fields: [
    player, { key: 'loot_table', kind: 'id', registry: 'loot_table', until: '26.3', required: true }, { key: 'loot_tables', kind: 'idList', registry: 'loot_table', since: '26.3', required: true },
  ] },
  { id: 'player_hurt_entity', doc: L('advancement.trigger.player_hurt_entity'), fields: [player, { key: 'damage', kind: 'json' }, { key: 'entity', kind: 'entity' }] },
  { id: 'player_interacted_with_entity', doc: L('advancement.trigger.player_interacted_with_entity'), fields: interact },
  { id: 'player_killed_entity', doc: L('advancement.trigger.player_killed_entity'), fields: killed },
  { id: 'player_sheared_equipment', since: '1.21.6', doc: L('advancement.trigger.player_sheared_equipment'), fields: interact },
  { id: 'recipe_crafted', doc: L('advancement.trigger.recipe_crafted'), fields: recipeCrafted },
  { id: 'recipe_unlocked', doc: L('advancement.trigger.recipe_unlocked'), fields: [
    player, { key: 'recipe', kind: 'id', registry: 'recipe', until: '26.3', required: true }, { key: 'recipes', kind: 'idList', registry: 'recipe', since: '26.3', required: true },
  ] },
  { id: 'ride_entity_in_lava', doc: L('advancement.trigger.ride_entity_in_lava'), fields: [player, ...distance] },
  { id: 'shot_crossbow', doc: L('advancement.trigger.shot_crossbow'), fields: [player, { key: 'item', kind: 'item' }] },
  { id: 'slept_in_bed', doc: L('advancement.trigger.slept_in_bed'), fields: [player] },
  { id: 'slide_down_block', doc: L('advancement.trigger.slide_down_block'), fields: [player, ...blockState] },
  { id: 'spear_mobs', since: '1.21.11', doc: L('advancement.trigger.spear_mobs'), fields: [player, { key: 'count', kind: 'int', doc: L('advancement.minimumMobCount') }] },
  { id: 'started_riding', doc: L('advancement.trigger.started_riding'), fields: [player] },
  { id: 'summoned_entity', doc: L('advancement.trigger.summoned_entity'), fields: [player, { key: 'entity', kind: 'entity' }] },
  { id: 'tame_animal', doc: L('advancement.trigger.tame_animal'), fields: [player, { key: 'entity', kind: 'entity' }] },
  { id: 'target_hit', doc: L('advancement.trigger.target_hit'), fields: [player, { key: 'projectile', kind: 'entity' }, { key: 'signal_strength', kind: 'intRange' }] },
  { id: 'thrown_item_picked_up_by_entity', doc: L('advancement.trigger.thrown_item_picked_up_by_entity'), fields: pickedUp },
  { id: 'thrown_item_picked_up_by_player', doc: L('advancement.trigger.thrown_item_picked_up_by_player'), fields: pickedUp },
  { id: 'tick', doc: L('advancement.trigger.tick'), fields: [player] },
  { id: 'used_ender_eye', doc: L('advancement.trigger.used_ender_eye'), fields: [player, { key: 'distance', kind: 'doubleRange' }] },
  { id: 'used_totem', doc: L('advancement.trigger.used_totem'), fields: [player, { key: 'item', kind: 'item' }] },
  { id: 'using_item', doc: L('advancement.trigger.using_item'), fields: [player, { key: 'item', kind: 'item' }] },
  { id: 'villager_trade', doc: L('advancement.trigger.villager_trade'), fields: [player, { key: 'villager', kind: 'entity' }, { key: 'item', kind: 'item' }] },
  { id: 'voluntary_exile', doc: L('advancement.trigger.voluntary_exile'), fields: [player] },
];

const inRange = (version: string, x: { since?: string; until?: string }) =>
  (!x.since || atLeast(version, x.since)) && (!x.until || !atLeast(version, x.until));

export function triggersFor(version: string): Trigger[] {
  return TRIGGERS.filter(t => inRange(version, t));
}

export function triggerFor(version: string, id: string): Trigger | undefined {
  const bare = id.replace(/^minecraft:/, '');
  return TRIGGERS.find(t => t.id === bare && inRange(version, t)) ?? TRIGGERS.find(t => t.id === bare);
}

export function fieldsFor(version: string, trigger: Trigger): Field[] {
  return trigger.fields.filter(f => inRange(version, f));
}

/** Commonly used, shown as quick buttons. */
export const COMMON = ['impossible', 'inventory_changed', 'tick', 'location', 'player_killed_entity', 'consume_item', 'placed_block', 'recipe_unlocked'];
