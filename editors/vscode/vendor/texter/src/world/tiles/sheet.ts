/** Shows flat pictures of a world from tiles: what is known is there at once, also from nearer or further, and the rest comes from the middle on. */
import type { Path } from '../../item/core/value.ts';
import { crew, type Job } from '../chunks/crew.ts';
import type { WorldSpec } from '../chunks/build.ts';
import { AIR, BELOW, LEFT, LESS, MORE, placeAt, rulers, shade, SOLID, type Cut } from '../density/views.ts';
import { colorOf } from '../ground/colors.ts';
import { colored } from '../ground/views.ts';
import type { Hit } from '../ground/ground.ts';
import { reach } from '../noise/views.ts';
import { biomeColor } from '../realm/colors.ts';
import { CAVE, SKY, sizeOf, type Sheet as Made, type Tile } from './build.ts';
import { Glide } from '../webview/glide.ts';

type Color = readonly number[];
export interface Picture {
  cut: Cut; of: Tile['of']; layer?: string;
  /** What it was before: what differs is brought out. */
  before?: string;
  /** How values are shown: `solid` as ground and air, or by a color for each from -1 to 1, of the highest one there is. */
  color?: 'solid' | ((v: number, most: number) => Color);
  /** Another way of coloring has another name. */
  style?: string;
  /** The value with the full color, for values that go so far; else it is found. */
  most?: (far: number) => number;
  axes: boolean;
  /** For biomes, the ones at the surface. */
  surface?: boolean;
  /** Another color for each biome, and for the ground one by its height. `style` has to tell them apart. */
  paint?: (biome: string) => Color; heights?: (y: number) => Color;
  /** The ground is that below the height of the cut, as in a world with a roof. */
  roofed?: boolean;
  /** The rule whose blocks are brought out, and how high the sea is and what is in it. */
  lit?: Path; sea?: number; fluid?: string;
}
export interface Told { step: number; have: number; all: number; most: number; solid: number; more: number; less: number; counts: Map<string, number>; /** Of the values that are seen, the share that passes. */ share(passes: (v: number) => boolean): number }
interface Kept { rev: number; made: Made; image?: HTMLCanvasElement; style?: string; used: number }
interface View { step: number; prefix: string; u0: number; v0: number; W: number; T: number; left: number; scale: number; up: boolean }
/** So many pixels a cell has at least. */
const GRAIN = 1.5, VOID = [24, 26, 32], CAVES = [46, 48, 54], HEAVEN = [150, 188, 222];

/** The tiles of all flat pictures of a page. */
export class Sheets {
  private readonly tiles = new Map<string, Kept>();
  private readonly steps = new Map<string, Set<number>>();
  private readonly sheets: Sheet[] = [];
  private key = '';
  private clock = 0;
  private gone = false;
  private since = 0;
  readonly crew = crew.join({
    todo: () => this.sheets.flatMap((s) => s.missing),
    take: (key, made, rev) => { if (rev < this.since || (this.tiles.get(key)?.rev ?? -1) > rev) return; this.keep(key, made as Made, rev); for (const s of this.sheets) if (s.missing.some((j) => j.key === key)) s.came(key); },
  });
  /** What is shown is made from this from now on; what there was stays until it is made anew. */
  world(key: string, make: () => WorldSpec) { if (key === this.key) return; this.key = key; this.crew.world(make(), this.gone); this.gone = false; }
  sheet(canvas: HTMLCanvasElement, told: (t: Told) => void): Sheet { const s = new Sheet(this, canvas, told); this.sheets.push(s); return s; }
  drop(s: Sheet) { const i = this.sheets.indexOf(s); if (i >= 0) this.sheets.splice(i, 1); }
  /** Nothing of what there was is shown any more. */
  clear() { this.tiles.clear(); this.steps.clear(); this.gone = true; this.since = this.crew.rev + 1; this.key = ''; }
  private keep(key: string, made: Made, rev: number) {
    this.tiles.set(key, { rev, made, used: ++this.clock });
    if (this.tiles.size > 12000) for (const [k] of [...this.tiles].sort((a, b) => a[1].used - b[1].used).slice(0, 3000)) this.tiles.delete(k);
    const [prefix, step] = key.split('|');
    let all = this.steps.get(prefix);
    if (!all) this.steps.set(prefix, (all = new Set()));
    all.add(Number(step));
  }
  get(key: string): Kept | undefined { const t = this.tiles.get(key); if (t) t.used = ++this.clock; return t; }
  known(prefix: string): number[] { return [...this.steps.get(prefix) ?? []]; }
}
export class Sheet {
  /** What is to be made for it. */
  missing: Job[] = [];
  private picture?: Picture;
  private view?: View;
  private most = 1;
  /** Where the plane is whose tiles are made, and the last one that was there in full: it stays below the next one. */
  private making?: { kind: string; at?: number };
  private whole?: { kind: string; prefix: string };
  private telling?: ReturnType<typeof setTimeout>;
  private drawing = false;
  private readonly glide = new Glide();
  private scaled?: { most: Picture['most']; tiles: Made[] };
  constructor(private readonly all: Sheets, private readonly canvas: HTMLCanvasElement, private readonly told: (t: Told) => void) {}
  /** It is not looked at for now. */
  rest() { this.missing = []; this.picture = undefined; }
  came(_key: string) { this.again(); }
  private again() { if (this.drawing) return; this.drawing = true; requestAnimationFrame(() => { this.drawing = false; if (this.picture) this.draw(this.picture); }); }

  private prefixOf(p: Picture, layer = p.layer) { return JSON.stringify([p.of, layer ?? '', p.cut.plane, atOf(p) ?? '']).replaceAll('|', '/'); }
  private range(p: Picture, v: View, step: number) {
    const size = sizeOf(p.of) * step, wide = v.W / v.scale, high = v.T / v.scale;
    return { i0: Math.floor(v.u0 / size), i1: Math.floor((v.u0 + wide) / size), j0: p.of === 'section' ? 0 : Math.floor(v.v0 / size), j1: p.of === 'section' ? 0 : Math.floor((v.v0 + high) / size) };
  }
  draw(asked: Picture) {
    const { canvas, all } = this, w = canvas.clientWidth, t = canvas.clientHeight, k = devicePixelRatio || 1;
    this.picture = asked;
    if (!w || !t) return;
    // While the plane goes on and on, one after the other is finished; else none would ever be there.
    const kind = JSON.stringify([asked.of, asked.layer, asked.before, asked.cut.plane, asked.surface]), now = atOf(asked);
    if (this.making?.kind !== kind || !this.missing.length) this.making = { kind, at: now };
    const still = this.making.at === now ? asked : withAt(asked, this.making.at!), along = still.cut.plane === 'zy' ? 'z' : 'x', across = still.cut.plane === 'xz' ? 'z' : 'y';
    // On its way to where one is now; the plane itself is at whole blocks.
    const { at: [u, y], going } = this.glide.step([still.cut[along], still.cut[across]], kind, still.cut.size), p = going ? { ...still, cut: { ...still.cut, [along]: u, [across]: y } } : still, { cut } = p;
    const left = p.axes ? LEFT : 0, W = Math.max(1, w - left), T = Math.max(1, t - (p.axes ? BELOW : 0)), scale = T / cut.size, wide = W / scale, up = cut.plane !== 'xz', step = Math.max(1, 2 ** Math.ceil(Math.log2(GRAIN / scale) - 1e-9));
    const v: View = (this.view = { step, prefix: this.prefixOf(p), u0: (cut.plane === 'zy' ? cut.z : cut.x) - wide / 2, v0: (up ? cut.y : cut.z) - cut.size / 2, W, T, left, scale, up });
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(t * k)) { canvas.width = Math.max(1, Math.round(w * k)); canvas.height = Math.max(1, Math.round(t * k)); }
    const g = canvas.getContext('2d')!, { i0, i1, j0, j1 } = this.range(p, v, step), at = atOf(p);
    const wanted: { key: string; i: number; j: number; layer?: string; far: number }[] = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const layer of p.before === undefined ? [p.layer] : [p.layer, p.before]) wanted.push({ key: `${this.prefixOf(p, layer)}|${step}|${i} ${j}`, i, j, layer, far: Math.hypot(i - (i0 + i1) / 2, p.of === 'section' ? 0 : j - (j0 + j1) / 2) });
    wanted.sort((a, b) => a.far - b.far);
    const tiles = new Map(wanted.map((x) => [x.key, all.get(x.key)])), rev = all.crew.rev;
    this.missing = wanted.filter((x) => tiles.get(x.key)?.rev !== rev).map(({ key, i, j, layer }) => ({ key, x: i, z: j, work: { kind: 'tile', of: p.of, layer, plane: cut.plane, at, step, i, j } }));
    // What takes long is there in large cells first.
    if (p.of === 'ground' || p.of === 'biomes') {
      const wide = step * 4, r = this.range(p, v, wide), first: Job[] = [];
      for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) {
        const key = `${v.prefix}|${wide}|${i} ${j}`, below = wanted.some((x) => Math.floor(x.i / 4) === i && Math.floor(x.j / 4) === j && tiles.get(x.key)?.rev !== rev);
        if (below && all.get(key)?.rev !== rev) first.push({ key, x: i, z: j, work: { kind: 'tile', of: p.of, layer: p.layer, plane: cut.plane, at, step: wide, i, j } });
      }
      this.missing.unshift(...first);
    }
    this.scaleTo(p, wanted.filter((x) => x.layer === p.layer).flatMap((x) => tiles.get(x.key) ?? []));
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, t);
    g.save();
    g.beginPath(); g.rect(left, 0, W, T); g.clip();
    g.imageSmoothingEnabled = false;
    const tile = sizeOf(p.of), put = (key: string, i: number, step: number, j: number) => {
      const kept = all.get(key);
      if (!kept) return;
      const image = this.imageOf(p, kept, key), { m, from } = kept.made, x = left + (i * tile * step - v.u0) * scale, bottom = from * step, y = up ? T - (bottom + m * step - v.v0) * scale : (bottom - v.v0) * scale;
      // Whole pixels, so that nothing shines through between them.
      const a = Math.round(x * k) / k, b = Math.round(y * k) / k;
      g.drawImage(image, a, b, Math.round((x + tile * step * scale) * k) / k - a, Math.round((y + m * step * scale) * k) / k - b);
    };
    // While something is missing, what is known of it more or less closely is there.
    const own = wanted.filter((x) => x.layer === p.layer), full = own.every((x) => tiles.get(x.key));
    if (!full) for (const prefix of new Set([this.whole?.kind === kind ? this.whole.prefix : v.prefix, v.prefix])) for (const other of all.known(prefix).filter((s) => (s !== step || prefix !== v.prefix) && s <= step * 16 && s * 8 >= step).sort((a, b) => b - a)) {
      const r = this.range(p, v, other);
      if ((r.i1 - r.i0 + 1) * (r.j1 - r.j0 + 1) > 2000) continue;
      for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) put(`${prefix}|${other}|${i} ${j}`, i, other, j);
    }
    else this.whole = { kind, prefix: v.prefix };
    for (const x of own) put(x.key, x.i, step, x.j);
    if (going || (!this.missing.length && still !== asked)) this.again();
    canvas.dataset.at = `${u.toFixed(2)} ${y.toFixed(2)}`;
    rulers(g, cut, { left, W, T, w, scale, step }, p.axes);
    all.crew.ask();
    this.telling ??= setTimeout(() => { this.telling = undefined; if (this.picture) this.told(this.state()); }, 60);
  }
  /** A few far values, such as those outside of a range, do not make the others all the same. */
  private scaleTo(p: Picture, tiles: Kept[]) {
    if (p.of !== 'values' || p.color === 'solid' || !tiles.length) return;
    // The same tiles have the same values: this is only looked for again when there are others.
    const old = this.scaled;
    if (old && old.most === p.most && old.tiles.length === tiles.length && old.tiles.every((made, i) => made === tiles[i].made)) return;
    this.scaled = { most: p.most, tiles: tiles.map((t) => t.made) };
    const every = Math.max(1, Math.floor((tiles.length * sizeOf(p.of) ** 2) / 12000)), some: number[] = [];
    for (const [n, t] of tiles.entries()) for (let i = (n * 7) % every; i < t.made.values!.length; i += every) { const v = t.made.values![i]; some.push(Number.isFinite(v) ? Math.abs(v) : 0); }
    some.sort((a, b) => a - b);
    const far = some[Math.floor((some.length - 1) * (p.most ? 1 : 0.97))] ?? 0;
    this.most = p.most ? p.most(far) : reachOf(far);
  }
  private imageOf(p: Picture, kept: Kept, key: string): HTMLCanvasElement {
    const { made } = kept, old = p.before === undefined ? undefined : this.all.get(key.replace(this.prefixOf(p), () => this.prefixOf(p, p.before))), style = JSON.stringify([p.color === 'solid', p.style, p.of === 'values' && p.color !== 'solid' ? this.most : 0, p.lit, old?.rev]);
    if (kept.image && kept.style === style) return kept.image;
    const { m, values, ids, hits, rise } = made, image = kept.image ?? document.createElement('canvas'), up = p.cut.plane !== 'xz', tile = sizeOf(p.of);
    image.width = tile;
    image.height = m;
    const g = image.getContext('2d')!, d = g.createImageData(tile, m), wet = colorOf(p.fluid ?? 'minecraft:water'), colors = hits?.map((h) => (p.of === 'biomes' ? (p.paint ?? biomeColor)(h.block) : colored(h, p.lit))), most = this.most, shades = typeof p.color === 'function' ? p.color : (v: number) => shade(v / most);
    for (let i = 0; i < tile; i++) for (let j = 0; j < m; j++) {
      const n = i * m + j, at = ((up ? m - 1 - j : j) * tile + i) * 4;
      let c: Color;
      if (p.of === 'values') {
        const v = values![n], now = v > 0, was = old?.made.values;
        c = p.color === 'solid' ? (was && now !== was[n] > 0 ? (now ? MORE : LESS) : now ? SOLID : AIR) : shades(Number.isNaN(v) ? 0 : v, most);
      } else if (p.of === 'ground') {
        // Lighter where it is higher than to its north, as on the maps of the game; darker the deeper the water is.
        const y = values![n], sea = p.sea ?? -1e9;
        if (!ids![n]) c = sea > -1e8 ? wet : VOID;
        else if (p.heights) c = p.heights(y).map((x) => Math.min(255, x * (1 + rise![n] * 0.07)));
        else { const own = colors![ids![n] - 1]; if (y < sea - 1) { const t = Math.min(0.92, 0.5 + (sea - y) / 40); c = own.map((x, q) => x + (wet[q] - x) * t); } else c = own.map((x) => Math.min(255, x * (1 + rise![n] * 0.1))); }
      } else { const id = ids![n]; c = id === SKY ? HEAVEN : id === CAVE ? CAVES : id ? colors![id - 1] : VOID; }
      d.data[at] = c[0]; d.data[at + 1] = c[1]; d.data[at + 2] = c[2]; d.data[at + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    Object.assign(kept, { image, style });
    return image;
  }
  /** Of the tiles that are there and what of them is in the picture. */
  private *seen(): Generator<{ kept: Kept; before?: Kept; a: number; b: number; c: number; d: number }> {
    const p = this.picture, v = this.view;
    if (!p || !v) return;
    const { step } = v, tile = sizeOf(p.of), { i0, i1, j0, j1 } = this.range(p, v, step), old = p.before === undefined ? undefined : this.prefixOf(p, p.before), u1 = v.u0 + v.W / v.scale, v1 = v.v0 + v.T / v.scale;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const kept = this.all.get(`${v.prefix}|${step}|${i} ${j}`);
      if (!kept) continue;
      const { from, m } = kept.made, part = (low: number, high: number, first: number, n: number) => [Math.max(0, Math.floor(low / step) - first), Math.min(n, Math.ceil(high / step) - first)], [a, b] = part(v.u0, u1, i * tile, tile), [c, d] = part(v.v0, v1, from, m);
      yield { kept, before: old === undefined ? undefined : this.all.get(`${old}|${step}|${i} ${j}`), a, b, c, d };
    }
  }
  private state(): Told {
    const p = this.picture!, v = this.view, counts = new Map<string, number>(), { rev } = this.all.crew;
    let have = 0, cells = 0, solid = 0, more = 0, less = 0;
    for (const { kept: { made, rev: of }, before, a, b, c, d } of this.seen()) {
      if (of === rev) have++;
      const { m, values, ids, hits } = made, ns = hits ? new Uint32Array(hits.length + 1) : undefined;
      for (let i = a; i < b; i++) for (let j = c; j < d; j++) {
        const n = i * m + j;
        if (p.of === 'values') { cells++; const now = values![n] > 0; if (now) solid++; const was = before?.made.values; if (was && now !== was[n] > 0) { if (now) more++; else less++; } } else {
          const id = ids![n];
          if (p.of === 'ground' && id && values![n] < (p.sea ?? -1e9) - 1) { counts.set(p.fluid!, (counts.get(p.fluid!) ?? 0) + 1); continue; }
          if (id && id < CAVE) ns![id]++;
        }
      }
      hits?.forEach((h, i) => { if (ns![i + 1]) counts.set(h.block, (counts.get(h.block) ?? 0) + ns![i + 1]); });
    }
    const all = have + new Set(this.missing.filter((j) => j.work.kind === 'tile' && j.work.step === v?.step).map((j) => `${j.x} ${j.z}`)).size, part = Math.max(1, cells);
    return { step: v?.step ?? 1, have, all, most: this.most, solid: solid / part, more: more / part, less: less / part, counts, share: (passes) => {
      let n = 0, yes = 0;
      for (const { kept: { made }, a, b, c, d } of this.seen()) for (let i = a; i < b; i++) for (let j = c; j < d; j++) { n++; if (passes(made.values![i * made.m + j])) yes++; }
      return yes / Math.max(1, n);
    } };
  }
  /** What is at a pixel of the picture, as far as it is known. */
  at(px: number, py: number): { x: number; y: number; z: number; hit?: Hit; value?: number } | undefined {
    const p = this.picture, v = this.view;
    if (!p || !v || px < v.left || py > v.T) return undefined;
    const { cut } = p, tile = sizeOf(p.of), [x, y, z] = placeAt(cut, (px - v.left - v.W / 2) / v.scale, (py - v.T / 2) / v.scale).map(Math.floor), a = Math.floor((cut.plane === 'zy' ? z : x) / v.step), b = Math.floor((v.up ? y : z) / v.step), i = Math.floor(a / tile), kept = this.all.get(`${v.prefix}|${v.step}|${i} ${p.of === 'section' ? 0 : Math.floor(b / tile)}`);
    if (!kept) return { x, y, z };
    const { m, from, ids, hits, values } = kept.made, j = b - from;
    if (j < 0 || j >= m) return { x, y, z };
    const n = (a - i * tile) * m + j, id = ids?.[n] ?? 0, high = p.of === 'ground' ? values![n] : y;
    return { x, y: high, z, value: values?.[n], ...(p.of === 'ground' && (!id || high < (p.sea ?? -1e9) - 1) ? (p.fluid && (p.sea ?? -1e9) > -1e8 ? { hit: { block: p.fluid } } : {}) : id && id < CAVE ? { hit: hits![id - 1] } : {}) };
  }
}
/** Where the plane of a picture is; the ground from above and the surface have none. */
const atOf = ({ of, surface, roofed, cut }: Picture) => (surface || (of === 'ground' && !roofed) ? undefined : cut.plane === 'xy' ? cut.z : cut.plane === 'zy' ? cut.x : cut.y);
const withAt = (p: Picture, at: number): Picture => ({ ...p, cut: { ...p.cut, [p.cut.plane === 'xy' ? 'z' : p.cut.plane === 'zy' ? 'x' : 'y']: at } });
function reachOf(most: number): number {
  if (most >= 1 || most === 0) return reach([most]);
  // Small values have their own colors: those of a step of a formula often are.
  const p = 10 ** Math.floor(Math.log10(most));
  return Number([1, 2, 5, 10].map((x) => x * p).find((x) => x >= most)!.toPrecision(3));
}
