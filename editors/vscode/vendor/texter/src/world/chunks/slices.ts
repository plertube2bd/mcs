/** Shows a world where it is cut, from the side: the blocks that the 3D picture has there, with their plants, snow and water. What is not known yet is made beside the page. */
import { colorOf } from '../ground/colors.ts';
import { TURF } from '../ground/views.ts';
import { CAVE, HANGING, PLANT, SKY, SLICE, SNOWY, UPPER, WET, type Slice, type WorldSpec } from './build.ts';
import { crew, type Job } from './crew.ts';
import { Glide } from '../webview/glide.ts';
import { lookOf, smallOf, TINT } from './flora.ts';
import type { Tints } from './view.ts';

type Color = readonly number[];
/** `at`: where it is cut; `u` and `y`: the middle of the picture; `size`: so many blocks it is high. */
export interface Cutting { plane: 'xy' | 'zy'; at: number; u: number; y: number; size: number; /** The light on all blocks. */ light: Color; tints: Tints }
interface Kept { rev: number; made: Slice; used: number }
const SNOW = [240, 247, 250], ICE = [150, 186, 246], DIRT = [134, 96, 67], NETHER = [97, 38, 38], VOID = [20, 21, 26], DARK = 32;
/** A number from 0 to 1 that is always the same at a place. */
const dice = (a: number, b: number, c: number) => { let t = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(c + 1, 0xc2b2ae3d); t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d); t = Math.imul(t ^ (t >>> 12), 0x297a2d39); return ((t ^ (t >>> 15)) >>> 0) / 2 ** 32; };

export class SliceView {
  private readonly parts = new Map<string, Kept>();
  private missing: Job[] = [];
  private key = '';
  private clock = 0;
  private now?: Cutting;
  /** Where it was cut when all of it was there last, and where it is being made: one is finished before the next, while one goes on and on. */
  private whole?: string;
  private making?: string;
  private drawing = false;
  private readonly image = document.createElement('canvas');
  /** What the image shows: it is larger than the picture, and is made anew only when that leaves it, or something is another. */
  private drawn?: { key: string; i0: number; i1: number; j0: number; j1: number };
  private readonly glide = new Glide();
  private readonly crew = crew.join({ todo: () => this.missing, take: (key, made, rev) => { if ((this.parts.get(key)?.rev ?? -1) > rev) return; this.parts.set(key, { rev, made: made as Slice, used: ++this.clock }); if (this.now) this.draw(this.now); } });
  constructor(private readonly canvas: HTMLCanvasElement) {}
  world(key: string, make: () => WorldSpec) { if (key === this.key) return; const first = !this.key; this.key = key; this.crew.world(make(), first); }
  /** Another world, of which nothing is like what there was. */
  clear() { this.parts.clear(); this.whole = this.making = undefined; }
  rest() { this.missing = []; this.now = undefined; }
  draw(c: Cutting) {
    this.now = c;
    if (this.drawing) return;
    this.drawing = true;
    requestAnimationFrame(() => { this.drawing = false; if (this.now) this.paint(this.now); });
  }
  private readonly numbers = new WeakMap<Slice, number>();
  private counted = 0;
  private numberOf({ made }: Kept) { let n = this.numbers.get(made); if (n === undefined) this.numbers.set(made, (n = ++this.counted)); return n; }
  private paint(c: Cutting) {
    const { canvas, image } = this, W = canvas.clientWidth, T = canvas.clientHeight, k = devicePixelRatio || 1;
    if (!W || !T) return;
    const scale = T / c.size, { at: [u, y], going } = this.glide.step([c.u, c.y], c.plane, c.size), u0 = u - W / scale / 2, y1 = y + c.size / 2, i0 = Math.floor(u0), i1 = Math.ceil(u0 + W / scale), j0 = Math.floor(y - c.size / 2), j1 = Math.ceil(y1), first = Math.floor(i0 / SLICE), last = Math.floor(i1 / SLICE), { rev } = this.crew, wanted = Array.from({ length: last - first + 1 }, (_, n) => first + n);
    const here = `${c.plane} ${c.at}`, lacks = (cut: string) => wanted.filter((p) => this.parts.get(`${cut}|${p}`)?.rev !== rev);
    if (!this.making?.startsWith(c.plane) || !lacks(this.making).length) this.making = here;
    const cut = this.making, [plane, at] = cut.split(' '), left = lacks(cut), middle = (first + last) / 2;
    this.missing = left.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle)).map((part) => ({ key: `${cut}|${part}`, x: part, z: 0, work: { kind: 'slice', plane: plane as 'xy' | 'zy', at: Number(at), part } }));
    if (!left.length) this.whole = cut;
    if (this.parts.size > 600) for (const [key] of [...this.parts].sort((a, b) => a[1].used - b[1].used).slice(0, 200)) this.parts.delete(key);
    // A block is drawn with so many dots along each side as there are pixels for it.
    const q = Math.max(1, Math.min(8, Math.round(scale * k))), shown = wanted.map((part) => [part, this.parts.get(`${cut}|${part}`) ?? (this.whole ? this.parts.get(`${this.whole}|${part}`) : undefined)] as const);
    for (const [, kept] of shown) if (kept) kept.used = ++this.clock;
    const key = JSON.stringify([q, c.light, c.tints, shown.map(([part, kept]) => [part, kept?.made && this.numberOf(kept)])]);
    let d = this.drawn;
    if (!d || d.key !== key || i0 < d.i0 || i1 > d.i1 || j0 < d.j0 || j1 > d.j1) {
      const more = Math.ceil(c.size / 6);
      d = this.drawn = { key, i0: Math.max(first * SLICE, i0 - more), i1: Math.min((last + 1) * SLICE, i1 + more), j0: j0 - more, j1: j1 + more };
      const w = (d.i1 - d.i0) * q, t = (d.j1 - d.j0) * q;
      image.width = w; image.height = t;
      const g = image.getContext('2d')!, dots = g.createImageData(w, t), painter = new Painter(dots.data, w, q, c.light, c.tints);
      for (const [part, kept] of shown) if (kept) for (let i = Math.max(d.i0, part * SLICE); i < Math.min(d.i1, (part + 1) * SLICE); i++) painter.column(kept.made, i - part * SLICE, i, (i - d.i0) * q, d.j0, d.j1);
      g.putImageData(dots, 0, 0);
    }
    if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(T * k)) { canvas.width = Math.round(W * k); canvas.height = Math.round(T * k); }
    const out = canvas.getContext('2d')!;
    out.setTransform(k, 0, 0, k, 0, 0);
    out.clearRect(0, 0, W, T);
    out.imageSmoothingEnabled = scale * k < 2;
    // On whole pixels, so that the blocks do not shimmer on the way.
    out.drawImage(image, Math.round((d.i0 - u0) * scale * k) / k, Math.round((y1 - d.j1) * scale * k) / k, (d.i1 - d.i0) * scale, (d.j1 - d.j0) * scale);
    canvas.dataset.at = `${u.toFixed(2)} ${y.toFixed(2)}`;
    canvas.dataset.left = String(left.length);
    if (going || (cut !== here && !left.length)) this.draw(c);
    this.crew.ask();
  }
}

/** Draws columns of blocks into a picture, `q` dots for each side of one. */
class Painter {
  private readonly looks = new Map<string, { color: Color; cap?: Color; leaf?: boolean; log?: boolean; small?: ReturnType<typeof smallOf> }>();
  private readonly water: Color;
  constructor(private readonly data: Uint8ClampedArray, private readonly w: number, private readonly q: number, private readonly light: Color, private readonly tints: Tints) { this.water = tints[2].map((x) => x * 255); }
  private tinted(c: Color, tint: number): Color { const t = tint === TINT.grass ? this.tints[0] : tint === TINT.foliage ? this.tints[1] : tint === TINT.water ? this.tints[2] : undefined; return t ? c.map((x, i) => x * t[i]) : c; }
  private look(block: string, plant: boolean) {
    const key = block + plant;
    let l = this.looks.get(key);
    if (l) return l;
    if (plant) { const small = smallOf(block); l = { color: small ? this.tinted(small.color, small.tint) : [90, 130, 60], small }; } else if (block === 'minecraft:grass_block') l = { color: DIRT, cap: this.tinted([188, 188, 188], TINT.grass) }; else if (TURF.includes(block)) l = { color: block.includes('nylium') ? NETHER : DIRT, cap: colorOf(block) }; else if (block === 'minecraft:ice') l = { color: ICE }; else if (/_(leaves|log|stem|wood|hyphae)$|mushroom_(block|stem)$|cactus$|_wart_block$|shroomlight$|chorus|melon$|pumpkin$|roots$/.test(block)) { const v = lookOf(block); l = { color: this.tinted(v.color, v.tint), leaf: v.leaf, log: /_(log|stem)$|cactus$/.test(block) }; } else l = { color: colorOf(block) };
    this.looks.set(key, l);
    return l;
  }
  /** `i`: which column of the part; `u`: where it is in the world; `x`: where in the picture. */
  column(s: Slice, i: number, u: number, x: number, j0: number, j1: number) {
    const { q } = this, { m, from, ids, marks, blocks } = s, at = (y: number) => { const j = y - from; return j < 0 ? 0 : j >= m ? SKY : ids[i * m + j]; };
    // How deep one is below the surface of the water, and what is behind a cave: the rock around it.
    let deep = 0, rock: Color = [90, 90, 94];
    for (let y = Math.min(from + m, j1 + 40); y >= j1; y--) deep = this.wet(at(y), blocks, y - from >= 0 && y < from + m ? marks[i * m + y - from] : 0) ? deep + 1 : 0;
    for (let y = j1 - 1; y >= j0; y--) {
      const id = at(y), mark = id && id < CAVE ? marks[i * m + y - from] : 0, top = (j1 - 1 - y) * q, block = id && id < CAVE ? blocks[id - 1] : '', wet = this.wet(id, blocks, mark);
      deep = wet ? deep + 1 : 0;
      if (id === SKY) continue;
      if (!id) { this.fill(x, top, VOID, u, y, 0.04); continue; }
      if (id === CAVE) { for (let b = y - 1, n = 0; n < 24 && b >= from; b--, n++) { const o = at(b); if (o && o < CAVE && !(marks[i * m + b - from] & PLANT)) { const l = this.look(blocks[o - 1], false); if (!/water|lava/.test(blocks[o - 1])) rock = l.color; break; } } this.fill(x, top, rock.map((v) => v * 0.3), u, y, 0.1); continue; }
      if (wet) { const k = Math.max(0.42, 1 - deep * 0.035), c = this.water.map((v) => v * k); this.fill(x, top, c, u, y, 0.03, deep === 1 && q >= 6 ? 1 : 0); if (!(mark & PLANT)) continue; }
      const l = this.look(block, !!(mark & PLANT));
      if (mark & PLANT) { if (mark & DARK) this.fill(x, top, rock.map((v) => v * 0.3), u, y, 0.1); this.plant(x, top, l, u, y, mark); continue; }
      if (block === 'minecraft:lava') { this.fill(x, top, l.color, u, y, 0.1, 0, true); continue; }
      const cap = mark & SNOWY ? SNOW : l.cap;
      for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) {
        const r = dice(u * 8 + a, y * 8 + b, 3);
        if (l.leaf && q > 2 && r < 0.13) { if (!(mark & SNOWY && b < q / 4)) continue; }
        const edge = l.log && (a === 0 || a === q - 1) && q > 2 ? 0.82 : 1, high = cap && b < Math.max(1, q / 4 + (q > 3 && dice(u * 8 + a, y, 9) < 0.4 ? 1 : 0)), c = high ? cap! : l.color, k = (l.leaf ? 0.74 + 0.34 * r : 0.93 + 0.13 * r) * edge;
        this.dot(x + a, top + b, c, high ? 0.95 + 0.07 * r : k);
      }
    }
  }
  private wet(id: number, blocks: string[], mark: number) { return id > 0 && id < CAVE && (blocks[id - 1] === 'minecraft:water' || !!(mark & WET)); }
  private dot(x: number, y: number, c: Color, k: number, bright = false) { const n = (y * this.w + x) * 4, { data, light } = this; for (let i = 0; i < 3; i++) data[n + i] = c[i] * k * (bright ? 1 : light[i]); data[n + 3] = 255; }
  /** `less`: so many dots at the top are left out. */
  private fill(x: number, top: number, c: Color, u: number, y: number, by: number, less = 0, bright = false) { const { q } = this; for (let b = less; b < q; b++) for (let a = 0; a < q; a++) this.dot(x + a, top + b, c, 1 - by / 2 + by * dice(u * 8 + a, y * 8 + b, 5), bright); }
  private plant(x: number, top: number, { color, small }: { color: Color; small?: ReturnType<typeof smallOf> }, u: number, y: number, mark: number) {
    const { q } = this, form = small?.form ?? 6, upper = !!(mark & UPPER), whole = small?.tall && !upper;
    for (let a = 0; a < q; a++) {
      const r = dice(u * 8 + a, whole || upper ? 0 : y, 7), high = form === 8 ? 1 : form === 7 || whole ? q : Math.max(1, Math.round(q * (0.35 + 0.6 * r))), there = form === 8 ? true : form === 7 ? Math.abs(a + 0.5 - q / 2) < q * 0.22 : small?.head ? Math.abs(a + 0.5 - q / 2) < Math.max(0.6, q * 0.1) : (a % 2 === 0) === (dice(u, a >> 1, 8) < 0.7) || q < 3;
      if (there) for (let n = 0; n < high; n++) this.dot(x + a, mark & HANGING ? top + n : top + q - 1 - n, form === 8 && small?.head ? small.head : color, 0.78 + 0.3 * dice(u * 8 + a, y * 8 + n, 4));
    }
    // Its flower.
    if (small?.head && form !== 8 && !whole) { const mid = q / 2, R = q * 0.27, up = mark & HANGING ? q * 0.7 : q * 0.34; for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) if ((a + 0.5 - mid) ** 2 + (b + 0.5 - up) ** 2 <= R * R || (q < 3 && b === 0)) this.dot(x + a, top + b, small.head, 0.9 + 0.12 * dice(u * 8 + a, y * 8 + b, 6)); }
  }
}
