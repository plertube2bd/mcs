import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import type { Obj, Val } from '../src/item/core/value.ts';
import { LegacyRandom } from '../src/world/noise/math.ts';
import { preset, presetNames } from '../src/world/presets.ts';
import { assemble, blocksOf, isJigsaw, statsOf, type Library } from '../src/world/structure/build.ts';
import { game } from '../src/world/structure/game.ts';
import { blockOf, templateOf } from '../src/world/structure/nbt.ts';
import { likeTag, place, test as passes, type Scene } from '../src/world/structure/processors.ts';
import { placeSeed, Rng, saltSeed, worldSeed } from '../src/world/structure/random.ts';
import { density, read, ringAt, rings, spots } from '../src/world/structure/spread.ts';
import { boxOf, turnBlock, turnPlace, type Jigsaw, type Template } from '../src/world/structure/template.ts';
import { AIR, keyOf, type Block, type Place } from '../src/world/feature/space.ts';

/** The binary form of a structure file. */
const text = (s: string) => { const b = Buffer.from(s), n = Buffer.alloc(2); n.writeUInt16BE(b.length); return Buffer.concat([n, b]); }, int = (v: number) => { const b = Buffer.alloc(4); b.writeInt32BE(v); return b; };
type Tag = [number, Buffer];
const I = (v: number): Tag => [3, int(v)], T = (s: string): Tag => [8, text(s)], C = (o: Record<string, Tag>): Tag => [10, Buffer.concat([...Object.entries(o).map(([k, [t, b]]) => Buffer.concat([Buffer.from([t]), text(k), b])), Buffer.from([0])])], L = (of: Tag[]): Tag => [9, Buffer.concat([Buffer.from([of[0]?.[0] ?? 0]), int(of.length), ...of.map((x) => x[1])])];
const file = (root: Tag) => gzipSync(Buffer.concat([Buffer.from([10]), text(''), root[1]]));

test('structure files are read with their blocks, states and jigsaw blocks', () => {
  const t = templateOf(file(C({ size: L([I(2), I(1), I(3)]), palette: L([C({ Name: T('minecraft:oak_log'), Properties: C({ axis: T('x') }) }), C({ Name: T('minecraft:jigsaw'), Properties: C({ orientation: T('east_up') }) })]), blocks: L([C({ state: I(0), pos: L([I(0), I(0), I(0)]) }), C({ state: I(1), pos: L([I(1), I(0), I(2)]), nbt: C({ name: T('minecraft:door'), target: T('street'), pool: T('a:b'), final_state: T('minecraft:oak_stairs[facing=east]') }) })]) })));
  assert.deepEqual(t.size, [2, 1, 3]);
  assert.deepEqual(t.palettes[0][0], { id: 'minecraft:oak_log', p: { axis: 'x' } });
  assert.deepEqual(t.blocks, [0, 0, 0, 0, 1, 1, 0, 2]);
  assert.deepEqual(t.jigsaws, [{ at: [1, 0, 2], orientation: 'east_up', name: 'minecraft:door', target: 'minecraft:street', pool: 'a:b', joint: 'aligned', final: { id: 'minecraft:oak_stairs', p: { facing: 'east' } }, select: 0, place: 0 }]);
  assert.throws(() => templateOf(Buffer.from([10, 0, 0, 3])));
  assert.deepEqual(blockOf('stone'), { id: 'minecraft:stone' });
});

test('the random numbers are those of Java', () => {
  for (const seed of [0n, 42n, -9876543210123n]) { const a = new Rng(seed), b = new LegacyRandom(BigInt.asUintN(64, seed)); for (let i = 1; i < 500; i++) { assert.equal(a.int(i), b.int(i)); assert.equal(a.double(), b.double()); } }
  assert.equal(new Rng(42).int(10), 0);
  assert.equal(new Rng(0).long(), -4962768465676381896n);
  assert.equal(worldSeed('hello'), 99162322n);
  assert.equal(worldSeed(' -5 '), -5n);
  assert.equal(saltSeed(1n, 2, -3, 4), 341873128712n * 2n - 132897987541n * 3n + 5n);
  assert.equal(typeof placeSeed(-5, 70, 12), 'bigint');
});

test('places and blocks are turned together', () => {
  assert.deepEqual([0, 1, 2, 3].map((t) => turnPlace([1, 5, 2], t as 0)), [[1, 5, 2], [-2, 5, 1], [-1, 5, -2], [2, 5, -1]]);
  assert.deepEqual(boxOf([3, 2, 5], [10, 0, 10], 1), { x0: 6, y0: 0, z0: 10, x1: 10, y1: 1, z1: 12 });
  const b = (p: Record<string, string>) => turnBlock({ id: 'minecraft:x', p }, 1).p;
  assert.deepEqual(b({ facing: 'north', half: 'top' }), { facing: 'east', half: 'top' });
  assert.deepEqual(b({ axis: 'x' }), { axis: 'z' });
  assert.deepEqual(b({ north: 'true', east: 'false', south: 'false', west: 'false' }), { east: 'true', south: 'false', west: 'false', north: 'false' });
  assert.deepEqual([b({ rotation: '14' }), b({ orientation: 'north_up' }), b({ shape: 'north_south' }), b({ shape: 'south_east' }), b({ shape: 'ascending_west' })], [{ rotation: '2' }, { orientation: 'east_up' }, { shape: 'east_west' }, { shape: 'south_west' }, { shape: 'ascending_north' }]);
});

const joint = (at: Place, orientation: string, name: string, target: string, pool: string): Jigsaw => ({ at, orientation, name, target, pool, joint: 'aligned', final: { id: 'minecraft:dirt' }, select: 0, place: 0 });
const cube = (size: Place, jigsaws: Jigsaw[]): Template => { const blocks: number[] = []; for (let x = 0; x < size[0]; x++) for (let y = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) blocks.push(jigsaws.some((j) => j.at.join() === [x, y, z].join()) ? 1 : 0, x, y, z); return { size, palettes: [[{ id: 'minecraft:cobblestone' }, { id: 'minecraft:jigsaw' }]], blocks, jigsaws }; };
const single = (location: string, processors: Val = 'minecraft:empty', projection = 'rigid'): Obj => ({ element_type: 'minecraft:single_pool_element', location, processors, projection });
const templates: Record<string, Template> = { 'a:hall': cube([5, 3, 5], [joint([4, 1, 2], 'east_up', 'a:door', 'a:door', 'a:halls'), joint([0, 1, 2], 'west_up', 'a:door', 'a:door', 'a:halls')]), 'a:end': cube([2, 3, 2], [joint([0, 1, 0], 'west_up', 'a:door', 'a:door', 'minecraft:empty')]) };
const pools: Record<string, Obj> = { 'a:halls': { fallback: 'a:ends', elements: [{ weight: 1, element: single('a:hall') }] }, 'a:ends': { fallback: 'minecraft:empty', elements: [{ weight: 1, element: single('a:end') }] } };
const lib: Library = { pool: (id) => pools[id], template: (id) => templates[id], processors: () => [], tag: likeTag, names: () => Object.keys(templates) };
const hall = (more: Obj = {}): Obj => ({ type: 'minecraft:jigsaw', start_pool: 'a:halls', size: 3, max_distance_from_center: 80, start_height: { absolute: 0 }, use_expansion_hack: false, ...more });

test('pieces are joined at their jigsaw blocks, do not go through each other, and end with the fallback', () => {
  for (const seed of [1n, 2n, 77n]) {
    const m = assemble(hall(), lib, seed);
    assert.equal(m.missing.size, 0);
    // Three more on both sides, and an end each.
    assert.equal(m.pieces.length, 9);
    assert.deepEqual(m.pieces.map((p) => p.depth).sort(), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
    assert.equal(m.pieces.filter((p) => p.element.location === 'a:end').length, 2);
    for (const [i, a] of m.pieces.entries()) for (const b of m.pieces.slice(i + 1)) assert.ok(a.box.x1 < b.box.x0 || b.box.x1 < a.box.x0 || a.box.z1 < b.box.z0 || b.box.z1 < a.box.z0);
    const s = blocksOf(m, lib);
    assert.equal(s.blocks.size, 7 * 75 + 2 * 12);
    assert.equal([...s.blocks.values()].filter((b) => b.id === 'minecraft:dirt').length, 16);
    assert.equal(blocksOf(m, lib, { depth: 0 }).blocks.size, 75);
  }
  assert.ok(assemble(hall({ max_distance_from_center: 9 }), lib, 1n).pieces.length < 9);
  assert.deepEqual([...assemble(hall({ start_pool: 'a:none' }), lib, 1n).missing], ['pool a:none']);
  assert.equal(statsOf(hall(), lib, 1, 20)!.pieces[1], 9);
});

test('what stands on the ground begins one block below its first air', () => {
  const m = assemble(hall({ project_start_to_heightmap: 'WORLD_SURFACE_WG' }), lib, 3n);
  assert.ok(m.ground && m.pieces[0].box.y0 === -1);
});

test('processors change, leave out and move blocks', () => {
  const s: Scene = { ground: 0, there: () => AIR, tag: likeTag }, t = cube([10, 10, 10], []), rule = (input: Obj, output: Val): Obj => ({ processor_type: 'minecraft:rule', rules: [{ input_predicate: input, location_predicate: { predicate_type: 'minecraft:always_true' }, output_state: output }] }), count = (list: Obj[]) => { const by: Record<string, number> = {}; for (const b of place(t, [0, 0, 0], 0, list, s)) by[b.is.id] = (by[b.is.id] ?? 0) + 1; return by; };
  assert.deepEqual(count([]), { 'minecraft:cobblestone': 1000 });
  const some = count([rule({ predicate_type: 'random_block_match', block: 'cobblestone', probability: 0.3 }, 'minecraft:mossy_cobblestone')])['minecraft:mossy_cobblestone'];
  assert.ok(some > 240 && some < 360, String(some));
  assert.deepEqual(count([rule({ predicate_type: 'block_match', block: 'stone' }, 'minecraft:dirt')]), { 'minecraft:cobblestone': 1000 });
  const left = count([{ processor_type: 'minecraft:block_rot', integrity: 0.8 }])['minecraft:cobblestone'];
  assert.ok(left > 740 && left < 860, String(left));
  assert.equal(count([{ processor_type: 'capped', limit: 7, delegate: rule({ predicate_type: 'always_true' }, { Name: 'minecraft:gravel' }) }])['minecraft:gravel'], 7);
  assert.deepEqual(count([{ processor_type: 'block_ignore', blocks: [{ Name: 'cobblestone' }] }]), {});
  const r = new Rng(1), b: Block = { id: 'minecraft:oak_door' };
  assert.ok(passes({ predicate_type: 'tag_match', tag: 'minecraft:doors' }, b, 0, r, s));
  assert.ok(!passes({ predicate_type: 'not', rule: { predicate_type: 'any_of', rules: [{ predicate_type: 'height_match', min_inclusive: 0, max_inclusive: 5 }] } }, b, 3, r, s));
  assert.equal(place(t, [0, 50, 0], 0, [], s, { ground: true }).reduce((n, x) => Math.min(n, x.at[1]), 99), -1);
  assert.ok(keyOf(0, 0, 0) !== keyOf(0, 0, 1));
});

test('sets are spread as the game spreads them', () => {
  const v = read({ type: 'minecraft:random_spread', salt: 10387312, separation: 8, spacing: 34 }), all = spots(v, [1, 1], 0n, [-340, -340], [339, 339]);
  assert.equal(all.length, 400);
  assert.ok(all.every((p) => ((p.x % 34) + 34) % 34 < 26 && ((p.z % 34) + 34) % 34 < 26));
  assert.ok(new Set(all.map((p) => p.which)).size === 2);
  assert.equal(density(v)!.km.toFixed(2), '3.38');
  assert.equal(density(v)!.chunks.toFixed(4), '0.0554');
  const rare = spots({ ...v, frequency: 0.2 }, [1], 5n, [-1700, -1700], [1699, 1699]).length;
  assert.ok(rare > 1700 && rare < 2300, String(rare));
  for (const method of ['legacy_type_1', 'legacy_type_2', 'legacy_type_3']) { const n = spots({ ...v, frequency: 0.2, method }, [1], 5n, [-1700, -1700], [1699, 1699]).length; assert.ok(n > 1600 && n < 2400, `${method} ${n}`); }
  // None near those of the other set.
  const apart = spots({ ...v, salt: 1, zone: { set: 'x', chunks: 10 } }, [1], 0n, [-340, -340], [339, 339], v);
  assert.ok(apart.length < 400 && apart.every((p) => !all.some((o) => Math.abs(o.x - p.x) <= 10 && Math.abs(o.z - p.z) <= 10)));
  assert.deepEqual(spots({ ...v, separation: 34 }, [1], 0n, [-99, -99], [99, 99]), []);
  const s = read({ type: 'concentric_rings', distance: 32, spread: 3, count: 128, salt: 0 }), of = rings(s, 12345n);
  assert.equal(of.length, 128);
  assert.deepEqual([0, 1, 2, 3].map((r) => of.filter((p) => p.ring === r).length), [3, 6, 10, 15]);
  for (const p of of) { const [a, , b] = ringAt(s, p.ring!), far = Math.hypot(p.x, p.z); assert.ok(far > a - 1 && far < b + 1); }
});

test('all structures of the game are there in each version', () => {
  for (const v of ['1.20.5', '1.21.4', '26.4']) {
    const names = presetNames(game.structures, v);
    assert.ok(names.length > 30 && names.includes('village_plains'));
    for (const n of names) { const s = preset(game.structures, n, v)!; if (isJigsaw(s)) assert.ok(preset(game.pools, String(s.start_pool).replace('minecraft:', ''), v), n); }
    for (const n of presetNames(game.sets, v)) assert.ok(read(preset(game.sets, n, v)!.placement as Val).kind, n);
  }
});
