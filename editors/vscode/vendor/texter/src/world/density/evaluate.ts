/** What a density function is at a place of a world, as the game computes it. Nothing of the page here. */
import { full } from '../../item/core/data.ts';
import { isObj, items, num, type Obj, type Val } from '../../item/core/value.ts';
import * as N from '../noise/core.ts';
import { endNoise, Perlin, Random, seedOf } from '../noise/math.ts';
import { curveAt, kindOf, pointsOf, read, type Form, type Point } from './core.ts';

export interface World {
  form: Form; version: string; seed: string;
  /** The files that functions name, by their IDs. */
  functionOf(id: string): Val | undefined; noiseOf(id: string): Obj | undefined;
  /** How many blocks apart the places are that are asked for: what is upscaled from smaller cells needs no smoothing then. */
  step?: number;
}
export type At = (x: number, y: number, z: number) => number;
export interface Compiled { at: At; /** The same at all heights. */ flat: boolean }
export interface Problem { kind: 'function' | 'noise' | 'cycle' | 'kind' | 'rule'; id: string }

const of = (value: number): Compiled => ({ at: () => value, flat: true });
/** Keeps the last value: many functions are asked for the same place more than once, and flat ones for every height of it. */
function kept(c: Compiled): Compiled {
  let X = NaN, Y = NaN, Z = NaN, value = 0;
  return { flat: c.flat, at: c.flat ? (x, y, z) => { if (x !== X || z !== Z) { value = c.at(x, y, z); X = x; Z = z; } return value; } : (x, y, z) => { if (x !== X || y !== Y || z !== Z) { value = c.at(x, y, z); X = x; Y = y; Z = z; } return value; } };
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ONE: Record<string, (d: number) => number> = {
  abs: Math.abs, square: (d) => d * d, cube: (d) => d * d * d, sqrt: Math.sqrt, log: Math.log, reciprocal: (d) => 1 / d, invert: (d) => 1 / d, negate: (d) => -d, sign: Math.sign,
  squeeze: (d) => { const c = clamp(d, -1, 1); return c / 2 - (c * c * c) / 24; }, half_negative: (d) => (d > 0 ? d : d * 0.5), quarter_negative: (d) => (d > 0 ? d : d * 0.25),
};
const ROUND: Record<string, (d: number) => number> = { floor: Math.floor, ceil: Math.ceil, round: Math.round, truncate: Math.trunc };
const RARITY = { type_1: (d: number) => (d < -0.5 ? 0.75 : d < 0 ? 1 : d < 0.5 ? 1.5 : 2), type_2: (d: number) => (d < -0.75 ? 0.5 : d < -0.5 ? 0.75 : d < 0.5 ? 1 : d < 0.75 ? 2 : 3) };
/** What the values of the cells around a place count, by how far into its cell it is. */
const WEIGHTS: Record<string, (t: number) => [number, number][]> = {
  nearest_neighbor: () => [[0, 1]],
  interpolate_linear: (t) => (t ? [[0, 1 - t], [1, t]] : [[0, 1]]),
  interpolate_cosine: (t) => { const s = (1 - Math.cos(t * Math.PI)) / 2; return t ? [[0, 1 - s], [1, s]] : [[0, 1]]; },
  interpolate_cubic: (t) => (t ? [[-1, ((-t + 2) * t - 1) * t / 2], [0, ((3 * t - 5) * t * t + 2) / 2], [1, ((-3 * t + 4) * t + 1) * t / 2], [2, ((t - 1) * t * t) / 2]] : [[0, 1]]),
  b_spline_cubic: (t) => [[-1, (1 - t) ** 3 / 6], [0, (3 * t ** 3 - 6 * t * t + 4) / 6], [1, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6], [2, t ** 3 / 6]],
};

export function compile(node: Val, world: World): Compiled & { problems: Problem[] } {
  const { form } = world, problems: Problem[] = [], files = new Map<string, Compiled>(), open = new Set<string>();
  const bad = (kind: Problem['kind'], id: string) => { if (!problems.some((p) => p.kind === kind && p.id === id)) problems.push({ kind, id }); return of(0); };
  let ends: ((x: number, z: number) => number) | undefined;

  function noise(v: Val | undefined): N.Sampler {
    const id = typeof v === 'string' ? full(v) : 'minecraft:inline', json = isObj(v) ? v : world.noiseOf(id);
    if (!json) { bad('noise', id); return () => 0; }
    return N.sampler(N.read(json, world.version), id, world.seed);
  }
  function ref(id: string): Compiled {
    const known = files.get(id);
    if (known) return known;
    if (open.has(id)) return bad('cycle', id);
    const v = world.functionOf(id);
    if (v === undefined || v === null) return bad('function', id);
    open.add(id);
    const c = kept(make(v));
    open.delete(id);
    files.set(id, c);
    return c;
  }
  const flatAll = (...c: Compiled[]) => c.every((x) => x.flat);

  function make(v: Val | undefined): Compiled {
    if (typeof v === 'string') return ref(full(v));
    if (!isObj(v)) return of(num(v) ?? 0);
    const kind = kindOf(v), get = (key: string) => read(v, key, form), part = (key: string) => make(get(key)), n = (key: string, or = 0) => num(get(key)) ?? or;
    if (ONE[kind]) { const a = part('input'), f = ONE[kind]; return { at: (x, y, z) => f(a.at(x, y, z)), flat: a.flat }; }
    if (ROUND[kind]) { const a = part('input'), m = get('multiple') === undefined ? of(1) : part('multiple'), f = ROUND[kind]; return { at: (x, y, z) => { const k = m.at(x, y, z), d = a.at(x, y, z); return k === 0 ? d : f(d / k) * k; }, flat: flatAll(a, m) }; }
    switch (kind) {
      case 'constant': return of(n('value'));
      case 'add': case 'sub': case 'mul': case 'div': case 'min': case 'max': {
        const a = part('left'), b = part('right'), flat = flatAll(a, b);
        const f: Record<string, At> = {
          add: (x, y, z) => a.at(x, y, z) + b.at(x, y, z), sub: (x, y, z) => a.at(x, y, z) - b.at(x, y, z),
          mul: (x, y, z) => { const d = a.at(x, y, z); return d === 0 ? 0 : d * b.at(x, y, z); }, div: (x, y, z) => { const d = a.at(x, y, z); return d === 0 ? 0 : d / b.at(x, y, z); },
          min: (x, y, z) => Math.min(a.at(x, y, z), b.at(x, y, z)), max: (x, y, z) => Math.max(a.at(x, y, z), b.at(x, y, z)),
        };
        return { at: f[kind], flat };
      }
      case 'clamp': { const a = part('input'), low = n('min'), high = n('max', 1); return { at: (x, y, z) => clamp(a.at(x, y, z), low, high), flat: a.flat }; }
      case 'pow': { const a = part('base'), b = part('exponent'); return { at: (x, y, z) => a.at(x, y, z) ** b.at(x, y, z), flat: flatAll(a, b) }; }
      case 'lerp': { const t = part('alpha'), a = part('first'), b = part('second'); return { at: (x, y, z) => { const k = t.at(x, y, z); return k === 0 ? a.at(x, y, z) : k === 1 ? b.at(x, y, z) : a.at(x, y, z) * (1 - k) + b.at(x, y, z) * k; }, flat: flatAll(t, a, b) }; }
      case 'noise': case 'shifted_noise': {
        const s = noise(get('noise')), xz = n('xz_scale', 1), ys = n('y_scale', 1), [a, b, c] = ['shift_x', 'shift_y', 'shift_z'].map((k) => (get(k) === undefined ? of(0) : part(k)));
        return kept({ at: (x, y, z) => s(x * xz + a.at(x, y, z), y * ys + b.at(x, y, z), z * xz + c.at(x, y, z)), flat: ys === 0 && flatAll(a, b, c) });
      }
      case 'shift': { const s = noise(get('noise')); return { at: (x, y, z) => s(x / 4, y / 4, z / 4) * 4, flat: false }; }
      case 'shift_a': { const s = noise(get('noise')); return kept({ at: (x, _, z) => s(x / 4, 0, z / 4) * 4, flat: true }); }
      case 'shift_b': { const s = noise(get('noise')); return kept({ at: (x, _, z) => s(z / 4, x / 4, 0) * 4, flat: true }); }
      case 'weird_scaled_sampler': { const a = part('input'), s = noise(get('noise')), rarity = RARITY[get('rarity_value_mapper') === 'type_2' ? 'type_2' : 'type_1']; return { at: (x, y, z) => { const d = rarity(a.at(x, y, z)); return d * Math.abs(s(x / d, y / d, z / d)); }, flat: false }; }
      case 'old_blended_noise': return blended(v, world.seed);
      case 'end_islands': case 'end_outer_islands': {
        ends ??= endNoise(seedOf(world.seed));
        const islands = ends;
        return kept({ flat: true, at: (bx, _, bz) => {
          const x = Math.floor(bx / 8), z = Math.floor(bz / 8), x0 = Math.trunc(x / 2), z0 = Math.trunc(z / 2);
          let f = clamp(100 - Math.sqrt(x * x + z * z) * 8, -100, 80);
          for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
            const X = x0 + i, Z = z0 + j;
            if (X * X + Z * Z <= 4096 || islands(X, Z) >= -0.9) continue;
            const a = (x % 2) - i * 2, b = (z % 2) - j * 2;
            f = Math.max(f, clamp(100 - Math.sqrt(a * a + b * b) * (((Math.abs(X) * 3439 + Math.abs(Z) * 147) % 13) + 9), -100, 80));
          }
          return (f - 8) / 128;
        } });
      }
      case 'gradient': case 'y_clamped_gradient': {
        const old = kind !== 'gradient', axis = old ? 'y' : get('axis'), from = old ? n('from_y') : anchor(get('from_coordinate')), to = old ? n('to_y') : anchor(get('to_coordinate')), a = n('from_value'), b = n('to_value'), wide = to - from, tiling = get('tiling');
        const f = (c: number) => {
          let d = c - from;
          if (tiling === 'repeat') d = ((d % wide) + wide) % wide;
          else if (tiling === 'mirrored_repeat') { const k = Math.floor(d / wide), l = d - k * wide; d = k & 1 ? wide - l : l; }
          const t = d / wide;
          return t < 0 ? a : t > 1 ? b : a + t * (b - a);
        };
        return axis === 'x' ? { at: (x) => f(x), flat: true } : axis === 'z' ? { at: (_, __, z) => f(z), flat: true } : { at: (_, y) => f(y), flat: false };
      }
      case 'distance_to_point': {
        const [a, b, c] = (get('point') === undefined ? [] : items(get('point')!) ?? []).map((x) => num(x) ?? 0).concat(0, 0, 0), metric = get('metric');
        const f = (x: number, y: number, z: number) => (metric === 'euclidean_squared' ? x * x + y * y + z * z : metric === 'manhattan' ? x + y + z : metric === 'chebyshev' ? Math.max(x, y, z) : Math.sqrt(x * x + y * y + z * z));
        return { at: (x, y, z) => f(Math.abs(x - a), Math.abs(y - b), Math.abs(z - c)), flat: false };
      }
      case 'slice': { const a = part('input'), c = n('coordinate'), axis = get('axis'); return axis === 'x' ? { at: (_, y, z) => a.at(c, y, z), flat: a.flat } : axis === 'z' ? { at: (x, y) => a.at(x, y, c), flat: a.flat } : kept({ at: (x, _, z) => a.at(x, c, z), flat: true }); }
      case 'domain_warp': { const a = part('input'), [p, q, r] = ['offset_x', 'offset_y', 'offset_z'].map((k) => (get(k) === undefined ? of(0) : part(k))); return { at: (x, y, z) => a.at(x + p.at(x, y, z), y + q.at(x, y, z), z + r.at(x, y, z)), flat: a.flat && flatAll(p, r) }; }
      case 'find_top_surface': {
        const a = part('density'), top = part('upper_bound'), low = n('lower_bound'), high = Math.max(1, n('cell_height', 1));
        return kept({ flat: top.flat, at: (x, y, z) => { for (let h = Math.floor(top.at(x, y, z) / high) * high; h >= low; h -= high) if (a.at(x, h, z) > 0) return h; return low; } });
      }
      case 'range_choice': { const a = part('input'), low = n('min_inclusive'), high = n('max_exclusive', 1), b = part('when_in_range'), c = part('when_out_of_range'); return { at: (x, y, z) => { const d = a.at(x, y, z); return d >= low && d < high ? b.at(x, y, z) : c.at(x, y, z); }, flat: flatAll(a, b, c) }; }
      case 'interval_select': {
        const a = part('input'), limits = (Array.isArray(v.thresholds) ? v.thresholds : []).map((x) => num(x) ?? 0), f = (Array.isArray(v.functions) ? v.functions : []).map(make);
        if (!f.length) return of(0);
        return { at: (x, y, z) => { const d = a.at(x, y, z), i = limits.findIndex((l) => d < l); return f[Math.min(f.length - 1, i < 0 ? limits.length : i)].at(x, y, z); }, flat: flatAll(a, ...f) };
      }
      case 'spline': return spline(v.spline);
      case 'cache': case 'cache_once': case 'cache_2d': case 'cache_all_in_cell': return kept(part('input'));
      case 'flat_cache': { const a = part('input'); return kept({ at: (x, _, z) => a.at(Math.floor(x / 4) * 4, 0, Math.floor(z / 4) * 4), flat: true }); }
      case 'interpolated': { const xz = { mode: 'interpolate_linear', cell_size: n('cell_size_xz', 4) }; return upscale(part('input'), xz, { mode: 'interpolate_linear', cell_size: n('cell_size_y', 8) }, xz); }
      case 'upscale': return upscale(part('input'), v.x, v.y, v.z);
      // Without structures and chunks of older versions around.
      case 'blend_density': return part('input');
      case 'blend_alpha': return of(1);
      case 'blend_offset': case 'beardifier': return of(0);
      default: return bad('kind', kind || '?');
    }
  }
  /** A height, which may be told from the bottom or the top of the Overworld. */
  function anchor(v: Val | undefined): number {
    if (!isObj(v)) return num(v) ?? 0;
    return num(v.absolute) ?? (v.above_bottom !== undefined ? -64 + (num(v.above_bottom) ?? 0) : v.below_top !== undefined ? 319 - (num(v.below_top) ?? 0) : v.relative_to_sea_level !== undefined ? 63 + (num(v.relative_to_sea_level) ?? 0) : 0);
  }
  function spline(v: Val | undefined): Compiled {
    if (!isObj(v)) return of(num(v) ?? 0);
    const c = make(v.coordinate), points = pointsOf(v), inner = new Map<Val, Compiled>(points.filter((p) => isObj(p.value)).map((p) => [p.value, spline(p.value)]));
    // Only the points on both sides of the place are asked.
    return { at: (x, y, z) => curveAt(points as Point[], c.at(x, y, z), (p) => inner.get(p)?.at(x, y, z) ?? num(p) ?? 0), flat: flatAll(c, ...inner.values()) };
  }
  function upscale(a: Compiled, X: Val | undefined, Y: Val | undefined, Z: Val | undefined): Compiled {
    const axis = (v: Val | undefined) => { const size = Math.max(1, (isObj(v) ? num(v.cell_size) : undefined) ?? 1), mode = isObj(v) && typeof v.mode === 'string' ? v.mode : 'interpolate_linear'; return { size, w: size === 1 ? WEIGHTS.nearest_neighbor : WEIGHTS[mode] ?? WEIGHTS.interpolate_linear }; };
    const [p, q, r] = [axis(X), axis(Y), axis(Z)];
    if ((world.step ?? 1) >= Math.max(p.size, q.size, r.size)) return a;
    let columns = new Map<number, Map<number, number>>(), I = NaN, K = NaN, near: (Map<number, number> | undefined)[] = [];
    const cell = (di: number, j: number, dk: number) => {
      const id = di * 8 + dk + 9;
      let c = near[id];
      if (!c) { const key = (I + di + 2 ** 25) * 2 ** 26 + K + dk + 2 ** 25; c = columns.get(key); if (!c) { if (columns.size > 20000) columns = new Map(); columns.set(key, (c = new Map())); } near[id] = c; }
      let v = c.get(j);
      if (v === undefined) c.set(j, (v = a.at((I + di) * p.size, j * q.size, (K + dk) * r.size)));
      return v;
    };
    return { flat: a.flat, at: (x, y, z) => {
      const i = Math.floor(x / p.size), j = Math.floor(y / q.size), k = Math.floor(z / r.size), us = p.w(x / p.size - i), vs = q.w(y / q.size - j), ws = r.w(z / r.size - k);
      if (i !== I || k !== K) { I = i; K = k; near = []; }
      let sum = 0;
      for (const [di, u] of us) for (const [dk, w] of ws) for (const [dj, t] of vs) sum += u * w * t * cell(di, j + dj, dk);
      return sum;
    } };
  }
  const done = make(node);
  return { ...done, problems };
}

const terrain = new Map<string, Perlin[]>();
/** The noise the terrain was made of before 1.18, which is still part of it. */
function blended(v: Obj, seed: string): Compiled {
  let layers = terrain.get(seed);
  if (!layers) {
    const random = Random.of(seedOf(seed)).named()('minecraft:terrain');
    if (terrain.size > 20) terrain.clear();
    // The least and the most, 16 octaves each, and what chooses between them, 8; the most frequent first.
    terrain.set(seed, (layers = Array.from({ length: 40 }, () => new Perlin(random))));
  }
  const n = (k: string, or: number) => num(v[k]) ?? or, xz = 684.412 * n('xz_scale', 1), ys = 684.412 * n('y_scale', 1), xf = n('xz_factor', 80), yf = n('y_factor', 160), smear = ys * n('smear_scale_multiplier', 8), all = layers;
  const stack = (from: number, count: number, wide: number, amplitude: number): At => (x, y, z) => { let sum = 0, f = 1, k = amplitude / (2 ** count - 1); for (let i = 0; i < count; i++) { sum += k * all[from + i].at(x * f, y * f, z * f, wide * f); f /= 2; k *= 2; } return sum; };
  const low = stack(0, 16, smear, 0.99998474), high = stack(16, 16, smear, 0.99998474), main = stack(32, 8, smear / yf, 12.75);
  return { flat: false, at: (bx, by, bz) => {
    const x = bx * xz, y = by * ys, z = bz * xz, t = clamp(main(x / xf, y / yf, z / xf) + 0.5, 0, 1);
    return t === 0 ? low(x, y, z) : t === 1 ? high(x, y, z) : low(x, y, z) * (1 - t) + high(x, y, z) * t;
  } };
}
