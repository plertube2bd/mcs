/** The work space: the parts of the advancement as nodes, linked as data flows. Drag to move and to link. */
import { spaceOver } from '../../item/webview/keys.ts';
import { L } from '../core/texts.ts';
import { cssColor, displayOf, formatRange, frameOf, iconOf, isObject, parentOf, plainText, problemsOf, requirementsOf, textColor, type Json, type JsonObject, type Point } from '../core/model.ts';
import { triggerFor } from '../core/triggers.ts';
import { validateConditions } from '../core/validate.ts';
import { current, mutate, store } from './store.ts';
import { kindOf, linksOf, partsOf, savedPositions, type Part } from './parts.ts';
import { packParents, tabBackgroundPicture } from './tabBackground.ts';
import { onBackgroundImages } from './backgroundPicker.ts';
import { addCriterion, addDisplay, addParent, addRewards, connect, duplicate, remove, removeLink } from './ops.ts';
import { h, menu, svg, t, tr, vscode } from './ui.ts';
import { pickTrigger } from './picker.ts';

export const view = { x: 40, y: 40, k: 1 };

let canvas: HTMLElement;
let world: HTMLElement;
let edges: SVGSVGElement;
let marquee: HTMLElement;
let empty: HTMLElement;
const elements = new Map<string, HTMLElement>();
const signatures = new Map<string, string>();
let iconsAsked = new Set<string>();
let parts: Part[] = [];

type Drag =
  | { kind: 'pan'; start: Point; view: Point; moved: boolean }
  | { kind: 'move'; start: Point; from: Map<string, Point>; moved: boolean }
  | { kind: 'link'; from: string; to: Point }
  /** From the left dot of the root: a parent or a display goes there. */
  | { kind: 'linkIn'; to: Point }
  | { kind: 'marquee'; start: Point; to: Point; add: boolean; moved: boolean };
let drag: Drag | undefined;

export function buildGraph(): HTMLElement {
  edges = svg('svg', { class: 'edges' });
  const defs = svg('defs');
  for (const [name, cls] of [['arrow', 'arrowhead'], ['arrow-sel', 'arrowhead selected']]) {
    const m = svg('marker', { id: name, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
    m.append(svg('path', { d: 'M0,0 L10,5 L0,10 z', class: cls }));
    defs.append(m);
  }
  edges.append(defs);
  world = h('div', { class: 'world' }, edges);
  marquee = h('div', { class: 'marquee', hidden: true });
  empty = h('div', { class: 'empty', hidden: true });
  onBackgroundImages(refreshTabBackground);
  canvas = h('div', { class: 'canvas', tabindex: 0, 'aria-label': 'graph' }, world, marquee, empty, h('div', { class: 'hint' }, t('advancement.hint')));
  space = spaceOver(canvas, (held) => { canvas.style.cursor = held ? 'grab' : ''; });
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('dblclick', dblclick);
  canvas.addEventListener('contextmenu', contextmenu);
  // The wheel button pans here, so the browser must not scroll by it.
  canvas.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  return canvas;
}

// ---------- coordinates ----------

function toWorld(e: { clientX: number; clientY: number }): Point {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k };
}

/** The work space shows the background of the tab of the advancement, as the game does, under the grid. */
let tabPicture: string | undefined;
export function refreshTabBackground() {
  const next = tabBackgroundPicture();
  if (next === tabPicture) return;
  tabPicture = next;
  applyView();
}

function applyView() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  const minor = 20 * view.k, major = minor * 5;
  const gridSize = `${major}px ${major}px, ${major}px ${major}px, ${minor}px ${minor}px, ${minor}px ${minor}px`;
  if (tabPicture) {
    // Tiles of the texture at four times their size, darkened so that the graph stays readable; the tab is the
    // background then, without the grid.
    const tile = 64 * view.k;
    canvas.style.backgroundImage = `linear-gradient(rgba(0, 0, 0, .5), rgba(0, 0, 0, .5)), url("${tabPicture}")`;
    canvas.style.backgroundSize = `100% 100%, ${tile}px ${tile}px`;
    canvas.style.backgroundPosition = `0 0, ${view.x}px ${view.y}px`;
    canvas.classList.add('tab');
  } else {
    canvas.style.backgroundImage = '';
    canvas.style.backgroundSize = gridSize;
    canvas.style.backgroundPosition = `${view.x}px ${view.y}px`;
    canvas.classList.remove('tab');
  }
  vscode.setState({ ...((vscode.getState() as object | undefined) ?? {}), view });
}

export function zoom(factor: number, at?: Point) {
  const r = canvas.getBoundingClientRect();
  const cx = at?.x ?? r.width / 2, cy = at?.y ?? r.height / 2;
  const k = Math.min(2.5, Math.max(0.2, view.k * factor));
  view.x = cx - (cx - view.x) * (k / view.k);
  view.y = cy - (cy - view.y) * (k / view.k);
  view.k = k;
  applyView();
}

export function fit() {
  const boxes = parts.map(p => ({ p, at: store.positions.get(p.key) })).filter(b => b.at);
  const r = canvas.getBoundingClientRect();
  if (!boxes.length || !r.width) { view.x = 40; view.y = 40; view.k = 1; applyView(); return; }
  const x0 = Math.min(...boxes.map(b => b.at!.x)), y0 = Math.min(...boxes.map(b => b.at!.y));
  const x1 = Math.max(...boxes.map(b => b.at!.x + b.p.w)), y1 = Math.max(...boxes.map(b => b.at!.y + b.p.h));
  const pad = 40;
  view.k = Math.min(1.25, Math.max(0.2, Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0))));
  view.x = (r.width - (x1 - x0) * view.k) / 2 - x0 * view.k;
  view.y = (r.height - (y1 - y0) * view.k) / 2 - y0 * view.k;
  applyView();
}

export function restoreView(v: unknown) {
  if (v && typeof v === 'object' && 'k' in v) Object.assign(view, v);
  applyView();
}

// ---------- drawing ----------

const short = (id: string) => id.replace(/^minecraft:/, '');

function summary(v: Json | undefined): string {
  if (v === undefined) return '';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (isObject(v) && ('min' in v || 'max' in v) && Object.keys(v).every(k => k === 'min' || k === 'max')) return formatRange(v);
  const s = JSON.stringify(v);
  return s.length > 40 ? s.slice(0, 38) + '…' : s;
}

/** Problems of one criterion: what the game needs of it, and whether any requirement uses it. */
function criterionProblems(json: JsonObject, name: string): string[] {
  const out: string[] = [];
  const c = isObject(json.criteria) ? (json.criteria as JsonObject)[name] : undefined;
  const trigger = isObject(c) && typeof c.trigger === 'string' ? c.trigger : '';
  const def = triggerFor(store.version.version, trigger);
  if (!trigger) out.push(tr(L('advancement.noTrigger')));
  else if (!def && (trigger.startsWith('minecraft:') || !trigger.includes(':'))) out.push(tr(L('advancement.unknownTrigger')));
  // What the game would refuse in the conditions, as its definitions say.
  if (def) for (const i of validateConditions(trigger, isObject(c) ? c.conditions : undefined, store.version.version)) out.push(`${i.path.replace(/^conditions\.?/, '') || 'conditions'}: ${tr(i.message)}`);
  if (!requirementsOf(json).some(g => g.includes(name))) out.push(tr(L('advancement.notLinkedToAny')));
  return out;
}

function iconBox(icon: string | undefined, fallback: string) {
  const img = icon ? store.icons.get(icon) : undefined;
  return h('div', { class: 'icon' + (img ? '' : ' letter') }, img ? h('img', { src: img, alt: '' }) : fallback);
}

function content(part: Part, json: JsonObject): HTMLElement[] {
  const ports = (input: boolean, output: boolean) => [input ? h('div', { class: 'port in', 'data-port': 'in' }) : null, output ? h('div', { class: 'port out', 'data-port': 'out' }) : null];
  const text = (title: string, sub: string, color?: string) => h('div', { class: 'text' },
    h('div', { class: 'title', title }, color ? h('span', { class: 'swatch', style: `background:${color}` }) : null, title),
    h('div', { class: 'sub', title: sub }, sub));
  const badge = (problems: string[], error: boolean) => (problems.length ? h('div', { class: 'badge' + (error ? ' error' : ''), title: problems.join('\n') }, error ? '!' : '?') : null);
  const display = displayOf(json);
  let inner: (HTMLElement | null)[] = [];
  switch (part.kind) {
    case 'adv': {
      // The root of the file: always there, as START is in a flowchart.
      const problems = problemsOf(current()!, store.version.version, new Set(store.nodes.keys()));
      const errors = problems.filter(p => p.level === 'error');
      const title = display ? plainText(display.title) || '…' : tr(L('advancement.noDisplay'));
      inner = [
        h('div', { class: 'body center' }, iconBox(iconOf(json), 'A'), text(store.current, title, cssColor(textColor(display?.title)))),
        badge(problems.map(p => tr(p.text)), errors.length > 0), ...ports(true, true)];
      break;
    }
    case 'parent': {
      const parent = parentOf(json) ?? '';
      const known = store.nodes.has(parent);
      inner = [h('div', { class: 'body center' }, h('div', { class: 'icon letter' }, '↑'), text(parent, t('advancement.parent') + (known || parent.startsWith('minecraft:') ? '' : ' · ' + tr(L('advancement.notInThePack'))))), ...ports(false, true)];
      break;
    }
    case 'display': {
      const frame = frameOf(json);
      const bits = [t(frame), display?.hidden === true ? t('advancement.hidden') : '', display?.show_toast === false ? tr(L('advancement.noToast')) : ''].filter(Boolean);
      inner = [h('div', { class: 'body center' }, iconBox(iconOf(json), 'D'), text(plainText(display?.title) || '…', t('advancement.displayNode') + ' · ' + bits.join(' · '), cssColor(textColor(display?.title)))), ...ports(false, true)];
      break;
    }
    case 'rewards': {
      const r = isObject(json.rewards) ? json.rewards : {};
      const bits: string[] = [];
      if (typeof r.experience === 'number') bits.push(`XP ${r.experience}`);
      if (Array.isArray(r.recipes) && r.recipes.length) bits.push(`${t('advancement.recipes')} ${r.recipes.length}`);
      if (r.loot !== undefined) bits.push(t('advancement.loot'));
      if (typeof r.function === 'string') bits.push(short(r.function));
      inner = [h('div', { class: 'body center' }, h('div', { class: 'icon letter gold' }, '★'), text(t('advancement.rewardsNode'), bits.join(' · ') || '—')), ...ports(true, false)];
      break;
    }
    case 'criterion': {
      const name = part.name!;
      const c = (json.criteria as JsonObject)[name];
      const trigger = isObject(c) && typeof c.trigger === 'string' ? c.trigger : '';
      const cond = isObject(c) && isObject(c.conditions) ? c.conditions : {};
      const count = Object.keys(cond).length;
      const problems = criterionProblems(json, name);
      inner = [
        h('div', { class: 'body diamond' }, h('div', { class: 'text' },
          h('div', { class: 'title', title: name }, name),
          h('div', { class: 'sub', title: trigger + (count ? '\n' + Object.entries(cond).map(([k, v]) => `${k}: ${summary(v)}`).join('\n') : '') }, short(trigger) + (count ? ` (+${count})` : '')))),
        badge(problems, problems.some(p => !p.includes(tr(L('advancement.nothing'))))), ...ports(true, true)];
      break;
    }
    case 'group': {
      const g = requirementsOf(json)[part.index!] ?? [];
      inner = [h('div', { class: 'body diamond' }, h('div', { class: 'text' },
        h('div', { class: 'title' }, g.length > 1 ? 'OR' : tr(L('advancement.needed'))),
        h('div', { class: 'sub' }, g.length > 1 ? t('advancement.oneOfN', g.length) : short(g[0] ?? '')))), ...ports(true, true)];
      break;
    }
  }
  return [h('div', { class: 'shape' }), ...inner.filter((x): x is HTMLElement => !!x)];
}

/** The parents in the datapack are checked on the disk whenever they are others: a file deleted unseen is found. */
let verified = '';
function verifyParents() {
  const ids = packParents();
  const key = store.current + '>' + ids.join('>');
  if (key === verified) return;
  verified = key;
  if (ids.length) vscode.postMessage({ type: 'verify', ids });
}

export function renderGraph() {
  refreshTabBackground();
  verifyParents();
  const n = current();
  const json = n?.json ?? null;
  parts = json ? partsOf(json) : [];
  empty.hidden = !!json;
  // Said as the other editors say it.
  empty.classList.toggle('lost', !json && (!!n || !!store.gone));
  if (!json) empty.textContent = n ? t('advancement.notJson') : store.gone ? t('advancement.fileDeleted') : tr(L('advancement.thisAdvancementFileIs'));
  const keys = new Set(parts.map(p => p.key));
  for (const [k, el] of elements) if (!keys.has(k)) { el.remove(); elements.delete(k); signatures.delete(k); }
  const icon = json ? iconOf(json) : undefined;
  if (icon && !store.icons.has(icon) && !iconsAsked.has(icon)) { iconsAsked.add(icon); vscode.postMessage({ type: 'icons', ids: [icon] }); }
  for (const part of parts) {
    let el = elements.get(part.key);
    if (!el) { el = h('div', { 'data-key': part.key }); elements.set(part.key, el); world.append(el); }
    // Whether the parent is in the datapack: the parent and the advancement say so, and it changes with no edit.
    const parentKnown = store.nodes.has(parentOf(json!) ?? '');
    const sig = JSON.stringify([part.kind === 'criterion' ? (json!.criteria as JsonObject)[part.name!] : part.kind === 'group' ? requirementsOf(json!) : json, part.kind === 'criterion' ? requirementsOf(json!) : 0, icon ? store.icons.get(icon) ?? null : null, store.version.version, store.current, parentKnown]);
    if (signatures.get(part.key) !== sig) { el.replaceChildren(...content(part, json!)); signatures.set(part.key, sig); }
    const linkTarget = drag?.kind === 'link' && kindOf(drag.from) === 'criterion' && part.kind === 'group';
    el.className = ['node', 'kind-' + part.kind, part.kind === 'adv' ? 'frame-' + frameOf(json) : '', store.selected.has(part.key) ? 'selected' : '', linkTarget ? 'target' : ''].filter(Boolean).join(' ');
    const p = store.positions.get(part.key) ?? { x: 0, y: 0 };
    el.style.width = part.w + 'px';
    el.style.height = part.h + 'px';
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
  drawEdges(json);
}

export function curve(a: Point, b: Point) {
  const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
}
const partOf = (key: string) => parts.find(p => p.key === key);
function outOf(key: string): Point | undefined {
  const p = store.positions.get(key), part = partOf(key);
  return p && part ? { x: p.x + part.w, y: p.y + part.h / 2 } : undefined;
}
function inOf(key: string): Point | undefined {
  const p = store.positions.get(key), part = partOf(key);
  return p && part ? { x: p.x, y: p.y + part.h / 2 } : undefined;
}

function drawEdges(json: JsonObject | null) {
  for (const el of [...edges.children]) if (el.tagName !== 'defs') el.remove();
  if (!json) return;
  for (const l of linksOf(json)) {
    const a = outOf(l.from), b = inOf(l.to);
    if (!a || !b) continue;
    const d = curve(a, b);
    const key = l.from + '>' + l.to;
    const selected = store.edge === key || store.selected.has(l.from) || store.selected.has(l.to);
    const g = svg('g', { class: 'edge' + (selected ? ' selected' : ''), 'data-link': key });
    g.append(svg('path', { d, class: 'hit' }), svg('path', { d, class: 'line', 'marker-end': `url(#${selected ? 'arrow-sel' : 'arrow'})` }));
    edges.append(g);
  }
  if (drag?.kind === 'link') {
    const a = outOf(drag.from);
    if (a) edges.append(svg('path', { d: curve(a, drag.to), class: 'line temp', 'marker-end': 'url(#arrow-sel)' }));
  } else if (drag?.kind === 'linkIn') {
    const b = inOf('adv');
    if (b) edges.append(svg('path', { d: curve(drag.to, b), class: 'line temp', 'marker-end': 'url(#arrow-sel)' }));
  }
}

// ---------- pointer ----------

const keyAt = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.<HTMLElement>('.node')?.dataset.key;
function keyUnder(e: PointerEvent): string | undefined {
  for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
    const k = keyAt(el);
    if (k) return k;
  }
  return undefined;
}

let space = () => false;
function down(e: PointerEvent) {
  if (e.button === 2) return;
  canvas.focus({ preventScroll: true });
  const target = e.target as HTMLElement;
  const key = keyAt(target);
  const w = toWorld(e);
  // The wheel button moves the view, and so does Space with the left one; the left button selects, moves and links.
  if (e.button === 1 || (!e.button && space())) {
    e.preventDefault();
    drag = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, view: { x: view.x, y: view.y }, moved: false };
  } else if (e.button !== 0) {
    return;
  } else if (key && target.dataset.port === 'out') {
    drag = { kind: 'link', from: key, to: w };
  } else if (key === 'adv' && target.dataset.port === 'in') {
    drag = { kind: 'linkIn', to: w };
  } else if (key) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      if (store.selected.has(key) && !e.shiftKey) store.selected.delete(key); else store.selected.add(key);
    } else if (!store.selected.has(key)) store.selected = new Set([key]);
    store.edge = undefined;
    const from = new Map<string, Point>();
    for (const s of store.selected) { const p = store.positions.get(s); if (p) from.set(s, { ...p }); }
    drag = { kind: 'move', start: w, from, moved: false };
    notifySelection();
  } else {
    const link = (target.closest('.edge') as SVGGElement | null)?.dataset.link;
    if (link) { store.edge = link; store.selected.clear(); notifySelection(); renderGraph(); return; }
    drag = { kind: 'marquee', start: w, to: w, add: e.shiftKey || e.ctrlKey || e.metaKey, moved: false };
  }
  try { canvas.setPointerCapture(e.pointerId); } catch { /* a synthetic event */ }
  renderGraph();
}

function move(e: PointerEvent) {
  const w = toWorld(e);
  if (!drag) return;
  switch (drag.kind) {
    case 'pan': {
      const dx = e.clientX - drag.start.x, dy = e.clientY - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      view.x = drag.view.x + dx;
      view.y = drag.view.y + dy;
      canvas.classList.add('panning');
      applyView();
      return;
    }
    case 'move': {
      const dx = w.x - drag.start.x, dy = w.y - drag.start.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) * view.k < 3) return;
        drag.moved = true;
        const from = drag.from;
        mutate(() => { for (const [k, p] of from) store.positions.set(k, { ...p }); }, 'graph');
      }
      const snap = (v: number) => (e.shiftKey ? v : Math.round(v / 10) * 10);
      for (const [k, p] of drag.from) store.positions.set(k, { x: snap(p.x + dx), y: snap(p.y + dy) });
      renderGraph();
      return;
    }
    case 'link':
    case 'linkIn':
      drag.to = w;
      renderGraph();
      return;
    case 'marquee': {
      drag.to = w;
      if (!drag.moved && Math.hypot(w.x - drag.start.x, w.y - drag.start.y) * view.k < 3) return;
      drag.moved = true;
      const x0 = Math.min(drag.start.x, w.x), y0 = Math.min(drag.start.y, w.y), x1 = Math.max(drag.start.x, w.x), y1 = Math.max(drag.start.y, w.y);
      Object.assign(marquee.style, { left: x0 * view.k + view.x + 'px', top: y0 * view.k + view.y + 'px', width: (x1 - x0) * view.k + 'px', height: (y1 - y0) * view.k + 'px' });
      marquee.hidden = false;
      return;
    }
  }
}

function up(e: PointerEvent) {
  try { if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch { /* a synthetic event */ }
  const d = drag;
  drag = undefined;
  canvas.classList.remove('panning');
  if (!d) return;
  switch (d.kind) {
    case 'pan':
      break;
    case 'move':
      if (d.moved) savePositions();
      break;
    case 'link': {
      const target = keyUnder(e);
      if (target !== d.from) connect(d.from, target, d.to);
      break;
    }
    case 'linkIn': {
      const target = keyUnder(e);
      if (!target) {
        const json = current()?.json;
        const at = { x: d.to.x - 230, y: d.to.y - 28 };
        if (json) menu(e.clientX, e.clientY, [
          { label: '＋ ' + t('advancement.parent'), run: () => addParent(at), disabled: !!parentOf(json) },
          { label: '＋ ' + t('advancement.displayNode'), run: () => addDisplay(at), disabled: !!displayOf(json) },
        ]);
      } else if (target !== 'parent' && target !== 'display' && target !== 'adv') connect(target, 'adv', d.to);
      break;
    }
    case 'marquee': {
      marquee.hidden = true;
      // A click on empty space: nothing is selected any more.
      if (!d.moved) {
        if (!d.add && (store.selected.size || store.edge)) { store.selected.clear(); store.edge = undefined; notifySelection(); }
        break;
      }
      if (!d.add) store.selected.clear();
      const x0 = Math.min(d.start.x, d.to.x), y0 = Math.min(d.start.y, d.to.y), x1 = Math.max(d.start.x, d.to.x), y1 = Math.max(d.start.y, d.to.y);
      for (const p of parts) {
        const at = store.positions.get(p.key);
        if (at && at.x < x1 && at.x + p.w > x0 && at.y < y1 && at.y + p.h > y0) store.selected.add(p.key);
      }
      store.edge = undefined;
      notifySelection();
      break;
    }
  }
  renderGraph();
}

function wheel(e: WheelEvent) {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  if (!e.ctrlKey && Math.abs(e.deltaX) > 0 && e.deltaMode === 0 && Math.abs(e.deltaY) < 50) {
    view.x -= e.deltaX;
    view.y -= e.deltaY;
    applyView();
    return;
  }
  zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), { x: e.clientX - r.left, y: e.clientY - r.top });
}

/** What is under the pointer: the canvas holds the pointer while a button is down, so events after a click name the canvas, not the node. */
function under(e: MouseEvent): { key?: string; link?: string } {
  for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
    const key = keyAt(el);
    if (key) return { key };
    const link = (el as Element).closest?.<SVGGElement>('.edge')?.dataset.link;
    if (link) return { link };
    if (el === canvas) break;
  }
  return {};
}

function dblclick(e: MouseEvent) {
  const { key, link } = under(e);
  if (key) { store.selected = new Set([key]); store.edge = undefined; renderGraph(); focusField(key); return; }
  if (link) return;
  const w = toWorld(e);
  addCriterion('minecraft:impossible', { x: w.x - 110, y: w.y - 50 });
  const made = [...store.selected][0];
  if (made) focusField(made, true);
}

function contextmenu(e: MouseEvent) {
  e.preventDefault();
  const { key, link } = under(e);
  const json = current()?.json;
  if (!json) return;
  if (key) {
    if (!store.selected.has(key)) { store.selected = new Set([key]); store.edge = undefined; notifySelection(); renderGraph(); }
    const kind = kindOf(key);
    menu(e.clientX, e.clientY, [
      { label: tr(L('advancement.editMenu')), run: () => focusField(key) },
      { label: t('advancement.duplicate'), run: duplicate, disabled: kind !== 'criterion' },
      ...(kind === 'parent' ? [{ label: tr(L('advancement.editTheParent')), run: () => { const p = parentOf(json); if (p) vscode.postMessage({ type: 'openAdvancement', id: p }); }, disabled: !parentOf(json) }] : []),
      { label: t('advancement.openInEditor'), run: () => vscode.postMessage({ type: 'open', id: store.current }) },
      '-',
      { label: t('advancement.delete'), run: remove, danger: true, disabled: kind === 'adv' },
    ]);
  } else if (link) {
    menu(e.clientX, e.clientY, [{ label: tr(L('advancement.cutTheLink')), run: () => removeLink(link), danger: true }]);
  } else {
    const w = toWorld(e);
    const at = { x: w.x - 110, y: w.y - 50 };
    const x = e.clientX, y = e.clientY;
    menu(x, y, [
      { label: '＋ ' + t('advancement.parent'), run: () => addParent({ x: w.x - 115, y: w.y - 26 }), disabled: !!parentOf(json) },
      { label: '＋ ' + t('advancement.displayNode'), run: () => addDisplay({ x: w.x - 120, y: w.y - 30 }), disabled: !!displayOf(json) },
      { label: '＋ ' + t('advancement.addCriterion') + '…', run: () => pickTrigger(x, y, trigger => addCriterion(trigger, at)) },
      { label: '＋ ' + t('advancement.rewardsNode'), run: () => addRewards({ x: w.x - 110, y: w.y - 30 }), disabled: isObject(json.rewards) },
      '-',
      { label: t('advancement.layout'), run: () => document.dispatchEvent(new CustomEvent('relayout')) },
      { label: t('advancement.fitTip'), run: () => fit() },
    ]);
  }
}

// ---------- hooks for the rest of the page ----------

let selectionListener: () => void = () => {};
export const onSelection = (f: () => void) => { selectionListener = f; };
function notifySelection() { selectionListener(); }

let focusListener: (key: string, made: boolean) => void = () => {};
/** Double-clicking a node opens its editor; `made` when the node was made for it. */
export const onFocusField = (f: (key: string, made: boolean) => void) => { focusListener = f; };
const focusField = (key: string, made = false) => focusListener(key, made);

let positionsTimer: ReturnType<typeof setTimeout> | undefined;
export function savePositions() {
  clearTimeout(positionsTimer);
  positionsTimer = setTimeout(() => vscode.postMessage({ type: 'positions', positions: savedPositions(store.nodes.get(store.current)?.json ?? undefined) }), 300);
}

export function resetIcons() { iconsAsked = new Set(); }
