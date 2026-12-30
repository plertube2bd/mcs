/**
 * Reads out of a screenshot how the blocks of a flat side are turned. With the resource pack one block is found by its arrow; with the textures of
 * the game one says where the corners of one are. From there on the blocks beside it are held against their texture. Nothing of the page here.
 */
import { ARROWS, pixelsOf, textureOf, WIDE } from './arrows.ts';
import { looksOf, TURNING, turned, VIEW, type Cell, type Side } from './turns.ts';

export type Point = readonly [x: number, y: number];
/** A picture in shades of gray. */
export interface Gray { wide: number; high: number; data: Uint8Array | Uint8ClampedArray }
/** A texture in shades of gray, `size` pixels wide and high. */
export interface Texture { size: number; data: ArrayLike<number> }
/** Nine numbers that take a place among the blocks, in columns and rows, to one in the picture. */
type Lens = readonly number[];
/** `fit`: from -1 to 1, how well the texture fits, and `lead`: how much better than turned in any other way. */
export interface Read { column: number; row: number; look: number; fit: number; lead: number }
export interface Shot { /** The first block, whose corners are those that were found or given. */ corners: Point[]; lens: Lens; cells: Read[] }

export const grayOf = (rgba: ArrayLike<number>, wide: number, high: number): Gray => { const data = new Uint8Array(wide * high); for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114; return { wide, high, data }; };
export const arrowOf = (texture: string): Texture => ({ size: WIDE, data: grayOf(pixelsOf(texture), WIDE, WIDE).data });

// ---- how blocks lie in the picture ---------------------------------------------------------------------------

const SQUARE: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
export function at(l: Lens, x: number, y: number): [number, number] { const w = l[6] * x + l[7] * y + l[8]; return [(l[0] * x + l[1] * y + l[2]) / w, (l[3] * x + l[4] * y + l[5]) / w]; }
/** What takes four places to four others, or many as well as it can; `far`: how far away each is, so that all count the same. */
export function lensOf(from: readonly Point[], to: readonly Point[], far?: readonly number[]): Lens | undefined {
  const rows = from.flatMap(([x, y], i) => { const [u, v] = to[i], k = 1 / (far?.[i] ?? 1); return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]].map((r) => r.map((n) => n * k)); });
  const a = rows.length === 8 ? rows : Array.from({ length: 8 }, (_, r) => Array.from({ length: 9 }, (_, c) => rows.reduce((n, row) => n + row[r] * row[c], 0)));
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-9) return undefined;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = a[r][c] / a[c][c]; if (f) for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k]; }
  }
  return [...a.map((r, i) => r[8] / r[i]), 1];
}

// ---- how well a texture fits ---------------------------------------------------------------------------------

/** So many places are looked at along a block: many to tell how it is turned, few while it is found out how all lie. */
const FINE = 32, ROUGH = 14;
/** A texture as each look has it, with a mean of 0 and a length of 1. */
function patterns(t: Texture, looks: readonly number[], STEPS: number): Float32Array[] {
  return looks.map((look) => {
    const out = new Float32Array(STEPS * STEPS);
    for (let r = 0; r < STEPS; r++) for (let c = 0; c < STEPS; c++) {
      // Where in the texture that is, before it is turned to the right and mirrored.
      let x = (c + 0.5) / STEPS - 0.5, y = (r + 0.5) / STEPS - 0.5;
      for (let n = look % 4; n; n--) [x, y] = [y, -x];
      if (look > 3) x = -x;
      out[r * STEPS + c] = t.data[Math.floor((y + 0.5) * t.size) * t.size + Math.floor((x + 0.5) * t.size)];
    }
    return level(out);
  });
}
function level(v: Float32Array): Float32Array {
  let sum = 0, square = 0;
  for (const x of v) sum += x;
  const mean = sum / v.length;
  for (let i = 0; i < v.length; i++) { v[i] -= mean; square += v[i] * v[i]; }
  // What is all the same, as the sky is, fits nothing.
  const size = Math.sqrt(square / v.length) < 2 ? 0 : 1 / Math.sqrt(square);
  for (let i = 0; i < v.length; i++) v[i] *= size;
  return v;
}
class Reader {
  private readonly all: Float32Array[];
  private readonly piece: Float32Array;
  constructor(readonly gray: Gray, texture: Texture, readonly looks: readonly number[], readonly steps = FINE) { this.all = patterns(texture, looks, steps); this.piece = new Float32Array(steps * steps); }
  /** How well a block fits each look; undefined when not all of it is in the picture. */
  fits(l: Lens, column: number, row: number): number[] | undefined {
    const { wide, high, data } = this.gray, { piece, steps: STEPS } = this;
    for (const [x, y] of SQUARE) { const w = l[6] * (column + x) + l[7] * (row + y) + l[8]; if (w <= 0) return undefined; const [u, v] = at(l, column + x, row + y); if (!(u >= 1 && v >= 1 && u < wide - 2 && v < high - 2)) return undefined; }
    // Of a small block the pixels between two places count too.
    const [a, b] = [at(l, column + 0.5, row + 0.5), at(l, column + 0.5 + 1 / STEPS, row + 0.5 + 1 / STEPS)], fine = STEPS === FINE && Math.hypot(a[0] - b[0], a[1] - b[1]) > 2.2 ? 2 : 1;
    let n = 0;
    for (let r = 0; r < STEPS; r++) for (let c = 0; c < STEPS; c++) {
      let sum = 0;
      for (let k = 0; k < fine * fine; k++) {
        const x = column + (c + ((k % fine) + 0.5) / fine) / STEPS, y = row + (r + (Math.floor(k / fine) + 0.5) / fine) / STEPS, w = l[6] * x + l[7] * y + l[8], u = (l[0] * x + l[1] * y + l[2]) / w - 0.5, v = (l[3] * x + l[4] * y + l[5]) / w - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, p = j * wide + i;
        sum += (data[p] * (1 - f) + data[p + 1] * f) * (1 - g) + (data[p + wide] * (1 - f) + data[p + wide + 1] * f) * g;
      }
      piece[n++] = sum / (fine * fine);
    }
    level(piece);
    return this.all.map((p) => { let s = 0; for (let i = 0; i < p.length; i++) s += p[i] * piece[i]; return s; });
  }
  /** Of some blocks together, the best look of each. */
  mean(l: Lens, cells: readonly Point[]): number { let s = 0; for (const [c, r] of cells) { const f = this.fits(l, c, r); s += f ? Math.max(...f) : -1; } return s / cells.length; }
  read(l: Lens, column: number, row: number): Read | undefined {
    const f = this.fits(l, column, row);
    if (!f) return undefined;
    const best = f.indexOf(Math.max(...f)), next = Math.max(...f.filter((_, i) => i !== best && this.looks[i] % 4 !== this.looks[best] % 4), -1), mirror = this.looks.findIndex((k) => k === (this.looks[best] ^ 4));
    // A mirrored arrow differs only by what is beside it: that is a small part of the texture, so less has to be between the two.
    return { column, row, look: this.looks[best], fit: f[best], lead: Math.min(f[best] - next, mirror < 0 ? 1 : (f[best] - f[mirror]) * 4) };
  }
  /** Many blocks tell how all lie: each by how far it is from where it would fit best. */
  settle(l: Lens, cells: readonly Point[], step: number): Lens {
    const from: Point[] = [], to: Point[] = [], far: number[] = [], { wide } = this.gray;
    for (const [c, r] of cells) {
      const f = this.fits(l, c, r);
      if (!f) continue;
      const look = f.indexOf(Math.max(...f)), of = (dx: number, dy: number) => this.fits(l, c + dx, r + dy)?.[look] ?? -1, way = (a: number, b: number) => { const bend = 2 * f[look] - a - b; return bend > 1e-6 ? Math.max(-1, Math.min(1, (b - a) / (2 * bend))) * step : b > a ? step : -step; };
      const dx = way(of(-step, 0), of(step, 0)), dy = way(of(0, -step), of(0, step)), [u, v] = at(l, c + 0.5 + dx, r + 0.5 + dy);
      from.push([c + 0.5, r + 0.5]); to.push([u / wide, v / wide]); far.push(l[6] * (c + 0.5) + l[7] * (r + 0.5) + l[8]);
    }
    const n = from.length < 6 ? undefined : lensOf(from, to, far);
    return n ? n.map((v, i) => (i < 6 ? v * wide : v)) : l;
  }
  /** Moves the corners of what these blocks cover a little as long as they fit better. */
  better(l: Lens, cells: readonly Point[], step: number, least: number): { lens: Lens; fit: number } {
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs) + 1, Math.min(...ys), Math.max(...ys) + 1], from: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    let to = from.map(([x, y]) => at(l, x, y)), fit = this.mean(l, cells), lens = l;
    while (step > least) {
      let went = false;
      for (let i = 0; i < 8; i++) for (const d of [step, -step]) {
        const next = to.map((p) => [...p] as [number, number]);
        next[i >> 1][i & 1] += d;
        const n = lensOf(from, next), f = n ? this.mean(n, cells) : -1;
        if (f > fit + 2e-4) { fit = f; to = next; lens = n!; went = true; }
      }
      if (!went) step /= 2;
    }
    return { lens, fit };
  }
}

// ---- where an arrow is ---------------------------------------------------------------------------------------

/** What is white of the arrow, as pixels of its texture, and the middle and the spread of these. */
const WHITE: Point[] = (() => { const p = pixelsOf('dirt'), out: Point[] = []; for (let i = 0; i < WIDE * WIDE; i++) if (p[i * 4] === 255) out.push([(i % WIDE) + 0.5, Math.floor(i / WIDE) + 0.5]); return out; })(), IS_WHITE = new Set(WHITE.map(([x, y]) => Math.floor(y) * WIDE + Math.floor(x)));
interface Spread { x: number; y: number; /** What makes it as wide as it is high, and the way back. */ in: readonly [number, number, number]; out: readonly [number, number, number] }
function spreadOf(all: readonly Point[]): Spread | undefined {
  let x = 0, y = 0, a = 0, b = 0, c = 0;
  for (const p of all) { x += p[0]; y += p[1]; }
  x /= all.length; y /= all.length;
  for (const p of all) { const u = p[0] - x, v = p[1] - y; a += u * u; b += u * v; c += v * v; }
  a /= all.length; b /= all.length; c /= all.length;
  // The root of the matrix [a b; b c], and what is the other way round.
  const s = Math.sqrt(a * c - b * b), t = Math.sqrt(a + c + 2 * s);
  if (!(s > 0.5)) return undefined;
  const out = [(a + s) / t, b / t, (c + s) / t] as const, d = out[0] * out[2] - out[1] * out[1];
  return { x, y, out, in: [out[2] / d, -out[1] / d, out[0] / d] };
}
const OWN = spreadOf(WHITE)!, by = (m: readonly [number, number, number], x: number, y: number): [number, number] => [m[0] * x + m[1] * y, m[1] * x + m[2] * y];
/** The corners of blocks whose arrows are seen, the best ones first: from the upper left of the texture on, to the right. */
export function arrowsIn(gray: Gray): { corners: Point[]; fit: number; size: number }[] {
  const { wide, high, data } = gray, sum = new Float64Array((wide + 1) * (high + 1)), found: { corners: Point[]; fit: number; size: number }[] = [];
  for (let y = 0; y < high; y++) { let row = 0; for (let x = 0; x < wide; x++) { row += data[y * wide + x]; sum[(y + 1) * (wide + 1) + x + 1] = sum[y * (wide + 1) + x + 1] + row; } }
  // Far blocks are small and near ones large: what is white is so beside what is around it, near or far.
  for (const reach of [wide / 90, wide / 40, wide / 16, wide / 7].map((r) => Math.max(6, Math.round(r)))) {
    const label = new Uint8Array(wide * high), stack: number[] = [];
    for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
      const x0 = Math.max(0, x - reach), x1 = Math.min(wide, x + reach + 1), y0 = Math.max(0, y - reach), y1 = Math.min(high, y + reach + 1), mean = (sum[y1 * (wide + 1) + x1] - sum[y0 * (wide + 1) + x1] - sum[y1 * (wide + 1) + x0] + sum[y0 * (wide + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      if (data[y * wide + x] > mean * 1.22 + 4) label[y * wide + x] = 1;
    }
    for (let i = 0; i < label.length; i++) {
      if (label[i] !== 1) continue;
      const own: number[] = [];
      let edge = false;
      label[i] = 2; stack.push(i);
      while (stack.length) {
        const p = stack.pop()!, x = p % wide, y = (p - x) / wide;
        own.push(p);
        if (!x || !y || x === wide - 1 || y === high - 1) { edge = true; continue; }
        for (const q of [p - 1, p + 1, p - wide, p + wide]) if (label[q] === 1) { label[q] = 2; stack.push(q); }
      }
      if (edge || own.length < 60 || own.length > (wide * high) / 12) continue;
      const points = own.map((p): Point => [(p % wide) + 0.5, Math.floor(p / wide) + 0.5]), is = spreadOf(points);
      if (!is) continue;
      const step = Math.max(1, Math.floor(points.length / 220)), some = points.filter((_, n) => n % step === 0).map(([x, y]) => by(is.in, x - is.x, y - is.y));
      let best = 0, turn = 0;
      for (let n = 0; n < 90; n++) {
        const c = Math.cos((n * Math.PI) / 45), s = Math.sin((n * Math.PI) / 45);
        let hit = 0;
        for (const [x, y] of some) { const [u, v] = by(OWN.out, c * x - s * y, s * x + c * y); if (IS_WHITE.has(Math.floor(v + OWN.y) * WIDE + Math.floor(u + OWN.x))) hit++; }
        if (hit > best) { best = hit; turn = n; }
      }
      const fit = best / some.length;
      if (fit < 0.86) continue;
      const c = Math.cos((turn * Math.PI) / 45), s = Math.sin((turn * Math.PI) / 45);
      found.push({ fit, size: own.length, corners: SQUARE.map(([x, y]) => { const [u, v] = by(OWN.in, x * WIDE - OWN.x, y * WIDE - OWN.y), [a, b] = by(is.out, c * u + s * v, -s * u + c * v); return [a + is.x, b + is.y] as const; }) });
    }
  }
  return found.sort((a, b) => b.fit * Math.log(b.size) - a.fit * Math.log(a.size));
}
/** The corners so that the first two are the far ones, or the upper ones of a wall: from the upper left on, to the right. */
export function upright(c: readonly Point[]): Point[] {
  const y = (i: number) => c[i % 4][1] + c[(i + 1) % 4][1], first = [0, 1, 2, 3].reduce((a, b) => (y(b) < y(a) ? b : a));
  return [0, 1, 2, 3].map((i) => c[(first + i) % 4]);
}

// ---- all of them ---------------------------------------------------------------------------------------------

/** What has to fit so well to be taken for a block, and to be told. */
const LIKE = 0.5, LEAD = 0.25, SURE = 0.6, MOST = 1500;
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** From one block, whose corners are about so, on to all that lie beside it. */
export function readFrom(reader: Reader, rough: Reader, corners: readonly Point[], loose = 1): Shot | undefined {
  const size = Math.max(Math.hypot(corners[0][0] - corners[2][0], corners[0][1] - corners[2][1]), Math.hypot(corners[1][0] - corners[3][0], corners[1][1] - corners[3][1])), next = random(1), wide = () => { let s = 0; for (let i = 0; i < 6; i++) s += next(); return (s - 3) * 1.41; };
  // The corners are not exact: many places near them are tried, and the best of these made better.
  const tries: { lens: Lens; fit: number }[] = [];
  for (let i = 0; i < 1200 * loose; i++) {
    const dx = wide() * 0.03 * size, dy = wide() * 0.03 * size, l = lensOf(SQUARE, corners.map(([x, y]) => (i ? [x + dx + wide() * 0.03 * size, y + dy + wide() * 0.03 * size] : [x, y]))), f = l && rough.fits(l, 0, 0);
    if (f) tries.push({ lens: l, fit: Math.max(...f) });
  }
  const best = tries.sort((a, b) => b.fit - a.fit).slice(0, 8).map((t) => rough.better(t.lens, [[0, 0]], 0.02 * size, 0.25)).sort((a, b) => b.fit - a.fit).slice(0, 2).map((t) => reader.better(t.lens, [[0, 0]], 0.3, 0.12)).sort((a, b) => b.fit - a.fit)[0];
  if (!best || best.fit < 0.6) return undefined;
  return spreadOut(reader, rough, best.lens, [reader.read(best.lens, 0, 0)!]);
}
/** From the blocks that are known on to those beside them, as long as there are more. */
function spreadOut(reader: Reader, rough: Reader, lens: Lens, known: Read[]): Shot | undefined {
  const key = (c: number, r: number) => `${c} ${r}`, places = new Set<string>();
  for (let turn = 0; turn < 60; turn++) {
    const near = new Map<string, Point>();
    for (const { column, row } of known) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) near.set(key(column + a, row + b), [column + a, row + b]);
    const found = [...near.values()].map(([c, r]) => rough.read(lens, c, r)).filter((x): x is Read => !!x && x.fit > LIKE && x.lead > LEAD && large(lens, x)).sort((a, b) => b.fit - a.fit).slice(0, MOST);
    if (!found.length) break;
    const now = found.map((c) => key(c.column, c.row)).sort().join();
    known = found;
    if (places.has(now)) break;
    places.add(now);
    // Some of them, those at the edges with them, say how all lie.
    const some = spread(known, 60), wide = known.length >= 9 && some.some((c) => c[0] !== some[0][0]) && some.some((c) => c[1] !== some[0][1]);
    if (wide) { lens = rough.settle(lens, some, 0.05); lens = rough.settle(lens, some, 0.03); } else lens = reader.better(lens, some, 1, 0.12).lens;
  }
  if (known.length >= 9) for (let i = 0; i < 2; i++) lens = reader.settle(lens, spread(known, 60), 0.03); else lens = reader.better(lens, spread(known, 26), 0.25, 0.12).lens;
  const cells = known.map((c) => reader.read(lens, c.column, c.row)).filter((x): x is Read => !!x && x.fit > SURE && x.lead > LEAD);
  return cells.length ? { corners: SQUARE.map(([x, y]) => at(lens, x, y)), lens, cells: cells.sort((a, b) => b.fit + b.lead - a.fit - a.lead) } : undefined;
}
/** Far blocks are too small to be read. */
const large = (l: Lens, c: Read) => { const p = SQUARE.map(([x, y]) => at(l, c.column + x, c.row + y)); let area = 0; for (let i = 0; i < 4; i++) area += p[i][0] * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * p[i][1]; return Math.abs(area) / 2 > 110; };
/** Those at the edges, and some in between. */
function spread(all: readonly Read[], many: number): Point[] {
  const out = new Set<Read>();
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) out.add(all.reduce((x, y) => (y.column * a + y.row * b > x.column * a + x.row * b ? y : x)));
  for (let i = 0; i < many; i++) out.add(all[Math.floor((i * all.length) / many)]);
  return [...out].map((c) => [c.column, c.row] as const);
}
type Arrow = ReturnType<typeof arrowsIn>[number];
const middle = (c: readonly Point[]): Point => [(c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4];
/** How all blocks lie, from the arrows beside one of them, and those beside these: each tells where its neighbors should be. */
function netOf(start: Arrow, all: readonly Arrow[]): { lens: Lens; cells: Point[] } | undefined {
  const cells = new Map<string, { at: Point; corners: Point[] }>([['0 0', { at: [0, 0], corners: upright(start.corners) }]]), used = new Set([start]), waiting = ['0 0'];
  while (waiting.length && cells.size < 400) {
    const { at: [c, r], corners: k } = cells.get(waiting.shift()!)!, [x, y] = middle(k), right = [(k[1][0] + k[2][0] - k[0][0] - k[3][0]) / 2, (k[1][1] + k[2][1] - k[0][1] - k[3][1]) / 2], down = [(k[2][0] + k[3][0] - k[0][0] - k[1][0]) / 2, (k[2][1] + k[3][1] - k[0][1] - k[1][1]) / 2], size = Math.abs(right[0] * down[1] - right[1] * down[0]);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${c + a} ${r + b}`;
      if (cells.has(key) || size < 1) continue;
      let best: Arrow | undefined, least = 0.22;
      for (const q of all) {
        if (used.has(q)) continue;
        // How far it is from there, as a part of a block.
        const [u, v] = middle(q.corners), dx = u - x - right[0] * a - down[0] * b, dy = v - y - right[1] * a - down[1] * b, d = Math.max(Math.abs(dx * down[1] - dy * down[0]), Math.abs(dy * right[0] - dx * right[1])) / size;
        if (d < least) { least = d; best = q; }
      }
      if (!best) continue;
      // Its corners in the order of those here.
      const turns = [0, 1, 2, 3].map((n) => [0, 1, 2, 3].map((i) => best.corners[(i + n) % 4])), off = (t: Point[]) => Math.hypot(t[1][0] - t[0][0] - right[0], t[1][1] - t[0][1] - right[1]) + Math.hypot(t[3][0] - t[0][0] - down[0], t[3][1] - t[0][1] - down[1]);
      used.add(best);
      cells.set(key, { at: [c + a, r + b], corners: turns.reduce((p, q) => (off(q) < off(p) ? q : p)) });
      waiting.push(key);
    }
  }
  const known = [...cells.values()];
  if (known.length < 6) return undefined;
  // One that is nothing of them bends all the others: what does not fit goes, twice.
  let some = known, lens: Lens | undefined;
  for (let n = 0; n < 3; n++) {
    lens = lensOf(some.map((k) => [k.at[0] + 0.5, k.at[1] + 0.5]), some.map((k) => { const [x, y] = middle(k.corners); return [x / 1000, y / 1000]; }));
    if (!lens) return undefined;
    lens = lens.map((v, i) => (i < 6 ? v * 1000 : v));
    const l = lens, off = known.map((k) => { const [x, y] = at(l, k.at[0] + 0.5, k.at[1] + 0.5), [u, v] = middle(k.corners), e = Math.hypot(k.corners[0][0] - k.corners[2][0], k.corners[0][1] - k.corners[2][1]); return Math.hypot(x - u, y - v) / e; });
    some = known.filter((_, i) => off[i] < 0.12);
    if (some.length < 6) return undefined;
  }
  return { lens: lens!, cells: some.map((k) => k.at) };
}
/** Reads a screenshot: from the corners of a block, or from the arrows that are in it. */
export function readShot(gray: Gray, texture: Texture, looks: readonly number[], corners?: readonly Point[]): Shot | undefined {
  const reader = new Reader(gray, texture, looks), rough = new Reader(gray, texture, looks, ROUGH);
  if (corners) return readFrom(reader, rough, corners, 2);
  // The same one may have been found with several distances.
  const arrows: Arrow[] = [], taken = new Map<string, Arrow>();
  for (const a of arrowsIn(gray)) { const [x, y] = middle(a.corners), c = Math.round(x / 4), r = Math.round(y / 4); if ([-1, 0, 1].some((i) => [-1, 0, 1].some((j) => taken.has(`${c + i} ${r + j}`)))) continue; taken.set(`${c} ${r}`, a); arrows.push(a); }
  let best: Shot | undefined;
  const better = (is: Shot | undefined) => { if (is && is.cells.length > (best?.cells.length ?? 0)) best = is; };
  let nets = 0;
  for (const a of arrows.slice(0, 40)) {
    const net = netOf(a, arrows), known = net?.cells.map(([c, r]) => reader.read(net.lens, c, r)).filter((x): x is Read => !!x && x.fit > LIKE - 0.1);
    // One that is far away may have only some of them.
    if (net && known && known.length > 5) { better(spreadOut(reader, rough, net.lens, known)); nets++; }
    if (nets > 5 || (best && best.cells.length > 24)) break;
  }
  if (best && best.cells.length > 5) return best;
  for (const a of arrows.slice(0, 6)) { better(readFrom(reader, rough, upright(a.corners), 0.5)); if (best && best.cells.length > 11) break; }
  return best;
}

// ---- which block it is ---------------------------------------------------------------------------------------

/** What is asked for: with `arrows` the resource pack is in the picture, and else `texture` is that of the game. */
export interface ShotAsk { rgba: Uint8ClampedArray; wide: number; high: number; block: string; side: Side; arrows: boolean; texture?: Texture; corners?: Point[] }
export interface ShotTold extends Shot { block: string }
const share = (c: readonly number[]) => { const sum = c[0] + c[1] + c[2] + 1; return c.map((v) => v / sum); };
/** Grass is green in most places; its texture is gray. */
const colorOf = (texture: string) => share(ARROWS[texture].gray ? [82, 107, 50] : ARROWS[texture].color);
/** The block whose arrows these are, when it is clearly not the one that is chosen: by its color, and by what is beside the arrows of blocks that are mirrored. */
function blockIn(ask: ShotAsk, shot: Shot, gray: Gray): string {
  const { rgba, wide, block, side } = ask, seen: number[][] = [], cells = shot.cells.slice(0, 40);
  for (const c of cells) for (const [x, y] of [[0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.9]]) { const [u, v] = at(shot.lens, c.column + x, c.row + y), i = (Math.floor(v) * wide + Math.floor(u)) * 4; seen.push([rgba[i], rgba[i + 1], rgba[i + 2]]); }
  const color = share([0, 1, 2].map((i) => seen.map((s) => s[i]).sort((a, b) => a - b)[seen.length >> 1])), fit = (t: string, looks: number[]) => { const r = new Reader(gray, arrowOf(t), looks); return cells.reduce((n, c) => n + Math.max(...(r.fits(shot.lens, c.column, c.row) ?? [0])), 0) / cells.length; };
  const flag = fit('stone', [0, 1, 2, 3, 4, 5, 6, 7]) > fit('dirt', [0, 1, 2, 3]) + 0.015, off = (t: string) => Math.hypot(...colorOf(t).map((v, i) => v - color[i])) + (!!ARROWS[t].flag === flag ? 0 : 1);
  const all = TURNING.filter((b) => looksOf(b, side).length).map((b) => ({ b, off: off(textureOf(b, side)) })).sort((x, y) => x.off - y.off), own = all.find((x) => x.b === block);
  return all[0] && (!own || (own.off > 0.08 && all[0].off < own.off / 2)) ? all[0].b : block;
}
/** Reads a screenshot, with the corners of a block when they are known. */
export function tellShot(ask: ShotAsk): ShotTold | undefined {
  const gray = grayOf(ask.rgba, ask.wide, ask.high), read = (block: string) => readShot(gray, ask.arrows ? arrowOf(textureOf(block, ask.side)) : ask.texture!, looksOf(block, ask.side).map((l) => l.look), ask.corners);
  // A side that always looks the same tells nothing, but the arrows are there.
  if (!ask.arrows && (!ask.corners || !ask.texture)) return undefined;
  const own = looksOf(ask.block, ask.side).length ? ask.block : 'minecraft:dirt', first = read(own);
  if (!first || !ask.arrows) return first && { ...first, block: own };
  const block = blockIn({ ...ask, block: own }, first, gray);
  if (block === own) return { ...first, block };
  const again = read(block);
  return again ? { ...again, block } : { ...first, block: own };
}
/** The cells that are put down: the clearest ones, with that first from which the places are told. `top`: where the upper edge of the picture points, for the ground; `undefined` when that is not known. */
export function cellsOf(told: ShotTold, side: Side, top: number | undefined, most = 64): Cell[] {
  const { right, down } = VIEW[side], cells = told.cells.slice(0, most).map(({ column: c, row: r, look }): Cell => ({ x: right[0] * c + down[0] * r + 0, y: right[1] * c + down[1] * r + 0, z: right[2] * c + down[2] * r + 0, block: told.block, side, look }));
  return turned(cells, side === 'up' || side === 'down' ? top ?? 0 : 0);
}
