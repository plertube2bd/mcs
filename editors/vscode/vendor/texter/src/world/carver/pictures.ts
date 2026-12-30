/** The flat pictures of CarvER: one hole as it is cut across, at which heights it begins and carves, and what is carved over the map. */
import { stoneAt, tint } from '../density/mesh.ts';
import type { Chances, Span } from '../feature/numbers.ts';
import type { Carver, Size } from './carve.ts';
import { tunnelsOf } from './carve.ts';

const ROCK = '#6d6f73', HOLE = '#14171d', LINE = '#8ec5ff', FLOOR = '#f0a94b', FAINT = 'rgb(255 255 255 / 0.55)';
const css = (c: readonly number[], a = 1) => `rgb(${c.map(Math.round).join(' ')} / ${a})`;
function paper(c: HTMLCanvasElement): { g: CanvasRenderingContext2D; W: number; H: number } | undefined {
  const k = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return undefined;
  if (c.width !== Math.round(W * k) || c.height !== Math.round(H * k)) { c.width = Math.round(W * k); c.height = Math.round(H * k); }
  const g = c.getContext('2d')!;
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); g.font = `13px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'middle';
  return { g, W, H };
}
const label = (g: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#fff', align: CanvasTextAlign = 'center') => { g.textAlign = align; g.lineWidth = 4; g.strokeStyle = 'rgb(16 18 22 / 0.85)'; g.lineJoin = 'round'; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y); };
/** What there is new, what is gone, and what is as it was. */
export const MADE = '#6fdc6a', GONE = '#ff7a6b', SAME = '#6aa9e8', MARKED = '#b98cf0';
const near = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1)).replace(/\.0$/, '');

/** Of some sizes the usual one, block by block, with the least and the most around it. `widths`: of a canyon, how much narrower it is at each height. */
export function drawSection(c: HTMLCanvasElement, sizes: Size[], canyon: Float32Array | undefined, before?: Size[]): void {
  const p = paper(c);
  if (!p || !sizes.length) return;
  const { g, W, H } = p, part = (k: 'wide' | 'high' | 'least', at: number) => { const all = sizes.map((s) => s[k]).sort((a, b) => a - b); return all[Math.min(all.length - 1, Math.floor(at * all.length))]; }, wide = part('wide', 0.5), high = part('high', 0.5), least = part('least', 0.5), most = Math.max(part('wide', 0.98), part('high', 0.98) * (canyon ? 1.15 : 1), 2) * 1.18;
  const per = Math.min(W, H) / 2 / most, X = (v: number) => W / 2 + v * per, Y = (v: number) => H / 2 - v * per, nx = Math.ceil(W / 2 / per), ny = Math.ceil(H / 2 / per);
  g.fillStyle = ROCK; g.fillRect(0, 0, W, H);
  /** How far to the side the hole goes at a height, both in parts of its size. */
  const side = (v: number, level: number) => (canyon ? (Math.abs(v) > 1 + 1 / Math.max(1, high) ? 0 : Math.sqrt(Math.max(0, (1 - (v * v) / 6) / canyon[Math.max(0, Math.min(canyon.length - 1, Math.floor(canyon.length / 2) + level))]))) : v <= least ? 0 : Math.sqrt(Math.max(0, 1 - v * v)));
  for (let j = -ny - 1; j <= ny; j++) for (let i = -nx - 1; i <= nx; i++) {
    const v = (j + 0.5) / Math.max(0.01, high), u = (i + 0.5) / Math.max(0.01, wide), noise = ((Math.imul(i * 73856093 ^ j * 19349663, 83492791) >>> 0) % 16) - 8;
    if (Math.abs(u) < side(v, j)) g.fillStyle = HOLE; else g.fillStyle = `rgb(${109 + noise} ${111 + noise} ${115 + noise})`;
    g.fillRect(X(i), Y(j + 1), per + 0.6, per + 0.6);
  }
  if (per > 5) { g.strokeStyle = 'rgb(255 255 255 / 0.05)'; g.lineWidth = 1; g.beginPath(); for (let i = -nx; i <= nx; i++) { g.moveTo(X(i), 0); g.lineTo(X(i), H); } for (let j = -ny; j <= ny; j++) { g.moveTo(0, Y(j)); g.lineTo(W, Y(j)); } g.stroke(); }
  const ring = (a: number, b: number, low: number, color: string, dash: number[], thick: number) => {
    g.save(); g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = thick; g.beginPath();
    if (canyon) g.rect(X(-a * 0.9), Y(b), a * 1.8 * per, 2 * b * per);
    else { const from = Math.asin(Math.max(-1, Math.min(1, low))); g.ellipse(X(0), Y(0), a * per, b * per, 0, -from, Math.PI + from, true); g.closePath(); }
    g.stroke(); g.restore();
  };
  ring(part('wide', 0.02), part('high', 0.02), least, FAINT, [4, 5], 1);
  ring(part('wide', 0.98), part('high', 0.98), least, FAINT, [4, 5], 1);
  if (!canyon) ring(wide, high, least, LINE, [], 1.5);
  if (before?.length) { const was = (k: 'wide' | 'high' | 'least') => before.map((s) => s[k]).sort((a, b) => a - b)[before.length >> 1]; ring(was('wide'), was('high'), was('least'), GONE, [], 2); label(g, 'Before', X(0), Y(was('high')) - 11, GONE); }
  g.save(); g.setLineDash([7, 5]); g.strokeStyle = LINE; g.lineWidth = 2; g.beginPath(); g.moveTo(X(-wide), Y(0)); g.lineTo(X(wide), Y(0)); g.moveTo(X(0), Y(high)); g.lineTo(X(0), Y(canyon ? -high : least * high)); g.stroke();
  if (!canyon) { const y = Y(least * high), w = Math.max(0.35, Math.sqrt(Math.max(0, 1 - least * least))) * wide; g.strokeStyle = FLOOR; g.lineWidth = 3; g.beginPath(); g.moveTo(X(-w), y); g.lineTo(X(w), y); g.stroke(); }
  g.restore();
  label(g, `Horizontal ${near(wide)}`, X(wide / 2), Y(0) - 13, LINE);
  label(g, `Vertical ${near(high)}`, X(0) + 8, Y(high * 0.62), LINE, 'left');
  if (!canyon) label(g, `Floor level ${least.toFixed(2)}`, X(0), Y(least * high) + 15, FLOOR);
}

/** What part of each layer is carved. */
export interface Layers { chunks: number; of: Uint32Array }
/** Two pictures beside each other: how likely it begins at each height, and what part of each layer is gone. */
export function drawHeights(c: HTMLCanvasElement, chances: Chances | undefined, layers: Layers | undefined, world: Span, lava: number | undefined, names: [string, string], before?: { chances?: Chances; layers?: Layers }): void {
  const p = paper(c);
  if (!p) return;
  const { g, W, H } = p, left = 52, top = 30, bottom = 14, h = H - top - bottom, all = world.top - world.bottom, Y = (y: number) => top + (1 - (y - world.bottom) / all) * h, gap = 22, wide = (W - left - gap - 14) / 2, per = h / all, sea = world.sea ?? 63;
  const partOf = (l: Layers | undefined) => Float64Array.from({ length: all }, (_, i) => (l?.chunks ? l.of[i] / (256 * l.chunks) : 0)), share = partOf(layers), old = before?.layers && partOf(before.layers), most = Math.max(0.001, ...share, ...(old ?? [])), peak = Math.max(1e-9, ...(chances?.of ?? []), ...(before?.chances?.of ?? []));
  for (const [n, x0] of [left, left + wide + gap].entries()) {
    g.fillStyle = 'rgb(128 128 128 / 0.12)'; g.fillRect(x0, top, wide, h);
    if (lava !== undefined && lava > world.bottom) { g.fillStyle = 'rgb(200 107 42 / 0.55)'; g.fillRect(x0, Y(lava), wide, Y(world.bottom) - Y(lava)); }
    if (n === 0 && chances) { g.fillStyle = 'rgb(86 140 200 / 0.28)'; g.fillRect(x0, Y(chances.from + chances.of.length), wide, chances.of.length * per); g.fillStyle = '#5fa3e6'; chances.of.forEach((v, i) => { if (v) g.fillRect(x0, Y(chances.from + i + 1), (v / peak) * wide * 0.92, per + 0.5); }); }
    if (n === 1) share.forEach((v, i) => { if (!v) return; g.fillStyle = css(stoneAt(world.bottom + i)); g.fillRect(x0, Y(world.bottom + i + 1), (v / most) * wide * 0.92, per + 0.5); });
    // What it was, as a line over what it is.
    const line = n ? old && Array.from(old, (v, i) => [world.bottom + i, v / most] as const) : before?.chances?.of.map((v, i) => [before.chances!.from + i, v / peak] as const);
    if (line?.length) { g.strokeStyle = GONE; g.lineWidth = 2; g.beginPath(); line.forEach(([y, v], i) => { const x = x0 + v * wide * 0.92; if (!i) g.moveTo(x, Y(y)); g.lineTo(x, Y(y)); g.lineTo(x, Y(y + 1)); }); g.stroke(); }
    label(g, names[n], x0 + wide / 2, top / 2);
  }
  g.fillStyle = getComputedStyle(document.body).color;
  const step = [8, 16, 32, 64, 128, 256].find((s) => s * per > 22) ?? 256;
  g.textAlign = 'right'; g.globalAlpha = 0.65;
  for (let y = Math.ceil(world.bottom / step) * step; y <= world.top; y += step) { g.fillText(String(y), left - 8, Y(y)); g.fillRect(left - 4, Y(y) - 0.5, W - left - 10, 0.4); }
  g.globalAlpha = 1;
  if (chances) {
    g.save(); g.setLineDash([6, 4]); g.strokeStyle = LINE; g.lineWidth = 1.5; g.beginPath();
    const a = chances.from, b = chances.from + chances.of.length - 1;
    for (const y of [a, b + 1]) { g.moveTo(left, Y(y)); g.lineTo(left + wide, Y(y)); }
    g.stroke(); g.restore();
    label(g, `Max Y ${b}`, left + wide - 8, Y(b + 1) + 12, LINE, 'right'); label(g, `Min Y ${a}`, left + wide - 8, Y(a) - 12, LINE, 'right');
  }
  if (sea > world.bottom && sea < world.top) { g.save(); g.strokeStyle = 'rgb(90 150 230 / 0.8)'; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(left, Y(sea)); g.lineTo(W - 14, Y(sea)); g.stroke(); g.restore(); label(g, `Sea ${sea}`, W - 20, Y(sea) - 9, '#9cc4f5', 'right'); }
  if (lava !== undefined && lava > world.bottom) label(g, `Lava ${lava}`, W - 20, Math.min(Y(lava) + 11, H - 8), '#f2a56b', 'right');
  if (layers?.chunks) label(g, `${(most * 100).toFixed(most < 0.01 ? 2 : 1)}%`, left + wide + gap + wide * 0.92, Y(world.bottom + (old && Math.max(...old) > Math.max(...share) ? old : share).indexOf(most) + 0.5), '#fff', 'right');
}

export interface Frame { per: number; x(v: number): number; y(v: number): number; W: number; H: number; left: number; below: number; /** What is seen, in blocks. */ u0: number; u1: number; v0: number; v1: number }
/** 1: as it was; 2: new; 3: gone. */
type Kind = 1 | 2 | 3;
const columns = new WeakMap<Carver, { key: string; old?: Carver; of: Map<number, [number, number, Kind][]> }>(), OVER = { 1: 'rgb(78 160 255 / 0.5)', 2: 'rgb(90 220 85 / 0.62)', 3: 'rgb(255 95 80 / 0.62)' } as const;
/** Colors the blocks that are carved in a section; false while some chunks are not known yet. */
export function tintSection(g: CanvasRenderingContext2D, f: Frame, carver: Carver, plane: 'xy' | 'zy', at: number, until: number, ground: (x: number, y: number, z: number) => boolean, old?: Carver): boolean {
  const step = Math.max(1, Math.ceil(1.5 / f.per)), { bottom, top } = carver.world, half = Math.floor(step / 2);
  const key = `${plane} ${at} ${step}`;
  let runs = columns.get(carver);
  if (runs?.key !== key || runs.old !== old) columns.set(carver, (runs = { key, old, of: new Map() }));
  for (let u = Math.floor(f.u0 / step) * step; u <= f.u1; u += step) {
    const x = plane === 'xy' ? u + half : at, z = plane === 'xy' ? at : u + half;
    let own = runs!.of.get(u);
    if (!own) {
      if (performance.now() > until) return false;
      // Runs of blocks above each other are one. In the air there is nothing to carve.
      own = [];
      let from = 0, was: Kind | 0 = 0;
      for (let v = Math.floor(bottom / step) * step; v <= top; v += step) {
        const now = v < top && carver.has(x, v + half, z), then = old ? v < top && old.has(x, v + half, z) : now, is: Kind | 0 = (now || then) && ground(x, v + half, z) ? (now && then ? 1 : now ? 2 : 3) : 0;
        if (is === was) continue;
        if (was) own.push([from, v, was]);
        from = v; was = is;
      }
      runs!.of.set(u, own);
    }
    for (const [a, b, kind] of own) if (b > f.v0 && a < f.v1) { g.fillStyle = old || kind !== 1 ? OVER[kind] : 'rgb(178 120 255 / 0.62)'; g.fillRect(f.x(u), f.y(b), step * f.per + 0.4, (b - a) * f.per); }
  }
  return true;
}
const plans = new WeakMap<Carver, { old?: Carver; of: Map<string, HTMLCanvasElement | null> }>();
/** What is carved, from above: the color is that of the highest hole. Tunnels are drawn as lines, with where they begin. */
export function tintMap(g: CanvasRenderingContext2D, f: Frame, carver: Carver, until: number, lines: boolean, ground: (x: number, z: number) => number, old?: Carver): boolean {
  const { bottom, top } = carver.world, H = top - bottom;
  let kept = plans.get(carver), whole = true;
  if (!kept || kept.old !== old) plans.set(carver, (kept = { old, of: new Map() }));
  const all = kept.of;
  g.imageSmoothingEnabled = false;
  const a = Math.floor(f.u0 / 16), b = Math.floor(f.u1 / 16), c = Math.floor(f.v0 / 16), d = Math.floor(f.v1 / 16), mx = (a + b) / 2, mz = (c + d) / 2, chunks: [number, number][] = [];
  for (let x = a; x <= b; x++) for (let z = c; z <= d; z++) chunks.push([x, z]);
  chunks.sort((p, q) => Math.hypot(p[0] - mx, p[1] - mz) - Math.hypot(q[0] - mx, q[1] - mz));
  for (const [cx, cz] of chunks) {
    const key = `${cx} ${cz}`;
    let is = all.get(key);
    if (is === undefined) {
      if (performance.now() > until) { whole = false; continue; }
      const mask = carver.chunk(cx, cz), then = old?.chunk(cx, cz);
      is = null;
      if (mask || then) {
        is = document.createElement('canvas'); is.width = is.height = 16;
        const t = is.getContext('2d')!, img = t.createImageData(16, 16);
        for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) { const from = (x * 16 + z) * H, any = (m: Uint8Array | null | undefined) => !!m && m.indexOf(1, from) >= 0 && m.indexOf(1, from) < from + H; if (!any(mask) && !any(then)) continue; const crust = Math.min(H - 1, ground(cx * 16 + x, cz * 16 + z) - bottom), top = (m: Uint8Array | null | undefined) => { let y = m ? crust : -1; while (y >= 0 && !m![from + y]) y--; return y; }, y = top(mask), w = top(then); if (y < 0 && w < 0) continue; const col = !old ? tint(y / H * 1.2) : y >= 0 && w >= 0 ? [106, 169, 232] : y >= 0 ? [111, 220, 106] : [255, 122, 107], o = (z * 16 + x) * 4; img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 225; }
        t.putImageData(img, 0, 0);
      }
      all.set(key, is);
    }
    if (is) g.drawImage(is, f.x(cx * 16), f.y(cz * 16), 16 * f.per + 0.3, 16 * f.per + 0.3);
  }
  if (lines) {
    for (let x = a - 7; x <= b + 7; x++) for (let z = c - 7; z <= d + 7; z++) {
      const s = carver.start(x, z);
      if (!s) continue;
      g.save(); g.setLineDash([6, 5]); g.lineWidth = 1.4; g.strokeStyle = 'rgb(255 255 255 / 0.75)'; g.beginPath();
      for (const t of tunnelsOf(s)) if (!t.room) t.holes.forEach((h, i) => (i ? g.lineTo(f.x(h.x), f.y(h.z)) : g.moveTo(f.x(h.x), f.y(h.z))));
      g.stroke(); g.restore();
      for (const cave of s.caves) { const h = cave.tunnels.find((t) => t.holes.length)?.holes[0]; if (h) { g.beginPath(); g.arc(f.x(h.x), f.y(h.z), 4.5, 0, Math.PI * 2); g.fillStyle = '#ffd35c'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#1b1d20'; g.stroke(); } }
    }
  }
  return whole;
}
