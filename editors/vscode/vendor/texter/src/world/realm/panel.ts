/** The left side of DimensionER: what the dimension is made of, with an editor for each source of biomes and one for flat worlds. */
import { isDelete } from '../../item/webview/keys.ts';
import { idButton, tagButton } from '../../item/webview/form.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Field, Resolved } from '../../item/core/engine.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { form } from '../../item/webview/form.ts';
import { colorOf } from '../ground/colors.ts';
import { icon } from '../webview/icons.ts';
import { slider } from '../webview/slider.ts';
import { named, type Shell } from '../webview/shell.ts';
import { biomeColor, css } from './colors.ts';
import { Climates, jsonOf, PARAMETERS, type Entry } from './climate.ts';
import { biomeButton } from './biomeButton.ts';
import { heightOf, layersOf, moved } from './flat.ts';
import { LISTS, SOURCES, sourceStart } from './source.ts';

export interface PanelHost {
  shell(): Shell;
  redraw(): void;
  /** Looks at the ground again. */
  home(): void;
  /** What a file is, if it is in the workspace; what the game has of the same ID. */
  file(kind: 'types' | 'settings' | 'biomes', id: string): Val | undefined; game(kind: 'types' | 'settings' | 'biomes', id: string): Val | undefined;
  /** The entries of the source, its own or those of the game; the heights of the dimension. */
  climates(): Climates | undefined; bottom(): number;
  /** Opens the source of the biomes in a tab of its own. */
  editSource(): void;
  /** What a new dimension of a kind has. */
  start(kind: string): Obj;
}
const GENERATORS = ['noise', 'flat', 'debug'];
const SOURCE: Path = ['generator', 'biome_source'], FLAT: Path = ['generator', 'settings'];
export const generatorOf = (v: Obj): string => { const g = v.generator; return isObj(g) && typeof g.type === 'string' ? short(full(g.type)) : ''; };
export const sourceOf = (v: Obj): string => { const s = get(v, SOURCE) as Val | undefined; return isObj(s) && typeof s.type === 'string' ? short(full(s.type)) : ''; };
const NAMES: Record<string, string> = { noise: 'Noise', flat: 'Flat', debug: 'Debug', multi_noise: 'Multi Noise', fixed: 'Fixed', checkerboard: 'Checkerboard', the_end: 'The End' };
const PARAMETER = (i: number) => PARAMETERS[i][0].toUpperCase() + PARAMETERS[i].slice(1);
const key = (p: Path) => JSON.stringify(p);
const round = (v: number) => Math.round(v * 1000) / 1000;

export function realmPanel(host: PanelHost) {
  const shell = () => host.shell(), at = (p: Path) => get(shell().draft, p) as Val | undefined;
  const put = (path: Path, value: Val | undefined, redraw = true, hold?: string) => shell().change(set(shell().draft, path, value) as Obj, redraw, hold);
  const ids = (registry: string) => shell().engine.data.ids(registry).map((v) => ({ value: v })), biomes = () => ids('worldgen/biome');
  const swatch = (c: readonly number[]) => { const i = h('i', { class: 'swatch' }); i.style.background = css(c); return i; };
  const fieldAt = (path: Path): Field | undefined => {
    let r: Resolved = shell().engine.resolve(shell().root(), shell().draft), f: Field | undefined;
    for (const [i, k] of path.entries()) { f = r.kind === 'struct' ? r.fields.find((x) => x.key === k) : undefined; if (!f) return undefined; r = shell().engine.resolve(f.type, get(shell().draft, path.slice(0, i + 1)) as Val); }
    return f;
  };
  const card = (name: string, image: string, ...content: (HTMLElement | undefined)[]) => h('section', { class: 'realm-card' }, h('h3', {}, icon(image), name), ...content);
  /** An ID, and the way to the editor of its file; of one of the game, to a copy of it. */
  function linked(path: Path, registry: string, kind: 'types' | 'settings', editor: string): HTMLElement {
    const v = at(path), id = typeof v === 'string' ? full(v) : undefined, own = id !== undefined && host.file(kind, id) != null, json = id === undefined || own ? undefined : host.game(kind, id);
    const edit = id !== undefined && (own || json != null) ? h('button', { type: 'button', class: 'secondary textER', title: own ? id : tr('realm.copyTip', short(id)), onclick: () => shell().send(own ? { type: 'open', kind, id } : { type: 'copy', kind, id, json }) }, tr('realm.editIn', editor)) : undefined;
    if (isObj(v)) return h('p', { class: 'hint' }, tr('realm.written'));
    return h('div', { class: 'field-of id-field' }, combo(id ?? '', () => ids(registry), { 'data-path': key(path), 'aria-label': editor, onvalue: (t, done) => { if (t.trim() && t.trim() !== at(path)) put(path, t.trim(), false, 'id ' + key(path)); if (done) setTimeout(host.redraw); } }), edit);
  }

  /** The way to the editor of a biome. `n`: how often it is named, all of which the copy takes. */
  const editBiome = (name: string, n = 1, row = false) => biomeButton(shell(), name, (id) => host.file('biomes', id), (id) => host.game('biomes', id), n > 1 && !row ? ` (${n.toLocaleString('en-US')})` : '');

  // ---- multi noise -----------------------------------------------------------------------------------------

  /** Which parameters go to the right and up, and what the others are; the entry that is edited. */
  const axes = [0, 1], still = PARAMETERS.map(() => 0);
  let chosen = -1, chart: { canvas: HTMLCanvasElement; name: HTMLElement } | undefined, later: ReturnType<typeof setTimeout> | undefined;
  const LIST: Path = [...SOURCE, 'biomes'];
  const own = () => { const v = at(LIST); return Array.isArray(v) ? v : undefined; };
  const entries = () => host.climates()?.entries ?? [];
  const pathOf = (i: number): Path => [...LIST, i];
  const write = (i: number, e: Entry, redraw: boolean, hold?: string) => { const now = at(pathOf(i)), json = jsonOf(e); put(pathOf(i), isObj(now) ? { ...now, ...json } : json, redraw, hold); };
  /** From where to where the chart goes: as far as there are entries, and -1 to 1 at least. */
  function reach(axis: number): [number, number] {
    let low = -1, high = 1;
    for (const e of entries()) { low = Math.min(low, e.ranges[axis][0]); high = Math.max(high, e.ranges[axis][1]); }
    return [Math.max(-2, low), Math.min(2, high)];
  }
  const GAP = { left: 34, below: 20 };
  function places() {
    const c = chart!.canvas, W = Math.max(1, c.clientWidth - GAP.left), T = Math.max(1, c.clientHeight - GAP.below), [x0, x1] = reach(axes[0]), [y0, y1] = reach(axes[1]);
    return { W, T, x0, x1, y0, y1, X: (v: number) => GAP.left + ((v - x0) / (x1 - x0)) * W, Y: (v: number) => T - ((v - y0) / (y1 - y0)) * T, u: (px: number) => x0 + ((px - GAP.left) / W) * (x1 - x0), v: (py: number) => y0 + ((T - py) / T) * (y1 - y0) };
  }
  const middle = (e: Entry, axis: number) => (e.ranges[axis][0] + e.ranges[axis][1]) / 2;
  const climateAt = (u: number, v: number) => { const c = [...still]; c[axes[0]] = u; c[axes[1]] = v; return c; };
  /** The entry that is hit: its point if it has one there, or the one whose biome is there. */
  function hit(px: number, py: number, near = false): number {
    const p = places(), all = entries();
    if (all.length <= 200) {
      let best = -1, least = near ? 12 : 9;
      all.forEach((e, i) => { const d = Math.hypot(p.X(middle(e, axes[0])) - px, p.Y(middle(e, axes[1])) - py); if (d < least || (d === least && i === chosen)) { least = d; best = i; } });
      if (best >= 0 || near) return best;
    }
    return host.climates()?.find(climateAt(p.u(px), p.v(py))) ?? -1;
  }
  function drawChart(fine = true) {
    clearTimeout(later);
    if (!chart?.canvas.clientWidth) return;
    const all = entries(), c = chart.canvas, k = devicePixelRatio || 1, p = places(), many = all.length > 500, n = many ? (fine ? 110 : 44) : 150, m = Math.max(2, Math.round((n * p.T) / p.W)), small = document.createElement('canvas'), climates = host.climates();
    if (!fine) later = setTimeout(() => drawChart(), 160);
    small.width = n;
    small.height = m;
    const sg = small.getContext('2d')!, image = sg.createImageData(n, m);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const e = climates?.find(climateAt(p.x0 + ((i + 0.5) / n) * (p.x1 - p.x0), p.y1 - ((j + 0.5) / m) * (p.y1 - p.y0))) ?? -1; if (e < 0) continue; const [r, g, b] = biomeColor(all[e].biome); image.data.set([r, g, b, 255], (j * n + i) * 4); }
    sg.putImageData(image, 0, 0);
    c.width = Math.round(c.clientWidth * k);
    c.height = Math.round(c.clientHeight * k);
    const g = c.getContext('2d')!, style = getComputedStyle(document.body);
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(small, GAP.left, 0, p.W, p.T);
    g.strokeStyle = 'rgba(0,0,0,0.14)';
    g.beginPath();
    const step = 0.25;
    for (let v = Math.ceil(p.x0 / step) * step; v < p.x1; v += step) { g.moveTo(p.X(v), 0); g.lineTo(p.X(v), p.T); }
    for (let v = Math.ceil(p.y0 / step) * step; v < p.y1; v += step) { g.moveTo(GAP.left, p.Y(v)); g.lineTo(GAP.left + p.W, p.Y(v)); }
    g.stroke();
    g.fillStyle = style.getPropertyValue('--muted').trim() || '#9d9d9d';
    g.font = `11px ${style.getPropertyValue('--vscode-font-family') || 'sans-serif'}`;
    g.textBaseline = 'middle';
    g.textAlign = 'right';
    for (const v of [-2, -1, 0, 1, 2]) if (v >= p.y0 && v <= p.y1) g.fillText(String(v), GAP.left - 6, Math.max(7, Math.min(p.T - 7, p.Y(v))));
    g.textAlign = 'center';
    for (const v of [-2, -1, 0, 1, 2]) if (v >= p.x0 && v <= p.x1) g.fillText(String(v), Math.max(GAP.left + 6, Math.min(GAP.left + p.W - 8, p.X(v))), p.T + 11);
    const e = all[chosen];
    if (e) {
      // How far the chosen one goes, and where it is.
      const [a, b] = axes.map((x) => e.ranges[x]), x = p.X(a[0]), y = p.Y(b[1]), w = p.X(a[1]) - x, t = p.Y(b[0]) - y;
      if (w > 0 || t > 0) { g.lineWidth = 3; g.strokeStyle = '#202020'; g.strokeRect(x, y, w, t); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.strokeRect(x, y, w, t); }
    }
    const dot = (q: Entry, r: number) => { g.beginPath(); g.arc(p.X(middle(q, axes[0])), p.Y(middle(q, axes[1])), r, 0, 7); g.fillStyle = '#202020'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); };
    if (all.length <= 200) all.forEach((q, i) => { if (i !== chosen) dot(q, 4.5); });
    if (e) dot(e, 8);
  }
  /** The biomes with how many entries there are of each. */
  function groups(): HTMLElement {
    const list = own(), all = entries(), by = new Map<string, number[]>();
    all.forEach((e, i) => { const l = by.get(e.biome); if (l) l.push(i); else by.set(e.biome, [i]); });
    return h('div', { class: 'biome-list' }, ...[...by].map(([id, of]) => {
      const next = () => { chosen = of[(of.indexOf(chosen) + 1) % of.length]; const e = all[chosen]; PARAMETERS.forEach((_, i) => { still[i] = round(middle(e, i)); }); host.redraw(); };
      return h('div', { class: `biome-row${of.includes(chosen) ? ' chosen' : ''}`, 'data-biome': id }, h('button', { type: 'button', class: 'biome-name', title: tr('realm.show'), onclick: next }, swatch(biomeColor(id)), h('span', {}, short(id)), of.length > 1 ? h('small', { class: 'hint' }, `×${of.length.toLocaleString('en-US')}`) : undefined),
        ...(list ? [of.length > 1 ? h('div', { class: 'field-of' }, combo('', biomes, { placeholder: tr('realm.replace'), 'aria-label': tr('realm.replace'), onvalue: (v, done) => { const to = v.trim(); if (!done || !to || to === id) return; const set = new Set(of); put(LIST, list.map((x, i) => (set.has(i) && isObj(x) ? { ...x, biome: to } : x))); } })) : undefined,
          // One that has no file yet can be begun from here.
          editBiome(id, of.length, true) ?? idButton(shell().host, [...pathOf(of[0]), 'biome'], 'worldgen/biome', id),
          h('button', { type: 'button', class: 'icon danger', title: tr('realm.remove'), 'aria-label': tr('realm.remove'), onclick: () => { const set = new Set(of); chosen = -1; put(LIST, list.filter((_, i) => !set.has(i))); } }, '✕')] : host.file('biomes', full(id)) != null ? [editBiome(id, of.length, true)] : []));
    }));
  }
  function multiNoise(): (HTMLElement | undefined)[] {
    const source = at(SOURCE) as Obj, list = own(), named_ = typeof source.preset === 'string' ? short(full(source.preset)) : '';
    if (chosen >= entries().length) chosen = -1;
    const pick = h('select', { 'aria-label': tr('realm.list'), onchange: () => { chosen = -1; const { preset: _, biomes: __, ...rest } = source; put(SOURCE, pick.value ? { ...rest, preset: 'minecraft:' + pick.value } : { ...rest, biomes: [jsonOf({ biome: 'minecraft:plains', ranges: PARAMETERS.map(() => [0, 0]), offset: 0 })] }); } }, h('option', { value: '' }, tr('realm.own')), ...LISTS.map((x) => h('option', { value: x }, x)), ...(named_ && !LISTS.includes(named_) ? [h('option', { value: named_ }, named_)] : []));
    pick.value = named_;
    const canvas = h('canvas', { class: 'climate-chart', tabIndex: 0, role: 'img', 'aria-label': 'Multi Noise' }), name = h('span', { class: 'hint' }), axis = (n: 0 | 1, text: string) => { const s = h('select', { 'aria-label': text, onchange: () => { const v = Number(s.value); if (v === axes[1 - n]) axes[1 - n] = axes[n]; axes[n] = v; host.redraw(); } }, ...PARAMETERS.map((_, i) => h('option', { value: String(i) }, PARAMETER(i)))); s.value = String(axes[n]); return h('label', { class: 'field-of small-field' }, h('span', {}, text), s); };
    chart = { canvas, name };
    let drag: { i: number; dx: number; dy: number; moved: boolean } | undefined;
    canvas.onpointerdown = (e) => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, i = hit(x, y);
      if (i < 0) return;
      canvas.setPointerCapture(e.pointerId);
      const p = places(), q = entries()[i], point = hit(x, y, true) === i;
      if (i !== chosen) { chosen = i; drawChart(); }
      if (list && point) drag = { i, dx: p.u(x) - middle(q, axes[0]), dy: p.v(y) - middle(q, axes[1]), moved: false };
    };
    canvas.onpointermove = (e) => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, p = places();
      if (!drag) { const i = x < GAP.left || y > p.T ? -1 : host.climates()?.find(climateAt(p.u(x), p.v(y))) ?? -1; name.textContent = i < 0 ? '' : `${short(entries()[i].biome)}  ·  ${round(p.u(x)).toFixed(2)}, ${round(p.v(y)).toFixed(2)}`; return; }
      const q = entries()[drag.i], to = [p.u(x) - drag.dx, p.v(y) - drag.dy];
      drag.moved = true;
      write(drag.i, { ...q, ranges: q.ranges.map((v, i) => { const n = axes.indexOf(i); if (n < 0) return v; const half = (v[1] - v[0]) / 2, m = Math.max(-2 + half, Math.min(2 - half, Math.round(to[n] * 100) / 100)); return [round(m - half), round(m + half)]; }) }, false, 'move ' + drag.i);
    };
    canvas.onpointerup = canvas.onpointercancel = () => { drag = undefined; host.redraw(); };
    canvas.onpointerleave = () => { name.textContent = ''; };
    new ResizeObserver(() => drawChart()).observe(canvas);
    const total = entries().length;
    return [h('label', { class: 'field-of small-field' }, h('span', {}, tr('realm.list')), pick),
      !list && total ? h('button', { type: 'button', class: 'secondary', title: tr('realm.takeTip'), onclick: () => { const { preset: _, ...rest } = source; put(SOURCE, { ...rest, biomes: entries().map(jsonOf) }); } }, `${tr('realm.take')} (${total.toLocaleString('en-US')})`) : undefined,
      h('div', { class: 'field-row' }, axis(0, 'X Axis'), axis(1, 'Y Axis')), canvas, name,
      groups()];
  }
  /** The kinds of generators in a list. */
  function pickGenerator(kind: string): HTMLElement {
    const pick = h('select', { 'aria-label': 'Generator', 'data-path': key(['generator', 'type']), onchange: () => { put(['generator'], clone(host.start(pick.value))); host.home(); } }, ...(GENERATORS.includes(kind) ? GENERATORS : [kind, ...GENERATORS]).map((k) => h('option', { value: k }, k ? NAMES[k] ?? k : '–')));
    pick.value = kind;
    return h('div', { class: 'field-of' }, pick);
  }

  // ---- the other sources -----------------------------------------------------------------------------------

  function checkerboard(): (HTMLElement | undefined)[] {
    const path: Path = [...SOURCE, 'biomes'], v = at(path), list = typeof v === 'string' ? [v] : Array.isArray(v) ? v.map(String) : [], scale = num(at([...SOURCE, 'scale'])) ?? 2;
    const write = (next: string[]) => put(path, next.length === 1 && next[0].startsWith('#') ? next[0] : next), input = combo('', () => [...ids('tag/worldgen/biome').map((x) => ({ value: '#' + x.value })), ...biomes()].filter((x) => !list.includes(x.value)), { placeholder: tr('realm.addBiome'), 'aria-label': tr('realm.addBiome'), onvalue: (x, done) => { const id = x.trim(); if (done && id) write(id.startsWith('#') || list[0]?.startsWith('#') ? [id] : [...list, id]); } });
    return [h('div', { class: 'chips' }, ...list.map((id, i) => h('span', { class: 'chip' }, swatch(biomeColor(id)), short(id), idButton(shell().host, Array.isArray(v) ? [...path, i] : path, 'worldgen/biome', id, true), h('button', { type: 'button', class: 'icon', title: tr('realm.remove'), 'aria-label': tr('realm.remove'), onclick: () => write(list.filter((_, k) => k !== i)) }, '✕')))), h('div', { class: 'field-of' }, input), typeof v === 'string' && v.startsWith('#') ? h('div', { class: 'field-of' }, tagButton(shell().host, path, 'worldgen/biome')) : undefined,
      slider(tr('realm.scale', (16 * 2 ** scale).toLocaleString('en-US')), scale, [0, 8, 1], [...SOURCE, 'scale'], (x) => { if (x >= 0 && x <= 62) put([...SOURCE, 'scale'], x, false, 'scale'); })];
  }
  function biomeSource(): HTMLElement {
    const kind = sourceOf(shell().draft), pick = h('select', { 'data-path': key(SOURCE), 'aria-label': 'Biome Source', onchange: () => { chosen = -1; put(SOURCE, sourceStart(pick.value)); } }, ...(SOURCES.includes(kind) ? SOURCES : [kind, ...SOURCES]).map((k) => h('option', { value: k }, NAMES[k] ?? k)));
    pick.value = kind;
    return card('Biome Source', 'biomes', h('div', { class: 'field-of' }, pick), h('small', { class: 'hint' }, named('realm.source.', kind, '')), at(SOURCE) === undefined ? undefined : h('button', { type: 'button', class: 'secondary textER', onclick: () => host.editSource() }, tr('realm.editIn', 'Biome SourcER')),
      ...(kind === 'multi_noise' ? multiNoise() : kind === 'checkerboard' ? checkerboard() : kind === 'fixed' ? [h('div', { class: 'field-of entry-head' }, swatch(biomeColor(String(at([...SOURCE, 'biome']) ?? ''))), combo(String(at([...SOURCE, 'biome']) ?? ''), biomes, { 'data-path': key([...SOURCE, 'biome']), 'aria-label': tr('realm.biome'), onvalue: (v, done) => { if (v.trim() && v.trim() !== at([...SOURCE, 'biome'])) put([...SOURCE, 'biome'], v.trim(), false, 'fixed'); if (done) setTimeout(host.redraw); } }), editBiome(String(at([...SOURCE, 'biome']) ?? '')))] : []));
  }

  // ---- flat worlds -----------------------------------------------------------------------------------------

  let dragged: number | undefined;
  function flat(bare = false): HTMLElement {
    const path: Path = [...FLAT, 'layers'], raw = at(path), json = Array.isArray(raw) ? raw : [], layers = layersOf(at(FLAT)), total = heightOf(layers), bottom = host.bottom(), extra = fieldAt([...FLAT, 'structure_overrides']);
    const mark = (el?: HTMLElement, below = false) => { for (const x of document.querySelectorAll('.drop-before, .drop-after')) x.classList.remove('drop-before', 'drop-after'); el?.classList.add(below ? 'drop-after' : 'drop-before'); };
    // From above, as one looks at it; in the file the lowest is the first.
    const cards = layers.map((l, i) => {
      const bar = slider(tr('realm.height'), l.height, [1, 64, 1], [...path, i, 'height'], (v) => { if (v >= 0) put([...path, i, 'height'], v, false, 'height ' + i); }), high = bar.querySelector<HTMLInputElement>('.number')!;
      bar.querySelector('.slider-head')!.remove();
      const el = h('div', { class: 'layer', tabIndex: 0, 'data-field': key([...path, i]) }, h('div', { class: 'layer-head' }, h('span', { class: 'grip', draggable: true, title: tr('ground.drag') }, '⠿'), swatch(colorOf(l.block)),
        h('div', { class: 'field-of grow' }, combo(l.block, () => ids('block'), { 'data-path': key([...path, i, 'block']), 'aria-label': tr('ground.block'), onvalue: (v, done) => { if (v.trim() && v.trim() !== at([...path, i, 'block'])) put([...path, i, 'block'], v.trim(), false, 'block ' + i); if (done) setTimeout(host.redraw); } })), high,
        h('button', { type: 'button', class: 'icon danger', title: tr('realm.remove'), 'aria-label': tr('realm.remove'), onclick: () => put(path, json.filter((_, k) => k !== i)) }, '✕')), bar);
      el.onkeydown = (e) => { if (isDelete(e) && e.target === el) { e.preventDefault(); put(path, json.filter((_, k) => k !== i)); } };
      const grip = el.querySelector<HTMLElement>('.grip')!, below = (e: DragEvent) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
      grip.ondragstart = (e) => { dragged = i; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', l.block); e.dataTransfer!.setDragImage(el, 8, 8); };
      grip.ondragend = () => { dragged = undefined; mark(); };
      el.ondragover = (e) => { if (dragged === undefined) return; e.preventDefault(); mark(el, below(e)); };
      el.ondrop = (e) => { if (dragged === undefined) return; e.preventDefault(); const from = dragged; dragged = undefined; mark(); put(path, moved(json, from, below(e) ? i : i + 1)); };
      return el;
    }).reverse();
    const check = (k: string) => { const i = h('input', { type: 'checkbox', checked: at([...FLAT, k]) === true, 'data-path': key([...FLAT, k]), onchange: () => put([...FLAT, k], i.checked) }); return h('label', { class: 'round-check' }, i, named('realm.flat.', k)); };
    const list = h('div', { class: 'layer-list' }, ...cards, h('button', { type: 'button', class: 'secondary', onclick: () => put(path, [...json, { block: 'minecraft:stone', height: 1 }]) }, '+ ' + tr('realm.addLayer')));
    return card('Flat Generator', 'layers', bare ? list : h('div', { class: 'flat-sides' }, list, h('div', { class: 'stack' }, ...stack(layers, total, bottom))),
      h('div', { class: 'field-of small-field' }, h('span', {}, tr('realm.biome')), combo(String(at([...FLAT, 'biome']) ?? 'minecraft:plains'), biomes, { 'data-path': key([...FLAT, 'biome']), 'aria-label': tr('realm.biome'), onvalue: (v, done) => { if (v.trim() && v.trim() !== at([...FLAT, 'biome'])) put([...FLAT, 'biome'], v.trim(), false, 'flat biome'); if (done) setTimeout(host.redraw); } }), editBiome(String(at([...FLAT, 'biome']) ?? 'minecraft:plains'))),
      check('features'), check('lakes'), extra ? h('details', { class: 'still' }, h('summary', {}, 'Structure Overrides'), at([...FLAT, 'structure_overrides']) === undefined ? h('button', { type: 'button', class: 'secondary', onclick: () => put([...FLAT, 'structure_overrides'], []) }, '+ ' + tr('dimension.add')) : form(shell().host, extra.type, [...FLAT, 'structure_overrides'])) : undefined);
  }
  /** The layers on each other: the thick ones higher, but none so that the others cannot be seen. */
  function stack(layers: ReturnType<typeof layersOf>, total: number, bottom: number): HTMLElement[] {
    const box = (text: string, c: readonly number[], grow: number) => { const el = h('div', { class: 'stack-layer' }, h('span', {}, text)); el.style.background = css(c); el.style.flexGrow = String(grow); el.style.color = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 140 ? '#1c1c1c' : '#fff'; return el; };
    return [h('small', { class: 'hint' }, tr('realm.total', total)), box('Air', [134, 172, 202], 3), ...layers.map((l) => box(`${short(l.block)} · ${l.height}`, colorOf(l.block), Math.sqrt(l.height))).reverse(), h('small', { class: 'hint' }, `Y ${bottom} ~ ${bottom + Math.max(0, total - 1)}`)];
  }

  // ---- all of it -------------------------------------------------------------------------------------------

  /** `part`: it is of a preset, whose own parts are above it. */
  function draw(part = false): (HTMLElement | undefined)[] {
    const kind = generatorOf(shell().draft);
    chart = undefined;
    return [part ? undefined : h('h2', {}, tr('realm.dimension')), card('Dimension Type', 'visuals', linked(['type'], 'dimension_type', 'types', 'Dimension TypER')),
      ...(part ? [card('Generator', 'base', pickGenerator(kind))] : [h('h2', {}, 'Generator')]), part ? undefined : h('div', { class: 'generators', role: 'radiogroup', 'aria-label': 'Generator' }, ...GENERATORS.map((k) => { const i = h('input', { type: 'radio', name: 'generator', checked: k === kind, onchange: () => { put(['generator'], clone(host.start(k))); host.home(); } }); return h('label', { class: 'generator' }, i, h('span', {}, NAMES[k]), h('small', { class: 'hint' }, named('realm.generator.', k))); })),
      ...(kind === 'noise' ? [card('Noise Settings', 'base', linked(['generator', 'settings'], 'worldgen/noise_settings', 'settings', 'Noise SettER')), biomeSource()] : kind === 'flat' ? [flat()] : [h('p', { class: 'hint' }, tr('realm.noPreview'))])];
  }
  return {
    draw,
    /** Only the layers, where their picture is elsewhere. */
    flat: () => { chart = undefined; return flat(true); },
    /** After the panel is on the page, or something it shows was typed. */
    shown() { drawChart(); },
    sync() {
      drawChart(entries().length <= 500);
      const box = document.querySelector('.stack'), layers = layersOf(at(FLAT));
      if (box) box.replaceChildren(...stack(layers, heightOf(layers), host.bottom()));
      for (const [i, el] of [...document.querySelectorAll<HTMLElement>('.layer .swatch')].reverse().entries()) if (layers[i]) el.style.background = css(colorOf(layers[i].block));
    },
    /** Shows the entry that a place of the map comes from. */
    choose(i: number, climate: number[]) { chosen = i; climate.forEach((v, k) => { still[k] = Math.max(-1, Math.min(1, round(v))); }); },
  };
}
