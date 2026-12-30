/** Draws a world in chunks as the game does: all of it in blocks of full size, as far as one can see, the nearest first, with the sky and its haze behind. */
import type { Turn } from '../webview/turn.ts';
import { type Box, type Chunk, type Edit, type Faces, type WorldSpec } from './build.ts';
import { crew, type Job } from './crew.ts';
import { LENS, seenBox, sightOf, type Camera } from './camera.ts';
import type { Sky } from './sky.ts';
import { around, keyOf } from './plan.ts';
import { NEAR_BY, Thrift } from './thrift.ts';
import { loadSheet, Skins } from './skins.ts';

/** What is seen of the world: so many chunks to each side, with haze at their end, or what a box holds, from outside. `lens`: how near all of it is. */
export interface Scope { distance: number; box?: Box; lens?: number; haze?: boolean; sky: Sky; /** The colors of grass, leaves and water, for what has none of its own. */ tints?: Tints }
export type Tints = readonly (readonly [number, number, number])[];
/** What of a world the box holds of a chunk, for the sides it is cut at; nothing where there is none in it. */
const partOf = (b: Box, x: number, z: number) => [Math.max(b.x0, x * 16 - 1), Math.min(b.x1, x * 16 + 17), b.y0, b.y1, Math.max(b.z0, z * 16 - 1), Math.min(b.z1, z * 16 + 17)].join();
interface Want { x: number; z: number; far: number; key: string; box?: Box }
interface Part { array: WebGLVertexArrayObject; buffers: WebGLBuffer[]; count: number; /** What it is made of, for when more textures come. */ faces?: Faces }
interface Shown { rev: number; x: number; z: number; low: number; high: number; solid?: Part; water?: Part; counts: [string, number][]; blocks: readonly string[]; /** Which edit it has, and with which textures it was dressed. */ edit: number; dressed: number }
/** What stands in the chunks beside their ground, and draws itself. */
export interface Extra {
  /** Of a chunk, which edit it is, and that. */
  stamp(key: string): number; edit(key: string): Edit | undefined;
  /** `clear`: what can be looked through, after the rest. */
  draw(gl: WebGL2RenderingContext, view: Float32Array, camera: Camera, clear: boolean, air: { haze: readonly [number, number]; mist: readonly number[]; light: readonly number[]; edge: number }, sheet: WebGLTexture): void;
  lost(): void;
}

/** Whether the sides made for a chunk are those of a box. */
const partIn = (key: string, b: Box) => { const [, x, z, part] = key.split(' '); return part === partOf(b, Number(x), Number(z)); };

const VERTEX = `#version 300 es
in vec4 place; in vec4 tone; in vec4 cap; in vec4 skin; in vec4 hue; out vec2 on; flat out vec2 layers; out vec4 dye; uniform mat4 view; uniform vec3 shift; uniform vec3 tints[4]; out vec4 color; out vec4 edge; out vec3 at; out vec3 spot3; flat out int side; flat out int more; out float far;
void main() { on = skin.xy; layers = skin.zw; dye = hue; int bits = int(place.w), tint = (bits >> 4) & 7; at = place.xyz / 16.0; side = bits & 15; more = bits >> 7; color = tone; edge = cap; if (tint == 4) edge.rgb *= tints[1]; else color.rgb *= tints[tint]; vec3 p = at + shift; spot3 = p; far = length(p.xz); gl_Position = view * vec4(p, 1.0); }`;
// Blocks have sixteen by sixteen spots, as their textures; from far away these are one color.
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DArray; in vec2 on; flat in vec2 layers; in vec4 dye; uniform sampler2DArray sheet; in vec4 color; in vec4 edge; in vec3 at; in vec3 spot3; flat in int side; flat in int more; in float far; uniform vec2 haze; uniform vec3 mist; uniform vec3 light; uniform vec3 low; uniform vec3 high; out vec4 done;
float dice(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  // What a box cuts away.
  if (any(lessThan(spot3, low - 0.002)) || any(greaterThan(spot3, high + 0.002))) discard;
  vec2 q = side == 1 ? at.xz : side == 0 ? at.zy : at.xy;
  vec2 spot = floor(q * 16.0), w = fwidth(q * 16.0);
  float fine = 1.0 - smoothstep(0.35, 1.3, max(w.x, w.y)), block = 1.0 - smoothstep(4.0, 18.0, max(w.x, w.y));
  vec3 c = color.rgb;
  // With the texture of the game, and what lies on it.
  if (layers.x > -0.5) {
    vec4 t = texture(sheet, vec3(on, floor(layers.x + 0.01)));
    // Between leaves it is dark, as there are others behind.
    if (t.a < 0.45) { if (side > 5) discard; t.rgb *= 0.4; }
    c = t.rgb * (fract(layers.x + 0.01) > 0.3 ? dye.rgb : vec3(1.0));
    if (layers.y > -0.5) { vec4 o = texture(sheet, vec3(on, floor(layers.y + 0.01))); c = mix(c, o.rgb * (fract(layers.y + 0.01) > 0.3 ? dye.rgb : vec3(1.0)), o.a); }
    else if (side < 3 && edge.a > 0.5 && more == 0 && on.y * 16.0 < 2.0 && side != 1 && edge.r > 0.5 * dye.a && abs(edge.r - edge.g) < 0.08) c = vec3(0.95, 0.98, 1.0);
    c = c * dye.a * light;
    c = mix(c, mist, smoothstep(haze.x, haze.y, far));
    float a = mix(color.a, 1.0, smoothstep(haze.x, haze.y, far));
    done = vec4(c * a, a);
    return;
  }
  float level = floor((side == 1 ? at.y : side == 0 ? at.x : at.z) + 0.5);
  // Plants: blades, stalks, and what lies on the ground.
  if (side > 5) {
    vec3 cell = vec3(floor(at.xz + 0.001), floor(at.y + 0.001)); vec2 p = side == 8 ? fract(at.xz) * 16.0 : fract(vec2(at.x, at.y)) * 16.0, i = floor(p);
    if (side == 6) {
      float n = dice(vec3(i.x, cell.xy)), high = more > 0 ? 16.0 : 5.0 + 10.0 * n;
      bool flower = edge.a > 0.5 && (more > 0 ? dice(vec3(i, cell.x)) > 0.86 : length(p - vec2(8.0, 10.0)) < 2.9), stem = edge.a > 0.5 && more == 0;
      if (!flower && (stem ? !((i.x > 6.5 && i.x < 8.5 && p.y < 9.0) || (p.y < 4.0 && abs(p.x - 8.0) < 4.0 && n > 0.4)) : (p.y > high || dice(vec3(cell.y, i.x, cell.x + 3.0)) < 0.34))) discard;
      c = flower ? edge.rgb * (0.86 + 0.28 * dice(vec3(i, 3.0))) : c * (0.62 + 0.42 * p.y / 16.0 + 0.12 * n);
    } else if (side == 7) {
      if (!((i.x > 2.5 && i.x < 5.5) || (i.x > 6.5 && i.x < 9.5) || (i.x > 11.5 && i.x < 13.5))) discard;
      c = edge.a > 0.5 && dice(vec3(floor(p / 2.0), cell.x + cell.z)) > 0.88 ? edge.rgb : c * (mod(i.y, 5.0) < 1.0 ? 0.74 : 0.9 + 0.2 * dice(vec3(i, cell.x)));
    } else { vec2 d = floor(p / 3.0); if (dice(vec3(d, cell.x * 7.0 + cell.y)) < 0.45) discard; c *= 0.82 + 0.32 * dice(vec3(i, cell.y)); }
  }
  if (side < 3 && edge.a > 0.5 && fract(q.y) * 16.0 > 13.0 - floor(dice(vec3(spot.x, level, 7.0)) * 2.99)) c = edge.rgb;
  if (side == 3) { vec2 g = at.xz, e = abs(fract(g + 0.5) - 0.5) / max(fwidth(g), vec2(1e-5)); float near = clamp(0.3 / max(fwidth(g.x), fwidth(g.y)) - 1.0, 0.0, 1.0); c *= 1.0 - 0.4 * near * (1.0 - smoothstep(0.3, 1.2, min(e.x, e.y))); }
  else if (side == 4) { vec3 n = normalize(cross(dFdx(spot3), dFdy(spot3))); c *= 0.55 + 0.42 * abs(n.y) + 0.14 * abs(n.x); }
  else if (side < 3 && color.a > 0.9) {
    float n = dice(vec3(spot, level + float(side) * 57.0)), b = dice(vec3(floor(q), level + 13.0));
    if (more > 0) c *= mix(0.86, n < 0.3 ? 0.55 : 0.78 + 0.34 * n, fine);
    c *= 1.0 + (n - 0.5) * 0.24 * fine + (b - 0.5) * 0.07 * block;
  }
  if (side < 3 || side > 5) c *= light;
  c = mix(c, mist, smoothstep(haze.x, haze.y, far));
  float a = mix(color.a, 1.0, smoothstep(haze.x, haze.y, far));
  done = vec4(c * a, a);
}`;
const SKY = `#version 300 es
in vec2 spot; out vec2 seen; void main() { seen = spot; gl_Position = vec4(spot, 1.0, 1.0); }`;
const SKY_COLOR = `#version 300 es
precision highp float; in vec2 seen; uniform vec4 look; uniform vec3 over; uniform vec3 mist; out vec4 done;
void main() { vec3 d = normalize(vec3(seen.x * look.z, seen.y, look.w)); float up = d.y * look.x - d.z * look.y; done = vec4(mix(mist, over, smoothstep(0.0, 0.22, up)), 1.0); }`;
export class Chunks {
  private gl: WebGL2RenderingContext | null = null;
  private program?: WebGLProgram;
  private sky?: WebGLProgram;
  private quad?: Part;
  private index?: { buffer: WebGLBuffer; count: number };
  private readonly shown = new Map<string, Shown>();
  private key = '';
  private camera: Camera = { x: 0, y: 0, z: 0 };
  private distance = 8;
  /** Whether the computer can draw it. */
  possible(): boolean { return !!this.context(); }
  /** What was asked for by the last picture; nothing more is made when none is drawn. */
  private idle = true;
  extra?: Extra;
  /** The chunks of the game itself, which are shown in place of those here. */
  real?: { has(key: string): boolean; lost(): void; draw(gl: WebGL2RenderingContext, view: Float32Array, camera: Camera, clear: boolean, air: { haze: readonly [number, number]; mist: readonly number[]; light: readonly number[]; edge: number }, below: boolean): void };
  /** One is below the ground. */
  below = false;
  /** Only those of the game are shown. */
  alone = false;
  /** Only holes are there: a wall is seen from within them, and from the ground one looks through it, as in spectator mode. */
  hollow = false;
  /** For slow computers: less far, and with fewer pixels while it cannot keep up. */
  light = false;
  private readonly thrift = new Thrift();
  /** While nothing moves there is time for all pixels. */
  private still = false;
  private rested?: ReturnType<typeof setTimeout>;
  private sheet?: WebGLTexture;
  private sheetRev = -1;
  private readonly crew = crew.join({ todo: () => this.todo(), take: (key, made, rev) => this.take(key, made as Chunk, rev) });
  private get rev() { return this.gone ? -1 : this.crew.rev; }
  private gone = false;
  /** What is older than this is not shown any more. */
  private since = 0;
  /** The box that is shown, the one whose sides are made, and the one that is asked for. */
  private box?: Box;
  private making?: Box;
  private asking?: Box;
  /** `skins`: the textures of the game, where it is shown with them. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly told: () => void, private readonly skins?: Skins) {
    canvas.addEventListener('webglcontextlost', () => { this.sheet = undefined; this.sheetRev = -1; this.extra?.lost(); this.real?.lost(); this.gl = null; this.shown.clear(); this.index = this.quad = undefined; });
    canvas.addEventListener('webglcontextrestored', () => told());
  }
  /** The world that is shown from now on; `make` is asked only when it is another one. What there was stays until it is made anew. */
  world(key: string, make: () => WorldSpec) {
    if (key === this.key) return;
    this.key = key;
    this.crew.world(make(), this.gone);
    this.gone = false;
  }
  /** Another world comes: nothing of this one is to be seen beside it. */
  clear() { this.box = this.making = undefined; if (this.gl) for (const s of this.shown.values()) this.drop(this.gl, s); this.shown.clear(); this.gone = true; this.since = this.crew.rev + 1; this.key = ''; }
  /** It is not looked at any more for now. */
  rest() { this.idle = true; }
  private todo(): Job[] {
    if (this.idle || this.gone || !this.key || this.alone) return [];
    return this.wanted().filter((w) => !this.there(w) && !this.real?.has(w.key)).map(({ key, x, z, box }) => ({ key, x, z, work: box ? { kind: 'cut', x, z, box } : { kind: 'chunk', x, z, ...(this.extra?.edit(key) ? { edit: this.extra.edit(key) } : {}) } }));
  }
  /** What is to be there: the chunks in sight, or those in the box with its sides, the nearest first. */
  private wanted(): Want[] {
    const { x, z } = this.camera, b = this.asking;
    if (!b) return around(x, z, this.distance).map((c) => ({ ...c, key: keyOf(c.x, c.z) }));
    const out: Want[] = [], mid = [(b.x0 + b.x1) / 32, (b.z0 + b.z1) / 32], cuts = this.making ?? b;
    for (let i = Math.floor(b.x0 / 16); i * 16 < b.x1; i++) for (let k = Math.floor(b.z0 / 16); k * 16 < b.z1; k++) out.push({ x: i, z: k, far: Math.hypot(i + 0.5 - mid[0], k + 0.5 - mid[1]), key: keyOf(i, k) });
    // The sides of one box are finished before those of the next are begun, so that there is always one that is whole.
    for (let i = Math.floor(cuts.x0 / 16); i * 16 < cuts.x1; i++) for (let k = Math.floor(cuts.z0 / 16); k * 16 < cuts.z1; k++) out.push({ x: i, z: k, far: -1, key: `cut ${i} ${k} ${partOf(cuts, i, k)}`, box: cuts });
    return out.sort((p, q) => p.far - q.far);
  }
  private there(w: Want) { const s = this.shown.get(w.key); return s?.rev === this.rev && (!!w.box || s.edit === (this.extra?.stamp(w.key) ?? 0)); }
  /** When all sides of the box are there it is the one that is shown. */
  private settle() {
    if (!this.asking) { this.box = this.making = undefined; return; }
    this.making ??= this.asking;
    const cuts = this.wanted().filter((w) => w.box);
    if (!cuts.every((w) => this.there(w)) && this.box) return;
    if (cuts.every((w) => this.there(w))) {
      const keep = new Set(cuts.map((w) => w.key)), gl = this.gl;
      this.box = this.making;
      for (const [key, s] of this.shown) if (key.startsWith('cut') && !keep.has(key)) { if (gl) this.drop(gl, s); this.shown.delete(key); }
      if (JSON.stringify(this.making) !== JSON.stringify(this.asking)) { this.making = this.asking; this.crew.ask(); }
    }
  }
  /** Of what is in sight, how many chunks are there, and what they have on top. */
  state(): { have: number; all: number; counts: Map<string, number> } {
    const counts = new Map<string, number>(), all = this.wanted().filter((w) => !w.box);
    let have = 0;
    for (const c of all) { const s = this.shown.get(c.key); if (s?.rev !== this.rev) continue; have++; for (const [id, n] of s.counts) counts.set(id, (counts.get(id) ?? 0) + n); }
    return { have, all: all.length, counts };
  }
  private take(k: string, c: Chunk, rev: number) {
    if (this.gone || rev < this.since || (this.shown.get(k)?.rev ?? -1) > rev) return;
    const gl = this.context(), old = this.shown.get(k);
    if (!gl) return;
    if (old) this.drop(gl, old);
    this.shown.set(k, { rev, x: c.x, z: c.z, low: c.low, high: c.high, counts: c.counts, blocks: c.blocks, edit: c.edit ?? 0, dressed: this.skins?.changes ?? 0, solid: this.load(gl, c.solid, c.blocks), water: this.load(gl, c.water, c.blocks) });
    // Those that are far behind are let go, but not at once: one may come back.
    if (this.shown.size > Math.max(1200, 5 * this.distance ** 2)) {
      const far = [...this.shown].map(([key, s]) => [key, Math.hypot(s.x * 16 + 8 - this.camera.x, s.z * 16 + 8 - this.camera.z)] as const).sort((a, b) => b[1] - a[1]);
      for (const [key] of far.slice(0, 200)) { this.drop(gl, this.shown.get(key)!); this.shown.delete(key); }
    }
    this.settle();
    this.told();
  }
  private drop(gl: WebGL2RenderingContext, s: Shown) { for (const p of [s.solid, s.water]) if (p) { gl.deleteVertexArray(p.array); for (const b of p.buffers) gl.deleteBuffer(b); } }
  private context(): WebGL2RenderingContext | null {
    if (this.gl) return this.gl;
    const gl = this.canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
    if (!gl || gl.isContextLost()) return null;
    const make = (vertex: string, fragment: string, names: string[]) => {
      const p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
      names.forEach((n, i) => gl.bindAttribLocation(p, i, n));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
      return p;
    };
    this.program = make(VERTEX, FRAGMENT, ['place', 'tone', 'cap', 'skin', 'hue']);
    this.sky = make(SKY, SKY_COLOR, ['spot']);
    return (this.gl = gl);
  }
  /** The two halves of each face, for all chunks the same. */
  private halves(gl: WebGL2RenderingContext, faces: number) {
    if (this.index && this.index.count >= faces) return this.index.buffer;
    const count = Math.max(4096, faces * 2), all = new Uint32Array(count * 6), buffer = this.index?.buffer ?? gl.createBuffer()!;
    for (let i = 0, a = 0; i < all.length; i += 6, a += 4) { all[i] = a; all[i + 1] = a + 1; all[i + 2] = a + 2; all[i + 3] = a; all[i + 4] = a + 2; all[i + 5] = a + 3; }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
    this.index = { buffer, count };
    return buffer;
  }
  /** Puts the textures on the faces of a part, or others when more of them are known. */
  private dress(gl: WebGL2RenderingContext, p: Part, blocks: readonly string[]) {
    const { skins } = this, f = p.faces;
    if (!f) return;
    gl.bindVertexArray(p.array);
    if (!skins) { gl.vertexAttrib4f(3, 0, 0, -1, -1); gl.bindVertexArray(null); return; }
    const d = skins.dress(f, blocks);
    for (const [i, data, type] of [[3, d.skins, gl.FLOAT], [4, d.tones, gl.UNSIGNED_BYTE]] as const) {
      p.buffers[i] ??= gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buffers[i]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, type, type === gl.UNSIGNED_BYTE, 0, 0);
    }
    gl.bindVertexArray(null);
  }
  /** Those that were made before their textures came get them now, some at a time; whether there are more. */
  private redress(gl: WebGL2RenderingContext, tints?: Tints): boolean {
    const rev = this.skins?.now(tints) ?? 0, until = performance.now() + 6;
    for (const s of this.shown.values()) { if (s.dressed === rev) continue; if (performance.now() > until) return true; for (const p of [s.solid, s.water]) if (p) this.dress(gl, p, s.blocks); s.dressed = rev; }
    return false;
  }
  private load(gl: WebGL2RenderingContext, f: Faces, blocks: readonly string[]): Part | undefined {
    if (!f.count) return undefined;
    const halves = this.halves(gl, f.count), array = gl.createVertexArray()!, buffers = [f.places, f.colors, f.caps].map((data, i) => {
      if (!i) gl.bindVertexArray(array);
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, i ? gl.UNSIGNED_BYTE : gl.SHORT, !!i, 0, 0);
      return b;
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, halves);
    gl.bindVertexArray(null);
    const part: Part = { array, buffers, count: f.count * 6, faces: f };
    this.dress(gl, part, blocks);
    return part;
  }
  draw(camera: Camera, turn: Turn, { distance: asked, box, lens = LENS, haze = true, sky, tints }: Scope) {
    const distance = this.light && !box ? Math.min(asked, NEAR_BY) : asked;
    if (this.light && !this.still) this.thrift.frame(performance.now());
    const part = this.still ? 1 : this.thrift.part;
    clearTimeout(this.rested);
    if (this.light && !this.still && part < 1) this.rested = setTimeout(() => { this.still = true; this.told(); }, 350);
    this.still = false;
    this.camera = camera;
    this.distance = distance;
    this.asking = box;
    this.idle = false;
    this.settle();
    this.crew.ask();
    const gl = this.context(), c = this.canvas, k = this.light ? Math.min(1, devicePixelRatio || 1) * part : devicePixelRatio || 1;
    if (!gl || !c.clientWidth) return;
    const w = Math.max(1, Math.round(c.clientWidth * k)), t = Math.max(1, Math.round(c.clientHeight * k)), aspect = w / t;
    if (c.width !== w || c.height !== t) { c.width = w; c.height = t; }
    gl.viewport(0, 0, w, t);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // The sky.
    this.quad ??= (() => { const array = gl.createVertexArray()!, b = gl.createBuffer()!; gl.bindVertexArray(array); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); return { array, buffers: [b], count: 3 }; })();
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const s = this.sky!, u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
    gl.useProgram(s);
    gl.uniform4f(u(s, 'look'), Math.cos(turn.pitch), Math.sin(turn.pitch), aspect, lens);
    gl.uniform3f(u(s, 'over'), ...sky.over);
    gl.uniform3f(u(s, 'mist'), ...sky.mist);
    gl.bindVertexArray(this.quad.array);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The chunks, the nearest first, so that what is behind them is not drawn for nothing; then the water, the farthest first.
    const p = this.program!, edge = distance * 16, b = this.asking ? this.box ?? this.asking : undefined, end = b ? Math.hypot(camera.x - (b.x0 + b.x1) / 2, camera.y - (b.y0 + b.y1) / 2, camera.z - (b.z0 + b.z1) / 2) + 1000 : Math.max(edge * 1.5, 512) + Math.abs(camera.y), view = sightOf(turn, aspect, end, box ? Math.max(0.1, end / 4000) : 0.1, lens), shift = u(p, 'shift');
    const list = [...this.shown].filter(([key]) => !this.alone && !this.real?.has(key)).filter(([key]) => (key.startsWith('cut') ? b && partIn(key, b) : true)).map(([, x]) => ({ x, dx: x.x * 16 - camera.x, dz: x.z * 16 - camera.z })).map((o) => ({ ...o, far: Math.hypot(o.dx + 8, o.dz + 8) })).filter((o) => (b ? o.x.x * 16 < b.x1 && o.x.x * 16 + 16 > b.x0 && o.x.z * 16 < b.z1 && o.x.z * 16 + 16 > b.z0 : o.far < edge + 12) && (o.x.solid || o.x.water) && seenBox(view, [o.dx, o.x.low - camera.y, o.dz], [o.dx + 16, o.x.high - camera.y, o.dz + 16])).sort((a, b) => a.far - b.far);
    gl.useProgram(p);
    gl.uniformMatrix4fv(u(p, 'view'), false, view);
    const hazy = () => { const [from, to] = sky.fog ?? [Infinity, Infinity], thick = Math.min(edge * 0.97, Math.max(1, to)); return [Math.min(edge * 0.6, from, thick - 1), thick]; };
    if (haze && !b) { const [from, to] = sky.fog ?? [Infinity, Infinity], thick = Math.min(edge * 0.97, Math.max(1, to)); gl.uniform2f(u(p, 'haze'), Math.min(edge * 0.6, from, thick - 1), thick); } else gl.uniform2f(u(p, 'haze'), 1e8, 1e9);
    if (b) { gl.uniform3f(u(p, 'low'), b.x0 - camera.x, b.y0 - camera.y, b.z0 - camera.z); gl.uniform3f(u(p, 'high'), b.x1 - camera.x, b.y1 - camera.y, b.z1 - camera.z); } else { gl.uniform3f(u(p, 'low'), -1e9, -1e9, -1e9); gl.uniform3f(u(p, 'high'), 1e9, 1e9, 1e9); }
    gl.uniform3f(u(p, 'mist'), ...sky.mist);
    gl.uniform3f(u(p, 'light'), ...(sky.light ?? [1, 1, 1] as const));
    if (this.skins) {
      const { shelf } = this.skins;
      if (this.sheetRev !== shelf.rev) { this.sheet = loadSheet(gl, shelf, this.sheet); this.sheetRev = shelf.rev; }
      if (this.redress(gl, tints)) this.told();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sheet!);
    }
    gl.vertexAttrib4f(3, 0, 0, -1, -1);
    const air = { haze: (haze && !b ? hazy() : [1e8, 1e9]) as [number, number], mist: sky.mist, light: sky.light ?? [1, 1, 1], edge }, extra = (clear: boolean) => { if (b) return; if (this.real) { this.real.draw(gl, view, camera, clear, air, this.below); gl.useProgram(p); gl.vertexAttrib4f(3, 0, 0, -1, -1); } if (this.extra && this.sheet && !this.alone) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sheet); this.extra.draw(gl, view, camera, clear, air, this.sheet); gl.useProgram(p); } if (this.sheet) gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sheet); };
    gl.uniform3fv(u(p, 'tints'), [1, 1, 1, ...(tints ?? [[1, 1, 1], [1, 1, 1], [1, 1, 1]]).flat()]);
    gl.enable(gl.DEPTH_TEST);
    if (this.hollow) gl.enable(gl.CULL_FACE);
    for (const { x, dx, dz } of list) if (x.solid) { gl.uniform3f(shift, dx, -camera.y, dz); gl.bindVertexArray(x.solid.array); gl.drawElements(gl.TRIANGLES, x.solid.count, gl.UNSIGNED_INT, 0); }
    gl.disable(gl.CULL_FACE);
    extra(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (const { x, dx, dz } of list.reverse()) if (x.water) { gl.uniform3f(shift, dx, -camera.y, dz); gl.bindVertexArray(x.water.array); gl.drawElements(gl.TRIANGLES, x.water.count, gl.UNSIGNED_INT, 0); }
    extra(true);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
