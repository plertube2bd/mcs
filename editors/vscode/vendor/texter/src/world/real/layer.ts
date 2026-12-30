/** The chunks of the game in the 3D view of World RenderER: asks for those around one, has their faces made, and draws them in place of those that were only computed. */
import type { Quad, Variants } from '../feature/looks.ts';
import type { Shelf } from '../feature/view.ts';
import { seenBox, type Camera } from '../chunks/camera.ts';
import { keyOf } from '../chunks/plan.ts';
import { loadSheet } from '../chunks/skins.ts';
import { decode, inflate, States, type Decoded } from './chunk.ts';
import { SIZE, type Fluids, type Mesh, type RealLook, type RealSpec } from './mesh.ts';
import { Order, stepAt } from './order.ts';
import type { Answer, Told } from './worker.ts';
import SOURCE from './worker.ts?worker';

const GROUP = 8, VERTEX = `#version 300 es
in vec4 place; in vec2 spot; in vec4 tone; in vec4 lit; uniform mat4 view; uniform vec3 shift; uniform vec3 sun; uniform vec3 base; uniform float full; out vec2 on; flat out float layer; out vec4 color; out float far; flat out float twin;
float bright(float l) { float f = l / 60.0; return f / (4.0 - 3.0 * f); }
// As the game has it: that of the sky, that of lamps, which is warmer, and what there is everywhere.
vec3 lamp() { float l = bright(lit.y) * 1.5; vec3 v = clamp(vec3(l, l * ((l * 0.6 + 0.4) * 0.6 + 0.4), l * (l * l * 0.6 + 0.4)) + bright(lit.x) * sun + base, 0.0, 1.0), n = 1.0 - pow(1.0 - v, vec3(4.0)); return mix(0.05 + 0.95 * mix(v, n, 0.5), vec3(1.0), full); }
void main() { twin = lit.z == 7.0 ? 1.0 : 0.0; on = spot; layer = place.w; color = vec4(tone.rgb * lamp(), tone.a); vec3 p = vec3(place.x / 1024.0 - 8.0, place.y / 32.0 + lit.w / 8192.0 - 8.0, place.z / 1024.0 - 8.0) + shift; far = length(p.xz); gl_Position = view * vec4(p, 1.0); }`, FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DArray; in vec2 on; flat in float layer; in vec4 color; in float far; flat in float twin; uniform sampler2DArray sheet; uniform vec2 haze; uniform vec3 mist; uniform float clear; uniform float fine; out vec4 done;
void main() {
  if (twin > 0.5 && !gl_FrontFacing) discard;
  vec4 t = texture(sheet, vec3(on, layer));
  // What is far away gets smaller than its spots: what is left of them has to be enough. Leaves are whole there, as those behind are not drawn.
  if (clear < 0.5) { if (t.a < mix(0.5, 0.25, smoothstep(24.0, 120.0, far))) { if (color.a > 0.6 || far < fine) discard; t.rgb *= 0.55; } }
  else if (t.a < 0.02) discard;
  float h = smoothstep(haze.x, haze.y, far), a = clear > 0.5 ? mix(t.a, 1.0, h) : 1.0;
  done = vec4(mix(t.rgb * color.rgb, mist, h) * a, a);
}`;
interface Part { array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number; /** For what one can see through. */ sorted?: { by: Order; index: WebGLBuffer; from?: [number, number, number] } }
type Name = 'main' | 'fine' | 'deep' | 'water';
const NAMES: Name[] = ['main', 'fine', 'deep', 'water'];
interface Shown { x: number; z: number; low: number; high: number; rev: number; parts: Partial<Record<Name, Part>>; /** What was not loaded yet, as it is not seen from afar. */ kept: Partial<Record<Name, Uint8Array>> }
export interface LayerHost {
  shelf: Shelf; told(): void;
  /** Asks for the looks of blocks, which come by `learn`; and for groups of chunks, which come by `take`. */
  looks(blocks: string[]): void; ask(groups: [number, number][]): void;
}
/** All there is of a world: its chunks, and what was made of them. */
interface Store { data: Map<string, Uint8Array>; groups: Set<string>; shown: Map<string, Shown>; bad: Set<string> }
const empty = (): Store => ({ data: new Map(), groups: new Set(), shown: new Map(), bad: new Set() }), STORES = 3;
interface Hand { worker: Worker; busy: number; has: Set<string> }
export class RealLayer {
  /** Whether it is shown at all. */
  on = false;
  /** The worlds that were seen last: one comes back to them without anything being loaded or made again. */
  private readonly stores = new Map<string, Store>();
  private store = empty();
  private id = '';
  private get data() { return this.store.data; }
  private get groups() { return this.store.groups; }
  private get shown() { return this.store.shown; }
  private get bad() { return this.store.bad; }
  private readonly hands: Hand[] = [];
  private readonly asked = new Map<string, number>();
  private readonly known = new Set<string>();
  /** Chunks that wait for the looks of some blocks. */
  private readonly waiting = new Map<string, string[]>();
  private spec?: RealSpec;
  private rev = 0;
  private readonly revs = new Map<string, number>();
  private lastAsk = '';
  private camera: Camera = { x: 0, y: 0, z: 0 };
  private distance = 12;
  private readonly wantedLooks = new Set<string>();
  private lookTimer?: ReturnType<typeof setTimeout>;
  private readonly learned: Told[] = [];
  /** All is as bright as at noon, also in caves; else `base` is what light there is everywhere. */
  full = true;
  base: readonly [number, number, number] = [0, 0, 0];
  constructor(private readonly host: LayerHost) {}
  /** Another world, or the same with another cut or other colors. `keep`: it may be shown again as it is, when one comes back to it. */
  world(id: string, spec: RealSpec, keep = true) {
    const by = id + JSON.stringify(spec), fresh = id !== this.id;
    let rev = this.revs.get(by);
    if (rev === undefined) this.revs.set(by, (rev = this.revs.size + 1));
    this.spec = spec; this.rev = rev;
    if (fresh) {
      if (!this.keeps) this.stores.delete(this.id);
      if (!this.stores.has(this.id)) this.gone.push(...this.store.shown.values());
      this.id = id; this.keeps = keep;
      this.store = this.stores.get(id) ?? empty();
      this.stores.delete(id); this.stores.set(id, this.store);
      for (const [k, old] of this.stores) { if (this.stores.size <= STORES) break; this.stores.delete(k); this.gone.push(...old.shown.values()); }
      this.lastAsk = ''; this.ready.clear();
      for (const h of this.hands) h.has.clear();
    }
    this.asked.clear(); this.waiting.clear(); this.bad.clear();
    for (const h of this.hands) this.tell(h, { type: 'spec', rev, spec, fresh });
  }
  private keeps = false;
  private tell(h: Hand, m: Told) { h.worker.postMessage(m); }
  private start() {
    if (this.hands.length) return;
    const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' })), many = Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 4) * 0.6)));
    for (let i = 0; i < many; i++) {
      const h: Hand = { worker: new Worker(url), busy: 0, has: new Set() };
      h.worker.onmessage = ({ data }: MessageEvent<Answer>) => { h.busy--; this.answer(data); };
      if (this.spec) this.tell(h, { type: 'spec', rev: this.rev, spec: this.spec, fresh: true });
      for (const m of this.learned) this.tell(h, m);
      this.hands.push(h);
    }
  }
  take(group: [number, number], chunks: { x: number; z: number; data: Uint8Array }[], whole = true) {
    for (const c of chunks) {
      const k = keyOf(c.x, c.z);
      // One that has changed is made anew, with those beside it; until then the old one is seen.
      if (this.data.has(k)) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const o = keyOf(c.x + i, c.z + j), s = this.shown.get(o); if (s) s.rev = -1; this.bad.delete(o); this.asked.delete(o); }
      this.data.set(k, c.data); this.ready.delete(k); for (const h of this.hands) h.has.delete(k);
    }
    if (whole) this.groups.add(group.join(' '));
    this.work(); this.host.told();
  }
  /** What blocks look like; with the textures there may be, so that each side knows its tile. */
  async learn(blocks: Record<string, Variants>, textures: Record<string, string>) {
    const { shelf } = this.host, looks: Record<string, RealLook> = {}, tile = (n: string) => shelf.tile(`assets/minecraft/textures/block/${n}.png`)?.n ?? 0;
    await shelf.keep(textures);
    const quad = (q: Quad) => { const t = shelf.tile(q.tex); return t && { p: q.p, uv: q.uv, n: t.n, whole: t.whole, ...(q.tint ? { tint: true } : {}), ...(q.cull === undefined ? {} : { cull: q.cull }), ...(q.flat ? { flat: true } : {}) }; };
    for (const [k, v] of Object.entries(blocks)) { looks[k] = v.map((x) => ({ w: x.w, q: x.q.map(quad).filter((q) => q !== undefined) })); this.known.add(k); this.wantedLooks.delete(k); }
    const fluids: Fluids = { water: [tile('water_still'), tile('water_flow')], lava: [tile('lava_still'), tile('lava_flow')] }, m: Told = { type: 'looks', looks, ...(this.learned.length ? {} : { fluids }) };
    this.learned.push(m);
    for (const h of this.hands) this.tell(h, m);
    for (const [k, needs] of this.waiting) if (needs.every((n) => this.known.has(n))) this.waiting.delete(k);
    this.work(); this.host.told();
  }
  /** Another version of the game: its blocks may look otherwise. */
  forget() { for (const o of [this.store, ...this.stores.values()]) for (const x of o.shown.values()) x.rev = -1; this.known.clear(); this.learned.length = 0; this.wantedLooks.clear(); for (const h of this.hands) h.worker.terminate(); this.hands.length = 0; }
  private want(names: string[]) {
    for (const n of names) if (!this.known.has(n)) this.wantedLooks.add(n);
    clearTimeout(this.lookTimer);
    this.lookTimer = setTimeout(() => { const all = [...this.wantedLooks]; for (let i = 0; i < all.length; i += 300) this.host.looks(all.slice(i, i + 300)); }, 30);
  }
  private answer(m: Answer) {
    if (m.rev === this.rev) {
      this.asked.delete(m.key);
      if (m.needs) { this.waiting.set(m.key, m.needs); this.want(m.needs); }
      if (m.failed) this.bad.add(m.key);
      if (m.mesh) this.put(m.key, m.mesh);
    }
    this.work();
  }
  private put(key: string, m: Mesh) {
    const [x, z] = key.split(' ').map(Number), old = this.shown.get(key);
    if (old) this.gone.push(old);
    this.shown.set(key, { x, z, low: m.low, high: m.high, rev: this.rev, parts: {}, kept: Object.fromEntries(NAMES.filter((n) => m[n].length).map((n) => [n, m[n]])) });
    this.host.told();
  }
  private readonly gone: Shown[] = [];
  /** So far one sees, the nearest first. */
  private around(n: number): { x: number; z: number; far: number }[] {
    const { x, z } = this.camera, out: { x: number; z: number; far: number }[] = [], a = Math.floor(x / 16), b = Math.floor(z / 16), r = Math.ceil(n) + 1;
    for (let i = a - r; i <= a + r; i++) for (let k = b - r; k <= b + r; k++) { const far = Math.hypot(i + 0.5 - x / 16, k + 0.5 - z / 16); if (far <= n + 0.7) out.push({ x: i, z: k, far }); }
    return out.sort((p, q) => p.far - q.far);
  }
  private there(x: number, z: number) { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) if (!this.data.has(keyOf(x + i, z + k))) return false; return true; }
  private work() {
    if (!this.on || !this.spec || !this.data.size) return;
    this.start();
    const free = this.hands.filter((h) => h.busy < 2);
    if (!free.length) return;
    let n = 0;
    for (const c of this.around(this.distance)) {
      const key = keyOf(c.x, c.z);
      if (this.asked.has(key) || this.waiting.has(key) || this.bad.has(key) || this.shown.get(key)?.rev === this.rev || !this.there(c.x, c.z)) continue;
      // Those beside each other are made by the same one, which has read what they share.
      const own = this.hands[(((c.x >> 2) * 7 + (c.z >> 2) * 13) % this.hands.length + this.hands.length) % this.hands.length], h = own.busy < 2 ? own : free.find((f) => f.busy < 1);
      if (!h) { if (++n > 40) break; continue; }
      for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const o = keyOf(c.x + i, c.z + k); if (!h.has.has(o)) { h.has.add(o); this.tell(h, { type: 'chunk', key: o, data: this.data.get(o)! }); } }
      h.busy++;
      this.asked.set(key, this.rev);
      this.tell(h, { type: 'job', rev: this.rev, key, x: c.x, z: c.z });
      if (this.hands.every((f) => f.busy > 1)) break;
    }
  }
  /** Where one is: what is missing around there is asked for. */
  update(camera: Camera, distance: number) {
    this.camera = camera; this.distance = distance;
    const want = new Map<string, [number, number]>();
    for (const c of this.around(distance + 1.5)) { const g: [number, number] = [Math.floor(c.x / GROUP), Math.floor(c.z / GROUP)], k = g.join(' '); if (!this.groups.has(k) && !want.has(k)) want.set(k, g); }
    const all = [...want.values()], by = JSON.stringify(all);
    if (by !== this.lastAsk) { this.lastAsk = by; this.host.ask(all); }
    this.work();
  }
  /** Asked for again, as when the one who makes them began anew. */
  again() { this.lastAsk = ''; }
  has(key: string) { return this.on && this.shown.has(key); }
  /** How many of the chunks in sight are there. */
  state(): { have: number; all: number } { const all = this.around(this.distance); return { have: all.filter((c) => this.shown.get(keyOf(c.x, c.z))?.rev === this.rev).length, all: all.length }; }

  // ---- what is at a place ----------------------------------------------------------------------------------

  private readonly states = new States();
  private readonly ready = new Map<string, Decoded>();
  private async chunk(x: number, z: number): Promise<Decoded | undefined> { const k = keyOf(x, z), known = this.ready.get(k), data = this.data.get(k); if (known || !data) return known; const is = decode(await inflate(data), this.states); if (this.ready.size > 24) this.ready.delete(this.ready.keys().next().value!); this.ready.set(k, is); return is; }
  /** How high the ground is at a place, or what stands on it; nothing while its chunk is not there. */
  async top(x: number, z: number): Promise<number | undefined> { const c = await this.chunk(Math.floor(x / 16), Math.floor(z / 16)); if (!c) return undefined; for (let y = c.high * 16 + 15; y >= c.low * 16; y--) { const s = c.sections.get(y >> 4), n = s ? (s.ids ? s.ids[((y & 15) << 8) | ((z & 15) << 4) | (x & 15)] : s.one) : 0; if (n && !/^minecraft:(cave_|void_)?air$/.test(this.states.names[n])) return y; } return undefined; }
  /** The first block that a look from a place along a way meets. */
  async hit(from: Camera, way: readonly [number, number, number], far = 220): Promise<{ x: number; y: number; z: number; block: string } | undefined> {
    const p = [from.x, from.y, from.z], at = p.map(Math.floor), step = way.map(Math.sign), next = p.map((v, i) => (way[i] ? (step[i] > 0 ? Math.floor(v) + 1 - v : v - Math.floor(v)) / Math.abs(way[i]) : Infinity)), each = way.map((v) => (v ? 1 / Math.abs(v) : Infinity));
    for (let t = 0; t < far;) {
      const [x, y, z] = at, c = y > (this.spec?.cut ?? 1e9) ? undefined : await this.chunk(x >> 4, z >> 4), s = c?.sections.get(y >> 4), n = s ? (s.ids ? s.ids[((y & 15) << 8) | ((z & 15) << 4) | (x & 15)] : s.one) : 0, block = this.states.names[n];
      if (n && !/^minecraft:((cave_|void_)?air|water)(\[|$)/.test(block)) return { x, y, z, block };
      const i = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
      t = next[i]; next[i] += each[i]; at[i] += step[i];
    }
    return undefined;
  }

  // ---- how it is drawn --------------------------------------------------------------------------------------

  private tool?: { gl: WebGL2RenderingContext; program: WebGLProgram; index?: WebGLBuffer; faces: number; sheet?: WebGLTexture; rev: number };
  lost() { this.tool = undefined; this.gone.length = 0; for (const o of [this.store, ...this.stores.values()]) o.shown.clear(); this.asked.clear(); }
  private drop(gl: WebGL2RenderingContext, s: Shown) { for (const p of Object.values(s.parts)) { gl.deleteVertexArray(p.array); gl.deleteBuffer(p.buffer); if (p.sorted) gl.deleteBuffer(p.sorted.index); } }
  private load(gl: WebGL2RenderingContext, data: Uint8Array, sort = false): Part {
    const tool = this.tool!, faces = data.length / SIZE / 4, array = gl.createVertexArray()!, buffer = gl.createBuffer()!;
    if (!sort && (!tool.index || tool.faces < faces)) {
      const count = Math.max(8192, faces * 2), all = new Uint32Array(count * 6);
      tool.index ??= gl.createBuffer()!; tool.faces = count;
      for (let i = 0, a = 0; i < all.length; i += 6, a += 4) { all[i] = a; all[i + 1] = a + 1; all[i + 2] = a + 2; all[i + 3] = a; all[i + 4] = a + 2; all[i + 5] = a + 3; }
      gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tool.index); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.UNSIGNED_SHORT, false, SIZE, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, SIZE, 8);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, SIZE, 12);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, false, SIZE, 16);
    const sorted = sort ? { by: new Order(data), index: gl.createBuffer()! } : undefined;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sorted ? sorted.index : tool.index!);
    gl.bindVertexArray(null);
    return { array, buffer, count: faces * 6, ...(sorted ? { sorted } : {}) };
  }
  /** `below`: one is where no light of the sky comes, and sees caves. */
  draw(gl: WebGL2RenderingContext, view: Float32Array, camera: Camera, clear: boolean, air: { haze: readonly [number, number]; mist: readonly number[]; light: readonly number[]; edge: number }, below: boolean) {
    const { shelf } = this.host;
    if (!this.on || !this.spec) return;
    if (this.tool?.gl !== gl) {
      const p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
      ['place', 'spot', 'tone', 'lit'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
      this.tool = { gl, program: p, faces: 0, rev: -1 };
    }
    const tool = this.tool!, p = tool.program, u = (n: string) => gl.getUniformLocation(p, n), fine = Math.min(air.edge, 9 * 16), deep = below ? air.edge : 40;
    for (const s of this.gone.splice(0)) this.drop(gl, s);
    // Far behind one they are let go; what they are made from stays for a while.
    if (!clear && this.shown.size > Math.max(1500, 5 * this.distance ** 2 + 200)) for (const [k] of [...this.shown].map(([k, s]) => [k, Math.hypot(s.x * 16 + 8 - camera.x, s.z * 16 + 8 - camera.z)] as const).sort((a, b) => b[1] - a[1]).slice(0, 100)) { this.drop(gl, this.shown.get(k)!); this.shown.delete(k); }
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    if (tool.rev !== shelf.rev) { tool.sheet = loadSheet(gl, shelf, tool.sheet); tool.rev = shelf.rev; }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tool.sheet!);
    gl.uniformMatrix4fv(u('view'), false, view);
    gl.uniform2f(u('haze'), ...air.haze); gl.uniform3fv(u('mist'), air.mist as number[]); gl.uniform3fv(u('sun'), this.spec.sky ? air.light as number[] : [0, 0, 0]); gl.uniform3fv(u('base'), this.base as unknown as number[]); gl.uniform1f(u('full'), this.full ? 1 : 0); gl.uniform1f(u('clear'), clear ? 1 : 0); gl.uniform1f(u('fine'), fine);
    const shift = u('shift'), list = [...this.shown.values()].map((s) => ({ s, dx: s.x * 16 - camera.x, dz: s.z * 16 - camera.z })).map((o) => ({ ...o, far: Math.hypot(o.dx + 8, o.dz + 8) })).filter((o) => o.far < air.edge + 12 && seenBox(view, [o.dx - 1, o.s.low - camera.y - 1, o.dz - 1], [o.dx + 17, o.s.high - camera.y + 1, o.dz + 17])).sort((a, b) => (clear ? b.far - a.far : a.far - b.far)), until = performance.now() + 7;
    // At least one each time, or on a slow computer there would never be any.
    let late = false, put = false;
    for (const { s, dx, dz, far } of list) for (const n of clear ? ['water'] as const : ['main', 'fine', 'deep'] as const) {
      if ((n === 'fine' && far > fine + 8) || (n === 'deep' && far > deep)) continue;
      const data = s.kept[n];
      if (data) { if (put && performance.now() > until) { late = true; continue; } put = true; s.parts[n] = this.load(gl, data, n === 'water'); delete s.kept[n]; }
      const part = s.parts[n];
      if (!part) continue;
      gl.uniform3f(shift, dx, this.spec.bottom - camera.y, dz);
      gl.bindVertexArray(part.array);
      const { sorted } = part, me: [number, number, number] = [-dx, camera.y - this.spec.bottom, -dz];
      if (sorted && !(sorted.from && Math.hypot(...me.map((v, i) => v - sorted.from![i])) < stepAt(far))) {
        // The nearest are drawn last, but they are the ones that matter; what is late is sorted at the next picture.
        if (sorted.from && performance.now() > until && far > 48) late = true;
        else { const all = sorted.by.from(...me); sorted.from = me; part.count = all.length; gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.DYNAMIC_DRAW); }
      }
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 0);
    }
    gl.bindVertexArray(null);
    if (late) this.host.told();
  }
}
