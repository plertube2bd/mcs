/** Trees as the game grows them: a trunk placer puts the logs and says where leaves are to be, and a foliage placer puts them there; then roots and decorators. Nothing of the page here. */
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { intOf, listOf, typeOf } from './numbers.ts';
import { among, block, isAir, isLeaf, isSoft, provided, type Block, type Place, type World } from './space.ts';

type Way = readonly [number, number];
const WAYS: Way[] = [[0, -1], [1, 0], [0, 1], [-1, 0]], NAMES = ['north', 'east', 'south', 'west'];
const DIRECTIONS: Record<string, Place> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] };
/** Where leaves are to be: around one log, or around four. */
interface Tip { at: Place; more: number; wide: boolean }
type Cut = (dx: number, y: number, dz: number, r: number) => boolean;
const obj = (v: Val | undefined): Obj => (isObj(v) ? v : {});

/** What came of it: how high it is, and where its logs, leaves and roots are. */
export interface Tree { height: number; logs: Place[]; leaves: Place[]; roots: Place[] }
export function growTree(c: Obj, w: World, origin: Place): Tree | undefined {
  const { r, space } = w, trunk = obj(c.trunk_placer), foliage = obj(c.foliage_placer), out: Tree = { height: 0, logs: [], leaves: [], roots: [] };
  const height = (num(trunk.base_height) ?? 0) + r.int((num(trunk.height_rand_a) ?? 0) + 1) + r.int((num(trunk.height_rand_b) ?? 0) + 1);
  out.height = height;
  const tall = foliageHeight(foliage, w, height), radius = foliageRadius(foliage, w, height - tall), rooted = obj(c.root_placer), at: Place = c.root_placer ? [origin[0], origin[1] + intOf(rooted.trunk_offset_y, r), origin[2]] : origin;
  const free = (x: number, y: number, z: number) => { const b = space.get(x, y, z); return isSoft(b) || isLeaf(b); };
  const put = (list: Place[], x: number, y: number, z: number, b: Block | undefined) => { if (!b) return false; space.set(x, y, z, b); list.push([x, y, z]); return true; };
  const log = (x: number, y: number, z: number, axis?: 'x' | 'z') => { if (!free(x, y, z)) return false; const b = provided(c.trunk_provider, w, [x, y, z]); return put(out.logs, x, y, z, b && axis && (!b.p || 'axis' in b.p) ? { ...b, p: { ...b.p, axis } } : b); };
  const leaf = (x: number, y: number, z: number) => { const b = space.get(x, y, z); if (!isSoft(b)) return false; return put(out.leaves, x, y, z, provided(c.foliage_provider, w, [x, y, z])); };
  if (c.root_placer) roots(rooted, w, origin, at, free, (p, b) => put(out.roots, ...p, b));
  const tips = trunkOf(trunk, w, at, height, log, free);
  for (const tip of tips) foliageOf(foliage, w, tip, tall, radius, leaf, (x, y, z) => isLeaf(space.get(x, y, z)) || out.leaves.some((p) => p[0] === x && p[1] === y && p[2] === z));
  for (const d of listOf(c.decorators)) if (isObj(d)) decorate(d, w, out, at);
  return out;
}

// ---- trunks ------------------------------------------------------------------------------------------------

type Log = (x: number, y: number, z: number, axis?: 'x' | 'z') => boolean;
function trunkOf(t: Obj, w: World, [x, y, z]: Place, height: number, log: Log, free: (x: number, y: number, z: number) => boolean): Tip[] {
  const { r } = w, tips: Tip[] = [], tip = (a: number, b: number, c: number, more = 0, wide = false) => tips.push({ at: [a, b, c], more, wide });
  switch (typeOf(t).replace(/_trunk_placer$/, '')) {
    case 'giant': case 'mega_jungle': {
      for (let i = 0; i < height; i++) { log(x, y + i, z); if (i < height - 1) { log(x + 1, y + i, z); log(x + 1, y + i, z + 1); log(x, y + i, z + 1); } }
      tip(x, y + height, z, 0, true);
      if (typeOf(t) === 'mega_jungle_trunk_placer') for (let i = height - 2 - r.int(4); i > Math.floor(height / 2); i -= 2 + r.int(4)) {
        const turn = r.float() * Math.PI * 2;
        let a = 0, b = 0;
        for (let l = 0; l < 5; l++) { a = Math.trunc(1.5 + Math.cos(turn) * l); b = Math.trunc(1.5 + Math.sin(turn) * l); log(x + a, y + i - 3 + Math.trunc(l / 2), z + b); }
        tip(x + a, y + i, z + b, -2);
      }
      break;
    }
    case 'dark_oak': {
      const [dx, dz] = WAYS[r.int(4)], from = height - r.int(4), top = y + height - 1;
      let left = 2 - r.int(3), a = x, b = z;
      for (let i = 0; i < height; i++) { if (i >= from && left > 0) { a += dx; b += dz; left--; } if (free(a, y + i, b)) { log(a, y + i, b); log(a + 1, y + i, b); log(a, y + i, b + 1); log(a + 1, y + i, b + 1); } }
      tip(a, top, b, 0, true);
      for (let i = -1; i <= 2; i++) for (let k = -1; k <= 2; k++) if ((i < 0 || i > 1 || k < 0 || k > 1) && r.int(3) <= 0) { const n = r.int(3) + 2; for (let j = 0; j < n; j++) log(x + i, top - j - 1, z + k); tip(a + i, top, b + k); }
      break;
    }
    case 'forking': {
      const first = r.int(4), [dx, dz] = WAYS[first], from = height - r.int(4) - 1;
      let left = 3 - r.int(3), a = x, b = z, top: number | undefined;
      for (let i = 0; i < height; i++) { if (i >= from && left > 0) { a += dx; b += dz; left--; } if (log(a, y + i, b)) top = y + i + 1; }
      if (top !== undefined) tip(a, top, b, 1);
      const second = r.int(4);
      if (second !== first) {
        const [ex, ez] = WAYS[second], start = from - r.int(2) - 1;
        let more = 1 + r.int(3);
        a = x; b = z; top = undefined;
        for (let i = start; i < height && more > 0; i++, more--) if (i >= 1) { a += ex; b += ez; if (log(a, y + i, b)) top = y + i + 1; }
        if (top !== undefined) tip(a, top, b);
      }
      break;
    }
    case 'bending': {
      const [dx, dz] = WAYS[r.int(4)], n = height - 1, least = num(t.min_height_for_leaves) ?? 1;
      let a = x, b = z, c = y;
      for (let j = 0; j <= n; j++) { if (j + 1 >= n + r.int(2)) { a += dx; b += dz; } log(a, c, b); if (j >= least) tip(a, c, b); c++; }
      for (let l = 0, k = intOf(t.bend_length, r); l <= k; l++) { log(a, c, b); tip(a, c, b); a += dx; b += dz; }
      break;
    }
    case 'upwards_branching': {
      for (let i = 0; i < height; i++) {
        const at = y + i;
        if (log(x, at, z) && i < height - 1 && r.float() < (num(t.place_branch_per_log_probability) ?? 0)) {
          const [dx, dz] = WAYS[r.int(4)], long = intOf(t.extra_branch_length, r), start = Math.max(0, long - intOf(t.extra_branch_length, r) - 1);
          let steps = intOf(t.extra_branch_steps, r), a = x, b = z, n = at + start;
          for (let p = start; p < height && steps > 0; p++, steps--) if (p >= 1) { a += dx; b += dz; n = at + p; if (log(a, at + p, b)) n = at + p + 1; tip(a, at + p, b); }
          if (n - at > 1) { tip(a, n, b); tip(a, n - 2, b); }
        }
        if (i === height - 1) tip(x, at + 1, z);
      }
      break;
    }
    case 'cherry': {
      const range = obj(t.branch_start_offset_from_top), low = num(range.min_inclusive) ?? 0, high = num(range.max_inclusive) ?? 0;
      const j = Math.max(0, height - 1 + r.between(low, high)), count = intOf(t.branch_count, r, 1);
      let k = Math.max(0, height - 1 + r.between(low, high - 1));
      if (k >= j) k++;
      const n = count === 3 ? height : count >= 2 ? Math.max(j, k) + 1 : j + 1, way = r.int(4);
      for (let i = 0; i < n; i++) log(x, y + i, z);
      if (count === 3) tip(x, y + n, z);
      const branch = (way: number, from: number, inside: boolean) => {
        const [dx, dz] = WAYS[way], axis = dx ? 'x' as const : 'z' as const, end = height - 1 + intOf(t.branch_end_offset_from_top, r), further = inside || end < from, long = intOf(t.branch_horizontal_length, r) + (further ? 1 : 0), to = [x + dx * long, y + end, z + dz * long];
        let a = x, b = y + from, c = z;
        for (let i = 0; i < (further ? 2 : 1); i++) { a += dx; c += dz; log(a, b, c, axis); }
        const up = to[1] > b ? 1 : -1;
        for (let guard = 0; guard < 99; guard++) {
          const left = Math.abs(to[0] - a) + Math.abs(to[1] - b) + Math.abs(to[2] - c);
          if (!left) break;
          const rises = r.float() < Math.abs(to[1] - b) / left;
          if (rises) b += up; else { a += dx; c += dz; }
          log(a, b, c, rises ? undefined : axis);
        }
        tip(to[0], to[1] + 1, to[2]);
      };
      branch(way, j, j < n - 1);
      if (count >= 2) branch((way + 2) % 4, k, k < n - 1);
      break;
    }
    case 'fancy': return fancy(w, [x, y, z], height, log, free);
    case 'poplar': {
      // Its branches go up beside it.
      const above = intOf(t.trunk_height_above_branches, r), first = r.int(4);
      for (let i = 0; i < height; i++) log(x, y + i, z);
      for (let n = Math.min(4, intOf(t.branch_amount, r, 1)), i = 0; i < n; i++) { const [dx, dz] = WAYS[(first + i) % 4], at = Math.max(1, height - above - 1 - r.int(3)); log(x + dx, y + at, z + dz, dx ? 'x' : 'z'); }
      tip(x, y + height, z);
      break;
    }
    default: {
      const wide = Math.max(1, intOf(t.trunk_width, r, 1));
      for (let i = 0; i < height; i++) for (let a = 0; a < wide; a++) for (let b = 0; b < wide; b++) log(x + a, y + i, z + b);
      tip(x, y + height, z, 0, wide === 2);
    }
  }
  return tips;
}
/** The large oak: limbs from the trunk to where there are leaves. */
function fancy({ r }: World, [x, y, z]: Place, given: number, log: Log, free: (x: number, y: number, z: number) => boolean): Tip[] {
  const n = given + 2, clear = Math.floor(n * 0.618), many = Math.min(1, Math.floor(1.382 + (n / 13) ** 2)), top = y + clear;
  const limb = (from: Place, to: Place, real: boolean): boolean => {
    if (!real && from.every((v, i) => v === to[i])) return true;
    const d = to.map((v, i) => v - from[i]), steps = Math.max(...d.map(Math.abs));
    for (let j = 0; j <= steps; j++) {
      const p = d.map((v, i) => from[i] + Math.floor(0.5 + (steps ? (j * v) / steps : 0)));
      if (real) { const a = Math.abs(p[0] - from[0]), b = Math.abs(p[2] - from[2]), m = Math.max(a, b); log(p[0], p[1], p[2], m > 0 ? (a === m ? 'x' : 'z') : undefined); } else if (!free(p[0], p[1], p[2])) return false;
    }
    return true;
  };
  const shape = (j: number) => { if (j < n * 0.3) return -1; const f = n / 2, g = f - j; return (g === 0 ? f : Math.abs(g) >= f ? 0 : Math.sqrt(f * f - g * g)) * 0.5; };
  const ends: { at: Place; base: number }[] = [{ at: [x, y + n - 5, z], base: top }];
  for (let j = n - 5; j >= 0; j--) {
    const f = shape(j);
    if (f < 0) continue;
    for (let i = 0; i < many; i++) {
      const far = f * (r.float() + 0.328), turn = r.float() * 2 * Math.PI, at: Place = [x + Math.floor(far * Math.sin(turn) + 0.5), y + j - 1, z + Math.floor(far * Math.cos(turn) + 0.5)];
      if (!limb(at, [at[0], at[1] + 5, at[2]], false)) continue;
      const low = at[1] - Math.hypot(x - at[0], z - at[2]) * 0.381, base = low > top ? top : Math.trunc(low);
      if (limb([x, base, z], at, false)) ends.push({ at, base });
    }
  }
  limb([x, y, z], [x, y + clear, z], true);
  const kept = ends.filter((e) => e.base - y >= n * 0.2);
  for (const e of ends) if (!(e.at[0] === x && e.at[2] === z && e.at[1] === e.base) && e.base - y >= n * 0.2) limb([x, e.base, z], e.at, true);
  return kept.map((e) => ({ at: e.at, more: 0, wide: false }));
}

// ---- leaves ------------------------------------------------------------------------------------------------

function foliageHeight(f: Obj, { r }: World, height: number): number {
  switch (typeOf(f).replace(/_foliage_placer$/, '')) {
    case 'acacia': return 0;
    case 'dark_oak': return 4;
    case 'mega_pine': return intOf(f.crown_height, r);
    case 'spruce': return Math.max(4, height - intOf(f.trunk_height, r));
    case 'random_spread': return intOf(f.foliage_height, r, 1);
    default: return intOf(f.height, r);
  }
}
const foliageRadius = (f: Obj, { r }: World, trunk: number) => intOf(f.radius, r) + (typeOf(f) === 'pine_foliage_placer' ? r.int(Math.max(trunk + 1, 1)) : 0);
function foliageOf(f: Obj, { r }: World, { at: [x, y0, z], more, wide }: Tip, tall: number, radius: number, leaf: (x: number, y: number, z: number) => boolean, isSet: (x: number, y: number, z: number) => boolean) {
  const off = intOf(f.offset, r), w = wide ? 1 : 0, corner: Cut = (a, _, c, R) => a === R && c === R && R > 0, round: Cut = (a, _, c, R) => a + c >= 7 || a * a + c * c > R * R;
  const row = (R: number, y: number, cut: Cut, base = y0, signed?: (dx: number, dz: number) => boolean) => { for (let i = -R; i <= R + w; i++) for (let k = -R; k <= R + w; k++) { if (signed?.(i, k)) continue; const a = wide ? Math.min(Math.abs(i), Math.abs(i - 1)) : Math.abs(i), c = wide ? Math.min(Math.abs(k), Math.abs(k - 1)) : Math.abs(k); if (!cut(a, y, c, R)) leaf(x + i, base + y, z + k); } };
  switch (typeOf(f).replace(/_foliage_placer$/, '')) {
    case 'bush': for (let i = off; i >= off - tall; i--) row(radius + more - 1 - i, i, (a, _, c, R) => a === R && c === R && r.int(2) === 0); break;
    case 'fancy': for (let i = off; i >= off - tall; i--) row(radius + (i !== off && i !== off - tall ? 1 : 0), i, (a, _, c, R) => (a + 0.5) ** 2 + (c + 0.5) ** 2 > R * R); break;
    case 'acacia': { const cut: Cut = (a, y, c, R) => (y === 0 ? (a > 1 || c > 1) && a !== 0 && c !== 0 : a === R && c === R && R > 0), base = y0 + off; row(radius + more, -1 - tall, cut, base); row(radius - 1, -tall, cut, base); row(radius + more - 1, 0, cut, base); break; }
    case 'dark_oak': {
      const cut: Cut = (a, y, c, R) => (y === -1 && !wide ? a === R && c === R : y === 1 ? a + c > R * 2 - 2 : false), base = y0 + off, whole = (R: number, y: number) => row(R, y, cut, base, y === 0 && wide ? (i, k) => (i === -R || i >= R) && (k === -R || k >= R) : undefined);
      if (wide) { whole(radius + 2, -1); whole(radius + 3, 0); whole(radius + 2, 1); if (r.bool()) whole(radius, 2); } else { whole(radius + 2, -1); whole(radius + 1, 0); }
      break;
    }
    case 'jungle': for (let n = wide ? tall : 1 + r.int(2), k = off; k >= off - n; k--) row(radius + more + 1 - k, k, round); break;
    case 'mega_pine': { let was = 0; for (let j = y0 - tall + off; j <= y0 + off; j++) { const k = y0 - j, l = radius + more + Math.floor((k / (tall || 1)) * 3.5); row(k > 0 && l === was && (j & 1) === 0 ? l + 1 : l, 0, round, j); was = l; } break; }
    case 'pine': { let i = 0; for (let j = off; j >= off - tall; j--) { row(i, j, corner); if (i >= 1 && j === off - tall + 1) i--; else if (i < radius + more) i++; } break; }
    case 'spruce': { let i = r.int(2), j = 1, k = 0; for (let l = off; l >= -tall; l--) { row(i, l, corner); if (i >= j) { i = k; k = 1; j = Math.min(j + 1, radius + more); } else i++; } break; }
    case 'random_spread': for (let n = num(f.leaf_placement_attempts) ?? 0; n > 0; n--) leaf(x + r.int(radius) - r.int(radius), y0 + r.int(tall) - r.int(tall), z + r.int(radius) - r.int(radius)); break;
    case 'cherry': {
      const R = radius + more - 1, base = y0 + off, hole = num(f.corner_hole_chance) ?? 0, cut: Cut = (a, y, c, R) => (y === -1 && (a === R || c === R) && r.float() < (num(f.wide_bottom_layer_hole_chance) ?? 0) ? true : R > 2 ? (a === R && c === R) || (a + c > R * 2 - 2 && r.float() < hole) : a === R && c === R && r.float() < hole);
      const hangs = (R: number, y: number) => {
        row(R, y, cut, base);
        for (let n = 0; n < 4; n++) {
          const [dx, dz] = WAYS[n], [ex, ez] = WAYS[(n + 1) % 4], out = ex + ez > 0 ? R + w : R;
          for (let l = -R; l < R + w; l++) { const a = x + ex * out + dx * l, c = z + ez * out + dz * l, b = base + y - 1; if (isSet(a, b + 1, c) && r.float() <= (num(f.hanging_leaves_chance) ?? 0) && leaf(a, b, c) && r.float() <= (num(f.hanging_leaves_extension_chance) ?? 0)) leaf(a, b - 1, c); }
        }
      };
      row(R - 2, tall - 3, cut, base); row(R - 1, tall - 4, cut, base);
      for (let j = tall - 5; j >= 0; j--) row(R, j, cut, base);
      hangs(R, -1); hangs(R - 1, -2);
      break;
    }
    case 'poplar': {
      // A flat ball, with holes at its side.
      const holes = num(f.side_hole_chance) ?? 0, mid = tall / 2;
      for (let j = 0; j <= tall; j++) { const R = Math.max(1, Math.round((radius + more) * Math.sqrt(Math.max(0, 1 - ((j - mid) / (mid + 0.8)) ** 2)))); row(R, off + 1 - j, (a, _, c, R) => a * a + c * c > R * R + 0.5 || (a * a + c * c > (R - 1) ** 2 && r.float() < holes)); }
      break;
    }
    default: for (let i = off; i >= off - tall; i--) row(Math.max(radius + more - 1 - Math.trunc(i / 2), 0), i, (a, y, c, R) => a === R && c === R && (r.int(2) === 0 || y === 0));
  }
}

// ---- roots -------------------------------------------------------------------------------------------------

function roots(c: Obj, w: World, from: Place, trunk: Place, free: (x: number, y: number, z: number) => boolean, put: (p: Place, b: Block | undefined) => void) {
  const { r, space } = w, m = obj(c.mangrove_root_placement), wide = num(m.max_root_width) ?? 8, long = num(m.max_root_length) ?? 15, skew = num(m.random_skew_chance) ?? 0, all: Place[] = [[trunk[0], trunk[1] - 1, trunk[2]]];
  const can = (p: Place) => free(...p) || (p[1] >= from[1] - 3 && among(m.can_grow_through, space.get(...p)));
  for (const [dx, dz] of WAYS) {
    const list: Place[] = [], first: Place = [trunk[0] + dx, trunk[1], trunk[2] + dz];
    const go = ([x, y, z]: Place, depth: number): boolean => {
      if (depth === long || list.length > long) return false;
      const far = Math.abs(x - trunk[0]) + Math.abs(y - trunk[1]) + Math.abs(z - trunk[2]), below: Place = [x, y - 1, z], next: Place = [x + dx, y, z + dz];
      const to: Place[] = far > wide - 3 && far <= wide ? (r.float() < skew ? [below, [next[0], next[1] - 1, next[2]]] : [below]) : far > wide || r.float() < skew ? [below] : r.bool() ? [next] : [below];
      for (const p of to) if (can(p)) { list.push(p); if (!go(p, depth + 1)) return false; }
      return true;
    };
    go(first, 0);
    all.push(first, ...list);
  }
  for (const p of all) {
    const there = space.get(...p), above = obj(c.above_root_placement);
    put(p, provided(among(m.muddy_roots_in, there) ? m.muddy_roots_provider : c.root_provider, w, p));
    if (c.above_root_placement && r.float() < (num(above.above_root_placement_chance) ?? 0) && isAir(space.get(p[0], p[1] + 1, p[2]))) put([p[0], p[1] + 1, p[2]], provided(above.above_root_provider, w, p));
  }
}

// ---- what is put on a tree ---------------------------------------------------------------------------------

function decorate(d: Obj, w: World, tree: Tree, origin: Place) {
  const { r, space } = w, chance = num(d.probability) ?? 0, air = (x: number, y: number, z: number) => isAir(space.get(x, y, z)), set = (x: number, y: number, z: number, b: Block | undefined) => { if (b) space.set(x, y, z, b); }, sorted = [...tree.logs].sort((a, b) => a[1] - b[1]), low = sorted[0]?.[1] ?? origin[1];
  const vine = (x: number, y: number, z: number, way: number) => set(x, y, z, block('vine', { [NAMES[way]]: 'true' })), shuffled = <T,>(l: T[]) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const k = r.int(i + 1); [a[i], a[k]] = [a[k], a[i]]; } return a; };
  switch (typeOf(d)) {
    case 'trunk_vine': for (const [x, y, z] of sorted) WAYS.forEach(([dx, dz], n) => { if (r.int(3) > 0 && air(x + dx, y, z + dz)) vine(x + dx, y, z + dz, (n + 2) % 4); }); break;
    case 'leave_vine': for (const [x, y, z] of [...tree.leaves]) WAYS.forEach(([dx, dz], n) => { if (r.float() >= chance || !air(x + dx, y, z + dz)) return; for (let j = 0; j < 5 && air(x + dx, y - j, z + dz); j++) vine(x + dx, y - j, z + dz, (n + 2) % 4); }); break;
    case 'cocoa': if (r.float() < chance) for (const [x, y, z] of sorted) if (y - low <= 2) WAYS.forEach(([dx, dz], n) => { if (r.float() <= 0.25 && air(x + dx, y, z + dz)) set(x + dx, y, z + dz, block('cocoa', { age: String(r.int(3)), facing: NAMES[(n + 2) % 4] })); }); break;
    case 'beehive': {
      if (r.float() >= chance || !tree.logs.length) break;
      const leaves = tree.leaves.map((p) => p[1]), at = leaves.length ? Math.max(Math.min(...leaves) - 1, low + 1) : Math.min(low + 1 + r.int(3), sorted.at(-1)![1]), found = shuffled(tree.logs.filter((p) => p[1] === at).flatMap(([x, y, z]) => WAYS.slice(1).map(([a, b]): Place => [x + a, y, z + b]))).find(([x, y, z]) => air(x, y, z) && air(x, y, z + 1));
      if (found) set(...found, block('bee_nest', { facing: 'south' }));
      break;
    }
    case 'alter_ground': {
      const circle = (x: number, y: number, z: number) => { for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) if (Math.abs(i) !== 2 || Math.abs(k) !== 2) for (let j = 2; j >= -3; j--) { const b = space.get(x + i, y + j, z + k); if (/dirt|grass_block|podzol|moss_block/.test(b.id)) { set(x + i, y + j, z + k, provided(d.provider, w, [x + i, y + j, z + k])); break; } if (!isAir(b) && j < 0) break; } };
      for (const [x, y, z] of (tree.roots.length ? tree.roots : tree.logs).filter((p) => p[1] === low)) { circle(x - 1, y, z - 1); circle(x + 2, y, z - 1); circle(x - 1, y, z + 2); circle(x + 2, y, z + 2); for (let i = 0; i < 5; i++) { const n = r.int(64), a = n % 8, b = Math.floor(n / 8); if (a === 0 || a === 7 || b === 0 || b === 7) circle(x - 3 + a, y, z - 3 + b); } }
      break;
    }
    case 'attached_to_leaves': {
      const near: Place[] = [], ways = listOf(d.directions).map(String), R = num(d.exclusion_radius_xz) ?? 0, H = num(d.exclusion_radius_y) ?? 0;
      for (const [x, y, z] of shuffled(tree.leaves)) {
        const v = DIRECTIONS[ways[r.int(ways.length)]];
        if (!v) break;
        const p: Place = [x + v[0], y + v[1], z + v[2]];
        if (near.some((q) => Math.abs(q[0] - p[0]) <= R && Math.abs(q[1] - p[1]) <= H && Math.abs(q[2] - p[2]) <= R) || r.float() >= chance) continue;
        let room = true;
        for (let i = 1; i <= (num(d.required_empty_blocks) ?? 1) && room; i++) room = air(x + v[0] * i, y + v[1] * i, z + v[2] * i);
        if (room) { near.push(p); set(...p, provided(d.block_provider, w, p)); }
      }
      break;
    }
    case 'attached_to_logs': { const ways = listOf(d.directions).map(String); for (const [x, y, z] of shuffled(tree.logs)) { const name = ways[r.int(ways.length)], v = DIRECTIONS[name]; if (v && r.float() <= chance && air(x + v[0], y + v[1], z + v[2])) set(x + v[0], y + v[1], z + v[2], provided(d.block_provider, w, [x + v[0], y + v[1], z + v[2]])); } break; }
    case 'place_on_ground': {
      const base = (tree.roots.length ? tree.roots : tree.logs).filter((p) => p[1] === low), R = num(d.radius) ?? 2, H = num(d.height) ?? 1;
      if (!base.length) break;
      const xs = base.map((p) => p[0]), zs = base.map((p) => p[2]);
      for (let n = num(d.tries) ?? 128; n > 0; n--) { const x = r.between(Math.min(...xs) - R, Math.max(...xs) + R), y = r.between(low - H, low + H), z = r.between(Math.min(...zs) - R, Math.max(...zs) + R); if (air(x, y, z) && !isSoft(space.get(x, y - 1, z)) && !isLeaf(space.get(x, y - 1, z))) set(x, y, z, provided(d.block_state_provider, w, [x, y, z])); }
      break;
    }
    case 'pale_moss': {
      const hang = ([x, y, z]: Place) => { let n = 0; while (n < 8 && air(x, y - n, z)) { const last = r.float() < 0.5 || !air(x, y - n - 1, z); set(x, y - n, z, block('pale_hanging_moss', { tip: String(last) })); n++; if (last) break; } };
      for (const [list, p] of [[tree.logs, num(d.trunk_probability) ?? 0], [tree.leaves, num(d.leaves_probability) ?? 0]] as const) for (const [x, y, z] of list) if (r.float() < p && air(x, y - 1, z)) hang([x, y - 1, z]);
      if (r.float() < (num(d.ground_probability) ?? 0)) for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) if (i * i + k * k < 14 + r.int(6)) { const x = origin[0] + i, z = origin[2] + k; set(x, low - 1, z, block('pale_moss_block')); if (air(x, low, z) && r.float() < 0.3) set(x, low, z, block('pale_moss_carpet')); }
      break;
    }
    case 'creaking_heart': { if (r.float() >= chance) break; const log = (x: number, y: number, z: number) => /_log$/.test(space.get(x, y, z).id), at = shuffled(tree.logs).find(([x, y, z]) => Object.values(DIRECTIONS).every(([a, b, c]) => log(x + a, y + b, z + c))); if (at) set(...at, block('creaking_heart', { axis: 'y', creaking_heart_state: 'dormant', natural: 'true' })); break; }
    case 'shelf_mushroom': for (const [x, y, z] of sorted) { const n = r.int(4), [dx, dz] = WAYS[n]; if (r.float() < chance && air(x + dx, y, z + dz)) set(x + dx, y, z + dz, block('shelf_mushroom', { facing: NAMES[n] })); } break;
  }
}
/** A log that lies beside its stump. */
export function fallTree(c: Obj, w: World, [x, y, z]: Place) {
  const { r, space } = w, trunk = (p: Place, axis?: string) => { const b = provided(c.trunk_provider, w, p); if (b) space.set(...p, axis ? { ...b, p: { ...b.p, axis } } : b); }, stump: Tree = { height: 1, logs: [[x, y, z]], leaves: [], roots: [] }, lying: Tree = { height: 1, logs: [], leaves: [], roots: [] };
  trunk([x, y, z]);
  const [dx, dz] = WAYS[r.int(4)], far = 2 + r.int(2);
  for (let i = 0, n = intOf(c.log_length, r, 4) - 2; i < Math.max(1, n); i++) { const p: Place = [x + dx * (far + i), y, z + dz * (far + i)]; if (!isSoft(space.get(...p))) break; trunk(p, dx ? 'x' : 'z'); lying.logs.push(p); }
  for (const d of listOf(c.stump_decorators)) if (isObj(d)) decorate(d, w, stump, [x, y, z]);
  for (const d of listOf(c.log_decorators)) if (isObj(d)) decorate(d, w, lying, [x, y, z]);
}
