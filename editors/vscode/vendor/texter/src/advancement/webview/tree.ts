/**
 * The advancements of the datapack as the tabs of the game show them: a tree for each root on its background, with
 * the icon of each advancement in its frame. They can be dragged anywhere, and stay there for the datapack. A double
 * click opens one in its editor; the dot at its right, dragged onto empty space, makes a child of it there.
 */
import { cssColor, displayOf, frameOf, iconOf, isObject, parentOf, plainText, textColor, ID_PATTERN, type Json, type Point } from '../core/model.ts';
import { childId, treesOf, withChildren, type Tree, type TreeNode } from '../core/tree.ts';
import type { ToPage } from '../core/protocol.ts';
import { canvas as newCanvas, show, SIZE } from '../../item/webview/look.ts';
import { backgroundImage, onBackgroundImages } from './backgroundPicker.ts';
import { curve } from './graph.ts';
import { store } from './store.ts';
import { backgroundOf } from './tabBackground.ts';
import { ask, h, menu, svg, t, toast, vscode } from './ui.ts';

/** A frame of the game has 26 pixels, here two for each. They are further apart than there, for the arrows. */
const BOX = 52, X = 104, Y = 62, PAD = 26, LABEL = 24, GAP = 26;

let dom: HTMLElement, world: HTMLElement, lead: SVGSVGElement, tip: HTMLElement, none: HTMLElement;
const view = { x: 0, y: 0, k: 1 };
let bounds = { x: 0, y: 0, w: 0, h: 0 };
let fitted = false;
/** Where each advancement is, in the world. */
let places = new Map<string, Point>();
/** Where the user put them; undefined while they are placed as the game does. */
let own: Map<string, Point> | undefined;
/** What was before each change of the places. */
const before: (Map<string, Point> | undefined)[] = [];
/** What was undone. */
const after: (Map<string, Point> | undefined)[] = [];
let selected = '';
let openIt: (id: string) => void = () => {};

type Drag = { kind: 'pan'; x: number; y: number; moved: boolean } | { kind: 'child'; parent: string; to: Point }
  /** Advancements are moved: one, with all under it, or a whole tree. */
  | { kind: 'move'; ids: string[]; from: Point; start: Map<string, Point>; was: Map<string, Point> | undefined; moved: boolean };
let drag: Drag | undefined;

/** `open`: a double click on an advancement of the datapack. */
export function buildTree(open: (id: string) => void): HTMLElement {
  openIt = open;
  lead = svg('svg', { class: 'edges treelead' });
  world = h('div', { class: 'world' });
  tip = h('div', { class: 'treetip', hidden: true });
  none = h('div', { class: 'empty', hidden: true }, t('advancement.treeEmpty'));
  dom = h('div', { class: 'canvas treeview', tabindex: 0, 'aria-label': t('advancement.tree') }, world, none, tip, h('div', { class: 'hint' }, t('advancement.treeHint')));
  dom.addEventListener('pointerdown', down);
  dom.addEventListener('pointermove', move);
  dom.addEventListener('pointerup', up);
  dom.addEventListener('pointercancel', () => { if (drag?.kind === 'move') { own = drag.was; soon(); } drag = undefined; lead.replaceChildren(); });
  dom.addEventListener('pointerleave', () => { tip.hidden = true; });
  dom.addEventListener('wheel', e => {
    e.preventDefault();
    const r = dom.getBoundingClientRect();
    zoomTree(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), { x: e.clientX - r.left, y: e.clientY - r.top });
  }, { passive: false });
  dom.addEventListener('dblclick', e => { const n = nodeAt(e); if (n && !dotAt(e)) open_(n); });
  dom.addEventListener('contextmenu', context);
  dom.addEventListener('keydown', e => {
    const n = (e.target as HTMLElement).closest<HTMLElement>('.treenode');
    if (e.key === 'Enter' && n) { e.preventDefault(); open_(n.dataset.id!); }
  });
  dom.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
  onBackgroundImages(() => { if (dom.isConnected && !dom.hidden) renderTree(); });
  fitted = false;
  return dom;
}

// ---------- the view ----------

function applyView() { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; }
export function zoomTree(factor: number, at?: Point) {
  const r = dom.getBoundingClientRect(), cx = at?.x ?? r.width / 2, cy = at?.y ?? r.height / 2;
  const k = Math.min(3, Math.max(0.1, view.k * factor));
  view.x = cx - (cx - view.x) * (k / view.k);
  view.y = cy - (cy - view.y) * (k / view.k);
  view.k = k;
  applyView();
}
export function fitTree() {
  const r = dom.getBoundingClientRect();
  if (!r.width || !bounds.w) return;
  view.k = Math.min(1.5, Math.max(0.1, Math.min((r.width - 40) / bounds.w, (r.height - 40) / bounds.h)));
  view.x = Math.max(20, (r.width - bounds.w * view.k) / 2) - bounds.x * view.k;
  view.y = Math.max(20, (r.height - bounds.h * view.k) / 2) - bounds.y * view.k;
  fitted = true;
  applyView();
}
/** Chooses one, and moves to it when it is out of sight. */
export function selectInTree(id: string) {
  selected = id;
  renderTree();
  const p = places.get(id), r = dom.getBoundingClientRect();
  if (!p || !r.width) return;
  const x = view.x + p.x * view.k, y = view.y + p.y * view.k, b = BOX * view.k;
  if (x < 0 || y < 0 || x + b > r.width || y + b > r.height) { view.x = r.width / 2 - (p.x + BOX / 2) * view.k; view.y = r.height / 2 - (p.y + BOX / 2) * view.k; applyView(); }
}

// ---------- icons ----------

/** Pictures of icons by their JSON; null where there is none. */
const icons = new Map<string, string | null>();
const asked = new Set<string>();
let waiting: Record<string, { id: string; components: unknown }> = {};
let timer: ReturnType<typeof setTimeout> | undefined;

/** The picture of an icon as the inventory shows it, asked for if it is not there yet. */
function iconPicture(icon: Json | undefined, id: string): string | null | undefined {
  const key = JSON.stringify(icon);
  if (!asked.has(key)) {
    asked.add(key);
    waiting[key] = { id, components: isObject(icon) && isObject(icon.components) ? icon.components : {} };
    clearTimeout(timer);
    timer = setTimeout(() => { vscode.postMessage({ type: 'treeIcons', icons: waiting }); waiting = {}; }, 20);
  }
  return icons.get(key);
}
export async function receiveTreeIcons(m: Extract<ToPage, { type: 'treeIcons' }>) {
  await Promise.all(Object.entries(m.looks).map(async ([key, look]) => {
    if (!look) { icons.set(key, null); return; }
    const c = newCanvas(SIZE, SIZE);
    await show(c, look, m.textures);
    icons.set(key, c.toDataURL());
  }));
  if (!dom.hidden) renderTree();
}
/** Another version, or other files of the game. */
export function forgetTreeIcons() { icons.clear(); asked.clear(); }

// ---------- drawing ----------

const parentsNow = () => new Map([...store.nodes].map(([id, n]) => [id, parentOf(n.json)]));

/** Each tree under the one before it, as the game places its advancements. */
function automatic(trees: Tree[]): Map<string, Point> {
  const out = new Map<string, Point>();
  let top = LABEL + PAD;
  for (const tree of trees) {
    for (const n of tree.nodes) out.set(n.id, { x: PAD + n.x * X, y: top + n.y * Y });
    top += (tree.rows - 1) * Y + BOX + PAD * 2 + GAP + LABEL;
  }
  return out;
}
/** Where all are now: where the user put them, and those that are new beside their parent, or under everything. */
function placed(trees: Tree[]): Map<string, Point> {
  if (!own) return automatic(trees);
  const out = new Map<string, Point>(), taken = () => [...out.values()];
  for (const n of trees.flatMap(x => x.nodes)) { const p = own.get(n.id); if (p) out.set(n.id, p); }
  for (const tree of trees) {
    // Parents before their children.
    for (const n of [...tree.nodes].sort((a, b) => a.x - b.x || a.y - b.y)) {
      if (out.has(n.id)) continue;
      const parent = n.parent === undefined ? undefined : out.get(n.parent);
      const p = parent ? { x: parent.x + X, y: parent.y } : { x: PAD, y: Math.max(LABEL + PAD, ...taken().map(q => q.y + BOX + PAD * 2 + GAP + LABEL)) };
      while (taken().some(q => Math.abs(q.x - p.x) < BOX && Math.abs(q.y - p.y) < BOX)) if (parent) p.y += Y; else p.x += X;
      out.set(n.id, p);
    }
  }
  return out;
}
/** The places the user chose, from the extension; also when they were changed in another window. */
export function setTreePlaces(p: Record<string, Point> | null) {
  own = p ? new Map(Object.entries(p)) : undefined;
  if (dom && !dom.hidden && !drag) renderTree();
}
/** Keeps a change of the places. `was`: what they were, to go back to. */
function keep(was: Map<string, Point> | undefined) {
  before.push(was);
  after.length = 0;
  if (before.length > 100) before.shift();
  tell();
}
const tell = () => vscode.postMessage({ type: 'treePlaces', places: own ? Object.fromEntries(own) : null });
function travel(from: (Map<string, Point> | undefined)[], to: (Map<string, Point> | undefined)[]) {
  if (!from.length || drag) return;
  to.push(own);
  own = from.pop();
  tell();
  renderTree();
}
export const undoTree = () => travel(before, after), redoTree = () => travel(after, before);
/** As the game places them again. */
export function arrangeTree() {
  if (own) { const was = own; own = undefined; keep(was); }
  renderTree();
  fitTree();
}

export function renderTree() {
  const trees = treesOf(parentsNow());
  const focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.treenode')?.dataset.id;
  places = placed(trees);
  const areas: HTMLElement[] = [], nodes: HTMLElement[] = [], lines = svg('svg', { class: 'edges treelines' });
  // Of its own: those of the parts are hidden with them.
  const head = svg('marker', { id: 'treearrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' });
  head.append(svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arrowhead' }));
  lines.append(head);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const tree of trees) {
    const at = tree.nodes.map(n => places.get(n.id)!);
    const x = Math.min(...at.map(p => p.x)) - PAD, y = Math.min(...at.map(p => p.y)) - PAD;
    const w = Math.max(280, Math.max(...at.map(p => p.x)) + BOX + PAD - x), height = Math.max(...at.map(p => p.y)) + BOX + PAD - y;
    const value = tree.root === undefined ? undefined : backgroundOf(tree.root);
    const picture = value ? backgroundImage(value) : undefined;
    const root = tree.root === undefined ? undefined : store.nodes.get(tree.root);
    const name = root ? plainText(displayOf(root.json)?.title) : '';
    const key = tree.root ?? tree.nodes[0].id;
    // Those linked to no other have no tab.
    const area = h('div', { class: 'treearea' + (tree.root === undefined ? ' alone' : '') });
    const label = h('div', { class: 'treelabel', 'data-tree': key, title: t('advancement.treeMoveAll') }, tree.root === undefined ? t('advancement.treeAlone') : name || tree.root, tree.root !== undefined && name ? h('span', { class: 'sub' }, tree.root) : undefined);
    Object.assign(area.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: height + 'px' });
    Object.assign(label.style, { left: x + 'px', top: y - LABEL + 'px' });
    if (picture && !picture.animated) { area.style.backgroundImage = `url("${picture.uri}")`; area.classList.add('tab'); }
    areas.push(area, label);
    for (const n of tree.nodes) {
      const b = places.get(n.id)!, a = n.parent === undefined ? undefined : places.get(n.parent), c = BOX / 2;
      if (a) lines.append(svg('path', { d: curve({ x: a.x + BOX - 4, y: a.y + c }, { x: b.x + 2, y: b.y + c }), 'marker-end': 'url(#treearrow)' }));
      nodes.push(box(n, b));
    }
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y - LABEL), Math.max(x1, x + w), Math.max(y1, y + height)];
  }
  bounds = trees.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
  none.hidden = trees.length > 0;
  world.replaceChildren(...areas, lines, ...nodes, lead);
  if (focus) world.querySelector<HTMLElement>(`.treenode[data-id="${CSS.escape(focus)}"]`)?.focus();
  if (!fitted) fitTree(); else applyView();
}

function box(n: TreeNode, at: Point): HTMLElement {
  const json = store.nodes.get(n.id)?.json ?? null, display = displayOf(json);
  const broken = !n.ghost && !json;
  const id = iconOf(json);
  const picture = id ? iconPicture(display?.icon, id) : undefined;
  const letter = n.ghost ? '?' : broken ? '!' : display ? (id ?? '').replace(/^.*[:/]/, '').charAt(0).toUpperCase() : '{ }';
  const frame = frameOf(json);
  const sprite = display ? backgroundImage(`minecraft:gui/sprites/advancements/${frame}_frame_obtained`) : undefined;
  const el = h('div', {
    class: ['treenode', 'frame-' + frame, display ? '' : 'plain', n.ghost ? 'ghost' : '', broken || n.loop ? 'bad' : '', n.id === store.current ? 'current' : '', n.id === selected ? 'selected' : ''].filter(Boolean).join(' '),
    tabindex: 0, role: 'button', 'data-id': n.id, 'aria-label': `${plainText(display?.title)} ${n.id}`.trim(),
  }, picture ? h('img', { src: picture, alt: '', draggable: 'false' }) : h('span', { class: 'letter' }, picture === undefined && id && !n.ghost ? '' : letter),
  h('span', { class: 'treedot', title: t('advancement.treeDot') }));
  el.style.left = at.x + 'px';
  el.style.top = at.y + 'px';
  if (sprite) { el.style.backgroundImage = `url("${sprite.uri}")`; el.classList.add('sprite'); }
  return el;
}

function tooltip(id: string, e: PointerEvent) {
  const n = store.nodes.get(id), display = displayOf(n?.json ?? null), title = plainText(display?.title), about = plainText(display?.description);
  const head = h('div', { class: 'title' }, title || id);
  const color = cssColor(textColor(display?.title));
  if (color) head.style.color = color;
  const parent = parentOf(n?.json ?? null);
  const loop = parent !== undefined && treesOf(new Map([...store.nodes].map(([k, x]) => [k, parentOf(x.json)]))).some(x => x.nodes.some(y => y.id === id && y.loop));
  const note = !n ? t('advancement.treeGhost') : !n.json ? t('advancement.notJson') : loop ? t('advancement.treeLoop') : !display ? t('advancement.treeHidden') : '';
  tip.replaceChildren(head, ...(about ? [h('div', { class: 'about' }, about)] : []), ...(title ? [h('div', { class: 'id' }, id)] : []), ...(note ? [h('div', { class: 'note' }, note)] : []));
  tip.hidden = false;
  const r = dom.getBoundingClientRect(), b = tip.getBoundingClientRect();
  tip.style.left = Math.max(4, Math.min(e.clientX - r.left + 14, r.width - b.width - 6)) + 'px';
  tip.style.top = Math.max(4, Math.min(e.clientY - r.top + 14, r.height - b.height - 6)) + 'px';
}

// ---------- the mouse ----------

const elementAt = (e: MouseEvent, cls: string) => document.elementsFromPoint(e.clientX, e.clientY).find(x => dom.contains(x) && x.classList.contains(cls)) as HTMLElement | undefined;
const nodeAt = (e: MouseEvent) => (elementAt(e, 'treenode') ?? elementAt(e, 'treedot')?.closest<HTMLElement>('.treenode') ?? undefined)?.dataset.id;
const dotAt = (e: MouseEvent) => elementAt(e, 'treedot');
const toWorld = (e: MouseEvent): Point => { const r = dom.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; };

function down(e: PointerEvent) {
  if (e.button !== 0 && e.button !== 1) return;
  const dot = e.button === 0 ? dotAt(e) : undefined, id = nodeAt(e);
  tip.hidden = true;
  const tree = e.button === 0 && id === undefined ? elementAt(e, 'treelabel')?.dataset.tree : undefined;
  if (dot && id) drag = { kind: 'child', parent: id, to: toWorld(e) };
  else if (e.button === 0 && (id ?? tree) !== undefined) {
    if (id !== undefined && id !== selected) mark(id);
    const ids = tree !== undefined ? treesOf(parentsNow()).find(x => x.nodes.some(n => n.id === tree))?.nodes.map(n => n.id) ?? [] : e.shiftKey ? withChildren(id!, parentsNow()) : [id!];
    drag = { kind: 'move', ids, from: toWorld(e), start: new Map(places), was: own, moved: false };
  } else drag = { kind: 'pan', x: e.clientX, y: e.clientY, moved: false };
  dom.setPointerCapture(e.pointerId);
}
/** Without drawing anew: a double click has to find the same element. */
function mark(id: string) {
  selected = id;
  for (const el of world.querySelectorAll<HTMLElement>('.treenode')) el.classList.toggle('selected', el.dataset.id === id);
}
function move(e: PointerEvent) {
  if (drag?.kind === 'pan') {
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    view.x += e.clientX - drag.x;
    view.y += e.clientY - drag.y;
    drag = { kind: 'pan', x: e.clientX, y: e.clientY, moved: true };
    dom.classList.add('panning');
    applyView();
    return;
  }
  if (drag?.kind === 'move') {
    const to = toWorld(e), dx = Math.round(to.x - drag.from.x), dy = Math.round(to.y - drag.from.y);
    if (!drag.moved && Math.hypot(dx, dy) * view.k < 4) return;
    drag.moved = true;
    // From the first move on, all others stay where they are.
    own = new Map([...(drag.was ?? []), ...drag.start]);
    for (const id of drag.ids) { const p = drag.start.get(id)!; own.set(id, { x: p.x + dx, y: p.y + dy }); }
    soon();
    return;
  }
  if (drag?.kind === 'child') { drag.to = toWorld(e); drawLead(); return; }
  const id = nodeAt(e);
  if (id === undefined) tip.hidden = true; else tooltip(id, e);
}
let drawing = false;
function soon() {
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(() => { drawing = false; renderTree(); });
}
/** The line to where the child will be, with its place at the end. */
function drawLead() {
  if (drag?.kind !== 'child') { lead.replaceChildren(); return; }
  const p = places.get(drag.parent);
  if (!p) return;
  const a = { x: p.x + BOX - 4, y: p.y + BOX / 2 }, b = drag.to;
  lead.replaceChildren(svg('path', { class: 'line temp', d: curve(a, b) }), svg('rect', { class: 'treenew', x: b.x, y: b.y - BOX / 2, width: BOX, height: BOX }));
}
function up(e: PointerEvent) {
  const was = drag;
  drag = undefined;
  dom.classList.remove('panning');
  lead.replaceChildren();
  // Let go of on an advancement, nothing is made.
  if (was?.kind === 'move' && was.moved) { keep(was.was); renderTree(); return; }
  if (was?.kind !== 'child' || nodeAt(e) !== undefined) return;
  void child(was.parent, { x: Math.round(was.to.x), y: Math.round(was.to.y - BOX / 2) });
}
/** Asks for the ID of a child, and has its file made. `at`: where it was let go of. */
async function child(parent: string, at?: Point) {
  const taken = (id: string) => store.nodes.has(id);
  const space = [...store.nodes.keys()].map(id => id.split(':')[0]).find(ns => ns !== 'minecraft') ?? 'example';
  const id = await ask(t('advancement.treeChildOf', parent), childId(parent, taken, space), v => (!ID_PATTERN.test(v) ? t('advancement.idAllowed') : taken(v) ? t('advancement.idTaken') : undefined));
  if (!id) return;
  if (at) { const was = own; own = new Map([...(own ?? []), ...places, [id, at]]); keep(was); }
  vscode.postMessage({ type: 'makeChild', parent, id });
}

function open_(id: string) {
  if (!store.nodes.has(id)) { toast(t('advancement.treeGhost')); return; }
  openIt(id);
}
function context(e: MouseEvent) {
  e.preventDefault();
  const id = nodeAt(e);
  if (id === undefined) return;
  mark(id);
  const here = store.nodes.has(id);
  menu(e.clientX, e.clientY, [
    { label: t('advancement.lens'), run: () => open_(id), disabled: !here },
    { label: t('advancement.treeAddChild'), run: () => void child(id) },
    '-',
    { label: t('advancement.treeOpenJson'), run: () => vscode.postMessage({ type: 'open', id }), disabled: !here },
  ]);
}
