import test from 'node:test';
import assert from 'node:assert/strict';
import { bitsIn, clueOf, cluesOf, Finder, fitsAt, isOld, looksOf, placesIn, readArrows, SIDES, TURNING, turned, variantAt, VIEW, type Asked, type Cell, type Range } from '../src/world/seeds/turns.ts';
import { inflateSync } from 'node:zlib';
import * as fs from 'node:fs';
import { arrowPack, pngOf, promptOf } from '../src/world/seeds/arrowPack.ts';
import { ARROWS, pixelsOf, textureOf, WIDE } from '../src/world/seeds/arrows.ts';
import { Rng } from '../src/world/structure/random.ts';
import { at, cellsOf, tellShot, type Point } from '../src/world/seeds/shot.ts';

/** What the game itself does, written out. */
const seedAt = (x: number, y: number, z: number) => { const L = (n: bigint) => BigInt.asIntN(64, n), l = L(BigInt(Math.imul(x, 3129871)) ^ L(BigInt(z) * 116129781n) ^ BigInt(y)); return L(l * l * 42317861n + l * 11n) >> 16n; };

test('a block has the look that its place gives', () => {
  for (let i = 0; i < 400; i++) {
    const x = ((i * 7919321) % 60000000) - 30000000, y = (i % 384) - 64, z = ((i * 104729777) % 60000000) - 30000000;
    for (const total of [4, 16]) {
      assert.equal(variantAt(x, y, z, total, false), new Rng(seedAt(x, y, z)).int(total));
      const low = Number(BigInt.asIntN(32, new Rng(seedAt(x, y, z)).long()));
      assert.equal(variantAt(x, y, z, total, true), Math.abs(low) % total);
    }
  }
  assert.ok(isOld('1.21.1') && !isOld('1.21.2') && !isOld('26.4'));
});

test('from each side a block has the looks its variants give', () => {
  // The top of grass is turned to the right with each variant; its sides are all the same.
  assert.deepEqual(looksOf('minecraft:grass_block', 'up'), [0, 1, 2, 3].map((n) => ({ look: n, mask: 1 << n })));
  assert.deepEqual(looksOf('minecraft:grass_block', 'north'), []);
  assert.equal(looksOf('minecraft:dirt', 'down').length, 4);
  // Stone is mirrored or turned by half, and from the sides only mirrored.
  assert.deepEqual(looksOf('minecraft:stone', 'up'), [{ look: 0, mask: 1 }, { look: 2, mask: 4 }, { look: 4, mask: 2 }, { look: 6, mask: 8 }]);
  for (const side of ['north', 'south', 'west', 'east'] as const) assert.deepEqual(looksOf('minecraft:stone', side), [{ look: 0, mask: 5 }, { look: 4, mask: 10 }]);
  for (const id of TURNING) for (const side of SIDES) { const all = looksOf(id, side), sum = all.reduce((n, l) => n | l.mask, 0); assert.ok(!all.length || sum === (id === 'minecraft:netherrack' ? 65535 : 15), id); }
  // Netherrack that is not turned is upright, and one that is turned around x shows its south above.
  assert.ok(looksOf('minecraft:netherrack', 'up').find((l) => l.look === 0)!.mask & 1);
  for (const side of SIDES) assert.ok(looksOf('minecraft:netherrack', side).length >= 2 && looksOf('minecraft:netherrack', side).every((l) => l.look < 4), side);
  assert.equal(looksOf('minecraft:oak_log', 'up').length, 0);
});

/** What one sees of some ground at a place. */
const scene = (x: number, y: number, z: number, block: string, old: boolean, n = 5): Cell[] => Array.from({ length: n * n }, (_, i) => { const dx = i % n, dz = Math.floor(i / n), look = looksOf(block, 'up').find((l) => (l.mask >> variantAt(x + dx, y, z + dz, block === 'minecraft:netherrack' ? 16 : 4, old)) & 1)!.look; return { x: dx, y: 0, z: dz, block, side: 'up', look }; });
const all = (asked: Asked, parts: number) => Array.from({ length: parts }, (_, i) => i).flatMap((part) => { const f = new Finder(asked, part, parts), out = []; while (!f.over) out.push(...f.run(200)); return { out, done: f.done }; });

test('some blocks tell where they are', () => {
  const range: Range = { x: 100, z: -200, radius: 1500, low: 60, high: 64 };
  for (const old of [false, true]) for (const block of ['minecraft:grass_block', 'minecraft:stone', 'minecraft:netherrack']) {
    const cells = scene(-731, 63, 402, block, old), clues = cluesOf(cells)!, found = all({ clues: [clues], range, old }, 3);
    assert.ok(Math.abs(bitsIn(clues) - 50) < 14, String(bitsIn(clues)));
    assert.equal(found.reduce((n, f) => n + f.done, 0), placesIn(range));
    assert.deepEqual(found.flatMap((f) => f.out), [{ x: -731, y: 63, z: 402, way: 0 }], `${block} ${old}`);
  }
  // Fewer leave as many as chance does, and each fits.
  const few = cluesOf(scene(5, 62, 9, 'minecraft:grass_block', false, 3).slice(0, 6))!, small = { ...range, radius: 400 }, hits = all({ clues: [few], range: small, old: false }, 2).flatMap((f) => f.out), due = placesIn(small) / 4 ** 6;
  assert.ok(Math.abs(hits.length - due) < 5 * Math.sqrt(due) && hits.every((p) => fitsAt(few, p.x, p.y, p.z, false)) && hits.some((p) => p.x === 5 && p.y === 62 && p.z === 9), `${hits.length} ${due}`);
});

test('where north is need not be known', () => {
  const cells = scene(-31, 70, 77, 'minecraft:dirt', false, 4), range: Range = { x: 0, z: 0, radius: 300, low: 70, high: 70 };
  // Drawn with the east at the top: turning it once is the world again.
  const drawn = turned(cells, 3), ways = [0, 1, 2, 3].map((n) => cluesOf(turned(drawn, n))!), found = all({ clues: ways, range, old: false }, 2).flatMap((f) => f.out);
  assert.deepEqual(found, [{ x: -31, y: 70, z: 77, way: 1 }]);
  assert.deepEqual(turned(cells, 4), cells);
  // What a side shows stays when all of it is turned.
  for (const side of SIDES) for (const l of looksOf('minecraft:netherrack', side)) { const [c] = turned([{ x: 0, y: 0, z: 0, block: 'minecraft:netherrack', side, look: l.look }], 1); assert.ok(looksOf(c.block, c.side).some((k) => k.look === c.look), `${side} ${l.look}`); }
});

test('one block from two sides is asked for once', () => {
  const at = { x: 0, y: 0, z: 0, block: 'minecraft:stone' }, top = clueOf({ ...at, side: 'up', look: 0 })!, both = cluesOf([{ ...at, side: 'up', look: 0 }, { ...at, side: 'north', look: 0 }])!;
  assert.ok(both.length === 1 && both[0].mask === top.mask && bitsIn(both) === 2);
  assert.equal(cluesOf([{ ...at, side: 'up', look: 0 }, { ...at, side: 'north', look: 4 }]), undefined);
  for (const s of SIDES) { const { right, down, out } = VIEW[s], cross = [right[1] * down[2] - right[2] * down[1], right[2] * down[0] - right[0] * down[2], right[0] * down[1] - right[1] * down[0]]; assert.deepEqual(cross.map((v) => v + 0), out.map((v) => -v + 0), s); }
});

test('the resource pack has an arrow for all blocks that turn', () => {
  for (const id of TURNING) for (const side of SIDES) if (looksOf(id, side).length) assert.ok(ARROWS[textureOf(id, side)], `${id} ${side}`);
  // Those with mirror images are not the same the other way round, and all have another top and bottom.
  for (const [name, { flag }] of Object.entries(ARROWS)) {
    const p = pixelsOf(name), at = (x: number, y: number) => [...p.subarray((y * WIDE + x) * 4, (y * WIDE + x) * 4 + 4)].join();
    let sides = 0, ends = 0;
    for (let y = 0; y < WIDE; y++) for (let x = 0; x < WIDE; x++) { if (at(x, y) !== at(WIDE - 1 - x, y)) sides++; if (at(x, y) !== at(x, WIDE - 1 - y)) ends++; }
    assert.ok(!!sides === !!flag && ends > 100, name);
  }
  const mirrored = new Set(TURNING.filter((id) => SIDES.some((s) => looksOf(id, s).some((l) => l.look > 3))).flatMap((id) => SIDES.map((s) => textureOf(id, s))));
  assert.deepEqual([...mirrored].sort(), Object.keys(ARROWS).filter((k) => ARROWS[k].flag).sort());
  const png = pngOf(pixelsOf('stone'), WIDE, WIDE), data = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  assert.ok(png.readUInt32BE(16) === WIDE && data.length === (WIDE * 4 + 1) * WIDE && data.subarray(1, 1 + WIDE * 4).equals(Buffer.from(pixelsOf('stone').buffer, 0, WIDE * 4)));
  // What the list at the end says is where the files are.
  const versions = [['26.4', [129, 0], [104, 0], 0], ['1.21.4', [61, 0], [46, 0], 0]] as const, zip = arrowPack('1.21.4', versions as never), end = zip.length - 22, many = zip.readUInt16LE(end + 10), files: Record<string, Buffer> = {};
  for (let n = 0, at = zip.readUInt32LE(end + 16); n < many; n++) { const long = zip.readUInt16LE(at + 28), name = zip.toString('utf8', at + 46, at + 46 + long), from = zip.readUInt32LE(at + 42), size = zip.readUInt32LE(at + 24); assert.equal(zip.toString('utf8', from + 30, from + 30 + long), name); files[name] = zip.subarray(from + 30 + long, from + 30 + long + size); at += 46 + long; }
  assert.equal(JSON.parse(files['pack.mcmeta'].toString()).pack.pack_format, 46);
  assert.ok(files['assets/minecraft/textures/block/netherrack.png'].equals(pngOf(pixelsOf('netherrack'), WIDE, WIDE)) && Object.keys(files).length === Object.keys(ARROWS).length + 2);
});

test('arrows in a text are put down', () => {
  const cells = scene(-31, 70, 77, 'minecraft:grass_block', false, 4), signs = (all: Cell[], n: number) => Array.from({ length: n }, (_, z) => Array.from({ length: n }, (_, x) => { const c = all.find((k) => k.x === x && k.z === z); return c ? '↑→↓←'[c.look] : '?'; }).join('')).join('\n'), sorted = (all: Cell[]) => [...all].sort((a, b) => a.z - b.z || a.x - b.x);
  const text = (top: string, rows: string) => `Here it is ↑:\n\n\`\`\`\nCoordinate ResolvER\nblock: minecraft:grass_block\nside: up\ntop: ${top}\n${rows}\n\`\`\`\nThe blocks → are read.`;
  const north = readArrows(text('north', signs(cells, 4)))!;
  assert.ok(!north.lost && north.block === 'minecraft:grass_block' && north.side === 'up'); assert.deepEqual(sorted(north.cells), sorted(cells));
  // With another direction above, they are turned until north is above.
  const west = turned(cells, 1).map((c) => ({ ...c, x: c.x + 3 })), read = sorted(readArrows(text('west', signs(west, 4)))!.cells), [a] = read, [b] = sorted(cells);
  assert.deepEqual(read.map((c) => ({ ...c, x: c.x - a.x, z: c.z - a.z })), sorted(cells).map((c) => ({ ...c, x: c.x - b.x, z: c.z - b.z })));
  assert.equal(readArrows(text('unknown', signs(cells, 4)))!.lost, true);
  assert.equal(readArrows(text('north', '?↑ →?\n⬇️⬅️??'))!.cells.length, 4);
  assert.deepEqual(readArrows('block: stone\nside: up\ntop: north\n↑⇣→')!.cells.map((c) => c.look), [0, 6]);
  assert.deepEqual(readArrows('top: north\nbase: 1 1\n↑→\n?↓')!.cells[0], { x: 1, y: 0, z: 1, block: 'minecraft:grass_block', side: 'up', look: 2 });
  // Arrows alone, as they are copied out of an answer.
  const alone = readArrows('?????←?\n?????↑?\n↓←←↑←↑?\n↓←↓→←←↑\n?←←→→↑?\n???↑↑??', 'minecraft:netherrack')!;
  assert.ok(alone.lost && alone.block === 'minecraft:netherrack' && alone.cells.length === 22);
  assert.equal(readArrows('nothing here'), undefined);
  const prompt = promptOf(fs.readFileSync('data/world/arrow-prompt.txt', 'utf8'), { stone: 'AB$&=' });
  assert.ok(prompt.includes("TEXTURES = {\n    'stone': 'AB$&=',\n}") && !prompt.includes('{TEXTURES}'));
});

/** A picture of flat ground as a camera above it sees it, which looks to the north and somewhat to the right; `see` is where a place of the ground is in it. */
function ground(block: string, wide: number, high: number, yaw: number, pitch: number, light = 1) {
  const X = 812.4, Y = 70, Z = -345.7, eye = 1.62, f = high / 1.4, [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)], rgba = new Uint8ClampedArray(wide * high * 4).fill(255), looks = looksOf(block, 'up'), pixels = pixelsOf(textureOf(block, 'up')), noise = new Rng(5n);
  const lookAt = (x: number, z: number) => looks.find((l) => (l.mask >> variantAt(x, Y, z, 4, false)) & 1)!.look;
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
    const px = x + 0.5 - wide / 2, py = y + 0.5 - high / 2, down = py * cp + f * sp, on = f * cp - py * sp, k = eye / down, wx = X + (px * cy + on * sy) * k, wz = Z + (px * sy - on * cy) * k, i = (y * wide + x) * 4;
    if (down <= 0 || k * f > 40 * f) { rgba.set([120, 167, 255], i); continue; }
    const bx = Math.floor(wx), bz = Math.floor(wz), look = lookAt(bx, bz);
    let u = wx - bx - 0.5, v = wz - bz - 0.5;
    for (let n = look % 4; n; n--) [u, v] = [v, -u];
    if (look > 3) u = -u;
    const p = (Math.floor((v + 0.5) * WIDE) * WIDE + Math.floor((u + 0.5) * WIDE)) * 4;
    for (let c = 0; c < 3; c++) rgba[i + c] = pixels[p + c] * light * (block.endsWith('grass_block') ? [0.57, 0.74, 0.35][c] : 1) + noise.int(9) - 4;
  }
  const see = (x: number, z: number): Point => { const a = x - X, b = Z - z, on = a * sy + b * cy, far = on * cp + eye * sp; return [wide / 2 + ((a * cy - b * sy) / far) * f, high / 2 + ((eye * cp - on * sp) / far) * f]; };
  return { rgba, wide, high, lookAt, see, X, Y, Z };
}
test('the arrows in a screenshot are read, and tell where it was taken', () => {
  for (const [block, yaw, pitch, light] of [['minecraft:grass_block', 0.4, 0.75, 1], ['minecraft:stone', -0.3, 0.8, 0.5]] as const) {
    const g = ground(block, 960, 540, yaw, pitch, light), told = tellShot({ rgba: g.rgba, wide: g.wide, high: g.high, block: 'minecraft:grass_block', side: 'up', arrows: true })!;
    assert.ok(told, block);
    // Another block than the one that is chosen is seen by its color and its marks; which gray one it is does not matter.
    assert.deepEqual(looksOf(told.block, 'up'), looksOf(block, 'up'), told.block);
    assert.ok(told.cells.length > 20, `${block} ${told.cells.length}`);
    const cells = cellsOf(told, 'up', 0), clues = cluesOf(cells)!, first = at(told.lens, told.cells[0].column + 0.5, told.cells[0].row + 0.5), hits: string[] = [];
    for (let x = 780; x < 850; x++) for (let z = -390; z < -310; z++) for (let y = 65; y < 75; y++) if (fitsAt(clues, x, y, z, false)) hits.push([x, y, z].join(' '));
    assert.equal(hits.length, 1, block);
    const [x, y, z] = hits[0].split(' ').map(Number), [u, v] = g.see(x + cells[0].x + 0.5, z + cells[0].z + 0.5);
    assert.ok(y === g.Y && Math.hypot(u - first[0], v - first[1]) < 6, hits[0]);
  }
});
test('from the corners of a block, about where they are, the others are read; nothing out of a picture without blocks', () => {
  const g = ground('minecraft:sand', 960, 540, 0.2, 0.8), corners = [[813, -349], [814, -349], [814, -348], [813, -348]].map(([x, z], i): Point => { const [u, v] = g.see(x, z); return [u + [3, -4, 2, -3][i], v + [-2, 3, -3, 4][i]]; }), p = pixelsOf('sand'), texture = { size: WIDE, data: Array.from({ length: WIDE * WIDE }, (_, i) => p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114) };
  const told = tellShot({ ...g, block: 'minecraft:sand', side: 'up', arrows: false, texture, corners })!;
  assert.ok(told.cells.length > 20);
  for (const c of told.cells) assert.equal(c.look, g.lookAt(813 + c.column, -349 + c.row));
  const r = new Rng(1n), empty = new Uint8ClampedArray(480 * 270 * 4).map(() => r.int(256));
  assert.equal(tellShot({ rgba: empty, wide: 480, high: 270, block: 'minecraft:sand', side: 'up', arrows: true }), undefined);
  assert.equal(tellShot({ rgba: empty, wide: 480, high: 270, block: 'minecraft:sand', side: 'up', arrows: false }), undefined);
});
