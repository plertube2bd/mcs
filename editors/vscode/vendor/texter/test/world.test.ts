import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { addFormRegistries } from '../src/forms/registries.ts';
import { GameData, type RawData } from '../src/item/core/data.ts';
import { Engine, type Ref } from '../src/item/core/engine.ts';
import { clone, type Obj, type Val } from '../src/item/core/value.ts';
import * as D from '../src/world/dimension/core.ts';
import * as N from '../src/world/noise/core.ts';
import { invert3d, turned } from '../src/world/webview/turn.ts';
import { backOf, sightOf, strideOf } from '../src/world/chunks/camera.ts';
import { floorAt, gapOf, roofedAt, surfaceAt } from '../src/world/chunks/places.ts';
import { mixed, SKIES, skyOf, withBiome } from '../src/world/chunks/sky.ts';
import { FlatWorld, layerOf, SKY, CAVE, sizeOf, TILE } from '../src/world/tiles/build.ts';
import { md5, Random, seedOf } from '../src/world/noise/math.ts';
import * as F from '../src/world/density/core.ts';
import { compile, type World } from '../src/world/density/evaluate.ts';
import { cbrtOf, mirror, parse, print } from '../src/world/density/formula.ts';
import { ticks } from '../src/world/density/curve.ts';
import { forgetFar, seenOf, surface, type Room, type Volume } from '../src/world/density/mesh.ts';
import { Aquifer } from '../src/world/ground/aquifer.ts';
import { Ground, type Lookup } from '../src/world/ground/ground.ts';
import { always, countOf, make, move, refsOf, rowOf, ruleKey, RULES, CONDITIONS, textOf, unreached } from '../src/world/ground/rules.ts';
import { plain, preset, presetOf, type Presets } from '../src/world/presets.ts';
import { Climates, entryOf, jsonOf, listOf, PARAMETERS, placesOf, type Entry, type Reports } from '../src/world/realm/climate.ts';
import { dragged, isId as isBiome, nameOf, namesOn, panned, roomFor, stepOf, zoomed } from '../src/world/source/core.ts';
import { flatCode, layerAt, layersOf, moved, readFlatCode, settingsOf } from '../src/world/realm/flat.ts';
import { dimensionsIn, inward, LISTS, nameKey, outward } from '../src/world/preset/part.ts';
import { foldersOf, isId, LINKS } from '../src/erLinks.ts';
import * as L from '../src/world/timeline/core.ts';
import { Carver, planOf, sizesOf } from '../src/world/carver/carve.ts';
import { systemsOf } from '../src/world/carver/systems.ts';
import { ChunkWorld, groundOf, SLICE, SNOWY, type Slice, type WorldSpec } from '../src/world/chunks/build.ts';
import { Glide } from '../src/world/webview/glide.ts';
import * as B from '../src/world/biome/core.ts';
import { plantOf, plantsOf, type Plant } from '../src/world/chunks/plants.ts';
import { Flora } from '../src/world/chunks/flora.ts';
import { realmOf } from '../src/world/biome/world.ts';
import { around, Plan } from '../src/world/chunks/plan.ts';

const load = (folder: string, name: string) => JSON.parse(fs.readFileSync(`data/${folder}/${name}.json`, 'utf8'));
const raw: RawData = { schema: load('world', 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
addFormRegistries(raw, { ...load('tag', 'registries').reg, ...load('enchantment', 'registries').reg });
const presets = load('world', 'dimensions') as Presets;
const engines = new Map(raw.registries.versions.map((v) => [v.id, new Engine(new GameData(raw, v.id))]));
const root = (v: string, value: Obj): Ref => ({ n: raw.schema.disp['minecraft:resource'].dimension_type[0].t, e: { frame: { value } } });
const check = (v: string, json: Obj) => engines.get(v)!.validate(root(v, json), json).filter((i) => i.severity !== 'info').map((i) => `${i.path.join('.')} ${i.code}`);

test('the dimension types of every version of the game are right, and found again as presets', () => {
  for (const { id } of raw.registries.versions) for (const name of Object.keys(presets)) {
    const json = preset(presets, name, id)!;
    assert.deepEqual(check(id, json), [], `${id} ${name}`);
    assert.deepEqual(D.problemsOf(json), []);
    assert.equal(presetOf(presets, json, id), name, `${id} ${name}`);
  }
  assert.equal(presetOf(presets, { ...preset(presets, 'the_end', '26.4')!, height: 128 }, '26.4'), undefined);
});

test('a preset that is not there in the version, or no file at all, is none of them', () => {
  assert.equal(presetOf(presets, {}, '26.4', '{}'), undefined);
  assert.equal(presetOf(presets, clone(preset(presets, 'the_end', '26.4')!) as Obj, '26.4', 'gone'), 'the_end');
});

test('what grows in a biome is read from its features, also from those with the name of their placement', () => {
  const all = JSON.parse(fs.readFileSync('data/world/plants.json', 'utf8')), lib = { placed: (id: string) => all.placed[id.slice(10)], feature: (id: string) => all.features[id.slice(10)], state: (id: string) => all.states[id.slice(10)] }, of = (name: string) => plantsOf(preset(B.unpacked(JSON.parse(fs.readFileSync('data/world/biomes.json', 'utf8'))), name, '26.4')!, lib);
  const logs = (name: string) => of(name).flatMap((p) => p.of.flatMap(([, g]) => g.flatMap((x) => (x.kind === 'tree' ? [x.log] : []))));
  assert.ok(logs('jungle').includes('minecraft:jungle_log'));
  assert.ok(logs('snowy_taiga').every((l) => l === 'minecraft:spruce_log') && logs('snowy_taiga').length > 0);
  assert.equal(logs('desert').length, 0);
  assert.ok(Math.abs(of('plains').find((p) => p.of.some(([, g]) => g.some((x) => x.kind === 'tree')))!.count - 0.05) < 1e-9);
  // The older way to write a feature is the same.
  const old = plantOf({ feature: { type: 'minecraft:random_patch', config: { tries: 32, xz_spread: 7, feature: { feature: { type: 'minecraft:simple_block', config: { to_place: { type: 'minecraft:simple_state_provider', state: { Name: 'minecraft:short_grass' } } } }, placement: [] } } }, placement: [{ type: 'minecraft:count', count: 5 }, { type: 'minecraft:in_square' }] }, lib);
  assert.deepEqual(old, { count: 5, tries: 8, spread: 7, layers: false, of: [[1, [{ kind: 'block', of: [['minecraft:short_grass', 1]] }]]] });
});

const OAK: Obj = { type: 'minecraft:tree', trunk_provider: 'minecraft:oak_log', foliage_provider: 'minecraft:oak_leaves', trunk_placer: { type: 'minecraft:straight_trunk_placer', base_height: 5, height_rand_a: 2, height_rand_b: 0 }, foliage_placer: { type: 'minecraft:blob_foliage_placer', radius: 2, offset: 0, height: 3 }, decorators: [] };
test('trees that reach into the next chunk are the same in both', () => {
  const tree: Plant = { count: 6, tries: 1, spread: 0, layers: false, of: [[1, [{ kind: 'tree', trunk: 'straight', base: 5, more: [2, 0], log: 'minecraft:oak_log', crown: 'blob', config: OAK }]]] }, key = (i: number, y: number, k: number) => `${i} ${y} ${k}` as unknown as number, flora = () => new Flora([tree], () => [{ y: 64, block: 'minecraft:grass_block', water: 0 }]);
  const a = flora().cells(0, 0, key).blocks, b = flora().cells(1, 0, key).blocks, side = (m: Map<unknown, number>, i: number) => [...m].map(([k, n]) => [String(k).split(' ').map(Number), n] as const).filter(([p]) => p[0] === i).map(([p, n]) => `${p[1]} ${p[2]} ${n}`).sort();
  assert.ok(side(a, 15).length > 0);
  assert.deepEqual(side(a, 15), side(b, -1));
  assert.deepEqual(side(a, 16), side(b, 0));
});

test('the world of a biome is made of climates where it is', () => {
  const list = listOf(JSON.parse(fs.readFileSync('data/world/climates.json', 'utf8')), 'overworld', '26.4');
  assert.ok(realmOf('ocean', list).continents![1] < -0.15);
  assert.ok(realmOf('jagged_peaks', list).erosion![1] < -0.3);
  assert.deepEqual(realmOf('mushroom_fields', list).continents, [-1.2, -1.05]);
  assert.equal(realmOf('lush_caves', list).below, true);
});

test('every value of every version is in a tab', () => {
  for (const [id, engine] of engines) {
    const r = engine.resolve(root(id, {}), {});
    assert.ok(r.kind === 'struct');
    assert.deepEqual(r.fields.map((f) => f.key).filter((k) => !Object.values(D.TABS).some((t) => (t as readonly string[]).includes(k))), [], id);
  }
});

test('environment attributes have the type of their value, also with a modifier', () => {
  const at = (attributes: Obj, v = '26.4') => check(v, { ...preset(presets, 'overworld', v)!, attributes });
  assert.deepEqual(at({ 'minecraft:visual/sky_color': '#112233', 'visual/cloud_color': '#80ffffff', 'minecraft:visual/star_brightness': 0.5, 'minecraft:gameplay/fast_lava': true, 'minecraft:gameplay/eyeblossom_open': 'default' }), []);
  assert.deepEqual(at({ 'minecraft:visual/sky_color': true }), ['attributes.minecraft:visual/sky_color type']);
  assert.deepEqual(at({ 'minecraft:visual/star_brightness': 2 }), ['attributes.minecraft:visual/star_brightness range']);
  assert.deepEqual(at({ 'minecraft:visual/star_brightness': { modifier: 'multiply', argument: 2 }, 'minecraft:visual/fog_end_distance': { modifier: 'alpha_blend', argument: { value: 3, alpha: 0.5 } } }), []);
  // To override takes the value itself, with its range.
  assert.deepEqual(at({ 'minecraft:visual/star_brightness': { modifier: 'override', argument: 2 } }), ['attributes.minecraft:visual/star_brightness.argument range']);
  assert.ok(at({ 'minecraft:gameplay/fast_lava': { modifier: 'multiply', argument: true } }).length);
  const engine = engines.get('26.4')!, map = engine.at(root('26.4', {}), { attributes: {} }, ['attributes'])!, r = engine.resolve(map, {});
  assert.ok(r.kind === 'struct');
  for (const id of Object.keys(raw.schema.disp['minecraft:environment_attribute']).filter((k) => !k.startsWith('%'))) {
    const type = engine.dynType(r.dyn[0], id), made = engine.generate(type) as Val;
    assert.deepEqual(engine.validate(type, made).filter((i) => i.severity === 'error'), [], id);
    assert.ok(engine.resolve(type, made).kind === 'union', id);
  }
});

test('what the game checks beside the definitions', () => {
  assert.deepEqual(D.problemsOf({ min_y: 0, height: 256, logical_height: 272 }), [{ path: ['logical_height'], kind: 'logical', max: 256 }]);
  assert.deepEqual(D.problemsOf({ min_y: 16, height: 2032, logical_height: 16 }), [{ path: ['height'], kind: 'top', max: 2032 }]);
  assert.deepEqual(check('26.4', { ...preset(presets, 'overworld', '26.4')!, min_y: -60 }), ['min_y divisible']);
});

test('the picture shows the heights, the sky and the limit', () => {
  const at = (name: string, v = '26.4') => D.view(preset(presets, name, v)!);
  assert.deepEqual([at('overworld').min, at('overworld').top, at('overworld').limit, at('overworld').light, at('overworld').sky, at('overworld').clouds?.y], [-64, 319, 319, 'sun', '#78a7ff', 192.33]);
  assert.deepEqual([at('the_nether').kind, at('the_nether').top, at('the_nether').limit, at('the_nether').ceiling, at('the_nether').scale, at('the_nether').light], ['nether', 255, 127, true, 8, undefined]);
  assert.deepEqual([at('the_end').kind, at('the_end').sky, at('the_end').light], ['end', '#181318', undefined]);
  for (const v of ['1.20.5', '1.21.10', '1.21.11']) if (engines.has(v)) assert.deepEqual([at('overworld', v).kind, at('the_nether', v).kind, at('the_end', v).kind], ['overworld', 'nether', 'end'], v);
  assert.equal(D.view({ ...preset(presets, 'overworld', '1.20.5')!, fixed_time: 18000 }).light, 'moon');
  // The ground is below a ceiling.
  const low = D.view({ min_y: -128, height: 256, logical_height: 128, has_ceiling: true });
  assert.ok(low.ground < low.limit);
  // Nothing there, or nonsense, is drawn all the same.
  for (const json of [{}, { height: 0, min_y: 'x', logical_height: 9999 } as unknown as Obj]) assert.ok(Number.isFinite(D.view(json).ground));
  assert.deepEqual([D.css('#80112233'), D.css(0xff8000), D.css([1, 0.5, 0]), D.css('red')], ['#112233', '#ff8000', '#ff8000', undefined]);
});

test('MD5, which the random numbers of the game are made from', () => {
  for (const s of ['', 'octave_-7', 'minecraft:temperature', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(200)]) assert.equal(md5(s).map((v) => v.toString(16).padStart(16, '0')).join(''), createHash('md5').update(s).digest('hex'), s);
});

test('noises have the values of the game', () => {
  // Made with deepslate (https://github.com/misode/deepslate), which follows the game.
  const places = [[0, 0, 0], [100, 64, -37], [-12345, -60, 98765]];
  const known: [string, string, Obj, number[]][] = [
    ["minecraft:temperature", "0", {"amplitudes": [1.5, 0, 1, 0, 0, 0], "firstOctave": -10}, [0.12233288281141312, 0.24851277133986732, 0.16372017657511506]],
    ["minecraft:temperature", "0", {"amplitude_modifiers": [1.5, 0, 1, 0, 0, 0], "base_amplitude": 1.2453007926713473, "base_octave": -10, "octave_count": 6}, [0.12233288281141312, 0.24851277133986727, 0.16372017657511506]],
    ["minecraft:cave_cheese", "-123456789012345", {"amplitude_modifiers": [0.5, 1, 2, 1, 2, 1, 0, 2, 0], "base_amplitude": 0.8361300524356068, "base_octave": -8, "octave_count": 9}, [-0.23645739459074555, 0.31812226658433745, -0.35053730786854]],
    ["a:b/c", "42", {"base_octave": -4, "octave_count": 3, "normalize": false, "base_amplitude": 0.7}, [-0.2833100276470221, -0.5943995322994546, 0.6036716376957831]],
    ["a:b/c", "42", {"firstOctave": -3, "amplitudes": [1, 0, -0.5]}, [-0.18684861956762386, -0.5538379503426163, 0.17776595368621168]],
  ];
  for (const [id, seed, json, want] of known) {
    const at = N.sampler(N.read(json, '26.4'), id, seed);
    places.forEach(([x, y, z], i) => assert.ok(Math.abs(at(x, y, z) - want[i]) < 1e-12, `${id} ${i}`));
  }
  assert.equal(seedOf(' 12 '), 12n);
  assert.equal(seedOf('Hello'), 69609650n);
  assert.equal(seedOf('99999999999999999999'), BigInt([...'99999999999999999999'].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)));
});

test('noises of every version are right, and are converted to the other form with the same values', () => {
  const all = load('world', 'noises') as Presets, checkNoise = (v: string, json: Obj) => engines.get(v)!.validate({ n: raw.schema.disp['minecraft:resource']['worldgen/noise'][0].t, e: { frame: { value: json } } }, json).filter((i) => i.severity !== 'info').map((i) => `${i.path.join('.')} ${i.code}`);
  let converted = 0;
  for (const name of Object.keys(all)) {
    for (const v of ['1.20.5', '26.2', '26.3', '26.4']) { const json = preset(all, name, v); if (json) { assert.deepEqual(checkNoise(v, json), [], `${name} ${v}`); assert.deepEqual(plain(N.write(json, N.read(json, v))), plain(json), name); } }
    const old = preset(all, name, '26.2'), now = preset(all, name, '26.3');
    if (!old || !now) continue;
    // As Mojang converted its own.
    const made = N.write({}, N.convert(N.read(old, '26.2'), 'new'));
    assert.deepEqual(Object.keys(made).sort(), Object.keys(now).sort(), name);
    assert.ok(Math.abs((made.base_amplitude as number) - (now.base_amplitude as number)) < 1e-12, name);
    converted++;
  }
  assert.ok(converted > 50);
  const same = (a: N.Noise, b: N.Noise) => { const f = N.sampler(a, 'a:b', '1'), g = N.sampler(b, 'a:b', '1'); for (const x of [0, 17.5, -300]) assert.ok(Math.abs(f(x, 3, x / 2) - g(x, 3, x / 2)) < 1e-9, JSON.stringify(b)); };
  for (const json of [{ base_octave: -5, octave_count: 3, base_amplitude: 1.7 }, { base_octave: -5, octave_count: 4, normalize: false, amplitude_modifiers: [1, 0, 2, 0.5] }, { base_octave: -2, normalize: 'legacy', base_amplitude: 0.3, octave_count: 2 }] as Obj[]) same(N.read(json, '26.4'), N.convert(N.read(json, '26.4'), 'old'));
  same(N.read({ firstOctave: -3, amplitudes: [1, 0, -0.5] }, '1.21'), N.convert(N.read({ firstOctave: -3, amplitudes: [1, 0, -0.5] }, '1.21'), 'new'));
});

test('noises are written as short as they can be, and nothing of a noise is no trouble', () => {
  const now = (json: Obj, change: Partial<N.Noise>) => N.write(json, { ...N.read(json, '26.4'), ...change });
  assert.deepEqual(now({ base_octave: -7 }, { first: -6 }), { base_octave: -6 });
  assert.deepEqual(now({ base_octave: -7, note: 1 }, { amplitudes: [1, 1] }), { base_octave: -7, octave_count: 2, note: 1 });
  assert.deepEqual(now({ base_octave: -7, octave_count: 2, amplitude_modifiers: [1, 0.5] }, { amplitudes: [1] }), { base_octave: -7 });
  assert.deepEqual(now({ base_octave: 0 }, { normalize: 'off', base: 2 }), { base_octave: 0, base_amplitude: 2, normalize: false });
  for (const json of [{}, { firstOctave: -3, amplitudes: [] }, { firstOctave: -3, amplitudes: [0, 0] }, { base_octave: 'x', octave_count: -4 }] as Obj[]) { const n = N.read(json, '26.4'), v = N.sampler(n, 'a:b', '')(5, 6, 7); assert.ok(Number.isFinite(v), JSON.stringify(json)); assert.ok(N.shares(n).every(Number.isFinite)); }
});

test('from far away, waves that are too short to be seen fade in place of being dots', () => {
  const noise = N.read({ base_octave: -8, octave_count: 4 }, '26.4'), at = (step: number) => N.sampler(noise, 'a:b', '0', step), near = N.sampler(noise, 'a:b', '0');
  assert.deepEqual(N.lengths(noise), [256, 32]);
  for (const x of [5, 77, 900]) { assert.equal(at(2)(x, 0, -x), near(x, 0, -x)); assert.equal(at(400)(x, 0, -x), 0); }
  // Only the longest is left: neighbors are alike.
  const some = Array.from({ length: 50 }, (_, i) => at(64)(i * 64, 0, 0));
  assert.ok(some.some((v) => v !== 0));
});

test('the distribution, thresholds, and octaves that are left out', () => {
  const values = Float64Array.from([-1, 0, 0, 1, 2]), stats = N.statsOf(values);
  assert.deepEqual([stats.mean, stats.min, stats.max], [0.4, -1, 2]);
  assert.ok(Math.abs(stats.deviation - Math.sqrt(1.04)) < 1e-12);
  assert.deepEqual(N.binsOf(values, 2, 4), [0, 1, 2, 2]);
  assert.equal(N.shareOf(values, { above: true, value: 0 }), 0.8);
  assert.equal(N.shareOf(values, { above: false, value: 0 }), 0.6);
  assert.equal(N.shareOf([NaN, 1], { above: true, value: 1 }), 1);
  const noise = N.read({ base_octave: -7, octave_count: 3 }, '26.4'), at = (...hidden: number[]) => N.sampler(noise, 'a:b', '5', 0, new Set(hidden))(33, 4, -9);
  // The octaves are what they are in the whole: alone they add up to it.
  assert.ok(Math.abs(at(1, 2) + at(0, 2) + at(0, 1) - at()) < 1e-12);
  assert.equal(at(0, 1, 2), 0);
  assert.deepEqual(N.lengths(noise, new Set([2])), [128, 64]);
  // The game brings the deviation of its noises to about a third.
  const all = N.statsOf(N.sample(N.sampler(N.read({ base_octave: -7 }, '26.4'), 'a:b', '5'), 128, 20000));
  assert.ok(Math.abs(all.mean) < 0.02 && Math.abs(all.deviation - 1 / 3) < 0.03, JSON.stringify(all));
});

const densities = load('world', 'densities') as Presets, noiseFiles = load('world', 'noises') as Presets;
const worldOf = (version: string, own: Record<string, Val> = {}, form = F.formFor(version)): World => ({ form, version, seed: '12345', functionOf: (id) => own[id] ?? preset(densities, id.replace('minecraft:', ''), version), noiseOf: (id) => preset(noiseFiles, id.replace('minecraft:', ''), version) });
const checkDensity = (v: string, json: Val) => engines.get(v)!.validate({ n: raw.schema.disp['minecraft:resource']['worldgen/density_function'][0].t, e: { frame: { value: json as Obj } } }, json).filter((i) => i.severity !== 'info').map((i) => `${i.path.join('.')} ${i.code}`);
const names = (v: string) => Object.keys(densities).filter((n) => preset(densities, n, v) !== undefined);

test('density functions have the values of the game', () => {
  // Made with deepslate, which follows the game.
  const places = [[0, 0, 0], [100, 64, -37], [-1234, -20, 987], [5003, 130, -4211]], world = worldOf('26.4');
  const known: Record<string, number[]> = {"overworld/final_density": [-0.02307547486250171, 0.14964111039377959, 0.11048747503934055, -0.19952486295053207], "overworld/caves/noodle": [0.6456460158041006, 0.606419953703802, 64, 0.4875848196330569], "overworld/sloped_cheese": [5.819081469947904, 11.780304061918478, 25.685711171285778, -0.534319512577572], "overworld/ore_vein/mask": [-0.07436454087685228, -1, -1, -1], "nether/base_3d_noise": [-0.12566864419499119, 0.1135416300397567, 0.15235966444015503, -0.05020033151861596], "overworld_amplified/offset": [-0.623749997317791, 0.6429947280883789, 0.22616108894348141, 0.19388398170471188], "overworld/caves/spaghetti_2d": [1, 1, 0.34294166953381333, 1]};
  for (const [name, want] of Object.entries(known)) {
    const f = compile('minecraft:' + name, world);
    assert.deepEqual(f.problems, []);
    places.forEach(([x, y, z], i) => assert.ok(Math.abs(f.at(x, y, z) - want[i]) < 2e-5 * (1 + Math.abs(want[i])), `${name} ${i}: ${f.at(x, y, z)} ${want[i]}`));
  }
});

test('density functions of every version are right, and are converted to the new form with the same values', () => {
  for (const v of ['1.20.5', '1.21.11', '26.2', '26.3', '26.4'].filter((x) => engines.has(x))) for (const n of names(v)) {
    const json = preset(densities, n, v)!;
    assert.deepEqual(checkDensity(v, json), [], `${v} ${n}`);
    assert.deepEqual(compile(json, worldOf(v)).problems, [], `${v} ${n}`);
  }
  const old = names('26.2'), renewed = Object.fromEntries(old.map((n) => ['minecraft:' + n, F.renew(preset(densities, n, '26.2')!, false)])), a = worldOf('26.2'), b = worldOf('26.2', renewed, 'new');
  for (const n of old) {
    const f = compile('minecraft:' + n, a), g = compile('minecraft:' + n, b);
    for (const [x, y, z] of [[0, 0, 0], [100, 64, -36], [-1232, -24, 988]]) assert.ok(Math.abs(f.at(x, y, z) - g.at(x, y, z)) < 1e-9, n);
    assert.deepEqual(checkDensity('26.4', F.renew(preset(densities, n, '26.2')!)), [], n);
    if (F.formOf(preset(densities, n, '26.2')!)) assert.equal(F.formOf(F.renew(preset(densities, n, '26.2')!)) ?? 'new', 'new', n);
  }
});

test('every kind of density function there is can be made, shown and named', () => {
  const ko = JSON.parse(fs.readFileSync('lang/ko_kr.json', 'utf8')), known = Object.values(F.GROUPS).flat();
  assert.equal(new Set(known).size, known.length);
  for (const v of raw.registries.versions) for (const kind of engines.get(v.id)!.data.registry('worldgen/density_function_type')!) {
    assert.ok(known.includes(kind), `${v.id} ${kind}`);
    assert.ok(ko['density.about.' + kind] && /^[A-Z]/.test(F.nameOf(kind)), kind);
    const made = F.make(kind, F.formFor(v.id));
    assert.deepEqual(checkDensity(v.id, made), [], `${v.id} ${kind}`);
    assert.deepEqual(compile(made, worldOf(v.id)).problems, [], `${v.id} ${kind}`);
    for (const s of F.slots(made, F.formFor(v.id))) assert.ok(ko['density.slot.' + s.name.split('.')[0]], s.name);
  }
  for (const [form, v] of [['old', '1.21.4'], ['new', '26.4']] as const) { const f = compile(F.start(form), worldOf(v)); assert.ok(f.at(0, -60, 0) > 0 && f.at(0, 200, 0) < 0); assert.deepEqual(checkDensity(v, F.start(form)), []); }
  assert.deepEqual(compile('a:x', worldOf('26.4', { 'a:x': { type: 'minecraft:abs', input: 'a:x' } })).problems, [{ kind: 'cycle', id: 'a:x' }]);
  assert.deepEqual(compile('a:y', worldOf('26.4')).problems, [{ kind: 'function', id: 'a:y' }]);
});

test('a formula gives the functions it was written from', () => {
  for (const v of ['1.20.5', '26.2', '26.4']) {
    const kinds = engines.get(v)!.data.registry('worldgen/density_function_type')!, form = F.formFor(v);
    for (const n of names(v)) {
      const json = preset(densities, n, v)!, p = print(json, form, (x) => F.kindOf(x)), back = parse(p.text, form, p.blocks, (k) => kinds.has(k));
      assert.ok('node' in back, `${v} ${n}: ${p.text.slice(0, 200)} ${JSON.stringify(back)}`);
      // The same, but for constants, which may be written in two ways.
      const flat = (x: Val): Val => (Array.isArray(x) ? x.map(flat) : x && typeof x === 'object' ? (F.kindOf(x) === 'constant' ? Number(F.read(x as Obj, 'value', form)) : Object.fromEntries(Object.entries(x).map(([k, y]) => [k, flat(y as Val)]))) : x);
      assert.deepEqual(flat(back.node), flat(json), `${v} ${n}`);
    }
  }
  const all = () => true, value = (text: string, form: F.Form = 'new', has: (k: string) => boolean = all) => { const p = parse(text, form, new Map([['h', { type: 'minecraft:gradient', axis: 'y', from_coordinate: 0, to_coordinate: 10, from_value: 0, to_value: 10 }]]), has); return 'error' in p ? p.error.code : compile(p.node, worldOf('26.4', {}, form)).at(0, 4, 0); };
  for (const [text, want] of [['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['10 - 4 - 3', 3], ['12 / 3 / 2', 2], ['-2^2', -4], ['(-2)^2', 4], ['2^3', 8], ['2^0.5', Math.SQRT2], ['2^-1', 0.5], ['-(3)', -3], ['[h] × 2 − 1', 7], ['min(3, 2, 1, 5)', 1], ['clamp([h], -1, 1)', 1], ['lerp(0.25, 0, [h])', 1], ['round([h], 3)', 3], ['.5e1 + 1', 6], ['reciprocal(4)', 0.25], ['|2 - 5|', 3], ['||1 - 4| - 5| * 2', 4], ['|-[h]|^2 + |-1|', 17], ['abs(-3)', 3],
    ['1 +', 'end'], ['1 + )', 'unexpected'], ['[none here]', 'block'], ['sinh(1)', 'function'], ['max(1)', 'values'], ['clamp(1, [h], 2)', 'values'], ['1 $ 2', 'unexpected'], ['(1', 'end'], ['|1', 'end'], ['||', 'end']] as const) {
    const got = value(text);
    if (typeof want === 'number') assert.ok(Math.abs(Number(got) - want) < 1e-9, `${text} = ${got}`); else assert.equal(got, want, text);
  }
  // Before 26.3 there is no subtraction or division: they are done with what there is.
  const old = (k: string) => ['add', 'mul', 'min', 'max', 'square', 'cube', 'abs', 'clamp'].includes(k), h = { type: 'minecraft:y_clamped_gradient', from_y: 0, to_y: 10, from_value: 0, to_value: 10 };
  for (const [text, want] of [['[h] - 1', 3], ['1 - [h]', -3], ['-[h]', -4], ['[h] / 2', 2]] as const) { const p = parse(text, 'old', new Map([['h', h]]), old); assert.ok('node' in p); assert.deepEqual(checkDensity('1.21.4', p.node), []); assert.equal(compile(p.node, worldOf('1.21.4')).at(0, 4, 0), want, text); }
  assert.ok('error' in parse('sqrt([h])', 'old', new Map([['h', h]]), old));
});

test('a cube root is written as cbrt, also of values below 0', () => {
  const all = () => true, h: Val = { type: 'minecraft:gradient', axis: 'y', from_coordinate: 0, to_coordinate: 10, from_value: 0, to_value: 10 }, bound = new Map([['h', h]]);
  const node = (text: string) => { const p = parse(text, 'new', bound, all); assert.ok('node' in p, text); return p.node; }, at = (v: Val) => compile(v, worldOf('26.4')).at(0, 4, 0);
  for (const [text, want] of [['cbrt(27)', 3], ['cbrt(-8)', -2], ['cbrt([h] * 2)', 2], ['cbrt([h] - 12)', -2], ['cbrt([h] - 4)', 0], ['cbrt(cbrt([h] - 516))', -2], ['cbrt(|[h] - 12|)', 2]] as const) {
    const v = node(text), p = print(v, 'new', () => 'h');
    assert.ok(Math.abs(at(v) - want) < 1e-9, `${text} = ${at(v)}`);
    assert.equal(p.text, text);
    assert.equal(p.blocks.size, (text.match(/\[h\]/g) ?? []).length);
    assert.deepEqual(checkDensity('26.4', v), []);
  }
  assert.equal(print({ type: 'minecraft:pow', base: h, exponent: 1 / 3 }, 'new', () => 'h').text, '[h]^0.3333333333333333');
  assert.ok('error' in parse('cbrt([h])', 'old', bound, (k) => k !== 'pow'));
  // Changed in one place, it is changed in the other.
  const root = { type: 'minecraft:add', left: 1, right: node('cbrt(cbrt([h]) - 1)') } as Obj, path = ['right', 'left', 'input', 'left', 'left', 'input'];
  assert.deepEqual(path.reduce<any>((v, k) => v[k], root), h);
  const next = structuredClone(root);
  path.slice(0, -1).reduce<any>((v, k) => v[k], next).input = 5;
  const both = mirror(root, next, path);
  assert.ok(cbrtOf((both as Obj).right));
  assert.equal(print(both, 'new', () => 'h').text, '1 + cbrt(cbrt(5) - 1)'.replace('cbrt(5)', print(cbrtOf((both as Obj).right)!.value, 'new', () => 'h').text.replace(' - 1', '')));
  assert.ok(!JSON.stringify(both).includes('gradient'));
});

/** All values of a part of the world. */
function valuesOf(at: (x: number, y: number, z: number) => number, room: Room): Volume {
  const { x, y, z, n, m, step, round } = room, values = new Float32Array((n + 1) ** 2 * (m + 1)).fill(-1);
  let known = 0;
  for (let i = 0; i <= n; i++) for (let k = 0; k <= n; k++) if (!round || Math.hypot(i - n / 2, k - n / 2) <= n / 2) for (let j = 0; j <= m; j++) { values[(i * (n + 1) + k) * (m + 1) + j] = at(x + i * step, y + j * step, z + k * step); known++; }
  return { ...room, values, known };
}
test('the surface of the ground has no holes', () => {
  const all = <T>(g: Generator<number, T>): T => { for (;;) { const r = g.next(); if (r.done) return r.value; } }, room = { x: -8, y: -8, z: -8, n: 16, m: 16, step: 1 };
  const ball = valuesOf((x, y, z) => 5 - Math.hypot(x, y, z), room), full = valuesOf(() => 1, { ...room, n: 4, m: 4 });
  for (const closed of [true, false]) {
    const s = all(surface(ball, 0, closed, () => [0, 0, 0]));
    for (let i = 0; i < s.places.length; i += 3) assert.ok(Math.abs(Math.hypot(s.places[i] - 8, s.places[i + 1] - 8, s.places[i + 2] - 8) - 5) < 0.12);
    const edges = new Map<string, number>();
    for (let i = 0; i < s.faces.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [s.faces[i + a], s.faces[i + b]].sort().join(); edges.set(k, (edges.get(k) ?? 0) + 1); }
    assert.ok([...edges.values()].every((v) => v === 2));
  }
  assert.ok(all(surface(full, 0, true, () => [0, 0, 0])).faces.length > 0 && all(surface(full, 0, false, () => [0, 0, 0])).faces.length === 0);
});

test('dragging turns the world as the mouse goes, or the other way when it is inverted', () => {
  /** Where a place is on the screen: to the right, up, and how far away. */
  const seen = (t: { yaw: number; pitch: number }, [x, y, z]: number[]) => { const m = sightOf(t, 1, 100), from = backOf({ x: 0, y: 0, z: 0 }, t, 5), at = (r: number) => m[r] * (x - from.x) + m[4 + r] * (y - from.y) + m[8 + r] * (z - from.z) + m[12 + r]; return [at(0) / at(3), at(1) / at(3), at(3)]; };
  for (const yaw of [0, 0.62, 2, -1.3]) {
    const from = { yaw, pitch: 0.5 }, near = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [Math.sin((i * Math.PI) / 4), 0, Math.cos((i * Math.PI) / 4)]).sort((a, b) => seen(from, a)[2] - seen(from, b)[2])[0];
    for (const against of [false, true]) {
      invert3d(against);
      const way = against ? -1 : 1;
      assert.ok((seen(turned(from, 20, 0, -1.5, 1.5), near)[0] - seen(from, near)[0]) * way > 0);
      assert.ok((seen(turned(from, 0, 20, -1.5, 1.5), near)[1] - seen(from, near)[1]) * way < 0);
    }
  }
  // Who goes to the right goes to the right of the picture, and ahead away from where one looks from, wherever one looks.
  for (const yaw of [0, 0.62, 2, -1.3, 4]) { const t = { yaw, pitch: 0.5 }, to = (r: number, a: number) => { const [x, z] = strideOf(t, r, a); return seen(t, [x, 0, z]); }, here = seen(t, [0, 0, 0]); assert.ok(to(1, 0)[0] > 0.1 && Math.abs(to(1, 0)[2] - here[2]) < 1e-5 && Math.abs(to(0, 1)[0]) < 1e-5 && to(0, 1)[2] > here[2]); }
  invert3d(undefined);
  assert.equal(turned({ yaw: 0, pitch: 1.4 }, 0, 999, 0.4, 1.5).pitch, 1.5);
});

test('curves go through their points as steep as they say, and on straight beyond them', () => {
  const points = [{ location: -1, value: -0.8, derivative: 0.5 }, { location: 0, value: 0.4, derivative: 0 }, { location: 2, value: 0.1, derivative: -1 }], f = (t: number) => F.curveAt(points, t, Number), e = 1e-5;
  for (const p of points) { assert.ok(Math.abs(f(p.location) - p.value) < 1e-12); for (const s of [-1, 1]) assert.ok(Math.abs(((f(p.location + s * e) - f(p.location)) / (s * e)) - p.derivative) < 1e-3); }
  assert.equal(f(-3), -0.8 - 2 * 0.5);
  assert.equal(f(4), 0.1 - 2);
  assert.deepEqual(F.spanOf({ coordinate: 0, points: [{ location: 0, value: 3, derivative: 0 }, { location: 1, value: { coordinate: 0, points: [{ location: 0, value: -2, derivative: 0 }] }, derivative: 0 }] }), [-2, 3]);
  // Slopes that are computed: smooth ones follow a line and a parabola, monotone ones never leave the values of the points around.
  const on = (g: (x: number) => number, xs: number[]) => xs.map((x) => ({ location: x, value: g(x), derivative: 9 }));
  assert.deepEqual(F.sloped(on((x) => 2 * x, [0, 1, 3, 4]), 'smooth').map((p) => p.derivative), [0, 2, 2, 0]);
  assert.equal(F.sloped(on((x) => x * x, [0, 1, 3]), 'smooth')[1].derivative, 2);
  assert.equal(F.sloped(points, 'own'), points);
  let r = 7;
  const random = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) {
    let x = -1;
    const list = F.sloped(Array.from({ length: 6 }, () => ({ location: (x += 0.05 + random()), value: random() * 4 - 2, derivative: 5 })), 'monotone');
    for (let i = 1; i < list.length; i++) for (let k = 0; k <= 20; k++) {
      const [a, b] = [list[i - 1], list[i]], v = F.curveAt(list, a.location + ((b.location - a.location) * k) / 20, Number);
      assert.ok(v >= Math.min(Number(a.value), Number(b.value)) - 1e-3 && v <= Math.max(Number(a.value), Number(b.value)) + 1e-3, JSON.stringify([a, b, v]));
    }
  }
  assert.deepEqual(ticks(-1.1, 1.1, 5), [-1, -0.5, 0, 0.5, 1]);
});

const settings = load('world', 'settings') as Presets, rules = load('world', 'rules') as Presets, functionsOf = load('world', 'densities') as Presets, noisesOf = load('world', 'noises') as Presets, warmth = load('world', 'biomes') as Record<string, number>;
const worldFor = (v: string): Lookup => { const id = (all: Presets, folder = '') => (x: string) => preset(all, folder + x.replace('minecraft:', ''), v); return { form: F.formFor(v), version: v, seed: '123', functionOf: id(functionsOf), noiseOf: id(noisesOf), ruleOf: id(rules), conditionOf: id(rules, 'condition/'), warmth: (b) => warmth[b.replace('minecraft:', '')] }; };
/** The blocks of a column, from its top down, each with how many there are of it in a row. */
const columnOf = (g: Ground, x: number, z: number) => { const { bottom, top } = g.shape, c = g.column(x, z, bottom, 1, top - bottom, (j) => g.solid(x, bottom + j, z)); return Array.from({ length: top - bottom }, (_, j) => ['air', c.block(j).block.replace('minecraft:', ''), 'fluid', 'lava'][c.kinds[j] === 1 ? 1 : c.kinds[j]]).reverse().filter((b, i, l) => b !== l[i - 1]); };

test('the noise settings of every version of the game are right, and all of their rules have their turn', () => {
  for (const { id } of raw.registries.versions) for (const name of Object.keys(settings)) {
    const json = preset(settings, name, id)!, engine = engines.get(id)!, defs = raw.schema.disp['minecraft:resource']['worldgen/noise_settings'];
    const issues = engine.validate({ n: (defs.find((d) => engine.data.active(d)) ?? defs[0]).t, e: { frame: { value: json } } }, json).filter((i) => i.severity !== 'info');
    assert.deepEqual(issues.map((i) => i.path.join('.') + ' ' + i.message), [], `${name} ${id}`);
    assert.deepEqual(unreached(json[ruleKey(id)]), []);
    assert.equal(presetOf(settings, json, id, name), name);
  }
});

test('the ground is made of the blocks the rules place', () => {
  for (const v of ['1.20.5', '1.21.11', '26.4']) {
    const ground = (name: string, biome: string) => { const g = new Ground(preset(settings, name, v)!, worldFor(v), 'minecraft:' + biome); assert.deepEqual(g.problems, []); return g; };
    assert.deepEqual(columnOf(ground('overworld', 'plains'), 0, 0).slice(0, 4), ['air', 'grass_block', 'dirt', 'stone']);
    assert.deepEqual(columnOf(ground('overworld', 'desert'), 0, 0).slice(0, 3), ['air', 'sand', 'sandstone']);
    assert.equal(columnOf(ground('overworld', 'plains'), 0, 0).at(-1), 'bedrock');
    const nether = columnOf(ground('nether', 'nether_wastes'), 0, 0);
    assert.deepEqual([nether[0], nether.at(-1)], ['bedrock', 'bedrock']);
  }
  // A block tells the rule it is from; within another file it is the reference that is told.
  const block = (id: string) => ({ type: 'minecraft:block', result_state: id }), json: Obj = { sea_level: 0, noise: { min_y: 0, height: 32 }, noise_router: { final_density: 1 }, material_rule: { type: 'minecraft:sequence', sequence: ['a:floor', { type: 'minecraft:condition', if_true: 'minecraft:on_floor', then_run: block('a:top') }] } };
  const g = new Ground(json, { ...worldFor('26.4'), ruleOf: (id) => (id === 'a:floor' ? { type: 'minecraft:condition', if_true: { type: 'minecraft:not', invert: { type: 'minecraft:y_above', anchor: { absolute: 2 }, surface_depth_multiplier: 0, add_stone_depth: false } }, then_run: block('a:low') } : undefined) }, 'minecraft:plains');
  const c = g.column(0, 0, 0, 1, 32, () => 1);
  assert.deepEqual([c.block(31), c.block(1), c.block(9)], [{ block: 'a:top', path: ['material_rule', 'sequence', 1, 'then_run'] }, { block: 'a:low', path: ['material_rule', 'sequence', 0] }, { block: 'minecraft:stone' }]);
  assert.deepEqual(new Ground({ ...json, material_rule: 'a:none' }, worldFor('26.4'), 'minecraft:plains').problems, [{ kind: 'rule', id: 'a:none' }]);
});

test('rules are read, moved and told', () => {
  const ko = load('../lang', 'ko_kr') as Record<string, string>;
  for (const v of ['1.20.5', '26.4']) for (const kind of [...RULES, ...CONDITIONS]) assert.ok(textOf(make(kind, v)) && (ko['ground.about.' + kind] || ['condition', 'not'].includes(kind)), kind);
  const b = (id: string): Val => ({ type: 'minecraft:block', result_state: id }), when = (then: Val): Val => ({ type: 'minecraft:condition', if_true: make('hole', '26.4'), then_run: then }), s = (...x: Val[]): Val => ({ type: 'minecraft:sequence', sequence: x });
  const json: Obj = { r: s(b('a'), when(s(b('b'), b('c'))), b('d')) }, ids = (j: Obj | undefined) => JSON.stringify(j).match(/"result_state":"."/g)!.map((x) => x.at(-2)).join('');
  assert.equal(countOf(json.r), 4);
  assert.deepEqual(unreached(json.r, ['r']), [['r', 'sequence', 1], ['r', 'sequence', 2]]);
  assert.equal(always(when(b('a'))), false);
  const inner = ['r', 'sequence', 1, 'then_run', 'sequence'];
  assert.equal(ids(move(json, ['r', 'sequence', 2], ['r', 'sequence'], 0)), 'dabc');
  assert.equal(ids(move(json, ['r', 'sequence', 0], ['r', 'sequence'], 3)), 'bcda');
  // Into a list whose place changes when it goes from before it.
  assert.deepEqual(move(json, ['r', 'sequence', 0], inner, 1), { r: s(when(s(b('b'), b('a'), b('c'))), b('d')) });
  assert.equal(ids(move(json, [...inner, 1], ['r', 'sequence'], 1)), 'acbd');
  assert.equal(move(json, ['r', 'sequence', 1], inner, 0), undefined);
  const row = rowOf(when(when(b('x'))), ['r']);
  assert.deepEqual([row.conditions.map((x) => x.path), row.then.path], [[['r', 'if_true'], ['r', 'then_run', 'if_true']], ['r', 'then_run', 'then_run']]);
  assert.deepEqual([...refsOf(s('a:x', { type: 'minecraft:condition', if_true: { type: 'minecraft:not', invert: 'a:y' }, then_run: 'z' })).rules], ['a:x', 'minecraft:z']);
  assert.equal(textOf({ type: 'minecraft:noise_threshold', noise: 'minecraft:surface', min_threshold: 0.2, max_threshold: 1.7976931348623157e308 }), 'surface ≥ 0.2');
});

test('caves have the water and lava of their aquifers', () => {
  const zero = () => 0, places = Random.of(5n).places(), of = (more: Partial<ConstructorParameters<typeof Aquifer>[0]>) => new Aquifer({ barrier: zero, floodedness: zero, spread: zero, lava: zero, exclusion: () => -1, surface: () => 100, ...more }, places, 63, false);
  const at = (a: Aquifer, y: number) => a.fluid(3, y, 3, -1);
  assert.deepEqual([at(of({}), 20), at(of({ floodedness: () => 1 }), 20), at(of({ floodedness: () => 1 }), 70)], ['air', 'fluid', 'air']);
  // Partly flooded: each part has a level of its own, here 20 above the bottom of its 40 blocks.
  assert.deepEqual([at(of({ floodedness: () => 0.6 }), 15), at(of({ floodedness: () => 0.6 }), 30)], ['fluid', 'air']);
  assert.deepEqual([at(of({ floodedness: () => 0.6, lava: () => 1 }), -30), at(of({}), -60)], ['lava', 'lava']);
  // None in the deep dark, and the open sea stays as it is.
  assert.equal(at(of({ floodedness: () => 1, exclusion: () => 1 }), 20), 'air');
  assert.equal(at(of({ surface: () => 30 }), 50), 'fluid');
  for (const v of ['1.20.5', '26.4']) {
    const fluids = (json: Obj) => { const g = new Ground(json, worldFor(v), 'minecraft:plains'), kinds = [0, 0, 0, 0]; assert.deepEqual(g.problems, []); for (let i = 0; i < 40; i++) for (const k of g.column(i * 48, i * 16, -64, 1, 100, (j) => g.solid(i * 48, j - 64, i * 16)).kinds) kinds[k]++; return kinds; };
    const json = preset(settings, 'overworld', v)!, on = fluids(json), off = fluids(v === '26.4' ? { ...json, aquifers: undefined as never } : { ...json, aquifers_enabled: false });
    assert.ok(on[0] > 0 && on[2] > 0 && on[3] > 0 && off[0] === 0 && off[2] > on[2], JSON.stringify([v, on, off]));
  }
});

test('what is buried is not asked for, and all that can be seen is there', () => {
  const all = <T>(g: Generator<number, T>): [T, number] => { let sum = 0; for (;;) { const r = g.next(); if (r.done) return [r.value, sum]; sum += r.value; } };
  // Hills with a cave that is open at one place, and one that is not.
  const at = (x: number, y: number, z: number) => { const hill = 4 * Math.sin(x / 5) + 3 * Math.cos(z / 4) - y, open = Math.hypot(x - 2, y + 6, z) - 5, tunnel = Math.max(Math.hypot(x - 2, z) - 1.6, -y - 6), shut = Math.hypot(x + 9, y + 12, z + 8) - 2; return Math.min(hill, open, tunnel, shut); };
  for (const round of [false, true]) {
    const room = { x: -16, y: -16, z: -16, n: 32, m: 32, step: 1, round }, full = valuesOf(at, room), asked = full.known, [seen, fewer] = all(seenOf(at, room)), id = (i: number, j: number, k: number) => (i * 33 + k) * 33 + j;
    assert.ok(fewer < asked * 0.85, `${fewer} of ${asked}`);
    // From outside through all air: the same on both sides of it.
    let other = 0;
    const been = new Set<number>(), next: number[][] = [], within = (i: number, k: number) => !round || Math.hypot(i - 16, k - 16) <= 16;
    for (let i = 0; i <= 32; i++) for (let k = 0; k <= 32; k++) if (within(i, k) && full.values[id(i, 32, k)] <= 0) next.push([i, 32, k]);
    while (next.length) {
      const [i, j, k] = next.pop()!;
      if (i < 0 || j < 0 || k < 0 || i > 32 || j > 32 || k > 32 || !within(i, k) || been.has(id(i, j, k))) continue;
      been.add(id(i, j, k));
      if (seen.values[id(i, j, k)] > 0 !== full.values[id(i, j, k)] > 0) other++;
      if (full.values[id(i, j, k)] <= 0) next.push([i + 1, j, k], [i - 1, j, k], [i, j + 1, k], [i, j - 1, k], [i, j, k + 1], [i, j, k - 1]);
    }
    // Of what goes on to all sides only every third value is asked for at first, from another end.
    assert.ok(round ? other < been.size * 0.01 : !other, `${other} of ${been.size}`);
    assert.ok(been.has(id(18, 10, 16)) && !been.has(id(7, 4, 8)));
    assert.equal(seen.values[id(7, 4, 8)], 1);
    const share = full.values.reduce((a, v) => a + (v > 0 ? 1 : 0), 0) / full.known;
    assert.ok(Math.abs(seen.solid! - share) < 0.03, `${seen.solid} ${share}`);
    // Beside it, only what is new.
    const kept = new Map(), [, first] = all(seenOf(at, room, kept)), [moved, later] = all(seenOf(at, { ...room, x: -14 }, kept)), [plain] = all(seenOf(at, { ...room, x: -14 }));
    assert.ok(later < first / 2 && moved.values.filter((v, i) => v > 0 !== plain.values[i] > 0).length < 60);
  }
});

test('the dimensions of the game are right in every version, and found again as presets', () => {
  const realms = load('world', 'realms') as Presets;
  for (const { id } of raw.registries.versions) for (const name of Object.keys(realms)) {
    const json = preset(realms, name, id);
    if (!json) continue;
    const at: Ref = { n: raw.schema.disp['minecraft:resource'].dimension[0].t, e: { frame: { value: json } } };
    assert.deepEqual(engines.get(id)!.validate(at, json).filter((i) => i.severity === 'error').map((i) => `${i.path.join('.')} ${i.code}`), [], `${id} ${name}`);
    assert.equal(presetOf(realms, json, id), name, `${id} ${name}`);
  }
});

test('biomes are found by climate: the nearest one, of the lists of each version', () => {
  const reports = load('world', 'climates') as Reports, of = (v: string) => listOf(reports, 'minecraft:overworld', v)!;
  assert.deepEqual(['1.20.5', '1.21.4', '26.2', '26.4'].map((v) => of(v).length), [7593, 7593, 7594, 7595]);
  assert.ok(!of('1.21.2').some((e) => e.biome === 'minecraft:pale_garden') && of('1.21.4').some((e) => e.biome === 'minecraft:pale_garden'));
  assert.ok(!of('26.1').some((e) => e.biome === 'minecraft:sulfur_caves') && of('26.2').some((e) => e.biome === 'minecraft:sulfur_caves'));
  assert.equal(listOf(reports, 'minecraft:other', '26.4'), undefined);
  const list = of('26.4'), climates = new Climates(list), whole = (v: number) => Math.trunc(Math.fround(v) * 10000), far = (e: Entry, at: number[]) => e.ranges.reduce((sum, [a, b], i) => { const v = whole(at[i]), d = Math.max(0, v - whole(b), whole(a) - v); return sum + d * d; }, 0);
  for (let n = 0; n < 300; n++) {
    const at = PARAMETERS.map((_, i) => Math.sin(n * 12.9898 + i * 78.233) * 1.1), found = far(list[climates.find(at)], at);
    assert.ok(!list.some((e) => far(e, at) < found), at.join());
  }
  // The offset keeps an entry away, also where nothing else is far.
  const nether = listOf(reports, 'nether', '26.4')!, there = new Climates(nether);
  assert.equal(nether[there.find([0, 0, 0, 0, 0, 0])].biome, 'minecraft:nether_wastes');
  assert.equal(nether[there.find([0.4, 0, 0, 0, 0, 0])].biome, 'minecraft:crimson_forest');
  assert.equal(new Climates([]).find([0, 0, 0, 0, 0, 0]), -1);
  assert.deepEqual(entryOf(jsonOf(nether[3])), nether[3]);
});

test('the other sources of biomes are as in the game', () => {
  const none = () => () => 0, at = (json: Obj, functions: (name: string) => () => number = none) => placesOf(json, undefined, functions, (tag) => (tag === 'example:two' ? ['minecraft:plains', 'minecraft:desert'] : [])).at;
  assert.equal(at({ type: 'fixed', biome: 'desert' })(5, 5, 5), 'minecraft:desert');
  for (const biomes of [['plains', 'desert'], '#example:two']) {
    const b = at({ type: 'minecraft:checkerboard', biomes, scale: 0 });
    assert.deepEqual([[0, 0], [15, 0], [16, 0], [16, 16], [-1, 0], [-1, -1]].map(([x, z]) => b(x, 0, z).slice(10)), ['plains', 'plains', 'desert', 'plains', 'desert', 'plains']);
  }
  const end = (erosion: number) => at({ type: 'minecraft:the_end' }, () => () => erosion);
  assert.equal(end(1)(0, 60, 0), 'minecraft:the_end');
  assert.equal(end(1)(64 * 16, 60, 0), 'minecraft:the_end');
  assert.deepEqual([0.3, 0.25, -0.0625, -0.1, -0.21875, -0.3].map((e) => end(e)(65 * 16, 60, 0).slice(10)), ['end_highlands', 'end_midlands', 'end_midlands', 'end_barrens', 'end_barrens', 'small_end_islands']);
});

test('flat worlds have their layers from the bottom on, and the ground has the biome of each place', () => {
  const layers = layersOf({ layers: [{ block: 'bedrock', height: 1 }, { block: 'minecraft:dirt', height: 3 }, { height: 2 }] }), of = layerAt(layers, -64);
  assert.deepEqual([-65, -64, -63, -61, -60, -59, -58].map(of), [undefined, 0, 1, 1, 2, 2, undefined]);
  assert.deepEqual([moved([1, 2, 3], 0, 3), moved([1, 2, 3], 2, 0), moved([1, 2, 3], 0, 2)], [[2, 3, 1], [3, 1, 2], [2, 1, 3]]);
  const world = { form: 'new', version: '26.4', seed: '0', noiseOf: () => undefined, functionOf: () => undefined, ruleOf: () => undefined, conditionOf: () => undefined, warmth: () => 0.5 } as unknown as Lookup;
  const flat = new Ground(settingsOf(-64, 384), { ...world, flat: { at: of, hits: layers.map((l) => ({ block: l.block, path: [] })) } } as Lookup, 'minecraft:plains');
  assert.deepEqual([flat.surfaceOf(3, 7).y, flat.surfaceOf(3, 7).hit?.block], [-61, 'minecraft:dirt']);
});

test('one stands above the ground, or in a cave below a roof', () => {
  const reach = { low: -64, high: 320, sea: 63 }, hill = (x: number, y: number) => 70 + x / 10 - y, nether = (x: number, y: number) => (y > 100 || y < 20 || (x < 50 && y < 90) ? 1 : -1), below = { low: 0, high: 128, sea: 32 };
  assert.deepEqual([surfaceAt(reach), surfaceAt({ low: 0, high: 100 }), surfaceAt({ ...reach, ground: -60 })], [63, 50, -60]);
  assert.ok(Math.abs(floorAt(hill, 100, 0, reach) - 80) <= 5);
  assert.deepEqual([roofedAt(hill, reach), roofedAt(nether, below)], [false, true]);
  const place = { x: 0, z: 0 }, y = gapOf(nether, place, below);
  assert.ok(place.x >= 50 && nether(place.x, y) < 0 && Math.abs(y - 60) < 4);
});

test('the ground that is known is kept: what is far goes first, and a picture is as high as those before', () => {
  const at = (x: number, y: number, z: number) => 6 * Math.sin(x / 9) + 4 * Math.cos(z / 7) - y, all = <T>(g: Generator<number, T>): [T, number] => { let sum = 0; for (;;) { const r = g.next(); if (r.done) return [r.value, sum]; sum += r.value; } };
  const room = { x: -32, y: -64, z: -32, n: 32, m: 64, step: 2, round: true }, kept = new Map<number, Float32Array>(), span = { low: Infinity, high: -Infinity };
  const [first, asked] = all(seenOf(at, room, kept, span)), [again, none] = all(seenOf(at, room, kept, span));
  assert.deepEqual(again.values, first.values);
  assert.ok(none < asked / 20, `${none} of ${asked}`);
  Object.assign(span, { low: 0 });
  assert.equal(all(seenOf(at, room, kept, span))[0].y, room.y);
  const size = kept.size;
  forgetFar(kept, room, 100);
  assert.equal(kept.size, 100);
  assert.ok(size > 700 && [...kept.keys()].every((p) => { const a = Math.floor(p / 2 ** 26); return Math.hypot(a - 2 ** 25, p - a * 2 ** 26 - 2 ** 25) < 16; }));
});

test('a chunk has the faces that can be seen, also at its edges, and the ground of the game', () => {
  const spec = (json: Val): WorldSpec => ({ form: 'new', version: '26.4', seed: '0', functions: {}, noises: {}, density: { json, low: -64, high: 320 } });
  const step: Val = { type: 'minecraft:gradient', axis: 'y', from_coordinate: 63, from_value: 1, to_coordinate: 64, to_value: -1 };
  const flat = new ChunkWorld(spec(step)).chunk(-3, 5);
  assert.deepEqual([flat.solid.count, flat.water.count, flat.low, flat.high, flat.x, flat.z], [256, 0, 63, 64, -3, 5]);
  assert.deepEqual(flat.counts, [['minecraft:grass_block', 256]]);
  assert.ok(flat.solid.colors.every((v, i) => v === flat.solid.colors[i % 4]), 'all in full light');
  // A wall at the edge between two chunks belongs to the one with the higher ground, and is in the shade below.
  const wall: Val = { type: 'minecraft:add', left: step, right: { type: 'minecraft:gradient', axis: 'x', from_coordinate: -1, from_value: 0, to_coordinate: 0, to_value: 2.5 } } as Val, world = new ChunkWorld(spec(wall)), low = world.chunk(-1, 0), high = world.chunk(0, 0);
  assert.equal(low.solid.count, 256);
  assert.ok(high.high > 64 && high.solid.count > 256);
  assert.ok(new Set(low.solid.colors.filter((_, i) => i % 4 === 1)).size > 1, 'darker beside the wall');
  // The world of the game: as high as its ground is found otherwise.
  const v = '26.4', all = (n: string, before = '') => { const p = load('world', n) as Presets; return Object.fromEntries(Object.keys(p).filter((k) => k.startsWith(before)).flatMap((k) => { const j = preset(p, k, v); return j === undefined ? [] : [['minecraft:' + k.slice(before.length), j]]; })); };
  const json = preset(load('world', 'settings') as Presets, 'overworld', v)!, game: WorldSpec = { form: 'new', version: v, seed: '0', functions: all('densities'), noises: all('noises') as Record<string, Obj>, ground: { json, rules: all('rules'), conditions: all('rules', 'condition/'), warmths: {}, biome: 'minecraft:plains' } }, made = new ChunkWorld(game);
  assert.deepEqual(made.problems, []);
  const chunk = made.chunk(2, 0), ground = new Ground(json, { form: 'new', version: v, seed: '0', functionOf: (id) => game.functions[id], noiseOf: (id) => game.noises[id], ruleOf: (id) => game.ground!.rules[id], conditionOf: (id) => game.ground!.conditions[id], warmth: () => 0.5 }, 'minecraft:plains');
  let top = -Infinity;
  for (let x = 32; x < 48; x++) for (let z = 0; z < 16; z++) top = Math.max(top, ground.surfaceOf(x, z).y);
  assert.equal(Math.max(chunk.high, 63), Math.max(top + 1, 63));
  assert.ok(chunk.counts.some(([id]) => id === 'minecraft:grass_block' || id === 'minecraft:water'));
  // Where the world is cut there is the same ground, whichever way it is cut, with snow on what the sky is seen from.
  const cold = new ChunkWorld({ ...game, ground: { ...game.ground!, flora: { plants: [], snowFrom: -64 } } }), along = cold.slice('xy', 5, 1), across = cold.slice('zy', 40, 0), topOf = (c: Slice, i: number) => { for (let j = c.m - 1; j >= 0; j--) if (c.ids[i * c.m + j] < CAVE) return { y: c.from + j, block: c.blocks[c.ids[i * c.m + j] - 1], white: !!(c.marks[i * c.m + j] & SNOWY) }; throw new Error('no ground'); };
  for (let i = 0; i < SLICE; i++) { const t = topOf(along, i), y = ground.surfaceOf(32 + i, 5).y; assert.equal(t.y, Math.max(y, 62)); assert.ok(y >= 62 ? t.white : t.block === 'minecraft:ice', `${i} ${t.block}`); }
  assert.deepEqual(topOf(along, 8), topOf(across, 5));
});

test('a chunk is shown as heights, a surface, slices and cut by a box', () => {
  const json: Val = { type: 'minecraft:gradient', axis: 'y', from_coordinate: 63, from_value: 1, to_coordinate: 64, to_value: -1 }, spec = (style: 'voxel' | 'height' | 'surface' | 'slices', whole = false): WorldSpec => ({ form: 'new', version: '26.4', seed: '0', functions: {}, noises: {}, density: { json, low: -64, high: 320 }, look: { style, level: 0, most: 1, range: [0, 100], whole } });
  for (const style of ['height', 'surface', 'slices'] as const) { const made = new ChunkWorld(spec(style)), c = made.chunk(0, 0), part = style === 'slices' ? c.water : c.solid; assert.ok(part.count >= 200, `${style} ${part.count}`); assert.ok(c.low >= 62 && c.high <= 65, `${style} ${c.low} ${c.high}`); if (style === 'slices') assert.ok(made.chunk(2, 0).solid.count > 0 && made.chunk(2, 0).high === 320); }
  const world = new ChunkWorld(spec('voxel')), box = { x0: 4, y0: 40, z0: 4, x1: 40, y1: 100, z1: 12 };
  // The chunk at the corner is cut at three sides and below, the one beside it at two and below.
  const [a, b] = [world.cut(0, 0, box), world.cut(1, 0, box)];
  assert.ok(a.solid.count > 0 && b.solid.count > 0 && a.low === 40 && a.high === 64);
  assert.equal(world.cut(0, 0, { ...box, y0: 80 }).solid.count, 0);
});

test('tiles have the values, blocks and heights of the world, at the places they are for', () => {
  const v = '26.4', all = (n: string, before = '') => { const p = load('world', n) as Presets; return Object.fromEntries(Object.keys(p).filter((k) => k.startsWith(before)).flatMap((k) => { const j = preset(p, k, v); return j === undefined ? [] : [['minecraft:' + k.slice(before.length), j]]; })); };
  const json = preset(load('world', 'settings') as Presets, 'overworld', v)!, spec: WorldSpec = { form: 'new', version: v, seed: '0', functions: all('densities'), noises: all('noises') as Record<string, Obj>, ground: { json, rules: all('rules'), conditions: all('rules', 'condition/'), warmths: {}, biome: 'minecraft:plains' }, layers: { own: { type: 'minecraft:add', left: 1, right: { type: 'minecraft:gradient', axis: 'y', from_coordinate: 0, from_value: 0, to_coordinate: 1000, to_value: 1000 } } } };
  const world = new FlatWorld(spec), ground = new Ground(json, { form: 'new', version: v, seed: '0', functionOf: (id) => spec.functions[id], noiseOf: (id) => spec.noises[id], ruleOf: (id) => spec.ground!.rules[id], conditionOf: (id) => spec.ground!.conditions[id], warmth: () => 0.5 }, 'minecraft:plains');
  const values = world.tile({ of: 'values', layer: layerOf('own', []), plane: 'xy', at: 0, step: 2, i: -1, j: 0 });
  assert.deepEqual([values.values![0], values.values![5], values.values![TILE * 3 + 5]], [1, 11, 11]);
  assert.equal(world.tile({ of: 'values', layer: layerOf('own', ['left']), plane: 'xz', at: 9, step: 1, i: 0, j: 0 }).values![7], 1);
  const map = world.tile({ of: 'ground', plane: 'xz', step: 1, i: 0, j: -1 }), wide = sizeOf('ground'), section = world.tile({ of: 'section', plane: 'xy', at: 10, step: 1, i: 0, j: 0 });
  for (const [x, z] of [[0, -wide], [5, -1], [wide - 1, -7]]) assert.equal(map.values![x * wide + z + wide], ground.surfaceOf(x, z).y);
  assert.ok(map.rise!.every((r) => r >= -1 && r <= 1));
  for (let x = 0; x < 64; x += 9) {
    const c = ground.whole(x, 10, 1), top = ground.surfaceOf(x, 10);
    for (let j = 0; j < section.m; j++) assert.equal((section.ids![x * section.m + j] > 0 && section.ids![x * section.m + j] < CAVE), c.kinds[j] !== 0);
    assert.equal(section.hits![section.ids![x * section.m + top.y - section.from] - 1].block, top.hit!.block);
    if (top.y > 64) assert.equal(section.ids![x * section.m + top.y + 1 - section.from], SKY);
  }
  const biomes = world.tile({ of: 'biomes', plane: 'xz', step: 4, i: 0, j: 0 });
  assert.deepEqual(biomes.hits, [{ block: 'minecraft:plains' }]);
});

test('the sky and the light are those of the dimension type', () => {
  const types = load('world', 'dimensions') as Presets, of = (n: string, more: Obj = {}, v = '26.4') => { const t = preset(types, n, v) as Obj; return skyOf({ ...t, attributes: { ...(t.attributes as Obj), ...more } }); };
  const day = of('overworld'), red = of('overworld', { 'minecraft:visual/sky_color': '#ff0000', 'minecraft:visual/fog_color': '#00ff00' }), dark = of('overworld', { 'minecraft:visual/sky_light_factor': 0.2 });
  assert.deepEqual([red.over, red.mist, day.light, day.fog], [[1, 0, 0], [0, 1, 0], [1, 1, 1], undefined]);
  assert.ok(dark.light![0] < 0.5 && dark.light![0] > 0.3);
  // What only the game goes by, and not what is seen.
  assert.deepEqual(of('overworld', { 'minecraft:gameplay/sky_light_level': 4 }), day);
  assert.ok(of('overworld', { 'minecraft:visual/sky_light_color': '#0000ff' }).light![0] < 0.4);
  assert.deepEqual([of('the_nether').fog, of('the_nether').mist, of('the_nether').light![0]], [[10, 96], SKIES.nether.mist, 1]);
  const night = skyOf({ ...(preset(types, 'overworld', '1.20.5') as Obj), fixed_time: 18000 });
  assert.ok(night.over[2] < 0.2 && night.light![0] < 0.6);
});

test('chunks are made from near to far, by each worker in a region of its own', () => {
  const all = around(8, 8, 3);
  assert.deepEqual([all[0].x, all[0].z], [0, 0]);
  assert.ok(all.every((c, i) => !i || all[i - 1].far <= c.far) && all.length > 28 && all.length < 50);
  const plan = new Plan(), a = plan.next(0, all)!, b = plan.next(1, all.filter((c) => c !== a))!, region = (c: { x: number; z: number }) => `${Math.floor(c.x / 4)} ${Math.floor(c.z / 4)}`;
  assert.notEqual(region(a), region(b));
  assert.equal(region(plan.next(0, all.filter((c) => c !== a && c !== b))!), region(a));
  assert.equal(plan.next(0, []), undefined);
});

const biomes = B.unpacked(load('world', 'biomes') as never);
test('the biomes of every version of the game are right, and none of their features are in a wrong order', () => {
  for (const { id: v } of raw.registries.versions) {
    const engine = new Engine(new GameData(raw, v)), names = Object.keys(biomes).filter((n) => preset(biomes, n, v)), order = new B.Order();
    assert.ok(names.length > 60);
    for (const n of names) order.add(n, preset(biomes, n, v)!);
    for (const n of names) {
      const json = preset(biomes, n, v)!, all = raw.schema.disp['minecraft:resource']['worldgen/biome'], root: Ref = { n: (all.find((x) => engine.data.active(x)) ?? all[0]).t, e: { frame: { value: json } } };
      assert.deepEqual(engine.validate(root, json).filter((i) => i.severity === 'error').map((i) => `${v} ${n} ${i.path.join('.')} ${i.message}`).slice(0, 3), []);
      assert.deepEqual(order.wrong(json), [], `${v} ${n}`);
      assert.ok(Object.entries(B.shownColors(json, v)).every(([p, c]) => (p === 'dry_foliage' && c === undefined) || /^#[0-9a-f]{6}$/.test(c!)));
    }
  }
});

test('colors, mobs and features are written as each version wants them', () => {
  for (const v of ['1.20.5', '1.21.11', '26.4']) {
    const plains = preset(biomes, 'plains', v)!;
    assert.equal(B.ownColor(plains, 'sky', v), '#78a7ff');
    for (const p of B.colorsOf(v)) assert.equal(B.ownColor(B.withColor(plains, p, v, '#12ab34'), p, v), '#12ab34');
    assert.equal((B.withColor(plains, 'water', v, '#000010').effects as Obj).water_color, v === '1.20.5' ? 16 : '#000010');
    const mobs = B.mobsOf(plains, 'creature', v), horse = B.mobOf(mobs[4], v);
    assert.deepEqual([horse.type, horse.weight, horse.count], ['minecraft:horse', 5, [2, 6]]);
    assert.deepEqual(B.mobOf(B.withMob(mobs[4], { count: [3, 3] }, v), v).count, [3, 3]);
    const none = v === '26.4' ? { temperature: 1 } as Obj : { temperature: 1, spawners: {} } as Obj;
    assert.equal(B.mobsOf(B.withMobs(none, 'monster', [B.newMob('minecraft:zombie', v)], v), 'monster', v).length, 1);
  }
  assert.deepEqual([0.8, 0.1, 2].map((temperature) => B.fallOf({ temperature, has_precipitation: temperature < 1 })), [{ fall: 'rain', snowFrom: 600 }, { fall: 'snow' }, { fall: 'none' }]);
  assert.equal(B.climateColor('grass', 2, 0), '#bfb755');
  const order = new B.Order();
  order.add('one', { features: [['a:a', 'a:b'], ['a:x']] });
  order.add('two', { features: [['a:b', 'a:c']] });
  assert.deepEqual(order.wrong({ features: [['a:c', 'a:a']] }), [{ step: 0, at: 1, first: 'a:a', then: 'a:c', biome: 'one' }]);
  assert.deepEqual(order.wrong({ features: [['a:a', 'a:z', 'a:c'], ['a:c', 'a:a']] }), []);
  assert.deepEqual(order.sorted(0, ['a:z', 'a:c', 'a:a', 'a:b', 'a:a']), ['a:z', 'a:a', 'a:b', 'a:c']);
  assert.deepEqual(B.withStep({ features: [] }, 2, ['a:a']).features, [[], [], ['a:a']]);
});

test('the picture knows what grows in a biome', () => {
  const of = (n: string) => B.sceneOf(preset(biomes, n, '26.4')!, 'minecraft:' + n), seen = (n: string) => { const s = of(n); return [s.world, s.tree, s.ground, s.snow, s.ocean]; };
  assert.deepEqual(seen('plains'), ['overworld', 'oak', 'grass', false, false]);
  assert.deepEqual(seen('snowy_taiga'), ['overworld', 'spruce', 'grass', true, false]);
  assert.deepEqual(seen('desert').slice(0, 3), ['overworld', 'cactus', 'sand']);
  assert.deepEqual(['nether_wastes', 'crimson_forest', 'soul_sand_valley', 'basalt_deltas', 'warped_forest'].map((n) => of(n).world), Array(5).fill('nether'));
  assert.deepEqual(['the_end', 'end_highlands', 'small_end_islands', 'end_barrens'].map((n) => of(n).world), Array(4).fill('end'));
  assert.deepEqual(['birch_forest', 'jungle', 'savanna', 'dark_forest', 'cherry_grove', 'mangrove_swamp', 'forest', 'pale_garden', 'warped_forest', 'end_highlands', 'mushroom_fields'].map((n) => of(n).tree), ['birch', 'jungle', 'acacia', 'dark_oak', 'cherry', 'mangrove', 'birch', 'pale_oak', 'warped', 'chorus', 'mushroom']);
  assert.ok(of('ocean').ocean && !of('the_void').tree);
});

test('the sky of a biome goes before that of the dimension, and is mixed with those beside it', () => {
  for (const v of ['1.20.5', '26.4']) {
    const type = preset(presets, 'overworld', v)!, red: Obj = v === '26.4' ? { ...type, attributes: { ...(type.attributes as Obj), 'minecraft:visual/sky_color': '#ff0000', 'minecraft:visual/fog_color': '#00ff00' } } : type, sky = skyOf(withBiome(red, preset(biomes, 'plains', v)));
    assert.deepEqual(sky.over.map((x) => Math.round(x * 255)), [0x78, 0xa7, 0xff]);
    // The plains say nothing of the fog from 1.21.11 on.
    if (v === '26.4') assert.deepEqual([sky.mist, skyOf(withBiome(red, { temperature: 1 } as Obj)).over], [[0, 1, 0], [1, 0, 0]]);
  }
  const dim: Obj = { min_y: 0, height: 256, has_skylight: true, attributes: { 'visual/sky_light_factor': 0.8, 'visual/sky_color': '#808080' } }, within = withBiome(dim, { attributes: { 'minecraft:visual/sky_light_factor': { modifier: 'multiply', argument: 0.5 }, 'minecraft:visual/sky_color': { modifier: 'multiply', argument: '#ff0000' }, 'minecraft:gameplay/water_evaporates': true } });
  assert.equal(D.attribute(within, 'visual/sky_light_factor'), 0.4);
  assert.equal(D.css(D.attribute(within, 'visual/sky_color')), '#800000');
  assert.equal(Object.keys(within.attributes as Obj).length, 2);
  const [a, b] = [{ over: [1, 0, 0], mist: [0, 0, 0] }, { over: [0, 0, 1], mist: [1, 1, 1], fog: [0, 100] }] as const;
  assert.deepEqual([mixed([a, a]), mixed([a, a, a, b]).over, mixed([a, b]).fog], [a, [0.75, 0, 0.25], [128, 306]]);
});

test('a picture glides to where one is, and is there at once from far away or when it is another', () => {
  const g = new Glide();
  assert.deepEqual(g.step([0, 0], 'a', 50, 0), { at: [0, 0], going: false });
  let last = 0, steps = 0;
  for (let now = 1000; steps < 100; now += 16, steps++) { const { at, going } = g.step([10, 0], 'a', 50, now); assert.ok(at[0] > last && at[0] <= 10 && at[1] === 0); last = at[0]; if (!going) break; }
  assert.equal(last, 10);
  assert.ok(steps > 5 && steps < 30, String(steps));
  assert.deepEqual(g.step([100, 0], 'a', 50, 3000), { at: [100, 0], going: false });
  assert.deepEqual(g.step([101, 0], 'b', 50, 3016), { at: [101, 0], going: false });
});

// ---- CarvER

const carvers = load('world', 'carvers') as Presets;
test('caves and canyons are those of the game, block by block', () => {
  // Made with the classes of the game itself: how many blocks of a chunk are gone, and a number of which ones.
  for (const c of JSON.parse(fs.readFileSync('test/carvers.json', 'utf8')) as { name: string; seed: string; index: number; min: number; height: number; json: Obj | string; chunks: [number, number, number, number][] }[]) {
    const is = new Carver(typeof c.json === 'string' ? preset(carvers, c.json, '26.4')! : c.json, '26.4', BigInt(c.seed), c.index, { bottom: c.min, top: c.min + c.height });
    for (const [x, z, many, sum] of c.chunks) { let n = 0, h = 7; is.chunk(x, z)?.forEach((v, i) => { if (v) { n++; h = (h * 31 + i) % 1000000007; } }); assert.deepEqual([n, h], [many, sum], `${c.name} ${x} ${z}`); }
  }
});
test('carvers from before 26.3 are read as those after it', () => {
  const span = { bottom: -64, top: 320 }, both = (n: string, s = span) => ['1.21.4', '26.3'].map((v) => planOf(preset(carvers, n, v)!, v, s)!);
  for (const [n, s] of [['cave', span], ['canyon', span], ['nether_cave', { bottom: 0, top: 128 }]] as const) {
    const [a, b] = both(n, s), sizes = [a, b].map((p) => sizesOf(p, s, 200).tunnels);
    assert.equal(a.probability, b.probability); assert.equal(a.kind, b.kind);
    assert.deepEqual(sizes[0], sizes[1], n);
    assert.ok(a.lava !== undefined && b.lava === undefined);
  }
  assert.equal(both('cave')[0].lava, -56);
});
test('the ground has the holes of a carver, and where they are alone they are the ground', () => {
  const json = { ...preset(carvers, 'cave', '26.4')!, probability: 1 }, base = groundOf({ form: 'new', version: '26.4', seed: '5', functions: {}, noises: {}, ground: { json: { noise: { min_y: -64, height: 384 }, sea_level: -64, default_block: { id: 'minecraft:stone' }, default_fluid: { id: 'minecraft:water' }, noise_router: { final_density: 1 }, material_rule: { type: 'minecraft:sequence', sequence: [] } }, rules: {}, conditions: {}, warmths: {}, biome: 'minecraft:plains', carve: { json, index: 0, bottom: -64, top: 320, sea: -64 } } } as never, { form: 'new', version: '26.4', seed: '5', step: 1, functionOf: () => undefined, noiseOf: () => undefined } as never);
  const c = new Carver(json, '26.4', 5n, 0, { bottom: -64, top: 320 }); let holes = 0, wrong = 0;
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) base.whole(x, z, 1).kinds.forEach((k, j) => { const gone = c.has(x, j - 64, z); if (gone) holes++; if (gone === (k === 1)) wrong++; });
  assert.ok(holes > 200); assert.equal(wrong, 0);
});
test('caves that hang together are counted as one, with the ways into them', () => {
  // Two tunnels that cross, one that ends in the open, and one below that nothing reaches.
  const H = 32, dug = new Set<string>(), dig = (x: number, y: number, z: number) => dug.add(`${x} ${y} ${z}`);
  for (let i = -10; i <= 10; i++) { dig(i, 10, 0); dig(0, 10, i); dig(i, 2, 5); }
  for (let y = 11; y <= 25; y++) dig(10, y, 0);
  const carver = { world: { bottom: 0, top: H }, chunk: (cx: number, cz: number) => { const m = new Uint8Array(256 * H); for (const k of dug) { const [x, y, z] = k.split(' ').map(Number); if (Math.floor(x / 16) === cx && Math.floor(z / 16) === cz) m[((x & 15) * 16 + (z & 15)) * H + y] = 1; } return m; } } as unknown as Carver;
  const work = systemsOf(carver, { top: () => 20, solid: (x, y) => !(y === 2 && x === 3), sea: 5 }, 2);
  let r = work.next(); while (!r.done) r = work.next();
  const { caves, blocks, doors } = r.value;
  // What is above the ground is no part of a cave.
  assert.deepEqual([caves.length, blocks, doors], [2, 41 + 10 + 21, 1]);
  assert.deepEqual(caves.map((c) => [c.size, c.low, c.high, c.doors, c.joins]), [[51, 10, 20, 1, false], [21, 2, 2, 0, true]]);
});

test('the world presets and flat presets of the game are right in every version, and found again', () => {
  const all = load('world', 'presets') as Presets;
  for (const { id } of raw.registries.versions) for (const name of Object.keys(all)) {
    const json = preset(all, name, id), flat = name.startsWith('flat/');
    if (!json) continue;
    const at: Ref = { n: raw.schema.disp['minecraft:resource'][flat ? 'worldgen/flat_level_generator_preset' : 'worldgen/world_preset'][0].t, e: { frame: { value: json } } };
    assert.deepEqual(engines.get(id)!.validate(at, json).filter((i) => i.severity === 'error').map((i) => `${i.path.join('.')} ${i.code}`), [], `${id} ${name}`);
    assert.equal(presetOf(all, json, id), name, `${id} ${name}`);
  }
  // What the game lists where a world is made is there.
  for (const l of LISTS.world) for (const n of l.game) assert.ok(preset(all, n, '26.4'), n);
  for (const l of LISTS.flat) for (const n of l.game) assert.ok(preset(all, 'flat/' + n, '26.4'), n);
});

test('a flat world is one line of text, as in the game, and the other way around', () => {
  const desert = (preset(load('world', 'presets') as Presets, 'flat/desert', '26.4')!.settings) as Obj;
  assert.equal(flatCode(desert), 'minecraft:bedrock,3*minecraft:stone,52*minecraft:sandstone,8*minecraft:sand;minecraft:desert');
  assert.deepEqual(readFlatCode(flatCode(desert), desert), desert);
  // The rest of the settings stays; a biome that is not there is the plains.
  assert.deepEqual(readFlatCode(' 2*dirt, a:b ', { lakes: true }), { lakes: true, biome: 'minecraft:plains', layers: [{ block: 'minecraft:dirt', height: 2 }, { block: 'a:b', height: 1 }] });
  for (const bad of ['', ';minecraft:plains', 'x*dirt', '2*', 'dirt;plains;more', 'Dirt']) assert.equal(readFlatCode(bad, {}), undefined, bad);
});

test('a dimension of a preset is found in the file, and what is in the file in the dimension', () => {
  assert.deepEqual(dimensionsIn({ dimensions: { 'a:b': {}, 'minecraft:the_end': {}, overworld: {} } }), ['overworld', 'minecraft:the_end', 'a:b']);
  const path = ['generator', 'settings', 'layers', 0];
  assert.deepEqual(outward('flat', 'minecraft:overworld', path), ['settings', 'layers', 0]);
  assert.deepEqual(inward('flat', 'minecraft:overworld', ['settings', 'layers', 0]), path);
  assert.deepEqual(inward('world', 'a:b', outward('world', 'a:b', path)), path);
  assert.equal(inward('world', 'a:b', ['dimensions', 'a:c', 'type']), undefined);
  assert.equal(nameKey('world', 'a:b/c'), 'generator.a.b.c');
  assert.equal(nameKey('flat', 'desert'), 'flat_world_preset.minecraft.desert');
});

test('every registry leads to an editor there is', () => {
  const commands = new Set(JSON.parse(fs.readFileSync('package.json', 'utf8')).contributes.commands.map((c: { command: string }) => c.command));
  for (const [registry, l] of Object.entries(LINKS)) assert.ok(commands.has(`mcsTexter.${l.section}.edit`), registry);
  assert.deepEqual([foldersOf('recipe', true), foldersOf('recipe', false), foldersOf('worldgen/biome', true)], [['recipes', 'recipe'], ['recipe', 'recipes'], ['worldgen/biome']]);
  assert.deepEqual(['a:b/c', 'stone', '#a:b', '', 'A:b'].map(isId), [true, true, false, false, false]);
});

const timelines = load('world', 'timelines') as Presets, TV = ['1.21.11', '26.1', '26.4'];
const checkTimeline = (v: string, json: Obj) => { const e = engines.get(v)!, all = raw.schema.disp['minecraft:resource'].timeline; return e.validate({ n: all[0].t, e: { frame: { value: json } } }, json).filter((i) => i.severity !== 'info').map((i) => `${i.path.join('.')} ${i.code}`); };
test('the timelines of the game are right, and a keyframe is what its modifier needs', () => {
  for (const v of TV) for (const n of Object.keys(timelines).filter((x) => x[0] !== '#')) { const json = preset(timelines, n, v)!; assert.deepEqual(checkTimeline(v, json), [], `${n} ${v}`); assert.deepEqual(L.problemsOf(json), [], n); assert.equal(presetOf(timelines, json, v), n); }
  const with_ = (id: string, modifier: string, value: Val) => checkTimeline('26.4', { clock: 'minecraft:overworld', tracks: { [`minecraft:${id}`]: { modifier, keyframes: [{ ticks: 0, value }] } } });
  // Whatever one modifier has is made into what another one takes, and the game takes that.
  const starts: Record<string, Val> = { 'visual/sky_color': '#123456', 'visual/cloud_color': '#80123456', 'visual/cloud_height': 100 };
  for (const [id, start] of Object.entries(starts)) { const all = id.endsWith('color') ? ['override', 'alpha_blend', 'add', 'subtract', 'multiply', 'blend_to_gray'] : ['override', 'alpha_blend', 'add', 'subtract', 'multiply', 'minimum', 'maximum']; for (const a of all) for (const b of all) assert.deepEqual(with_(id, b, L.refit(id, a, b, L.refit(id, 'override', a, start))), [], `${id} ${a} ${b}`); }
});
test('every attribute is of the kind that the definitions say', () => {
  for (const [id, ds] of Object.entries(raw.schema.disp['minecraft:environment_attribute'])) {
    if (id.startsWith('%')) continue;
    const e = engines.get('26.4')!, track = e.at({ n: raw.schema.disp['minecraft:resource'].timeline[0].t, e: { frame: { value: {} } } }, { tracks: { ['minecraft:' + id]: { keyframes: [{ ticks: 0, value: 0 }] } } } as Obj, ['tracks', 'minecraft:' + id, 'keyframes', 0, 'value']);
    assert.ok(track, id);
    const text = JSON.stringify(ds), kind = /RGBColorAttribute/.test(text) ? 'color' : /ARGB/.test(text) ? 'color' : /float_modifier|FloatAttribute/.test(text) ? 'number' : 'discrete';
    assert.equal(L.attributeOf(id).kind, kind, id);
  }
});
test('a track has the values of the game over the time', () => {
  const day = preset(timelines, 'day', '26.4')!, at = (id: string, t: number) => { const a = L.sample(L.attributeOf(id).kind, L.trackOf((day.tracks as Obj)['minecraft:' + id] as Obj), 24000, t)!; return 'number' in a ? a.number : 'color' in a ? L.hexOf(a.color) : 'value' in a ? a.value : a; };
  // The sun is at the top at noon, and goes on from there; below it at midnight.
  assert.deepEqual([at('visual/sun_angle', 6000), Math.round(at('visual/sun_angle', 5999) as number)], [0, 360]);
  assert.ok(Math.abs((at('visual/sun_angle', 18000) as number) - 180) < 0.01);
  assert.ok((at('visual/sun_angle', 6001) as number) < 1);
  assert.equal(at('visual/star_angle', 30000), at('visual/star_angle', 6000));
  // Before the first keyframe it comes from the last one of the day before.
  assert.equal(at('gameplay/sky_light_level', 18000), 0.26666668);
  const dawn = at('gameplay/sky_light_level', 23000) as number;
  assert.ok(dawn > 0.27 && dawn < (at('gameplay/sky_light_level', 0) as number) && (at('gameplay/sky_light_level', 0) as number) < 1);
  assert.deepEqual([12541, 12542, 23459, 23460, 0].map((t) => at('gameplay/monsters_burn', t)), [true, false, false, true, true]);
  assert.deepEqual([133, 13670].map((t) => at('visual/sky_color', t)), ['#ffffff', '#000000']);
  // Without a period the last value stays.
  const early = L.trackOf((preset(timelines, 'early_game', '26.4')!.tracks as Obj)['minecraft:gameplay/can_pillager_patrol_spawn'] as Obj);
  assert.deepEqual([0, 119999, 120000, 999999].map((t) => (L.sample('discrete', early, undefined, t) as { value: Val }).value), [false, false, true, true]);
  const none = L.sample('number', { modifier: 'override', ease: 'linear', keys: [] }, 24000, 5);
  assert.equal(none, undefined);
});
test('the ways between keyframes begin at 0 and end at 1, as those of the game do', () => {
  for (const e of L.EASES.filter((x) => x !== 'constant')) { const f = L.easing(e); assert.ok(Math.abs(f(0)) < 1e-9 && Math.abs(f(1) - 1) < 1e-9, e); const m = /^in_out_/.test(e); if (m) assert.ok(Math.abs(f(0.5) - 0.5) < 1e-6 || /elastic/.test(e), e); }
  const near = (e: Val, x: number, y: number) => assert.ok(Math.abs(L.easing(e)(x) - y) < 1e-4, `${JSON.stringify(e)} ${x} ${L.easing(e)(x)}`);
  near('in_quad', 0.5, 0.25); near('out_cubic', 0.5, 0.875); near('in_out_quint', 0.25, 0.015625); near('in_back', 0.5, -0.0876975); near('out_bounce', 0.5, 0.765625); near('in_expo', 0.5, 0.03125);
  near({ cubic_bezier: [0, 0, 1, 1] }, 0.3, 0.3); near({ cubic_bezier: [0.42, 0, 0.58, 1] }, 0.5, 0.5); near({ cubic_bezier: [0.25, 0.1, 0.25, 1] }, 0.5, 0.8024);
  assert.equal(L.easing('constant')(0.99), 0);
  assert.equal(L.EASES.length, 32);
});
test('timelines go on top of what the dimension has, one after the other', () => {
  const base = { 'minecraft:visual/sky_color': '#808080', 'minecraft:visual/cloud_color': '#ccffffff', 'minecraft:gameplay/monsters_burn': true } as Obj, one = (id: string, modifier: string, value: Val): Obj => ({ tracks: { [id]: { modifier, keyframes: [{ ticks: 0, value }] } } }), to = (id: string, modifier: string, value: Val) => L.valuesAt(base, [one(id, modifier, value)], 0)['minecraft:' + id];
  assert.equal(to('visual/sky_color', 'multiply', '#808080'), '#404040');
  assert.equal(to('visual/sky_color', 'add', '#ffffff'), '#ffffff');
  assert.equal(to('visual/sky_color', 'alpha_blend', '#80ff0000'), '#c04040');
  assert.equal(to('visual/sky_color', 'blend_to_gray', { brightness: 0, factor: 1 }), '#000000');
  assert.equal(to('visual/cloud_color', 'multiply', '#ff000000'), '#cc000000');
  assert.equal(to('gameplay/monsters_burn', 'and', false), false);
  assert.equal(to('gameplay/monsters_burn', 'xor', true), false);
  assert.equal(to('visual/cloud_height', 'maximum', 300), 300);
  assert.ok(Math.abs((to('visual/cloud_height', 'alpha_blend', { value: 292.33, alpha: 0.5 }) as number) - 242.33) < 1e-9);
  assert.equal(L.valuesAt(base, [one('visual/sky_color', 'override', '#ffffff'), one('visual/sky_color', 'multiply', '#0000ff')], 0)['minecraft:visual/sky_color'], '#0000ff');
});
test('a keyframe goes past others, and back to where it was', () => {
  const list = [0, 5, 5, 9].map((ticks, value) => ({ ticks, value })), at = (i: number, ticks: number) => { const [all, n] = L.reordered(list, i, { ...list[i], ticks }); return `${all.map((k) => (k as { value: number }).value).join('')} ${n}`; };
  assert.deepEqual([at(0, 0), at(0, 5), at(0, 6), at(0, 99), at(3, 5), at(3, 4), at(3, 0), at(1, 5), at(2, 5), at(2, 4)], ['0123 0', '0123 0', '1203 2', '1230 3', '0123 3', '0312 1', '0312 1', '0123 1', '0123 2', '0213 1']);
});
test('what the game does not take of a timeline is said, and which timelines a dimension has', () => {
  const of = (ticks: number[], period?: number, markers?: Obj) => L.problemsOf({ ...(period ? { period_ticks: period } : {}), tracks: { a: { keyframes: ticks.map((t) => ({ ticks: t, value: 1 })) } }, ...(markers ? { time_markers: markers } : {}) }, { 'minecraft:day': 'minecraft:day' }).map((p) => `${p.kind} ${p.path.at(-1)}`);
  assert.deepEqual([of([0, 5, 5, 9]), of([5, 0]), of([0, 24000], 24000), of([0, 24001], 24000), of([1, 1, 1, 1, 2])], [[], ['order ticks'], [], ['period ticks'], ['crowd ticks']]);
  assert.deepEqual(of([0], 100, { 'a:b': 100, 'a:c': { ticks: 99 }, day: 1 }), ['period a:b', 'marker day']);
  const tags = { 'minecraft:in_nether': [{ values: ['#minecraft:universal'] }, { values: ['a:b', { id: 'a:c', required: false }] }], 'minecraft:universal': [{ values: ['minecraft:villager_schedule'] }] } as Record<string, Obj[]>;
  assert.deepEqual(L.membersOf(tags, 'minecraft:in_nether'), ['minecraft:villager_schedule', 'a:b', 'a:c']);
  tags['minecraft:in_nether'][1].replace = true;
  assert.deepEqual(L.membersOf(tags, 'minecraft:in_nether'), ['a:b', 'a:c']);
});

test('Biome SourcER drags areas and their sides, and stays between the least and the greatest value', () => {
  const ranges: Entry['ranges'] = [[-0.25, 0.25], [0, 0.5], [0, 0], [0, 0], [0, 0], [0, 0]], go = (x: -1 | 0 | 1, y: -1 | 0 | 1, by: [number, number]) => dragged(ranges, [0, 1], { x, y }, by).slice(0, 2);
  assert.deepEqual(go(0, 0, [0.1, -0.1]), [[-0.15, 0.35], [-0.1, 0.4]]);
  assert.deepEqual(go(0, 0, [9, 0]), [[1.5, 2], [0, 0.5]]);
  assert.deepEqual(go(1, 0, [0.1, 0.3]), [[-0.25, 0.35], [0, 0.5]]);
  // A side goes no farther than to the other one.
  assert.deepEqual(go(-1, 1, [9, -9]), [[0.25, 0.25], [0, 0]]);
  assert.deepEqual(dragged(ranges, [2, 0], { x: 0, y: 0 }, [0.2, 0]).slice(0, 3), [[-0.25, 0.25], [0, 0.5], [0.2, 0.2]]);
});

test('Biome SourcER zooms to the place below the mouse, and not beyond the values there are', () => {
  const near = (a: unknown, b: number[]) => (a as number[][]).flat().forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${v} is not ${b[i]}`));
  near(zoomed([[-1, 1], [-1, 1]], 2, [0.5, -1]), [-0.25, 0.75, -1, 0]);
  near(zoomed([[-1, 1], [-1, 1]], 0.01, [0.5, 0]), [-2.2, 2.2, -2.2, 2.2]);
  near(zoomed([[0, 0.05], [0, 0.05]], 9, [0.01, 0.02]), [0, 0.05, 0, 0.05]);
  near(panned([[-1, 1], [0, 1]], [0.5, 9]), [-0.5, 1.5, 1.2, 2.2]);
  assert.deepEqual([4.4, 2, 1, 0.3, 0.05].map(stepOf), [1, 0.5, 0.2, 0.05, 0.01]);
});

test('Biome SourcER puts one more biome where it can be seen, and names where there is room', () => {
  const at = (biome: string, t: number, h: number): Entry => ({ biome, ranges: [[t, t], [h, h], [0, 0], [0, 0], [0, 0], [0, 0]], offset: 0 }), still = [0, 0, 0, 0, 0, 0];
  assert.deepEqual(roomFor([], [0, 1], still), still);
  const list = [at('minecraft:plains', 0, 0), at('minecraft:desert', 0.8, 0.8)], place = roomFor(list, [0, 1], still), one = { ...at('example:mine', 0, 0), ranges: place.map((v): [number, number] => [v, v]) };
  assert.equal(new Climates([...list, one]).find(place), 2);
  assert.deepEqual(namesOn([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 4, 3).map(({ kind, wide }) => [kind, wide]), [[0, 3], [1, 1]]);
  assert.deepEqual(['minecraft:old_growth_pine_taiga', 'example:plains'].map(nameOf), ['Old Growth Pine Taiga', 'example:plains']);
  assert.deepEqual(['plains', 'example:a/b', 'Example:a', 'a b', ''].map(isBiome), [true, true, false, false, false]);
});
