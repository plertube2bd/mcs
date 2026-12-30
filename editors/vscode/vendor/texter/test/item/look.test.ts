import assert from 'node:assert';
import { test } from 'node:test';
import { look, texturesOf, type Assets, type Draw } from '../../src/item/core/look.ts';
import type { Obj } from '../../src/item/core/value.ts';

/** A few files of the game, as a resource pack would have them. */
function assets(files: Record<string, unknown>, lang: Record<string, string> = {}): Assets {
	return {
		json: async (p) => files[p] as any,
		texture: async (p) => (files[p] === 'png' ? { w: 16, h: 16, animated: false } : undefined),
		lang: async () => lang,
	};
}
const G = {
	'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated' },
	'assets/minecraft/models/item/handheld.json': { parent: 'item/generated' },
};
const flat = (d: Draw | undefined) => (d?.kind === 'flat' ? d.layers : assert.fail('not flat'));

test('a flat item, through its item definition and the parents of its model', async () => {
	const a = assets({ ...G,
		'assets/minecraft/items/diamond_sword.json': { model: { type: 'minecraft:model', model: 'minecraft:item/diamond_sword' } },
		'assets/minecraft/models/item/diamond_sword.json': { parent: 'minecraft:item/handheld', textures: { layer0: 'minecraft:item/diamond_sword' } },
		'assets/minecraft/textures/item/diamond_sword.png': 'png',
	}, { 'item.minecraft.diamond_sword': 'Diamond Sword' });
	const l = await look(a, { itemId: 'minecraft:diamond_sword', components: {} });
	assert.deepStrictEqual(flat(l.draws[0]), [{ tex: 'assets/minecraft/textures/item/diamond_sword.png', tint: undefined }]);
	assert.deepStrictEqual(l.name, [{ color: '#FFFFFF', text: 'Diamond Sword' }]);
	assert.ok(texturesOf(l).includes('assets/minecraft/textures/item/diamond_sword.png'));
});

test('item_model, a texture that is not there, and custom_model_data', async () => {
	const a = assets({ ...G,
		'assets/my/items/wand.json': { model: { type: 'minecraft:select', property: 'minecraft:custom_model_data', cases: [{ when: 'fire', model: { type: 'model', model: 'my:item/wand_fire' } }], fallback: { type: 'model', model: 'my:item/wand' } } },
		'assets/my/models/item/wand.json': { parent: 'item/generated', textures: { layer0: 'my:item/wand' } },
		'assets/my/models/item/wand_fire.json': { parent: 'item/generated', textures: { layer0: 'my:item/wand_fire' } },
		'assets/my/textures/item/wand.png': 'png',
	});
	const plain = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:item_model': 'my:wand' } });
	assert.strictEqual(flat(plain.draws[0])[0].tex, 'assets/my/textures/item/wand.png');
	// The fire model names a texture that does not exist: the missing texture.
	const fire = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:item_model': 'my:wand', 'minecraft:custom_model_data': { strings: ['fire'] } } as Obj });
	assert.strictEqual(flat(fire.draws[0])[0].tex, null);
	// A model that does not exist at all is shown as missing as well, as the game does.
	const none = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:item_model': 'my:nothing' } });
	assert.strictEqual(flat(none.draws[0])[0].tex, null);
});

test('trims are made from a palette, and leather is dyed', async () => {
	const a = assets({ ...G,
		'assets/minecraft/items/leather_chestplate.json': { model: { type: 'select', property: 'trim_material', cases: [{ when: 'minecraft:gold', model: { type: 'model', model: 'item/leather_chestplate_gold_trim', tints: [{ type: 'dye', default: -6265536 }] } }], fallback: { type: 'model', model: 'item/leather_chestplate', tints: [{ type: 'dye', default: -6265536 }] } } },
		'assets/minecraft/models/item/leather_chestplate_gold_trim.json': { parent: 'item/generated', textures: { layer0: 'item/leather_chestplate', layer1: 'item/leather_chestplate_overlay', layer2: 'trims/items/chestplate_trim_gold' } },
		'assets/minecraft/atlases/items.json': { sources: [{ type: 'paletted_permutations', palette_key: 'trim_base', permutations: { gold: 'trim/gold' }, textures: ['trims/items/chestplate_trim'] }] },
		'assets/minecraft/textures/item/leather_chestplate.png': 'png', 'assets/minecraft/textures/item/leather_chestplate_overlay.png': 'png',
	});
	const l = await look(a, { itemId: 'minecraft:leather_chestplate', components: { 'minecraft:trim': { material: 'minecraft:gold', pattern: 'minecraft:coast' }, 'minecraft:dyed_color': 0xff0000 } as Obj });
	const layers = flat(l.draws[0]);
	assert.strictEqual(layers[0].tint, 0xff0000);
	assert.deepStrictEqual(layers[2].tex, { permute: { base: 'assets/minecraft/textures/trims/items/chestplate_trim.png', key: 'assets/minecraft/textures/trim_base.png', palette: 'assets/minecraft/textures/trim/gold.png' } });
	assert.strictEqual(layers[2].tint, undefined);
	assert.ok(l.lines.some((line) => line[0].text.includes('gold')));
	const plain = await look(a, { itemId: 'minecraft:leather_chestplate', components: {} });
	assert.strictEqual(flat(plain.draws[0]).length, 1);
});

test('glint, rarity, custom names, lore and hidden tooltips', async () => {
	const a = assets({}, { 'enchantment.minecraft.sharpness': 'Sharpness', 'enchantment.level.5': 'V', 'item.minecraft.stick': 'Stick' });
	const ench = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:enchantments': { 'minecraft:sharpness': 5 }, 'minecraft:lore': ['{"text":"old","color":"gold"}', { text: 'new' }] } as Obj });
	assert.strictEqual(ench.glint, true);
	assert.strictEqual(ench.name[0].color, '#55FFFF'); // enchanted: rare
	assert.deepStrictEqual(ench.lines[0], [{ text: 'Sharpness V', color: '#AAAAAA' }]);
	assert.deepStrictEqual(ench.lines[1], [{ color: '#FFAA00', italic: true, text: 'old' }]);
	assert.deepStrictEqual(ench.lines[2], [{ color: '#AA00AA', italic: true, text: 'new' }]);
	const off = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:enchantments': { 'minecraft:sharpness': 1 }, 'minecraft:enchantment_glint_override': false } as Obj });
	assert.strictEqual(off.glint, false);
	const named = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:custom_name': { text: 'Wand', color: 'red' }, 'minecraft:rarity': 'epic' } as Obj });
	assert.deepStrictEqual(named.name, [{ color: '#FF5555', italic: true, text: 'Wand' }]);
	const book = await look(a, { itemId: 'minecraft:enchanted_book', components: {}, defaults: { 'minecraft:enchantment_glint_override': true } as Obj });
	assert.strictEqual(book.glint, true);
	const hidden = await look(a, { itemId: 'minecraft:stick', components: { 'minecraft:tooltip_display': { hide_tooltip: true, hidden_components: ['minecraft:lore'] }, 'minecraft:lore': ['x'] } as Obj });
	assert.strictEqual(hidden.hidden, true);
	assert.strictEqual(hidden.lines.length, 0);
});

test('block models, potion colours and the models of older versions', async () => {
	const a = assets({
		'assets/minecraft/items/stone.json': { model: { type: 'model', model: 'block/stone' } },
		'assets/minecraft/models/block/stone.json': { parent: 'block/cube_all', textures: { all: 'block/stone' } },
		'assets/minecraft/models/block/cube_all.json': { parent: 'block/block', elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#all' }, north: { texture: '#all', tintindex: 0 } } }] },
		'assets/minecraft/models/block/block.json': { display: { gui: { rotation: [30, 225, 0], scale: [0.625, 0.625, 0.625] } } },
		'assets/minecraft/textures/block/stone.png': 'png',
		'assets/minecraft/items/potion.json': { model: { type: 'model', model: 'item/potion', tints: [{ type: 'potion', default: -13083194 }] } },
		'assets/minecraft/models/item/potion.json': { parent: 'builtin/generated', textures: { layer0: 'item/potion_overlay', layer1: 'item/potion' } },
		// 1.21.3 and before: no item definitions
		'assets/minecraft/models/item/carrot_on_a_stick.json': { parent: 'builtin/generated', textures: { layer0: 'item/carrot_on_a_stick' }, overrides: [{ predicate: { custom_model_data: 7 }, model: 'item/seven' }] },
		'assets/minecraft/models/item/seven.json': { parent: 'builtin/generated', textures: { layer0: 'item/seven' } },
		'assets/minecraft/textures/item/seven.png': 'png',
	});
	const stone = (await look(a, { itemId: 'minecraft:stone', components: {} })).draws[0];
	assert.strictEqual(stone?.kind, 'model');
	if (stone?.kind === 'model') {
		assert.deepStrictEqual(stone.gui.rotation, [30, 225, 0]);
		assert.deepStrictEqual(stone.elements[0].faces.up!.uv, [0, 0, 16, 16]);
		assert.strictEqual(stone.elements[0].faces.up!.layers[0].tex, 'assets/minecraft/textures/block/stone.png');
	}
	const potion = await look(a, { itemId: 'minecraft:potion', components: { 'minecraft:potion_contents': { potion: 'minecraft:strong_poison' } } as Obj });
	assert.strictEqual(flat(potion.draws[0])[0].tint, 0x87a363);
	const water = await look(a, { itemId: 'minecraft:potion', components: { 'minecraft:potion_contents': 'minecraft:water' } as Obj });
	assert.strictEqual(flat(water.draws[0])[0].tint, 0x385dc6);
	const old = await look(a, { itemId: 'minecraft:carrot_on_a_stick', components: { 'minecraft:custom_model_data': 7 } as Obj });
	assert.strictEqual(flat(old.draws[0])[0].tex, 'assets/minecraft/textures/item/seven.png');
});

test('every line the game shows: attributes with the defaults of the item, effects, books, rockets, blocks', async () => {
	const lang = {
		'item.modifiers.mainhand': 'When in Main Hand:', 'attribute.name.attack_damage': 'Attack Damage', 'attribute.name.attack_speed': 'Attack Speed', 'attribute.name.armor': 'Armor',
		'attribute.modifier.equals.0': '%s %s', 'attribute.modifier.plus.0': '+%s %s', 'attribute.modifier.plus.1': '+%s%% %s', 'attribute.modifier.take.0': '-%s %s',
		'effect.minecraft.poison': 'Poison', 'potion.potency.1': 'II', 'potion.withAmplifier': '%s %s', 'potion.withDuration': '%s (%s)',
		'book.byAuthor': 'by %1$s', 'book.generation.0': 'Original', 'item.canBreak': 'Can break:', 'block.minecraft.stone': 'Stone',
		'item.minecraft.firework_rocket.flight': 'Flight Duration:', 'item.minecraft.firework_star.shape.star': 'Star-shaped',
	};
	const a = assets({}, lang);
	const text = (l: { lines: { text: string }[][] }) => l.lines.map((x) => x.map((s) => s.text).join(''));
	const sword = await look(a, {
		itemId: 'minecraft:diamond_sword', components: { 'minecraft:attribute_modifiers': [{ type: 'minecraft:armor', amount: 2, id: 'my:a', operation: 'add_value', slot: 'mainhand' }, { type: 'minecraft:attack_speed', amount: 0.5, id: 'my:b', operation: 'add_multiplied_base', slot: 'mainhand' }] } as Obj,
	});
	assert.deepStrictEqual(text(sword), ['', 'When in Main Hand:', '+2 Armor', '+50% Attack Speed']);
	const defaults = await look(a, {
		itemId: 'minecraft:diamond_sword', components: {},
		defaults: { 'minecraft:attribute_modifiers': [{ type: 'minecraft:attack_damage', amount: 6, id: 'minecraft:base_attack_damage', operation: 'add_value', slot: 'mainhand' }, { type: 'minecraft:attack_speed', amount: -2.4, id: 'minecraft:base_attack_speed', operation: 'add_value', slot: 'mainhand' }] } as Obj,
	});
	assert.deepStrictEqual(text(defaults), ['', 'When in Main Hand:', ' 7 Attack Damage', ' 1.6 Attack Speed']);
	assert.strictEqual(defaults.lines[2][0].color, '#00AA00');
	const potion = await look(a, { itemId: 'minecraft:potion', components: { 'minecraft:potion_contents': { potion: 'minecraft:strong_poison' } } as Obj });
	assert.deepStrictEqual(text(potion), ['Poison II (0:21)']);
	assert.strictEqual(potion.lines[0][0].color, '#FF5555');
	const book = await look(a, { itemId: 'minecraft:written_book', components: { 'minecraft:written_book_content': { title: 'T', author: 'Alex' } } as Obj });
	assert.deepStrictEqual(text(book), ['by Alex', 'Original']);
	const rocket = await look(a, { itemId: 'minecraft:firework_rocket', components: { 'minecraft:fireworks': { flight_duration: 2, explosions: [{ shape: 'star', colors: [11743532] }] } } as Obj });
	assert.deepStrictEqual(text(rocket).slice(0, 2), ['Flight Duration: 2', '  Star-shaped']);
	const pick = await look(a, { itemId: 'minecraft:iron_pickaxe', components: { 'minecraft:can_break': { blocks: 'minecraft:stone' } } as Obj });
	assert.deepStrictEqual(text(pick), ['', 'Can break:', 'Stone']);
	const hidden = await look(a, { itemId: 'minecraft:diamond_sword', components: { 'minecraft:tooltip_display': { hidden_components: ['minecraft:attribute_modifiers'] } } as Obj, defaults: defaults.lines.length ? { 'minecraft:attribute_modifiers': [{ type: 'minecraft:armor', amount: 1, id: 'x:y', operation: 'add_value', slot: 'mainhand' }] } as Obj : undefined });
	assert.deepStrictEqual(text(hidden), []);
});

test('items are pasted from a stack, a slot or just an id', async () => {
	const { itemFrom } = await import('../../src/item/core/stack.ts');
	assert.deepStrictEqual(itemFrom('{id:"minecraft:stone",count:32b}')?.id, 'minecraft:stone');
	assert.deepStrictEqual(itemFrom('{"slot":3,"item":{"id":"minecraft:apple","count":2}}')?.id, 'minecraft:apple');
	assert.deepStrictEqual(itemFrom('diamond'), { id: 'minecraft:diamond', count: 1 });
	assert.deepStrictEqual(itemFrom(' my:thing '), { id: 'my:thing', count: 1 });
	assert.strictEqual(itemFrom('not an item {'), undefined);
	assert.strictEqual(itemFrom('{count:1}'), undefined);
});
