/** What a density function makes of a part of the world, as things to be drawn in 3D. Nothing of the page here. */
import type { At } from './evaluate.ts';

export type Style = 'voxel' | 'height' | 'surface' | 'slices';
/** A part of the world: `n` cells to each side and `m` upwards, each of `step` blocks, from its lowest corner on. `round`: only what is in a circle around the middle. */
export interface Room { x: number; y: number; z: number; n: number; m: number; step: number; round?: boolean; /** That, but all of it, as a chunk is. */ square?: boolean; /** Up to this height there may be water. */ sea?: number }
/** The values at the corners of the cells, one more to each side than there are cells: x after z after y. */
export interface Volume extends Room { values: Float32Array; /** How many of them are within the circle: outside of it there is air. */ known: number; /** How much is ground, if not all of it was asked for. */ solid?: number }
/** Places are blocks from the lowest corner of the room. */
export interface Mesh { places: Float32Array; colors: Uint8Array; faces: Uint32Array; lines: boolean }

export const at3 = (v: Room, i: number, j: number, k: number) => (i * (v.n + 1) + k) * (v.m + 1) + j;
export const outside = (r: Room, i: number, k: number) => !!r.round && !r.square && Math.hypot(i - r.n / 2, k - r.n / 2) > r.n / 2;
/** Asks for the values bit by bit: it stops after some of them, and goes on when it is asked to. */
/** Columns that were asked for before, by their places: whoever moves needs only those that are new. */
export type Columns = Map<number, Float32Array>;
const placeOf = (x: number, z: number) => (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25;
/** The heights there was something to see at before, in cells: with these the parts of a picture stay the same for whoever goes on. */
export interface Span { low: number; high: number }
/** Forgets the columns that are far from the middle of a room, until there are no more than so many. */
export function forgetFar(all: Columns, room: Room, most: number) {
  const x = room.x + (room.n * room.step) / 2, z = room.z + (room.n * room.step) / 2, far = [...all.keys()].map((p) => { const a = Math.floor(p / 2 ** 26); return [p, Math.hypot(a - 2 ** 25 - x, p - a * 2 ** 26 - 2 ** 25 - z)] as const; }).sort((a, b) => b[1] - a[1]);
  for (const [p] of far.slice(0, Math.max(0, all.size - most))) all.delete(p);
}
/**
 * The same, but only what can be seen of blocks: each column from the top down to the first ground, the sides of a room
 * that cut through it, and the caves that are open to one of them. What is buried counts as ground without being asked for.
 */
export function* seenOf(at: At, room: Room, kept: Columns = new Map(), before?: Span): Generator<number, Volume> {
  const { n, m, step } = room, N = n + 1, columns: (Float32Array | undefined)[] = new Array(N * N), todo: number[][] = [];
  let left = 0, known = 0;
  const ask = (c: Float32Array, i: number, j: number, k: number) => { const v = at(room.x + i * step, room.y + j * step, room.z + k * step); left++; return (c[j] = Number.isNaN(v) ? -1 : Math.max(-1e6, Math.min(1e6, v))); };
  /** A run of a column downwards; as in `volumeOf`, of so much of the world only every third value and those where the ground begins. */
  const run = (c: Float32Array, i: number, k: number, all: boolean) => {
    const wide = room.round ? Math.max(3, Math.floor(6 / step)) : 1;
    for (let j = m, last = m; ; last = j, j = Math.max(0, j - wide)) {
      const v = Number.isNaN(c[j]) ? ask(c, i, j, k) : c[j], over = c[last];
      if (last - j > 1) for (let b = last - 1; b > j; b--) if (Number.isNaN(c[b])) { if (over > 0 !== v > 0) ask(c, i, b, k); else c[b] = v + ((over - v) * (b - j)) / (last - j); }
      if (!j || (v > 0 && !all)) return;
    }
  };
  // Of a large part of the world some columns, eight blocks apart, tell how high the ground is: the sky far above is not asked for in those between.
  const apart = room.round ? Math.max(1, Math.floor(8 / step)) : 1, X = room.x / step, Z = room.z / step, by = (v: number) => ((v % apart) + apart) % apart, rise = Math.ceil(16 / step), tops = apart > 1 ? new Int32Array(N * N).fill(-2) : undefined;
  for (const first of apart > 1 ? [true, false] : [true]) for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
    const u = by(X + i), w = by(Z + k);
    if ((apart > 1 && first !== (!u && !w)) || outside(room, i, k)) continue;
    const p = placeOf(room.x + i * step, room.z + k * step), edge = !room.round && (!i || !k || i >= n - 1 || k >= n - 1);
    let c = kept.get(p);
    if (!c) {
      kept.set(p, (c = new Float32Array(m + 1).fill(NaN)));
      if (tops && !first) {
        // Where only some of those around it are known, as at the edge of the picture, these tell enough.
        let top = -2;
        for (const a of [i - u, i - u + apart]) for (const b of [k - w, k - w + apart]) { const t = a < 0 || b < 0 || a > n || b > n ? -2 : tops[a * N + b]; top = Math.max(top, t); }
        top = top === -2 ? m : Math.min(m, top + rise);
        // Higher than all around it.
        while (top < m && ask(c, i, top, k) > 0) top = Math.min(m, top + rise);
        c.fill(-1, top + 1);
      }
    }
    columns[i * N + k] = c;
    known += m + 1;
    run(c, i, k, edge);
    if (tops && first) { let j = m; while (j >= 0 && c[j] <= 0) j--; tops[i * N + k] = j; }
    // It can be looked at from below too.
    if (!room.round && Number.isNaN(c[0])) ask(c, i, 0, k);
    if (left > 300) { yield left; left = 0; }
  }
  let low = 0, high = m;
  if (room.round) {
    // From the open sky into the walls beside it and the caves behind them, as far as one can look into them.
    const deep = Math.max(3, Math.ceil(24 / step)), first = new Int32Array(N * N).fill(m + 1), been = new Uint8Array(N * N * (m + 1)), next: number[][] = [];
    low = m; high = 0;
    for (let id = 0; id < N * N; id++) { const c = columns[id]; if (!c) continue; let j = m; while (j >= 0 && c[j] <= 0) j--; first[id] = j; low = Math.min(low, Math.max(0, j)); high = Math.max(high, j); }
    const near = [N, -N, 1, -1], onto = (id: number, j: number, far: number) => { if (j >= 0 && j < first[id] && !been[id * (m + 1) + j]) (next[id] ??= []).push(j + far * 65536); };
    for (let id = 0; id < N * N; id++) if (columns[id]) for (const d of near) { const to = id + d; if (columns[to]) for (let j = first[id] + 1; j < first[to]; j++) onto(to, j, 1); }
    yield N;
    for (let more = true; more;) {
      more = false;
      for (let id = 0; id < N * N; id++) {
        const list = next[id];
        if (!list?.length) continue;
        const c = columns[id]!, i = Math.floor(id / N), k = id % N;
        more = true;
        while (list.length) {
          const one = list.pop()!, j = one & 65535, far = one >> 16;
          if (been[id * (m + 1) + j]) continue;
          been[id * (m + 1) + j] = 1;
          if (!((Number.isNaN(c[j]) ? ask(c, i, j, k) : c[j]) <= 0)) continue;
          low = Math.min(low, j);
          if (far >= deep) continue;
          for (const d of near) if (columns[id + d]) onto(id + d, j, far + 1);
          onto(id, j - 1, far + 1); onto(id, j + 1, far + 1);
        }
        if (left > 300) { yield left; left = 0; }
      }
    }
    // Only as much of the height as there is something to see in, by whole pieces, so that these stay the same for those who go on.
    const piece = Math.ceil(32 / step);
    low = Math.max(0, Math.floor((low - 2) / piece) * piece);
    high = Math.min(m, Math.ceil((Math.max(high, room.sea === undefined ? 0 : Math.ceil((room.sea - room.y) / step)) + 2) / piece) * piece);
    if (high <= low) { low = 0; high = m; }
    if (before) {
      const [a, b] = [Math.min(low, before.low), Math.max(high, before.high)];
      // But not more than there is room for.
      if ((b - a) * n * n < 8e6) { low = a; high = b; }
      Object.assign(before, { low, high });
    }
  }
  /** Beside air that is known, what is not known yet. */
  const beside = (i: number, j: number, k: number) => {
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = k + b, id = x * N + z, c = x < 0 || z < 0 || x > n || z > n ? undefined : columns[id]; if (c && Number.isNaN(c[j])) (todo[id] ??= []).push(j); }
  };
  if (!room.round) for (let i = 0; i < N; i++) { for (let k = 0; k < N; k++) { const c = columns[i * N + k]; if (c) for (let j = 0; j <= m; j++) if (c[j] <= 0) { beside(i, j, k); for (const b of [j - 1, j + 1]) if (Number.isNaN(c[b])) (todo[i * N + k] ??= []).push(b); } } yield left; left = 0; }
  // Column by column, as long as there is more: what is the same at all heights is computed once for each of them.
  for (let more = true; more;) {
    more = false;
    for (let id = 0; id < N * N; id++) {
      const list = todo[id];
      if (!list?.length) continue;
      const c = columns[id]!, i = Math.floor(id / N), k = id % N;
      more = true;
      while (list.length) { const j = list.pop()!; if (j < 0 || j > m || !Number.isNaN(c[j])) continue; if (ask(c, i, j, k) <= 0) { beside(i, j, k); list.push(j - 1, j + 1); } }
      if (left > 300) { yield left; left = 0; }
    }
  }
  const seen: Room = { ...room, y: room.y + low * step, m: high - low }, values = new Float32Array(N * N * (seen.m + 1)).fill(-1);
  // Some hundreds of what is buried tell how much of it is caves.
  const some = Math.max(97, Math.floor((N * N * m) / 600));
  let solid = 0, buried = 0, tried = 0, ground = 0;
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < N; k++) {
      const c = columns[i * N + k], first = at3(seen, i, 0, k) - low;
      if (!c) continue;
      for (let j = 0; j <= m; j++) {
        const v = c[j];
        const shown = j >= low && j <= high;
        if (!Number.isNaN(v)) { if (shown) values[first + j] = v; if (v > 0) solid++; continue; }
        if (shown) values[first + j] = 1;
        if (!(buried++ % some)) { tried++; if (at(room.x + i * step, room.y + j * step, room.z + k * step) > 0) ground++; left++; }
      }
    }
    yield left;
    left = 0;
  }
  return { ...seen, values, known, solid: (solid + (tried ? (buried * ground) / tried : 0)) / Math.max(1, known) };
}
export type Color = readonly [number, number, number];
/** Low to high, as heights and as values. */
const HEIGHT: Color[] = [[214, 150, 122], [226, 204, 128], [168, 208, 120], [92, 208, 184]], HEAT: Color[] = [[14, 26, 110], [20, 110, 230], [60, 230, 230], [240, 236, 70], [240, 110, 30], [180, 24, 20]];
export const ORANGE: Color = [214, 84, 30];
function ramp(stops: Color[], t: number): Color {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  return [0, 1, 2].map((c) => stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f) as unknown as Color;
}
/** The color of a value from -1 to 1, and that of a height from 0 to 1. */
export const heat = (v: number) => ramp(HEAT, (v + 1) / 2), tint = (t: number) => ramp(HEIGHT, t);

/** Grows as things are put into it. */
class Builder {
  private places = new Float32Array(3 * 4096);
  private colors = new Uint8Array(4 * 4096);
  private faces = new Uint32Array(6 * 4096);
  count = 0;
  private used = 0;
  point(x: number, y: number, z: number, c: Color, alpha = 255): number {
    if (this.count * 3 + 3 > this.places.length) { const p = new Float32Array(this.places.length * 2), q = new Uint8Array(this.colors.length * 2); p.set(this.places); q.set(this.colors); this.places = p; this.colors = q; }
    this.places.set([x, y, z], this.count * 3);
    this.colors.set([c[0], c[1], c[2], alpha], this.count * 4);
    return this.count++;
  }
  add(...points: number[]) {
    if (this.used + points.length > this.faces.length) { const f = new Uint32Array(this.faces.length * 2); f.set(this.faces); this.faces = f; }
    this.faces.set(points, this.used);
    this.used += points.length;
  }
  done(lines = false): Mesh { return { places: this.places.slice(0, this.count * 3), colors: this.colors.slice(0, this.count * 4), faces: this.faces.slice(0, this.used), lines }; }
}

/**
 * The surface where the value is `level`, smooth: a point in each cell it goes through, and faces between them (surface
 * nets). `closed`: the sides of the room cut through the ground, so that it is a body.
 */
export function* surface(v: Volume, level: number, closed: boolean, color: (y: number) => Color, alpha = 255): Generator<number, Mesh> {
  const { n, step } = v, out = new Builder(), pad = closed ? 1 : 0, m = n + 1 + 2 * pad, t = v.m + 1 + 2 * pad, value = (i: number, j: number, k: number) => {
    const a = i - pad, b = j - pad, c = k - pad;
    return a < 0 || b < 0 || c < 0 || a > n || b > v.m || c > n ? -1e-3 : v.values[at3(v, a, b, c)] - level;
  };
  const place = (i: number, axis: number) => Math.max(0, Math.min(axis === 1 ? v.m : n, i - pad)) * step, ids = new Int32Array((m - 1) ** 2 * (t - 1)).fill(-1), id = (i: number, j: number, k: number) => (i * (m - 1) + k) * (t - 1) + j, corner = new Float64Array(8);
  for (let i = 0; i < m - 1; i++) for (let k = 0; k < m - 1; k++) for (let j = 0; j < t - 1; j++) {
    if (!j && !(k % 16)) yield 0;
    let over = 0;
    for (let c = 0; c < 8; c++) if ((corner[c] = value(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))) > 0) over++;
    if (!over || over === 8) continue;
    let x = 0, y = 0, z = 0, count = 0;
    for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
      if (c & bit) continue;
      const a = corner[c], b = corner[c | bit];
      if (a > 0 === b > 0) continue;
      const part = a / (a - b), at = (axis: number, from: number) => { const p = from + ((c >> axis) & 1); return bit === 1 << axis ? place(p, axis) + (place(p + 1, axis) - place(p, axis)) * part : place(p, axis); };
      x += at(0, i); y += at(1, j); z += at(2, k); count++;
    }
    ids[id(i, j, k)] = out.point(x / count, y / count, z / count, color(v.y + y / count), alpha);
  }
  // A face across each edge between a value above and one below.
  for (let i = 0; i < m; i++) for (let k = 0; k < m; k++) for (let j = 0; j < t; j++) {
    if (!j && !(k % 16)) yield 0;
    const here = value(i, j, k) > 0;
    const across = (other: boolean, cells: [number, number, number][]) => {
      if (here === other) return;
      if (cells.some(([a, b, c]) => a < 0 || b < 0 || c < 0 || a > m - 2 || b > t - 2 || c > m - 2)) return;
      const [a, b, c, d] = cells.map(([p, q, r]) => ids[id(p, q, r)]);
      out.add(a, b, c, a, c, d);
    };
    if (i < m - 1) across(value(i + 1, j, k) > 0, [[i, j - 1, k - 1], [i, j, k - 1], [i, j, k], [i, j - 1, k]]);
    if (j < t - 1) across(value(i, j + 1, k) > 0, [[i - 1, j, k - 1], [i, j, k - 1], [i, j, k], [i - 1, j, k]]);
    if (k < m - 1) across(value(i, j, k + 1) > 0, [[i - 1, j - 1, k], [i, j - 1, k], [i, j, k], [i - 1, j, k]]);
  }
  return out.done();
}

/** What has the full color among the values: a few far ones do not make the others all the same. */
export function mostOf(values: Float32Array): number {
  const some = Float32Array.from({ length: Math.min(20000, values.length) }, (_, i) => Math.abs(values[Math.floor((i * values.length) / Math.min(20000, values.length))])).sort();
  return Number((some[Math.floor((some.length - 1) * 0.97)] || 1).toPrecision(2));
}
export const stoneAt = (y: number): Color => (y < 0 ? [104, 128, 112] : [134, 160, 112]);
