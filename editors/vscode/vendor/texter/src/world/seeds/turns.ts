/**
 * Blocks such as grass and netherrack are turned by their place alone: the game chooses one of their looks with random numbers that the
 * coordinates give. So how some of them lie beside each other tells where they are. Nothing of the page here.
 */
import { compareVersions, short } from '../../item/core/data.ts';
import { s, u } from './gate.ts';

type V = readonly [x: number, y: number, z: number];
export const SIDES = ['up', 'down', 'north', 'south', 'west', 'east'] as const;
export type Side = (typeof SIDES)[number];
/** Of each side, from outside: where the right and the bottom of what one sees are, and what is behind the eyes. The top of the first two is north. */
export const VIEW: Record<Side, { right: V; down: V; out: V }> = {
  up: { right: [1, 0, 0], down: [0, 0, 1], out: [0, 1, 0] }, down: { right: [-1, 0, 0], down: [0, 0, 1], out: [0, -1, 0] }, north: { right: [-1, 0, 0], down: [0, -1, 0], out: [0, 0, -1] },
  south: { right: [1, 0, 0], down: [0, -1, 0], out: [0, 0, 1] }, west: { right: [0, 0, 1], down: [0, -1, 0], out: [-1, 0, 0] }, east: { right: [0, 0, -1], down: [0, -1, 0], out: [1, 0, 0] },
};
/** Where the right and the bottom of a texture are on each side of a block that is not turned. */
const TEXTURE: Record<Side, { u: V; v: V }> = { ...Object.fromEntries(SIDES.map((k) => [k, { u: VIEW[k].right, v: VIEW[k].down }])) as Record<Side, { u: V; v: V }>, down: { u: [1, 0, 0], v: [0, 0, -1] } };
interface Variant { mirrored?: boolean; x: number; y: number }
const FOUR = [0, 90, 180, 270], Y4: Variant[] = FOUR.map((y) => ({ x: 0, y })), MIRRORED: Variant[] = [0, 180].flatMap((y) => [{ x: 0, y }, { mirrored: true, x: 0, y }]), ALL: Variant[] = FOUR.flatMap((y) => FOUR.map((x) => ({ x, y })));
const COLORS = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
/** The blocks that have several looks, in the order in which the game has these. */
const BLOCKS = new Map<string, Variant[]>([...['grass_block', 'dirt', 'sand', 'red_sand', 'podzol', 'mycelium', 'rooted_dirt', 'dirt_path'].map((id) => [id, Y4] as const), ['netherrack', ALL], ...['stone', 'deepslate', 'bedrock', 'sculk'].map((id) => [id, MIRRORED] as const), ...COLORS.map((c) => [`${c}_concrete_powder`, Y4] as const)]);
export const TURNING = [...BLOCKS.keys()].map((id) => 'minecraft:' + id);

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The other way round than a block is turned: first by y, then by x. */
function back(v: V, { x, y }: Variant): V {
  let [a, b, c] = v;
  for (let n = 0; n < y; n += 90) [a, c] = [c, -a];
  for (let n = 0; n < x; n += 90) [b, c] = [-c, b];
  return [a + 0, b + 0, c + 0];
}
/** How a texture is seen: `turn` quarters to the right, of its mirror image from 4 on. */
function seen(variant: Variant, side: Side): number {
  const { right, down, out } = VIEW[side], n = back(out, variant), face = SIDES.find((k) => dot(VIEW[k].out, n) === 1)!, r = back(right, variant), d = back(down, variant), { u: tu, v: tv } = TEXTURE[face];
  const on = (t: V): [number, number] => [dot(t, r), dot(t, d)], [ux, uy] = on(tu), [vx, vy] = on(tv), turn = [[0, 1], [-1, 0], [0, -1], [1, 0]].findIndex(([a, b]) => a === vx && b === vy), straight = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn];
  return turn + ((straight[0] === ux && straight[1] === uy) === !variant.mirrored ? 0 : 4);
}
/** The looks a block may have on a side, each with the variants that look so; none when all look the same. */
export function looksOf(block: string, side: Side): { look: number; mask: number }[] {
  const all = BLOCKS.get(short(block)) ?? [], by = new Map<number, number>();
  all.forEach((v, i) => { const l = seen(v, side); by.set(l, (by.get(l) ?? 0) | (1 << i)); });
  return by.size > 1 ? [...by].sort(([a], [b]) => a - b).map(([look, mask]) => ({ look, mask })) : [];
}
/** A block beside the first one, and how it looks from a side. */
export interface Cell { x: number; y: number; z: number; block: string; side: Side; look: number }
/** What a cell asks for: some of the variants of the block at a place. */
export interface Clue { x: number; y: number; z: number; mask: number; total: number }
export function clueOf(c: Cell): Clue | undefined { const is = looksOf(c.block, c.side).find((l) => l.look === c.look); return is && { x: c.x, y: c.y, z: c.z, mask: is.mask, total: BLOCKS.get(short(c.block))!.length }; }
const many = (n: number) => { let k = 0; for (; n; n &= n - 1) k++; return k; };
/** The same block seen from two sides is asked for once; nothing when it cannot be as it is asked for. */
export function cluesOf(cells: readonly Cell[]): Clue[] | undefined {
  const by = new Map<string, Clue>();
  for (const c of cells) { const is = clueOf(c), key = `${c.x} ${c.y} ${c.z}`, was = by.get(key); if (!is) continue; if (was && was.total !== is.total) return undefined; by.set(key, was ? { ...was, mask: was.mask & is.mask } : is); }
  const out = [...by.values()];
  return out.some((c) => !c.mask) ? undefined : out.sort((a, b) => many(a.mask) / a.total - many(b.mask) / b.total);
}
/** How many bits the clues tell of where they are. */
export const bitsIn = (clues: readonly Clue[]) => clues.reduce((n, c) => n + Math.log2(c.total / many(c.mask)), 0);
const ROUND: Partial<Record<Side, Side>> = { north: 'east', east: 'south', south: 'west', west: 'north' };
/** The cells as they are when the top of what was drawn is east, south or west and not north. */
export function turned(cells: readonly Cell[], by: number): Cell[] {
  let out = [...cells];
  for (let n = 0; n < by; n++) out = out.map((c) => ({ ...c, x: -c.z + 0, z: c.x, side: ROUND[c.side] ?? c.side, look: c.side === 'up' ? ((c.look + 1) % 4) + (c.look & 4) : c.side === 'down' ? ((c.look + 3) % 4) + (c.look & 4) : c.look }));
  return out;
}

const SIGNS = '↑→↓←⇡⇢⇣⇠', TOPS = ['north', 'east', 'south', 'west'];
/** The arrows in a text, such as the answer of an AI: rows of them, with `block`, `side` and `top` above; `top` is where the upper edge points, and `base` the column and row of the block that the places are told from. Arrows alone are of the block that is chosen. */
export function readArrows(text: string, usual = 'minecraft:grass_block', from: Side = 'up'): { cells: Cell[]; block: string; side: Side; lost: boolean } | undefined {
  const plain = text.replace(/\ufe0f/g, '').replace(/[⬆➡⬇⬅]/g, (c) => SIGNS['⬆➡⬇⬅'.indexOf(c)]), said = (k: string) => new RegExp(`^\\W*${k}\\W+([\\w:]+)`, 'im').exec(plain)?.[1].toLowerCase();
  let rows: string[] = [], best: string[] = [];
  const many = (r: string[]) => r.join('').replace(/\?/g, '').length;
  for (const line of [...plain.split('\n'), '-']) { const r = line.replace(/[\s|`,.]/g, ''); if (r && [...r].every((c) => c === '?' || SIGNS.includes(c))) rows.push(r); else { if (many(rows) > many(best)) best = rows; rows = []; } }
  const block = 'minecraft:' + short(said('block') ?? usual).replace(/^minecraft:/, ''), side = SIDES.find((k) => k === said('side')) ?? from, way = side === 'up' || side === 'down' ? TOPS.indexOf(said('top') ?? '') : 0, { right, down } = VIEW[side], looks = looksOf(block, side);
  const cells = best.flatMap((r, y) => [...r].flatMap((c, x): Cell[] => { const look = SIGNS.indexOf(c); return looks.some((l) => l.look === look) ? [{ x: right[0] * x + down[0] * y + 0, y: right[1] * x + down[1] * y + 0, z: right[2] * x + down[2] * y + 0, block, side, look }] : []; }));
  const base = /^\W*base\W+(\d+) (\d+)/im.exec(plain), first = base && cells.findIndex((c) => dot([c.x, c.y, c.z], right) === Number(base[1]) && dot([c.x, c.y, c.z], down) === Number(base[2]));
  if (first && first > 0) cells.unshift(...cells.splice(first, 1));
  return cells.length ? { cells: turned(cells, Math.max(0, way)), block, side, lost: way < 0 } : undefined;
}

/** Before 1.21.2 the game read its random numbers in another way. */
export const isOld = (version: string) => compareVersions(version, '1.21.2') < 0;
const M = 0x5deece66dn, L = (n: bigint) => BigInt.asIntN(64, n);
/** Which of its looks a block has at a place. */
export function variantAt(x: number, y: number, z: number, total: number, old: boolean): number {
  const a = L(BigInt(Math.imul(x, 3129871)) ^ (BigInt(z) * 116129781n) ^ BigInt(y)), l = L(L(a * a) * 42317861n + a * 11n) >> 16n, one = BigInt.asUintN(48, (l ^ M) * M + 11n);
  if (!old) return Number((BigInt(total) * (one >> 17n)) >> 31n);
  const two = Number(BigInt.asIntN(32, BigInt.asUintN(48, one * M + 11n) >> 16n));
  return (Math.abs(two) % total) + 0;
}
export const fitsAt = (clues: readonly Clue[], x: number, y: number, z: number, old: boolean) => clues.every((c) => (c.mask >> variantAt(x + c.x, y + c.y, z + c.z, c.total, old)) & 1);

// ---- through all places ------------------------------------------------------------------------------------

const I32 = 0x7f, I64 = 0x7e, VOID = 0x40, END = 0x0b, ROOM = 8192;
/** `scan(x, y, z, count)`: which of so many places from z on have all these clues, which are written into it; it stops when there is no more room. */
function moduleOf(clues: readonly Clue[], old: boolean): Uint8Array {
  const get = (n: number) => [0x20, ...u(n)], set = (n: number) => [0x21, ...u(n)], tee = (n: number) => [0x22, ...u(n)], i = (n: number) => [0x41, ...s(BigInt(n))], l = (n: bigint) => [0x42, ...s(L(n))], HITS = [0x23, 0], setHits = [0x24, 0];
  const add = 0x6a, and = 0x71, addL = 0x7c, mulL = 0x7e, xorL = 0x85, shlL = 0x86, sarL = 0x87, shrL = 0x88, wrap = 0xa7, wide = 0xac, step = [...l(M), mulL, ...l(11n), addL], K = 116129781n;
  // 0 x, 1 y, 2 z, 3 count; 4 how many are done, 5 which look; 6 what z gives, 7 the number of the place, from 8 on what x and y give for each clue.
  const row = clues.flatMap((c, n) => [...get(0), ...i(c.x), add, ...i(3129871), 0x6c, wide, ...get(1), ...i(c.y), add, wide, xorL, ...set(8 + n)]);
  // Out of the inner block with the first that does not fit.
  const fits = clues.flatMap((c, n) => [
    ...get(6), ...(c.z ? [...l(BigInt(c.z) * K), addL] : []), ...get(8 + n), xorL, ...tee(7), ...get(7), ...l(42317861n), mulL, ...l(11n), addL, mulL, ...l(16n), sarL, ...l(M), xorL, ...step,
    ...(old ? [...step, ...l(16n), shlL, ...l(32n), shrL, wrap, ...tee(5), ...get(5), ...i(31), 0x75, 0x73, ...get(5), ...i(31), 0x75, 0x6b, ...i(c.total - 1), and, ...set(5)] : [...l(16n), shlL, ...l(BigInt(64 - Math.round(Math.log2(c.total)))), shrL, wrap, ...set(5)]),
    ...i(c.mask), ...get(5), 0x76, ...i(1), and, 0x45, 0x0d, 0,
  ]);
  const scan = [
    ...i(0), ...setHits, ...row, ...get(2), wide, ...l(K), mulL, ...set(6), 0x02, VOID, 0x03, VOID, ...get(4), ...get(3), 0x4f, 0x0d, 1,
    0x02, VOID, ...fits, ...HITS, ...i(4), 0x6c, ...get(2), ...get(4), add, 0x36, 2, 0, ...HITS, ...i(1), add, ...setHits, END,
    ...get(6), ...l(K), addL, ...set(6), ...get(4), ...i(1), add, ...set(4), ...HITS, ...i(ROOM), 0x4f, 0x0d, 1, 0x0c, 0, END, END, ...get(4),
  ];
  const text = (t: string) => [t.length, ...[...t].map((c) => c.charCodeAt(0))], section = (id: number, body: number[]) => [id, ...u(body.length), ...body], list = (all: number[][]) => [...u(all.length), ...all.flat()], type = (of: number[], to: number[]) => [0x60, of.length, ...of, to.length, ...to], body = (locals: number[][], code: number[]) => { const all = [...list(locals), ...code, END]; return [...u(all.length), ...all]; };
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...section(1, list([type([I32, I32, I32, I32], [I32])])), ...section(3, [1, 0]), ...section(5, [1, 0, 1]), ...section(6, list([[I32, 1, ...i(0), END]])),
    ...section(7, list([[...text('memory'), 2, 0], [...text('hits'), 3, 0], [...text('scan'), 0, 0]])), ...section(10, list([body([[2, I32], [2 + clues.length, I64].flatMap((v, k) => (k ? [v] : u(v)))], scan)]))]);
}
/** Where it is looked: so far around a place, and between two heights. */
export interface Range { x: number; z: number; radius: number; low: number; high: number }
export const EDGE = 30_000_000;
export interface Asked { /** For each way the north may be. */ clues: Clue[][]; range: Range; old: boolean }
export interface Hit { x: number; y: number; z: number; way: number }
const inside = (r: Range) => ({ x0: Math.max(-EDGE, r.x - r.radius), x1: Math.min(EDGE, r.x + r.radius), z0: Math.max(-EDGE, r.z - r.radius), z1: Math.min(EDGE, r.z + r.radius) });
export function placesIn(r: Range): number { const { x0, x1, z0, z1 } = inside(r); return Math.max(0, x1 - x0 + 1) * Math.max(0, z1 - z0 + 1) * Math.max(0, r.high - r.low + 1); }
/** One of `parts` that go through all places together, from the middle on. */
export class Finder {
  /** For each way the north may be. */
  private readonly ways: { scan(x: number, y: number, z: number, count: number): number; hits: WebAssembly.Global; memory: WebAssembly.Memory }[];
  private row: number;
  private y: number;
  private way = 0;
  private at = 0;
  done = 0;
  constructor(private readonly asked: Asked, part: number, private readonly parts: number) {
    this.ways = asked.clues.map((c) => new WebAssembly.Instance(new WebAssembly.Module(moduleOf(c, asked.old) as BufferSource)).exports as unknown as Finder['ways'][number]);
    this.row = part; this.y = asked.range.low;
  }
  /** The rows beside the middle come first, one on each side in turn. */
  private get x(): number { const n = this.row; return this.asked.range.x + (n & 1 ? (n + 1) / 2 : -n / 2); }
  get over(): boolean { return this.row > 2 * this.asked.range.radius; }
  run(ms: number): Hit[] {
    const until = performance.now() + ms, out: Hit[] = [], { clues, range } = this.asked, { x0, x1, z0, z1 } = inside(range), long = z1 - z0 + 1;
    while (!this.over && performance.now() < until) {
      const x = this.x;
      if (x >= x0 && x <= x1 && long > 0) {
        const { scan, hits, memory } = this.ways[this.way], went = scan(x, this.y, z0 + this.at, Math.min(long - this.at, 1 << 23)), n = hits.value as number, places = n ? new Int32Array(memory.buffer) : undefined;
        for (let i = 0; i < n; i++) out.push({ x, y: this.y, z: places![i], way: this.way });
        this.at += went; this.done += went;
        if (this.at < long) continue;
        this.at = 0;
        if (clues.length > 1) { this.way = (this.way + 1) % clues.length; if (this.way) continue; }
        if (++this.y <= range.high) continue;
      }
      this.y = range.low; this.row += this.parts;
    }
    return out;
  }
}
