import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameData, setNamespacedIds, writtenKey, type RawData } from '../src/item/core/data.ts';
import { Engine } from '../src/item/core/engine.ts';
import { get, type Val } from '../src/item/core/value.ts';
import { addFormRegistries } from '../src/forms/registries.ts';
import * as P from '../src/predicate/core.ts';
import { followPart, isProviderValue, partName, valueAt, withValue } from '../src/computer/part.ts';
import { categoryOf, OTHER } from '../src/predicate/types.ts';
import { PREDICATE_PATH, predicateId, predicates } from '../src/predicate/editor.ts';

const load = (folder: string, name: string) => JSON.parse(fs.readFileSync(`data/${folder}/${name}.json`, 'utf8'));
const raw: RawData = { schema: load('enchantment', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
addFormRegistries(raw, load('enchantment', 'registries').reg);
const engine = (v: string) => new Engine(new GameData(raw, v));
const now = engine('26.4'), old = engine('1.21.11');
const errors = (e: Engine, v: Val) => e.validate(P.predicateRef(), v).filter((i) => i.severity === 'error').map((i) => i.path.join('.') + ' ' + i.message);
const leaf = (name: string) => ({ type: 'minecraft:weather_check', [name]: true });
const [a, b, c] = ['a', 'b', 'c'].map(leaf);
const all = (...terms: Val[]) => ({ type: 'minecraft:all_of', terms });
const any = (...terms: Val[]) => ({ type: 'minecraft:any_of', terms });
const not = (term: Val) => ({ type: 'minecraft:inverted', term });

test('predicate files', () => {
  for (const p of ['/w/data/a/predicate/x.json', '/w/data/a/predicates/b/x.json']) assert.ok(PREDICATE_PATH.test(p));
  for (const p of ['/w/data/a/loot_table/x.json', '/w/predicate/x.json', '/w/data/a/predicate/x.txt']) assert.ok(!PREDICATE_PATH.test(p));
  assert.equal(predicateId('C:\\w\\data\\a\\predicates\\b\\x.json'), 'a:b/x');
  assert.deepEqual([{}, [], 'a:b', null].map((x) => predicates.accepts(x)), [true, true, false, false]);
  assert.ok(predicates.refuses!(null) && !predicates.refuses!({}));
});

test('every condition of every version starts as the game takes it', () => {
  for (const { id } of raw.registries.versions) {
    const e = engine(id);
    const types = P.conditionTypes(e);
    assert.ok(types.length >= 18, id);
    for (const type of types) {
      const v = P.newCondition(e, type);
      assert.deepEqual(Object.keys(v)[0], P.isNew(e) ? 'type' : 'condition');
      // An empty NOT waits for its condition.
      if (type !== 'inverted') assert.deepEqual(errors(e, v), [], `${id} ${type} ${JSON.stringify(v)}`);
      assert.notEqual(categoryOf(type), OTHER, type);
    }
  }
  assert.deepEqual(P.newCondition(now, 'random_chance'), { type: 'minecraft:random_chance', chance: 0.5 });
  assert.deepEqual(P.newCondition(old, 'time_check'), { condition: 'minecraft:time_check', value: { min: 0, max: 12000 }, period: 24000 });
});

test('the tree of a predicate', () => {
  const v = all(a, any(b, 'x:other'), not(c));
  assert.deepEqual(P.walk(v).map((n) => [n.path.join('.'), n.depth, P.kindOf(get(v, n.path))]), [
    ['', 0, 'all'], ['terms.0', 1, 'leaf'], ['terms.1', 1, 'any'], ['terms.1.terms.0', 2, 'leaf'], ['terms.1.terms.1', 2, 'ref'], ['terms.2', 1, 'not'], ['terms.2.term', 2, 'leaf']]);
  assert.deepEqual(P.walk([a, b]).map((n) => n.path), [[], [0], [1]]);
  // From 26.3 on, one condition may stand for the list.
  assert.deepEqual(P.walk({ type: 'all_of', terms: a }).map((n) => n.path), [[], ['terms']]);
  assert.deepEqual(P.ownerOf(v, ['terms', 1, 'terms', 0, 'raining']), ['terms', 1, 'terms', 0]);
  assert.deepEqual(P.parentOf(['terms', 1, 'terms', 0]), ['terms', 1]);
  assert.deepEqual(P.walk(undefined), []);
});

test('adding conditions', () => {
  const go = (root: Val | undefined, at: (string | number)[]) => { const r = P.add(now, root, at, c); assert.equal(get(r.value, r.at), c); return r.value; };
  assert.deepEqual(go(undefined, []), c);
  assert.deepEqual(go(a, []), all(a, c));
  assert.deepEqual(go(all(a), []), all(a, c));
  assert.deepEqual(go(all(a, b), ['terms', 0]), all(a, c, b));
  assert.deepEqual(go([a], []), [a, c]);
  assert.deepEqual(go({ type: 'minecraft:inverted' }, []), not(c));
  assert.deepEqual(go(not(a), ['term']), not(all(a, c)));
  assert.deepEqual(go({ type: 'minecraft:any_of', terms: a }, []), any(a, c));
  // A tag of predicates cannot be in a list.
  assert.deepEqual(go({ type: 'minecraft:any_of', terms: '#x:t' }, []), any({ type: 'minecraft:all_of', terms: '#x:t' }, c));
});

test('removing, copying and moving', () => {
  assert.deepEqual(P.remove(all(a, b), ['terms', 0]), { value: all(b), at: ['terms', 0] });
  assert.deepEqual(P.remove(all(a, b), ['terms', 1]), { value: all(a), at: ['terms', 0] });
  assert.deepEqual(P.remove(all(a), ['terms', 0]), { value: all(), at: [] });
  assert.deepEqual(P.remove(not(a), ['term']), { value: { type: 'minecraft:inverted' }, at: [] });
  assert.deepEqual(P.remove({ type: 'minecraft:any_of', terms: a }, ['terms']).value, any());
  assert.equal(P.remove(a, []).value, undefined);
  assert.deepEqual(P.duplicate(now, all(a, b), ['terms', 0]), { value: all(a, a, b), at: ['terms', 1] });
  assert.deepEqual(P.duplicate(now, a, []).value, all(a, a));
  assert.deepEqual(P.shift(all(a, b), ['terms', 0], 1), { value: all(b, a), at: ['terms', 1] });
  assert.deepEqual(P.shift(all(a, b), ['terms', 0], -1).value, all(a, b));
  const move = (root: Val, from: (string | number)[], to: (string | number)[], i: number) => { const v = get(root, from); const r = P.move(now, root, from, to, i); assert.deepEqual(get(r.value, r.at), v); return r.value; };
  assert.deepEqual(move(all(a, b, c), ['terms', 0], [], 3), all(b, c, a));
  assert.deepEqual(move(all(a, b, c), ['terms', 2], [], 0), all(c, a, b));
  assert.deepEqual(move(all(a, any(b)), ['terms', 0], ['terms', 1], 0), all(any(a, b)));
  assert.deepEqual(move(all(any(b), a), ['terms', 0, 'terms', 0], [], 1), all(any(), b, a));
  assert.deepEqual(move(all('x:y', any()), ['terms', 0], ['terms', 1], 0), all(any('x:y')));
  assert.deepEqual(move(all(a, { type: 'minecraft:inverted' }), ['terms', 0], ['terms', 1], 0), all(not(a)));
  // Equal ones are told apart by their places.
  assert.deepEqual(move(all('x:y', a, 'x:y'), ['terms', 2], [], 0), all('x:y', 'x:y', a));
  // Not into itself, a full NOT, or what is no group.
  for (const [from, to] of [[['terms', 0], ['terms', 0]], [['terms', 1], ['terms', 2]], [['terms', 1], ['terms', 0, 'terms', 0]]] as (string | number)[][][]) {
    const v = all(any(a), b, not(c));
    assert.deepEqual(P.move(now, v, from, to, 0).value, v);
  }
});

test('grouping and other types', () => {
  assert.deepEqual(P.wrap(now, all(a, b), ['terms', 1], 'any_of').value, all(a, any(b)));
  assert.deepEqual(P.wrap(now, a, [], 'inverted').value, not(a));
  // A list means AND: that is how a predicate of an older version becomes one of 26.3.
  assert.deepEqual(P.wrap(now, [a, b], [], 'all_of').value, all(a, b));
  assert.deepEqual(P.unwrap(all(any(b)), ['terms', 0]).value, all(b));
  assert.deepEqual(P.unwrap(all(a, b), []).value, all(a, b));
  assert.deepEqual(P.changeType(now, all(a, b), [], 'any_of').value, any(a, b));
  assert.deepEqual(P.changeType(now, a, [], 'all_of').value, all(a));
  assert.deepEqual(P.changeType(now, all(a, b), [], 'inverted').value, not(all(a, b)));
  assert.deepEqual(P.changeType(now, not(a), [], 'any_of').value, any(a));
  // What both have stays.
  const entity = { type: 'minecraft:entity_properties', entity: 'attacker', predicate: {} };
  assert.deepEqual(P.changeType(now, entity, [], 'entity_scores').value, { type: 'minecraft:entity_scores', entity: 'attacker', scores: {} });
  assert.deepEqual(P.changeType(now, entity, [], 'weather_check').value, { type: 'minecraft:weather_check', raining: true });
});

test('conditions in short', () => {
  assert.equal(P.summary({ type: 'entity_properties', entity: 'this', predicate: { 'minecraft:entity_type': 'minecraft:player' } }), 'this · player');
  assert.equal(P.summary({ condition: 'entity_properties', entity: 'this', predicate: { type: 'minecraft:player', flags: { is_baby: true } } }), 'this · player · flags');
  assert.equal(P.summary({ type: 'weather_check', raining: true }), 'raining: true');
  assert.equal(P.summary({ type: 'time_check', value: { min: 0, max: 100 }, period: 24000 }), 'value: 0 ~ 100 · period: 24000');
  assert.equal(P.summary('a:b'), 'a:b');
  assert.equal(P.summary(all(a)), '');
});

test('conditions of an older version written for a newer one, and back', () => {
  const v: Val = [
    { condition: 'minecraft:any_of', terms: [{ condition: 'minecraft:reference', name: 'a:b' }, { condition: 'minecraft:weather_check', raining: true }] },
    { condition: 'minecraft:inverted', term: { condition: 'minecraft:value_check', value: 1, range: { min: 1 } } },
    { condition: 'minecraft:block_state_property', block: 'minecraft:oak_log', properties: { axis: 'x' } },
  ];
  assert.ok(P.isWrittenFor(old, v) && !P.isWrittenFor(now, v));
  const next = P.rewrite(now, v);
  assert.deepEqual(next, { type: 'minecraft:all_of', terms: [
    { type: 'minecraft:any_of', terms: ['a:b', { type: 'minecraft:weather_check', raining: true }] },
    { type: 'minecraft:inverted', term: { type: 'minecraft:int_value_check', value: 1, test: { min: 1 } } },
    { type: 'minecraft:match_block', blocks: 'minecraft:oak_log', state: { axis: 'x' } },
  ] });
  assert.deepEqual(errors(now, next), []);
  assert.ok(P.isWrittenFor(now, next) && !P.isWrittenFor(old, next));
  assert.deepEqual(P.rewrite(old, any('a:b', a)), { condition: 'minecraft:any_of', terms: [{ condition: 'minecraft:reference', name: 'a:b' }, { condition: 'minecraft:weather_check', a: true }] });
});

test('components are asked for by their contents, or by being there', () => {
  const kind = (e: Engine, id: string, value: Val = {}) => {
    const map = e.resolve({ n: { k: 'ref', p: '::java::world::component::DataComponentPredicate' }, e: {} }, {});
    assert.equal(map.kind, 'struct');
    if (map.kind !== 'struct') return '';
    const r = e.resolve(e.dynType(e.dynFor(map, id)!, id), value);
    return r.attrs.presence ? 'presence' : r.kind === 'union' ? r.members.map((m) => e.resolve(m, value).kind).join() : r.kind;
  };
  for (const e of [old, now]) {
    assert.equal(kind(e, 'minecraft:custom_data'), 'struct,string');
    assert.equal(kind(e, 'minecraft:damage'), 'struct');
    assert.equal(kind(e, 'minecraft:enchantments', []), 'list');
    assert.equal(kind(e, 'minecraft:food'), 'presence');
    const item = (predicates: Val) => ({ ...P.newCondition(e, 'match_tool'), predicate: { predicates } });
    assert.deepEqual(errors(e, item({ 'minecraft:food': {}, 'minecraft:custom_data': { grade: 'rare' }, 'minecraft:enchantments': [] })), []);
  }
  assert.equal(kind(engine('1.21.5'), 'minecraft:damage'), 'struct');
});

test('a number provider stays one when its type changes', () => {
  const at = ['scores', 'hello'];
  const scores = (hello: Val): Val => ({ type: 'minecraft:entity_scores', entity: 'this', scores: { hello } });
  const fields = (hello: Val) => {
    const r = now.resolve(now.at(P.predicateRef(), scores(hello), at)!, hello);
    const m = r.kind === 'union' ? now.resolve(now.pick(r.members, hello)!, hello) : r;
    return m.kind === 'struct' ? m.fields.map((f) => f.key).join() : m.kind;
  };
  // As it is right after the type was chosen, with the values of the old one.
  for (const [type, has] of [['add', 'type,inputs'], ['abs', 'type,input'], ['constant', 'type,value']]) {
    const v = { type: 'minecraft:' + type, value: 0 };
    assert.equal(fields(v), has);
    // What is wrong is told of the provider, so that the fixes make it whole.
    const codes = now.validate(P.predicateRef(), scores(v)).map((i) => i.code + ' ' + i.path.join('.'));
    assert.deepEqual(codes, type === 'constant' ? [] : ['missing scores.hello', 'unknown scores.hello.value']);
  }
  assert.equal(fields({ min: 1 }), 'min,max');
  assert.equal(fields({}), 'min,max');
  assert.equal(fields(3), 'number');
  // What is new starts as a number, not as some provider of the game.
  const ref = now.at(P.predicateRef(), scores({ type: 'minecraft:sub' }), [...at, 'left'])!;
  assert.equal(now.generate(ref), 0);
});

test('suggested keys: IDs with their namespace as set, names as they are', () => {
  assert.deepEqual(['minecraft:food', 'my:thing', 'hello', 'mainhand'].map(writtenKey), ['minecraft:food', 'my:thing', 'hello', 'mainhand']);
  setNamespacedIds(false);
  try { assert.deepEqual(['minecraft:food', 'my:thing', 'hello'].map(writtenKey), ['food', 'my:thing', 'hello']); } finally { setNamespacedIds(true); }
});

test('a number of a predicate edited by the calculator is found again in its file', () => {
  const score = { type: 'minecraft:score', target: 'this', score: 's' }, path = ['terms', 0, 'scores', 'hello'];
  const file = (...terms: unknown[]) => ({ type: 'minecraft:all_of', terms });
  const scores = (hello: unknown) => ({ type: 'minecraft:entity_scores', scores: { hello } });
  const v = file(scores(score), scores(5));
  assert.equal(valueAt(v, path), score);
  assert.equal(valueAt(v, ['terms', 'x']), undefined);
  assert.deepEqual(withValue(v, path, 3), file(scores(3), scores(5)));
  assert.deepEqual(valueAt(v, path), score);
  assert.deepEqual(followPart(v, path, undefined), path);
  // Moved by a condition put before it, or changed where it is.
  assert.deepEqual(followPart(file(scores(5), scores(score)), path, score), ['terms', 1, 'scores', 'hello']);
  assert.deepEqual(followPart(file(scores(7)), path, score), path);
  // Two alike: it stays where it was. Gone, or a range now: nothing to edit.
  assert.deepEqual(followPart(file(scores(1), scores(score), scores(score)), path, score), path);
  assert.equal(followPart(file(), path, score), undefined);
  assert.equal(followPart(file(scores({ min: 1 })), path, 5), undefined);
  assert.deepEqual([1, 'a:b', score, { min: 1 }, [1], null].map(isProviderValue), [true, true, true, false, false, false]);
  assert.equal(partName(path), 'scores.hello');
});

test('a condition inside of another file: what may stand there, and where it went', () => {
  const chance = { type: 'minecraft:random_chance', chance: 0.5 };
  const bad = (e: Engine, root: 'predicate' | 'ref' | 'list' | 'item' | undefined, v: Val) => e.validate(P.rootRef(root), v).filter((i) => i.severity === 'error').length > 0;
  assert.equal(bad(now, 'ref', 'my:pred'), false);
  assert.equal(bad(now, 'predicate', 'my:pred'), true);
  assert.equal(bad(now, undefined, chance), false);
  // Before 26.3, the player of a criterion takes a list, and one condition alone would be read as an entity.
  const before = { condition: 'minecraft:random_chance', chance: 0.5 };
  assert.equal(bad(old, 'list', [before]), false);
  assert.equal(bad(old, 'list', before), true);
  // What an item has to be: a component without a predicate of its own is asked for by being there.
  assert.equal(bad(now, 'item', { items: 'minecraft:apple', count: { min: 2 }, predicates: { 'minecraft:food': {} } }), false);
  assert.equal(now.validate(P.rootRef('item'), { nothing: 1 }).length > 0, true);
  // Followed also when it is a list.
  const any = (v: unknown) => typeof v === 'object' && v !== null;
  const file = (...x: unknown[]) => ({ effects: x.map((requirements) => ({ requirements })) });
  assert.deepEqual(followPart(file(chance, [before]), ['effects', 0, 'requirements'], [before], any), ['effects', 1, 'requirements']);
  assert.equal(followPart(file(5), ['effects', 0, 'requirements'], chance, any), undefined);
});

test('the conditions of world generation are changed as those of predicates are', () => {
  const load = (folder: string, name: string) => JSON.parse(fs.readFileSync(`data/${folder}/${name}.json`, 'utf8')), world: RawData = { schema: load('world', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
  addFormRegistries(world, { ...load('tag', 'registries').reg, ...load('enchantment', 'registries').reg });
  try {
    for (const version of ['1.20.5', '26.1', '26.4']) for (const root of ['block', 'rule']) {
      P.speak(root);
      const e = new Engine(new GameData(world, version)), types = P.conditionTypes(e), errors = (v: Val) => e.validate(P.rootRef(root as 'block'), v).filter((i) => i.severity === 'error').map((i) => i.message);
      assert.ok(types.length >= 6 && types.every((x) => !x.includes(':')));
      const leaf = root === 'block' ? 'matching_blocks' : 'block_match';
      for (const type of types) {
        let v: Val = P.newCondition(e, type);
        // What has to have one within it gets one.
        if (P.kindOf(v) === 'not') v = P.add(e, v, [], P.newCondition(e, leaf)).value!;
        assert.deepEqual(errors(v), [], `${version} ${type}`);
        assert.equal(P.typeOf(v), type);
      }
      if (!types.includes('all_of')) { assert.equal(root + version, 'rule' + version); continue; }
      const two = P.add(e, P.newCondition(e, leaf), [], P.newCondition(e, leaf)), not = P.wrap(e, two.value!, two.at, 'inverted');
      assert.deepEqual(errors(not.value!), []);
      assert.deepEqual(P.walk(not.value).map((x) => x.depth), [0, 1, 1, 2]);
      assert.deepEqual(P.unwrap(not.value!, not.at).value, two.value);
      assert.deepEqual(P.childrenOf(P.changeType(e, two.value!, [], 'any_of').value).length, 2);
      assert.equal(P.childrenOf(P.move(e, not.value!, [root === 'block' ? 'predicates' : 'rules', 0], [], 2).value).length, 2);
      assert.equal(P.walk(P.remove(two.value, two.at).value).length, 2);
      assert.ok(P.isWrittenFor(e, not.value));
    }
  } finally { P.speak(undefined); }
});
