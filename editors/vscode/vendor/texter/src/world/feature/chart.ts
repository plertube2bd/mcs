/** At which heights a feature is, and slices through one, as pictures. */
import { tr } from '../../item/core/i18n.ts';
import type { Chances, Span } from './numbers.ts';
import { barOf, round } from './fields.ts';
import { isAir, placeOf, type Block } from './space.ts';
import type { Shelf } from './view.ts';

const NS = 'http://www.w3.org/2000/svg';
const el = (name: string, attrs: Record<string, string | number>, ...inside: (Node | string)[]) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); e.append(...inside); return e; };
/** `each`: how many of them there are in a chunk. */
export interface Series { name: string; of: Chances; each: number }
/** The heights upward, and how many there are at each to the right. */
export function heightChart(box: HTMLElement, all: Series[], { bottom, top }: Span) {
  const W = Math.max(240, box.clientWidth), H = Math.max(200, box.clientHeight), left = 48, low = 34, high = 10, tall = H - low - high, range = top - bottom, y = (v: number) => high + tall - ((v - bottom) / range) * tall, svg = el('svg', { class: 'height-chart', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': tr('feature.distribution') });
  // As many heights in one bar as it takes for it to be seen.
  const per = Math.max(1, Math.ceil((range / tall) * 3)), rows = Math.ceil(range / per), sums = all.map((s) => { const out = new Array(rows).fill(0) as number[]; s.of.of.forEach((p, i) => { const at = s.of.from + i - bottom; if (at >= 0 && at < range) out[Math.floor(at / per)] += p * s.each; }); return out; }), totals = Array.from({ length: rows }, (_, i) => sums.reduce((n, s) => n + s[i], 0)), most = Math.max(...totals, 1e-12), step = [8, 16, 32, 64, 128].find((s) => (s / range) * tall >= 26) ?? 256;
  for (let v = Math.ceil(bottom / step) * step; v <= top; v += step) svg.append(el('line', { class: 'grid', x1: left, x2: W, y1: y(v), y2: y(v) }), el('text', { class: 'tick', x: left - 10, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  const there = totals.flatMap((v, i) => (v > 0 ? [i] : []));
  if (there.length) {
    const from = Math.min(...all.map((s) => { const i = s.of.of.findIndex((p, k) => p > 0 && s.of.from + k >= bottom); return i < 0 ? top : s.of.from + i; })), to = Math.max(...all.map((s) => { let i = s.of.of.length - 1; while (i >= 0 && (!s.of.of[i] || s.of.from + i >= top)) i--; return i < 0 ? bottom : s.of.from + i + 1; }));
    svg.append(el('rect', { class: 'reach', x: left, width: W - left, y: y(to), height: Math.max(0, y(from) - y(to)) }));
    there.forEach((i) => { let x = left; sums.forEach((s, n) => { const w = (s[i] / most) * (W - left) * 0.82; if (w <= 0) return; const a = bottom + i * per, b = Math.min(top, a + per); svg.append(el('rect', { class: 'bar', x, width: Math.max(1, w), y: y(b) + 0.5, height: Math.max(1, y(a) - y(b) - 1), fill: all.length > 1 ? barOf(n) : '#4f9ee3' }, el('title', {}, `Y ${a}${per > 1 ? ` ~ ${b - 1}` : ''}\n${all.length > 1 ? all[n].name + '\n' : ''}${tr('feature.perChunk', round(s[i]))}`))); x += w; }); });
    for (const v of [from, to]) svg.append(el('line', { class: 'edge', x1: left, x2: W, y1: y(v), y2: y(v) }), el('text', { class: 'edge-name', x: W - 6, y: y(v) + (v === to ? (y(v) < 20 ? 14 : -5) : y(v) > H - low - 4 ? -5 : 14), 'text-anchor': 'end' }, `Y ${v === to ? to - 1 : from}`));
  }
  svg.append(el('text', { class: 'axis-name', x: left + (W - left) / 2, y: H - 8, 'text-anchor': 'middle' }, tr('feature.density') + ' →'));
  box.replaceChildren(svg);
}

export type Axis = 'x' | 'y' | 'z';
/** From where to where a feature goes along each way. */
export function boundsOf(blocks: ReadonlyMap<number, Block>): { low: number[]; high: number[] } | undefined { const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9]; for (const [k, b] of blocks) if (!isAir(b)) placeOf(k).forEach((v, i) => { low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v); }); return low[0] > high[0] ? undefined : { low, high }; }
/** One layer of a feature, as seen from the east, from above or from the south. */
export function slice(canvas: HTMLCanvasElement, blocks: ReadonlyMap<number, Block>, axis: Axis, at: number, shelf: Shelf, all = boundsOf(blocks)) {
  const g = canvas.getContext('2d')!, k = devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = Math.round(W * k); canvas.height = Math.round(H * k);
  g.setTransform(k, 0, 0, k, 0, 0);
  g.imageSmoothingEnabled = false;
  if (!all) return;
  const n = 'xyz'.indexOf(axis), [i, j] = axis === 'x' ? [2, 1] : axis === 'y' ? [0, 2] : [0, 1], wide = all.high[i] - all.low[i] + 3, tall = all.high[j] - all.low[j] + 3, size = Math.max(2, Math.min(48, Math.floor(Math.min(W / wide, H / tall)))), X = Math.round((W - wide * size) / 2), Y = Math.round((H - tall * size) / 2), side = axis === 'x' ? 2 : axis === 'y' ? 0 : 4, css = getComputedStyle(canvas);
  for (const [key, b] of blocks) {
    const p = placeOf(key);
    if (p[n] !== at || isAir(b)) continue;
    const u = p[i] - all.low[i] + 1, v = p[j] - all.low[j] + 1, x = X + (axis === 'x' ? wide - 1 - u : u) * size, y = Y + (axis === 'y' ? v : tall - 1 - v) * size, t = shelf.icon(b, side);
    if (!t) continue;
    g.drawImage(shelf.sheet, t.x, t.y, 16, 16, x, y, size, size);
    if (t.tint) { g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${t.tint.map((c) => Math.round(c * 255)).join()})`; g.fillRect(x, y, size, size); g.globalCompositeOperation = 'source-over'; }
  }
  if (size < 5) return;
  g.strokeStyle = css.getPropertyValue('--border') || '#444';
  g.globalAlpha = 0.6;
  g.beginPath();
  for (let u = 0; u <= wide; u++) { g.moveTo(X + u * size + 0.5, Y); g.lineTo(X + u * size + 0.5, Y + tall * size); }
  for (let v = 0; v <= tall; v++) { g.moveTo(X, Y + v * size + 0.5); g.lineTo(X + wide * size, Y + v * size + 0.5); }
  g.stroke();
  g.globalAlpha = 1;
}
