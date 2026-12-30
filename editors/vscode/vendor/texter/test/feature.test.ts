// FeaturER: how features are built, where they are put, and that all of the game are known.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addFormRegistries } from '../src/forms/registries.ts';
import { GameData, type RawData } from '../src/item/core/data.ts';
import { Engine, type Ref } from '../src/item/core/engine.ts';
import { isObj, type Obj, type Val } from '../src/item/core/value.ts';
import { INLINE } from '../src/world/feature/build.ts';
import { boundsOf } from '../src/world/feature/chart.ts';
import { LookMaker, lookKey } from '../src/world/feature/looks.ts';
import { chancesOf, Dice, heightsOf, intOf, meanOf } from '../src/world/feature/numbers.ts';
import { outcomeOf } from '../src/world/feature/placing.ts';
import { chunkOf, fieldOf, sharesOf, show, stageOf, statsOf } from '../src/world/feature/scene.ts';
import { placeOf, provided, rangeOf, Space, type Library } from '../src/world/feature/space.ts';
import { read, seeded } from '../src/world/noise/core.ts';
import { preset, presetNames, type Presets } from '../src/world/presets.ts';

const load = (folder: string, name: string) => JSON.parse(fs.readFileSync(`data/${folder}/${name}.json`, 'utf8'));
const raw: RawData = { schema: load('world', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
addFormRegistries(raw, { ...load('tag', 'registries').reg, ...load('enchantment', 'registries').reg });
const game = (() => { const { parts, ...kinds } = load('world', 'features'), open = (v: Val): Val => (typeof v === 'string' && /^@\d+$/.test(v) ? open(parts[Number(v.slice(1))]) : Array.isArray(v) ? v.map(open) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x as Val)])) as Obj : v); for (const all of Object.values(kinds as Record<string, Presets>)) for (const l of Object.values(all)) for (const x of l) x.json = x.json && open(x.json) as Obj; return kinds as { shapes: Presets; placed: Presets; states: Presets }; })();
const versions = raw.registries.versions.map((v) => v.id), last = '26.4', WORLD = { bottom: -64, top: 320 };
const libraryOf = (version: string): Library => { const of = (all: Presets) => (id: string) => (id.startsWith('minecraft:') ? preset(all, id.slice(10), version) : undefined); return { placed: of(game.placed), feature: of(game.shapes), state: of(game.states) }; };
const sum = (l: readonly number[]) => l.reduce((a, b) => a + b, 0), near = (a: number, b: number, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('all features and placed features of every version are right', () => {
  for (const version of versions) {
    const engine = new Engine(new GameData(raw, version)), at = versions.indexOf(version) >= versions.indexOf(INLINE);
    for (const [all, resource] of [[game.shapes, at ? 'worldgen/feature' : 'worldgen/configured_feature'], [game.placed, 'worldgen/placed_feature']] as const) for (const name of presetNames(all, version)) {
      const json = preset(all, name, version)!, types = raw.schema.disp['minecraft:resource'][resource], ref: Ref = { n: types.find((x) => engine.data.active(x))!.t, e: { frame: { value: json } } };
      assert.deepEqual(engine.validate(ref, json).filter((i) => i.severity !== 'info').map((i) => `${i.path.join('.')} ${i.message}`), [], `${version} ${name}`);
    }
  }
});

test('something comes of every feature that can be shown', () => {
  for (const version of ['1.20.5', '26.1', last]) for (const name of presetNames(game.shapes, version)) {
    const ref = preset(game.shapes, name, version)!, lib = libraryOf(version), stage = stageOf(ref, lib);
    assert.equal(show({ ref, lib, version, seed: 1 }).ok, stage !== 'none', `${version} ${name} ${stage}`);
  }
});

test('trees are as tall and as wide as the game makes them', () => {
  const lib = libraryOf(last), of = (name: string, seed: number) => { const { space } = show({ ref: preset(game.shapes, name, last)!, lib, version: last, seed }), all = [...space.blocks], logs = all.filter(([, b]) => /_log$/.test(b.id)), leaves = all.filter(([, b]) => /_leaves$/.test(b.id)); return { logs: logs.length, leaves: leaves.length, size: boundsOf(new Map([...logs, ...leaves]))! }; };
  for (let seed = 0; seed < 60; seed++) {
    const oak = of('oak', seed);
    assert.ok(oak.logs >= 4 && oak.logs <= 6, String(oak.logs));
    // Four layers: of 5, 5 to 9, 21 to 25 and 21 to 25, less the trunk.
    assert.ok(oak.leaves >= 47 && oak.leaves <= 61, String(oak.leaves));
    assert.deepEqual([oak.size.low[0], oak.size.high[0]], [-2, 2]);
    // One more layer than the trunk is high.
    assert.equal(oak.size.high[1], oak.logs);
  }
  // The same seed gives the same tree.
  assert.deepEqual(of('cherry', 5), of('cherry', 5));
});

test('an ore is a blob whose size grows with its number, and those at air are left out', () => {
  const ore = (size: number, gone = 0): Obj => ({ type: 'minecraft:ore', size, discard_chance_on_air_exposure: gone, targets: [{ target: { predicate_type: 'minecraft:tag_match', tag: 'minecraft:stone_ore_replaceables' }, state: 'minecraft:coal_ore' }] }), lib = libraryOf(last), mean = (size: number) => statsOf({ ref: ore(size), lib, version: last, seed: 3 }, 60)!.total.mean;
  assert.ok(mean(8) > 4 && mean(8) < 11);
  assert.ok(mean(17) > mean(8) * 1.8 && mean(33) > mean(17) * 1.8);
  for (let seed = 0; seed < 10; seed++) for (const key of show({ ref: ore(33, 1), lib, version: last, seed, open: true }).space.blocks.keys()) assert.ok(placeOf(key)[2] < 0);
});

test('numbers and heights are as likely as the game makes them', () => {
  const uniform = { type: 'minecraft:uniform', min_inclusive: 2, max_inclusive: 5 };
  assert.deepEqual(chancesOf(uniform), { from: 2, of: [0.25, 0.25, 0.25, 0.25] });
  for (const v of [uniform, { ...uniform, type: 'minecraft:biased_to_bottom' }, { type: 'minecraft:trapezoid', min: -7, max: 7, plateau: 0 }, { type: 'minecraft:weighted_list', distribution: [{ data: 0, weight: 19 }, { data: uniform, weight: 1 }] }, { type: 'minecraft:clamped', min_inclusive: 3, max_inclusive: 4, source: uniform }] as Val[]) {
    const c = chancesOf(v)!, r = new Dice(11), seen = c.of.map(() => 0);
    near(sum(c.of), 1);
    for (let i = 0; i < 40000; i++) seen[intOf(v, r) - c.from] += 1 / 40000;
    c.of.forEach((p, i) => near(p, seen[i], 0.012));
  }
  // The diamonds deep below are the more the deeper: half of the trapezoid is below the world.
  const c = heightsOf({ type: 'minecraft:trapezoid', min_inclusive: { above_bottom: -80 }, max_inclusive: { above_bottom: 80 } }, WORLD)!;
  assert.deepEqual([c.from, c.from + c.of.length - 1], [-144, 16]);
  near(sum(c.of), 1);
  assert.equal(c.from + c.of.indexOf(Math.max(...c.of)), -64);
  for (const type of ['biased_to_bottom', 'very_biased_to_bottom', 'uniform']) { const h = heightsOf({ type, min_inclusive: { absolute: 0 }, max_inclusive: { below_top: 0 } }, WORLD)!; near(sum(h.of), 1, 1e-6); assert.equal(h.from, 0); assert.ok(h.of.length <= 320); if (type !== 'uniform') assert.ok(meanOf(h)! < 110); }
});

test('a placement says how many tries there are, and a chunk has about that many', () => {
  const lib = libraryOf(last), of = (name: string) => outcomeOf(preset(game.placed, name, last)!.placement as Val, WORLD);
  near(of('ore_diamond_large').each, 1 / 9);
  near(of('trees_plains').each, 0.05);
  assert.deepEqual(of('ore_redstone_lower').steps, [8, 8, 8, 8]);
  const json = preset(game.placed, 'ore_redstone_lower', last)!;
  let n = 0;
  for (let seed = 0; seed < 20; seed++) { const c = chunkOf(json, lib, last, seed, WORLD); n += c.places; assert.ok(c.below); }
  assert.equal(n, 160);
});

test('a block is drawn with the model of its state', async () => {
  const files: Record<string, unknown> = {
    'assets/minecraft/blockstates/oak_log.json': { variants: { 'axis=x': { model: 'minecraft:block/oak_log', x: 90, y: 90 }, 'axis=y': { model: 'minecraft:block/oak_log' } } },
    'assets/minecraft/models/block/oak_log.json': { parent: 'block/column', textures: { end: 'block/oak_log_top', side: 'block/oak_log' } },
    'assets/minecraft/models/block/column.json': { elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#end', cullface: 'up' }, down: { texture: '#end', cullface: 'down' }, north: { texture: '#side', cullface: 'north' }, south: { texture: '#side', cullface: 'south' }, east: { texture: '#side', cullface: 'east' }, west: { texture: '#side', cullface: 'west' } } }] },
  }, maker = new LookMaker({ json: async (p) => files[p], texture: async (p) => ({ uri: 'data:' + p, w: 16, h: 16 }) });
  const up = { id: 'minecraft:oak_log' }, along = { id: 'minecraft:oak_log', p: { axis: 'x' } }, looks = await maker.looks([up, along]), ends = (key: string) => looks.blocks[key].filter((q) => q.tex.endsWith('_top.png')).map((q) => q.cull).sort();
  assert.deepEqual(ends(lookKey(up)), [0, 1]);
  assert.deepEqual(ends(lookKey(along)), [2, 3]);
  // Each side is at its side.
  for (const q of Object.values(looks.blocks).flat()) { const axis = [1, 1, 0, 0, 2, 2][q.cull!], at = [1, 0, 1, 0, 1, 0][q.cull!]; for (let i = 0; i < 4; i++) near(q.p[i * 3 + axis], at, 1e-6); }
  assert.deepEqual(Object.keys(looks.textures).sort(), ['assets/minecraft/textures/block/oak_log.png', 'assets/minecraft/textures/block/oak_log_top.png']);
});

test('blocks that are chosen by a noise follow it', () => {
  // The same for the same seed, about as high as the game makes a noise, and another one for another seed.
  const noise = read({ base_octave: 0 }, last), one = seeded(noise, 2345), again = seeded(noise, 2345), other = seeded(noise, 1), values = Array.from({ length: 4000 }, (_, i) => one(i * 0.73, i * 0.31, i * 1.17));
  assert.equal(one(1.5, 2, -7.25), again(1.5, 2, -7.25));
  assert.notEqual(one(1.5, 2, -7.25), other(1.5, 2, -7.25));
  const mean = sum(values) / values.length, deviation = Math.sqrt(sum(values.map((v) => (v - mean) ** 2)) / values.length);
  assert.ok(Math.abs(mean) < 0.05 && deviation > 0.2 && deviation < 0.45, `${mean} ${deviation}`);
  const w = { space: new Space({ id: 'minecraft:stone' }), r: new Dice(1), lib: libraryOf(last), version: last, span: WORLD }, of = (v: Obj) => new Set(Array.from({ length: 900 }, (_, i) => provided(v, w, [i % 30, 0, Math.floor(i / 30)])?.id)), states = ['minecraft:a', 'minecraft:b', 'minecraft:c'];
  assert.equal(of({ type: 'minecraft:noise', seed: 0, noise: { base_octave: -2 }, scale: 1, states }).size, 3);
  assert.equal(of({ type: 'minecraft:dual_noise', seed: 0, noise: { base_octave: -2 }, scale: 1, slow_noise: { base_octave: -12 }, slow_scale: 1, variety: [1, 1], states }).size, 1);
  assert.deepEqual(of({ type: 'minecraft:noise_threshold', seed: 0, noise: { base_octave: -2 }, scale: 1, threshold: -5, high_chance: 0, default_state: 'minecraft:a', low_states: ['minecraft:b'], high_states: ['minecraft:c'] }), new Set(['minecraft:a']));
  assert.deepEqual([rangeOf([1, 3]), rangeOf(2), rangeOf({ min_inclusive: 1, max_inclusive: 4 })], [[1, 3], [2, 2], [1, 4]]);
});

test('a block state provider is shown on a square of ground, by itself and where it is named', () => {
  const lib = libraryOf(last), of = (n: string) => preset(game.states, n, last)! as Val, field = (v: Val) => [...fieldOf(v, lib, last, 1, 16).space.blocks.values()].map((b) => b.id);
  assert.equal(field(of('flower_plain')).length, 256);
  assert.deepEqual(field('minecraft:flower_plain'), field(of('flower_plain')));
  // One with rules is for the ground itself, which it changes.
  assert.deepEqual([...new Set(field(of('podzol_beneath_tree')))], ['minecraft:podzol']);
  const shares = sharesOf({ type: 'minecraft:weighted', entries: [{ data: 'minecraft:stone', weight: 3 }, { data: 'minecraft:dirt', weight: 1 }] }, lib, last, 1);
  assert.ok(shares[0].id === 'minecraft:stone' && Math.abs(shares[0].share - 0.75) < 0.02);
});
