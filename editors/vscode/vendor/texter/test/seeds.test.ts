import test from 'node:test';
import assert from 'node:assert/strict';
import { Biomes, biomeShare, Search, grid, isSlime, type Filter } from '../src/world/seeds/search.ts';
import { bitsOf, Cracker, isPlan, longest, planOf, isRandom, randomSeed, randomSeeds, seedBits } from '../src/world/seeds/crack.ts';
import { Climates } from '../src/world/realm/climate.ts';
import { Gates } from '../src/world/seeds/gate.ts';
import { HEIGHTS, heightsOf, keyOf, keysOf, lowsWith } from '../src/world/seeds/pillars.ts';
import { read as noiseOf, sampler } from '../src/world/noise/core.ts';
import { Rng } from '../src/world/structure/random.ts';
import { Growth, orderOf, shareOf } from '../src/world/seeds/features.ts';
import { gameOf, placeIn, turnOf } from '../src/world/seeds/place.ts';
import { strideOf } from '../src/world/chunks/camera.ts';
import { read, roomFor, spots } from '../src/world/structure/spread.ts';
import { biomesIn, biomesOf, dimensionsOf, sceneOf, worldOf } from '../src/world/seeds/world.ts';
import { heightColor, LAYERS, ramp, scaleOf } from '../src/world/seeds/layers.ts';
import { groundIn } from '../src/world/biome/world.ts';
import { readConditions, writeConditions, type Condition } from '../src/world/seeds/conditions.ts';
import { bender } from '../src/world/chunks/bends.ts';
import { cellOf, ChunkWorld } from '../src/world/chunks/build.ts';
import { nextSpeed } from '../src/world/webview/speed.ts';
import { countOf, Nearly, needOf } from '../src/world/seeds/nearly.ts';
import { middleOf, placeOf } from '../src/world/seeds/middle.ts';
import { startOf } from '../src/world/structure/random.ts';
import { structuresOf } from '../src/world/seeds/world.ts';
import type { WorldFiles } from '../src/world/seeds/protocol.ts';
import { Random } from '../src/world/noise/math.ts';
import { SIGNS, SIGN_TEXTURES, signOf } from '../src/world/seeds/signs.ts';

const none: WorldFiles = { functions: {}, noises: {}, settings: {}, dimensions: {}, structures: {}, sets: {}, tags: {}, biomes: {}, placed: {}, features: {}, rules: {}, conditions: {}, types: {} }, V = '26.4', over = worldOf(none, V, 'minecraft:overworld')!;
const first = (filters: Filter[], many = 3, w = over) => { const s = new Search(w, filters), found = []; let from = 0n; for (let n = 0; n < 400 && found.length < many; n++) { const r = s.run(from, 1, 40); from = r.next; found.push(...r.found); } return { s, found: found.slice(0, many) }; };

test('slime chunks are those of the game', () => {
  // About one of ten chunks, and always the same ones for a seed.
  let n = 0;
  for (let x = -50; x < 50; x++) for (let z = -50; z < 50; z++) if (isSlime(12345n, x, z)) n++;
  assert.ok(n > 900 && n < 1100, String(n));
});

test('seeds that are found have what was asked for', () => {
  const { s, found } = first([{ kind: 'structure', id: 'village_plains', x: 3, z: -4, radius: 5 }, { kind: 'slime', x: 0, z: 0, radius: 0 }, { kind: 'slime', x: 1, z: 0, radius: 0, not: true }]);
  assert.equal(found.length, 3);
  for (const f of found) {
    assert.ok(Math.hypot(f.at[0]![0] / 16 - 3, f.at[0]![1] / 16 + 4) <= 5.01);
    assert.ok(isSlime(BigInt(f.seed), 0, 0) && !isSlime(BigInt(f.seed), 1, 0));
    assert.deepEqual(s.check(BigInt(f.seed)), f);
  }
  const plains = first([{ kind: 'biome', ids: ['minecraft:plains'], x: 0, z: 0, radius: 0 }], 4);
  for (const f of plains.found) assert.deepEqual(new Search(over, [{ kind: 'biome', ids: ['plains'], x: 0, z: 0, radius: 0, not: true }]).check(BigInt(f.seed)), undefined);
  // A structure is only where its biome is.
  const mansion = new Search(over, [{ kind: 'structure', id: 'mansion', x: 0, z: 0, radius: 30 }]), bare = { ...over, structures: {} }, any = new Search(bare, [{ kind: 'structure', id: 'mansion', x: 0, z: 0, radius: 30 }]);
  let some = 0, all = 0;
  for (let n = 0n; n < 40n; n++) { if (mansion.check(n)) some++; if (any.check(n)) all++; }
  assert.ok(some < all, `${some} ${all}`);
});

test('dimensions, tags and sets of a data pack are looked at too', () => {
  const files: WorldFiles = { ...none, dimensions: { 'a:b': { type: 'minecraft:overworld', generator: { type: 'minecraft:noise', settings: 'minecraft:overworld', biome_source: { type: 'minecraft:fixed', biome: 'minecraft:desert' } } }, 'a:flat': { generator: { type: 'minecraft:flat' } } }, tags: { 'a:t': { values: ['minecraft:desert', '#minecraft:is_nether', { id: '#a:t' }] } }, structures: { 'a:tower': { type: 'minecraft:jigsaw', biomes: '#a:t' } }, sets: { 'a:towers': { placement: { type: 'minecraft:random_spread', salt: 5, spacing: 2, separation: 1 }, structures: [{ structure: 'a:tower', weight: 1 }] } } };
  assert.deepEqual(Object.keys(dimensionsOf(files, V)), ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end', 'a:b']);
  assert.ok(biomesOf('#a:t', files, V).includes('minecraft:basalt_deltas') && biomesOf(['plains'], files, V)[0] === 'minecraft:plains');
  const w = worldOf(files, V, 'a:b')!;
  assert.deepEqual(biomesIn(w), ['minecraft:desert']);
  assert.ok(w.sets.some((s) => s.id === 'a:towers') && !w.sets.some((s) => s.id === 'minecraft:end_cities'));
  assert.deepEqual(first([{ kind: 'structure', id: 'a:tower', x: 0, z: 0, radius: 2 }], 1, w).found[0].seed, '0');
  assert.ok(biomesIn(worldOf(none, V, 'minecraft:the_end')!).includes('minecraft:end_barrens'));
  for (const v of ['1.20.5', '1.21.4', '26.4']) assert.ok(worldOf(none, v, 'minecraft:the_nether')!.sets.length > 2, v);
});

test('rare features are where chance alone puts them', () => {
  // The order fits that of every biome.
  assert.deepEqual(orderOf([[['a', 'b', 'd']], [['b', 'c', 'd'], ['x']], [['e', 'c']]]).map((l) => [...l].sort()), [['a', 'b', 'c', 'd', 'e'], ['x']]);
  const [first0] = orderOf([[['a', 'b', 'd']], [['b', 'c', 'd']], [['e', 'c']]]), before = (a: string, b: string) => first0.indexOf(a) < first0.indexOf(b);
  assert.ok(before('a', 'b') && before('b', 'c') && before('c', 'd') && before('e', 'c'));
  for (const v of ['1.20.5', '1.21.4', '26.1', '26.4']) { const r = worldOf(none, v, 'minecraft:overworld')!.rare; assert.deepEqual([r['minecraft:patch_pumpkin'].before, r['minecraft:patch_pumpkin'].scatter?.tries, r['minecraft:patch_pumpkin'].scatter?.wide], [[{ chance: 300 }], 96, 7], v); assert.ok(r['minecraft:lake_lava_surface'].shift === 8 && r['minecraft:desert_well'].many === 1 / 1000, v); }
  const is = over.rare['minecraft:patch_pumpkin'], g = new Growth(77n);
  let n = 0;
  for (let x = 0; x < 300; x++) for (let z = 0; z < 300; z++) for (const p of g.in(is, x, z)) { n++; assert.ok(p.x >= x * 16 && p.x < x * 16 + 16 && p.z >= z * 16 && p.z < z * 16 + 16); assert.ok(p.blocks.length === 96 && p.blocks.every(([a, b]) => Math.abs(a - p.x) <= 7 && Math.abs(b - p.z) <= 7)); }
  assert.ok(n > 230 && n < 370, String(n));
  const { found } = first([{ kind: 'feature', id: 'patch_pumpkin', x: 100, z: -37, radius: 2 }], 2);
  assert.equal(found.length, 2);
  for (const f of found) assert.ok(Math.hypot(f.at[0]![0] - 100, f.at[0]![1] + 37) <= 2.01);
});

test('features that come up from caves, dungeons and trees are looked for too', () => {
  for (const id of ['rooted_sulfur_spring', 'rooted_azalea_tree', 'monster_room', 'trees_plains', 'patch_sunflower']) assert.ok(over.rare['minecraft:' + id], id);
  assert.ok(worldOf(none, '26.4', 'minecraft:the_nether')!.rare['minecraft:ore_ancient_debris_large']);
  // Those that are everywhere tell nothing.
  for (const id of ['ore_coal_lower', 'patch_grass_plain', 'trees_jungle', 'sulfur_spike', 'glow_lichen']) assert.ok(!over.rare['minecraft:' + id], id);
  const spring = over.rare['minecraft:rooted_sulfur_spring'], g = new Growth(5n);
  let one = 0, two = 0;
  for (let x = 0; x < 100; x++) for (let z = 0; z < 100; z++) { const all = g.in(spring, x, z); if (all.length === 1) one++; else if (all.length === 2) two++; for (const p of all) assert.ok(p.ys![0] >= -64 && p.ys![0] <= 256 && p.ys!.at(-1) === p.ys![0] + 12 && !p.maybe); }
  assert.ok(one + two === 10000 && Math.abs(one - two) < 500);
  assert.ok(g.in(over.rare['minecraft:monster_room'], 3, 4).length === 10);
  // One tree is known; whether there is another after it is not.
  let maybe = 0;
  for (let x = 0; x < 1000; x++) { const all = g.in(over.rare['minecraft:trees_savanna'], x, 0); assert.ok(all.length >= 1 && all[0].blocks.length === 1); if (all[1]?.maybe) maybe++; }
  assert.ok(maybe > 60 && maybe < 140, String(maybe));
  // A spring is below the ground first: so its biome is that of the caves.
  const { found } = first([{ kind: 'feature', id: 'rooted_sulfur_spring', x: 60, z: 90, radius: 6 }], 2);
  assert.equal(found.length, 2);
  for (const f of found) { const s = BigInt(f.seed), b = new Biomes(over, new Climates(over.entries!), f.seed), [x, z] = f.at[0]!; assert.ok(new Growth(s).in(spring, Math.floor(x / 16), Math.floor(z / 16)).some((p) => p.x === x && p.z === z && p.ys!.some((y) => b.of(x, z, y) === 'minecraft:sulfur_caves'))); }
});

test('a world without structures has none, and its features where they were', () => {
  const bare = { ...over, sets: [] }, village: Filter = { kind: 'structure', id: 'village_plains', x: 0, z: 0, radius: 30 }, pumpkin: Filter = { kind: 'feature', id: 'patch_pumpkin', x: 0, z: 0, radius: 60 };
  for (let n = 0n; n < 30n; n++) { assert.equal(new Search(bare, [village]).check(n), undefined); assert.ok(new Search(bare, [{ ...village, not: true }]).check(n)); assert.deepEqual(new Search(bare, [pumpkin]).check(n), new Search(over, [pumpkin]).check(n)); }
});

test('the world of a seed is drawn with what grows in each of its biomes, and the Nether from within', () => {
  const w = over, scene = sceneOf(w, none, 'minecraft:overworld', '0')!, { flora, warmths } = scene.spec.ground!;
  assert.ok(!scene.roofed && scene.shape.sea === 63 && scene.shape.bottom === -64);
  assert.ok(flora!.by!['minecraft:snowy_plains'].snowFrom! < -64 && flora!.by!['minecraft:desert'].snowFrom === undefined && flora!.by!['minecraft:plains'].tints.length === 3);
  assert.ok(flora!.plants.every((p) => p.biomes!.length) && flora!.plants.some((p) => p.biomes!.includes('minecraft:desert') && !p.biomes!.includes('minecraft:forest')));
  assert.equal(warmths['minecraft:desert'], 2);
  const nether = sceneOf(worldOf(none, V, 'minecraft:the_nether')!, none, 'minecraft:the_nether', '0')!, g = groundIn(nether.spec, 4);
  assert.ok(nether.roofed && !sceneOf(worldOf(none, V, 'minecraft:the_end')!, none, 'minecraft:the_end', '0')!.roofed);
  // Its ground is that of a cave: there is air above, and it is below where one looks from.
  let some = 0;
  for (let i = 0; i < 40; i++) { const { y, hit } = g.floorOf(i * 13, i * 7, 90); if (y < 0) continue; some++; assert.ok(y < 90 && g.solid(i * 13, y, i * 7) > 0 && g.solid(i * 13, y + 1, i * 7) <= 0 && hit?.block, String(i)); }
  assert.ok(some > 20);
});

test('the colors of a map go over into each other', () => {
  assert.deepEqual(ramp([[0, [0, 0, 0]], [2, [100, 200, 50]]], 1), [50, 100, 25]);
  assert.deepEqual([ramp([[0, [1, 2, 3]], [1, [4, 5, 6]]], -9), ramp([[0, [1, 2, 3]], [1, [4, 5, 6]]], 9)], [[1, 2, 3], [4, 5, 6]]);
  const s = { bottom: -64, top: 320, sea: 63 };
  for (const l of LAYERS) { const scale = scaleOf(l, s, 1); assert.equal(!scale, l === 'terrain' || l === 'biome'); if (scale) assert.ok(scale.low < scale.high && scale.color(0).length === 3); }
  assert.notDeepEqual(heightColor(40, s), heightColor(90, s));
});

test('the lower bits of a seed are computed from where its structures are', () => {
  const seed = -7391024418255630111n, near = (id: string, many: number): Filter[] => { const set = over.sets.find((s) => s.entries.some((e) => e.id === 'minecraft:' + id))!, s = read(set.placement), other = s.zone && over.sets.find((x) => x.id === s.zone!.set); return spots(s, [1], seed, [-150, -150], [150, 150], other && read(other.placement)).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, many).map((p) => ({ kind: 'structure', id, x: p.x, z: p.z, radius: 0 })); };
  const slime = (() => { for (let x = 0; ; x++) if (isSlime(seed, x, 3)) return x; })();
  for (const filters of [near('village_plains', 10), [...near('desert_pyramid', 4), ...near('village_plains', 2)], [...near('desert_pyramid', 3), ...near('ancient_city', 2), ...near('monument', 2), ...near('buried_treasure', 1), ...near('pillager_outpost', 2), { kind: 'slime', x: slime, z: 3, radius: 0 } as Filter]]) {
    const plan = planOf(over, filters);
    assert.ok(isPlan(plan));
    // Two processors find together what is there, and all of it is right.
    const all = [0, 1].flatMap((part) => { const c = new Cracker(plan, part, 2), out: bigint[] = []; while (!c.over) out.push(...c.run(500)); return out; }), bare = new Search({ ...over, structures: {} }, filters);
    assert.ok(all.includes(BigInt.asUintN(48, seed)) && new Set(all).size === all.length);
    assert.ok(all.every((l) => bare.above(l) || filters.length > 6));
  }
  assert.ok(isPlan(planOf(over, near('village_plains', 1))) && !isPlan(planOf(over, [{ kind: 'biome', ids: ['plains'], x: 0, z: 0, radius: 0 }])));
});

test('seeds that the game makes itself are known by their lower bits', () => {
  for (let n = 0; n < 5; n++) { const r = new Rng(n * 7919 + 3), s = r.long(), all = randomSeeds(BigInt.asUintN(48, s)); assert.ok(all.includes(s) && all.length < 8); }
  for (let n = 0n; n < 40n; n++) { const s = randomSeed(n * 7046029254386353n); assert.ok(isRandom(s)); }
  let own = 0;
  for (let n = 0n; n < 300n; n++) if (isRandom(BigInt.asIntN(64, n * 0x9e3779b97f4a7c15n))) own++;
  assert.ok(own < 5);
  const { found } = new Search(over, [{ kind: 'biome', ids: ['plains'], x: 0, z: 0, radius: 0 }]).run(0n, 1, 1500, undefined, randomSeed);
  assert.ok(found.length && found.every((f) => isRandom(BigInt(f.seed)) && f.likely));
});

test('seeds that are known are not looked at again', () => {
  const s = new Search(over, [{ kind: 'slime', x: 0, z: 0, radius: 0 }]), one = s.run(0n, 1, 20).found.slice(0, 3).map((f) => BigInt(f.seed)), again = s.run(0n, 1, 20, new Set(one));
  assert.equal(one.length, 3);
  assert.ok(again.found.length > 0 && again.found.every((f) => !one.includes(BigInt(f.seed))));
  // Others with the same places of structures are not lost with one that does not fit any more.
  const filters: Filter[] = [{ kind: 'structure', id: 'village_plains', x: 3, z: 3, radius: 4 }], [f] = first(filters, 1).found, more = new Search(over, [...filters, { kind: 'biome', ids: ['minecraft:plains'], x: 0, z: 0, radius: 0 }]), o = more.other(BigInt(f.seed));
  if (o) { assert.equal(BigInt.asUintN(48, BigInt(o.seed)), BigInt.asUintN(48, BigInt(f.seed))); assert.notEqual(o.seed, f.seed); assert.ok(more.check(BigInt(o.seed))); }
  assert.ok(o);
});

test('one stands and looks as in the game', () => {
  assert.deepEqual(placeIn('/execute in minecraft:the_nether run tp @s 12.50 71.00 -3.25 -135.00 12.60'), { x: 12.5, y: 71, z: -3.25, yaw: -135, pitch: 12.6, dimension: 'minecraft:the_nether' });
  assert.deepEqual(placeIn('10 64 -20'), { x: 10, y: 64, z: -20 });
  assert.equal(placeIn('10 64'), undefined);
  // South at 0, west at 90.
  for (const [yaw, x, z] of [[0, 0, 1], [90, -1, 0], [180, 0, -1], [-90, 1, 0]]) { const [a, b] = strideOf(turnOf(yaw, 0), 0, 1); assert.ok(Math.abs(a - x) < 1e-9 && Math.abs(b - z) < 1e-9, String(yaw)); }
  for (const y of [-179, -90, 0, 45, 179]) { const [a, p] = gameOf(turnOf(y, -30)); assert.ok(Math.abs(a - y) < 1e-9 && Math.abs(p + 30) < 1e-9); }
  const s = read({ type: 'minecraft:random_spread', spacing: 34, separation: 8, salt: 1 });
  assert.deepEqual([roomFor(s, 0, 0, 0), roomFor(s, 25, 25, 0), roomFor(s, 26, 0, 0), roomFor(s, -2, -4, 4), roomFor(s, -2, -4, 5)], [true, true, false, false, true]);
});

test('a radius has the middle first, and is not looked at everywhere when it is large', () => {
  assert.deepEqual(grid(0), [[0, 0]]);
  assert.equal(grid(1).length, 5);
  assert.ok(grid(100).length < 90 && grid(100).every(([x, z]) => Math.hypot(x, z) <= 100.01));
});

test('the random numbers of the game stay the same', () => {
  const r = Random.of(42n);
  assert.deepEqual([r.next(), r.int(100), r.double(), r.bool(), r.float()], [13750795694971935007n, 31, 0.5911075968429961, false, 0.45643019676208496]);
});

test('conditions tell so many bits of a seed as few seeds have them', () => {
  // As often as it is counted.
  for (const [id, radius] of [['patch_pumpkin', 40], ['rooted_sulfur_spring', 2], ['monster_room', 1], ['trees_savanna', 3], ['patch_cactus_desert', 5], ['mushroom_island_vegetation', 2]] as const) {
    const f = over.rare['minecraft:' + id], { part } = shareOf(f, { x: 100, z: -37, radius }), search = new Search({ ...over, rare: { x: { ...f, biomes: [] } } }, []) as unknown as { near(f: unknown, at: unknown, g: Growth): unknown[] };
    let n = 0;
    for (let s = 1n; s <= 6000n; s++) if (search.near(f, { x: 100, z: -37, radius }, new Growth(s * 7919n)).length) n++;
    assert.ok(Math.abs(n / 6000 - part) < 4 * Math.sqrt((part * (1 - part)) / 6000) + 0.002, `${id} ${n / 6000} ${part}`);
  }
  const village = (x: number, z: number, radius: number): Filter => ({ kind: 'structure', id: 'village_plains', x, z, radius }), pumpkin: Filter = { kind: 'feature', id: 'patch_pumpkin', x: 5, z: 5, radius: 8 };
  const [exact, wide] = bitsOf(over, [village(10, 10, 0), village(150, 10, 4)]).each;
  assert.ok(Math.abs(exact - 2 * Math.log2(26)) < 0.01 && wide > 3.5 && wide < 6);
  const all = bitsOf(over, [village(10, 10, 0), village(150, 10, 4), pumpkin]);
  assert.ok(Math.abs(all.low - exact - wide) < 0.01 && all.high > 5 && all.high < 10);
  // The same once more tells nothing new, and that there is none next to nothing.
  assert.equal(bitsOf(over, [village(10, 10, 0), village(10, 10, 0)]).low, exact);
  assert.ok(Math.abs(bitsOf(over, [pumpkin, { ...pumpkin, x: 7 }]).high - bitsOf(over, [pumpkin]).high) < 0.5);
  assert.equal(bitsOf(over, [{ ...pumpkin, not: true }]).high, 0);
  // Biomes by some seeds, and those nearby once.
  const plains: Filter = { kind: 'biome', ids: ['plains'], x: 0, z: 0, radius: 0 }, part = biomeShare(over, plains, 200), b = (f: Filter[]) => bitsOf(over, f, () => part).biomes;
  assert.ok(part > 0.01 && part < 0.3 && b([plains]) === -Math.log2(part) && b([plains, { ...plains, x: 3 }]) === b([plains]) && b([plains, { ...plains, x: 90 }]) === 2 * b([plains]));
});

test('it is known how many seeds should fit', () => {
  const oddsOf = (f: Filter[]) => { const g = new Search(over, f).odds(300); for (;;) { const r = g.next(); if (r.done) return r.value; } };
  const plains: Filter = { kind: 'biome', ids: ['plains'], x: 40, z: 40, radius: 0 }, p = oddsOf([plains])!, search = new Search(over, [plains]);
  let n = 0;
  for (let s = 0n; s < 400n; s++) if (search.check(s * 104729n)) n++;
  assert.ok(p > 0.01 && Math.abs(n / 400 - p) < 0.09, `${n / 400} ${p}`);
  assert.equal(oddsOf([{ ...plains, ids: ['the_end'] }]), undefined);
});

test('it is known how long it takes at the most', () => {
  const pace = { states: 1e8, tests: 1e5, seeds: 1e6, made: 1e4 }, village = (x: number, z: number, radius: number): Filter => ({ kind: 'structure', id: 'village_plains', x, z, radius }), six = (radius: number) => [village(10, 10, radius), village(-60, 77, radius), village(150, 10, radius), village(300, 215, radius), village(-200, -130, radius), village(420, -260, radius)];
  assert.ok(seedBits('26.4') === 64 && seedBits('1.18') === 64 && seedBits('1.17.1') === 48);
  assert.equal(longest({ known: 0 }, 48, pace, 10), 2 ** 48 / 1e7);
  assert.equal(longest({ known: 0 }, 64, pace, 1), longest({ known: 0 }, 48, pace, 1) * 65536);
  const near = longest(planOf(over, six(0)), 64, pace, 16), far = longest(planOf(over, six(4)), 64, pace, 16);
  assert.ok(near < 600 && far > near * 1000, `${near} ${far}`);
});

test('the pillars of the End tell most of the lower bits', () => {
  for (let i = 0n; i < 60n; i++) { const seed = BigInt.asIntN(64, i * 0x9e3779b97f4a7c15n), key = Number(new Rng(seed).long() & 65535n); assert.equal(keyOf(seed), key); assert.deepEqual(heightsOf(seed), new Rng(BigInt(key)).shuffled([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).map((v) => 76 + 3 * v)); }
  const seed = -7391024418255630111n, own = BigInt.asUintN(48, seed), heights = heightsOf(seed), some = heights.map((v, i) => (i < 3 ? v : null)), pillars = (h: (number | null)[]): Filter => ({ kind: 'pillars', heights: h, x: 0, z: 0, radius: 0 });
  assert.ok(keysOf(heights).includes(keyOf(seed)) && keysOf(heights).length < 4 && keysOf(some).length > 40 && keysOf(some).length < 160);
  assert.ok([...lowsWith([keyOf(seed)])].includes(Number(BigInt.asUintN(32, seed))));
  assert.ok(bitsOf(over, [pillars(heights)]).low > 14 && bitsOf(over, [pillars(some)]).low > 8 && bitsOf(over, [pillars(some)]).low < 11);
  // With some villages all seeds are gone through in a moment, each processor its part.
  const set = over.sets.find((s) => s.entries.some((e) => e.id === 'minecraft:village_plains'))!, villages = spots(read(set.placement), [1], seed, [-90, -90], [90, 90]).slice(0, 4).map((p): Filter => ({ kind: 'structure', id: 'village_plains', x: p.x, z: p.z, radius: 0 })), plan = planOf(over, [pillars(heights), ...villages]);
  assert.ok(isPlan(plan) && plan.split);
  const all = [0, 1].flatMap((part) => { const c = new Cracker(plan, part, 2), out: bigint[] = []; while (!c.over) out.push(...c.run(500)); return out; });
  assert.ok(all.includes(own) && all.every((l) => keysOf(heights).includes(keyOf(l))), String(all.length));
  // Alone they leave all that is above.
  const alone = planOf(over, [pillars(heights)]);
  assert.ok(isPlan(alone) && alone.total === keysOf(heights).length * 2 ** 32);
  const wrong = [...some];
  wrong[0] = HEIGHTS.find((v) => !some.includes(v))!;
  assert.ok(new Search(over, [pillars(some), ...villages]).above(own) && !new Search(over, [pillars(wrong), ...villages]).above(own) && !new Search(over, [pillars(wrong)]).check(seed) && new Search(over, [pillars(some)]).check(seed));
});

test('the climate is known at once where it cannot be right', () => {
  for (const v of ['26.4', '1.21.4']) {
    const w = worldOf(none, v, 'minecraft:overworld')!, gates = new Gates(w);
    for (const [name, id] of [['temperature', 'temperature'], ['vegetation', 'vegetation'], ['erosion', 'erosion'], ['continents', 'continentalness'], ['ridges', 'ridge']]) {
      const c = gates.of(name)!, noise = noiseOf(w.noises['minecraft:' + id], v);
      for (let i = 1; i < 40; i++) {
        const seed = BigInt.asIntN(64, BigInt(i) * 0x9e3779b97f4a7c15n), x = ((i * 97777) % 60000) - 30000, z = ((i * 57131) % 60000) - 30000, at = (n: number) => Math.floor(n / 4) * 4, is = gates.at(c, seed, x, z);
        assert.ok(Math.abs(is - sampler(noise, 'minecraft:' + id, String(seed))(at(x) / 4, 0, at(z) / 4)) < 1e-9);
        const game = new Biomes(w, undefined, String(seed)).value(name)(at(x), 0, at(z));
        assert.ok(Math.abs(is - game) < c.off && Math.abs(gates.exact(c, seed, x, z, gates.move(c, seed, x, z)) - game) < 1e-6);
      }
    }
  }
  // None that is right is left out.
  const f: Filter[] = [{ kind: 'structure', id: 'village_plains', x: 4, z: 9, radius: 400 }, { kind: 'biome', ids: ['desert', 'plains', 'savanna'], x: 30, z: 50, radius: 0 }], fast = new Search(over, f), slow = new Search(over, f);
  (slow as unknown as { open(): boolean }).open = () => true;
  let n = 0;
  for (let s = 0n; s < 1500n; s++) { const a = fast.check(s * 7919n), b = slow.check(s * 7919n); assert.deepEqual(a, b); if (a) n++; }
  assert.ok(n > 40, String(n));
  const set = over.sets.find((s) => s.entries.some((e) => e.id === 'minecraft:village_plains'))!, village = spots(read(set.placement), [1], 5n, [-40, -40], [40, 40])[0], one: Filter[] = [{ kind: 'structure', id: 'village_plains', x: village.x, z: village.z, radius: 0 }], quick = new Search(over, one).above(5n)!, full = new Search(over, one);
  (full as unknown as { open(): boolean }).open = () => true;
  const all = full.above(5n)!;
  let m = 0;
  for (let k = 0n; k < 1500n; k++) { const a = quick(k); assert.deepEqual(a, all(k)); if (a) m++; }
  assert.ok(m > 10, String(m));
});

test('the biome of a structure is that at the middle of its first piece', () => {
  const all = structuresOf(none, V), of = (id: string, v = V) => middleOf(all['minecraft:' + id], v);
  // All that the game makes of pieces are known, and lie around the corner of the chunk.
  for (const [id, s] of Object.entries(all)) if (String(s.type).endsWith('jigsaw')) assert.equal(middleOf(s, V).kind, 'piece', id);
  const plains = of('village_plains'), seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const x = i * 7 - 900, z = 400 - i * 5, [a, b] = placeOf(plains, 77n, x, z), r = startOf(77n, x, z), turn = r.int(4), n = r.int(204), [w, d] = n < 50 ? [9, 9] : n < 100 ? [10, 10] : n < 150 ? [8, 15] : n < 200 ? [11, 11] : [[9, 9], [10, 10], [8, 15], [11, 11]][n - 200];
    const [mx, mz] = turn === 0 ? [w - 1, d - 1] : turn === 1 ? [1 - d, w - 1] : turn === 2 ? [1 - w, 1 - d] : [d - 1, 1 - w];
    assert.deepEqual([a, b], [Math.trunc((x * 32 + mx) / 2), Math.trunc((z * 32 + mz) / 2)]);
    seen.add(`${turn}`);
  }
  assert.equal(seen.size, 4);
  assert.deepEqual(placeOf(of('desert_pyramid'), 1n, 2, -3), [40, -40]);
  assert.deepEqual(placeOf(of('mineshaft'), 1n, 2, -3), [40, -48]);
  assert.deepEqual(placeOf(of('village_plains', '1.17.1'), 1n, 2, -3), [40, -40]);
});

test('a lake is told by any of its blocks', () => {
  const is = over.rare['minecraft:lake_lava_surface'], growth = new Growth(4321n);
  let n = 0;
  for (let x = -40; x < 40 && n < 5; x++) for (let z = -40; z < 40 && n < 5; z++) for (const p of growth.in(is, x, z)) {
    const at = (dx: number, dz: number) => !!new Search({ ...over, rare: { 'minecraft:lake_lava_surface': { ...is, biomes: [...new Set(over.entries!.map((e) => e.biome))] } } }, [{ kind: 'feature', id: 'lake_lava_surface', x: p.x + dx, z: p.z + dz, radius: 0 }]).check(4321n);
    assert.ok(at(1, 1) && at(8, 15) && !at(-3, 8) && !at(8, 19)); n++;
  }
  assert.equal(n, 5);
});

test('what seeds have that do not have all is kept, and those with a share of it are found', () => {
  const filters: Filter[] = [{ kind: 'structure', id: 'village_plains', x: 3, z: -4, radius: 6 }, { kind: 'biome', ids: ['minecraft:plains'], x: 0, z: 0, radius: 0 }, { kind: 'biome', ids: ['minecraft:desert'], x: 60, z: 60, radius: 0, not: true }, { kind: 'slime', x: 0, z: 0, radius: 0 }];
  const s = new Search(over, filters), low = [...Array(5000).keys()].map((n) => BigInt(n)).find((n) => s.above(n))!, above = s.above(low)!, is = s.nearly(low)!, store = new Nearly(4), each = filters.map((x) => new Search(over, [x])), masks = Array.from({ length: 200 }, (_, k) => is(BigInt(k)));
  for (const [k, m] of masks.entries()) { const f = above(BigInt(k)), at: [number, number][] = []; assert.equal(m === 15, !!f); assert.ok(m & 8); is(BigInt(k), at); if (f) assert.deepEqual(at, f.at); assert.equal(m, filters.reduce((n, _, i) => n | (each[i].check(low | (BigInt(k) << 48n)) ? 1 << i : 0), 0)); }
  store.put(String(low), 0, 2, Uint32Array.from(masks.filter((_, k) => k % 2 === 0))); store.put(String(low), 1, 2, Uint32Array.from(masks.filter((_, k) => k % 2 === 1)));
  for (const need of [1, 2, 3, 4]) {
    const due = masks.filter((m) => m !== 15 && countOf(m) >= need).length, best = store.best(need, 1000);
    assert.ok(store.many(need) === due && best.length === due && store.best(need, 7).length === Math.min(7, due));
    best.forEach((f, i) => { assert.equal(masks[Number(BigInt.asUintN(64, BigInt(f.seed)) >> 48n)], f.mask); if (i) assert.ok(countOf(best[i - 1].mask) >= countOf(f.mask)); });
  }
  // Those that miss more are left out early, and are none by mistake.
  for (const misses of [1, 2]) { const few = s.nearly(low, misses)!; masks.slice(0, 4000).forEach((m, k) => assert.equal(few(BigInt(k)), 4 - countOf(m) <= misses ? m : 0)); }
  assert.deepEqual([needOf(50, 8), needOf(50, 7), needOf(100, 8), needOf(75, 4), needOf(10, 3)], [4, 4, 8, 3, 1]);
});

test('conditions are kept as text', () => {
  const at = { id: '', ids: [], radius: 0, not: false }, rows: Condition[] = [
    { ...at, kind: 'structure', id: 'minecraft:village_plains', x: -297, z: -186, radius: 4 }, { ...at, kind: 'structure', id: 'example:deep/tower', x: 1, z: 2, not: true }, { ...at, kind: 'feature', id: 'minecraft:lake_lava_surface', x: -4363, z: 12, radius: 8 },
    { ...at, kind: 'biome', ids: ['minecraft:plains', '#minecraft:is_forest'], x: 0, z: 5, y: -40 }, { ...at, kind: 'slime', x: 3, z: -3, not: true }, { ...at, kind: 'pillars', x: 0, z: 0, heights: HEIGHTS.map((v, i) => (i % 3 ? v : null)) }];
  const all = { rows, version: '26.4', dimension: 'minecraft:the_end', built: false, random: true }, text = writeConditions(all);
  assert.deepEqual(readConditions(text), { ...all, wrong: [] });
  assert.deepEqual(readConditions('```\r\n  ' + text.replace(/\n/g, '\r\n  ') + '```'), { ...all, wrong: [] });
  const some = readConditions('structure village_plains block -4040 33\nstructure what\npillars 1 2 3')!;
  assert.deepEqual([some.rows[0].id, some.rows[0].x, some.rows[0].z, some.rows[0].radius, some.wrong], ['minecraft:village_plains', -253, 2, 0, ['structure what', 'pillars 1 2 3']]);
  assert.equal(readConditions('/execute in minecraft:overworld run tp @s 1 2 3'), undefined);
});

test('the ground goes along with structures, and has their blocks in it', () => {
  // Below its floor the ground gets denser, and above it lighter; far from it nothing changes.
  const box = { x0: 0, y0: 70, z0: 0, x1: 8, y1: 78, z1: 8, ground: 71, way: 'thin' as const }, bend = bender({ id: 'a', boxes: [box], joints: [] });
  assert.ok(bend(4, 69, 4) > 0.2 && bend(4, 72, 4) < -0.2 && bend(12, 69, 4) > 0 && bend(12, 69, 4) < bend(4, 69, 4) && bend(40, 69, 4) === 0 && bend(4, 120, 4) === 0);
  const spec = sceneOf(over, none, 'minecraft:overworld', '7')!.spec, look = { style: 'voxel' as const, level: 0, most: 1, range: [0, 256] as [number, number], whole: false }, w = new ChunkWorld({ ...spec, look }), plain = w.chunk(0, 0), g = groundIn(spec), y = g.surfaceOf(5, 5).y;
  assert.ok(plain.blocks.length && plain.solid.skins.length === plain.solid.count * 2 && plain.edit === 0);
  const tops = (c: typeof plain, i: number, k: number) => { const out: number[] = []; for (let n = 0; n < c.solid.count; n++) if (c.solid.skins[n * 2 + 1] === 0) { const p = c.solid.places, x = Math.min(p[n * 16], p[n * 16 + 4], p[n * 16 + 8]), z = Math.min(p[n * 16 + 2], p[n * 16 + 6], p[n * 16 + 10]); if (x === i * 16 && z === k * 16) out.push(p[n * 16 + 1] / 16); } return out; };
  assert.ok(tops(plain, 5, 5).includes(y + 1));
  const none_ = new Uint8Array(18 * 18), dug = w.chunk(0, 0, { stamp: 3, cells: Int32Array.of(cellOf(5, y, 5, false)), bare: none_ }), kept = w.chunk(0, 0, { stamp: 4, cells: Int32Array.of(cellOf(5, y, 5, true)), bare: none_ });
  // Where a block can be looked through, what is below it is seen; behind one that cannot, nothing of the ground is.
  assert.ok(dug.edit === 3 && tops(dug, 5, 5).includes(y) && !tops(dug, 5, 5).includes(y + 1) && !tops(kept, 5, 5).includes(y + 1) && !tops(kept, 5, 5).includes(y));
  const raised = w.chunk(0, 0, { stamp: 5, cells: new Int32Array(0), bare: none_, bends: { id: 'b', boxes: [{ ...box, y0: y + 5, y1: y + 12, ground: y + 6 }], joints: [] } });
  assert.ok(Math.max(...tops(raised, 5, 5)) > y + 1);
});

test('the speed goes from 1 to 64 with the wheel', () => {
  let v = 1; const up = [v];
  while (v < 64) up.push((v = nextSpeed(v, 1)));
  assert.ok(up.every((x, i) => !i || x > up[i - 1]) && up.length < 25 && nextSpeed(64, 1) === 64);
  while (v > 1) { const w = nextSpeed(v, -1); assert.ok(w < v); v = w; }
  assert.equal(nextSpeed(1, -1), 1);
});
test('every structure of the game has a picture on the map, and those of data packs by their type', () => {
  const ids = ['abandoned_camps', 'ancient_cities', 'buried_treasures', 'desert_pyramids', 'igloos', 'jungle_temples', 'mineshafts', 'ocean_monuments', 'ocean_ruins', 'pillager_outposts', 'ruined_portals', 'shipwrecks', 'strongholds', 'swamp_huts', 'trail_ruins', 'trial_chambers', 'villages', 'woodland_mansions', 'end_cities', 'nether_fossils', 'bastion_remnant', 'fortress', 'village_plains', 'shipwreck_beached'];
  for (const id of ids) assert.ok(signOf(`minecraft:${id}`), id);
  assert.deepEqual([signOf('a:tower'), signOf('a:tower', 'minecraft:igloo'), signOf('minecraft:trail_ruins'), signOf('minecraft:ocean_ruin_cold')], [undefined, 'igloo', 'trail', 'ocean']);
  for (const [name, s] of Object.entries(SIGNS)) { assert.ok(s.parts?.length || s.rows?.length === s.h && s.rows.every((r) => r.length === s.w && [...r].every((c) => c === '.' || s.colors![c])), name); }
  assert.ok(SIGN_TEXTURES.length > 15);
});
