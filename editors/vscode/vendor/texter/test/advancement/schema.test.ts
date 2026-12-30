import test from 'node:test';
import assert from 'node:assert/strict';
import type { Json } from '../../src/advancement/core/model.ts';
import { defaultOf, getAt, resolve, setAt, type Choice } from '../../src/advancement/core/schema.ts';

test('paths', () => {
  const root: { [k: string]: Json } = {};
  setAt(root, ['conditions', 'player', 'predicate', 'flags', 'is_sneaking'], true);
  assert.deepEqual(root, { conditions: { player: { predicate: { flags: { is_sneaking: true } } } } });
  assert.equal(getAt(root, ['conditions', 'player', 'predicate', 'flags', 'is_sneaking']), true);
  setAt(root, ['conditions', 'items'], [{ items: 'minecraft:stone' }, { items: 'minecraft:dirt' }]);
  setAt(root, ['conditions', 'items', 0], undefined);
  assert.deepEqual(getAt(root, ['conditions', 'items']), [{ items: 'minecraft:dirt' }]);
  setAt(root, ['conditions', 'player'], undefined);
  assert.deepEqual(Object.keys(root.conditions as object), ['items']);
});

test('components from mcdoc', async () => {
  const { componentSchema, componentPredicateSchema, predicateKeys } = await import('../../src/advancement/core/mcdoc.ts');
  const food = resolve(componentSchema('minecraft:food', '26.3'), '26.3') as { k: string; fields: { key: string; required?: boolean }[] };
  assert.equal(food.k, 'struct');
  assert.deepEqual(food.fields.filter(f => f.required).map(f => f.key), ['nutrition', 'saturation']);
  assert.deepEqual(defaultOf(componentSchema('minecraft:food', '26.3'), '26.3'), { nutrition: 0, saturation: 0 });
  assert.equal(resolve(componentSchema('minecraft:rarity', '26.3'), '26.3').k, 'enum');
  assert.equal(resolve(componentSchema('minecraft:lore', '26.3'), '26.3').k, 'list');
  // Text components are text or an object or a list.
  const name = resolve(componentSchema('minecraft:custom_name', '26.3'), '26.3') as { k: string; options?: Choice[] };
  assert.equal(name.k, 'choice');
  assert.ok(name.options!.some(o => o.test('hi')));
  const damage = resolve(componentPredicateSchema('minecraft:damage', '26.3'), '26.3') as { fields: { key: string; s: { k: string } }[] };
  assert.deepEqual(damage.fields.map(f => [f.key, f.s.k]), [['damage', 'range'], ['durability', 'range']]);
  assert.ok(predicateKeys().includes('minecraft:enchantments'));
  assert.equal(resolve(componentSchema('minecraft:unknown_thing', '26.3'), '26.3').k, 'json');
});
