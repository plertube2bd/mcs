/** The chunks of the game: what is here was told by the code of the game (26.4) itself. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';
import { copyPack, packFiles, readSave, savedGroup, savesIn } from '../src/world/real/save.ts';
import { decode, inflate, States, unpack } from '../src/world/real/chunk.ts';
import { Mesher, SIZE, TWIN, type RealSpec } from '../src/world/real/mesh.ts';
import { cornerOf, isMoved, shiftOf } from '../src/world/real/place.ts';
import { zoomOf } from '../src/world/real/host.ts';
import { LookMaker } from '../src/world/feature/looks.ts';
import { thingOf } from '../src/world/real/things.ts';
import { serverFor } from '../src/world/real/game.ts';
import { createHash } from 'node:crypto';
import { Order, stepAt } from '../src/world/real/order.ts';
import { Thrift } from '../src/world/chunks/thrift.ts';
import { clockOf, SKIES, timed } from '../src/world/chunks/sky.ts';
import { fileOf, PREVIEW, previewOf } from '../src/world/real/preview.ts';

test('plants stand where the game puts them in their block', () => {
  const at = [[103, -77], [-5, 12], [2000001, 31337]], told: Record<string, string[]> = {"minecraft:short_grass": ["-0.083333,-0.146667,-0.250000", "-0.083333,-0.173333,0.216667", "0.183333,-0.040000,-0.250000"], "minecraft:poppy": ["-0.083333,0.000000,-0.250000", "-0.083333,0.000000,0.216667", "0.183333,0.000000,-0.250000"], "minecraft:tall_grass": ["-0.083333,0.000000,-0.250000", "-0.083333,0.000000,0.216667", "0.183333,0.000000,-0.250000"], "minecraft:pointed_dripstone": ["-0.083333,0.000000,-0.125000", "-0.083333,0.000000,0.125000", "0.125000,0.000000,-0.125000"], "minecraft:sulfur_spike": ["-0.083333,0.000000,-0.125000", "-0.083333,0.000000,0.125000", "0.125000,0.000000,-0.125000"], "minecraft:small_dripleaf": ["-0.083333,-0.073333,-0.250000", "-0.083333,-0.086667,0.216667", "0.183333,-0.020000,-0.250000"]};
  for (const [id, all] of Object.entries(told)) all.forEach((t, i) => t.split(',').forEach((v, k) => assert.ok(Math.abs(shiftOf(id, at[i][0], at[i][1])[k] - Number(v)) < 1e-5, `${id} ${i} ${k}`)));
  assert.ok(!isMoved('minecraft:stone') && !isMoved('minecraft:dead_bush'));
});
test('beside a border the biome is that of the game', () => {
  const zoom = 293737985876514017n, told = [[-1015, 28, -8153, -254, 6, -2039], [313, 194, 4904, 78, 48, 1226], [-5566, 46, 9978, -1392, 11, 2494], [-8252, 109, 8473, -2063, 27, 2118], [-9683, 3, -4438, -2421, 0, -1110], [-8766, 32, 1262, -2192, 7, 315], [-1404, 29, -4624, -352, 7, -1156], [-9668, -50, 9099, -2418, -13, 2274], [-7326, -1, -4702, -1832, -1, -1176], [-9847, 177, 1302, -2463, 44, 325], [3205, 94, -1200, 801, 23, -301], [5006, 203, -6045, 1251, 50, -1512], [-7311, 60, 8075, -1828, 14, 2019], [-7166, 55, 6660, -1792, 13, 1665], [3477, 177, 1477, 869, 44, 369], [-9408, 60, -112, -2353, 15, -29], [4500, 197, 1452, 1125, 49, 363], [-7667, 116, 4055, -1917, 29, 1013], [-7464, 85, 3358, -1867, 21, 840], [8229, 44, 8884, 2057, 11, 2221], [-6400, 91, 5486, -1600, 22, 1371], [-1317, 238, -8004, -330, 59, -2001], [7908, 154, -135, 1977, 38, -34], [528, 199, 7716, 132, 49, 1929], [2615, -2, -478, 653, -1, -120], [4087, 132, 1731, 1021, 32, 432], [7001, 137, -2312, 1750, 34, -578], [-4438, -19, -5292, -1110, -5, -1323], [-5515, 209, -3621, -1379, 52, -906], [-5305, 199, -9190, -1326, 49, -2298], [4617, 66, 2374, 1154, 16, 593], [620, -7, 8825, 155, -2, 2206], [7101, -59, -4564, 1775, -15, -1142], [6650, 114, 3232, 1662, 28, 808], [6094, 115, -7506, 1523, 28, -1877], [-7376, 48, -5457, -1844, 12, -1365], [-7097, 187, 4967, -1775, 46, 1241], [-1820, 191, -4167, -456, 47, -1042], [6857, 106, 1377, 1714, 26, 344], [8745, 190, -2431, 2186, 47, -609]];
  for (const [x, y, z, a, b, c] of told) assert.deepEqual(cornerOf(zoom, x, y, z), [a, b, c]);
});

/** The binary form of NBT, for tests: numbers are ints, and bytes are arrays of them or of longs. */
type T = number | string | Uint8Array | { longs: bigint[] } | T[] | { [k: string]: T };
function nbt(v: T): Buffer {
  const text = (t: string) => { const b = Buffer.from(t), n = Buffer.alloc(2); n.writeUInt16BE(b.length); return Buffer.concat([n, b]); }, int = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
  const kind = (x: T): number => (typeof x === 'number' ? 3 : typeof x === 'string' ? 8 : x instanceof Uint8Array ? 7 : Array.isArray(x) ? 9 : 'longs' in x ? 12 : 10);
  const body = (x: T): Buffer => {
    if (typeof x === 'number') return int(x);
    if (typeof x === 'string') return text(x);
    if (x instanceof Uint8Array) return Buffer.concat([int(x.length), x]);
    if (Array.isArray(x)) return Buffer.concat([Buffer.of(x.length ? kind(x[0]) : 0), int(x.length), ...x.map(body)]);
    if ('longs' in x) { const all = x.longs as bigint[], b = Buffer.alloc(all.length * 8); all.forEach((l, i) => b.writeBigInt64BE(BigInt.asIntN(64, l), i * 8)); return Buffer.concat([int(all.length), b]); }
    return Buffer.concat([...Object.entries(x).map(([k, y]) => Buffer.concat([Buffer.of(kind(y)), text(k), body(y)])), Buffer.of(0)]);
  };
  return Buffer.concat([Buffer.of(10), text(''), body(v)]);
}
/** A chunk with one section, whose blocks are given by a function as numbers of the palette. */
function chunkOf(x: number, z: number, palette: T[], at: (x: number, y: number, z: number) => number): Buffer {
  const longs: bigint[] = [];
  for (let i = 0; i < 4096; i++) longs[i >> 4] = (longs[i >> 4] ?? 0n) | (BigInt(at(i & 15, i >> 8, (i >> 4) & 15)) << BigInt((i & 15) * 4));
  return nbt({ xPos: x, zPos: z, other: { deep: [1, 2] }, sections: [{ Y: 0, block_states: { palette, data: { longs } }, biomes: { palette: ['minecraft:plains'] }, SkyLight: new Uint8Array(2048).fill(0xff) }] });
}
test('a chunk is read as the game writes it, in each of its ways', async () => {
  const out = new Uint16Array(13);
  const long = Buffer.alloc(16); long.writeBigUInt64BE(Array.from({ length: 12 }, (_, i) => BigInt(i + 20) << BigInt(i * 5)).reduce((a, b) => a | b), 0); long.writeBigUInt64BE(9n, 8);
  unpack(long, 5, 13, out);
  assert.deepEqual([...out], [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 9]);
  // Names alone, with nothing before them, and with their properties, old and new.
  const palette: T[] = [{ '': 'minecraft:air' }, { '': 'minecraft:stone' }, { id: 'minecraft:tall_grass', properties: { half: 'upper' } }, { Name: 'minecraft:oak_log', Properties: { axis: 'x' } }], raw = chunkOf(3, -2, palette, (x, y) => (y === 0 ? 1 : y === 1 && x < 4 ? x : 0)), states = new States();
  const is = decode(await inflate(Buffer.concat([Buffer.of(2), deflateSync(raw)])), states), s = is.sections.get(0)!;
  assert.deepEqual([is.x, is.z, is.low, is.high, is.lit], [3, -2, 0, 0, 0]);
  assert.deepEqual([0, 256, 257, 258, 259].map((i) => states.names[s.ids![i]]), ['minecraft:stone', 'minecraft:air', 'minecraft:stone', 'minecraft:tall_grass[half=upper]', 'minecraft:oak_log[axis=x]']);
  assert.equal(states.names[decode(nbt({ xPos: 0, zPos: 0, sections: [{ Y: 1, block_states: { palette: ['minecraft:dirt'] } }] }), states).sections.get(1)!.one], 'minecraft:dirt');
});
const CUBE = [[0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], [0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1], [1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0], [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1], [0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1], [1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0]], UV = [0, 0, 0, 1, 1, 1, 1, 0], cube = (n: number, whole = true) => [{ w: 1, q: CUBE.map((p, cull) => ({ p, uv: UV, n, whole, cull })) }];
test('only what can be seen of a chunk is drawn, with the light of the game', () => {
  const states = new States(), palette = [{ '': 'minecraft:air' }, { '': 'minecraft:stone' }, { '': 'minecraft:poppy' }, { '': 'minecraft:water' }], spec: RealSpec = { zoom: '1', tints: {}, bottom: 0, top: 16, old: false, sky: true };
  const flat = (x: number, y: number, z: number): number => (y < 4 ? 1 : y === 4 && x === 5 && z === 5 ? 2 : 0), of = (at: typeof flat) => { const nine = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) nine.push(decode(chunkOf(a, b, palette, at), states)); return nine; }, m = new Mesher(states);
  const nine = of(flat);
  m.set(spec);
  assert.deepEqual(m.lacks(nine[4]).sort(), ['minecraft:poppy', 'minecraft:stone']);
  m.learn({ 'minecraft:stone': cube(7), 'minecraft:water': [], 'minecraft:poppy': [{ w: 1, q: [{ p: [0, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1], uv: UV, n: 3, whole: false, flat: true }] }] }, { water: [8, 9], lava: [1, 2] });
  assert.deepEqual(m.lacks(nine[4]), []);
  const faces = (b: Uint8Array) => b.length / SIZE / 4, is = m.mesh(nine);
  assert.deepEqual([faces(is.main), faces(is.fine), faces(is.deep), faces(is.water)], [256, 1, 0, 0]);
  // All of it is in the full light of the sky, and the flower is moved from its middle as in the game.
  assert.ok(is.main[12] === 255 && is.fine[12] === 255 && is.main[16] === 60 && is.main[17] === 0);
  const x = new Uint16Array(is.fine.buffer, 0, 3)[0] / 1024 - 8;
  assert.ok(Math.abs(x - 5 - shiftOf('minecraft:poppy', 5, 5)[0]) < 0.002);
  // Cut at a height there is the ground at that height, and nothing above it.
  m.set({ ...spec, cut: 1 });
  const cut = m.mesh(nine);
  assert.ok(faces(cut.main) + faces(cut.deep) === 256 && faces(cut.fine) === 0 && cut.high === 2);
  // Water has a surface below the edge of its block, and none within itself or at ground beside it.
  m.set(spec);
  const wet = m.mesh(of((_, y) => (y < 2 ? 1 : y < 4 ? 3 : 0)));
  assert.deepEqual([faces(wet.main), faces(wet.water)], [256, 256]);
  assert.ok(new Uint16Array(wet.water.buffer, 0, 3)[1] / 32 - 8 < 4 && new Uint16Array(wet.water.buffer, 0, 3)[1] / 32 - 8 > 3.8);
});
test('what has no thickness keeps its height above the ground, and has a face for each side', () => {
  const up = [0, 1 / 64, 0, 0, 1 / 64, 1, 1, 1 / 64, 1, 1, 1 / 64, 0], down = [0, 1 / 64, 1, 0, 1 / 64, 0, 1, 1 / 64, 0, 1, 1 / 64, 1], states = new States(), palette = ['minecraft:air', 'minecraft:stone', 'minecraft:leaf_litter'], m = new Mesher(states), nine = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) nine.push(decode(chunkOf(a, b, palette, (x, y, z) => (y < 4 ? 1 : y === 4 && x === 5 && z === 5 ? 2 : 0)), states));
  m.set({ zoom: '1', tints: {}, bottom: 0, top: 16, old: false, sky: true });
  m.learn({ 'minecraft:stone': cube(7), 'minecraft:leaf_litter': [{ w: 1, q: [{ p: up, uv: UV, n: 3, whole: false }, { p: down, uv: UV, n: 3, whole: false }] }] }, { water: [8, 9], lava: [1, 2] });
  const { fine } = m.mesh(nine), high = new Uint16Array(fine.buffer, 0, 3)[1] / 32 + fine[19] / 8192 - 8;
  assert.ok(Math.abs(high - 4 - 1 / 64) < 0.0005, String(high));
  // Both are marked: only that which looks to one is drawn.
  assert.deepEqual([fine.length / SIZE / 4, fine[18], fine[SIZE * 4 + 18]], [2, TWIN, TWIN]);
});
test('blocks have all their looks, and a large texture is shown in parts', async () => {
  const files: Record<string, unknown> = {
    'assets/minecraft/blockstates/dirt.json': { variants: { '': [{ model: 'block/dirt' }, { model: 'block/dirt', y: 90, weight: 3 }] } }, 'assets/minecraft/models/block/dirt.json': { textures: { all: 'block/dirt' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], shade_direction_override: 'up', faces: { up: { texture: '#all', uv: [8, 0, 12, 4] } } }] },
    'assets/minecraft/blockstates/chest.json': { variants: { '': { model: 'block/chest' } } }, 'assets/minecraft/models/block/chest.json': {},
  }, m = new LookMaker({ json: async (p) => files[p], texture: async (p) => ({ uri: p, w: 64, h: 64 }) }), is = await m.variants([{ id: 'minecraft:dirt' }, { id: 'minecraft:chest', p: { facing: 'north', type: 'single' } }], new Set(['assets/minecraft/textures/block/dirt.png']));
  const dirt = is.blocks['minecraft:dirt'];
  assert.ok(dirt.length === 2 && dirt[1].w === 3 && dirt[0].q[0].flat && dirt[0].q[0].tex === 'assets/minecraft/textures/block/dirt.png#32,0,16,16');
  assert.ok(!('assets/minecraft/textures/block/dirt.png' in is.textures) && 'assets/minecraft/textures/entity/chest/normal.png' in is.textures);
  assert.equal(is.blocks['minecraft:chest[facing=north,type=single]'][0].q.length, 18);
  // The lock of a chest is where it faces.
  const north = thingOf({ id: 'minecraft:chest', p: { facing: 'north' } }), south = thingOf({ id: 'minecraft:chest', p: { facing: 'south' } }), least = (q: typeof north) => Math.min(...q.flatMap((x) => x.p.filter((_, i) => i % 3 === 2)));
  assert.ok(least(north) < 0.001 && least(south) > 0.06);
});
test('the borders of biomes have the number that the game makes of the seed', () => { assert.equal(zoomOf('12345'), '293737985876514017'); assert.equal(zoomOf('-987654321012345'), '-8303439916239187181'); });
test('a world that was played is read with its seed, its packs and the one who plays it, and never written', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'saves-')), put = (f: string, b: Buffer | string) => { const to = path.join(root, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, b); };
  try {
    put('New/level.dat', gzipSync(nbt({ Data: { LevelName: 'Mine', Version: { Name: '26.4.1' }, DataPacks: { Enabled: ['vanilla', 'file/own', 'file/gone', 'file/../x'] } } })));
    put('New/data/minecraft/world_gen_settings.dat', gzipSync(nbt({ data: { seed: 77, generate_structures: 0, dimensions: { 'minecraft:overworld': { type: 'minecraft:overworld', generator: { type: 'minecraft:flat', settings: { lakes: 0, features: 1, layers: [{ height: 1, block: 'minecraft:stone' }] } } } } } })));
    put('New/datapacks/own/pack.mcmeta', '{}'); put('New/datapacks/own/data/a/dimension/x.json', '{}'); put('New/datapacks/own/data/a/function/f.mcfunction', 'say'); put('New/datapacks/own/data/minecraft/tags/function/load.json', '{}');
    put('New/players/data/a.dat', gzipSync(nbt({ Dimension: 'a:x', Pos: [1, 70, -3], Rotation: [90, 10] })));
    // A region file with a finished chunk and one that is not.
    const pack = (raw: Buffer) => { const z = deflateSync(raw), b = Buffer.alloc(4096); b.writeUInt32BE(z.length + 1); b[4] = 2; z.copy(b, 5); return b; }, chunk = (x: number, status: string) => pack(nbt({ xPos: x, zPos: 0, Status: status, sections: [] })), head = Buffer.alloc(8192);
    head.writeUInt32BE((2 << 8) | 1, 0); head.writeUInt32BE((3 << 8) | 1, 4); head.writeUInt32BE(500, 4096); head.writeUInt32BE(600, 4100);
    put('New/dimensions/a/x/region/r.0.0.mca', Buffer.concat([head, chunk(0, 'minecraft:full'), chunk(1, 'minecraft:features')]));
    put('Old/level.dat', gzipSync(nbt({ Data: { LevelName: 'Old', LastPlayed: 5, WorldGenSettings: { seed: -9 }, SpawnX: 4, SpawnY: 65, SpawnZ: 8 } })));
    put('None/x.txt', '');
    const s = (await readSave(path.join(root, 'New')))!, old = (await readSave(path.join(root, 'Old')))!;
    assert.deepEqual((await savesIn(root)).map((x) => x.name), ['Old', 'Mine']);
    assert.deepEqual([s.name, s.version, s.seed, s.structures, s.packs.map((p) => p.name)], ['Mine', '26.4.1', '77', false, ['0-own']]);
    assert.deepEqual(s.place, { dimension: 'a:x', x: 1, y: 70, z: -3, yaw: 90, pitch: 10 });
    assert.deepEqual(s.dimensions['minecraft:overworld'], { type: 'minecraft:overworld', generator: { type: 'minecraft:flat', settings: { lakes: false, features: true, layers: [{ height: 1, block: 'minecraft:stone' }] } } });
    assert.deepEqual([old.seed, old.structures, old.place?.x], ['-9', true, 4.5]);
    assert.equal(await readSave(path.join(root, 'None')), undefined);
    // Functions are left out, so that they do not run in what is made.
    assert.deepEqual((await packFiles(s.packs[0].from)).names.sort(), ['data/a/dimension/x.json', 'pack.mcmeta']);
    // A file that was just made has nothing in it yet: the game would make no world because of it.
    put('New/datapacks/own/data/a/worldgen/world_preset/new.json', ' \n');
    await copyPack(s.packs[0].from, path.join(root, 'copy'));
    assert.deepEqual([fs.existsSync(path.join(root, 'copy/data/a/dimension/x.json')), fs.existsSync(path.join(root, 'copy/data/a/worldgen/world_preset/new.json'))], [true, false]);
    const all = await savedGroup(s.folder, 'a:x', [0, 0]);
    assert.deepEqual(all.map((c) => [c.x, c.z, c.at]), [[0, 0, 500]]);
    assert.deepEqual(await savedGroup(s.folder, 'a:x', [0, 0], new Map([['0 0', 500]])), []);
    assert.deepEqual(await savedGroup(s.folder, 'a:x', [5, 5]), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('what an editor shows is given to the game as files of a pack', () => {
  assert.deepEqual([fileOf('dimension', 'a:b/c'), fileOf('worldgen/biome', 'x')], ['data/a/dimension/b/c.json', 'data/minecraft/worldgen/biome/x.json']);
  const type = { min_y: -64, height: 384, logical_height: 384, has_skylight: true }, p = previewOf(type, { bottom: -60, top: 100 }, 'a:s', { type: 'minecraft:fixed', biome: 'a:b' });
  assert.deepEqual(p.types[PREVIEW], { min_y: -64, height: 176, logical_height: 176, has_skylight: true });
  assert.deepEqual(JSON.parse(p.files['data/editer/dimension/preview.json']).generator, { type: 'minecraft:noise', settings: 'a:s', biome_source: { type: 'minecraft:fixed', biome: 'a:b' } });
  assert.equal(type.min_y, -64);
});
test('the server is loaded in another way when one does not answer, and only as Mojang has it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-')), bytes = Buffer.from('the server'), release = { server: { url: 'https://piston-data.mojang.com/x', sha1: createHash('sha1').update(bytes).digest('hex'), size: 10 }, java: { component: '', major: 1 } }, stop = new AbortController().signal, parts: number[] = [];
  try {
    const good = async (_: string, to: string, __: number, told: (n: number) => void) => { told(0.5); fs.writeFileSync(to, bytes); }, wrong = async (_: string, to: string) => { fs.writeFileSync(to, 'another'); }, none = async () => { throw new Error('no answer'); };
    await assert.rejects(serverFor(dir, release, () => undefined, stop, [none, wrong]), /sha1/);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(await serverFor(dir, release, (n) => parts.push(n), stop, [none, good]), path.join(dir, 'server.jar'));
    // It is told from the start that it is being loaded.
    assert.deepEqual(parts, [0, 0, 0.5]);
    assert.equal(await serverFor(dir, release, () => assert.fail(), stop, [none]), path.join(dir, 'server.jar'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a slow computer draws fewer pixels until it keeps up, and more again when it can', () => {
  const t = new Thrift(); let now = 0; const run = (each: number, many: number) => { for (let i = 0; i < many; i++) t.frame((now += each)); return t.part; };
  assert.equal(run(16, 100), 1);
  assert.ok(run(50, 12) < 1 && run(50, 100) === 0.5);
  // In between it stays, so that it does not go to and fro; and a pause tells nothing.
  assert.equal(run(24, 200), 0.5);
  assert.equal(run(1000, 50), 0.5);
  assert.equal(run(16, 500), 1);
});
test('the sky and its light follow the time of the day', () => {
  const at = (t: number) => timed(SKIES.day, t), sum = (c: readonly number[] = []) => c.reduce((a, b) => a + b, 0);
  assert.deepEqual([at(6000).over.map((v) => +v.toFixed(3)), at(6000).light!.map((v) => +v.toFixed(3))], [[0.44, 0.62, 0.98], [1, 1, 1]]);
  assert.ok(sum(at(18000).light) < 0.8 && sum(at(18000).over) < 0.05 && at(18000).light![2] > at(18000).light![0]);
  // At sunset the horizon is red.
  assert.ok(at(12800).mist[0] > at(12800).mist[2] && at(9000).mist[2] >= at(9000).mist[0]);
  assert.deepEqual([0, 6000, 18000, 23999].map(clockOf), ['06:00', '12:00', '00:00', '05:59']);
});
test('what one can see through is drawn from the farthest to the nearest', () => {
  // Three faces above each other, the middle one seen from above only, the last from below only.
  const data = new Uint8Array(3 * 4 * SIZE), v = new DataView(data.buffer), put = (n: number, y: number, side: number) => { [[0, 0], [0, 1], [1, 1], [1, 0]].forEach(([x, z], c) => { const o = (n * 4 + c) * SIZE; v.setUint16(o, (x + 8) * 1024, true); v.setUint16(o + 2, (y + 8) * 32, true); v.setUint16(o + 4, (z + 8) * 1024, true); data[o + 18] = side; }); };
  put(0, 10, 0); put(1, 5, 1); put(2, 7, 2);
  const o = new Order(data), faces = (y: number) => { const all = o.from(0.5, y, 0.5); return Array.from({ length: all.length / 6 }, (_, i) => all[i * 6] / 4); };
  assert.deepEqual([faces(20), faces(6.2), faces(0)], [[1, 0], [0, 1, 2], [0, 2]]);
  assert.deepEqual([stepAt(0), stepAt(160), stepAt(999)], [1, 10, 16]);
});
