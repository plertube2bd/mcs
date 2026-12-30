/** How blocks look: their models as four-sided faces, from the files of the game and of the resource packs of the workspace. Nothing of VS Code here. */
import type { Block } from './space.ts';
import { thingOf } from '../real/things.ts';

export interface Files { json(path: string): Promise<any>; texture(path: string): Promise<{ uri: string; w: number; h: number } | undefined> }
/** `p`: the corners in the block, from 0 to 1; `uv`: those in the texture, from 0 to 1; `cull`: the side of the block at which it is not seen behind a whole one: 0 up, 1 down, 2 east, 3 west, 4 south, 5 north. */
export interface Quad { p: number[]; uv: number[]; tex: string; tint?: boolean; cull?: number; /** Without the light of its side. */ flat?: boolean }
export interface Looks { blocks: Record<string, Quad[]>; textures: Record<string, string> }
/** All looks of a block, of which the game chooses one by its place, each as often as `w` says. Of a large texture a part has a name of its own: its file, `#`, and where it is. */
export type Variants = { w: number; q: Quad[] }[];
/** What names a block with its state. */
export const lookKey = (b: Block) => b.id + (b.p ? '[' + Object.keys(b.p).sort().map((k) => `${k}=${b.p![k]}`).join() + ']' : '');

const DEFAULTS: Record<string, string> = { axis: 'y', facing: 'north', half: 'lower', type: 'bottom', snowy: 'false', lit: 'false', waterlogged: 'false', age: '0', distance: '7', persistent: 'false', up: 'false', down: 'false', north: 'false', south: 'false', east: 'false', west: 'false', vertical_direction: 'up', thickness: 'tip', leaves: 'none', stage: '0', berries: 'false', bottom: 'false', hanging: 'false', tip: 'true', pickles: '1', flower_amount: '1', segment_amount: '1', layers: '1', tilt: 'none', honey_level: '0', shape: 'straight', part: 'foot', powered: 'false', open: 'false', attached: 'false', eye: 'false', orientation: 'north_up', sculk_sensor_phase: 'inactive', creaking_heart_state: 'uprooted', natural: 'false', can_summon: 'false', shrieking: 'false', trial_spawner_state: 'inactive', ominous: 'false' };
const valueOf = (b: Block, k: string) => b.p?.[k] ?? (/mushroom_(block|stem)$/.test(b.id) ? 'true' : k === 'half' && /stairs|trapdoor/.test(b.id) ? 'bottom' : DEFAULTS[k]);
const fits = (b: Block, k: string, v: string) => { const own = valueOf(b, k); return own === undefined || v.split('|').includes(own); };
function when(c: any, b: Block): boolean {
  if (!c || typeof c !== 'object') return true;
  if (Array.isArray(c.OR)) return c.OR.some((x: any) => when(x, b));
  if (Array.isArray(c.AND)) return c.AND.every((x: any) => when(x, b));
  return Object.entries(c).every(([k, v]) => fits(b, k, String(v)));
}
/** The models of a block with its state. */
function modelsOf(json: any, b: Block): any[] {
  const one = (v: any) => (Array.isArray(v) ? v[0] : v);
  if (Array.isArray(json?.multipart)) { const out = json.multipart.filter((p: any) => when(p.when, b)).map((p: any) => one(p.apply)); return out; }
  const all = Object.entries(json?.variants ?? {}), found = all.find(([k]) => !k || k.split(',').every((x) => { const [n, v] = x.split('='); return fits(b, n, v); })) ?? all[0];
  return found ? [one(found[1])] : [];
}
const at = (folder: string, rl: string, ext: string) => { const [ns, p] = rl.includes(':') ? rl.split(':') : ['minecraft', rl]; return `assets/${ns}/${folder}/${p}${ext}`; };
type V = [number, number, number];
/** The corners of each side of a box, from the top left of its texture on, against the clock. */
const SIDES: Record<string, { n: number; corners: (f: V, t: V) => V[]; uv: (f: V, t: V) => number[] }> = {
  up: { n: 0, corners: (f, t) => [[f[0], t[1], f[2]], [f[0], t[1], t[2]], [t[0], t[1], t[2]], [t[0], t[1], f[2]]], uv: (f, t) => [f[0], f[2], t[0], t[2]] },
  down: { n: 1, corners: (f, t) => [[f[0], f[1], t[2]], [f[0], f[1], f[2]], [t[0], f[1], f[2]], [t[0], f[1], t[2]]], uv: (f, t) => [f[0], 16 - t[2], t[0], 16 - f[2]] },
  east: { n: 2, corners: (f, t) => [[t[0], t[1], t[2]], [t[0], f[1], t[2]], [t[0], f[1], f[2]], [t[0], t[1], f[2]]], uv: (f, t) => [16 - t[2], 16 - t[1], 16 - f[2], 16 - f[1]] },
  west: { n: 3, corners: (f, t) => [[f[0], t[1], f[2]], [f[0], f[1], f[2]], [f[0], f[1], t[2]], [f[0], t[1], t[2]]], uv: (f, t) => [f[2], 16 - t[1], t[2], 16 - f[1]] },
  south: { n: 4, corners: (f, t) => [[f[0], t[1], t[2]], [f[0], f[1], t[2]], [t[0], f[1], t[2]], [t[0], t[1], t[2]]], uv: (f, t) => [f[0], 16 - t[1], t[0], 16 - f[1]] },
  north: { n: 5, corners: (f, t) => [[t[0], t[1], f[2]], [t[0], f[1], f[2]], [f[0], f[1], f[2]], [f[0], t[1], f[2]]], uv: (f, t) => [16 - t[0], 16 - t[1], 16 - f[0], 16 - f[1]] },
};
const WAYS: V[] = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
function turn(p: V, axis: 'x' | 'y' | 'z', angle: number, o: V = [8, 8, 8], rescale = false): V {
  const a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), [i, j] = axis === 'x' ? [1, 2] : axis === 'y' ? [2, 0] : [0, 1], q: V = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], k = rescale ? 1 / Math.max(Math.abs(c), Math.abs(s), 0.01) : 1, out: V = [...q];
  out[i] = (q[i] * c - q[j] * s) * k; out[j] = (q[i] * s + q[j] * c) * k;
  return [out[0] + o[0], out[1] + o[1], out[2] + o[2]];
}

export class LookMaker {
  private readonly models = new Map<string, Promise<any>>();
  constructor(private readonly files: Files) {}
  /** A model with what it has from those it is made from. */
  private model(rl: string, deep = 0): Promise<any> {
    let m = this.models.get(rl);
    if (!m) this.models.set(rl, (m = (async () => { const own = await this.files.json(at('models', rl, '.json')); if (!own) return undefined; const from = typeof own.parent === 'string' && deep < 12 ? await this.model(own.parent, deep + 1) : undefined; return { textures: { ...from?.textures, ...own.textures }, elements: own.elements ?? from?.elements }; })()));
    return m;
  }
  private async quads(b: Block): Promise<Quad[]> {
    const id = b.id.replace(/^minecraft:/, '');
    if (id === 'water' || id === 'lava') { const tex = at('textures', `block/${id}_still`, '.png'); return Object.values(SIDES).map((s) => ({ p: s.corners([0, 0, 0], [16, 14, 16]).flatMap((v) => v.map((x) => x / 16)), uv: [0, 0, 0, 1, 1, 1, 1, 0], tex, cull: s.n, ...(id === 'water' ? { tint: true } : {}) })); }
    return this.sides(modelsOf(await this.files.json(at('blockstates', b.id, '.json')), b));
  }
  /** `exact`: also how a texture lies on a block that is turned but keeps it straight. */
  private async sides(models: any[], exact = false): Promise<Quad[]> {
    const out: Quad[] = [];
    for (const v of models) {
      const m = typeof v?.model === 'string' ? await this.model(v.model) : undefined;
      const image = (ref: any, deep = 0): string | undefined => { const r = typeof ref === 'object' && ref ? ref.sprite ?? ref.texture : ref; return typeof r !== 'string' || deep > 9 ? undefined : r.startsWith('#') ? image(m.textures?.[r.slice(1)], deep + 1) : at('textures', r, '.png'); };
      for (const e of m?.elements ?? []) for (const [name, f] of Object.entries<any>(e.faces ?? {})) {
        const side = SIDES[name], tex = image(typeof f.texture === 'string' && !f.texture.startsWith('#') && m.textures?.[f.texture] ? '#' + f.texture : f.texture);
        if (!side || !tex) continue;
        const [a, c, d, g] = Array.isArray(f.uv) ? f.uv : side.uv(e.from, e.to), corners = [[a, c], [a, g], [d, g], [d, c]], by = ((f.rotation ?? 0) / 90) & 3;
        let p = side.corners(e.from, e.to), way: V = WAYS[side.n];
        const o = e.rotation;
        if (o?.axis) p = p.map((q) => turn(q, o.axis, o.angle ?? 0, o.origin ?? [8, 8, 8], !!o.rescale));
        else if (o) for (const k of ['x', 'y', 'z'] as const) if (o[k]) p = p.map((q) => turn(q, k, o[k], o.origin ?? [8, 8, 8], !!o.rescale));
        for (const k of ['x', 'y', 'z'] as const) if (v[k]) { p = p.map((q) => turn(q, k, -v[k])); way = turn(way, k, -v[k], [0, 0, 0]).map(Math.round) as V; }
        const cull = typeof f.cullface === 'string' ? WAYS.findIndex((w) => w.every((x, i) => x === way[i])) : -1;
        const straight = exact && v.uvlock && (v.x || v.y) && !o ? WAYS.findIndex((w) => w.every((x, i) => x === way[i])) : -1, on = (q: V) => (straight === 0 ? [q[0], q[2]] : straight === 1 ? [q[0], 16 - q[2]] : straight === 2 ? [16 - q[2], 16 - q[1]] : straight === 3 ? [q[2], 16 - q[1]] : straight === 4 ? [q[0], 16 - q[1]] : [16 - q[0], 16 - q[1]]);
        out.push({ p: p.flatMap((q) => q.map((x) => Math.round((x / 16) * 1e4) / 1e4)), uv: [0, 1, 2, 3].flatMap((i) => (straight >= 0 ? on(p[i]) : corners[(i + by) & 3]).map((x) => x / 16)), tex, ...(f.tintindex !== undefined ? { tint: true } : {}), ...(cull >= 0 ? { cull } : {}), ...(e.shade === false || e.shade_direction_override === 'up' ? { flat: true } : {}) });
      }
    }
    return out;
  }
  private readonly sizes = new Map<string, Promise<{ uri: string; w: number; h: number } | undefined>>();
  private size(tex: string) { let s = this.sizes.get(tex); if (!s) this.sizes.set(tex, (s = this.files.texture(tex))); return s; }
  /** The part of a large texture that a side shows, in a tile of its own, so that none of it is lost. */
  private async part(q: Quad): Promise<Quad> {
    const s = await this.size(q.tex), h = s && (s.h > s.w && s.h % s.w === 0 ? s.w : s.h);
    if (!s || !h || (s.w <= 16 && h <= 16)) return q;
    const us = [0, 2, 4, 6].map((i) => q.uv[i] * s.w), vs = [1, 3, 5, 7].map((i) => q.uv[i] * h), x = Math.floor(Math.min(...us) + 0.001), y = Math.floor(Math.min(...vs) + 0.001), w = Math.max(1, Math.ceil(Math.max(...us) - 0.001) - x), t = Math.max(1, Math.ceil(Math.max(...vs) - 0.001) - y), wide = Math.max(16, w), tall = Math.max(16, t);
    return { ...q, tex: `${q.tex}#${x},${y},${wide},${tall}`, uv: q.uv.map((_, i) => (i % 2 ? (vs[i >> 1] - y) / tall : (us[i >> 1] - x) / wide)) };
  }
  /** Blocks with all their looks, and the textures of these that are not known yet. */
  async variants(blocks: Block[], known: ReadonlySet<string>): Promise<{ blocks: Record<string, Variants>; textures: Record<string, string> }> {
    const out: Record<string, Variants> = {}, textures: Record<string, string> = {};
    await Promise.all(blocks.map(async (b) => {
      if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(b.id)) return;
      try {
        const json = await this.files.json(at('blockstates', b.id, '.json')), many = Array.isArray(json?.multipart) ? undefined : Object.entries<any>(json?.variants ?? {}).find(([k]) => !k || k.split(',').every((x) => { const [n, v] = x.split('='); return fits(b, n, v); }))?.[1], own = await Promise.all(thingOf(b).map((q) => this.part(q)));
        const all = await Promise.all((Array.isArray(many) ? many.map((m: any) => [m]) : [modelsOf(json, b)]).map(async (m: any[]) => ({ w: Number(m[0]?.weight) || 1, q: [...await Promise.all((await this.sides(m, true)).map((q) => this.part(q))), ...own] })));
        out[lookKey(b)] = all.some((v) => v.q.length) ? all : [];
      } catch { out[lookKey(b)] = []; }
    }));
    const wanted = new Set(Object.values(out).flatMap((v) => v.flatMap((x) => x.q.map((q) => q.tex.replace(/#.*/, '')))));
    for (const f of ['water_still', 'water_flow', 'lava_still', 'lava_flow']) wanted.add(at('textures', 'block/' + f, '.png'));
    await Promise.all([...wanted].filter((x) => !known.has(x)).map(async (x) => { const s = await this.size(x); if (s) textures[x] = s.uri; }));
    return { blocks: out, textures };
  }
  /** `known`: the textures that the page has already. */
  async looks(blocks: Block[], known: ReadonlySet<string> = new Set()): Promise<Looks> {
    const out: Looks = { blocks: {}, textures: {} };
    await Promise.all(blocks.slice(0, 400).map(async (b) => { if (typeof b?.id === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(b.id)) out.blocks[lookKey(b)] = await this.quads(b).catch(() => []); }));
    await Promise.all([...new Set(Object.values(out.blocks).flat().map((q) => q.tex))].filter((t) => !known.has(t)).map(async (t) => { const x = await this.files.texture(t); if (x) out.textures[t] = x.uri; }));
    return out;
  }
}
