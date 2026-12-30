/** The picture of a feature in 3D: its blocks with the models and textures of the game, or with plain ones where the game is not installed. It is turned around the middle of what is there. */
import { backOf, sightOf, strideOf, type Camera } from '../chunks/camera.ts';
import { lookOf, smallOf } from '../chunks/flora.ts';
import { short } from '../../item/core/data.ts';
import type { Turn } from '../webview/turn.ts';
import { lookKey, type Looks, type Quad } from './looks.ts';
import { isAir, keyOf, placeOf, type Block, type Place } from './space.ts';

const VERTEX = `#version 300 es
in vec3 place; in vec2 spot; in vec4 tone; uniform mat4 view; uniform vec3 shift; out vec2 at; out vec4 color; void main() { at = spot; color = tone; gl_Position = view * vec4(place + shift, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float; in vec2 at; in vec4 color; uniform sampler2D sheet; uniform float clear; out vec4 done;
void main() { vec4 c = at.x < 0.0 ? vec4(1.0) : texture(sheet, at); if (c.a < (clear > 0.5 ? 0.02 : 0.5)) discard; float a = clear > 0.5 ? c.a * color.a : 1.0; done = vec4(c.rgb * color.rgb * a, a); }`;
/** How much light each side has: up, down, east, west, south, north. */
const LIGHT = [1, 0.5, 0.62, 0.62, 0.82, 0.82], WAYS: Place[] = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
export const TILE = 16;
const WIDE = 64;
type Tone = readonly [number, number, number];
const FOLIAGE: Tone = [0.467, 0.671, 0.184], GRASS: Tone = [0.569, 0.741, 0.349], WATER: Tone = [0.247, 0.463, 0.894];
export const tintOf = (id: string): Tone => { const s = short(id); return s === 'birch_leaves' ? [0.502, 0.655, 0.333] : s === 'spruce_leaves' ? [0.38, 0.6, 0.38] : s === 'mangrove_leaves' ? [0.573, 0.757, 0.255] : s === 'lily_pad' ? [0.125, 0.502, 0.188] : s === 'water' ? WATER : s === 'redstone_wire' ? [0.8, 0.1, 0.1] : /^((oak|jungle|acacia|dark_oak)_leaves|vine)$/.test(s) ? FOLIAGE : s === 'leaf_litter' ? [0.63, 0.45, 0.28] : /_leaves$/.test(s) ? [1, 1, 1] : GRASS; };
const CUBE: number[][] = [[0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], [0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1], [1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0], [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1], [0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1], [1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0]], WHOLE = [0, 0, 0, 1, 1, 1, 1, 0];
/** What a block looks like when there are no files of the game: `plain:` is a texture made here. */
export function plainOf(b: Block): Quad[] {
  const id = short(b.id), small = smallOf(b.id), ore = /_ore$|debris$/.test(id), plant = small && small.form !== 8 && !/_block$/.test(id), tex = `plain:${plant ? 'plant' : ore ? 'ore' : small?.form === 8 ? 'flat' : 'cube'}:${id}`;
  if (plant || /sapling|coral$|coral_fan|bud$|cluster$|torch$|vine|roots$|fire$|dripstone$|spike$|bars$|hanging/.test(id)) return [[0.1, 0.9], [0.9, 0.1]].map(([a, c]) => ({ p: [0.1, 1, a, 0.1, 0, a, 0.9, 0, c, 0.9, 1, c], uv: WHOLE, tex: plant ? tex : `plain:plant:${id}`, flat: true }));
  if (small || /carpet$|lichen|vein$/.test(id)) return [{ p: [0, 0.06, 0, 0, 0.06, 1, 1, 0.06, 1, 1, 0.06, 0], uv: WHOLE, tex: `plain:flat:${id}` }];
  return CUBE.map((p, cull) => ({ p, uv: WHOLE, tex, cull }));
}
function plainTile(tex: string, g: CanvasRenderingContext2D, x: number, y: number) {
  const [, form, id] = tex.split(':'), small = smallOf('minecraft:' + id), look = lookOf('minecraft:' + id), base = (form === 'ore' ? lookOf(/^deepslate/.test(id) ? 'deepslate' : /^nether|debris/.test(id) ? 'netherrack' : 'stone').color : small?.color ?? look.color) as readonly number[], tint = small?.tint ?? look.tint, spot = small?.head ?? (form === 'ore' ? oreColor(id) : undefined), hue = tint === 2 ? FOLIAGE : tint === 1 ? GRASS : [1, 1, 1];
  let s = 7;
  for (const c of id) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  const dice = (n: number) => { const v = Math.sin(n * 12.9898 + s * 0.0001) * 43758.5453; return v - Math.floor(v); }, fill = (c: readonly number[], k: number, i: number, j: number) => { g.fillStyle = `rgb(${c.map((v, n) => Math.max(0, Math.min(255, Math.round(v * hue[n] * k)))).join()})`; g.fillRect(x + i, y + j, 1, 1); };
  for (let i = 0; i < TILE; i++) for (let j = 0; j < TILE; j++) {
    const n = dice(i * 16 + j), high = 4 + dice(i + 900) * 11;
    if (form === 'plant') { if (spot && Math.hypot(i - 7.5, j - 5) < 3) fill(spot, 0.85 + 0.3 * n, i, j); else if (spot ? i > 6 && i < 9 && j > 6 : 15 - j < high && dice(i + 300) > 0.35) fill(base, 0.7 + 0.35 * n, i, j); continue; }
    if (form === 'flat' && dice(Math.floor(i / 3) * 7 + Math.floor(j / 3)) < 0.4) continue;
    const vein = form === 'ore' && dice(Math.floor(i / 3) * 11 + Math.floor(j / 3) * 5 + 77) > 0.74 && (i % 3) + (j % 3) < 4;
    if (vein) fill(spot!, 0.85 + 0.3 * n, i, j); else fill(base, look.leaf && n < 0.25 ? 0.6 : 0.88 + 0.22 * n, i, j);
  }
}
const oreColor = (id: string): Tone => (/coal/.test(id) ? [40, 40, 40] : /iron/.test(id) ? [216, 175, 147] : /copper/.test(id) ? [224, 115, 77] : /gold/.test(id) ? [252, 238, 75] : /redstone/.test(id) ? [230, 20, 20] : /lapis/.test(id) ? [31, 79, 190] : /diamond/.test(id) ? [74, 237, 217] : /emerald/.test(id) ? [23, 221, 98] : /quartz/.test(id) ? [235, 229, 222] : [110, 80, 70]);

/** The models and textures there are, for all pictures of the page. */
export class Shelf {
  readonly quads = new Map<string, Quad[]>();
  private readonly images = new Map<string, { n: number; whole: boolean }>();
  readonly sheet = Object.assign(document.createElement('canvas'), { width: WIDE * TILE, height: 16 * TILE });
  private readonly g = this.sheet.getContext('2d', { willReadFrequently: true })!;
  /** Goes up when something comes. */
  rev = 0;
  /** How many textures there are. */
  get size() { return this.images.size; }
  textures(): Set<string> { return new Set([...this.images.keys()].filter((k) => !k.startsWith('plain:'))); }
  private place(tex: string, draw: (x: number, y: number) => void) {
    const n = this.images.get(tex)?.n ?? this.images.size, x = (n % WIDE) * TILE, y = Math.floor(n / WIDE) * TILE;
    if (y + TILE > this.sheet.height) { const old = this.g.getImageData(0, 0, this.sheet.width, this.sheet.height); this.sheet.height *= 2; this.g.putImageData(old, 0, 0); }
    this.g.clearRect(x, y, TILE, TILE);
    draw(x, y);
    const d = this.g.getImageData(x, y, TILE, TILE).data;
    let whole = true;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { whole = false; break; }
    this.images.set(tex, { n, whole });
    this.rev++;
  }
  image(tex: string): { n: number; whole: boolean } { if (!this.images.has(tex)) this.place(tex, (x, y) => { if (tex.startsWith('plain:')) plainTile(tex, this.g, x, y); }); return this.images.get(tex)!; }
  async add({ blocks, textures }: Looks) {
    await Promise.all(Object.entries(textures).map(async ([k, uri]) => { const i = new Image(); i.src = uri; try { await i.decode(); } catch { return; } this.g.imageSmoothingEnabled = false; this.place(k, (x, y) => this.g.drawImage(i, 0, 0, i.width, i.width, x, y, TILE, TILE)); }));
    for (const [k, q] of Object.entries(blocks)) { const there = q.filter((x) => this.images.has(x.tex)); if (there.length) this.quads.set(k, there); }
    this.rev++;
  }
  private readonly files = new Map<string, HTMLImageElement>();
  /** Textures as files, of which parts are asked for by `tile`. */
  async keep(textures: Record<string, string>) { await Promise.all(Object.entries(textures).map(async ([k, uri]) => { const i = new Image(); i.src = uri; try { await i.decode(); } catch { return; } this.files.set(k, i); })); }
  /** A texture, or a part of one, in its tile; nothing when it is not there. */
  tile(tex: string): { n: number; whole: boolean } | undefined {
    const known = this.images.get(tex);
    if (known) return known;
    const [file, part] = tex.split('#'), i = this.files.get(file);
    if (!i) return undefined;
    const [x, y, w, h] = part ? part.split(',').map(Number) : [0, 0, i.width, i.width < i.height && i.height % i.width === 0 ? i.width : i.height];
    this.place(tex, (a, b) => { this.g.imageSmoothingEnabled = false; this.g.drawImage(i, x, y, w, h, a, b, TILE, TILE); });
    return this.images.get(tex);
  }
  of(b: Block): Quad[] { const key = lookKey(b); let q = this.quads.get(key); if (!q) { q = plainOf(b); if (!q.length) q = []; } return q; }
  /** Whether nothing is to be seen behind a block. */
  whole(b: Block): boolean { const q = this.of(b); return q.length >= 6 && [0, 1, 2, 3, 4, 5].every((n) => q.some((x) => x.cull === n && this.image(x.tex).whole)); }
  private readonly means = new Map<string, readonly [number, number, number] | undefined>();
  private meansRev = -1;
  /** The color of a block from above, as its texture is in the middle; nothing while that is not known. */
  color(b: Block): readonly [number, number, number] | undefined {
    if (this.meansRev !== this.rev) { this.means.clear(); this.meansRev = this.rev; }
    const key = lookKey(b);
    if (this.means.has(key)) return this.means.get(key);
    const q = this.quads.get(key), top = q?.find((x) => x.cull === 0) ?? q?.find((x) => Math.abs(x.p[1] - x.p[7]) < 0.01) ?? q?.[0];
    let is: readonly [number, number, number] | undefined;
    if (top) {
      const { n } = this.image(top.tex), d = this.g.getImageData((n % WIDE) * TILE, Math.floor(n / WIDE) * TILE, TILE, TILE).data, sum = [0, 0, 0], t = top.tint ? tintOf(b.id) : [1, 1, 1];
      let many = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { many++; for (let c = 0; c < 3; c++) sum[c] += d[i + c]; }
      if (many) is = [0, 1, 2].map((c) => (sum[c] / many) * t[c]) as unknown as [number, number, number];
    }
    this.means.set(key, is);
    return is;
  }
  /** A block from one side, for pictures without depth. */
  icon(b: Block, side: number): { x: number; y: number; tint?: Tone } | undefined { if (isAir(b)) return undefined; const all = this.of(b), q = all.find((x) => x.cull === side) ?? all[0]; if (!q) return undefined; const { n } = this.image(q.tex); return { x: (n % WIDE) * TILE, y: Math.floor(n / WIDE) * TILE, ...(q.tint ? { tint: tintOf(b.id) } : {}) }; }
}
interface Part { array: WebGLVertexArrayObject; buffers: WebGLBuffer[]; count: number }
export interface Model { blocks: ReadonlyMap<number, Block>; /** What is around them, for which sides are not seen. */ around?: (x: number, y: number, z: number) => Block | undefined; /** Shown, but not a part of it. */ base?: [Place, Block][]; /** Without a net below. */ bare?: boolean }
/** Many numbers in a row. */
class Floats {
  private of = new Float32Array(4096);
  length = 0;
  push(...v: number[]) { if (this.length + v.length > this.of.length) { const more = new Float32Array(this.of.length * 2); more.set(this.of); this.of = more; } for (let i = 0; i < v.length; i++) this.of[this.length++] = v[i]; }
  all() { return this.of.subarray(0, this.length); }
}
export class ModelView {
  private gl: WebGL2RenderingContext | null = null;
  private program?: WebGLProgram;
  private solid?: Part;
  private clear?: Part;
  private lines?: Part;
  private image?: WebGLTexture;
  private imageRev = -1;
  private model?: Model;
  private madeRev = -1;
  private work?: Generator<void>;
  private low: Place = [0, 0, 0];
  private high: Place = [1, 1, 1];
  readonly turn: Turn = { yaw: 0.72, pitch: 0.42 };
  zoom = 1;
  /** How far the middle was moved. */
  readonly pan = [0, 0, 0];
  /** One went from where all of it is seen: the picture is turned around the one who looks then, as in the other editors. */
  private free = false;
  private waiting = false;
  private roomy = 1;
  /** From how far all of it is seen, where 1 leaves room for each way it is turned. */
  close = 1;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly shelf: Shelf) {
    canvas.addEventListener('webglcontextlost', () => { this.gl = null; this.solid = this.clear = this.lines = this.edges = undefined; this.work = undefined; this.framed = false; this.image = undefined; this.imageRev = this.madeRev = -1; });
    canvas.addEventListener('webglcontextrestored', () => this.draw());
  }
  show(model: Model, fit: boolean) {
    this.model = model;
    this.madeRev = -1;
    const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
    for (const [k, b] of model.blocks) if (!isAir(b)) placeOf(k).forEach((v, i) => { low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v + 1); });
    if (low[0] > high[0]) for (const [p] of model.base ?? []) p.forEach((v, i) => { low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v + 1); });
    if (low[0] > high[0]) { low.fill(0); high.fill(1); }
    // Some of the ground around it is to be seen too.
    this.roomy = model.base?.length ? 1.16 : 1;
    const was = this.middle();
    this.low = low as unknown as Place; this.high = high as unknown as Place;
    // One stays where one is.
    if (this.free && !fit) { const now = this.middle(); this.pan[0] += was.x - now.x; this.pan[1] += was.y - now.y; this.pan[2] += was.z - now.z; }
    if (fit) this.fit();
    this.draw();
  }
  fit() { this.zoom = 1; this.free = false; this.pan.fill(0); this.draw(); }
  /** What is looked at, and from where. */
  private middle(): Camera { return { x: (this.low[0] + this.high[0]) / 2 + this.pan[0], y: (this.low[1] + this.high[1]) / 2 + this.pan[1], z: (this.low[2] + this.high[2]) / 2 + this.pan[2] }; }
  private eye() { return backOf(this.middle(), this.turn, this.away()); }
  /** How far it is to what is shown. */
  private far() { const e = this.eye(); return Math.hypot(...[e.x, e.y, e.z].map((v, i) => Math.max(this.low[i] - v, v - this.high[i], 0))); }
  look(to: Turn) {
    const was = this.eye();
    Object.assign(this.turn, to);
    if (this.free) { const now = this.eye(); this.pan[0] += was.x - now.x; this.pan[1] += was.y - now.y; this.pan[2] += was.z - now.z; }
    this.draw();
  }
  /** Goes to the right, ahead and up, in parts of the picture: slower where it is near. */
  stride() { const long = Math.hypot(this.high[0] - this.low[0], this.high[1] - this.low[1], this.high[2] - this.low[2]); return Math.max(6, long / 8, Math.min(this.far(), long)); }
  go(right: number, ahead: number, up: number) {
    const k = this.stride(), [x, z] = strideOf(this.turn, right * k, ahead * k);
    this.free = true;
    this.pan[0] += x; this.pan[1] += up * k; this.pan[2] += z;
    this.draw();
  }
  private context() {
    if (this.gl) return this.gl;
    const gl = this.canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
    if (!gl || gl.isContextLost()) return null;
    const p = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
    ['place', 'spot', 'tone'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
    this.program = p;
    return (this.gl = gl);
  }
  private load(gl: WebGL2RenderingContext, data: Floats, old?: Part): Part | undefined {
    if (old) { gl.deleteVertexArray(old.array); for (const b of old.buffers) gl.deleteBuffer(b); }
    if (!data.length) return undefined;
    const array = gl.createVertexArray()!, b = gl.createBuffer()!;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data.all(), gl.STATIC_DRAW);
    for (const [i, n, at] of [[0, 3, 0], [1, 2, 3], [2, 4, 5]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, at * 4); }
    gl.bindVertexArray(null);
    return { array, buffers: [b], count: data.length / 9 };
  }
  /** Makes what is drawn from the blocks. What is large takes some pictures: that which was there stays until then. */
  private *make(gl: WebGL2RenderingContext): Generator<void> {
    const { model, shelf } = this, solid = new Floats(), clear = new Floats(), lines = new Floats();
    if (!model) return;
    // The textures first, so that the sheet does not grow while places in it are written down.
    interface Kind { id: string; quads: Quad[]; whole: boolean; thick: boolean; fluid: boolean; clear: boolean; tint: Tone; air: boolean }
    const kinds = new Map<string, Kind>(), known = new Map<Block, Kind>(), kindOf = (b: Block): Kind => {
      let k = known.get(b);
      if (k) return k;
      const name = lookKey(b);
      k = kinds.get(name);
      if (!k) { const air = isAir(b), quads = air ? [] : shelf.of(b); for (const q of quads) shelf.image(q.tex); const whole = !air && shelf.whole(b), fluid = /:(water|lava)$/.test(b.id); kinds.set(name, (k = { id: b.id, quads, whole, thick: whole || /_leaves$/.test(b.id), fluid, clear: /:(water|.*ice|.*glass|slime_block|honey_block)$/.test(b.id) && !/packed|blue_ice/.test(b.id), tint: tintOf(b.id), air })); }
      known.set(b, k);
      return k;
    };
    const map = new Map<number, Kind>(), base = new Map<number, Kind>();
    for (const [k, b] of model.blocks) { const kind = kindOf(b); if (!kind.air) map.set(k, kind); }
    for (const [p, b] of model.base ?? []) { const k = keyOf(...p), kind = kindOf(b); if (!kind.air && !map.has(k)) { map.set(k, kind); base.set(k, kind); } }
    const step = (x: number, y: number, z: number) => (x * 2048 + y) * 2048 + z, ways = WAYS.map((w) => step(...w)), rows = shelf.sheet.height / TILE, thick = (k: number) => (map.get(k)?.thick ? 1 : 0);
    // Of each face, where the light at its corners is from.
    const corners = new Map<Quad, { shade: number; at: number; x: number[]; u: number[]; near: [number, number, number][] }>();
    const faceOf = (q: Quad) => {
      let f = corners.get(q);
      if (f) return f;
      const w = q.cull === undefined ? undefined : WAYS[q.cull], u = [q.p[3] - q.p[0], q.p[4] - q.p[1], q.p[5] - q.p[2]], v = [q.p[9] - q.p[0], q.p[10] - q.p[1], q.p[11] - q.p[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...n) || 1, side = Math.abs(n[1]) > long * 0.7 ? (n[1] > 0 ? 0 : 1) : Math.abs(n[0]) > long * 0.72 ? 2 : Math.abs(n[2]) > long * 0.72 ? 4 : -1, { n: tile } = shelf.image(q.tex), X = tile % WIDE, Y = Math.floor(tile / WIDE), inset = 0.02, near: [number, number, number][] = [];
      if (w) for (let i = 0; i < 4; i++) { const p = [q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]], d = [0, 1, 2].filter((k) => !w[k]).map((k) => { const s: [number, number, number] = [0, 0, 0]; s[k] = p[k] > 0.5 ? 1 : -1; return step(...s); }); near.push([d[0], d[1], d[0] + d[1]]); }
      corners.set(q, (f = { shade: q.flat ? 0.95 : side < 0 ? 0.86 : LIGHT[side], at: q.cull === undefined ? 0 : ways[q.cull], x: q.p, u: [0, 1, 2, 3].flatMap((i) => [(X + Math.max(inset, Math.min(1 - inset, q.uv[i * 2]))) / WIDE, (Y + Math.max(inset, Math.min(1 - inset, q.uv[i * 2 + 1]))) / rows]), near }));
      return f;
    };
    let until = performance.now() + 10, count = 0;
    for (const [k, kind] of map) {
      if (++count % 512 === 0 && performance.now() > until) { yield; until = performance.now() + 10; }
      const z = (k % 2048) - 1024, y = (Math.floor(k / 2048) % 2048) - 1024, x = Math.floor(k / 4194304) - 1024, out = kind.clear ? clear : solid, dim = base.has(k) ? 0.92 : 1;
      for (const q of kind.quads) {
        const f = faceOf(q);
        if (f.at) { const beside = map.get(k + f.at); if (beside && (beside.whole || ((kind.fluid || kind.clear) && beside.id === kind.id))) continue; }
        const [a, b, c] = q.tint ? kind.tint : [1, 1, 1];
        for (const i of [0, 1, 2, 0, 2, 3]) {
          let l = f.shade * dim;
          if (f.at && !kind.fluid) { const o = k + f.at, [d, e, g] = f.near[i], p = thick(o + d), r = thick(o + e); l *= 1 - 0.17 * (p + r + (p && r ? 1 : thick(o + g))); }
          out.push(x + f.x[i * 3], y + f.x[i * 3 + 1], z + f.x[i * 3 + 2], f.u[i * 2], f.u[i * 2 + 1], a * l, b * l, c * l, kind.fluid ? 0.85 : 1);
        }
      }
    }
    const line = (p: number[], c: Tone, a: number) => { for (let i = 0; i < p.length; i += 3) lines.push(p[i], p[i + 1], p[i + 2], -1, -1, c[0], c[1], c[2], a); };
    // Where there is no ground, a net below it shows how large it is.
    if (!model.base?.length && !model.bare) { const [a, , c] = this.low, [d, , f] = this.high, y = this.low[1] - 0.02, m = 2, g: Tone = [0.5, 0.5, 0.5]; if (d - a < 200 && f - c < 200) { for (let x = a - m; x <= d + m; x++) line([x, y, c - m, x, y, f + m], g, 0.45); for (let z = c - m; z <= f + m; z++) line([a - m, y, z, d + m, y, z], g, 0.45); } }
    this.solid = this.load(gl, solid, this.solid); this.clear = this.load(gl, clear, this.clear); this.lines = this.load(gl, lines, this.lines);
  }
  /** Frames around parts of what is shown, each with a color. */
  frame(boxes: { low: Place; high: Place; color: Tone; soft?: boolean }[]) { this.frames = boxes; this.framed = false; this.draw(); }
  private frames: { low: Place; high: Place; color: Tone; soft?: boolean }[] = [];
  private framed = true;
  private edges?: Part;
  private makeFrames(gl: WebGL2RenderingContext) {
    const out = new Floats();
    for (const { low, high, color, soft } of this.frames) { const e = 0.02, a = low.map((v) => v - e), b = high.map((v) => v + e), at = (n: number) => [n & 1 ? b[0] : a[0], n & 2 ? b[1] : a[1], n & 4 ? b[2] : a[2]]; for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) for (const p of [at(i), at(i | bit)]) out.push(p[0], p[1], p[2], -1, -1, color[0], color[1], color[2], soft ? 0.35 : 1); }
    this.edges = this.load(gl, out, this.edges);
  }
  /** How far a pixel goes where the model is. */
  pixel() { return (2 * this.away()) / 2.4 / Math.max(1, this.canvas.clientHeight); }
  private away() { const d = Math.hypot(this.high[0] - this.low[0], this.high[1] - this.low[1], this.high[2] - this.low[2]); return (Math.max(3, d * 1.42 * this.close) * this.roomy) / this.zoom; }
  draw() {
    if (this.waiting) return;
    this.waiting = true;
    requestAnimationFrame(() => {
      this.waiting = false;
      const c = this.canvas, k = devicePixelRatio || 1;
      if (!c.clientWidth || !this.model) return;
      const gl = this.context();
      if (!gl) return;
      if (this.madeRev !== this.shelf.rev) { this.work = this.make(gl); this.madeRev = this.shelf.rev; }
      if (this.work) { if (this.work.next().done) this.work = undefined; else this.draw(); }
      if (!this.framed) { this.framed = true; this.makeFrames(gl); }
      if (this.imageRev !== this.shelf.rev) { this.image ??= gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.image); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.shelf.sheet); for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v); this.imageRev = this.shelf.rev; }
      const w = Math.max(1, Math.round(c.clientWidth * k)), h = Math.max(1, Math.round(c.clientHeight * k));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const away = this.away(), eye = this.eye(), near = Math.max(0.1, this.far() / 4), p = this.program!, u = (n: string) => gl.getUniformLocation(p, n);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(p);
      gl.enable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(u('view'), false, sightOf(this.turn, Math.min(w / h, 1e3), away * 4 + 400, near, w < h ? 2.4 * (w / h) : 2.4));
      gl.uniform3f(u('shift'), -eye.x, -eye.y, -eye.z);
      gl.bindTexture(gl.TEXTURE_2D, this.image!);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const part = (x: Part | undefined, clear: number, mode: number = gl.TRIANGLES) => { if (!x) return; gl.uniform1f(u('clear'), clear); gl.bindVertexArray(x.array); gl.drawArrays(mode, 0, x.count); };
      part(this.solid, 0);
      gl.depthMask(false);
      part(this.lines, 1, gl.LINES);
      part(this.edges, 1, gl.LINES);
      part(this.clear, 1);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    });
  }
}
