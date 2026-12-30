import test from 'node:test';
import assert from 'node:assert/strict';
import { detectIndent, ID_PATTERN, formatRange, layOut, parseRange, plainText, problemsOf, removeCriterion, renameCriterion, requirementsOf, wouldCycle, type JsonObject } from '../../src/advancement/core/model.ts';
import { fieldsFor, triggerFor, triggersFor } from '../../src/advancement/core/triggers.ts';
import { advancementFolder, packVersion } from '../../src/advancement/core/versions.ts';
import { setTexts, tr } from '../../src/advancement/core/texts.ts';
import { childId, treesOf, withChildren } from '../../src/advancement/core/tree.ts';
import englishTexts from '../../lang/en_us.json';

// Problems are written in English, as the tests read them.
setTexts('en_us', englishTexts, englishTexts);

test('ranges', () => {
  assert.equal(parseRange('5', true), 5);
  assert.deepEqual(parseRange('1..3', true), { min: 1, max: 3 });
  assert.deepEqual(parseRange('2..', true), { min: 2 });
  assert.deepEqual(parseRange('..4', true), { max: 4 });
  assert.equal(parseRange('', true), undefined);
  assert.equal(parseRange('1.5', true), null);
  assert.deepEqual(parseRange('0.5..1.5', false), { min: 0.5, max: 1.5 });
  assert.equal(formatRange({ min: 1, max: 3 }), '1..3');
  assert.equal(formatRange({ min: 2, max: 2 }), '2');
  assert.equal(formatRange({ min: 2 }), '2..');
});

test('text', () => {
  assert.equal(plainText({ text: 'A', extra: ['B', { translate: 'x', fallback: 'C' }] }), 'ABC');
  assert.equal(plainText(['x', 'y']), 'xy');
  assert.equal(detectIndent('{\n\t"a": 1\n}', '    '), '\t');
  assert.equal(detectIndent('{}', '  '), '  ');
});

test('cycles and layout', () => {
  const ps = new Map<string, string | undefined>([['a:r', undefined], ['a:b', 'a:r'], ['a:c', 'a:b']]);
  assert.equal(wouldCycle(ps, 'a:r', 'a:c'), true);
  assert.equal(wouldCycle(ps, 'a:c', 'a:r'), false);
  const laid = layOut(['a:r', 'a:b', 'a:c'], ps);
  assert.equal(laid.get('a:r')!.x, 0);
  assert.ok(laid.get('a:c')!.x > laid.get('a:b')!.x);
  // A parent outside of the pack is placed too.
  const outside = layOut(['a:x'], new Map([['a:x', 'minecraft:story/root']]));
  assert.ok(outside.has('minecraft:story/root'));
});

test('criteria', () => {
  const json: JsonObject = { criteria: { a: { trigger: 'minecraft:tick' }, b: { trigger: 'minecraft:tick' } }, requirements: [['a', 'b']] };
  renameCriterion(json, 'a', 'z');
  assert.deepEqual(Object.keys(json.criteria as JsonObject), ['z', 'b']);
  assert.deepEqual(json.requirements, [['z', 'b']]);
  removeCriterion(json, 'z');
  assert.deepEqual(json.requirements, [['b']]);
  removeCriterion(json, 'b');
  assert.equal(json.requirements, undefined);
  assert.deepEqual(requirementsOf({ criteria: { x: {}, y: {} } }), [['x'], ['y']]);
});

test('triggers by version', () => {
  assert.ok(triggersFor('1.21.1').some(t => t.id === 'killed_by_crossbow'));
  assert.ok(!triggersFor('1.21.4').some(t => t.id === 'killed_by_crossbow'));
  assert.ok(triggersFor('1.21.4').some(t => t.id === 'killed_by_arrow'));
  const unlocked = triggerFor('26.3', 'minecraft:recipe_unlocked')!;
  assert.deepEqual(fieldsFor('26.3', unlocked).map(f => f.key), ['player', 'recipes']);
  assert.deepEqual(fieldsFor('1.21', unlocked).map(f => f.key), ['player', 'recipe']);
  assert.equal(advancementFolder('1.20.5'), 'advancements');
  assert.equal(advancementFolder('26.3'), 'advancement');
  assert.equal(packVersion({ pack: { min_format: 121, max_format: 121 } }), '26.3');
});

test('problems', () => {
  const known = new Set(['a:r']);
  const ok = problemsOf({ id: 'a:r', text: '', indent: '  ', json: { display: { icon: { id: 'minecraft:stone' }, title: 'T', description: '', background: 'minecraft:block/stone' }, criteria: { x: { trigger: 'minecraft:tick' } } } }, '26.3', known);
  assert.deepEqual(ok, []);
  const bad = problemsOf({ id: 'a:R', text: '', indent: '  ', json: { criteria: {}, requirements: [['nope']] } }, '26.3', known);
  assert.ok(bad.length >= 3);
  const required = problemsOf({ id: 'a:r', text: '', indent: '  ', json: { criteria: { x: { trigger: 'minecraft:recipe_unlocked' } } } }, '26.3', known);
  assert.ok(required.some(p => tr(p.text) === 'criteria.x: Missing key "conditions"'));
  const inside = problemsOf({ id: 'a:r', text: '', indent: '  ', json: { criteria: { x: { trigger: 'minecraft:recipe_unlocked', conditions: {} } } } }, '26.3', known);
  assert.ok(inside.some(p => tr(p.text) === 'criteria.x.conditions: Missing key "recipes"'));
  // As 0.7.1 wrote entity conditions in 26.4: refused, as Spyglass says.
  const old = problemsOf({ id: 'a:r', text: '', indent: '  ', json: { criteria: { x: { trigger: 'minecraft:using_item', conditions: { player: { condition: 'minecraft:entity_properties', entity: 'this', predicate: {} } } } } } }, '26.4', known);
  assert.ok(old.some(p => tr(p.text) === 'criteria.x.conditions.player: Missing key "type"'));
});

test('an ID cannot lead out of the folder of the advancements', () => {
  for (const ok of ['minecraft:story/root', 'my_pack:a/b.c/d-e', 'a.b:c', 'x:..y', 'x:y..'])
    assert.ok(ID_PATTERN.test(ok), ok);
  for (const bad of ['x:../y', 'x:a/../../y', 'x:..', 'x:.', 'x:a/./b', '..:y', '.:y', 'x:a//b', 'x:/a', 'x:a/', 'x:', 'X:y', 'x:a\b'])
    assert.equal(ID_PATTERN.test(bad), false, bad);
});

test('the trees of a datapack: placed as in the game, with what the game does not show', () => {
  const trees = treesOf(new Map<string, string | undefined>([
    ['a:root', undefined], ['a:x', 'a:root'], ['a:x2', 'a:x'], ['a:y', 'a:root'], ['a:z', 'a:root'],
    ['a:own', 'minecraft:story/root'], ['a:one', undefined], ['a:two', undefined], ['b:l1', 'b:l2'], ['b:l2', 'b:l1'], ['b:l3', 'b:l1'],
  ]));
  assert.deepEqual(trees.map(t => [t.root, t.columns, t.rows]), [['a:root', 3, 3], ['b:l1', 2, 1], ['minecraft:story/root', 2, 1], [undefined, 3, 1]]);
  const at = Object.fromEntries(trees[0].nodes.map(n => [n.id, [n.x, n.y, n.parent]]));
  assert.deepEqual(at, { 'a:root': [0, 1, undefined], 'a:x': [1, 0, 'a:root'], 'a:x2': [2, 0, 'a:x'], 'a:y': [1, 1, 'a:root'], 'a:z': [1, 2, 'a:root'] });
  assert.deepEqual(trees[2].nodes.map(n => [n.id, n.ghost]).sort(), [['a:own', false], ['minecraft:story/root', true]]);
  // In a circle no line is drawn between the two; what hangs on them stays.
  assert.deepEqual(trees.flatMap(t => t.nodes).filter(n => n.loop).map(n => [n.id, n.parent]).sort(), [['b:l1', undefined], ['b:l2', undefined]]);
});

test('a new child is in the folder of its parent, under a name that is free', () => {
  const taken = (...ids: string[]) => (id: string) => ids.includes(id);
  assert.equal(childId('a:shop/root', taken('a:shop/root'), 'x'), 'a:shop/new_advancement');
  assert.equal(childId('a:root', taken('a:root', 'a:new_advancement'), 'x'), 'a:new_advancement_2');
  assert.equal(childId('minecraft:story/root', taken(), 'x'), 'x:story/new_advancement');
});

test('an advancement with all under it, also in a circle', () => {
  const parents = new Map<string, string | undefined>([['r', undefined], ['a', 'r'], ['b', 'a'], ['c', 'b'], ['d', 'r'], ['x', 'y'], ['y', 'x']]);
  assert.deepEqual(withChildren('a', parents), ['a', 'b', 'c']);
  assert.deepEqual(withChildren('x', parents), ['x', 'y']);
  assert.deepEqual(withChildren('d', parents), ['d']);
});
