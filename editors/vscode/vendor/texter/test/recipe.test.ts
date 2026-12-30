import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blankRoot, convertFormat, displayIngredient, FORMATS, formatFits, formatFor, incomplete, readRecipe, readRoot, RECIPE_PATH, updateSlot } from '../src/recipe/recipe.ts';
import { setTexts } from '../src/recipe/texts.ts';

// The recipe editor came from RecipER; its texts are in lang/ under recipe.
const texts = (code: string) => Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(`lang/${code}.json`, 'utf8')) as Record<string, string>).filter(([k]) => k.startsWith('recipe.')));
const use = (code: string) => setTexts(code, code === 'en_us' ? {} : texts(code), texts('en_us'));
use('en_us');

const torch = { type: 'minecraft:crafting_shaped', pattern: ['C', 'S'], key: { C: '#minecraft:coals', S: 'minecraft:stick' }, result: { id: 'minecraft:torch', count: 4 } };

test('a shaped recipe is laid out on the grid', () => {
  const r = readRecipe(JSON.stringify(torch));
  assert.equal(r.shaped, true);
  assert.equal(r.format.name, 'modern');
  assert.deepEqual(r.slots.map(displayIngredient), ['#minecraft:coals', '', '', 'minecraft:stick', '', '', '', '', '']);
  assert.equal(r.resultId, 'minecraft:torch');
  assert.equal(r.count, 4);
});

test('each way of writing is told apart and kept', () => {
  const legacy = readRoot({ type: 'crafting_shapeless', ingredients: [{ item: 'minecraft:stick' }, { tag: 'minecraft:planks' }], result: { item: 'minecraft:ladder', count: 3 } });
  assert.equal(legacy.format.name, 'legacy');
  updateSlot(legacy, 2, 'minecraft:coal');
  assert.deepEqual(legacy.root.ingredients, [{ item: 'minecraft:stick' }, { tag: 'minecraft:planks' }, { item: 'minecraft:coal' }]);

  const components = readRoot({ type: 'crafting_shapeless', ingredients: [{ item: 'minecraft:stick' }], result: { id: 'minecraft:ladder' } });
  assert.equal(components.format.name, 'components');

  const shorthand = readRoot({ type: 'crafting_shapeless', ingredients: ['minecraft:stick'], result: 'minecraft:ladder' });
  assert.equal(shorthand.format.name, 'shorthand');
  // A count of more than one needs the object.
  updateSlot(shorthand, 9, 'minecraft:ladder', 2);
  assert.deepEqual(shorthand.root.result, { id: 'minecraft:ladder', count: 2 });

  const bedrock = readRoot({ format_version: '1.20.10', 'minecraft:recipe_shaped': { pattern: ['#'], key: { '#': { item: 'minecraft:stick' } }, result: [{ item: 'minecraft:torch' }, { item: 'minecraft:coal' }] } });
  assert.equal(bedrock.format.name, 'bedrock');
  updateSlot(bedrock, 9, 'minecraft:lantern', 1);
  assert.deepEqual(bedrock.recipe.result, [{ item: 'minecraft:lantern' }, { item: 'minecraft:coal' }]);
});

test('changing slots rewrites the pattern and its key', () => {
  const r = readRoot(structuredClone(torch));
  updateSlot(r, 8, 'minecraft:iron_ingot | minecraft:gold_ingot');
  assert.deepEqual(r.root.pattern, ['C  ', 'S  ', '  A']);
  assert.deepEqual(r.root.key.A, ['minecraft:iron_ingot', 'minecraft:gold_ingot']);
  updateSlot(r, 0, '');
  updateSlot(r, 8, '');
  assert.deepEqual(r.root.pattern, ['S']);
  assert.deepEqual(Object.keys(r.root.key), ['S']);
  assert.throws(() => updateSlot(r, 3, ''), /at least one ingredient/);
  assert.throws(() => updateSlot(r, 4, 'Not An Id'), /item ID or #tag/);

  // A replaced ingredient keeps its symbol; one still in another slot does not lend it.
  const t = readRoot(structuredClone(torch));
  updateSlot(t, 3, 'minecraft:blaze_rod');
  assert.deepEqual(t.root.pattern, ['C', 'S']);
  assert.deepEqual(t.root.key, { C: '#minecraft:coals', S: 'minecraft:blaze_rod' });
  const two = readRoot({ type: 'crafting_shaped', pattern: ['SS'], key: { S: 'minecraft:stick' }, result: { id: 'minecraft:ladder' } });
  updateSlot(two, 1, 'minecraft:bone');
  assert.deepEqual(two.root.pattern, ['SA']);
});

test('recipes of other things, and broken ones, are refused with a reason', () => {
  assert.throws(() => readRecipe('{'), /cannot be read/);
  // Comments and trailing commas are fine.
  const commented = ['{ // torch', '"type": "crafting_shapeless", "ingredients": ["minecraft:coal",], "result": "minecraft:torch" }'].join('\n');
  assert.equal(readRecipe(commented).resultId, 'minecraft:torch');
  assert.throws(() => readRoot({ type: 'minecraft:smelting' }), /type the editor knows/);
  assert.throws(() => readRoot({ type: 'crafting_shaped', pattern: ['ABCD'], key: { A: 'a', B: 'b', C: 'c', D: 'd' }, result: { id: 'x' } }), /3×3/);
  assert.throws(() => readRoot({ type: 'crafting_shaped', pattern: ['AB'], key: { A: 'minecraft:stick' }, result: { id: 'minecraft:torch' } }), /'B'/);
});

test('the messages follow the language', () => {
  use('ko_kr');
  assert.throws(() => readRoot({ type: 'minecraft:smelting' }), /종류의 제작법/);
  use('ja_jp');
  assert.throws(() => readRoot({ type: 'minecraft:smelting' }), /種類のレシピ/);
  use('en_us');
});

test('an empty file is an empty crafting table, filled in as the version of the datapack reads recipes', () => {
  const fill = (version: string) => {
    const r = readRoot(blankRoot(version), formatFor(version));
    assert.deepEqual(r.slots, Array(9).fill(null));
    assert.equal(r.resultId, '');
    assert.match(incomplete(r) ?? '', /at least one ingredient and a result/);
    updateSlot(r, 4, '#minecraft:planks');
    assert.match(incomplete(r) ?? '', /result/);
    updateSlot(r, 9, 'minecraft:crafting_table', 1);
    // As the page does, read again after a change.
    assert.equal(incomplete(readRoot(structuredClone(r.root), formatFor(version))), undefined);
    // Now a recipe of its own, as the game reads it.
    const saved = readRoot(structuredClone(r.root));
    assert.equal(saved.format.name, formatFor(version));
    return r.root;
  };
  assert.deepEqual(fill('1.20.4'), { type: 'minecraft:crafting_shaped', pattern: ['A'], key: { A: { tag: 'minecraft:planks' } }, result: { item: 'minecraft:crafting_table' } });
  assert.deepEqual(fill('1.21'), { type: 'minecraft:crafting_shaped', pattern: ['A'], key: { A: { tag: 'minecraft:planks' } }, result: { id: 'minecraft:crafting_table' } });
  assert.deepEqual(fill('26.4'), { type: 'minecraft:crafting_shaped', pattern: ['A'], key: { A: '#minecraft:planks' }, result: { id: 'minecraft:crafting_table' } });
  // Emptying it again is allowed while it is being filled in.
  const r = readRoot(blankRoot('26.4'), 'modern');
  updateSlot(r, 0, 'minecraft:stick');
  updateSlot(r, 0, '');
  assert.deepEqual(r.root.pattern, []);
  assert.equal(formatFits(FORMATS.modern, '1.21.1'), false);
  assert.equal(formatFits(FORMATS.modern, '26.4'), true);
  assert.equal(formatFits(FORMATS.legacy, '1.21'), false);
  assert.equal(formatFits(FORMATS.shorthand, '1.21.11'), false);
  // Every way of writing has a name in every language.
  for (const code of ['en_us', 'ko_kr', 'ja_jp', 'zh_cn', 'es_es']) for (const f of Object.keys(FORMATS)) assert.ok(texts(code)[`recipe.format.${f}`], `${code} ${f}`);
});

test('recipe files are found by their folder', () => {
  assert.ok(RECIPE_PATH.test('/pack/data/example/recipe/torch.json'));
  assert.ok(RECIPE_PATH.test('/pack/data/example/recipes/tools/axe.json'));
  assert.ok(!RECIPE_PATH.test('/pack/data/example/loot_table/torch.json'));
});

test('ingredients are completed as the text component editor completes its fields', async () => {
  const { complete, NO_DATA } = await import('../src/text/complete.ts');
  const data = { ...NO_DATA, ids: { item: ['stick', 'oak_planks', 'stone'] }, itemTags: ['#minecraft:planks', '#n:fuel'] };
  const text = 'minecraft:stick | pla';
  const found = complete({ type: 'ingredient', tags: true }, text, text.length, data);
  assert.deepEqual(found.map((c) => c.text), ['minecraft:oak_planks', '#minecraft:planks']);
  // Found by the short name too, and written as mcsTexter.namespacedIds says.
  assert.deepEqual(complete({ type: 'ingredient', tags: true }, '#pla', 4, data).map((c) => c.text), ['#minecraft:planks']);
  assert.deepEqual(complete({ type: 'ingredient', tags: true }, '#pla', 4, { ...data, namespaced: false }).map((c) => c.text), ['#planks']);
  // Only the part at the cursor is replaced.
  assert.deepEqual([found[0].start, found[0].end], [18, 21]);
  // A result has no tags.
  assert.deepEqual(complete({ type: 'ingredient', tags: false }, '#', 1, data), []);
  assert.deepEqual(complete({ type: 'ingredient', tags: false }, 'st', 2, data).map((c) => c.text), ['minecraft:stick', 'minecraft:stone']);
  assert.deepEqual(complete({ type: 'ingredient', tags: false }, 'st', 2, { ...data, namespaced: false }).map((c) => c.text), ['stick', 'stone']);
});

test('every type of recipe, with the window it is made in, and its texts in every language', async () => {
  const T = await import('../src/recipe/types.ts');
  for (const code of ['en_us', 'ko_kr', 'ja_jp', 'zh_cn', 'es_es']) {
    const own = texts(code);
    for (const t of T.TYPES) {
      assert.ok(own['recipe.type.' + t.type], `${code} type ${t.type}`);
      assert.ok(own['recipe.station.' + t.station], `${code} station ${t.station}`);
      for (const s of t.slots) assert.ok(own['recipe.slot.' + s.name], `${code} slot ${s.name}`);
      for (const [f] of t.fields) assert.ok(own['recipe.field.' + f.name], `${code} field ${f.name}`);
    }
  }
  // The types of each version, as the game has them.
  assert.ok(!T.typesOf('1.21.1').some((t) => t.type === 'crafting_transmute'));
  assert.ok(T.typesOf('1.21.4').some((t) => t.type === 'crafting_transmute'));
  assert.ok(T.typesOf('1.21.11').some((t) => t.type === 'crafting_special_tippedarrow'));
  assert.ok(!T.typesOf('26.1').some((t) => t.type === 'crafting_special_tippedarrow'));
  assert.ok(!T.typesOf('26.2').some((t) => t.type === 'brewing') && T.typesOf('26.4').some((t) => t.type === 'brewing'));
});

test('recipes of other types are read and written as their version does', async () => {
  const T = await import('../src/recipe/types.ts');
  const smelting = T.typeDef('minecraft:smelting')!;
  // A new furnace recipe: the result written as the version reads it, cookingtime required since 26.3.
  assert.deepEqual(T.blankOf(smelting, '1.20.4'), { type: 'minecraft:smelting', result: '' });
  assert.deepEqual(T.blankOf(smelting, '1.21'), { type: 'minecraft:smelting', result: { id: '' } });
  assert.deepEqual(T.blankOf(smelting, '26.4', false), { type: 'smelting', result: { id: '' }, cookingtime: 200 });
  const root = T.blankOf(smelting, '1.21.4');
  T.setIngredient(root, smelting.slots[0], '1.21.4', '#minecraft:logs');
  T.writeResult(root, smelting.result!, '1.21.4', 'minecraft:charcoal', 1);
  assert.match(T.missing(root, smelting, '1.21.4') ?? 'none', /none/);
  assert.deepEqual(root, { type: 'minecraft:smelting', ingredient: '#minecraft:logs', result: { id: 'minecraft:charcoal' } });
  // Before 26.1 a furnace result has no count; since, it may.
  assert.equal(T.countAllowed('cooking', '1.21.4', root.result), false);
  assert.equal(T.countAllowed('cooking', '26.1', root.result), true);
  // Older ingredients are objects.
  const old = T.blankOf(smelting, '1.21');
  T.setIngredient(old, smelting.slots[0], '1.21', 'minecraft:cod | #minecraft:fishes');
  assert.deepEqual(old.ingredient, [{ item: 'minecraft:cod' }, { tag: 'minecraft:fishes' }]);
  // A stonecutter recipe before 1.20.5 writes its count beside the result.
  const cut = T.typeDef('stonecutting')!;
  const stone = T.blankOf(cut, '1.20.4');
  T.writeResult(stone, cut.result!, '1.20.4', 'minecraft:stone_slab', 2);
  assert.deepEqual(stone, { type: 'minecraft:stonecutting', result: 'minecraft:stone_slab', count: 2 });
  // Brewing: the items are in objects, the result is the output.
  const brew = T.typeDef('brewing')!;
  const potion = T.blankOf(brew, '26.4');
  T.setIngredient(potion, brew.slots[0], '26.4', 'minecraft:potion');
  T.setIngredient(potion, brew.slots[1], '26.4', 'minecraft:nether_wart');
  T.writeResult(potion, brew.result!, '26.4', 'minecraft:potion', 1);
  T.setFieldValue(potion, T.fieldsOf(brew, '26.4')[0], { potions: T.potionsFrom('minecraft:water') });
  // Potions as typed: one ID or #tag, or several IDs.
  assert.deepEqual(T.potionsFrom('minecraft:water | minecraft:awkward'), ['minecraft:water', 'minecraft:awkward']);
  assert.equal(T.potionsFrom('#minecraft:tag'), '#minecraft:tag');
  assert.throws(() => T.potionsFrom('#a | minecraft:water'), /no tags/);
  assert.equal(T.potionsText(['a', 'b']), 'a | b');
  // Material count is a number or {min, max} from 1 to 8.
  const count = T.fieldsOf(T.typeDef('crafting_transmute')!, '26.4').find((x) => x.name === 'material_count')!;
  assert.deepEqual([count.kind, count.range], ['bounds', [1, 8]]);
  assert.deepEqual(potion, { type: 'minecraft:brewing', input: { item: 'minecraft:potion', potion_contents: { potions: 'minecraft:water' } }, reagent: { item: 'minecraft:nether_wart' }, output: { id: 'minecraft:potion' } });
  // Imbue: one material shown in the eight slots around the source.
  const imbue = T.typeDef('crafting_imbue')!;
  const values = T.slotValues({ type: 'crafting_imbue', source: 'minecraft:potion', material: 'minecraft:arrow' }, imbue, '26.4');
  assert.deepEqual([...values.keys()].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(values.get(4)!.value, 'minecraft:potion');
  assert.equal(values.get(0)!.value, 'minecraft:arrow');
  // Special recipes have nothing to set before 26.1.
  assert.deepEqual(T.slotsOf(T.typeDef('crafting_special_firework_star')!, '1.21.4'), []);
  assert.equal(T.slotsOf(T.typeDef('crafting_special_firework_star')!, '26.4').length, 9);
  // Another type keeps the result.
  const furnace = T.changeType({ type: 'minecraft:crafting_shaped', pattern: ['A'], key: { A: 'minecraft:stick' }, result: { id: 'minecraft:torch', count: 4 } }, smelting, '26.4');
  assert.deepEqual(furnace, { type: 'minecraft:smelting', result: { id: 'minecraft:torch', count: 4 }, cookingtime: 200 });
  assert.match(T.missing(furnace, smelting, '26.4') ?? '', /Ingredient/);
  // Smithing trim needs its pattern since 1.21.5.
  const trim = T.typeDef('smithing_trim')!;
  assert.ok(T.fieldsOf(trim, '1.21.5').some((f) => f.name === 'pattern') && !T.fieldsOf(trim, '1.21.4').some((f) => f.name === 'pattern'));
  // Files of any known type are read; others are refused.
  assert.equal(T.readFile('{"type":"minecraft:blasting","ingredient":"minecraft:iron_ore","result":{"id":"minecraft:iron_ingot"}}').type, 'minecraft:blasting');
  assert.throws(() => T.readFile('{"type":"minecraft:unknown"}'), /type the editor knows/);
});

test('fields of recipes are completed: groups, IDs of a registry and potions, as IDs are', async () => {
  const { listCompletions } = await import('../src/text/complete.ts');
  const labels = (list: string[], text: string, ns = true) => listCompletions(list, text, text.length, ns).map((c) => c.text);
  assert.deepEqual(labels(['minecraft:coast', 'minecraft:dune'], 'co'), ['minecraft:coast']);
  assert.deepEqual(labels(['minecraft:coast', 'minecraft:dune'], 'co', false), ['coast']);
  assert.deepEqual(labels(['minecraft:water', 'minecraft:awkward', '#minecraft:x'], 'minecraft:water | awk'), ['minecraft:awkward']);
  assert.deepEqual(labels(['planks', 'wool'], 'pl'), ['planks']);
});

test('a recipe is rewritten as another version reads recipes, when it can be', () => {
  const modern = { type: 'minecraft:crafting_shaped', pattern: ['A#', 'B#'], key: { '#': 'minecraft:stick', A: '#minecraft:planks', B: ['minecraft:coal', 'minecraft:charcoal'] }, result: { id: 'minecraft:torch', count: 4 } };
  // To 1.20.4: objects, and the result under item.
  const legacy = convertFormat(modern, 'legacy');
  assert.deepEqual(legacy.key, { '#': { item: 'minecraft:stick' }, A: { tag: 'minecraft:planks' }, B: [{ item: 'minecraft:coal' }, { item: 'minecraft:charcoal' }] });
  assert.deepEqual(legacy.result, { item: 'minecraft:torch', count: 4 });
  assert.equal(readRoot(legacy).format.name, 'legacy');
  assert.deepEqual(legacy.pattern, modern.pattern);
  // And back, through the form of 1.20.5.
  const components = convertFormat(legacy, 'components');
  assert.deepEqual(components.result, { id: 'minecraft:torch', count: 4 });
  assert.equal(readRoot(components).format.name, 'components');
  assert.deepEqual(convertFormat(components, 'modern'), modern);
  // A result written as a string (26.1) becomes an object.
  const shapeless = { type: 'minecraft:crafting_shapeless', ingredients: ['minecraft:sand'], result: 'minecraft:glass' };
  assert.deepEqual(convertFormat(shapeless, 'modern').result, { id: 'minecraft:glass' });
  assert.deepEqual(convertFormat(shapeless, 'components').ingredients, [{ item: 'minecraft:sand' }]);
  // What the other version cannot say stays as it is.
  assert.equal(convertFormat({ ...modern, result: { id: 'minecraft:torch', components: { 'minecraft:rarity': 'epic' } } }, 'legacy'), undefined);
  assert.equal(convertFormat({ ...modern, key: { '#': [{ item: 'minecraft:coal' }, { tag: 'minecraft:logs' }] }, pattern: ['#'] }, 'modern'), undefined);
  assert.equal(convertFormat({ ...legacy, result: { item: 'minecraft:torch', count: 200 } }, 'modern'), undefined);
  assert.equal(convertFormat({ 'minecraft:recipe_shapeless': { ingredients: [{ item: 'stick' }], result: { item: 'torch' } } }, 'modern'), undefined);
});
