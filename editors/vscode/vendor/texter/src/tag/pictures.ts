/** What stands for an ID in a picture: items, whose models are drawn as in the inventory, or textures. Nothing of VS Code here. */
const BLOCKS: Record<string, string> = {
  water: 'water_bucket', lava: 'lava_bucket', bubble_column: 'water_bucket', powder_snow: 'powder_snow_bucket', redstone_wire: 'redstone', tripwire: 'string', wheat: 'wheat', carrots: 'carrot', potatoes: 'potato', beetroots: 'beetroot',
  cocoa: 'cocoa_beans', sweet_berry_bush: 'sweet_berries', cave_vines: 'glow_berries', cave_vines_plant: 'glow_berries', melon_stem: 'melon_seeds', attached_melon_stem: 'melon_seeds', pumpkin_stem: 'pumpkin_seeds', attached_pumpkin_stem: 'pumpkin_seeds',
  torchflower_crop: 'torchflower_seeds', pitcher_crop: 'pitcher_pod', kelp_plant: 'kelp', bamboo_sapling: 'bamboo', tall_seagrass: 'seagrass', piston_head: 'piston', moving_piston: 'piston', big_dripleaf_stem: 'big_dripleaf',
  weeping_vines_plant: 'weeping_vines', twisting_vines_plant: 'twisting_vines', candle_cake: 'cake',
};
const ENTITIES: Record<string, string> = {
  player: 'player_head', mannequin: 'player_head', eye_of_ender: 'ender_eye', fireball: 'fire_charge', small_fireball: 'fire_charge', dragon_fireball: 'dragon_breath', wither_skull: 'wither_skeleton_skull', spawner_minecart: 'minecart', leash_knot: 'lead',
  falling_block: 'sand', fishing_bobber: 'fishing_rod', experience_orb: 'experience_bottle', area_effect_cloud: 'lingering_potion', potion: 'splash_potion', giant: 'zombie_spawn_egg', evoker_fangs: 'evoker_spawn_egg', llama_spit: 'llama_spawn_egg',
  shulker_bullet: 'shulker_shell', lightning_bolt: 'lightning_rod', wind_charge: 'wind_charge', breeze_wind_charge: 'wind_charge', item: 'stick', item_display: 'item_frame', block_display: 'grass_block', text_display: 'oak_sign', ominous_item_spawner: 'trial_key',
};
const FLUIDS: Record<string, string> = { water: 'water_bucket', flowing_water: 'water_bucket', lava: 'lava_bucket', flowing_lava: 'lava_bucket', milk: 'milk_bucket' };

export type Candidate = { item: string; components?: Record<string, unknown> } | { texture: string };
/** In the order to try them. An empty list: such IDs have no picture, and get the icon of their registry. */
export function candidates(registry: string, id: string): Candidate[] {
  const [ns, path] = id.split(':'), item = (x: string): Candidate => ({ item: x.includes(':') ? x : `${ns}:${x}` }), texture = (x: string): Candidate => ({ texture: `assets/${ns}/textures/${x}.png` });
  switch (registry) {
    case 'item': return [item(path)];
    case 'block': return [
      ...(BLOCKS[path] ? [item(BLOCKS[path])] : []), item(path),
      ...(/wall_/.test(path) ? [item(path.replace('wall_', ''))] : []), ...(path.startsWith('potted_') ? [item(path.slice(7).replace(/azalea_bush$/, 'azalea'))] : []), ...(path.endsWith('_candle_cake') ? [item('cake')] : []), ...(path.endsWith('_cauldron') ? [item('cauldron')] : []),
      ...['', '_0', '_top', '_side', '_stage0'].map((x) => texture(`block/${path}${x}`)),
    ];
    case 'entity_type': return [...(ENTITIES[path] ? [item(ENTITIES[path])] : []), item(path + '_spawn_egg'), item(path), item('white_' + path)];
    case 'fluid': return FLUIDS[path] ? [item(FLUIDS[path])] : [];
    case 'enchantment': return [item('minecraft:enchanted_book')];
    case 'potion': return [{ item: 'minecraft:potion', components: { 'minecraft:potion_contents': { potion: id } } }];
    case 'mob_effect': return [texture(`mob_effect/${path}`)];
    case 'painting_variant': return [texture(`painting/${path}`)];
    case 'instrument': return [item('minecraft:goat_horn')];
    case 'jukebox_song': return [item('music_disc_' + path)];
    case 'trim_pattern': return [item(path + '_armor_trim_smithing_template')];
    case 'block_entity_type': return [item(path), item('oak_' + path), item('white_' + path)];
    default: return [];
  }
}

/** Where the language files of the game name an ID; in the order to try them. */
export function nameKeys(registry: string, id: string): string[] {
  const at = id.replace(':', '.').replace(/\//g, '.');
  const kinds: Record<string, string[]> = { item: ['item', 'block'], block: ['block'], fluid: ['block'], entity_type: ['entity'], enchantment: ['enchantment'], mob_effect: ['effect'], 'worldgen/biome': ['biome'], instrument: ['instrument'], jukebox_song: ['jukebox_song'], trim_material: ['trim_material'], trim_pattern: ['trim_pattern'], attribute: ['attribute.name'] };
  if (registry === 'painting_variant') return [`painting.${at}.title`];
  if (registry === 'villager_profession') return [`entity.minecraft.villager.${id.split(':')[1]}`];
  return (kinds[registry] ?? []).map((k) => `${k}.${at}`);
}
