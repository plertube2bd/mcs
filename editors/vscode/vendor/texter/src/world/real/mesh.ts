/** The faces of a chunk of the game that can be seen, as the game draws them: with its light, its models, and the colors of its biomes. Nothing of the page here. */
import { short } from '../../item/core/data.ts';
import { variantAt } from '../seeds/turns.ts';
import type { Decoded, States } from './chunk.ts';
import { cornerOf, isMoved, shiftOf } from './place.ts';

type Color = readonly [number, number, number];
/** A side of a model: `n`: its texture; `whole`: nothing is seen through it. */
export interface RealQuad { p: number[]; uv: number[]; n: number; whole: boolean; tint?: boolean; cull?: number; flat?: boolean; /** There is another one at the same place that looks the other way: each is seen from its own side only. */ twin?: boolean }
export type RealLook = { w: number; q: RealQuad[] }[];
export interface Fluids { water: [still: number, flow: number]; lava: [still: number, flow: number] }
export interface RealSpec {
  /** What the game makes of the seed for the borders of biomes. */ zoom: string;
  /** Of each biome the colors of grass, leaves and water. */ tints: Record<string, readonly Color[]>;
  bottom: number; top: number; old: boolean;
  /** Whether there is light from the sky. */ sky: boolean;
  /** Above this height nothing is shown, so that one sees what is below. */ cut?: number;
}
/** 20 bytes for each corner: place, texture, place in it, color, and the light of the sky and of lamps in fourths of a level; then which side of a block it is, from 1, if it is seen from there only. `fine`: small plants and what is between leaves; `deep`: where no light of the sky comes. */
export interface Mesh { main: Uint8Array; fine: Uint8Array; deep: Uint8Array; water: Uint8Array; low: number; high: number }
export const SIZE = 20;
class Out {
  private buffer = new ArrayBuffer(1 << 14);
  private u16 = new Uint16Array(this.buffer);
  private u8 = new Uint8Array(this.buffer);
  length = 0;
  corner(x: number, y: number, z: number, n: number, u: number, v: number, r: number, g: number, b: number, a: number, light: number, side = 0) {
    if (this.length + SIZE > this.u8.length) { const more = new ArrayBuffer(this.u8.length * 2), all = new Uint8Array(more); all.set(this.u8); this.buffer = more; this.u8 = all; this.u16 = new Uint16Array(more); }
    const i = this.length >> 1, c = this.length + 12;
    this.u16[i] = (x + 8) * 1024; this.u16[i + 1] = (y + 8) * 32; this.u16[i + 2] = (z + 8) * 1024; this.u16[i + 3] = n; this.u16[i + 4] = u * 65535; this.u16[i + 5] = v * 65535;
    this.u8[c] = r; this.u8[c + 1] = g; this.u8[c + 2] = b; this.u8[c + 3] = a; this.u8[c + 4] = light >> 8; this.u8[c + 5] = light & 255; this.u8[c + 6] = side; this.u8[c + 7] = (((y + 8) * 32) % 1) * 256;
    this.length += SIZE;
  }
  done() { return this.u8.slice(0, this.length); }
}
/** What has no thickness, such as leaf litter and flowers, has two faces at one place. */
export function twins(q: RealQuad[]) {
  const by = new Map<string, RealQuad>();
  for (const x of q) { const k = [0, 1, 2, 3].map((c) => x.p.slice(c * 3, c * 3 + 3).map((v) => Math.round(v * 1000)).join(' ')).sort().join(), o = by.get(k); if (o) o.twin = x.twin = true; else by.set(k, x); }
}
/** Written where the side is: it is seen from that side only. */
export const TWIN = 7;
const LOW = /^(snow|farmland|dirt_path)$|_slab$/, LEAF = /_leaves$/, CLEAR = /^(water|bubble_column|.*stained_glass(_pane)?|tinted_glass|ice|frosted_ice|slime_block|honey_block|nether_portal)$/, SAME = /glass$|^(ice|frosted_ice|slime_block|honey_block|powder_snow)$|_pane$|bars$/;
const FINE = /^(seagrass|leaf_litter|pink_petals|wildflowers|.*mushroom|.*sapling|.*coral(_fan|_wall_fan)?|bush|firefly_bush|dead_bush|glow_lichen|sculk_vein|cactus_flower|moss_carpet|pale_moss_carpet|sweet_berry_bush|sea_pickle|.*_bud|amethyst_cluster)$/;
const WET = /^(water|seagrass|tall_seagrass|kelp|kelp_plant|bubble_column)$/, FOLIAGE = /_leaves$|vine$/, FIXED = /^(birch|spruce|mangrove|cherry|azalea|flowering_azalea|pale_oak|poplar)_leaves$|^(lily_pad|leaf_litter|redstone_wire)$|stem$/;
/** Which of the colors of a biome a block takes, or its own one. */
interface Info { id: string; v: RealLook; all: number; full: number; whole: boolean; opaque: boolean; leaf: boolean; clear: boolean; same: boolean; fine: boolean; moved: boolean; tint: 0 | 1 | 2; own?: Color; /** How far up its sides go, for those that hide the same of their neighbors. */ flank?: readonly [number, number]; fluid: 0 | 1 | 2; high: number; falls: boolean; air: boolean }
const BACK = [1, 0, 3, 2, 5, 4], SHADE = [1, 0.5, 0.6, 0.6, 0.8, 0.8];
export class Mesher {
  private readonly infos: (Info | undefined)[] = [];
  private looks: Record<string, RealLook> = {};
  private fluids: Fluids = { water: [0, 0], lava: [0, 0] };
  private spec!: RealSpec;
  private zoom = 0n;
  constructor(readonly states: States) {}
  set(spec: RealSpec) { this.spec = spec; this.zoom = BigInt(spec.zoom); this.tinted.clear(); }
  learn(looks: Record<string, RealLook>, fluids?: Fluids) { for (const l of Object.values(looks)) for (const x of l) twins(x.q); Object.assign(this.looks, looks); for (const k of Object.keys(looks)) this.infos[this.states.of(k)] = undefined; if (fluids) { this.fluids = fluids; this.infos.length = 0; } }
  /** The states of a chunk whose looks are not known yet. */
  lacks(c: Decoded): string[] {
    const out = new Set<number>(), { states } = this;
    for (const s of c.sections.values()) { if (!s.ids) out.add(s.one); else { let was = -1; for (const n of s.ids) if (n !== was) { was = n; out.add(n); } } }
    return [...out].map((n) => states.names[n]).filter((n) => !(n in this.looks) && !/^minecraft:(cave_|void_)?air$/.test(n));
  }
  private info(n: number): Info {
    let i = this.infos[n];
    if (i) return i;
    const name = this.states.names[n], m = /^([^[]+)(?:\[(.*)\])?$/.exec(name)!, id = short(m[1]), p = Object.fromEntries((m[2] ?? '').split(',').map((x) => x.split('='))) as Record<string, string>, air = /^(cave_|void_)?air$/.test(id), v = this.looks[name] ?? [], q = v[0]?.q ?? [];
    let full = 0;
    for (const x of q) if (x.cull !== undefined && x.whole) { const a = x.cull >> 1 === 0 ? [0, 2] : x.cull >> 1 === 1 ? [1, 2] : [0, 1], flat = a.every((k) => { const all = [0, 1, 2, 3].map((c) => x.p[c * 3 + k]); return Math.min(...all) < 0.001 && Math.max(...all) > 0.999; }); if (flat) full |= 1 << x.cull; }
    // As the game does: layers of snow beside each other have nothing between them.
    const sides = LOW.test(id) ? q.filter((x) => x.cull !== undefined && x.cull > 1) : [], ups = sides.flatMap((x) => [1, 4, 7, 10].map((k) => x.p[k])), flank = sides.length === 4 ? [Math.min(...ups), Math.max(...ups)] as const : undefined;
    const wet = WET.test(id) || p.waterlogged === 'true', lava = id === 'lava', level = id === 'water' || lava ? Number(p.level ?? 0) : 0, stem = /^(melon|pumpkin)_stem$/.test(id) ? Number(p.age ?? 0) : -1, power = Number(p.power ?? 0) / 15;
    const own: Color | undefined = stem >= 0 ? [(stem * 32) / 255, (255 - stem * 8) / 255, (stem * 4) / 255] : /stem$/.test(id) ? [224 / 255, 199 / 255, 28 / 255] : id === 'redstone_wire' ? [power * 0.6 + (power > 0 ? 0.4 : 0.3), Math.max(0, power * power * 0.7 - 0.5), Math.max(0, power * power * 0.6 - 0.7)] : id === 'birch_leaves' ? [0.502, 0.655, 0.333] : id === 'spruce_leaves' ? [0.38, 0.6, 0.38] : id === 'mangrove_leaves' ? [0.573, 0.757, 0.255] : id === 'lily_pad' ? [0.125, 0.502, 0.188] : id === 'leaf_litter' ? [0.63, 0.45, 0.28] : FIXED.test(id) ? [1, 1, 1] : undefined;
    this.infos[n] = i = { id, v: id === 'water' || lava || id === 'bubble_column' ? [] : v, all: v.reduce((s, x) => s + x.w, 0), full, whole: full === 63, opaque: full === 63 && !LEAF.test(id), leaf: LEAF.test(id), clear: CLEAR.test(id), same: SAME.test(id), fine: FINE.test(id) || (isMoved(m[1]) && !/bamboo|spike|dripstone/.test(id)), moved: isMoved(m[1]), tint: FOLIAGE.test(id) ? 1 : 0, ...(own ? { own } : {}), ...(flank ? { flank } : {}), fluid: lava ? 2 : wet ? 1 : 0, high: level === 0 || level >= 8 ? 8 / 9 : (8 - level) / 9, falls: level >= 8, air };
    return i;
  }
  private readonly tinted = new Map<string, readonly Color[]>();
  /** `nine`: the chunk with those around it, by x and z; `at`: which it is. */
  mesh(nine: readonly (Decoded | undefined)[]): Mesh {
    const c = nine[4]!, { spec, states } = this, end = Math.min(spec.top, spec.cut === undefined ? Infinity : spec.cut + 1), bottom = spec.bottom;
    let high = bottom;
    for (const d of nine) if (d) for (const [y, s] of d.sections) if (s.ids || !this.info(s.one).air) high = Math.max(high, y * 16 + 16);
    const top = Math.min(high, end), H = Math.max(1, top - bottom + 2), ids = new Uint16Array(18 * 18 * H), light = new Uint8Array(18 * 18 * H).fill(spec.sky ? 0xf0 : 0), out = { main: new Out(), fine: new Out(), deep: new Out(), water: new Out() };
    // The chunk, and one block of each beside it: `H` numbers for each column, with one more below and above.
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const d = nine[(dx + 1) * 3 + dz + 1], x0 = dx < 0 ? 15 : 0, x1 = dx > 0 ? 0 : 15, z0 = dz < 0 ? 15 : 0, z1 = dz > 0 ? 0 : 15;
      if (!d) continue;
      for (let y = Math.floor(bottom / 16); y * 16 < top; y++) {
        const s = d.sections.get(y), from = Math.max(bottom, y * 16), to = Math.min(top, y * 16 + 16), above = y > d.lit && spec.sky;
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
          let p = ((x + dx * 16 + 1) * 18 + z + dz * 16 + 1) * H + from - bottom + 1;
          for (let h = from; h < to; h++, p++) {
            const i = ((h & 15) << 8) | (z << 4) | x, half = i >> 1, shift = (i & 1) << 2;
            if (s) ids[p] = s.ids ? s.ids[i] : s.one;
            light[p] = ((s?.sky ? (s.sky[half] >> shift) & 15 : above ? 15 : 0) << 4) | (s?.lamp ? (s.lamp[half] >> shift) & 15 : 0);
          }
        }
      }
      // Below the bottom there is nothing to be seen.
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) light[((x + dx * 16 + 1) * 18 + z + dz * 16 + 1) * H] = 0;
    }
    const all: Info[] = [], wholes = new Uint8Array(states.names.length);
    for (let n = 0; n < states.names.length; n++) { all.push(this.info(n)); wholes[n] = all[n].opaque ? 1 : 0; }
    const ways = [1, -1, 18 * H, -18 * H, H, -H];
    let x = 0, y = 0, z = 0, p = 0, least = Infinity, most = -Infinity;
    // The colors of the biomes around a column, as the game mixes them.
    const colors = (): readonly Color[] => {
      const key = `${c.x * 16 + x} ${y >> 2} ${c.z * 16 + z}`;
      let is = this.tinted.get(key);
      if (is) return is;
      const sum = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) { const t = this.spec.tints[this.biome(nine, x + i, y, z + k)] ?? PLAIN; for (let n = 0; n < 9; n++) sum[n] += t[Math.floor(n / 3)][n % 3]; }
      is = [0, 1, 2].map((n) => [0, 1, 2].map((m) => sum[n * 3 + m] / 25) as unknown as Color);
      if (this.tinted.size > 60000) this.tinted.clear();
      this.tinted.set(key, is);
      return is;
    };
    const four = (a: number) => ((a >> 4) << 10) | ((a & 15) << 2);
    const rgb = [0, 0, 0];
    for (x = 0; x < 16; x++) for (z = 0; z < 16; z++) {
      const from = ((x + 1) * 18 + z + 1) * H + 1;
      for (y = bottom; y < top; y++) {
        p = from + y - bottom;
        const n = ids[p];
        if (n === 0) continue;
        const is = all[n];
        if (is.air) continue;
        if (wholes[n] && wholes[ids[p + 1]] && wholes[ids[p - 1]] && wholes[ids[p + ways[2]]] && wholes[ids[p + ways[3]]] && wholes[ids[p + ways[4]]] && wholes[ids[p + ways[5]]]) continue;
        if (is.fluid) this.flow(out, is, all, ids, light, ways, H, p, x, y - bottom, z, colors, four);
        if (!is.v.length) continue;
        let v = is.v[0].q;
        const X = c.x * 16 + x, Z = c.z * 16 + z;
        if (is.v.length > 1) { let k = variantAt(X, y, Z, is.all, spec.old); for (const w of is.v) { if (k < w.w) { v = w.q; break; } k -= w.w; } }
        const [sx, sy, sz] = is.moved ? shiftOf(is.id, X, Z) : NONE, h = y - bottom;
        for (const q of v) {
          let shade = q.flat ? 1 : 0.9, dark = false, inner = false;
          const f = q.cull;
          if (f !== undefined) {
            const beside = all[ids[p + ways[f]]];
            if (y === bottom && f === 1) continue;
            if ((beside.full >> BACK[f]) & 1 && !beside.leaf) continue;
            if (is.same && beside.id === is.id) continue;
            if (f > 1 && is.flank && beside.flank && beside.flank[0] <= is.flank[0] && beside.flank[1] >= is.flank[1]) continue;
            inner = is.leaf && beside.leaf;
          }
          const own = q.tint ? is.own ?? colors()[is.tint] : WHITE;
          if (!q.flat) { const u = [q.p[3] - q.p[0], q.p[4] - q.p[1], q.p[5] - q.p[2]], w = [q.p[9] - q.p[0], q.p[10] - q.p[1], q.p[11] - q.p[2]], a = u[1] * w[2] - u[2] * w[1], b = u[2] * w[0] - u[0] * w[2], e = u[0] * w[1] - u[1] * w[0], l = a * a + b * b + e * e || 1; shade = Math.min(1, (a * a * 0.6 + b * b * (b > 0 ? 1 : 0.5) + e * e * 0.8) / l); }
          const front = f === undefined ? p : p + ways[f];
          dark = spec.sky && !(light[front] >> 4) && !(light[p] >> 4) && !is.leaf;
          const to = is.clear ? out.water : dark ? out.deep : is.fine || inner ? out.fine : out.main;
          for (let i = 0; i < 4; i++) {
            const a = q.p[i * 3], b = q.p[i * 3 + 1], e = q.p[i * 3 + 2];
            let l: number, ao = 1;
            if (f === undefined) l = wholes[n] ? four(light[p + 1]) : four(light[p]);
            else {
              const s = f >> 1, d1 = s === 0 ? (a > 0.5 ? ways[2] : ways[3]) : b > 0.5 ? 1 : -1, d2 = s === 2 ? (a > 0.5 ? ways[2] : ways[3]) : e > 0.5 ? H : -H, o1 = wholes[ids[front + d1]], o2 = wholes[ids[front + d2]], dd = front + d1 + d2, o3 = o1 && o2 ? 1 : wholes[ids[dd]];
              const m = light[front], l1 = o1 ? m : light[front + d1], l2 = o2 ? m : light[front + d2], l3 = o3 ? m : light[dd];
              ao = 1 - 0.2 * (o1 + o2 + o3);
              l = (((m >> 4) + (l1 >> 4) + (l2 >> 4) + (l3 >> 4)) << 8) | ((m & 15) + (l1 & 15) + (l2 & 15) + (l3 & 15));
            }
            for (let k = 0; k < 3; k++) rgb[k] = Math.min(255, own[k] * shade * ao * 255);
            to.corner(x + a + sx, h + b + sy, z + e + sz, q.n, q.uv[i * 2], q.uv[i * 2 + 1], rgb[0], rgb[1], rgb[2], is.leaf && !inner ? 128 : 255, l, q.twin && !is.clear ? TWIN : f === undefined ? 0 : f + 1);
          }
          if (y < least) least = y;
          if (y > most) most = y;
        }
        if (is.fluid) { if (y < least) least = y; if (y > most) most = y; }
      }
    }
    return { main: out.main.done(), fine: out.fine.done(), deep: out.deep.done(), water: out.water.done(), low: least, high: most + 1 };
  }
  private readonly corners = new Map<string, [number, number, number]>();
  /** The biome of a block, from its chunk or one beside it. */
  private biome(nine: readonly (Decoded | undefined)[], x: number, y: number, z: number): string {
    const c = nine[4]!, look = (i: number, j: number, k: number) => { const a = i - c.x * 4, b = k - c.z * 4, d = nine[(Math.floor(a / 4) + 1) * 3 + Math.floor(b / 4) + 1] ?? c, h = Math.max(d.low * 4, Math.min(d.high * 4 + 3, j)), s = d.sections.get(h >> 2); return s ? s.biome[s.biomes ? s.biomes[((h & 3) << 4) | ((b & 3) << 2) | (a & 3)] : 0] : 'minecraft:plains'; };
    const X = c.x * 16 + x, Z = c.z * 16 + z, i = (X - 2) >> 2, j = (y - 2) >> 2, k = (Z - 2) >> 2, first = look(i, j, k);
    // Far from a border it is the same whichever of them it is.
    let same = true;
    for (let n = 1; n < 8 && same; n++) same = look(i + (n >> 2), j + ((n >> 1) & 1), k + (n & 1)) === first;
    if (same) return first;
    const key = `${X} ${y} ${Z}`;
    let at = this.corners.get(key);
    if (!at) { if (this.corners.size > 40000) this.corners.clear(); this.corners.set(key, (at = cornerOf(this.zoom, X, y, Z))); }
    return look(...at);
  }
  /** Water and lava, as high as they are at each corner. */
  private flow(out: Record<'main' | 'fine' | 'deep' | 'water', Out>, is: Info, all: Info[], ids: Uint16Array, light: Uint8Array, ways: number[], H: number, p: number, x: number, y: number, z: number, colors: () => readonly Color[], four: (a: number) => number) {
    const of = is.fluid, up = all[ids[p + 1]], X = 18 * H, height = (q: number) => { const o = all[ids[q]]; return o.fluid === of ? (all[ids[q + 1]].fluid === of ? 1 : o.high) : o.whole || o.leaf ? -1 : 0; };
    const own = up.fluid === of ? 1 : is.high, sides = [height(p - H), height(p + H), height(p - X), height(p + X)], corner = (a: number, b: number, q: number) => {
      if (own >= 1 || a >= 1 || b >= 1) return 1;
      let sum = 0, w = 0;
      const add = (h: number) => { if (h >= 0.8) { sum += h * 10; w += 10; } else if (h >= 0) { sum += h; w++; } };
      if (a > 0 || b > 0) { const d = height(q); if (d >= 1) return 1; add(d); }
      add(own); add(a); add(b);
      return sum / w;
    };
    // North-west, south-west, south-east, north-east.
    const nw = corner(sides[0], sides[2], p - X - H), sw = corner(sides[1], sides[2], p - X + H), se = corner(sides[1], sides[3], p + X + H), ne = corner(sides[0], sides[3], p + X - H), [still, flow] = of === 1 ? this.fluids.water : this.fluids.lava, tint = of === 1 ? colors()[2] : WHITE;
    const l = Math.max(light[p] >> 4, light[p + 1] >> 4) << 4 | (of === 2 ? 15 : Math.max(light[p] & 15, light[p + 1] & 15)), to = of === 1 ? out.water : this.spec.sky && !(l >> 4) ? out.deep : out.main;
    const face = (c: readonly (readonly [number, number, number])[], uv: number[], n: number, shade: number, lit = l) => { const f = four(lit); c.forEach(([a, b, e], i) => to.corner(x + a, y + b, z + e, n, uv[i * 2], uv[i * 2 + 1], tint[0] * shade * 255, tint[1] * shade * 255, tint[2] * shade * 255, 255, f)); };
    if (up.fluid !== of && !(up.full & 2 && Math.min(nw, sw, se, ne) >= 1)) {
      let dx = 0, dz = 0;
      for (const [q, a, b] of [[p - H, 0, -1], [p + H, 0, 1], [p - X, -1, 0], [p + X, 1, 0]]) { const o = all[ids[q]]; if (o.fluid && o.fluid !== of) continue; let h = o.fluid === of ? o.high : 0, d = 0; if (!h) { if (!o.opaque) { const u = all[ids[q - 1]]; h = u.fluid === of ? u.high : 0; if (h) d = is.high - (h - 8 / 9); } } else d = is.high - h; dx += a * d; dz += b * d; }
      const e = 0.001, top = [[0, nw - e, 0], [0, sw - e, 1], [1, se - e, 1], [1, ne - e, 0]] as const;
      if (Math.abs(dx) + Math.abs(dz) < 1e-4) face(top, [0, 0, 0, 1, 1, 1, 1, 0], still, 1); else { const r = Math.atan2(dz, dx) - Math.PI / 2, s = Math.sin(r) * 0.25, c = Math.cos(r) * 0.25; face(top, [0.5 - c - s, 0.5 - c + s, 0.5 - c + s, 0.5 + c + s, 0.5 + c + s, 0.5 + c - s, 0.5 + c - s, 0.5 - c - s], flow, 1); }
    }
    const below = all[ids[p - 1]];
    if (y > 0 && below.fluid !== of && !(below.full & 1)) face([[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]], [0, 1, 0, 0, 1, 0, 1, 1], still, 0.5, light[p - 1]);
    for (const [f, a, b, c, d] of [[5, ne, nw, [1, 0], [0, 0]], [4, sw, se, [0, 1], [1, 1]], [3, nw, sw, [0, 0], [0, 1]], [2, se, ne, [1, 1], [1, 0]]] as const) {
      const o = all[ids[p + ways[f]]];
      if (o.fluid === of || (o.full >> BACK[f]) & 1 || (is.full >> f) & 1) continue;
      const m = light[p + ways[f]];
      face([[c[0], a, c[1]], [c[0], 0, c[1]], [d[0], 0, d[1]], [d[0], b, d[1]]], [0, (1 - a) / 2, 0, 0.5, 0.5, 0.5, 0.5, (1 - b) / 2], flow, SHADE[f], (Math.max(l >> 4, m >> 4) << 4) | Math.max(l & 15, m & 15));
    }
  }
}
const NONE = [0, 0, 0] as const, WHITE: Color = [1, 1, 1], PLAIN: readonly Color[] = [[0.569, 0.741, 0.349], [0.467, 0.671, 0.184], [0.247, 0.463, 0.894]];
