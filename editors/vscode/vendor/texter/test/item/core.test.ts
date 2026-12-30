import assert from 'node:assert';
import { test } from 'node:test';
import { complete, cursorAt, hover } from '../../src/item/core/assist.ts';
import { GameData, versionForFormat } from '../../src/item/core/data.ts';
import { Engine } from '../../src/item/core/engine.ts';
import { locateFunction, locateJson, outputs, parseItemArgument, targetAt, writeComponents, writeItem } from '../../src/item/core/locate.ts';
import { additionOps, validateComponents, type Context } from '../../src/item/core/rules.ts';
import { parse, set, toJson, toSnbt, type Obj, type Val } from '../../src/item/core/value.ts';
import { raw } from './raw.ts';
import { withExtraRegistries } from '../../src/extraRegistries.ts';
import { spriteName } from '../../src/item/ext/spriteName.ts';
import fs from 'node:fs';
import { setTexts } from '../../src/item/core/i18n.ts';

// The extension hands the editor its texts from lang/; here, the English ones.
const english = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync('lang/en_us.json', 'utf8')) as Record<string, string>).filter(([k]) => k.startsWith('component.')));
setTexts('en_us', {}, english);

const eng = (v: string) => new Engine(new GameData(raw, v));
const E = eng('1.21.11');
const known = (id: string) => /^!?(minecraft:)?[a-z_/]+$/.test(id) && id.replace(/^!?(minecraft:)?/, '') in raw.schema.disp['minecraft:data_component'];
const codes = (e: Engine, c: Obj, itemId?: string, extra: Partial<Context> = {}) => validateComponents(e, { components: c, itemId, ...extra }).map((i) => `${i.severity}:${i.code}:${i.path.join('.')}`);
const snbt = (s: string) => parse(s, true).node.val;
const apply = (text: string, e: { start: number; end: number; text: string }) => text.slice(0, e.start) + e.text + text.slice(e.end);
/** Applies the first fix of every issue until nothing is left. */
function autofix(e: Engine, ctx: Context): Obj {
	let c = ctx.components;
	for (let i = 0; i < 20; i++) {
		const issue = validateComponents(e, { ...ctx, components: c }).find((x) => x.severity !== 'info' && x.fixes?.length);
		if (!issue) break;
		for (const op of issue.fixes![0].ops) c = set(c, op.path, op.value) as Obj;
	}
	return c;
}

test('SNBT round trip', () => {
	for (const s of ['{a:1b,b:[I;1,2],c:"x\\"y",d:[1.0,2.5],e:bool(true),f:123456789012345678L}', '[[],{}]', '$(value)', "'it\"s'"]) {
		const { node, errors } = parse(s, true);
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(parse(toSnbt(node.val), true).node.val, node.val);
	}
	assert.strictEqual(toSnbt([1, 2.5]), '[1.0,2.5]');
	assert.strictEqual(toSnbt(snbt('{a:1b}')), '{a:1b}');
	assert.strictEqual(toJson(snbt('[1b,2.50f,9007199254740993L]'), ''), '[1,2.5,9007199254740993]');
	assert.strictEqual(toJson(parse('{"a":1.0}', false).node.val, ''), '{"a":1.0}');
});

test('parser tolerates broken input', () => {
	for (const s of ['{', '[', '{a', '{a:', '{a:[', '{"a":}', '[,]', '{a:1 b:2}', '"', '{:}', ']', '', '{a:@}', '[1,@,2]', '{,}', '$(', 'a(', '{a:b:c}'])
		for (const m of [true, false]) parse(s, m);
	const text = 'give @s stick[food={nutrition:,saturation:1},';
	locateFunction(text, known);
	for (let i = 0; i < text.length; i++) locateFunction(text.slice(0, i), known);
});

test('required fields', () => {
	assert.deepStrictEqual(codes(E, { food: { nutrition: 1 }, consumable: {} }), ['error:missing:food']);
	assert.deepStrictEqual(autofix(E, { components: { food: {} }, itemId: 'stick' }), { food: { nutrition: 0, saturation: 0 }, 'minecraft:consumable': { consume_seconds: 1.6, animation: 'eat' } });
	assert.deepStrictEqual(codes(E, { equippable: {} }), ['error:missing:equippable']);
	// nested + dispatched
	assert.deepStrictEqual(codes(E, { consumable: { on_consume_effects: [{ type: 'apply_effects' }] } }, 'apple'), ['error:missing:consumable.on_consume_effects.0']);
	assert.deepStrictEqual(codes(E, { consumable: { on_consume_effects: [{ type: 'minecraft:play_sound', sound: 'entity.pig.ambient' }] } }, 'apple'), []);
	assert.deepStrictEqual(codes(E, { written_book_content: { pages: [{ text: 'a' }, 'b'] } }, 'written_book'), ['error:missing:written_book_content', 'error:missing:written_book_content']);
	assert.deepStrictEqual(codes(E, { attribute_modifiers: [{ type: 'attack_damage', id: 'a:b', amount: 1, operation: 'add_value', slot: 'hand', display: { type: 'override' } }] }), ['error:missing:attribute_modifiers.0.display']);
});

test('value checks', () => {
	assert.deepStrictEqual(codes(E, { max_stack_size: 100 }), ['error:range:max_stack_size']);
	assert.deepStrictEqual(codes(E, { max_stack_size: 1.5 }), ['error:integer:max_stack_size']);
	assert.deepStrictEqual(codes(E, { rarity: 'legendary' }), ['error:enum:rarity']);
	assert.deepStrictEqual(codes(E, { use_cooldown: { seconds: 0 } }, 'apple'), ['error:range:use_cooldown.seconds']);
	assert.deepStrictEqual(codes(E, { enchantments: { 'minecraft:sharpnes': 1 } }), ['warning:registry:enchantments.minecraft:sharpnes']);
	assert.deepStrictEqual(codes(E, { enchantments: { 'minecraft:sharpness': 256 } }), ['error:range:enchantments.minecraft:sharpness']);
	assert.deepStrictEqual(codes(E, { enchantments: { 'my_pack:custom': 3 } }), []);
	assert.deepStrictEqual(codes(E, { item_model: 'Bad ID' }), ['error:id:item_model']);
	assert.deepStrictEqual(codes(E, { food: { nutrition: 1, saturation: 1, foo: 1 }, consumable: {} }), ['warning:unknown:food.foo']);
	assert.deepStrictEqual(codes(E, { glider: {}, equippable: { slot: 'chest' } }), []);
	assert.deepStrictEqual(codes(E, { custom_data: { a: [1, { b: 2 }] }, lore: ['a', { text: 'b', color: '#ff0000' }, ['x', { translate: 'y', with: [1] }]] }), []);
	assert.deepStrictEqual(codes(E, { custom_name: { text: 'x', color: 'reddish' } }), ['error:color:custom_name.color']);
	assert.deepStrictEqual(codes(E, { unbreakable: true as Val }, 'diamond_sword'), ['error:type:unbreakable']);
	// SNBT booleans
	assert.deepStrictEqual(codes(E, snbt('{enchantment_glint_override:1b}') as Obj), []);
	assert.deepStrictEqual(codes(E, snbt('{food:$(food),consumable:{}}') as Obj), []);
	assert.deepStrictEqual(codes(E, { repairable: { items: '#minecraft:planks' } }, 'diamond_sword'), []);
	assert.deepStrictEqual(codes(E, { damage_resistant: { types: 'minecraft:is_fire' } }), ['error:id:damage_resistant.types']);
	assert.deepStrictEqual(codes(eng('26.1'), { damage_resistant: { types: ['minecraft:in_fire'] } }), []);
});

test('versions', () => {
	assert.deepStrictEqual(codes(eng('1.20.5'), { consumable: {} }), ['error:unavailable:consumable']);
	assert.deepStrictEqual(codes(eng('1.21'), { food: { nutrition: 1, saturation: 1 } }, 'stick'), []);
	assert.deepStrictEqual(codes(E, { food: { nutrition: 1, saturation: 1 } }, 'stick'), ['warning:requires:food']);
	assert.deepStrictEqual(autofix(E, { components: { fire_resistant: {} }, itemId: 'stick' }), { 'minecraft:damage_resistant': { types: '#minecraft:is_fire' } });
	assert.deepStrictEqual(codes(eng('1.21.4'), { custom_name: '{"text":"a"}' }), []);
	assert.deepStrictEqual(codes(eng('1.21.4'), { custom_name: { text: 'a' } }), ['error:type:custom_name']);
	assert.deepStrictEqual(codes(E, { foodd: {} }), ['error:unavailable:foodd']);
	assert.strictEqual(versionForFormat(raw, 71), '1.21.5');
	assert.strictEqual(versionForFormat(raw, 88, 0), '1.21.9');
	assert.strictEqual(versionForFormat(raw, 94, 1), '1.21.11');
	assert.strictEqual(versionForFormat(raw, 9999), GameData.latest(raw));
	assert.strictEqual(versionForFormat(raw, 10), '1.20.5');
});

test('dependencies and conflicts', () => {
	assert.deepStrictEqual(codes(E, { max_damage: 10 }, 'stick'), ['warning:requires:max_damage', 'error:conflict:max_damage']);
	assert.deepStrictEqual(codes(E, { max_damage: 10, damage: 0, max_stack_size: 1 }, 'stick'), []);
	assert.deepStrictEqual(codes(E, { max_damage: 10 }, 'diamond_sword'), []);
	assert.deepStrictEqual(codes(E, { max_stack_size: 16 }, 'diamond_sword'), ['error:conflict:max_stack_size']);
	assert.deepStrictEqual(codes(E, { max_stack_size: 16, '!max_damage': {} }, 'diamond_sword'), []);
	assert.deepStrictEqual(codes(E, { max_damage: 10, damage: 20 }, 'diamond_sword'), ['warning:damage:damage']);
	assert.deepStrictEqual(codes(E, { glider: {} }, 'stick'), ['warning:requires:glider']);
	assert.deepStrictEqual(codes(E, { glider: {} }, 'diamond_chestplate'), []);
	assert.deepStrictEqual(codes(E, { creative_slot_lock: {} }), ['error:transient:creative_slot_lock']);
	assert.deepStrictEqual(codes(E, { food: { nutrition: 1, saturation: 1 }, 'minecraft:food': { nutrition: 1, saturation: 1 }, consumable: {} }), ['error:duplicate:minecraft:food']);
	assert.deepStrictEqual(codes(E, { '!food': {} }, 'stick'), ['info:removal:!food']);
	assert.deepStrictEqual(codes(E, { '!food': {} }, undefined, { predicate: true }), ['error:removal:!food']);
	assert.deepStrictEqual(codes(E, { container: [{ slot: 0, item: { id: 'diamond_sword', count: 2 } }] }, 'chest'), ['error:count:container.0.item.count']);
	assert.deepStrictEqual(codes(E, { container: [{ slot: 0, item: { id: 'stick', components: { max_damage: 5, damage: 0 } } }] }, 'chest'), ['error:conflict:container.0.item.components.max_damage']);
	assert.deepStrictEqual(codes(E, { attribute_modifiers: [] }, 'diamond_sword'), ['info:replaces:attribute_modifiers']);
	assert.deepStrictEqual(codes(E, { bundle_contents: [] }, 'stick'), ['info:affinity:bundle_contents']);
	assert.deepStrictEqual(codes(E, { potion_contents: 'minecraft:swiftness' }, 'potion'), []);
	assert.deepStrictEqual(codes(E, { block_state: { facing: 'up' } }, 'furnace'), ['error:enum:block_state.facing']);
	assert.deepStrictEqual(codes(E, { block_state: { facing: 'north', lit: 'true' } }, 'furnace'), []);
	assert.deepStrictEqual(codes(E, { block_state: { foo: 'north' } }, 'furnace'), ['warning:unknown:block_state.foo']);
});

test('adding components pulls in what they need', () => {
	const add = (id: string, item: string, v = E) => additionOps(v, { components: {}, itemId: item }, id).ops.reduce((c, o) => set(c, o.path, o.value) as Obj, {} as Obj);
	assert.deepStrictEqual(add('max_damage', 'stick'), { 'minecraft:max_damage': 100, 'minecraft:damage': 0, 'minecraft:max_stack_size': 1 });
	assert.deepStrictEqual(Object.keys(add('food', 'stick')), ['minecraft:food', 'minecraft:consumable']);
	assert.deepStrictEqual(Object.keys(add('food', 'stick', eng('1.21'))), ['minecraft:food']);
	assert.deepStrictEqual(Object.keys(add('repairable', 'stick')), ['minecraft:repairable', 'minecraft:max_damage', 'minecraft:damage', 'minecraft:max_stack_size']);
	// existing defaults are the starting point
	assert.strictEqual((add('attribute_modifiers', 'diamond_sword')['minecraft:attribute_modifiers'] as Val[]).length, 2);
});

test('JSON targets and edits', () => {
	const text = '{\n  "type": "minecraft:crafting_shaped",\n  "key": { "a": "minecraft:stick" },\n  "result": {\n    "id": "minecraft:stick",\n    "count": 2\n  }\n}\n';
	const [t] = locateJson(text, known).targets;
	assert.strictEqual(t.itemId, 'minecraft:stick');
	assert.strictEqual(t.count, 2);
	const out = apply(text, writeComponents(text, t, { 'minecraft:food': { nutrition: 1, saturation: 2 } }));
	assert.deepStrictEqual(JSON.parse(out).result, { id: 'minecraft:stick', components: { 'minecraft:food': { nutrition: 1, saturation: 2 } }, count: 2 });
	assert.ok(out.includes('\n    "components": {\n      "minecraft:food": {\n        "nutrition": 1'));
	const [t2] = locateJson(out, known).targets;
	assert.strictEqual(apply(out, writeComponents(out, t2, t2.components)), out);
	assert.strictEqual(JSON.parse(apply(out, writeItem(t2, 'minecraft:apple')!)).result.id, 'minecraft:apple');

	const loot = JSON.stringify({ pools: [{ rolls: 1, entries: [{ type: 'minecraft:item', name: 'minecraft:apple', functions: [{ function: 'minecraft:set_components', components: { '!minecraft:food': {} } }] }] }] });
	const [l] = locateJson(loot, known).targets;
	assert.strictEqual(l.itemId, 'minecraft:apple');
	assert.deepStrictEqual(l.components, { '!minecraft:food': {} });

	const pred = locateJson('{"predicate":{"items":"minecraft:apple","components":{"minecraft:damage":0}}}', known).targets;
	assert.strictEqual(pred[0].predicate, true);
	// Empty yet: still to be filled in the editor.
	const [empty] = locateJson('{"item":{"components":{}}}', known).targets;
	assert.ok(empty.predicate);
	assert.strictEqual(apply('{"item":{"components":{}}}', writeComponents('{"item":{"components":{}}}', empty, { 'minecraft:damage': 0 })).includes('"minecraft:damage"'), true);
	assert.strictEqual(locateJson('{"components":{"foo":{}}, "id":"x"}', known).targets.length, 0);
	const crlf = text.replace(/\n/g, '\r\n');
	const o2 = apply(crlf, writeComponents(crlf, locateJson(crlf, known).targets[0], { 'minecraft:food': { nutrition: 1, saturation: 2 } }));
	assert.ok(!/[^\r]\n/.test(o2));
});

test('command targets and edits', () => {
	const text = [
		'# give @s stick[food={}]',
		'give @s[tag=a,nbt={x:"[ "}] minecraft:stick[food={nutrition:1,saturation:2.0f},!lore] 3',
		'execute as @a[scores={x=1..}] at @s run give @s apple',
		'setblock ~ ~ ~ furnace[facing=north]{Items:[{id:"minecraft:stone",Slot:0b}]}',
		'item replace entity @s weapon.mainhand with diamond_sword[damage=3] 1',
		'item replace block ~ ~ ~ container.0 with stone',
		'summon item ~ ~ ~ {Item:{id:"minecraft:stick",count:1,components:{"minecraft:damage":3}}}',
		'$give @s stick[custom_data={a:$(b)}]',
		'give @s stick[\\',
		'  max_stack_size=1,\\',
		'  rarity=epic]',
		'loot give @s mine ~ ~ ~ diamond_pickaxe[enchantments={silk_touch:1}]',
		'item modify entity @s weapon.mainhand {function:"minecraft:set_components",components:{"minecraft:rarity":"epic"}}',
	].join('\r\n');
	const { targets, errors } = locateFunction(text, known);
	assert.deepStrictEqual(errors, []);
	assert.deepStrictEqual(targets.map((t) => [t.itemId, Object.keys(t.components).join()]), [
		['minecraft:stick', 'food,!lore'], ['apple', ''], ['diamond_sword', 'damage'], ['stone', ''], ['minecraft:stick', 'minecraft:damage'], ['stick', 'custom_data'],
		['stick', 'max_stack_size,rarity'], ['diamond_pickaxe', 'enchantments'], [undefined, 'minecraft:rarity'],
	]);
	const t = targets[0];
	// untouched components keep their exact text
	const out = apply(text, writeComponents(text, t, { ...t.components, rarity: 'epic' }));
	assert.ok(out.includes('minecraft:stick[food={nutrition:1,saturation:2.0f},!lore,rarity="epic"] 3'));
	assert.ok(apply(text, writeComponents(text, targets[1], { food: { nutrition: 1, saturation: 1 } })).includes('give @s apple[food={nutrition:1,saturation:1}]\r\n'));
	assert.ok(apply(text, writeComponents(text, t, {})).includes('minecraft:stick 3'));
	assert.strictEqual(targetAt(targets, text.indexOf('saturation:2.0f'))!.anchor, t.anchor);
	for (const x of targets) if (x.itemRange && x.kind === 'command') assert.strictEqual(text.slice(...x.itemRange), x.itemId);
	for (const x of targets) for (const e of x.entries) assert.strictEqual(text.slice(e.keyStart, e.keyEnd), x.kind === 'command' ? e.key : `"${e.key}"`);
});

function completions(text: string, e = E) {
	const offset = text.indexOf('|');
	const src = text.replace('|', '');
	const t = targetAt((src.startsWith('{') ? locateJson(src, known) : locateFunction(src, known)).targets, offset)!;
	const c = cursorAt(t, offset)!;
	return complete(e, t, c);
}
test('completion', () => {
	const labels = (s: string, e?: Engine) => completions(s, e).map((x) => x.label);
	assert.ok(labels('give @s stick[|]').includes('food'));
	assert.ok(labels('give @s stick[|').includes('food'));
	assert.ok(labels('give @s stick[food={nutrition:1,saturation:1},|]').includes('consumable'));
	assert.ok(!labels('give @s stick[food={nutrition:1,saturation:1},|]').includes('food'));
	assert.ok(!labels('give @s stick[|]', eng('1.21')).includes('consumable'));
	assert.deepStrictEqual(labels('give @s stick[food={|}]').sort(), ['can_always_eat', 'nutrition', 'saturation']);
	assert.deepStrictEqual(labels('give @s stick[food={nutrition:1,|}]').sort(), ['can_always_eat', 'saturation']);
	assert.deepStrictEqual(labels('give @s stick[rarity=|]'), ['common', 'uncommon', 'rare', 'epic']);
	assert.ok(labels('give @s stick[enchantments={|}]').includes('minecraft:sharpness'));
	assert.ok(labels('give @s stick[consumable={animation:"|"}]').includes('drink'));
	assert.ok(labels('give @s stick[consumable={on_consume_effects:[{type:|}]}]').includes('minecraft:apply_effects'));
	assert.ok(labels('give @s stick[consumable={on_consume_effects:[{type:"apply_effects",|}]}]').includes('effects'));
	assert.ok(labels('give @s furnace[block_state={|}]').includes('facing'));
	const j = completions('{"id":"minecraft:stick","components":{"minecraft:food":{|}}}').find((x) => x.label === 'nutrition')!;
	assert.strictEqual(j.insert, '"nutrition": 0');
	assert.strictEqual(j.required, true);
	assert.ok(labels('{"id":"minecraft:stick","components":{"minecraft:rarity": "|"}}').includes('epic'));
	assert.ok(labels('{"id":"minecraft:stick","components":{|}}').includes('food'));
	// every offered component is valid when inserted
	for (const s of completions('give @s stick[|]')) {
		const t = parseItemArgument(`stick[${s.insert}]`, 0, 1e6)!;
		assert.deepStrictEqual(t.errors, [], s.insert);
	}
});

test('hover', () => {
	const text = 'give @s stick[food={nutrition:1}]';
	const t = locateFunction(text, known).targets[0];
	const at = (s: string) => hover(E, t, cursorAt(t, text.indexOf(s) + 1)!, text.indexOf(s) + 1)?.text ?? '';
	assert.ok(at('food').includes('Hunger and saturation'));
	assert.ok(at('nutrition').includes('required'));
});

test('outputs parse back', () => {
	const c: Obj = { 'minecraft:food': { nutrition: 1, saturation: 2.5 }, 'minecraft:custom_name': { text: '이"름' }, '!minecraft:lore': {} };
	for (const o of outputs('minecraft:stick', c, 2)) {
		const l = o.lang === 'json' ? locateJson(o.text, known) : locateFunction(o.text, known);
		assert.deepStrictEqual(l.errors, [], o.id);
		const { '!minecraft:lore': _, ...noRemoval } = c;
		assert.deepStrictEqual(l.targets[0].components, o.id === 'predicate' ? noRemoval : c, o.id);
	}
});

test('validation is fast and never throws on garbage', () => {
	const junk: Val[] = [null, true, 1, -1.5, '', 'x', [], [null], {}, { id: 1 }, { id: 'pig' }, [[[]]], { type: 'x' }, { a: { b: [1] } }, snbt('[I;1]'), snbt('1b')];
	const t0 = Date.now();
	for (const { id: v } of GameData.versions(raw)) {
		const e = eng(v);
		for (const id of e.data.components()) for (const j of junk) {
			const ref = e.component(id, { [id]: j }, 'minecraft:stone')!;
			e.validate(ref, j);
			validateComponents(e, { components: { [id]: j }, itemId: 'minecraft:stone' });
		}
	}
	assert.ok(Date.now() - t0 < 20000);
});

test('sprites are names in the atlases, not files of textures', () => {
	const extra = JSON.parse(fs.readFileSync('data/enchantment/registries.json', 'utf8')).reg;
	const all = { ...raw, registries: { ...raw.registries, reg: withExtraRegistries(raw.registries.reg, extra) } };
	const lore = (...sprites: string[]) => ({ lore: sprites.map((sprite) => ({ object: 'atlas', sprite, atlas: 'minecraft:gui' })) });
	for (const [version, tag] of [['26.4', '26.4'], ['1.21.9', '1.21.10']]) {
		const e = new Engine(new GameData(all, version));
		assert.deepStrictEqual(codes(e, lore('minecraft:container/furnace/lit_progress', 'hud/heart/full', 'item/apple', 'alban', 'forge:any')), [], version);
		// All of the game.
		const names = Object.values(JSON.parse(fs.readFileSync(`definitions/sprites/${tag}.json`, 'utf8')) as Record<string, [string | null, string, string[]][]>).flatMap((g) => g.flatMap(([, start, n]) => n.map((x) => start + x)));
		assert.ok(names.length > 2000);
		assert.deepStrictEqual(names.filter((n) => !e.data.registry('sprite')!.has(n)), [], version);
		const [wrong] = validateComponents(e, { components: lore('minecraft:gui/sprites/container/furnace/lit_progress') });
		assert.strictEqual(wrong.code, 'registry');
	}
	assert.deepStrictEqual(['gui/sprites/hud/a', 'item/x/y', 'painting/p', 'entity/pig'].map(spriteName), ['hud/a', 'item/x/y', 'p', undefined]);
});
