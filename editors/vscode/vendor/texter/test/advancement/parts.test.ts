import test from 'node:test';
import assert from 'node:assert/strict';
import type { JsonObject } from '../../src/advancement/core/model.ts';
import { defaultLayout, joinGroup, leaveGroup, linksOf, loadedPositions, ownGroup, partsOf, place, removeGroup, savedPositions, setGroups, sizeOf } from '../../src/advancement/webview/parts.ts';
import { removeCriterion } from '../../src/advancement/core/model.ts';
import { store } from '../../src/advancement/webview/store.ts';

const make = (): JsonObject => ({ criteria: { a: { trigger: 'minecraft:tick' }, b: { trigger: 'minecraft:tick' }, c: { trigger: 'minecraft:tick' } } });

test('parts and links', () => {
  const json = make();
  json.display = { icon: { id: 'minecraft:stone' }, title: 'T', description: '' };
  json.rewards = { experience: 1 };
  json.parent = 'x:root';
  // The root is always there; parent and display lead into it.
  assert.deepEqual(partsOf(json).map(p => p.key), ['parent', 'display', 'adv', 'c:a', 'c:b', 'c:c', 'g:0', 'g:1', 'g:2', 'rewards']);
  const links = linksOf(json).map(l => l.from + '>' + l.to);
  assert.deepEqual(links, ['parent>adv', 'display>adv', 'adv>c:a', 'adv>c:b', 'adv>c:c', 'c:a>g:0', 'g:0>rewards', 'c:b>g:1', 'g:1>rewards', 'c:c>g:2', 'g:2>rewards']);
  // From left to right.
  const laid = defaultLayout(json);
  assert.ok(laid.get('display')!.x < laid.get('adv')!.x && laid.get('adv')!.x < laid.get('c:a')!.x && laid.get('c:a')!.x < laid.get('g:0')!.x && laid.get('g:0')!.x < laid.get('rewards')!.x);
  assert.deepEqual(partsOf({ criteria: {} }).map(p => p.key), ['adv']);
});

test('requirement groups', () => {
  const json = make();
  // b joins the group of a: (a OR b) AND c; b's own group is gone.
  joinGroup(json, 'b', 0);
  assert.deepEqual(json.requirements, [['a', 'b'], ['c']]);
  // Back to its own group: the default again, so requirements is left out.
  ownGroup(json, 'b');
  assert.deepEqual(json.requirements, [['a'], ['c'], ['b']]);
  setGroups(json, [['a'], ['b'], ['c']]);
  assert.equal(json.requirements, undefined);
  joinGroup(json, 'c', 0);
  leaveGroup(json, 'a', 0);
  assert.deepEqual(json.requirements, [['c'], ['b']]);
  removeGroup(json, 0);
  assert.deepEqual(json.requirements, [['b']]);
  // The last group stays: an empty list is refused by the game.
  removeGroup(json, 0);
  assert.deepEqual(json.requirements, [['b']]);
});

test('a new requirement is placed beside its criterion, wherever that was put', () => {
  const json = make();
  store.current = 'x:a';
  store.nodes = new Map([['x:a', { id: 'x:a', text: '', indent: '  ', json, origin: 'x:a' }]]);
  store.positions = new Map();
  place();
  // A criterion added far from the column, as a double click puts it, and its own requirement.
  (json.criteria as JsonObject).d = { trigger: 'minecraft:impossible' };
  store.positions.set('c:d', { x: 900, y: -400 });
  place();
  const c = store.positions.get('c:d')!, g = store.positions.get('g:3')!;
  const [cw, ch] = sizeOf('criterion'), [, gh] = sizeOf('group');
  assert.ok(g.x > c.x + cw && g.x - c.x < 400, JSON.stringify([c, g]));
  assert.equal(g.y + gh / 2, c.y + ch / 2);
});

test('requirements keep their places when one before them goes, and between sessions', () => {
  const json = make();
  store.current = 'x:a';
  store.nodes = new Map([['x:a', { id: 'x:a', text: '', indent: '  ', json, origin: 'x:a' }]]);
  store.positions = new Map();
  store.groupsPlaced = undefined;
  place();
  store.positions.set('g:2', { x: 999, y: 7 });
  // Without requirements every criterion is its own: c was the third, and is now the second.
  removeCriterion(json, 'b');
  place();
  assert.deepEqual(store.positions.get('g:1'), { x: 999, y: 7 });
  assert.equal(store.positions.has('g:2'), false);
  // Kept by their criteria; places kept by index before are left to place().
  const saved = savedPositions(json);
  assert.deepEqual(saved['G:c'], { x: 999, y: 7 });
  assert.equal(Object.keys(saved).some(k => k.startsWith('g:')), false);
  const loaded = loadedPositions({ ...saved, 'g:0': { x: 1, y: 1 } }, json);
  assert.deepEqual(loaded.get('g:1'), { x: 999, y: 7 });
  assert.notDeepEqual(loaded.get('g:0'), { x: 1, y: 1 });
  assert.deepEqual(loaded.get('c:a'), store.positions.get('c:a'));
});
