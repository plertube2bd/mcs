/** Puts features into a space, each kind as the game does, or nearly so. Nothing of the page here. */
import { compareVersions, full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { chancesOf, choose, floatOf, heightsOf, intOf, listOf, oneOf, typeOf, weights } from './numbers.ts';
import { AIR, among, block, isAir, isFluid, isLeaf, isSoft, provided, stateOf, tagged, test, type Block, type Place, type World } from './space.ts';
import { fallTree, growTree } from './tree.ts';

/** From this version on the values of a feature are beside its type. */
export const INLINE = '26.3';
export const inline = (version: string) => compareVersions(version, INLINE) >= 0;
export const configOf = (v: Obj): Obj => (isObj(v.config) ? v.config : v);
/** A feature that is named or written out, with its placement if it has one. */
export function resolved(ref: Val | undefined, w: Pick<World, 'lib'>, bare = false): Obj | undefined { const v = typeof ref === 'string' ? (bare ? undefined : w.lib.placed(full(ref))) ?? w.lib.feature(full(ref)) : ref; return isObj(v) ? v : undefined; }
const WAYS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const, FACES = ['north', 'east', 'south', 'west'], SIX: Record<string, Place> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] };
/** Two blocks high. */
const TALL = /(^|:)(tall_grass|large_fern|sunflower|lilac|rose_bush|peony|tall_seagrass|small_dripleaf|pitcher_plant|tall_dry_grass_double)$/;

/** Puts a feature at a place, or one with a placement at all places that it gives; whether something came of it. */
export function build(ref: Val | undefined, w: World, at: Place, bare = false): boolean {
  if ((w.deep ?? 0) > 14) return false;
  const v = resolved(ref, w, bare), next: World = { ...w, deep: (w.deep ?? 0) + 1 };
  if (!v) return false;
  if (!('type' in v)) { let any = false; for (const p of placesOf(v.placement, next, at)) any = build(v.feature, next, p, true) || any; return any; }
  return kinds(typeOf(v), configOf(v), next, at);
}

// ---- where they are put ------------------------------------------------------------------------------------

/** All places that a list of placement modifiers gives, one after the other. `seen`: how many there are after each. */
export function placesOf(list: Val | undefined, w: World, from: Place, seen?: number[]): Place[] {
  let at: Place[] = [from];
  for (const [i, m] of listOf(list).entries()) {
    if (isObj(m)) at = at.flatMap((p) => placed(m, w, p));
    if (at.length > 20000) at = at.slice(0, 20000);
    if (seen) seen[i] = (seen[i] ?? 0) + at.length;
  }
  return at;
}
const noise = (x: number, z: number, factor: number) => Math.sin((x / factor) * 3.1 + Math.sin((z / factor) * 2.3) * 1.7) * Math.cos((z / factor) * 2.7 - (x / factor) * 0.9);
const times = (n: number, p: Place): Place[] => Array.from({ length: Math.max(0, Math.min(8192, Math.floor(n))) }, () => p);
function placed(m: Obj, w: World, [x, y, z]: Place): Place[] {
  const { r, space } = w, here: Place = [x, y, z], one = (is: boolean): Place[] => (is ? [here] : []);
  switch (typeOf(m)) {
    case 'count': return times(intOf(m.count, r), here);
    case 'rarity_filter': return one(r.float() < 1 / Math.max(1, num(m.chance) ?? 1));
    case 'random_chance': return one(r.float() < (num(m.chance) ?? 0));
    case 'in_square': return [[x + r.int(16), y, z + r.int(16)]];
    case 'height_range': { const c = heightsOf(m.height, w.span); return c ? [[x, oneOf(c, r), z]] : []; }
    case 'heightmap': return [[x, space.top(x, z), z]];
    case 'count_on_every_layer': return times(intOf(m.count, r), here).map(() => { const a = x + r.int(16), b = z + r.int(16); return [a, space.top(a, b), b] as Place; });
    case 'noise_threshold_count': return times(noise(x, z, 200) < (num(m.noise_level) ?? 0) ? num(m.below_noise) ?? 0 : num(m.above_noise) ?? 0, here);
    case 'noise_based_count': return times(Math.ceil((noise(x, z, num(m.noise_factor) || 1) + (num(m.noise_offset) ?? 0)) * (num(m.noise_to_count_ratio) ?? 0)), here);
    case 'offset': return [[x + intOf(m.x, r), y + intOf(m.y, r), z + intOf(m.z, r)]];
    case 'random_offset': return [[x + intOf(m.xz_spread, r), y + intOf(m.y_spread, r), z + intOf(m.xz_spread, r)]];
    case 'cuboid': {
      const X = intOf(m.xz_size, r, 1), Z = intOf(m.xz_size, r, 1), Y = intOf(m.y_size, r, 1), out: Place[] = [];
      for (let i = 0; i < X; i++) for (let j = 0; j < Y; j++) for (let k = 0; k < Z; k++) { const ends = [i === 0 || i === X - 1, j === 0 || j === Y - 1, k === 0 || k === Z - 1].filter(Boolean).length; if ((ends > 0 || m.include_interior !== false) && (ends < 2 || m.include_edges !== false)) out.push([x + i, y + j, z + k]); }
      return out;
    }
    case 'fixed_placement': return listOf(m.positions).flatMap((p): Place[] => { const [a, b, c] = listOf(p).map((n) => num(n) ?? 0); return a >> 4 === x >> 4 && c >> 4 === z >> 4 ? [[a, b, c]] : []; });
    case 'environment_scan': {
      const step = m.direction_of_search === 'up' ? 1 : -1, most = num(m.max_steps) ?? 1;
      if (m.allowed_search_condition !== undefined && !test(m.allowed_search_condition, w, here)) return [];
      for (let i = 0; i < most; i++) { const p: Place = [x, y + i * step, z]; if (test(m.target_condition, w, p)) return [p]; if (m.allowed_search_condition !== undefined && !test(m.allowed_search_condition, w, [x, y + (i + 1) * step, z])) break; }
      return one(false).concat(test(m.target_condition, w, [x, y + most * step, z]) ? [[x, y + most * step, z]] : []);
    }
    case 'block_predicate_filter': return one(test(m.predicate, w, here));
    case 'surface_relative_threshold_filter': { const top = space.surface; return one(y >= top + (num(m.min_inclusive) ?? -1e9) && y <= top + (num(m.max_inclusive) ?? 1e9)); }
    case 'surface_water_depth_filter': { let n = 0; while (isFluid(space.get(x, space.surface - 1 - n, z))) n++; return one(n <= (num(m.max_water_depth) ?? 0)); }
    case 'randomly_selected': { const all = listOf(m.placements), p = all[r.int(all.length)]; return isObj(p) ? placed(p, w, here) : []; }
    // Those that depend on the biome or on what is not known here.
    default: return [here];
  }
}

// ---- the kinds ---------------------------------------------------------------------------------------------

/** The blob of an ore: balls along a line, of which those within others are left out. Gives each block of it once. */
export function oreBlob(size: number, w: World, [x, y, z]: Place, put: (p: Place) => void) {
  const { r } = w, turn = r.float() * Math.PI, far = size / 8, a = [x + Math.sin(turn) * far, y + r.int(3) - 2, z + Math.cos(turn) * far], b = [x - Math.sin(turn) * far, y + r.int(3) - 2, z - Math.cos(turn) * far], balls: number[][] = [];
  for (let i = 0; i < size; i++) { const t = i / size, s = (r.float() * size) / 16; balls.push([...a.map((v, k) => v + (b[k] - v) * t), ((Math.sin(Math.PI * t) + 1) * s + 1) / 2]); }
  for (let i = 0; i < size - 1; i++) if (balls[i][3] > 0) for (let k = i + 1; k < size; k++) if (balls[k][3] > 0) { const [p, q] = [balls[i], balls[k]], d = [0, 1, 2, 3].map((n) => p[n] - q[n]); if (d[3] ** 2 > d[0] ** 2 + d[1] ** 2 + d[2] ** 2) { if (d[3] > 0) q[3] = -1; else p[3] = -1; } }
  const seen = new Set<string>();
  for (const [bx, by, bz, R] of balls) if (R >= 0) for (let i = Math.floor(bx - R); i <= Math.floor(bx + R); i++) { const p = (i + 0.5 - bx) / R; if (p * p < 1) for (let j = Math.floor(by - R); j <= Math.floor(by + R); j++) { const q = (j + 0.5 - by) / R; if (p * p + q * q < 1) for (let k = Math.floor(bz - R); k <= Math.floor(bz + R); k++) { const s = (k + 0.5 - bz) / R; if (p * p + q * q + s * s < 1) { const key = `${i} ${j} ${k}`; if (!seen.has(key)) { seen.add(key); put([i, j, k]); } } } } }
}
/** Whether a rule test is true for a block. */
export function matches(t: Val | undefined, b: Block, y: number, w: World): boolean {
  if (!isObj(t)) return true;
  const kind = typeof t.predicate_type === 'string' ? short(t.predicate_type) : '';
  switch (kind) {
    case 'all_of': return listOf(t.rules).every((x) => matches(x, b, y, w));
    case 'any_of': return listOf(t.rules).some((x) => matches(x, b, y, w));
    case 'not': return !matches(t.rule, b, y, w);
    case 'block_match': return full(String(t.block)) === b.id;
    case 'random_block_match': return full(String(t.block)) === b.id && w.r.float() < (num(t.probability) ?? 0);
    case 'blockstate_match': return stateOf(t.block_state)?.id === b.id;
    case 'random_blockstate_match': return stateOf(t.block_state)?.id === b.id && w.r.float() < (num(t.probability) ?? 0);
    case 'tag_match': return tagged(String(t.tag), b);
    case 'height_match': return y >= (num(t.min_inclusive) ?? -1e9) && y <= (num(t.max_inclusive) ?? 1e9);
    default: return true;
  }
}
function kinds(kind: string, c: Obj, w: World, [x, y, z]: Place): boolean {
  const { r, space } = w, set = (a: number, b: number, c: number, s: Block | undefined) => { if (s) space.set(a, b, c, s); return !!s; }, get = (a: number, b: number, c: number) => space.get(a, b, c), give = (v: Val | undefined, a: number, b: number, c: number) => provided(v, w, [a, b, c]), state = (v: Val | undefined, or: string) => stateOf(v) ?? block(or), air = (a: number, b: number, c: number) => isAir(get(a, b, c)), soft = (a: number, b: number, c: number) => isSoft(get(a, b, c));
  const near = (R: number, f: (i: number, j: number, k: number) => void, H = R) => { for (let i = -R; i <= R; i++) for (let j = -H; j <= H; j++) for (let k = -R; k <= R; k++) f(i, j, k); };
  const plant = (b: Block | undefined, a: number, y: number, c: number) => { if (!b) return false; if (TALL.test(b.id) && b.p?.half !== 'upper') { if (!soft(a, y + 1, c)) return false; set(a, y, c, { ...b, p: { ...b.p, half: 'lower' } }); return set(a, y + 1, c, { ...b, p: { ...b.p, half: 'upper' } }); } return set(a, y, c, b); };
  switch (kind) {
    // One of several, or all of them.
    case 'random_selector': { for (const f of listOf(c.features)) if (isObj(f) && r.float() < (num(f.chance) ?? 0)) return build(f.feature, w, [x, y, z]); return build(c.default, w, [x, y, z]); }
    case 'weighted_random_selector': return build(choose(r, weights(c.features)), w, [x, y, z]);
    case 'simple_random_selector': { const all = listOf(c.features); return build(all[r.int(all.length)], w, [x, y, z]); }
    case 'random_boolean_selector': return build(r.bool() ? c.feature_true : c.feature_false, w, [x, y, z]);
    case 'sequence': { for (const f of Array.isArray(c.features) ? c.features : [c.features]) if (!build(f, w, [x, y, z])) return false; return true; }
    case 'overlay': { let any = false; for (const f of Array.isArray(c.features) ? c.features : [c.features]) any = build(f, w, [x, y, z]) || any; return any; }

    case 'ore': case 'no_surface_ore': case 'scattered_ore': {
      const size = num(c.size) ?? 0, targets = listOf(c.targets).filter(isObj), gone = num(c.discard_chance_on_air_exposure) ?? 0;
      const put = ([a, b, d]: Place) => { const there = get(a, b, d); if (isAir(there)) return; for (const t of targets) if (matches(t.target, there, b, w)) { if (gone > 0 && (gone >= 1 || r.float() < gone) && Object.values(SIX).some(([i, j, k]) => air(a + i, b + j, d + k))) continue; set(a, b, d, stateOf(t.state)); return; } };
      if (kind !== 'scattered_ore') oreBlob(size, w, [x, y, z], put);
      else for (let i = 0, n = r.int(size + 1); i < n; i++) { const m = Math.min(i, 7), off = () => Math.round((r.float() - r.float()) * m); put([x + off(), y + off(), z + off()]); }
      return true;
    }
    case 'replace_single_block': { for (const t of listOf(c.targets)) if (isObj(t) && matches(t.target, get(x, y, z), y, w)) return set(x, y, z, stateOf(t.state)); return false; }
    case 'emerald_ore': return set(x, y, z, stateOf(c.state));

    case 'tree': return !!growTree(c, w, [x, y, z]);
    case 'fallen_tree': fallTree(c, w, [x, y, z]); return true;
    case 'root_system': {
      let top = y;
      while (top < y + (num(c.root_column_max_height) ?? 1) && !test(c.allowed_tree_position, w, [x, top, z]) && top < space.surface) top++;
      if (!build(c.feature, w, [x, top, z])) return false;
      const R = num(c.root_radius) ?? 3;
      for (let b = y; b < top; b++) { set(x, b, z, give(c.root_state_provider, x, b, z)); if (b < top - 1) for (let n = num(c.root_placement_attempts) ?? 0; n > 0; n--) { const a = x + r.int(R) - r.int(R), d = z + r.int(R) - r.int(R); if (!soft(a, b, d)) set(a, b, d, give(c.root_state_provider, a, b, d)); } }
      const H = num(c.hanging_root_radius) ?? 3, V = num(c.hanging_roots_vertical_span) ?? 1;
      for (let n = num(c.hanging_root_placement_attempts) ?? 0; n > 0; n--) { const a = x + r.int(H) - r.int(H), b = y + r.int(V) - r.int(V), d = z + r.int(H) - r.int(H); if (air(a, b, d) && !soft(a, b + 1, d)) set(a, b, d, give(c.hanging_root_state_provider, a, b, d)); }
      return true;
    }
    case 'huge_brown_mushroom': case 'huge_red_mushroom': {
      const n = (r.int(3) + 4) * (r.int(12) ? 1 : 2), R = num(c.foliage_radius) ?? 2, red = kind === 'huge_red_mushroom', cap = (a: number, b: number, d: number, sides: Record<string, boolean>) => { const s = give(c.cap_provider, a, b, d); if (soft(a, b, d)) set(a, b, d, s && /mushroom_block/.test(s.id) ? { ...s, p: { ...s.p, ...Object.fromEntries(Object.entries(sides).map(([k, v]) => [k, String(v)])) } } : s); };
      if (!red) near(R, (i, _, k) => { const w0 = i === -R, e = i === R, n0 = k === -R, s = k === R, a = w0 || e, b = n0 || s; if (a && b) return; cap(x + i, y + n, z + k, { west: w0 || (b && i === 1 - R), east: e || (b && i === R - 1), north: n0 || (a && k === 1 - R), south: s || (a && k === R - 1), up: true, down: false }); }, 0);
      else for (let j = n - 3; j <= n; j++) { const Q = j < n ? R : R - 1, m = R - 2; near(Q, (i, _, k) => { const a = Math.abs(i) === Q, b = Math.abs(k) === Q; if (j >= n || a !== b) cap(x + i, y + j, z + k, { up: j >= n - 1, west: i < -m, east: i > m, north: k < -m, south: k > m, down: false }); }, 0); }
      for (let j = 0; j < n; j++) set(x, y + j, z, give(c.stem_provider, x, y + j, z));
      return true;
    }
    case 'huge_fungus': {
      let n = r.between(4, 13);
      if (r.int(12) === 0) n *= 2;
      const stem = state(c.stem_state, 'crimson_stem'), hat = state(c.hat_state, 'nether_wart_block'), lamp = state(c.decor_state, 'shroomlight'), thick = c.planted !== true && r.float() < 0.06 ? 1 : 0, wart = /nether_wart/.test(hat.id);
      for (let i = -thick; i <= thick; i++) for (let k = -thick; k <= thick; k++) { const corner = thick && Math.abs(i) === thick && Math.abs(k) === thick; for (let j = 0; j < n; j++) if (soft(x + i, y + j, z + k) && (!corner || r.float() < 0.1)) set(x + i, y + j, z + k, stem); }
      const deep = Math.min(r.int(1 + Math.floor(n / 3)) + 5, n), from = n - deep;
      for (let j = from; j <= n; j++) {
        let R = j < n - r.int(3) ? 2 : 1;
        if (deep > 8 && j < from + 4) R = 3;
        if (thick) R++;
        for (let i = -R; i <= R; i++) for (let k = -R; k <= R; k++) {
          const a = Math.abs(i) === R, b = Math.abs(k) === R, inside = !a && !b && j !== n, corner = a && b, low = j < from + 3, [X, Y, Z] = [x + i, y + j, z + k];
          if (!soft(X, Y, Z)) continue;
          const hatted = (p: number, q: number, s: number) => { if (r.float() < p) set(X, Y, Z, lamp); else if (r.float() < q) { set(X, Y, Z, hat); if (r.float() < s) vines(X, Y, Z, wart); } };
          if (low) { if (!inside) { if (get(X, Y - 1, Z).id === hat.id) set(X, Y, Z, hat); else if (r.float() < 0.15) { set(X, Y, Z, hat); if (wart && r.int(11) === 0) vines(X, Y, Z, true); } } } else if (inside) hatted(0.1, 0.2, wart ? 0.1 : 0); else if (corner) hatted(0.01, 0.7, wart ? 0.083 : 0); else hatted(5e-4, 0.98, wart ? 0.07 : 0);
        }
      }
      return true;
      function vines(a: number, b: number, d: number, on: boolean) { if (!on) return; for (let j = 1, m = 1 + r.int(5); j <= m && air(a, b - j, d); j++) set(a, b - j, d, block(j === m || !air(a, b - j - 1, d) ? 'weeping_vines' : 'weeping_vines_plant')); }
    }
    case 'chorus_plant': {
      const stalk = (a: number, b: number, d: number) => set(a, b, d, block('chorus_plant')), clear = (a: number, b: number, d: number, but?: number) => WAYS.every(([i, k], n) => n === but || air(a + i, b, d + k));
      const go = (a: number, b: number, d: number, deep: number) => { const n = r.int(4) + 1 + (deep === 0 ? 1 : 0); for (let j = 0; j < n; j++) { if (!clear(a, b + j + 1, d)) return; stalk(a, b + j + 1, d); } let on = false; if (deep < 4) for (let m = r.int(4) + (deep === 0 ? 1 : 0); m > 0; m--) { const q = r.int(4), [i, k] = WAYS[q], [A, D] = [a + i, d + k]; if (Math.abs(A - x) < 8 && Math.abs(D - z) < 8 && air(A, b + n, D) && air(A, b + n - 1, D) && clear(A, b + n, D, (q + 2) % 4)) { on = true; stalk(A, b + n, D); go(A, b + n, D, deep + 1); } } if (!on) set(a, b + n, d, block('chorus_flower', { age: '5' })); };
      stalk(x, y, z); go(x, y, z, 0);
      // Each of them joins those beside it.
      for (const [key, b] of [...space.blocks]) if (b.id === 'minecraft:chorus_plant') { const [a, h, d] = [Math.floor(key / 4194304) - 1024, (Math.floor(key / 2048) % 2048) - 1024, (key % 2048) - 1024]; set(a, h, d, block('chorus_plant', Object.fromEntries(Object.entries(SIX).map(([n, [i, j, k]]) => [n, String(/chorus/.test(get(a + i, h + j, d + k).id) || (n === 'down' && !soft(a, h - 1, d)))])))); }
      return true;
    }
    case 'bamboo': {
      const n = r.int(12) + 5;
      if (r.float() < (num(c.probability) ?? 0)) { const R = r.int(4) + 1; near(R, (i, _, k) => { if (i * i + k * k <= R * R && tagged('dirt', get(x + i, y - 1, z + k))) set(x + i, y - 1, z + k, block('podzol')); }, 0); }
      for (let j = 0; j < n; j++) set(x, y + j, z, block('bamboo', { age: '1', leaves: j >= n - 2 ? 'large' : j === n - 3 ? 'small' : 'none', stage: '0' }));
      return true;
    }

    // Single blocks and small groups.
    case 'simple_block': return plant(give(c.to_place, x, y, z), x, y, z);
    case 'random_patch': case 'flower': case 'no_bonemeal_flower': { const X = (num(c.xz_spread) ?? 7) + 1, Y = (num(c.y_spread) ?? 3) + 1; let any = false; for (let n = num(c.tries) ?? 128; n > 0; n--) any = build(c.feature, w, [x + r.int(X) - r.int(X), y + r.int(Y) - r.int(Y), z + r.int(X) - r.int(X)]) || any; return any; }
    case 'block_column': {
      const [i, j, k] = SIX[String(c.direction)] ?? SIX.up, layers = listOf(c.layers).filter(isObj), sizes = layers.map((l) => Math.min(384, intOf(l.height, r)));
      let room = 0;
      const all = sizes.reduce((a, b) => a + b, 0);
      while (room < all && (room === 0 || test(c.allowed_placement, w, [x + i * room, y + j * room, z + k * room]))) room++;
      for (let left = all - room, n = c.prioritize_tip === true ? 0 : sizes.length - 1; left > 0 && n >= 0 && n < sizes.length; n += c.prioritize_tip === true ? 1 : -1) { const cut = Math.min(sizes[n], left); sizes[n] -= cut; left -= cut; }
      let at = 0;
      layers.forEach((l, n) => { for (let m = 0; m < sizes[n]; m++, at++) set(x + i * at, y + j * at, z + k * at, give(l.provider, x + i * at, y + j * at, z + k * at)); });
      return at > 0;
    }
    case 'single_block_pillar': { const step = c.direction === 'down' ? -1 : 1; let b = y; for (let n = 0; n < 128 && test(c.can_replace, w, [x, b, z]) && (n === 0 || r.float() < (num(c.chance_to_continue) ?? 1)); n++, b += step) { set(x, b, z, give(c.block, x, b, z)); if (n > 24 && step > 0) { b += step; break; } } if (c.cap_feature !== undefined) build(c.cap_feature, w, [x, b - step, z]); return b !== y; }
    case 'block_pile': { const i = 2 + r.int(2), k = 2 + r.int(2); near(Math.max(i, k), (a, b, d) => { if (Math.abs(a) > i || Math.abs(d) > k || b < 0) return; const far = a * a + d * d; if ((far <= r.float() * 10 - r.float() * 6 || r.float() < 0.031) && air(x + a, y + b, z + d) && !soft(x + a, y + b - 1, z + d)) set(x + a, y + b, z + d, give(c.state_provider, x + a, y + b, z + d)); }, 1); return true; }
    case 'block_blob': case 'forest_rock': { let p = [x, y - 1, z]; for (let n = 0; n < 3; n++) { const [i, j, k] = [r.int(2), r.int(2), r.int(2)], f = (i + j + k) * 0.333 + 0.5; near(Math.max(i, k), (a, b, d) => { if (Math.abs(a) <= i && Math.abs(d) <= k && a * a + b * b + d * d <= f * f) set(p[0] + a, p[1] + b, p[2] + d, stateOf(c.state)); }, j); p = [p[0] - 1 + r.int(2), p[1] - r.int(2), p[2] - 1 + r.int(2)]; } return true; }
    case 'random_neighbor_spread': { let any = false; for (let n = Math.min(3000, intOf(c.attempts, r)); n > 0; n--) { const p: Place = [x + intOf(c.xz_offset, r), y + intOf(c.y_offset, r), z + intOf(c.xz_offset, r)]; if (!test(c.can_replace, w, p)) continue; const beside = Object.values(SIX).filter(([i, j, k]) => among(c.accepted_neighbors, get(p[0] + i, p[1] + j, p[2] + k))).length; if (beside === 1) any = set(...p, give(c.block, ...p)) || any; } return any; }
    case 'glowstone_blob': { set(x, y, z, block('glowstone')); for (let n = 0; n < 1500; n++) { const p: Place = [x + r.int(8) - r.int(8), y - r.int(12), z + r.int(8) - r.int(8)]; if (air(...p) && Object.values(SIX).filter(([i, j, k]) => get(p[0] + i, p[1] + j, p[2] + k).id === 'minecraft:glowstone').length === 1) set(...p, block('glowstone')); } return true; }
    case 'nether_forest_vegetation': { const X = num(c.spread_width) ?? 8, Y = num(c.spread_height) ?? 4; for (let n = 0; n < X * X; n++) { const a = x + r.int(X) - r.int(X), b = y + r.int(Y) - r.int(Y), d = z + r.int(X) - r.int(X); if (air(a, b, d) && !soft(a, b - 1, d)) plant(give(c.state_provider, a, b, d), a, b, d); } return true; }
    case 'twisting_vines': { const X = num(c.spread_width) ?? 8; for (let n = 0; n < X * X; n++) { const a = x + r.between(-X, X), d = z + r.between(-X, X), b = space.top(a, d); if (!air(a, b, d)) continue; let m = r.between(1, num(c.max_height) ?? 8); if (r.int(6) === 0) m *= 2; if (r.int(5) === 0) m = 1; for (let j = 0; j < m; j++) set(a, b + j, d, block(j === m - 1 ? 'twisting_vines' : 'twisting_vines_plant')); } return true; }
    case 'weeping_vines': { set(x, y, z, block('nether_wart_block')); for (let n = 0; n < 200; n++) { const p: Place = [x + r.int(6) - r.int(6), y + r.int(2) - r.int(5), z + r.int(6) - r.int(6)]; if (air(...p) && Object.values(SIX).filter(([i, j, k]) => /nether_wart_block/.test(get(p[0] + i, p[1] + j, p[2] + k).id)).length === 1) set(...p, block('nether_wart_block')); } for (let n = 0; n < 100; n++) { const [a, b, d] = [x + r.int(8) - r.int(8), y + r.int(2) - r.int(7), z + r.int(8) - r.int(8)]; if (!air(a, b, d) || !/nether_wart_block/.test(get(a, b + 1, d).id)) continue; let m = r.between(1, 8); if (r.int(6) === 0) m *= 2; if (r.int(5) === 0) m = 1; for (let j = 0; j < m && air(a, b - j, d); j++) set(a, b - j, d, block(j === m - 1 ? 'weeping_vines' : 'weeping_vines_plant')); } return true; }
    case 'vines': { for (const [n, [i, k]] of WAYS.entries()) if (!soft(x + i, y, z + k)) return set(x, y, z, block('vine', { [FACES[n]]: 'true' })); return false; }
    case 'multiface_growth': case 'glow_lichen': { const b = short(full(String(c.block ?? 'glow_lichen'))); set(x, y, z, block(b, { down: 'true' })); for (let n = 0; n < 9; n++) { const [a, d] = [x + r.int(3) - 1, z + r.int(3) - 1]; if (air(a, y, d) && r.float() < (num(c.chance_of_spreading) ?? 0.5)) set(a, y, d, block(b, { down: 'true' })); } return true; }
    case 'seagrass': return plant(block(r.float() < (num(c.probability) ?? 0) ? 'tall_seagrass' : 'seagrass'), x, y, z);
    case 'kelp': { const n = 1 + r.int(10); for (let j = 0; j <= n; j++) set(x, y + j, z, block(j === n ? 'kelp' : 'kelp_plant')); return true; }
    case 'sea_pickle': { for (let n = intOf(c.count, r); n > 0; n--) { const a = x + r.int(8) - r.int(8), d = z + r.int(8) - r.int(8); if (!soft(a, y - 1, d)) set(a, y, d, block('sea_pickle', { pickles: String(r.int(4) + 1), waterlogged: 'true' })); } return true; }
    case 'coral_tree': case 'coral_claw': case 'coral_mushroom': {
      const kind0 = ['tube', 'brain', 'bubble', 'fire', 'horn'][r.int(5)], coral = (a: number, b: number, d: number) => { if (c.feature !== undefined) return build(c.feature, w, [a, b, d]); set(a, b, d, block(kind0 + '_coral_block')); if (r.float() < 0.25 && air(a, b + 1, d)) set(a, b + 1, d, block(kind0 + '_coral', { waterlogged: 'true' })); return true; };
      if (kind === 'coral_mushroom') { const [i, j, k] = [r.int(3) + 3, r.int(3) + 3, r.int(3) + 3], deep = r.int(3) + 1; for (let a = 0; a <= i; a++) for (let b = 0; b <= j; b++) for (let d = 0; d <= k; d++) { const A = a === 0 || a === i, B = b === 0 || b === j, D = d === 0 || d === k; if (Number(A) + Number(B) + Number(D) === 1 && r.float() >= 0.1) coral(x + a, y + b - deep, z + d); } return true; }
      if (kind === 'coral_tree') { const n = r.int(3) + 1; for (let j = 0; j < n; j++) coral(x, y + j, z); const start = r.int(4); for (let m = r.int(3) + 2, q = 0; q < m; q++) { const [i, k] = WAYS[(start + q) % 4]; let [a, b, d] = [x + i, y + n, z + k]; for (let l = r.int(5) + 2, g = 0, u = 0; u < l; u++) { coral(a, b, d); g++; b++; if (u === 0 || (g >= 2 && r.float() < 0.25)) { a += i; d += k; g = 0; } } } return true; }
      coral(x, y, z); const way = r.int(4); for (const q of [way, (way + 1) % 4, (way + 3) % 4].slice(0, r.int(2) + 2)) { const [i, k] = WAYS[q], [I, K] = WAYS[way]; let [a, b, d] = [x + i, y, z + k]; for (let l = r.int(2) + 1; l > 0; l--) { coral(a, b, d); a += i; d += k; } for (let l = r.int(3) + 3, u = 0; u < l; u++) { b += u % 2; coral(a, b, d); a += I; d += K; if (r.float() < 0.25) b++; } } return true;
    }

    // The ground, and what is in it.
    case 'disk': case 'ice_patch': {
      const R = intOf(c.radius, r), H = num(c.half_height) ?? 1;
      near(R, (i, j, k) => { if (i * i + k * k > R * R) return; const p: Place = [x + i, y - 1 + j, z + k]; if (c.target !== undefined ? test(c.target, w, p) || tagged('dirt', get(...p)) : !soft(...p)) if (!soft(...p)) set(...p, c.state_provider !== undefined ? give(c.state_provider, ...p) ?? get(...p) : stateOf(c.state)); }, H);
      return true;
    }
    case 'vegetation_patch': case 'waterlogged_vegetation_patch': {
      const X = intOf(c.xz_radius, r) + 1, Z = intOf(c.xz_radius, r) + 1, roof = c.surface === 'ceiling', up = roof ? -1 : 1, wet = kind === 'waterlogged_vegetation_patch', spots: Place[] = [];
      for (let i = -X; i <= X; i++) for (let k = -Z; k <= Z; k++) {
        const a = Math.abs(i) === X, b = Math.abs(k) === Z;
        if ((a && b) || ((a || b) && r.float() > (num(c.extra_edge_column_chance) ?? 0))) continue;
        const top = roof ? y : space.top(x + i, z + k);
        if (Math.abs(top - y) > (num(c.vertical_range) ?? 1)) continue;
        for (let j = 1, n = intOf(c.depth, r, 1) + (r.float() < (num(c.extra_bottom_block_chance) ?? 0) ? 1 : 0); j <= n; j++) set(x + i, top - j * up, z + k, give(c.ground_state, x + i, top - j * up, z + k));
        spots.push([x + i, top, z + k]);
      }
      const inner = wet ? spots.filter(([a, b, d]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, k]) => spots.some((s) => s[0] === a + i && s[2] === d + k && s[1] === b))) : spots;
      if (wet) for (const [a, b, d] of inner) set(a, b - 1, d, block('water'));
      for (const p of inner) if (r.float() < (num(c.vegetation_chance) ?? 0)) build(c.vegetation_feature, w, wet ? [p[0], p[1] - 1, p[2]] : p);
      return spots.length > 0;
    }
    case 'delta_feature': { const has = r.float() < 0.9, i0 = has ? intOf(c.rim_size, r) : 0, k0 = has ? intOf(c.rim_size, r) : 0, X = intOf(c.size, r), Z = intOf(c.size, r), far = Math.max(X, Z); near(far, (i, _, k) => { if (Math.abs(i) > X || Math.abs(k) > Z || Math.abs(i) + Math.abs(k) > far) return; const b = space.top(x + i, z + k) - 1; if (has && i0 && k0) set(x + i, b, z + k, stateOf(c.rim)); if (Math.abs(i + i0) <= X && Math.abs(k + k0) <= Z && Math.abs(i + i0) + Math.abs(k + k0) <= far) set(x + i + i0, b, z + k + k0, stateOf(c.contents)); }, 0); return true; }
    case 'lake': {
      const inside = new Set<number>(), key = (i: number, j: number, k: number) => (i * 16 + k) * 8 + j, at = (i: number, j: number, k: number) => i >= 0 && i < 16 && k >= 0 && k < 16 && j >= 0 && j < 8 && inside.has(key(i, j, k));
      for (let n = r.int(4) + 4; n > 0; n--) { const [a, b, d] = [r.float() * 6 + 3, r.float() * 4 + 2, r.float() * 6 + 3], [p, q, s] = [r.float() * (16 - a - 2) + 1 + a / 2, r.float() * (8 - b - 4) + 2 + b / 2, r.float() * (16 - d - 2) + 1 + d / 2]; for (let i = 1; i < 15; i++) for (let k = 1; k < 15; k++) for (let j = 1; j < 7; j++) if (((i - p) / (a / 2)) ** 2 + ((j - q) / (b / 2)) ** 2 + ((k - s) / (d / 2)) ** 2 < 1) inside.add(key(i, j, k)); }
      const o = [x - 8, y - 4, z - 8], fluid = give(c.fluid, x, y, z) ?? stateOf(c.state);
      for (let i = 0; i < 16; i++) for (let k = 0; k < 16; k++) for (let j = 0; j < 8; j++) { if (at(i, j, k)) set(o[0] + i, o[1] + j, o[2] + k, j >= 4 ? AIR : fluid); else if (Object.values(SIX).some(([a, b, d]) => at(i + a, j + b, k + d)) && (j < 4 || r.int(2)) && !soft(o[0] + i, o[1] + j, o[2] + k)) { const b = give(c.barrier, x, y, z); if (b && !isAir(b)) set(o[0] + i, o[1] + j, o[2] + k, b); } }
      return true;
    }
    case 'spring_feature': { const f = state(c.state, 'water'); near(2, (i, j, k) => { if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2 && k <= 0) set(x + i, y + j, z + k, block(short(full(String(Array.isArray(c.valid_blocks) ? c.valid_blocks[0] ?? 'stone' : 'stone')).replace(/^#/, '')).replace(/.*replaceable.*/, 'stone'))); }); set(x, y, z, { id: f.id }); for (let j = 0; j <= 3; j++) set(x, y - j, z + 1, { id: f.id }); return true; }
    case 'geode': return geode(c, w, [x, y, z]);
    case 'underwater_magma': { const R = num(c.placement_radius_around_floor) ?? 1; near(R, (i, j, k) => { if (r.float() < (num(c.placement_probability_per_valid_position) ?? 0) && !soft(x + i, y - 1 + j, z + k)) set(x + i, y - 1 + j, z + k, block('magma_block')); }); return true; }
    case 'netherrack_replace_blobs': { const [X, Y, Z] = [intOf(c.radius, r), intOf(c.radius, r), intOf(c.radius, r)], far = Math.max(X, Y, Z); near(far, (i, j, k) => { if (Math.abs(i) <= X && Math.abs(j) <= Y && Math.abs(k) <= Z && Math.abs(i) + Math.abs(j) + Math.abs(k) <= far) set(x + i, y + j, z + k, stateOf(c.state)); }); return true; }
    case 'sculk_patch': { const n = Math.min(400, (num(c.charge_count) ?? 1) * Math.sqrt(num(c.amount_per_charge) ?? 1) * 1.6); let [a, d] = [x, z]; for (let i = 0; i < n; i++) { if (i % 24 === 0) [a, d] = [x, z]; a += r.int(3) - 1; d += r.int(3) - 1; const b = space.top(a, d); set(a, b - 1, d, block('sculk')); if (r.float() < 0.04 && air(a, b, d)) set(a, b, d, block(r.float() < 0.9 ? 'sculk_sensor' : 'sculk_shrieker')); } return true; }
    case 'crevasse': { const long = num(c.max_length) ?? 16, wide = num(c.max_width) ?? 4, deep = intOf(c.carve_depth, r, 6), full0 = intOf(c.fill_depth, r, 4); let turn = r.float() * 6.3, [a, d] = [x - Math.cos(turn) * long / 2, z - Math.sin(turn) * long / 2]; for (let n = 0; n <= long; n++) { const t = Math.sin((n / long) * Math.PI) ** (num(c.tapering) ?? 1), W = Math.max(0.6, (wide / 2) * t); near(Math.ceil(W), (i, _, k) => { if (i * i + k * k > W * W) return; const [A, D] = [Math.round(a + i), Math.round(d + k)], top = space.surface; for (let j = 1; j <= Math.max(1, Math.round(deep * (0.4 + 0.6 * t))); j++) set(A, top - j, D, j > deep - full0 ? give(c.fill_block, A, top - j, D) : AIR); }, 0); turn += (r.float() - 0.5) * 2 * (num(c.turn_factor) ?? 0) * (num(c.twistiness) ?? 1); a += Math.cos(turn); d += Math.sin(turn); } return true; }
    case 'projected_random_patchy_square': { const R = intOf(c.size, r, 1); near(R, (i, _, k) => { if (r.int(10) >= 10 - Math.abs(i) * Math.abs(k)) return; let b = y; for (let n = num(c.max_projection_height) ?? 0; n > 0 && test(c.project_through, w, [x + i, b - 1, z + k]); n--) b--; if (air(x + i, b, z + k)) set(x + i, b, z + k, give(c.block, x + i, b, z + k)); }, 0); return true; }

    // Columns, spikes and islands.
    case 'spike': case 'ice_spike': {
      const s = c.state !== undefined ? stateOf(c.state)! : block('packed_ice'), n = r.int(4) + 7, R = Math.floor(n / 4) + r.int(2), Y = y + r.int(4) + (R > 1 && r.int(60) === 0 ? 10 + r.int(30) : 0);
      for (let j = 0; j < n; j++) { const f = (1 - j / n) * R, m = Math.ceil(f); near(m, (i, _, k) => { const a = Math.abs(i) - 0.25, b = Math.abs(k) - 0.25; if (((i === 0 && k === 0) || a * a + b * b <= f * f) && ((Math.abs(i) !== m && Math.abs(k) !== m) || r.float() <= 0.75)) { set(x + i, Y + j, z + k, s); if (j !== 0 && m > 1) set(x + i, Y - j, z + k, s); } }, 0); }
      const Q = Math.max(0, Math.min(1, R - 1)); near(Q, (i, _, k) => { for (let b = Y - 1; b >= y - 3; b--) set(x + i, b, z + k, s); }, 0);
      return true;
    }
    case 'iceberg': {
      const s = state(c.state, 'packed_ice'), dome = r.float() > 0.7, n = dome ? r.int(6) + 6 : r.int(15) + 3 + (r.float() > 0.9 ? r.int(19) + 7 : 0), low = Math.min(n + r.int(11), 18), R = 11, snow = (b: number) => (b > 0 && r.float() < 0.35 + b / 60 ? block('snow_block') : s), a = R - r.int(4), turn = r.float() * 3.14;
      for (let i = -R; i < R; i++) for (let k = -R; k < R; k++) { const u = i * Math.cos(turn) + k * Math.sin(turn), v = -i * Math.sin(turn) + k * Math.cos(turn); for (let j = 0; j < n; j++) { const q = dome ? a * (1 - (j / n) ** 2) : a * (1 - j / n) * 0.85; if (u * u + (v * v) / 0.45 < q * q - r.float() * 2) set(x + i, y + j, z + k, snow(j)); } for (let j = 1; j < low; j++) { const q = a * (1 - (j / low) ** 1.4); if (u * u + (v * v) / 0.45 < q * q - r.float() * 2) set(x + i, y - j, z + k, s); } }
      return true;
    }
    case 'blue_ice': { set(x, y, z, block('blue_ice')); for (let n = 0; n < 200; n++) { const j = r.int(5) - r.int(6), m = 3 + (j < 2 ? Math.trunc(j / 2) : 0); if (m < 1) continue; const p: Place = [x + r.int(m) - r.int(m), y + j, z + r.int(m) - r.int(m)]; if (get(...p).id !== 'minecraft:blue_ice' && Object.values(SIX).some(([a, b, d]) => get(p[0] + a, p[1] + b, p[2] + d).id === 'minecraft:blue_ice')) set(...p, block('blue_ice')); } return true; }
    case 'basalt_columns': case 'stepped_column_cluster': { const n = intOf(c.height, r, 1), wide = r.float() < 0.9, m = Math.min(n, wide ? 5 : 8), old = kind === 'basalt_columns'; for (let q = old ? (wide ? 50 : 15) : intOf(c.column_count, r, 15); q > 0; q--) { const reach = old ? m : intOf(c.cluster_reach, r, m), a = x + r.between(-reach, reach), d = z + r.between(-reach, reach), left = n - Math.abs(a - x) - Math.abs(d - z); if (left < 0) continue; const R = old ? intOf(c.reach, r) : intOf(c.column_reach ?? c.reach, r, 1); near(R, (i, _, k) => { const far = Math.abs(i) + Math.abs(k); if (far > R) return; const b = space.surface; for (let j = 0; j <= left - Math.floor(far / 2) && j < 24; j++) if (soft(a + i, b + j, d + k)) set(a + i, b + j, d + k, c.block !== undefined ? give(c.block, a + i, b + j, d + k) : block('basalt', { axis: 'y' })); }, 0); } return true; }
    case 'basalt_pillar': { let top = y; for (; top < y + 14; top++) { set(x, top, z, block('basalt', { axis: 'y' })); for (const [i, k] of WAYS) if (r.int(10) !== 0 || top < y + 2) if (r.float() < 0.5 - (top - y) * 0.05) set(x + i, top, z + k, block('basalt', { axis: 'y' })); } return true; }
    case 'dripstone_cluster': case 'speleothem_cluster': {
      const R = intOf(c.radius, r, 4), R2 = intOf(c.radius, r, 4), tall = intOf(c.height, r, 4), dense = floatOf(c.density, r, 0.5), base = state(c.base_block, 'dripstone_block'), tip = state(c.pointed_block, 'pointed_dripstone'), room = Math.min(num(c.floor_to_ceiling_search_range) ?? 12, 14), ceiling = y + room, mode = isObj(c.placement_options) ? String(c.placement_options.placement_mode ?? '') : '';
      for (let i = -R; i <= R; i++) for (let k = -R2; k <= R2; k++) {
        const far = Math.hypot(i / Math.max(R, 1), k / Math.max(R2, 1)), edge = Math.min(R - Math.abs(i), R2 - Math.abs(k)), odds = Math.min(1, Math.max(num(c.chance_of_speleothem_at_max_distance_from_center ?? c.chance_of_dripstone_column_at_max_distance_from_center) ?? 0.1, (edge / Math.max(1, num(c.max_distance_from_edge_affecting_chance_of_speleothem ?? c.max_distance_from_edge_affecting_chance_of_dripstone_column) ?? 3))));
        if (far > 1.05 || r.float() > odds) continue;
        const thick = intOf(c.speleothem_block_layer_thickness ?? c.dripstone_block_layer_thickness, r, 2), long = () => (r.float() > dense ? 0 : Math.max(0, Math.min(tall, Math.round(r.normal(tall * (1 - far * 0.8), (num(c.height_deviation) ?? 3) / 2)))));
        for (const [on, from, up] of [[mode !== 'ceiling_only', y, 1], [mode !== 'floor_only', ceiling, -1]] as const) { if (!on) continue; for (let j = 0; j < thick; j++) set(x + i, from - up * (j + 1), z + k, base); pointed(space.set.bind(space), tip, x + i, from, z + k, up, Math.min(long(), Math.floor(room / 2) - 1)); }
      }
      return true;
    }
    case 'pointed_dripstone': case 'speleothem': { const tip = state(c.pointed_block, 'pointed_dripstone'), base = state(c.base_block, 'dripstone_block'); set(x, y - 1, z, base); for (const [i, k] of WAYS) if (r.float() < (num(c.chance_of_directional_spread) ?? 0.7)) { set(x + i, y - 1, z + k, base); if (r.float() < (num(c.chance_of_spread_radius2) ?? 0.5)) set(x + i * 2, y - 1, z + k * 2, base); } pointed(space.set.bind(space), tip, x, y, z, 1, r.float() < (num(c.chance_of_taller_generation ?? c.chance_of_taller_dripstone) ?? 0.2) ? 2 : 1); return true; }
    case 'large_dripstone': case 'large_speleothem': {
      const room = Math.min(num(c.floor_to_ceiling_search_range) ?? 30, 24), base = state(c.base_block, 'dripstone_block'), most = Math.max(1, Math.trunc(room * (num(c.max_column_radius_to_cave_height_ratio) ?? 0.33))), span = chancesOf(isObj(c.column_radius) && c.column_radius.source !== undefined ? c.column_radius.source : c.column_radius), low = span?.from ?? 3, R = r.between(low, Math.max(low, Math.min(most, low + (span?.of.length ?? 1) - 1))), wind = floatOf(c.wind_speed, r), way = r.float() * Math.PI * 2;
      const cone = (from: number, up: number, blunt: number, scale: number, windy: boolean) => { for (let i = -R; i <= R; i++) for (let k = -R; k <= R; k++) { const far = Math.hypot(i, k); if (far > R) continue; const f = Math.max(far, blunt), t = (f / R) * 0.384, tall = Math.max(0, scale * (0.75 * t ** (4 / 3) - t ** (2 / 3) - Math.log(t) / 3) * R / 0.384); for (let j = -1; j < Math.min(tall, room); j++) { const s = windy ? wind * (up > 0 ? j : room - j) : 0; set(Math.round(x + i + Math.cos(way) * s), from + up * j, Math.round(z + k + Math.sin(way) * s), base); } } };
      const up = floatOf(c.stalagmite_bluntness, r, 0.7), down = floatOf(c.stalactite_bluntness, r, 0.6), windy = R >= (num(c.min_radius_for_wind) ?? 4) && Math.min(up, down) >= (num(c.min_bluntness_for_wind) ?? 0.6);
      cone(y, 1, up, floatOf(c.height_scale, r, 1), windy); cone(y + room, -1, down, floatOf(c.height_scale, r, 1), windy);
      return true;
    }
    case 'end_spike': { const given = listOf(c.spikes).filter(isObj)[0], R = num(given?.radius) ?? 2 + r.int(3), n = num(given?.height) ?? 76 + r.int(10) * 3, H = Math.min(n, 48); near(R, (i, _, k) => { if (i * i + k * k <= R * R + 1) for (let j = 0; j < H; j++) set(x + i, y + j, z + k, block('obsidian')); }, 0); if (given ? given.guarded === true : r.float() < 0.3) near(2, (i, j, k) => { const a = Math.abs(i) === 2, b = Math.abs(k) === 2; if (a || b || j === 1) set(x + i, y + H + 1 + j, z + k, block('iron_bars', { north: String(a && k !== -2), south: String(a && k !== 2), west: String(b && i !== -2), east: String(b && i !== 2) })); }, 1); set(x, y + H, z, block('bedrock')); set(x, y + H + 1, z, block('fire')); return true; }
    case 'end_island': { let f = r.int(3) + 4; for (let j = 0; f > 0.5; j--) { near(Math.ceil(f), (i, _, k) => { if (i * i + k * k <= (f + 1) ** 2) set(x + i, y + j, z + k, block('end_stone')); }, 0); f -= r.int(2) + 0.5; } return true; }
    case 'end_gateway': near(1, (i, j, k) => { if (i === 0 && j === 0 && k === 0) set(x, y, z, block('end_gateway')); else if (j === 0) return; else if ((Math.abs(j) === 1 && i === 0 && k === 0) || (Math.abs(j) === 1 && (i === 0 || k === 0))) set(x + i, y + j, z + k, block('bedrock')); }); set(x, y + 2, z, block('bedrock')); set(x, y - 2, z, block('bedrock')); return true;
    case 'end_platform': case 'void_start_platform': { const R = kind === 'end_platform' ? 2 : 16; near(R, (i, _, k) => { set(x + i, y - 1, z + k, kind === 'end_platform' ? block('obsidian') : i === 0 && k === 0 ? block('cobblestone') : block('stone')); }, 0); return true; }
    case 'end_podium': { near(4, (i, j, k) => { const far = Math.hypot(i, k); if (j < 0 ? far < 2.5 : j === 0 && far < 3.5) set(x + i, y + j, z + k, j < 0 ? block('bedrock') : far < 2.5 ? (c.active === true ? block('end_portal') : AIR) : block('bedrock')); }, 1); for (let j = 0; j < 4; j++) set(x, y + j, z, block('bedrock')); for (const [n, [i, k]] of WAYS.entries()) set(x + i, y + 2, z + k, block('wall_torch', { facing: FACES[n] })); return true; }
    case 'desert_well': { near(2, (i, j, k) => { set(x + i, y + j - 1, z + k, block('sandstone')); }, 1); set(x, y, z, block('water')); for (const [i, k] of WAYS) set(x + i, y, z + k, block('water')); near(2, (i, _, k) => { if (Math.abs(i) === 2 || Math.abs(k) === 2) set(x + i, y + 1, z + k, block('sandstone')); else set(x + i, y + 1, z + k, AIR); }, 0); for (const [i, k] of WAYS) set(x + i * 2, y + 1, z + k * 2, block('sandstone_slab', { type: 'bottom' })); near(1, (i, _, k) => set(x + i, y + 4, z + k, i === 0 && k === 0 ? block('sandstone') : block('sandstone_slab', { type: 'bottom' })), 0); for (let j = 1; j <= 3; j++) for (const [i, k] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) set(x + i, y + j, z + k, block('sandstone')); return true; }
    case 'monster_room': { const X = r.int(2) + 3, Z = r.int(2) + 3; for (let i = -X; i <= X; i++) for (let k = -Z; k <= Z; k++) { const wall = Math.abs(i) === X || Math.abs(k) === Z; set(x + i, y - 1, z + k, block(r.int(4) ? 'mossy_cobblestone' : 'cobblestone')); if (wall && (i <= 0 || k <= 0)) for (let j = 0; j < 4; j++) if (i === -X || k === -Z) set(x + i, y + j, z + k, block('cobblestone')); } set(x, y, z, block('spawner')); set(x - X + 1, y, z, block('chest', { facing: 'east' })); return true; }
    case 'bonus_chest': { set(x, y, z, block('chest', { facing: 'south' })); for (const [i, k] of WAYS) set(x + i, y, z + k, block('torch')); return true; }
    case 'fill_layer': return false;
    default: return false;
  }
}
function pointed(set: (x: number, y: number, z: number, b: Block) => void, tip: Block, x: number, y: number, z: number, up: number, n: number) {
  for (let j = 0; j < n; j++) set(x, y + up * j, z, /pointed_|spike/.test(tip.id) ? { ...tip, p: { ...tip.p, vertical_direction: up > 0 ? 'up' : 'down', thickness: j === n - 1 ? 'tip' : j === n - 2 ? 'frustum' : j === 0 ? 'base' : 'middle' } } : tip);
}
/** Shells around some points, each at its distance, with a crack through them. */
function geode(c: Obj, w: World, [x, y, z]: Place): boolean {
  const { r, space } = w, obj = (v: Val | undefined): Obj => (isObj(v) ? v : {}), b = obj(c.blocks), l = obj(c.layers), k = obj(c.crack), n = intOf(c.distribution_points, r, r.between(3, 4)), wall = chancesOf(c.outer_wall_distance), widest = wall ? wall.from + wall.of.length - 1 : 5, more = n / widest;
  const [filling, inner, middle, outer] = [num(l.filling) ?? 1.7, (num(l.inner_layer) ?? 2.2) + more, (num(l.middle_layer) ?? 3.2) + more, (num(l.outer_layer) ?? 4.2) + more].map((v) => 1 / Math.sqrt(v)), size = 1 / Math.sqrt((num(k.base_crack_size) ?? 2) + r.float() / 2 + (n > 3 ? more : 0)), cracked = r.float() < (num(k.generate_crack_chance) ?? 1), points: [Place, number][] = [], cracks: Place[] = [];
  const far = () => intOf(c.outer_wall_distance, r, r.between(4, 5));
  for (let i = 0; i < n; i++) points.push([[x + far(), y + far(), z + far()], intOf(c.point_offset, r, r.between(1, 2))]);
  if (cracked) { const m = n * 2 + 1, i = r.int(4), at = (a: number, d: number) => { for (const h of [7, 5, 1]) cracks.push([x + a, y + h, z + d]); }; if (i === 0) at(m, 0); else if (i === 1) at(0, m); else if (i === 2) at(m, m); else at(0, 0); }
  const turn = r.float() * 6.3, low = num(c.min_gen_offset) ?? -16, high = num(c.max_gen_offset) ?? 16, buds: Place[] = [], root = (v: number) => 1 / Math.sqrt(Math.max(v, 1e-9)), odd = num(c.use_alternate_layer0_chance) ?? 0, mul = num(c.noise_multiplier) ?? 0.05;
  for (let X = x + low; X <= x + high; X++) for (let Y = y + low; Y <= y + high; Y++) for (let Z = z + low; Z <= z + high; Z++) {
    const wobble = Math.sin((X - x) * 0.21 + (Z - z) * 0.13 + turn) * Math.cos((Y - y) * 0.19 - (Z - z) * 0.17 + turn * 2) * mul * 0.6;
    let d = 0, e = 0;
    for (const [p, o] of points) d += root((X - p[0]) ** 2 + (Y - p[1]) ** 2 + (Z - p[2]) ** 2 + o) + wobble;
    for (const p of cracks) e += root((X - p[0]) ** 2 + (Y - p[1]) ** 2 + (Z - p[2]) ** 2 + (num(k.crack_point_offset) ?? 2)) + wobble;
    if (d < outer) continue;
    const set = (v: Val | undefined) => { const s = provided(v, w, [X, Y, Z]); if (s) space.set(X, Y, Z, s); };
    if (cracked && e >= size && d < filling) space.set(X, Y, Z, AIR);
    else if (d >= filling) set(b.filling_provider);
    else if (d >= inner) { const other = r.float() < odd; set(other ? b.alternate_inner_layer_provider : b.inner_layer_provider); if ((c.placements_require_layer0_alternate === false || other) && r.float() < (num(c.use_potential_placements_chance) ?? 0.35)) buds.push([X, Y, Z]); } else if (d >= middle) set(b.middle_layer_provider);
    else set(b.outer_layer_provider);
  }
  const all = listOf(b.inner_placements);
  for (const [X, Y, Z] of buds) { const s = stateOf(all[r.int(all.length)]); if (s) for (const [name, [i, j, m]] of Object.entries(SIX)) if (isAir(space.get(X + i, Y + j, Z + m)) && space.has(X + i, Y + j, Z + m)) { space.set(X + i, Y + j, Z + m, { ...s, p: { ...s.p, facing: name } }); break; } }
  return true;
}
export { isLeaf };
