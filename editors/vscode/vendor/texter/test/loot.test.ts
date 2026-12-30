import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameData, type RawData } from '../src/item/core/data.ts';
import { Engine } from '../src/item/core/engine.ts';
import { get, type Obj, type Val } from '../src/item/core/value.ts';
import { addFormRegistries } from '../src/forms/registries.ts';
import * as L from '../src/loot/core.ts';
import * as R from '../src/loot/roll.ts';
import * as M from '../src/modifier/core.ts';
import { newCondition } from '../src/predicate/core.ts';

const load = (f: string, n: string) => JSON.parse(fs.readFileSync(`data/${f}/${n}.json`, 'utf8'));
const raw: RawData = { schema: load('enchantment', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
addFormRegistries(raw, load('enchantment', 'registries').reg);
const engine = (v: string) => new Engine(new GameData(raw, v));
const now = engine('26.4'), old = engine('1.21.11'), first = engine('1.20.5');
const problems = (e: Engine, v: Val) => e.validate(L.tableRef(), v).filter((i) => i.severity === 'error').map((i) => i.path.join('.') + ' ' + i.message);

const item = (name: string, more: Obj = {}): Obj => ({ type: 'minecraft:item', name: 'minecraft:' + name, ...more });
const pool = (entries: Val[], more: Obj = {}): Obj => ({ rolls: 1, entries, ...more });
/** Numbers that look random, the same each time. */
const random = (seed = 1) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const world = (more: Partial<R.World> = {}): R.World => ({ luck: 0, level: 0, passes: () => true, tables: {}, tags: {}, random: random(), ...more });
const share = (r: R.Result, id: string) => (r.items.find((x) => x.id === 'minecraft:' + id)?.runs ?? 0) / r.runs;
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not near ${b}`);

test('new parts are what the game takes, in each version', () => {
  for (const e of [first, engine('1.21'), engine('1.21.5'), old, engine('26.1'), now]) {
    const types = L.entryTypes(e);
    assert.ok(types.length > 7);
    for (const type of types) {
      let table = { pools: [L.newPool(e)] } as Val;
      table = L.insert(table, ['pools', 0, 'entries'], L.newEntry(e, type)).value;
      assert.deepEqual(problems(e, table), [], `${e.data.version} ${type}`);
      assert.deepEqual(problems(e, L.changeType(e, table, ['pools', 0, 'entries', 0], type)), [], `${e.data.version} to ${type}`);
      assert.ok(L.isWrittenFor(e, table));
    }
    const both = [newCondition(e, 'killed_by_player'), newCondition(e, 'random_chance')];
    let entry = item('stone', L.isNew(e) ? { condition: { type: 'minecraft:all_of', terms: both } } : { conditions: both });
    entry = L.withCount(e, L.addFunction(e, entry, M.newFunction(e, 'set_name')), 1, 3);
    assert.deepEqual([L.conditionsOf(e, entry).length, L.functionsOf(e, entry).length, L.countOf(e, entry)], [2, 2, { min: 1, max: 3 }]);
    assert.deepEqual(problems(e, { pools: [pool([entry])] }), []);
    delete entry[L.conditionKey(e)];
    delete entry[L.functionKey(e)];
    assert.deepEqual(entry, item('stone'));
  }
});

test('those of an OR are one condition, and none are in what an editor was opened for', () => {
  const or = { type: 'any_of', terms: ['a:x', 'a:y'] };
  const none: Obj = { rolls: 1, entries: [], condition: { type: 'minecraft:all_of', terms: [] }, modifier: M.build(now, [], 'modifier') };
  assert.deepEqual([L.conditionsOf(now, none), L.functionsOf(now, none), problems(now, { pools: [none] })], [[], [], []]);
  assert.equal(L.conditionsOf(now, { condition: or }).length, 1);
});

test('entries move within a list, into groups and to other pools', () => {
  const group: Obj = { type: 'group', children: [item('c')] };
  const t: Val = { pools: [pool([item('a'), item('b'), group]), pool([item('d')])] };
  const names = (v: Val) => JSON.stringify(v).match(/"minecraft:[a-d]"/g)!.join('').replace(/"|minecraft:/g, '');
  const at = (r: L.Changed) => [names(r.value), get(r.value, [...r.at, 'name'])];
  assert.deepEqual(at(L.move(t, ['pools', 0, 'entries', 0], ['pools', 0, 'entries'], 2)), ['bacd', 'minecraft:a']);
  assert.deepEqual(at(L.move(t, ['pools', 0, 'entries', 1], ['pools', 0, 'entries'], 0)), ['bacd', 'minecraft:b']);
  // The group itself moves up by one.
  const into = L.move(t, ['pools', 0, 'entries', 0], ['pools', 0, 'entries', 2, 'children'], 1);
  assert.deepEqual([...at(into), into.at], ['bcad', 'minecraft:a', ['pools', 0, 'entries', 1, 'children', 1]]);
  assert.deepEqual(at(L.move(t, ['pools', 0, 'entries', 0], ['pools', 1, 'entries'], 1)), ['bcda', 'minecraft:a']);
  assert.equal(L.move(t, ['pools', 0, 'entries', 2], ['pools', 0, 'entries', 2, 'children'], 0).value, t);
  assert.deepEqual(L.ownerOf(t, ['pools', 0, 'entries', 2, 'children', 0, 'name']), ['pools', 0, 'entries', 2, 'children', 0]);
  assert.deepEqual(L.ownerOf(t, ['pools', 0, 'rolls']), ['pools', 0]);
  assert.deepEqual(L.remove(t, ['pools', 0, 'entries', 2]).at, ['pools', 0, 'entries', 1]);
  assert.deepEqual(L.remove(t, ['pools', 1, 'entries', 0]).at, ['pools', 1]);
});

test('a copied entry goes after the chosen one, and a pool after its pool', () => {
  const t: Val = { pools: [pool([item('a'), { type: 'group', children: [item('b')] }]), pool([item('c')])] };
  const at = (chosen: (string | number)[], part: Val) => L.paste(now, t, chosen, part)?.at;
  assert.deepEqual(at(['pools', 0, 'entries', 0], item('x')), ['pools', 0, 'entries', 1]);
  assert.deepEqual(at(['pools', 0, 'entries', 1, 'children', 0], item('x')), ['pools', 0, 'entries', 1, 'children', 1]);
  assert.deepEqual(at(['pools', 0], item('x')), ['pools', 0, 'entries', 2]);
  assert.deepEqual(at([], item('x')), ['pools', 1, 'entries', 1]);
  assert.deepEqual(at(['pools', 0, 'entries', 0], pool([])), ['pools', 1]);
  assert.deepEqual(at([], pool([])), ['pools', 2]);
  assert.deepEqual(L.paste(now, undefined, [], item('x'))?.value, { pools: [pool([item('x')])] });
  for (const other of ['text', 3, null, [], {}, { type: 'other' }] as Val[]) assert.equal(at([], other), undefined);
});

test('a table of another version is written as this one has it, and back', () => {
  const before: Val = { type: 'minecraft:entity', pools: [{ rolls: 1, conditions: [{ condition: 'minecraft:killed_by_player' }], entries: [
    { type: 'minecraft:tag', name: 'minecraft:planks', expand: true, conditions: [{ condition: 'minecraft:killed_by_player' }, { condition: 'minecraft:random_chance', chance: 0.5 }] },
    item('stone', { functions: [{ function: 'minecraft:set_count', count: 2 }, { function: 'minecraft:furnace_smelt' }] })] }], functions: [{ function: 'minecraft:explosion_decay' }] };
  assert.deepEqual([L.isWrittenFor(old, before), L.isWrittenFor(now, before)], [true, false]);
  const after = L.rewrite(now, before);
  assert.deepEqual(problems(now, after), []);
  assert.ok(L.isWrittenFor(now, after));
  assert.deepEqual(problems(old, L.rewrite(old, after)), []);
  assert.deepEqual(get(L.rewrite(old, after), ['pools', 0, 'entries', 1]), get(before, ['pools', 0, 'entries', 1]));
});

test('weights, quality and luck', () => {
  const p = pool([item('iron_ingot', { weight: 70 }), item('gold_ingot', { weight: 25, quality: 1 }), item('diamond', { weight: 5, quality: 2 })]);
  const at = (w: R.World) => [...R.chances(p, ['pools', 0], w).values()].map((x) => Math.round(x * 1000) / 10);
  assert.deepEqual(at(world()), [70, 25, 5]);
  assert.deepEqual(at(world({ luck: 10 })), [53.8, 26.9, 19.2]);
  // Luck can take one out.
  assert.deepEqual(at(world({ luck: -3 })), [76.1, 23.9]);
  // Conditions with a chance count: 3 in 10 are cooked, the rest are not; and one that may not be there leaves more to others.
  const some = (chance: number): Obj => ({ condition: { type: 'random_chance', chance } });
  const of = (entries: Val[]) => [...R.chances(pool(entries), ['pools', 0], world())].sort().map(([, x]) => Math.round(x * 1000) / 1000);
  assert.deepEqual(of([{ type: 'alternatives', children: [item('a', some(0.3)), item('b')] }]), [0.3, 0.7]);
  assert.deepEqual(of([item('a', some(0.5)), item('b')]), [0.25, 0.75]);
  assert.deepEqual(of([item('a', some(0.5))]), [0.5]);
  assert.equal(of(Array.from({ length: 30 }, () => item('a', some(0.5)))).length, 30);
  const r = R.simulate({ pools: [p] }, world(), 20_000);
  near(share(r, 'iron_ingot'), 0.7); near(share(r, 'gold_ingot'), 0.25); near(share(r, 'diamond'), 0.05);
  assert.equal(r.empty, 0);
});

test('groups of entries: the first that can, all, and until one cannot', () => {
  const never: Obj = { conditions: [{ condition: 'random_chance', chance: 0 }] };
  const ids = (e: Obj) => R.simulate({ pools: [pool([e])] }, world(), 300).items.map((x) => x.id.slice(10)).sort();
  assert.deepEqual(ids({ type: 'alternatives', children: [item('a', never), item('b'), item('c')] }), ['b']);
  assert.deepEqual(ids({ type: 'group', children: [item('a', never), item('b'), item('c')] }), ['b', 'c']);
  assert.deepEqual(ids({ type: 'sequence', children: [item('a'), item('b', never), item('c')] }), ['a']);
});

test('rolls, counts, conditions, tags and other tables', () => {
  const run = (t: Val, w: Partial<R.World> = {}, n = 4000) => R.simulate(t, world(w), n);
  const mean = (r: R.Result) => r.items.reduce((a, x) => a + x.count, 0) / r.runs;
  near(mean(run({ pools: [pool([item('a')], { rolls: { min: 1, max: 3 } })] })), 2, 0.05);
  near(mean(run({ pools: [pool([item('a')], { rolls: 1, bonus_rolls: 1.5 })] }, { luck: 2 })), 4, 0.001);
  const counted = (fn: Obj) => ({ pools: [pool([item('a', { modifier: fn })])] });
  near(mean(run(counted({ type: 'set_count', count: { type: 'uniform', min: 2, max: 4 } }))), 3, 0.05);
  near(mean(run(counted({ type: 'sequence', functions: [{ type: 'set_count', count: 9 }, { type: 'limit_count', limit: { max: 5 } }] }))), 5, 0.001);
  near(mean(run(counted({ type: 'enchanted_count_increase', enchantment: 'looting', count: { type: 'uniform', min: 0, max: 1 } }), { level: 3 })), 2.5, 0.06);
  near(mean(run(counted({ type: 'apply_bonus', enchantment: 'fortune', formula: 'ore_drops' }), { level: 3 })), 2.2, 0.06);
  const killed: Val = { type: 'killed_by_player' }, guarded: Val = { pools: [pool([item('a')], { condition: { type: 'all_of', terms: [killed, { type: 'random_chance', chance: 0.25 }] } })] };
  near(1 - run(guarded).empty / 4000, 0.25, 0.03);
  assert.equal(run(guarded, { passes: () => false }).empty, 4000);
  assert.deepEqual([...R.needsOf(guarded, {}).unknown.values()], [killed]);

  const tag = (expand: boolean): Val => ({ pools: [pool([{ type: 'tag', items: '#x:t', expand }])] }), tags = { 'x:t': ['minecraft:a', 'minecraft:b'] };
  near(share(run(tag(true), { tags }), 'a'), 0.5, 0.03);
  assert.equal(share(run(tag(false), { tags }), 'a'), 1);
  const outer: Val = { pools: [pool([{ type: 'loot_table', value: 'x:inner' }])] }, tables = { 'x:inner': { pools: [pool([item('a'), { type: 'loot_table', value: 'x:inner' }])] } as Val };
  assert.deepEqual(R.needsOf(outer, {}).tables, ['x:inner']);
  // One that names itself gives nothing there.
  const r = run(outer, { tables });
  near(share(r, 'a'), 0.5, 0.03);
  assert.equal(r.items.length, 1);
  assert.deepEqual(run(outer).items.map((x) => x.id), ['%table x:inner']);
});
