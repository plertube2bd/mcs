import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/tag/core.ts';
import { idAt } from '../src/newFile.ts';
import { idsOf } from '../src/tag/registries.ts';

test('the registry of a tag is that of its folder, also as it was named before 1.21', () => {
  const at = (f: string) => { const p = T.placeOf(f); return p && [p.id, p.registry, p.folder]; };
  assert.deepEqual(at('/w/data/forge/tags/item/flame_swords.json'), ['forge:flame_swords', 'item', 'item']);
  assert.deepEqual(at('c:\\w\\data\\minecraft\\tags\\blocks\\mineable\\axe.json'), ['minecraft:mineable/axe', 'block', 'blocks']);
  assert.deepEqual(at('/w/data/a/tags/worldgen/biome/has_structure/x.json'), ['a:has_structure/x', 'worldgen/biome', 'worldgen/biome']);
  assert.deepEqual(at('/w/data/minecraft/tags/functions/tick.json'), ['minecraft:tick', 'function', 'functions']);
  for (const f of ['/w/data/a/tags/item.json', '/w/data/a/tags/worldgen/biome.json', '/w/data/a/recipe/x.json']) assert.equal(at(f), undefined);
});

test('a tag is created in the folder its registry has in a version', () => {
  assert.equal(T.folderOf('block', '26.4'), 'block');
  assert.equal(T.folderOf('minecraft:block', '1.20.4'), 'blocks');
  assert.equal(T.folderOf('worldgen/biome', '1.20.4'), 'worldgen/biome');
  assert.equal(T.folderOf('biome', '26.4'), 'worldgen/biome');
  assert.equal(T.folderOf('banner_pattern', '1.20.4'), 'banner_pattern');
});

test('a new file is in the folder that is asked for, and its path says its ID', () => {
  assert.equal(idAt('data/a/tags/block/x/y.json', 'tags/block'), 'a:x/y');
  assert.equal(idAt(' data/a/worldgen/feature/x.json ', 'worldgen/feature'), 'a:x');
  for (const f of ['data/a/tags/item/x.json', 'data/a/tags/block.json', 'data/a/tags/block/.json', 'data/a/tags/block/../x.json', 'data/a/tags/block/x//y.json', 'data/A/tags/block/x.json', '/data/a/tags/block/x.json', 'data/a/tags/block/x']) assert.equal(idAt(f, 'tags/block'), undefined, f);
});

test('values are written as short as they can be', () => {
  assert.equal(T.valueFor('a:x', true), 'a:x');
  assert.deepEqual(T.valueFor('a:x', false), { id: 'a:x', required: false });
  assert.deepEqual(T.valueFor('a:y', true, { id: 'a:x', required: false, note: 1 }), { id: 'a:y', note: 1 });
  assert.deepEqual(T.add({ replace: true, values: ['minecraft:stone'] }, ['stone', 'dirt', 'dirt', '#planks']), { replace: true, values: ['minecraft:stone', 'dirt', '#planks'] });
  const abcd = { replace: true, values: ['a', 'b', 'c', 'd'] };
  assert.deepEqual(T.move(abcd, [0], 3), { tag: { replace: true, values: ['b', 'c', 'a', 'd'] }, at: [2] });
  assert.deepEqual(T.move(abcd, [3, 0], 2), { tag: { replace: true, values: ['b', 'a', 'd', 'c'] }, at: [1, 2] });
  assert.deepEqual(T.move(abcd, [1], 1).tag, abcd);
});

test('selecting: one, with Ctrl one more or less, with Shift all between', () => {
  const order = ['a', 'b', 'c', 'd', 'e'], none = { ctrl: false, shift: false }, ctrl = { ctrl: true, shift: false }, shift = { ctrl: false, shift: true };
  const keys = (p: T.Picked<string>) => [...p.keys].sort().join('');
  let p = T.pick({ keys: new Set<string>() }, order, 'd', none);
  p = T.pick(p, order, 'b', shift);
  assert.equal(keys(p), 'bcd');
  // The range is from the one that was clicked first.
  p = T.pick(p, order, 'e', shift);
  assert.equal(keys(p), 'de');
  p = T.pick(p, order, 'a', ctrl);
  assert.equal(keys(p), 'ade');
  assert.equal(keys(T.pick(p, order, 'a', ctrl)), 'de');
  assert.equal(keys(T.pick(p, order, 'b', { ctrl: true, shift: true })), 'abde');
  assert.equal(keys(T.pick(p, order, 'c', none)), 'c');
  assert.equal(keys(T.pick({ keys: new Set(['x']), from: 'x' }, order, 'c', shift)), 'c');
});

test('tags that contain each other are found, by the shortest way', () => {
  const graph: T.Graph = { 'x:a': [], 'x:b': ['x:c'], 'x:c': ['x:a', 'x:b2'], 'x:b2': ['x:c'], 'x:e': ['x:f'], 'x:f': ['x:e'], 'x:g': ['x:e'] };
  assert.deepEqual(T.circle(graph, 'x:a', 'x:b'), ['x:a', 'x:b', 'x:c', 'x:a']);
  assert.deepEqual(T.circle(graph, 'x:a', 'x:a'), ['x:a', 'x:a']);
  assert.equal(T.circle(graph, 'x:a', 'x:g'), undefined);
  assert.deepEqual(T.circleBelow(graph, 'x:a', 'x:g'), ['x:e', 'x:f', 'x:e']);
  const found = T.problemsOf({ values: ['#x:b', '#x:g', '#x:a', '#x:none'] }, 'x:a', graph, undefined, { ids: true, tags: true });
  assert.deepEqual(found.map((p) => [p.index, p.kind]), [[0, 'circle'], [1, 'below'], [2, 'circle']]);
  // A long chain is no circle.
  const chain: T.Graph = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`x:${i}`, [`x:${i + 1}`]]));
  assert.equal(T.circle(chain, 'x:self', 'x:0'), undefined);
});

test('problems: IDs that are wrong, twice, or not there', () => {
  const known = new Set(['minecraft:stone', '#minecraft:planks', 'my:block']);
  const kinds = (values: any[], complete = { ids: true, tags: true }) => T.problemsOf({ values }, 'x:a', {}, known, complete).map((p) => `${p.index} ${p.kind}`);
  assert.deepEqual(kinds(['stone', 'minecraft:stone', 'Bad Id', '#planks', 'my:block']), ['1 twice', '2 id']);
  assert.deepEqual(kinds(['minecraft:none', { id: 'minecraft:none2', required: false }, 'other:x', '#minecraft:none']), ['0 missing', '2 elsewhere', '3 missing']);
  assert.deepEqual(kinds(['minecraft:none'], { ids: false, tags: true }), ['0 elsewhere']);
});

test('search goes over IDs and names, those that start with it first', () => {
  const ids = ['minecraft:iron_sword', 'minecraft:sword_x', 'minecraft:wooden_sword', '#minecraft:swords', 'a:b/swordfish'];
  assert.deepEqual(T.search(ids, 'sword', {}), ['minecraft:sword_x', '#minecraft:swords', 'a:b/swordfish', 'minecraft:iron_sword', 'minecraft:wooden_sword']);
  assert.deepEqual(T.search(ids, '나무', { 'minecraft:wooden_sword': '나무 검' }), ['minecraft:wooden_sword']);
  assert.deepEqual(T.search(ids, 'iron sword', {}), ['minecraft:iron_sword']);
  assert.deepEqual(T.search(ids, '#sw', {}), ['#minecraft:swords']);
});

test('every registry the game has tags of is listed, with its tags', () => {
  const load = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const data = [load('data/item/registries.json'), load('data/enchantment/registries.json'), load('data/tag/registries.json')];
  for (const registry of ['item', 'block', 'entity_type', 'fluid', 'damage_type', 'enchantment', 'game_event', 'point_of_interest_type', 'villager_trade', 'timeline', 'worldgen/biome', 'worldgen/structure', 'worldgen/feature', 'worldgen/world_preset']) {
    assert.ok((idsOf(data, '26.4', registry)?.length ?? 0) > 1, registry);
    assert.ok((idsOf(data, '26.4', 'tag/' + registry)?.length ?? 0) > 0, 'tag/' + registry);
  }
  assert.ok(idsOf(data, '26.4', 'item')!.includes('wooden_sword'));
  assert.equal(idsOf(data, '1.20.5', 'dialog'), undefined);
  assert.equal(idsOf(data, '26.4', 'nothing'), undefined);
});

test('find: text, case, whole words and regular expressions, in IDs and names', () => {
  const ids = ['minecraft:stone', 'minecraft:stone_bricks', 'minecraft:sandstone', '#minecraft:stone_tool', 'my:Stone/x'];
  const found = (text: string, o: Partial<T.FindOptions> = {}) => { const test = T.matcher(text, { case: false, word: false, regex: false, ...o }); return test && ids.filter((id) => test(id, id === ids[0] ? '돌 a.b' : undefined)).map((id) => ids.indexOf(id)); };
  assert.deepEqual(found('stone'), [0, 1, 2, 3, 4]);
  assert.deepEqual(found('Stone', { case: true }), [4]);
  assert.deepEqual(found('stone', { word: true }), [0, 4]);
  assert.deepEqual(found('^stone', { regex: true }), [0, 1]);
  assert.deepEqual(found('^#|_bricks$', { regex: true }), [1, 3]);
  assert.deepEqual(found('minecraft:s'), [0, 1, 2, 3]);
  assert.deepEqual(found('돌', { word: true }), [0]);
  assert.deepEqual(found('a.b'), [0]);
  assert.deepEqual(found('a?b'), []);
  assert.equal(found('(', { regex: true }), undefined);
  assert.deepEqual(found('('), []);
});
