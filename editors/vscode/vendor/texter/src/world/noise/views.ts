/** The pictures of a noise: from above, along a line, octave by octave, as a landscape, and how its values are spread. */
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';
import { binsOf, octavesOf, passes, shareOf, shares, statsOf, type Noise, type Sampler, type Threshold } from './core.ts';

export type Mode = 'map' | 'wave' | 'octaves' | 'relief' | 'spread';
export type Palette = 'gray' | 'terrain';
/** What is looked at: the place in the middle, and how many blocks are seen from one side to the other. */
export interface Place { x: number; y: number; z: number; size: number }

const GRAY = [[-1, 0, 0, 0], [1, 255, 255, 255]];
const TERRAIN = [[-1, 12, 24, 74], [-0.35, 32, 78, 150], [-0.06, 86, 150, 200], [0, 220, 205, 150], [0.06, 116, 164, 82], [0.35, 58, 112, 58], [0.6, 124, 112, 100], [0.85, 200, 200, 202], [1, 255, 255, 255]];
/** The color of a value from -1 to 1. */
export function color(v: number, palette: Palette): [number, number, number] {
  const stops = palette === 'gray' ? GRAY : TERRAIN, x = Math.max(-1, Math.min(1, v)), i = Math.max(1, stops.findIndex((s) => s[0] >= x)), a = stops[i - 1], b = stops[i], t = (x - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((c) => a[c] + (b[c] - a[c]) * t) as [number, number, number];
}
/** With a threshold: green where the value passes, dark elsewhere; a little lighter where it is higher. */
export function marked(v: number, most: number, t: Threshold): [number, number, number] {
  const k = 1 + (v / most) * 0.22;
  return (passes(t, v) ? [112, 158, 100] : [46, 64, 92]).map((x) => Math.min(255, x * k)) as [number, number, number];
}
const LIMIT = '#f0ad4e', PASS = '#7fb96f';
/** What was drawn: what white is, and how much of it passes the threshold. */
export interface Drawn { most: number; share?: number }
/** What white and black are: at least 1, and more for a noise that goes further. */
export function reach(values: ArrayLike<number>): number {
  let most = 0;
  for (let i = 0; i < values.length; i++) most = Math.max(most, Math.abs(values[i]));
  if (most <= 1) return 1;
  const p = 10 ** Math.floor(Math.log10(most));
  return [1, 1.5, 2, 3, 5, 7.5, 10].map((k) => k * p).find((r) => r >= most)!;
}
/** Makes a canvas as fine as the screen, and gives its context in CSS pixels. */
export function context(c: HTMLCanvasElement): [CanvasRenderingContext2D, number, number] {
  const w = c.clientWidth, t = c.clientHeight, k = devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(t * k));
  const g = c.getContext('2d')!;
  g.setTransform(k, 0, 0, k, 0, 0);
  return [g, w, t];
}
const style = (name: string, or: string) => getComputedStyle(document.body).getPropertyValue(name).trim() || or;

/** Along x, at the z of the place. */
/** `scale`: how high the picture goes, by how far the values that are seen go from 0; without it, as high as they need. */
export function drawWave(c: HTMLCanvasElement, at: Sampler, p: Place, limit?: Threshold, scale: (most: number) => number = (most) => reach([most])): Drawn {
  const [g, w, t] = context(c), n = Math.max(2, Math.round(w)), values = Float64Array.from({ length: n }, (_, i) => at(p.x + (i / (n - 1) - 0.5) * p.size, p.y, p.z)), most = scale(farthest(values));
  const y = (v: number) => t / 2 - (v / most) * (t / 2 - 16), lines = [-1, -0.5, 0, 0.5, 1];
  g.font = `11px ${style('--vscode-font-family', 'sans-serif')}`;
  g.fillStyle = style('--muted', '#9d9d9d');
  g.lineWidth = 1;
  for (const k of lines) {
    g.strokeStyle = k ? style('--border', '#3c3c3c') : style('--muted', '#9d9d9d');
    g.setLineDash(k ? [] : [7, 6]);
    g.beginPath(); g.moveTo(0, Math.round(y(k * most)) + 0.5); g.lineTo(w, Math.round(y(k * most)) + 0.5); g.stroke();
    g.fillText(String(Number((k * most).toPrecision(3))), 4, y(k * most) - 4);
  }
  g.setLineDash([]);
  g.strokeStyle = style('--link', '#4daafc');
  g.lineWidth = 2.5;
  g.lineJoin = 'round';
  g.beginPath();
  values.forEach((v, i) => { if (i) g.lineTo(i, y(v)); else g.moveTo(0, y(v)); });
  g.stroke();
  if (!limit) return { most };
  g.strokeStyle = PASS;
  g.lineWidth = 3.5;
  g.beginPath();
  values.forEach((v, i) => { if (passes(limit, v) && i && passes(limit, values[i - 1])) g.lineTo(i, y(v)); else g.moveTo(i, y(v)); });
  g.stroke();
  g.strokeStyle = LIMIT;
  g.lineWidth = 1.5;
  g.setLineDash([6, 4]);
  g.beginPath(); g.moveTo(0, y(limit.value)); g.lineTo(w, y(limit.value)); g.stroke();
  g.setLineDash([]);
  return { most, share: shareOf(values, limit) };
}

/** Each octave as a plain wave: how often it goes up and down beside the others, and how high its amplitude lets it go. */
export function octaveList(noise: Noise, hidden: ReadonlySet<number>): HTMLElement {
  const all = octavesOf(noise), part = shares(noise), most = Math.max(...noise.amplitudes.map(Math.abs), 1e-9), W = 540;
  return h('div', { class: 'octave-list' }, ...all.map((o, i) => {
    const a = noise.amplitudes[i], waves = 2 ** i * 0.955, high = 48 * Math.abs(a / most), points = Math.min(4000, Math.max(200, Math.ceil(waves * 24)));
    // More waves than there are pixels would only be noise of the picture: those are a band.
    const dense = waves > W / 3;
    const d = dense ? `M0 ${54 - high}H${W}V${54 + high}H0Z` : Array.from({ length: points + 1 }, (_, k) => `${k ? 'L' : 'M'}${((k / points) * W).toFixed(2)} ${(54 - Math.sin((k / points) * waves * 2 * Math.PI) * high * Math.sign(a)).toFixed(2)}`).join('');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} 108`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const [path, cls] of [[`M0 54H${W}`, 'axis'], [d, dense ? 'wave band' : 'wave']]) { const el = document.createElementNS(svg.namespaceURI, 'path'); el.setAttribute('d', path); el.setAttribute('class', cls); svg.append(el); }
    const every = 1 / o.frequency;
    const box = h('div', { class: `octave-wave${hidden.has(i) ? ' off' : ''}` }, h('div', {}, h('strong', {}, `${tr('noise.octave', o.index)} · ${a.toFixed(3)}`), h('span', { class: 'hint' }, tr('noise.everyBlocks', every >= 1 ? every : Number(every.toPrecision(3))), ' · ', tr('noise.share', Math.round(part[i] * 100)))));
    box.append(svg);
    return box;
  }));
}

/** How high the hills of the landscape are, in parts of its width. */
export const HIGH = 0.2;
/** How many pixels the blocks that are seen from side to side take in the middle of the landscape. */
export const reliefWidth = (w: number, t: number) => Math.max(w, t * 1.25);
/** How far the values go from 0. */
export const farthest = (values: Float64Array) => { let most = 0; for (const v of values) if (Math.abs(v) > most) most = Math.abs(v); return most; };
/** The color of a face of the landscape, from its first corner on; undefined where a corner is not known. */
export function faceOf(values: Float64Array, k: number, n: number, most: number, lines: number, palette: Palette, limit?: Threshold): number[] | undefined {
  const v = (values[k] + values[k + 1] + values[k + n] + values[k + n + 1]) / 4 / most, steep = (HIGH * lines) / most;
  if (Number.isNaN(v)) return undefined;
  // Light from the upper left, by how much the face leans.
  const dx = (values[k + 1] - values[k]) * steep, dz = (values[k + n] - values[k]) * steep, light = Math.max(0.35, Math.min(1.15, (0.75 + dx * 0.5 - dz * 0.35) / Math.hypot(1, dx, dz) + 0.2));
  // Black heights would hide their lines: gray begins lighter here.
  const base = limit ? marked(v * most, most, limit) : palette === 'gray' ? [150 + v * 90, 150 + v * 90, 150 + v * 90] : color(v, palette);
  return base.map((x) => Math.min(255, x * light));
}
/** How often each value is, with the mean, how far values are from it, the lowest and the highest. */
export function spread(values: Float64Array, limit?: Threshold): HTMLElement {
  const { mean, deviation, min, max } = statsOf(values), most = reach([min, max]), BINS = 48, bins = binsOf(values, most, BINS), top = Math.max(...bins), W = 720, T = 300, x = (v: number) => ((v / most + 1) / 2) * W;
  const make = (tag: string, attrs: Record<string, string | number>, text?: string) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (text) el.textContent = text; return el; };
  const svg = make('svg', { viewBox: `-10 -22 ${W + 20} ${T + 48}`, class: 'histogram', role: 'img', 'aria-label': tr('noise.view.spread') });
  // Within one deviation of the mean.
  svg.append(make('rect', { x: x(Math.max(-most, mean - deviation)), y: 0, width: Math.max(0, x(Math.min(most, mean + deviation)) - x(Math.max(-most, mean - deviation))), height: T, class: 'near' }));
  bins.forEach((n, i) => {
    const from = (i / BINS) * 2 * most - most, to = from + (2 * most) / BINS, high = (n / top) * T, bar = make('rect', { x: (i * W) / BINS + 1, y: T - high, width: W / BINS - 2, height: high, class: limit && passes(limit, (from + to) / 2) ? 'bar pass' : 'bar' });
    bar.append(make('title', {}, `${from.toFixed(3)} ~ ${to.toFixed(3)}: ${((n / values.length) * 100).toFixed(2)}%`));
    svg.append(bar);
  });
  svg.append(make('path', { d: `M0 ${T}H${W}`, class: 'axis' }), make('path', { d: `M${x(mean)} 0V${T}`, class: 'mean' }));
  for (const k of [-1, -0.5, 0, 0.5, 1]) svg.append(make('path', { d: `M${x(k * most)} ${T}v5`, class: 'axis' }), make('text', { x: x(k * most), y: T + 20, 'text-anchor': k === -1 ? 'start' : k === 1 ? 'end' : 'middle' }, String(k * most)));
  if (limit && Math.abs(limit.value) <= most) svg.append(make('path', { d: `M${x(limit.value)} -8V${T}`, class: 'limit' }));
  const fact = (name: string, v: string) => h('div', {}, h('span', { class: 'hint' }, name), h('strong', {}, v));
  const box = h('div', { class: 'spread' });
  box.append(svg, h('div', { class: 'facts' }, fact(tr('noise.mean'), mean.toFixed(4)), fact(tr('noise.deviation'), deviation.toFixed(4)), fact(tr('noise.min'), min.toFixed(4)), fact(tr('noise.max'), max.toFixed(4))));
  box.append(h('p', { class: 'hint' }, tr('noise.sampled', values.length.toLocaleString('en-US'))));
  return box;
}
