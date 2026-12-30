import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameData, type RawData } from '../src/item/core/data.ts';
import { Engine } from '../src/item/core/engine.ts';
import type { Obj, Val } from '../src/item/core/value.ts';
import { addFormRegistries } from '../src/forms/registries.ts';
import * as M from '../src/modifier/core.ts';
import { categoryOf, OTHER } from '../src/modifier/types.ts';

const load = (f: string, n: string) => JSON.parse(fs.readFileSync(`data/${f}/${n}.json`, 'utf8'));
const raw: RawData = { schema: load('enchantment', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
addFormRegistries(raw, load('enchantment', 'registries').reg);
const engine = (v: string) => new Engine(new GameData(raw, v));
const now = engine('26.4'), old = engine('1.21.11'), first = engine('1.20.5');
const problems = (e: Engine, v: Val, root: M.Root = 'file') => e.validate(M.rootRef(e, root), v).filter((i) => i.severity === 'error').map((i) => i.path.join('.') + ' ' + i.message);
const count = (n: number): Obj => ({ type: 'minecraft:set_count', count: n });
const types = (v: Val | undefined) => M.functionsOf(v).length;

test('one function is written alone, two or more in a sequence', () => {
  const one = M.add(now, undefined, count(1), 'file');
  assert.deepEqual(one, count(1));
  const two = M.add(now, one, count(2), 'file');
  assert.deepEqual(two, { type: 'minecraft:sequence', functions: [count(1), count(2)] });
  assert.deepEqual(M.add(now, two, count(3), 'file', 1), { type: 'minecraft:sequence', functions: [count(1), count(3), count(2)] });
  assert.deepEqual(M.remove(now, two, 0, 'file'), count(2));
  assert.deepEqual(M.remove(now, one, 0, 'file'), { type: 'minecraft:sequence', functions: [] });
  assert.deepEqual(M.move(now, two, 0, 1, 'file'), { type: 'minecraft:sequence', functions: [count(2), count(1)] });
  assert.equal(M.move(now, two, 0, 2, 'file'), two);
  // Before 26.3 told by `function`; a list becomes a sequence when it changes.
  const f = { function: 'minecraft:furnace_smelt' };
  assert.deepEqual(M.add(old, [f], f, 'file'), { function: 'minecraft:sequence', functions: [f, f] });
  assert.equal(types([f, f]), 2);
});

test('what a sequence has beside its functions stays, and the ID of another modifier is not alone in a file', () => {
  const condition = { type: 'minecraft:killed_by_player' };
  const all = { type: 'minecraft:sequence', functions: [count(1), count(2)], condition };
  assert.deepEqual(M.remove(now, all, 0, 'file'), { type: 'minecraft:sequence', functions: [count(2)], condition });
  assert.deepEqual(M.add(now, undefined, 'my:other', 'file'), { type: 'minecraft:sequence', functions: ['my:other'] });
  assert.deepEqual(M.add(now, undefined, 'my:other', 'modifier'), 'my:other');
  // One function, or a tag, may stand there without a list.
  assert.deepEqual(M.functionsOf({ type: 'sequence', functions: '#my:tag' }), [['functions']]);
  // A list of functions in another one stays a list.
  assert.deepEqual(M.remove(old, [count(1), count(2)], 0, 'functions'), [count(2)]);
});

test('a new function of each type, in each version, is one the game takes', () => {
  for (const e of [first, engine('1.21'), engine('1.21.5'), old, engine('26.1'), now]) {
    const all = M.functionTypes(e);
    assert.ok(all.length > 30);
    for (const type of all) {
      const made = M.newFunction(e, type);
      assert.deepEqual(problems(e, made), [], `${e.data.version} ${type} ${JSON.stringify(made)}`);
      assert.ok(M.isWrittenFor(e, made, 'file'));
      assert.notEqual(categoryOf(type), OTHER, type);
    }
    const two = M.add(e, M.newFunction(e, 'set_count'), M.newFunction(e, 'set_name'), 'file');
    assert.deepEqual(problems(e, two), []);
  }
  assert.ok(!M.functionTypes(now).includes('reference') && M.functionTypes(old).includes('reference'));
});

test('functions of another version are rewritten', () => {
  const before: Val = [
    { function: 'minecraft:set_count', count: 2, conditions: [{ condition: 'minecraft:random_chance', chance: 0.5 }] },
    { function: 'minecraft:filtered', item_filter: { items: 'minecraft:apple' }, on_pass: [{ function: 'minecraft:furnace_smelt' }] },
    { function: 'minecraft:reference', name: 'my:other' },
    { function: 'minecraft:furnace_smelt', conditions: [{ condition: 'minecraft:killed_by_player' }, { condition: 'minecraft:survives_explosion' }] },
  ];
  assert.ok(M.isWrittenFor(old, before, 'file') && !M.isWrittenFor(now, before, 'file'));
  const after = M.rewrite(now, before, 'file');
  assert.deepEqual(after, {
    type: 'minecraft:sequence', functions: [
      { type: 'minecraft:set_count', count: 2, condition: { type: 'minecraft:random_chance', chance: 0.5 } },
      { type: 'minecraft:filtered', item_filter: { items: 'minecraft:apple' }, on_pass: [{ type: 'minecraft:furnace_smelt' }] },
      'my:other',
      { type: 'minecraft:furnace_smelt', condition: { type: 'minecraft:all_of', terms: [{ type: 'minecraft:killed_by_player' }, { type: 'minecraft:survives_explosion' }] } },
    ],
  });
  assert.deepEqual(problems(now, after), []);
  assert.ok(M.isWrittenFor(now, after, 'file'));
  const back = M.rewrite(old, after, 'file');
  assert.deepEqual(problems(old, back), []);
  assert.ok(M.isWrittenFor(old, back, 'file'));
});
