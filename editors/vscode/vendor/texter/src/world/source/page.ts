/** The page of Biome SourcER: the biomes at the left, the climates they are in as a map, and the values of the chosen one at the right. */
import { isDelete, spaceOver, turns } from '../../item/webview/keys.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { idButton, tagButton } from '../../item/webview/form.ts';
import BIOMES from '../../../data/world/biomes.json';
import CLIMATES from '../../../data/world/climates.json';
import TAGS from '../../../data/world/tags.json';
import { unpacked } from '../biome/core.ts';
import { preset, type Presets } from '../presets.ts';
import { biomeButton } from '../realm/biomeButton.ts';
import { Climates, entryOf, jsonOf, listOf, PARAMETERS, type Entry, type Reports } from '../realm/climate.ts';
import { biomeColor, css } from '../realm/colors.ts';
import { LISTS, SOURCES, sourceStart } from '../realm/source.ts';
import { icon } from '../webview/icons.ts';
import { number, slider } from '../webview/slider.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { dragged, isId, middleOf, nameOf, namesOn, ORDER, panned, roomFor, round, stepOf, zoomed, type Grip, type View } from './core.ts';

const game = unpacked(BIOMES as never), reports = CLIMATES as unknown as Reports, tags = TAGS as unknown as Presets;
let shell: Shell;
const NAME = PARAMETERS.map((k) => k[0].toUpperCase() + k.slice(1)), key = (p: Path) => JSON.stringify(p);
const at = (path: Path) => get(shell.draft, path) as Val | undefined, put = (path: Path, v: Val | undefined, redraw = true, hold?: string) => shell.change(set(shell.draft, path, v) as Obj, redraw, hold);
const kindNow = () => (typeof shell.draft.type === 'string' ? short(full(shell.draft.type)) : '');
const swatch = (id: string) => { const i = h('i', { class: 'swatch' }); i.style.background = css(biomeColor(id)); return i; };
const ids = (registry: string) => shell.engine.data.ids(registry).map((value) => ({ value })), biomes = () => ids('worldgen/biome');

// ---- the files of the biomes --------------------------------------------------------------------------------

const files = { biomes: new Map<string, Val | null>(), tags: new Map<string, Val | null>() }, asked = new Set<string>();
const button = (id: string, path: Path) => biomeButton(shell, id, (x) => files.biomes.get(x) ?? undefined, (x) => (x.startsWith('minecraft:') ? preset(game, short(x), shell.version) : undefined)) ?? idButton(shell.host, path, 'worldgen/biome', id);
function ask() {
  const want: Record<'biomes' | 'tags', string[]> = { biomes: [], tags: [] }, need = (kind: 'biomes' | 'tags', id: string) => { if (id && isId(id) && !asked.has(kind + id)) { asked.add(kind + id); want[kind].push(id); } };
  for (const e of entries()) need('biomes', e.biome);
  if (typeof shell.draft.biome === 'string') need('biomes', full(shell.draft.biome));
  for (const id of board()) if (id.startsWith('#')) need('tags', full(id.slice(1))); else need('biomes', full(id));
  for (const v of files.tags.values()) if (isObj(v) && Array.isArray(v.values)) for (const x of v.values.map((y) => String(isObj(y) ? y.id : y))) if (x.startsWith('#')) need('tags', full(x.slice(1)));
  if (want.biomes.length || want.tags.length) shell.send({ type: 'files', ...want });
}
function tagged(tag: string, seen = new Set<string>()): string[] {
  if (seen.has(tag)) return [];
  seen.add(tag);
  const own = files.tags.get(tag), of = tag.startsWith('minecraft:') ? preset(tags, short(tag), shell.version)?.values : undefined, values = [...(isObj(own) && own.replace === true ? [] : Array.isArray(of) ? of : []), ...(isObj(own) && Array.isArray(own.values) ? own.values : [])];
  return [...new Set(values.map((v) => String(isObj(v) ? v.id : v)).flatMap((v) => (v.startsWith('#') ? tagged(full(v.slice(1)), seen) : [full(v)])))];
}

// ---- the climates -------------------------------------------------------------------------------------------

const axes = [0, 1], still = PARAMETERS.map(() => 0);
/** Of the lists of the game the first look is at the land: where all is 0 there are only rivers. */
let looked = '';
function lookAround() { const name = typeof shell.draft.preset === 'string' ? short(full(shell.draft.preset)) : ''; if (name === looked) return; looked = name; if (name === 'overworld') { [2, 3, 4].forEach((i) => { still[i] = i === 4 ? 0.2 : 0.3; }); slice.replaceChildren(); } }
let chosen = -1, search = '', made: { of: unknown; is: Climates } | undefined;
const own = () => (Array.isArray(shell.draft.biomes) ? shell.draft.biomes : undefined);
function climates(): Climates {
  const of = kindNow() !== 'multi_noise' ? undefined : typeof shell.draft.preset === 'string' ? listOf(reports, shell.draft.preset, shell.version) : own();
  if (!made || made.of !== of) made = { of, is: new Climates(typeof shell.draft.preset === 'string' ? (of as Entry[] | undefined) ?? [] : ((of as Val[] | undefined) ?? []).map(entryOf)) };
  return made.is;
}
const entries = () => climates().entries;
const write = (i: number, e: Entry, redraw: boolean, hold?: string) => { const now = at(['biomes', i]); put(['biomes', i], isObj(now) ? { ...now, ...jsonOf(e) } : jsonOf(e), redraw, hold); };
/** Chooses an entry; the map is drawn where it is, unless it was chosen there. */
function choose(i: number, move = true) {
  chosen = i;
  const e = entries()[i];
  if (e && move) PARAMETERS.forEach((_, k) => { if (!axes.includes(k)) still[k] = middleOf(e.ranges[k]); });
  // Seen from near, it may be beyond the edge.
  if (e && move && view) { const at = axes.map((k) => middleOf(e.ranges[k])), out = view.some(([a, b], i) => at[i] < a || at[i] > b); if (out) view = panned(view, view.map(([a, b], i) => at[i] - (a + b) / 2) as [number, number]); }
  redraw();
}
function add(biome: string) {
  const list = own(), v = roomFor(entries(), axes, still);
  if (!list) return;
  chosen = list.length;
  search = '';
  put(['biomes'], [...list, jsonOf({ biome: full(biome), ranges: v.map((x) => [x, x]), offset: 0 })]);
}
function remove() {
  const list = own(), e = entries()[chosen];
  if (!list || !e) return;
  const rest = list.filter((_, i) => i !== chosen);
  // Another area of the same biome is the next one.
  chosen = entries().filter((_, i) => i !== chosen).findIndex((x) => x.biome === e.biome);
  put(['biomes'], rest);
}

// ---- the biomes, at the left --------------------------------------------------------------------------------

const rows = h('div', { class: 'source-rows', role: 'listbox', 'aria-label': 'Biomes' });
function showRows() {
  const all = entries(), by = new Map<string, number[]>(), scroll = rows.scrollTop, now = all[chosen]?.biome, words = search.toLowerCase().split(/\s+/).filter(Boolean);
  all.forEach((e, i) => { const l = by.get(e.biome); if (l) l.push(i); else by.set(e.biome, [i]); });
  rows.replaceChildren(...[...by].filter(([id]) => words.every((w) => id.includes(w) || nameOf(id).toLowerCase().includes(w))).map(([id, of]) => h('button', { type: 'button', class: 'source-row', role: 'option', 'aria-selected': String(id === now), 'data-biome': id, title: id, onclick: () => { if (id !== now) choose(of[0]); } }, swatch(id), h('span', {}, nameOf(id)), of.length > 1 ? h('small', { class: 'hint' }, `×${of.length.toLocaleString('en-US')}`) : undefined)));
  rows.scrollTop = scroll;
  const title = document.querySelector('.source-count');
  if (title) title.textContent = `Biomes · ${by.size}`;
}
let adding = false;
function adder(): HTMLElement {
  if (!adding) return h('button', { type: 'button', class: 'secondary source-add', onclick: () => { adding = true; redraw(); document.querySelector<HTMLInputElement>('.source-adder input')?.focus(); } }, '+ ' + tr('realm.addBiome'));
  // Biomes of the game and of the data packs, and also an ID that has no file yet.
  const box = h('div', { class: 'field-of source-adder' }, combo('', biomes, { placeholder: 'namespace:path', 'aria-label': tr('realm.addBiome'), onvalue: (v, done) => { const id = v.trim(), ok = !id || isId(id); box.querySelector('input')!.classList.toggle('invalid', !ok); if (done && id && ok && adding) { adding = false; add(id); } } }));
  // Left without one it is a button again.
  box.addEventListener('focusout', () => setTimeout(() => { if (adding && !box.contains(document.activeElement) && document.hasFocus()) { adding = false; redraw(); } }));
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { adding = false; redraw(); } });
  return box;
}
function leftSide(): HTMLElement {
  const find = h('input', { type: 'text', placeholder: tr('realm.searchBiomes'), 'aria-label': tr('realm.searchBiomes'), value: search, spellcheck: false, oninput: () => { search = find.value; showRows(); } });
  showRows();
  return h('section', { class: 'source-side source-biomes' }, h('h2', { class: 'source-count' }, `Biomes · ${new Set(entries().map((e) => e.biome)).size}`), h('div', { class: 'field-of' }, find), rows, own() ? adder() : undefined);
}

// ---- the map ------------------------------------------------------------------------------------------------

const canvas = h('canvas', { class: 'source-map', tabIndex: 0, role: 'img', 'aria-label': 'Climate Space' }), spot = h('span', { class: 'hint' }), slice = h('div', { class: 'source-slice' }), GAP = { left: 52, top: 8, right: 10, below: 44 };
/** From where to where the map goes: as far as there are entries, and -1 to 1 at least. */
function reach(axis: number): [number, number] {
  let low = -1, high = 1;
  for (const e of entries()) { low = Math.min(low, e.ranges[axis][0]); high = Math.max(high, e.ranges[axis][1]); }
  return [Math.max(-2, low), Math.min(2, high)];
}
/** `view`: what one has gone to with the wheel; without it, all is seen. */
let kept: View | undefined, view: View | undefined;
function places() {
  const W = Math.max(1, canvas.clientWidth - GAP.left - GAP.right), T = Math.max(1, canvas.clientHeight - GAP.top - GAP.below), [[x0, x1], [y0, y1]] = kept ?? view ?? [reach(axes[0]), reach(axes[1])];
  return { W, T, x0, x1, y0, y1, X: (v: number) => GAP.left + ((v - x0) / (x1 - x0)) * W, Y: (v: number) => GAP.top + ((y1 - v) / (y1 - y0)) * T, u: (px: number) => x0 + ((px - GAP.left) / W) * (x1 - x0), v: (py: number) => y1 - ((py - GAP.top) / T) * (y1 - y0) };
}
type Places = ReturnType<typeof places>;
const climateAt = (u: number, v: number) => { const c = [...still]; c[axes[0]] = u; c[axes[1]] = v; return c; };
const under = (p: Places, x: number, y: number) => (x < GAP.left || x > GAP.left + p.W || y < GAP.top || y > GAP.top + p.T ? -1 : climates().find(climateAt(p.u(x), p.v(y))));
const boxOf = (e: Entry, p: Places) => { const [a, b] = axes.map((k) => e.ranges[k]); return { x: p.X(a[0]), y: p.Y(b[1]), w: p.X(a[1]) - p.X(a[0]), t: p.Y(b[0]) - p.Y(b[1]) }; };

/** The colors, first in large squares and then finer: only those that are not the same all around are looked at in full. */
const paper = document.createElement('canvas');
let labels: { kind: number; x: number; y: number; wide: number; low: number }[] = [], kinds: string[] = [], run = 0;
/** What the paper has, and of what: seen from elsewhere it is moved, until the new one is finished. */
let drawn: { of: Climates; at: string; view: View } | undefined;
function paint() {
  const p = places(), all = entries(), tree = climates(), n = Math.round(p.W), m = Math.round(p.T), mine = ++run;
  if (n < 2 || m < 2) return;
  const at = JSON.stringify([axes, still.map((v, i) => (axes.includes(i) ? 0 : v))]), old = drawn?.of === tree && drawn.at === at ? { view: drawn.view, is: Object.assign(document.createElement('canvas'), { width: paper.width, height: paper.height }) } : undefined;
  old?.is.getContext('2d')!.drawImage(paper, 0, 0);
  if (paper.width !== n || paper.height !== m) { paper.width = n; paper.height = m; }
  const g = paper.getContext('2d')!, first = g.createImageData(n, m), rough = new Uint32Array(first.data.buffer), colors = all.map((e) => { const [r, b, c] = biomeColor(e.biome); return (255 << 24) | (c << 16) | (b << 8) | r; });
  const is = (x: number, y: number) => tree.find(climateAt(p.x0 + ((x + 0.5) / n) * (p.x1 - p.x0), p.y1 - ((y + 0.5) / m) * (p.y1 - p.y0))), color = (x: number, y: number) => { const e = is(x, y); return e < 0 ? 0 : colors[e]; };
  const wide = Math.min(48, n), high = Math.min(48, m), cells = new Int32Array(wide * high), known = new Map<string, number>();
  kinds = [];
  for (let j = 0; j < high; j++) for (let i = 0; i < wide; i++) {
    const x0 = Math.round((i / wide) * n), x1 = Math.round(((i + 1) / wide) * n), y0 = Math.round((j / high) * m), y1 = Math.round(((j + 1) / high) * m), e = is((x0 + x1) >> 1, (y0 + y1) >> 1);
    let k = -1;
    if (e >= 0) { const b = all[e].biome; k = known.get(b) ?? -1; if (k < 0) { known.set(b, (k = kinds.length)); kinds.push(b); } }
    cells[j * wide + i] = k;
    for (let y = y0; y < y1; y++) rough.fill(e < 0 ? 0 : colors[e], y * n + x0, y * n + x1);
  }
  labels = namesOn(cells, wide, high).map((l) => ({ ...l, x: (l.x / wide) * n, y: (l.y / high) * m, wide: (l.wide / wide) * n, low: (l.low / high) * m }));
  g.putImageData(first, 0, 0);
  if (old) { const [[a0, a1], [b0, b1]] = old.view, X = (v: number) => ((v - p.x0) / (p.x1 - p.x0)) * n, Y = (v: number) => ((p.y1 - v) / (p.y1 - p.y0)) * m; g.imageSmoothingEnabled = false; g.drawImage(old.is, X(a0), Y(b1), X(a1) - X(a0), Y(b0) - Y(b1)); }
  drawn = { of: tree, at, view: [[p.x0, p.x1], [p.y0, p.y1]] };
  const image = g.getImageData(0, 0, n, m), out = new Uint32Array(image.data.buffer);
  over();
  const S = 4;
  let top = 0, above = Array.from({ length: Math.ceil(n / S) + 1 }, (_, i) => color(Math.min(n - 1, i * S), 0));
  const on = () => {
    if (mine !== run) return;
    const until = performance.now() + 14;
    while (top < m && performance.now() < until) {
      const end = Math.min(m - 1, top + S), next = above.map((_, i) => color(Math.min(n - 1, i * S), end));
      for (let i = 0; i * S < n; i++) {
        const x0 = i * S, x1 = Math.min(n, x0 + S), a = above[i];
        if (a === above[i + 1] && a === next[i] && a === next[i + 1]) for (let y = top; y < Math.min(m, top + S); y++) out.fill(a, y * n + x0, y * n + x1);
        else for (let y = top; y < Math.min(m, top + S); y++) for (let x = x0; x < x1; x++) out[y * n + x] = color(x, y);
      }
      above = next;
      top += S;
    }
    g.putImageData(image, 0, 0);
    over();
    if (top < m) requestAnimationFrame(on);
  };
  requestAnimationFrame(on);
}
/** What is over the colors: the lines, the names, and the chosen one. */
function over() {
  if (!canvas.clientWidth) return;
  const k = devicePixelRatio || 1, p = places(), W = Math.round(canvas.clientWidth * k), H = Math.round(canvas.clientHeight * k), all = entries(), style = getComputedStyle(document.body), g = canvas.getContext('2d')!, font = style.fontFamily || 'sans-serif', muted = style.getPropertyValue('--muted').trim() || '#9d9d9d', fg = style.getPropertyValue('--fg').trim() || '#ccc';
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, W, H);
  g.drawImage(paper, GAP.left, GAP.top, p.W, p.T);
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(0,0,0,0.16)';
  g.fillStyle = muted;
  g.font = `12px ${font}`;
  g.textBaseline = 'middle';
  g.beginPath();
  const sx = stepOf(p.x1 - p.x0), sy = stepOf(p.y1 - p.y0), text = (v: number, s: number) => (v + 0).toFixed(s < 0.1 ? 2 : 1).replace(/^-(0\.0+)$/, '$1');
  for (let i = Math.ceil(p.x0 / sx - 1e-9), v = i * sx; v <= p.x1 + 1e-9; v = ++i * sx) { const x = Math.round(p.X(v)) + 0.5; if (v > p.x0 && v < p.x1) { g.moveTo(x, GAP.top); g.lineTo(x, GAP.top + p.T); } g.textAlign = 'center'; g.fillText(text(v, sx), x, GAP.top + p.T + 13); }
  for (let i = Math.ceil(p.y0 / sy - 1e-9), v = i * sy; v <= p.y1 + 1e-9; v = ++i * sy) { const y = Math.round(p.Y(v)) + 0.5; if (v > p.y0 && v < p.y1) { g.moveTo(GAP.left, y); g.lineTo(GAP.left + p.W, y); } g.textAlign = 'right'; g.fillText(text(v, sy), GAP.left - 7, y); }
  g.stroke();
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.fillText(`${NAME[axes[0]]} →`, GAP.left + p.W / 2, GAP.top + p.T + 33);
  g.save();
  g.translate(10, GAP.top + p.T / 2);
  g.rotate(-Math.PI / 2);
  g.fillText(`${NAME[axes[1]]} →`, 0, 0);
  g.restore();
  g.save();
  g.beginPath();
  g.rect(GAP.left, GAP.top, p.W, p.T);
  g.clip();
  g.font = `13px ${font}`;
  for (const l of labels) {
    const text = nameOf(kinds[l.kind] ?? ''), [r, b, c] = biomeColor(kinds[l.kind] ?? '');
    if (g.measureText(text).width > l.wide - 8) continue;
    g.fillStyle = r * 0.3 + b * 0.59 + c * 0.11 > 125 ? '#141414' : '#fff';
    // Not below the point of the chosen one.
    const x = GAP.left + l.x, y = GAP.top + l.y, q = chosenNow(), px = q ? p.X(middleOf(q.ranges[axes[0]])) : -99, py = q ? p.Y(middleOf(q.ranges[axes[1]])) : -99, hidden = Math.abs(py - y) < 17 && Math.abs(px - x) < g.measureText(text).width / 2 + 10;
    // In a low area there is no room for it below the point.
    if (!hidden || py + 29 <= GAP.top + l.low) g.fillText(text, x, hidden ? py + 21 : y);
  }
  const e = chosenNow();
  if (e) {
    const frame = (q: Entry, strong: boolean) => {
      const { x, y, w, t } = boxOf(q, p);
      if (w <= 0 && t <= 0) return;
      g.setLineDash([]);
      g.lineWidth = strong ? 3.5 : 2;
      g.strokeStyle = strong ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.3)';
      g.strokeRect(x, y, w, t);
      g.setLineDash([7, 5]);
      g.lineWidth = strong ? 2 : 1;
      g.strokeStyle = strong ? '#fff' : 'rgba(255,255,255,0.75)';
      g.strokeRect(x, y, w, t);
      g.setLineDash([]);
    };
    const same = all.filter((q, i) => i !== chosen && q.biome === e.biome);
    if (same.length <= 40) for (const q of same) frame(q, false);
    frame(e, true);
    g.beginPath();
    g.arc(p.X(middleOf(e.ranges[axes[0]])), p.Y(middleOf(e.ranges[axes[1]])), 7, 0, 7);
    g.fillStyle = '#fff';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#202020';
    g.stroke();
  }
  g.restore();
}
/** The part of the chosen area that is under the mouse. */
function gripAt(p: Places, x: number, y: number): Grip | undefined {
  const e = own() && entries()[chosen];
  if (!e) return undefined;
  const b = boxOf(e, p), near = (a: number, c: number) => Math.abs(a - c) <= 6, inX = x > b.x - 6 && x < b.x + b.w + 6, inY = y > b.y - 6 && y < b.y + b.t + 6;
  if (Math.hypot(x - b.x - b.w / 2, y - b.y - b.t / 2) <= 10) return { x: 0, y: 0 };
  if (!inX || !inY) return undefined;
  return { x: b.w < 4 ? 0 : near(x, b.x + b.w) ? 1 : near(x, b.x) ? -1 : 0, y: b.t < 4 ? 0 : near(y, b.y) ? 1 : near(y, b.y + b.t) ? -1 : 0 };
}
const cursor = (g: Grip | undefined) => (!g ? 'crosshair' : !g.x && !g.y ? 'move' : !g.x ? 'ns-resize' : !g.y ? 'ew-resize' : g.x === g.y ? 'nesw-resize' : 'nwse-resize');
let drag: { grip: Grip; from: Entry; x: number; y: number; p: Places; on: boolean; /** Of a large list: where it is dragged to, which it has when it is let go. */ now?: Entry } | undefined, drags = 0;
/** The chosen one, where it is dragged to now. */
const chosenNow = (): Entry | undefined => drag?.now ?? entries()[chosen];
let hold: { x: number; y: number; p: Places } | undefined, soon = 0;
/** Goes there with the next picture, however often the wheel is turned until then. */
const look = (to: View | undefined) => { view = to; if (!soon) soon = requestAnimationFrame(() => { soon = 0; paint(); }); };
const space = spaceOver(canvas, (held) => { if (!hold) canvas.style.cursor = held ? 'grab' : ''; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (drag || hold) return;
  const p = places(), x = Math.max(GAP.left, Math.min(GAP.left + p.W, e.offsetX)), y = Math.max(GAP.top, Math.min(GAP.top + p.T, e.offsetY));
  look(zoomed([[p.x0, p.x1], [p.y0, p.y1]], 1.2 ** -turns(e), [p.u(x), p.v(y)]));
}, { passive: false });
// The wheel, pressed, is no scrolling of the browser.
canvas.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
canvas.onpointerdown = (e) => {
  if (e.button === 1 || (!e.button && space())) { e.preventDefault(); canvas.setPointerCapture(e.pointerId); hold = { x: e.offsetX, y: e.offsetY, p: places() }; canvas.style.cursor = 'grabbing'; return; }
  if (e.button || hold) return;
  const x = e.offsetX, y = e.offsetY, p = places();
  let grip = gripAt(p, x, y);
  if (!grip) {
    const i = under(p, x, y);
    if (i < 0) return;
    if (i !== chosen) choose(i, false);
    if (own()) grip = { x: 0, y: 0 };
  }
  if (!grip) return;
  canvas.setPointerCapture(e.pointerId);
  drags++;
  drag = { grip, from: entries()[chosen], x, y, p, on: false };
};
canvas.onpointermove = (e) => {
  if (hold) { const { p } = hold; look(panned([[p.x0, p.x1], [p.y0, p.y1]], [p.u(hold.x) - p.u(e.offsetX), p.v(hold.y) - p.v(e.offsetY)])); return; }
  const x = e.offsetX, y = e.offsetY, p = drag?.p ?? places();
  if (!drag) {
    const i = under(p, x, y);
    canvas.style.cursor = space() ? 'grab' : cursor(gripAt(p, x, y));
    spot.textContent = i < 0 ? '' : `${short(entries()[i].biome)}  ·  ${p.u(x).toFixed(2)}, ${p.v(y).toFixed(2)}`;
    return;
  }
  if (!drag.on && Math.hypot(x - drag.x, y - drag.y) < 4) return;
  drag.on = true;
  // The map stays as it is while something is dragged on it.
  kept = [[p.x0, p.x1], [p.y0, p.y1]];
  const to: Entry = { ...drag.from, ranges: dragged(drag.from.ranges, axes, drag.grip, [p.u(x) - p.u(drag.x), p.v(y) - p.v(drag.y)]) };
  if (entries().length <= 1000) { write(chosen, to, false, 'drag ' + drags); return; }
  drag.now = to;
  over();
  for (const f of fresh) f();
};
canvas.onpointerup = canvas.onpointercancel = () => { if (hold) { hold = undefined; canvas.style.cursor = space() ? 'grab' : ''; return; } const moved = drag?.on, to = drag?.now; drag = undefined; kept = undefined; if (to) write(chosen, to, true); else if (moved) redraw(); };
canvas.onpointerleave = () => { spot.textContent = ''; };
canvas.onkeydown = (e) => {
  const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key], now = entries()[chosen];
  if (!by || !now || !own() || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const far = e.shiftKey ? 0.1 : 0.01;
  write(chosen, { ...now, ranges: dragged(now.ranges, axes, { x: 0, y: 0 }, [by[0] * far, by[1] * far]) }, false, 'keys ' + chosen);
};
new ResizeObserver(() => { if (shell && kindNow() === 'multi_noise') { over(); paint(); } }).observe(canvas);

/** The values of the parameters that are not on the map. */
function showSlice() {
  if (slice.contains(document.activeElement)) return;
  slice.replaceChildren(h('span', {}, 'Slice'), ...ORDER.filter((i) => !axes.includes(i)).map((i) => {
    const f = h('input', { type: 'text', inputMode: 'decimal', class: 'number', value: number(still[i]), 'aria-label': NAME[i], oninput: () => { const v = Number(f.value), ok = !!f.value.trim() && Math.abs(v) <= 2; f.classList.toggle('bad', !ok); if (ok) { still[i] = v; paint(); } }, onchange: () => { f.value = number(still[i]); f.classList.remove('bad'); }, onkeydown: (e: KeyboardEvent) => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (!d) return; e.preventDefault(); still[i] = round(Math.max(-2, Math.min(2, still[i] + d * (e.shiftKey ? 0.1 : 0.01)))); f.value = number(still[i]); paint(); } });
    return h('label', { class: 'field-of', title: NAME[i] }, h('span', {}, NAME[i][0]), f);
  }));
}
function middleSide(): HTMLElement {
  const axis = (n: 0 | 1, text: string) => { const s = h('select', { 'aria-label': `${text} Axis`, onchange: () => { const v = Number(s.value); if (v === axes[1 - n]) axes[1 - n] = axes[n]; axes[n] = v; view = undefined; slice.replaceChildren(); redraw(); } }, ...ORDER.map((i) => h('option', { value: String(i) }, NAME[i]))); s.value = String(axes[n]); return h('label', { class: 'field-of source-axis' }, h('span', {}, `${text}:`), s); };
  showSlice();
  return h('section', { class: 'source-space' }, h('div', { class: 'source-line' }, h('h2', {}, 'Climate Space'), h('span', { class: 'grow' }), spot), h('div', { class: 'source-axes' }, axis(0, 'X'), axis(1, 'Y'), h('button', { type: 'button', class: 'secondary', onclick: () => look(undefined) }, tr('noise.fit'))), canvas, slice);
}

// ---- the values, at the right -------------------------------------------------------------------------------

/** What shows the values again after they were changed on the map. */
let fresh: (() => void)[] = [];
function rangeFields(i: number): HTMLElement {
  const now = () => chosenNow() ?? { biome: '', ranges: PARAMETERS.map((): [number, number] => [0, 0]), offset: 0 }, take = (v: [number, number]) => {
    // The map goes with it, so that it stays to be seen there.
    if (!axes.includes(i) && (still[i] < v[0] || still[i] > v[1])) still[i] = middleOf(v);
    write(chosen, { ...now(), ranges: now().ranges.map((r, k) => (k === i ? v : r)) }, false, `range ${chosen} ${i}`);
  };
  const fields = [0, 1].map((n) => {
    const f = h('input', { type: 'text', inputMode: 'decimal', class: 'number', disabled: !own(), 'aria-label': `${NAME[i]} ${n ? tr('realm.to') : tr('realm.from')}`, 'data-path': key(['biomes', chosen, 'parameters', PARAMETERS[i], n]) });
    const read = () => { const v = Number(f.value); return f.value.trim() && Number.isFinite(v) && Math.abs(v) <= 2 ? round(v) : undefined; }, fits = (v: number) => (n ? v >= now().ranges[i][0] : v <= now().ranges[i][1]), both = (v: number): [number, number] => (n ? [Math.min(now().ranges[i][0], v), v] : [v, Math.max(now().ranges[i][1], v)]);
    // While a value is typed the other one stays; when it is done, it follows one that is beyond it.
    f.oninput = () => { const v = read(); f.classList.toggle('invalid', v === undefined); if (v !== undefined && fits(v)) take(both(v)); };
    f.onchange = () => { const v = read(); if (v !== undefined) { take(both(v)); show(true); } };
    f.onkeydown = (e) => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0, v = read(); if (!d || v === undefined) return; e.preventDefault(); take(both(round(Math.max(-2, Math.min(2, v + d * (e.shiftKey ? 0.1 : 0.01)))))); show(true); };
    return f;
  });
  const show = (all = false) => fields.forEach((f, n) => { if (all || f !== document.activeElement) { f.value = number(now().ranges[i][n]); f.classList.remove('invalid'); } });
  show(true);
  fresh.push(() => show());
  return h('div', { class: 'field-of source-range' }, h('span', {}, NAME[i]), fields[0], fields[1]);
}
function rightSide(): HTMLElement {
  const e = entries()[chosen], list = own(), of = e ? entries().flatMap((x, i) => (x.biome === e.biome ? [i] : [])) : [], n = of.indexOf(chosen), step = (d: number) => choose(of[(n + d + of.length) % of.length]);
  fresh = [];
  if (!e) return h('section', { class: 'source-side source-values' }, h('h2', {}, 'Parameters'), h('p', { class: 'hint' }, tr('realm.pick')));
  const path: Path = ['biomes', chosen, 'biome'], offset = h('input', { type: 'text', inputMode: 'decimal', class: 'number', disabled: !list, value: number(e.offset), 'aria-label': 'Offset', 'data-path': key(['biomes', chosen, 'parameters', 'offset']), oninput: () => { const v = Number(offset.value), ok = !!offset.value.trim() && v >= 0 && v <= 1; offset.classList.toggle('invalid', !ok); if (ok) write(chosen, { ...entries()[chosen], offset: v }, false, 'offset ' + chosen); } });
  return h('section', { class: 'source-side source-values' },
    h('div', { class: 'source-line' }, h('h2', {}, 'Parameters'), h('span', { class: 'grow' }), list ? h('button', { type: 'button', class: 'icon danger', title: tr('realm.removeTip'), 'aria-label': tr('realm.remove'), onclick: remove }, icon('trash')) : undefined),
    h('div', { class: 'field-of source-id' }, swatch(e.biome), list ? combo(e.biome, biomes, { 'data-path': key(path), 'aria-label': tr('realm.biome'), onvalue: (v, done) => { const id = v.trim(), now = entries()[chosen]; if (now && id && isId(id) && full(id) !== now.biome) write(chosen, { ...now, biome: full(id) }, false, 'biome ' + chosen); if (done) setTimeout(redraw); } }) : h('input', { type: 'text', disabled: true, value: e.biome })),
    list || files.biomes.get(e.biome) != null ? button(e.biome, path) : undefined,
    of.length > 1 ? h('div', { class: 'source-line source-step' }, h('button', { type: 'button', class: 'secondary', 'aria-label': tr('realm.previous'), title: tr('realm.previous'), onclick: () => step(-1) }, '‹'), h('span', {}, `${(n + 1).toLocaleString('en-US')} / ${of.length.toLocaleString('en-US')}`), h('button', { type: 'button', class: 'secondary', 'aria-label': tr('realm.show'), title: tr('realm.show'), onclick: () => step(1) }, '›'),
      list ? h('div', { class: 'field-of grow' }, combo('', biomes, { placeholder: tr('realm.replace'), 'aria-label': tr('realm.replace'), onvalue: (v, done) => { const id = v.trim(); if (!done || !id || !isId(id) || full(id) === e.biome) return; const all = new Set(of); put(['biomes'], list.map((x, i) => (all.has(i) && isObj(x) ? { ...x, biome: full(id) } : x))); } })) : undefined) : undefined,
    ...ORDER.map(rangeFields),
    h('label', { class: 'field-of source-offset' }, h('span', {}, 'Offset'), offset));
}

// ---- the other sources --------------------------------------------------------------------------------------

function board(): string[] { const v = kindNow() === 'checkerboard' ? shell.draft.biomes : undefined; return typeof v === 'string' ? [v] : Array.isArray(v) ? v.map(String) : []; }
/** The biomes of a checkerboard at the left, and how they lie at the right. */
function boardSides(): HTMLElement[] {
  const list = board(), whole = typeof shell.draft.biomes === 'string', scale = num(shell.draft.scale) ?? 2, all = list.flatMap((x) => (x.startsWith('#') ? tagged(full(x.slice(1))) : [full(x)])), save = (next: string[]) => put(['biomes'], next.length === 1 && next[0].startsWith('#') ? next[0] : next);
  const input = combo('', () => [...ids('tag/worldgen/biome').map((x) => ({ value: '#' + x.value })), ...biomes()].filter((x) => !list.includes(x.value)), { placeholder: '+ ' + tr('realm.addBiome'), 'aria-label': tr('realm.addBiome'), onvalue: (x, done) => { const id = x.trim(); if (done && isId(id.replace(/^#/, ''))) save(id.startsWith('#') || list[0]?.startsWith('#') ? [id] : [...list, full(id)]); } });
  const picture = h('div', { class: 'source-board', role: 'img', 'aria-label': 'Checkerboard' }, ...Array.from({ length: 64 }, (_, i) => { const id = all.length ? all[((i % 8) + Math.floor(i / 8)) % all.length] : '', el = h('span', { title: id }, id && i % 8 < all.length && i < 8 ? nameOf(id) : ''); if (id) { const c = biomeColor(id); el.style.background = css(c); el.style.color = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 125 ? '#141414' : '#fff'; } return el; }));
  return [h('section', { class: 'source-side source-biomes' }, h('h2', {}, `Biomes · ${all.length}`),
    h('div', { class: 'source-rows' }, ...list.map((id, i) => { const path: Path = whole ? ['biomes'] : ['biomes', i]; return h('div', { class: 'source-plain' }, id.startsWith('#') ? undefined : swatch(id), h('span', { title: id }, id.startsWith('#') ? id : nameOf(id)), id.startsWith('#') ? tagButton(shell.host, path, 'worldgen/biome') : button(id, path), h('button', { type: 'button', class: 'icon danger', title: tr('realm.remove'), 'aria-label': tr('realm.remove'), onclick: () => save(list.filter((_, k) => k !== i)) }, icon('trash'))); })), h('div', { class: 'field-of' }, input)),
    h('section', { class: 'source-space wide' }, h('h2', {}, 'Checkerboard'), slider(tr('realm.scale', (16 * 2 ** scale).toLocaleString('en-US')), scale, [0, 8, 1], ['scale'], (x) => { if (x >= 0 && x <= 62) { put(['scale'], x, false, 'scale'); const t = document.querySelector('.source-space .slider-head > span'); if (t) t.textContent = tr('realm.scale', (16 * 2 ** x).toLocaleString('en-US')); } }), picture)];
}
function fixedSides(): HTMLElement[] {
  const id = typeof shell.draft.biome === 'string' ? shell.draft.biome : '', field = h('div', { class: 'source-one' });
  field.style.background = css(biomeColor(id || 'minecraft:the_void'));
  return [h('section', { class: 'source-side source-biomes' }, h('h2', {}, 'Biome'), h('div', { class: 'field-of source-id' }, swatch(id || 'minecraft:the_void'), combo(id, biomes, { 'data-path': key(['biome']), 'aria-label': tr('realm.biome'), onvalue: (v, done) => { const x = v.trim(); if (x && x !== at(['biome'])) put(['biome'], x, false, 'fixed'); if (done) setTimeout(redraw); } })), id ? button(id, ['biome']) : undefined), h('section', { class: 'source-space wide' }, h('h2', {}, id ? nameOf(id) : ''), field)];
}

// ---- all of it ----------------------------------------------------------------------------------------------

const redraw = () => { const el = document.getElementById('body'); if (el) draw(shell, el); };
function head(): HTMLElement {
  const kind = kindNow(), pick = h('select', { 'aria-label': 'Biome Source', 'data-path': key(['type']), title: named('realm.source.', kind, ''), onchange: () => { chosen = -1; shell.change(sourceStart(pick.value)); } }, ...(SOURCES.includes(kind) ? SOURCES : [kind, ...SOURCES]).map((k) => h('option', { value: k }, 'minecraft:' + k)));
  pick.value = kind;
  const named_ = typeof shell.draft.preset === 'string' ? short(full(shell.draft.preset)) : '', total = entries().length;
  const list = h('select', { 'aria-label': tr('realm.list'), title: tr('realm.list'), onchange: () => { chosen = -1; const { preset: _, biomes: __, ...rest } = shell.draft; shell.change(list.value ? { ...rest, preset: 'minecraft:' + list.value } : { ...rest, biomes: [jsonOf({ biome: 'minecraft:plains', ranges: PARAMETERS.map(() => [0, 0]), offset: 0 })] }); } }, h('option', { value: '' }, tr('realm.own')), ...[...LISTS, ...(named_ && !LISTS.includes(named_) ? [named_] : [])].map((x) => h('option', { value: x }, x)));
  list.value = named_;
  return h('div', { class: 'source-head' }, h('h1', {}, 'Biome SourcER'), h('span', { class: 'grow' }),
    ...(kind === 'multi_noise' ? [!own() && total ? h('button', { type: 'button', class: 'secondary', title: tr('realm.takeTip'), onclick: () => { const { preset: _, ...rest } = shell.draft; shell.change({ ...rest, biomes: entries().map(jsonOf) }); } }, `${tr('realm.take')} (${total.toLocaleString('en-US')})`) : undefined, h('div', { class: 'field-of' }, list)] : []), h('div', { class: 'field-of' }, pick));
}
function draw(now: Shell, body: HTMLElement) {
  shell = now;
  const active = document.activeElement as HTMLElement | null, focus = active && body.contains(active) ? active.dataset.path : undefined, onMap = active === canvas, kind = kindNow(), right = body.querySelector('.source-values')?.scrollTop ?? 0, list = body.querySelector('.source-rows')?.scrollTop ?? 0;
  // As the first look at it there is one chosen, whose values are seen; but not of the thousands of the game, whose first one is alone where it is.
  if (chosen >= entries().length || (chosen < 0 && entries().length && entries().length <= 200)) { chosen = entries().length && entries().length <= 200 ? Math.min(Math.max(0, chosen), entries().length - 1) : -1; const e = entries()[chosen]; if (e) PARAMETERS.forEach((_, k) => { if (!axes.includes(k)) still[k] = middleOf(e.ranges[k]); }); }
  lookAround();
  body.classList.add('source');
  body.classList.toggle('two', kind !== 'multi_noise');
  body.replaceChildren(head(), ...(kind === 'multi_noise' ? [leftSide(), middleSide(), rightSide()] : kind === 'checkerboard' ? boardSides() : kind === 'fixed' ? fixedSides() : [h('p', { class: 'hint source-told' }, named('realm.source.', kind, ''))]));
  const side = body.querySelector('.source-values');
  if (side) side.scrollTop = right;
  // Taken off the page for a moment, the list is at its top again.
  const all = body.querySelector('.source-rows');
  if (all) all.scrollTop = list;
  if (onMap) canvas.focus({ preventScroll: true });
  else if (focus) { const el = body.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"]`); if (el && el.getAttribute('role') !== 'combobox') el.focus({ preventScroll: true }); }
  if (kind === 'multi_noise') { over(); paint(); }
  ask();
}
document.addEventListener('keydown', (e) => {
  if (!isDelete(e) || !shell || kindNow() !== 'multi_noise' || !own() || (e.target as HTMLElement).matches('input, select, textarea')) return;
  e.preventDefault();
  remove();
});

worldPage({
  resource: 'dimension',
  // The definitions know a source as a part of a dimension.
  root(now, value, of) {
    let v: Val = { type: 'minecraft:overworld', generator: { type: 'minecraft:noise', settings: 'minecraft:overworld', biome_source: value } }, ref = of('dimension', v as Obj);
    for (const k of ['generator', 'biome_source']) { const r = now.engine.resolve(ref, v), f = r.kind === 'struct' ? r.fields.find((x) => x.key === k) : undefined; if (!f) return undefined; ref = f.type; v = get(v, [k]) as Val; }
    return ref;
  },
  start: () => clone(sourceStart('multi_noise')) as Obj,
  draw,
  follow(now) { shell = now; showRows(); for (const f of fresh) f(); if (kindNow() === 'multi_noise') { showSlice(); over(); paint(); } ask(); },
  problems(now) { shell = now; return kindNow() === 'multi_noise' && own() && !own()!.length ? [{ path: ['biomes'], severity: 'error', code: 'world', message: tr('realm.noBiomes') }] : []; },
  reveal(path) { if (path[0] === 'biomes' && typeof path[1] === 'number' && kindNow() === 'multi_noise') { chosen = path[1]; const e = entries()[chosen]; if (e) PARAMETERS.forEach((_, k) => { if (!axes.includes(k)) still[k] = middleOf(e.ranges[k]); }); } },
  receive(m, now) {
    shell = now;
    // A copy of one of the game, or a file that was begun: all entries of the biome have it.
    if (m.type === 'named') { const to = (v: Val | undefined) => (typeof v === 'string' && full(v) === m.from ? m.to as Val : v); const d = now.draft; now.change({ ...d, ...(d.biome === undefined ? {} : { biome: to(d.biome) as Val }), ...(Array.isArray(d.biomes) ? { biomes: d.biomes.map((x) => (isObj(x) ? { ...x, biome: to(x.biome) as Val } : to(x) as Val)) } : {}) } as Obj); return; }
    if (m.type === 'stale' && (m.kind === 'biomes' || m.kind === 'tags')) { asked.delete(m.kind + m.id); if (files[m.kind as 'biomes'].has(m.id)) ask(); return; }
    if (m.type !== 'files') return;
    let changed = false;
    for (const kind of ['biomes', 'tags'] as const) for (const [id, v] of Object.entries((m[kind] ?? {}) as Record<string, Val | null>)) { if ((files[kind].get(id) != null) !== (v != null) || (kind === 'tags' && JSON.stringify(files.tags.get(id) ?? null) !== JSON.stringify(v))) changed = true; files[kind].set(id, v); }
    if (!changed) return;
    // The buttons to the files come with them, but not under one who types.
    const active = document.activeElement as HTMLElement | null;
    if (active?.matches('input')) active.addEventListener('blur', () => setTimeout(redraw), { once: true }); else redraw();
  },
});
