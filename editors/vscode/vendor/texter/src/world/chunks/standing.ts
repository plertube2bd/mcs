/** What stands in a world and is not of its ground: blocks with their own models, drawn in the same picture as the chunks. */
import { lookKey, type Quad } from '../feature/looks.ts';
import { isAir, type Block, type Place } from '../feature/space.ts';
import type { Shelf } from '../feature/view.ts';

export type Tone = readonly [number, number, number];
export interface Part { array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }
const VERTEX = `#version 300 es
in vec3 place; in vec3 spot; in vec4 tone; uniform mat4 view; uniform vec3 shift; out vec2 on; flat out float layer; out vec4 color; out float far;
void main() { on = spot.xy; layer = spot.z; color = tone; vec3 p = place + shift; far = length(p.xz); gl_Position = view * vec4(p, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DArray; in vec2 on; flat in float layer; in vec4 color; in float far; uniform sampler2DArray sheet; uniform vec2 haze; uniform vec3 mist; uniform vec3 light; uniform float clear; out vec4 done;
void main() { vec4 t = texture(sheet, vec3(on, layer + 0.01)); if (t.a < (clear > 0.5 ? 0.02 : 0.45)) discard; float h = smoothstep(haze.x, haze.y, far), a = clear > 0.5 ? mix(t.a * color.a, 1.0, h) : 1.0; done = vec4(mix(t.rgb * color.rgb * light, mist, h) * a, a); }`;
/** How much light each side has: up, down, east, west, south, north. */
const LIGHT = [1, 0.5, 0.6, 0.6, 0.8, 0.8], WAYS: Place[] = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
/** Many numbers in a row: ten for each corner. */
class Floats {
  private of = new Float32Array(8192);
  length = 0;
  push(...v: number[]) { if (this.length + v.length > this.of.length) { const more = new Float32Array(this.of.length * 2); more.set(this.of); this.of = more; } for (let i = 0; i < v.length; i++) this.of[this.length++] = v[i]; }
  all() { return this.of.subarray(0, this.length); }
}
export const partOf = (solid: Floats, clear: Floats) => ({ solid, clear });
/** The faces of blocks that can be seen, between other things. */
export function* meshOf(blocks: ReadonlyMap<number, Block>, shelf: Shelf, tint: (id: string) => Tone): Generator<void, ReturnType<typeof partOf>> {
  interface Kind { id: string; quads: Quad[]; whole: boolean; thick: boolean; fluid: boolean; clear: boolean; tint: Tone }
  const solid = new Floats(), clear = new Floats(), kinds = new Map<string, Kind>(), known = new Map<Block, Kind | null>(), map = new Map<number, Kind>();
  for (const [k, b] of blocks) {
    let kind = known.get(b);
    if (kind === undefined) {
      const name = lookKey(b);
      kind = isAir(b) ? null : kinds.get(name);
      if (kind === undefined) { const quads = shelf.of(b), whole = shelf.whole(b); kinds.set(name, (kind = { id: b.id, quads, whole, thick: whole || /_leaves$/.test(b.id), fluid: /:(water|lava)$/.test(b.id), clear: /:(water|.*ice|.*glass|slime_block|honey_block)$/.test(b.id) && !/packed|blue_ice/.test(b.id), tint: tint(b.id) })); }
      known.set(b, kind);
    }
    if (kind) map.set(k, kind);
  }
  const step = (x: number, y: number, z: number) => (x * 2048 + y) * 2048 + z, ways = WAYS.map((w) => step(...w)), thick = (k: number) => (map.get(k)?.thick ? 1 : 0);
  const faces = new Map<Quad, { shade: number; at: number; tile: number; near: [number, number, number][] }>(), faceOf = (q: Quad) => {
    let f = faces.get(q);
    if (f) return f;
    const w = q.cull === undefined ? undefined : WAYS[q.cull], u = [q.p[3] - q.p[0], q.p[4] - q.p[1], q.p[5] - q.p[2]], v = [q.p[9] - q.p[0], q.p[10] - q.p[1], q.p[11] - q.p[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...n) || 1, side = Math.abs(n[1]) > long * 0.7 ? (n[1] > 0 ? 0 : 1) : Math.abs(n[0]) > long * 0.72 ? 2 : Math.abs(n[2]) > long * 0.72 ? 4 : -1, near: [number, number, number][] = [];
    if (w) for (let i = 0; i < 4; i++) { const p = [q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]], d = [0, 1, 2].filter((k) => !w[k]).map((k) => { const s: [number, number, number] = [0, 0, 0]; s[k] = p[k] > 0.5 ? 1 : -1; return step(...s); }); near.push([d[0], d[1], d[0] + d[1]]); }
    faces.set(q, (f = { shade: q.flat ? 0.95 : side < 0 ? 0.86 : LIGHT[side], at: q.cull === undefined ? 0 : ways[q.cull], tile: shelf.image(q.tex).n, near }));
    return f;
  };
  let count = 0;
  for (const [k, kind] of map) {
    if (++count % 256 === 0) yield;
    const z = (k % 2048) - 1024, y = (Math.floor(k / 2048) % 2048) - 1024, x = Math.floor(k / 4194304) - 1024, out = kind.clear ? clear : solid;
    for (const q of kind.quads) {
      const f = faceOf(q);
      if (f.at) { const beside = map.get(k + f.at); if (beside && (beside.whole || ((kind.fluid || kind.clear) && beside.id === kind.id))) continue; }
      const [a, b, c] = q.tint ? kind.tint : [1, 1, 1];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        let l = f.shade;
        if (f.at && !kind.fluid) { const o = k + f.at, [d, e, g] = f.near[i], p = thick(o + d), r = thick(o + e); l *= 1 - 0.17 * (p + r + (p && r ? 1 : thick(o + g))); }
        out.push(x + q.p[i * 3], y + q.p[i * 3 + 1], z + q.p[i * 3 + 2], q.uv[i * 2], q.uv[i * 2 + 1], f.tile, a * l, b * l, c * l, kind.fluid ? 0.85 : 1);
      }
    }
  }
  return partOf(solid, clear);
}
export function loadPart(gl: WebGL2RenderingContext, data: Floats): Part | undefined {
  if (!data.length) return undefined;
  const array = gl.createVertexArray()!, buffer = gl.createBuffer()!;
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.all(), gl.STATIC_DRAW);
  for (const [i, n, at] of [[0, 3, 0], [1, 3, 3], [2, 4, 6]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, at * 4); }
  gl.bindVertexArray(null);
  return { array, buffer, count: data.length / 10 };
}
loadPart.drop = (gl: WebGL2RenderingContext, p: Part) => { gl.deleteVertexArray(p.array); gl.deleteBuffer(p.buffer); };
loadPart.program = (gl: WebGL2RenderingContext): WebGLProgram => {
  const p = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
  ['place', 'spot', 'tone'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
  return p;
};
