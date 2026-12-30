/** Which holes of a carver hang together: how many caves there are apart from each other, how large they are, and where one gets in. Nothing of the page here. */
import type { Carver } from './carve.ts';

/** `x`, `y`, `z`: a place in the middle of its longest column; `doors`: how many holes it has in the surface; `joins`: it meets a cave that the noise of the world makes. */
export interface Cave { size: number; low: number; high: number; x: number; y: number; z: number; doors: number; joins: boolean; /** Its ends to the sides. */ x0: number; x1: number; z0: number; z1: number }
export interface Systems { chunks: number; blocks: number; caves: Cave[]; doors: number; /** The columns of one of them, as x, z, the lowest block and the one above the highest. */ columns(cave: Cave): number[] }
export interface Around { /** The highest block of the ground, and whether a block is ground. */ top(x: number, z: number): number; solid(x: number, y: number, z: number): boolean; /** Below it a hole in the ground is under water. */ sea: number }
/** Of a square of chunks around the middle of the world, `side` wide; it goes on from chunk to chunk, and gives what part of it is done. */
export function* systemsOf(c: Carver, around: Around, side: number): Generator<number, Systems> {
  const { bottom, top } = c.world, H = top - bottom, first = -Math.floor(side / 2), wide = side * 16, start = first * 16;
  // Blocks above each other are one run; `at` tells which runs a column has.
  const at = new Int32Array(wide * wide + 1), low: number[] = [], high: number[] = [], where: number[] = [], door: boolean[] = [], joins: boolean[] = [];
  for (let a = 0; a < side; a++) {
    const masks = Array.from({ length: side }, (_, b) => c.chunk(first + a, first + b));
    for (let i = 0; i < 16; i++) for (let b = 0; b < side; b++) for (let k = 0; k < 16; k++) {
      const u = a * 16 + i, w = b * 16 + k, n = u * wide + w, mask = masks[b], x = start + u, z = start + w;
      at[n] = low.length;
      if (!mask) continue;
      const from = (i * 16 + k) * H;
      let y = 0;
      while (y < H && !mask[from + y]) y++;
      if (y === H) continue;
      const ground = around.top(x, z) - bottom;
      while (y <= ground && y < H) {
        if (!mask[from + y]) { y++; continue; }
        const l = y;
        while (y < H && mask[from + y] && y <= ground) y++;
        low.push(l); high.push(y); where.push(n); door.push(y > ground && ground + bottom >= around.sea - 1); joins.push(!around.solid(x, bottom + ((l + y) >> 1), z));
      }
      if ((k & 3) === 3) yield ((a * 16 + i) / wide) * 0.95;
    }
  }
  at[wide * wide] = low.length;
  const many = low.length, up = Int32Array.from({ length: many }, (_, i) => i), gate = up.slice(), root = (of: Int32Array, i: number) => { while (of[i] !== i) { of[i] = of[of[i]]; i = of[i]; } return i; };
  for (let i = 0; i < many; i++) {
    const n = where[i];
    for (const m of [n % wide ? n - 1 : -1, n - wide]) {
      if (m < 0) continue;
      for (let o = at[m]; o < at[m + 1]; o++) if (low[o] < high[i] && low[i] < high[o]) { up[root(up, o)] = root(up, i); if (door[o] && door[i]) gate[root(gate, o)] = root(gate, i); }
    }
    if (!(i & 4095)) yield 0.95 + (i / many) * 0.05;
  }
  const caves = new Map<number, Cave & { tall: number }>(), roots = new Map<Cave, number>();
  for (let i = 0; i < many; i++) {
    const r = root(up, i), l = low[i] + bottom, h = high[i] + bottom, size = h - l;
    let v = caves.get(r);
    if (!v) caves.set(r, (v = { size: 0, low: l, high: h - 1, x: 0, y: 0, z: 0, doors: 0, joins: false, tall: 0, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }));
    const cx = start + Math.floor(where[i] / wide), cz = start + (where[i] % wide);
    v.x0 = Math.min(v.x0, cx); v.x1 = Math.max(v.x1, cx); v.z0 = Math.min(v.z0, cz); v.z1 = Math.max(v.z1, cz);
    v.size += size; v.low = Math.min(v.low, l); v.high = Math.max(v.high, h - 1); v.joins ||= joins[i];
    if (size > v.tall) { v.tall = size; v.x = cx; v.z = cz; v.y = l + (size >> 1); }
    if (door[i] && root(gate, i) === i) v.doors++;
  }
  const all = [...caves].map(([r, { tall: _, ...v }]) => { roots.set(v, r); return v; }).sort((a, b) => b.size - a.size);
  return { chunks: side * side, blocks: all.reduce((n, v) => n + v.size, 0), caves: all, doors: all.reduce((n, v) => n + v.doors, 0), columns: (cave) => { const r = roots.get(cave), out: number[] = []; for (let i = 0; i < many; i++) if (root(up, i) === r) out.push(start + Math.floor(where[i] / wide), start + (where[i] % wide), low[i] + bottom, high[i] + bottom); return out; } };
}
