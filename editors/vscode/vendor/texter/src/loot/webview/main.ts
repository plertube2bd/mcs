/**
 * The page of LootER: the pools with their entries at the left, the properties of the chosen one beside them, and at the
 * right how likely each entry of the pool is, with sliders for the weights, and a simulation of the table.
 */
import { isDelete } from '../../item/webview/keys.ts';
import { setTexts, tr } from '../../item/core/i18n.ts';
import { full, GameData, setNamespacedIds, short, type RawData } from '../../item/core/data.ts';
import { Engine, type Issue } from '../../item/core/engine.ts';
import type { Look } from '../../item/core/look.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h, refocus, rich } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { nameTag, form, type FormHost } from '../../item/webview/form.ts';
import { canvas, show, SIZE } from '../../item/webview/look.ts';
import * as M from '../../modifier/core.ts';
import * as P from '../../predicate/core.ts';
import { compareVersions } from '../../text/versions.ts';
import * as L from '../core.ts';
import type { FileState, Read, ToExtension, ToPage } from '../protocol.ts';
import * as R from '../roll.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

let raw: RawData;
let uri = '';
let file: FileState;
let engine: Engine | undefined;
/** The table of the page; null while there is none. It differs from the file while there are unsaved changes. */
let draft: Val | null = null;
let baseline: Val | null = null;
let conflict = false;
let saving = false;
let savedDraft = '';
let showIssues = false;
let undoStack: (Val | null)[] = [];
let redoStack: (Val | null)[] = [];
/** The pool or entry whose properties are shown; [] is the table. */
let chosen: Path = ['pools', 0];
/** Pools that are folded, by their number. */
const folded = new Set<number>();
/** Numbers written as a formula, by their paths, though they could be a range. */
const formulas = new Set<string>();
/** What the project names (its files), for the forms to suggest. */
let names: Record<string, string[]> = {};

const app = document.getElementById('app')!;
const json = (v: unknown) => JSON.stringify(v ?? null);
const id = (p: Path) => JSON.stringify(p);
const dirty = () => json(draft) !== json(baseline);
const value = () => draft ?? undefined;
const at = (p: Path) => get(value(), p);

function getEngine(): Engine {
  const known = raw.registries.versions.map((v) => v.id);
  const v = known.filter((x) => compareVersions(x, file.version) <= 0).at(-1) ?? known[0];
  if (engine?.data.version !== v) engine = new Engine(new GameData(raw, v));
  engine.data.workspace = names;
  return engine;
}

/** A text built from an ID, or what stands in for it. */
function named(prefix: string, key: string, or: string): string {
  const name = tr(prefix + key);
  return name === prefix + key ? or : name;
}
const typeName = (type: string | undefined) => (type ? named('loot.type.', type, type) : tr('loot.unknown'));
const number = (n: number, digits = 0) => n.toLocaleString(document.documentElement.lang, { maximumFractionDigits: digits });
const percent = (n: number) => (n * 100).toLocaleString(document.documentElement.lang, { minimumFractionDigits: n && n < 0.001 ? 3 : 1, maximumFractionDigits: n && n < 0.001 ? 3 : 1 }) + '%';

// ---- pictures, tags and other tables ------------------------------------------------------------------------

interface Picture { uri?: string; name?: string }
const pictures = new Map<string, Picture>();
const tags: Record<string, string[] | undefined> = {};
const tables: Record<string, Val | null | undefined> = {};
/** What was asked for already. */
let asked = new Set<string>();
let wanted: { items: Record<string, { id: string; components: Obj }>; tags: string[]; tables: string[] } = { items: {}, tags: [], tables: [] };
let timer: ReturnType<typeof setTimeout> | undefined;

function want(kind: 'items' | 'tags' | 'tables', key: string, item?: { id: string; components: Obj }) {
  if (asked.has(kind + key)) return;
  asked.add(kind + key);
  if (kind === 'items') wanted.items[key] = item!; else wanted[kind].push(key);
  clearTimeout(timer);
  timer = setTimeout(() => { send({ type: 'read', version: getEngine().data.version, ...wanted }); wanted = { items: {}, tags: [], tables: [] }; }, 30);
}
function picture(item: string, components: Obj = {}): Picture {
  const key = JSON.stringify([item, components]);
  if (/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item)) want('items', key, { id: item, components });
  return pictures.get(key) ?? {};
}
async function received(data: Read) {
  if (data.version !== getEngine().data.version) return;
  Object.assign(tags, data.tags);
  Object.assign(tables, data.tables);
  await Promise.all(Object.entries(data.looks).map(async ([key, look]: [string, Look | null]) => {
    const out: Picture = { name: look?.name.map((s) => s.text).join('') || undefined };
    if (look?.draws.length) { const c = canvas(SIZE, SIZE); await show(c, { ...look, glint: false }, data.textures); out.uri = c.toDataURL(); }
    pictures.set(key, out);
  }));
  needs();
  renderPools();
  renderChances();
  renderSimulator();
  renderResult();
}
/** Asks for the tables and tags the table names, also in those tables. */
function needs(): R.Needs {
  const n = R.needsOf(value(), tables);
  for (const x of n.tables.slice(0, 300)) want('tables', x);
  for (const x of n.tags) want('tags', x);
  return n;
}
/** Other files may have changed while the window was away. */
window.addEventListener('focus', () => {
  if (!file) return;
  asked = new Set([...asked].filter((k) => k.startsWith('items')));
  needs();
});

/** iron_ingot as the game names it, or as words. */
function itemName(item: string, components: Obj = {}): string {
  const name = picture(item, components).name, plain = short(item);
  return name && name !== plain ? name : plain.replace(/^.*[:/]/, '').replace(/_/g, ' ').replace(/(^| )\p{L}/gu, (c) => c.toUpperCase());
}
const SIGNS: Record<string, string> = { tag: '#', loot_table: '▤', empty: '∅', alternatives: '?', group: '&', sequence: '→', dynamic: '◫', slots: '▦' };
const icon = (p: Picture | undefined, sign: string) => (p?.uri ? h('img', { class: 'pic', src: p.uri, alt: '', draggable: false }) : h('span', { class: 'pic sign', 'aria-hidden': 'true' }, sign));
/** The name and picture of an entry. */
function face(entry: Val | undefined): { name: string; icon: HTMLElement } {
  const type = L.typeOf(entry), v = isObj(entry) ? entry : {};
  if (type === 'item' && typeof v.name === 'string' && v.name) {
    const item = full(v.name), c = L.componentsOf(getEngine(), v);
    return { name: itemName(item, c), icon: icon(picture(item, c), itemName(item).charAt(0)) };
  }
  if (type === 'tag') {
    const name = v.items ?? (typeof v.name === 'string' ? '#' + v.name.replace(/^#/, '') : undefined), one = Array.isArray(name) ? name[0] : name;
    if (typeof one === 'string') {
      const item = one.startsWith('#') ? tags[full(one.slice(1))]?.[0] : full(one);
      return { name: Array.isArray(name) ? name.map((x) => short(String(x))).join(', ') : one.replace('#minecraft:', '#'), icon: icon(item ? picture(item) : undefined, SIGNS.tag) };
    }
  }
  const table = v.value ?? v.name;
  if (type === 'loot_table') return { name: typeof table === 'string' ? table.replace(/^(#?)minecraft:/, '$1') : tr('loot.inline'), icon: icon(undefined, SIGNS.loot_table) };
  return { name: typeName(type), icon: icon(undefined, SIGNS[type ?? ''] ?? '!') };
}

// ---- in words ---------------------------------------------------------------------------------------------

function numberText(v: Val | undefined): string {
  const r = L.rangeOf(v);
  if (r) return r.min === r.max ? number(r.min, 3) : `${number(r.min, 3)}–${number(r.max, 3)}`;
  if (typeof v === 'string') return v;
  if (isObj(v) && typeof v.type === 'string') return short(v.type) === 'binomial' && num(v.n) !== undefined && num(v.p) !== undefined ? `0–${num(v.n)} (${percent(num(v.p)!)})` : short(v.type);
  return '?';
}
function conditionText(v: Val | undefined): { name: string; about: string } {
  if (typeof v === 'string') return { name: v, about: '' };
  const type = P.typeOf(v), name = type ? named('predicate.type.', type, type) : tr('loot.unknown');
  if (type === 'random_chance' && isObj(v)) return { name, about: num(v.chance) === undefined ? numberText(v.chance) : percent(num(v.chance)!) };
  const inner = P.childrenOf(v).map((p) => { const x = conditionText(get(v, p)); return x.name + (x.about ? ` (${x.about})` : ''); });
  return { name, about: inner.length ? inner.join(', ') : P.summary(v) };
}
const words = (v: Val | undefined): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(words).join('') : isObj(v) ? words(v.text ?? v.translate) + words(v.extra) : '');
function functionText(v: Val | undefined): { name: string; about: string } {
  if (typeof v === 'string') return { name: tr('modifier.another'), about: v };
  const type = M.typeOf(v), name = type ? named('modifier.type.', type, type) : tr('modifier.unknown');
  if (!isObj(v)) return { name, about: '' };
  const { type: _t, function: _f, condition, conditions, ...rest } = v;
  let about = type === 'set_count' ? (v.add === true ? '+' : '') + numberText(v.count) : type === 'set_name' ? words(v.name) : type === 'set_lore' ? words(v.lore)
    : type === 'set_components' && isObj(v.components) ? Object.keys(v.components).map(short).join(', ') : P.summary(rest);
  const when = condition ?? conditions;
  if (when !== undefined) about += (about ? ' · ' : '') + tr('loot.sometimes');
  return { name, about };
}

// ---- editing ---------------------------------------------------------------------------------------------

function step() {
  showProblem(undefined);
  if (!goesOn()) undoStack.push(clone(draft));
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
}
/** The table changed: all is drawn again. */
function apply(next: Val | null, choose = chosen) {
  const same = json(next) === json(draft);
  if (!same) { step(); draft = next; }
  chosen = choose;
  if (!same) report();
  render();
}
function report() {
  const d = dirty();
  send({ type: 'dirty', dirty: d, json: d ? draft : undefined });
  vscode.setState({ uri, pending: d ? draft : undefined, base: file?.text });
}
function travel(from: (Val | null)[], to: (Val | null)[]) {
  if (file.error || !from.length) return;
  to.push(clone(draft));
  draft = from.pop()!;
  report();
  render();
}
const undo = () => travel(undoStack, redoStack);
const redo = () => travel(redoStack, undoStack);

function choose(path: Path) {
  if (id(path) === id(chosen)) return;
  chosen = path;
  if (path[0] === 'pools') folded.delete(path[1] as number);
  renderPools();
  renderProps();
  renderChances();
}
function addPool() {
  const type = L.typeFor(file.id), start: Val = isObj(draft) ? draft : type ? { type: 'minecraft:' + type } : {};
  const r = L.insert(start, ['pools'], L.newPool(getEngine()));
  apply(r.value, [...r.at, 'entries', 0]);
}
function addEntry(to: Path) {
  const r = L.insert(draft as Val, L.entriesKey(to), L.newEntry(getEngine(), 'item'));
  apply(r.value, r.at);
  props.querySelector<HTMLElement>('input.combo-input')?.focus();
}
function removePart(path: Path) {
  if (!path.length) return;
  const r = L.remove(draft as Val, path);
  // A pool or a group that has no entries left stays; the pool is shown then.
  apply(r.value, L.ownerOf(r.value, r.at));
}
function duplicatePart(path: Path) {
  const r = L.insert(draft as Val, path.slice(0, -1), clone(at(path)) as Val, (path.at(-1) as number) + 1);
  apply(r.value, r.at);
}

/** The part copied last, where the clipboard cannot be read. */
let copied = '';
/** As JSON, so that it can be put into another table or a file too. */
function copyPart() {
  copied = JSON.stringify(at(chosen), null, 2);
  void navigator.clipboard?.writeText(copied).catch(() => {});
}
async function pastePart() {
  const text = (await navigator.clipboard?.readText().catch(() => undefined)) ?? copied;
  let part: Val;
  try { part = JSON.parse(text); } catch { return; }
  const r = L.paste(getEngine(), value(), chosen, part);
  if (!r) return;
  apply(r.value, r.at);
  pools.querySelector('.entry[aria-current="true"], .pool[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}

/** A value typed that a field could not take is not in the JSON, so say so. */
function complete(): boolean {
  const bad = body.querySelector<HTMLElement>('.invalid');
  if (!bad) return true;
  showProblem(tr('enchant.invalidInputs'));
  bad.scrollIntoView({ block: 'center' });
  bad.focus();
  return false;
}
function save() {
  if (file.error || saving || !complete() || !dirty()) return;
  if (draft === null) { showProblem(tr('loot.needsPool')); return; }
  saving = true;
  savedDraft = json(draft);
  send({ type: 'save' });
  renderTop();
}
function showProblem(text: string | undefined) {
  problemBar.textContent = text ?? '';
  problemBar.hidden = !text;
}

/** Sets a value while it is typed: the field stays, what shows it elsewhere follows. */
function put(path: Path, v: Val | undefined, keep = false) {
  const next = set(value() as Val, path, v);
  if (json(next) === json(draft)) return;
  if (!keep) step();
  draft = next;
  report();
  renderTop();
  renderPools();
  check();
  renderChances();
  if (!sliding) renderSimulator();
}
const host: FormHost = {
  editTag(path, registry, id) { if (complete()) send({ type: 'editTag', path, registry, id }); },
  get engine() { return getEngine(); },
  snbt: false,
  get: at,
  set(path, v, rerender, typing) {
    put(path, v);
    if (rerender && !typing) setTimeout(renderProps);
  },
  textButtons: true,
  fresh: (ref) => (getEngine().named(ref) === M.MODIFIER ? M.build(getEngine(), [], 'modifier') : getEngine().named(ref) === L.TABLE ? { pools: [L.newPool(getEngine())] } : undefined),
  editText: (path) => open({ type: 'editText', path }),
  editProvider: (path, kind) => open({ type: 'editProvider', path, kind }),
  editPredicate: (path, root) => open({ type: 'editPredicate', path, root }),
  editPatch: (path) => open({ type: 'editComponents', path }),
  editModifier: (path, root) => open({ type: 'editModifier', path, root }),
  editLoot: (path) => open({ type: 'editLoot', path }),
};
const open = (m: ToExtension) => { if (complete()) send(m); };

// ---- the page --------------------------------------------------------------------------------------------

const top = h('header', { id: 'top' });
const issuesBox = h('div', { id: 'issues', hidden: true });
/** Why the table cannot be edited now: what is written stays, but cannot be changed until it is back. */
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const banner = h('div', { class: 'banner', hidden: true });
const typeBox = h('div', { class: 'loot-type' });
const pools = h('div', { id: 'pools' });
const props = h('section', { id: 'props' });
const chanceBox = h('section', { class: 'panel' });
const controls = h('div', { class: 'controls' });
const resultBox = h('div', { class: 'result', 'aria-live': 'polite' });
const simulator = h('section', { class: 'panel' }, controls, resultBox);
const body = h('main', { id: 'body' }, h('div', { id: 'left' }, typeBox, pools), props, h('div', { id: 'right' }, chanceBox, simulator));
const output = h('pre', { class: 'output' });
app.append(top, issuesBox, lostBar, problemBar, banner, body, h('details', { class: 'output-box' }, h('summary', {}, 'JSON'), output));

function render() {
  chosen = L.ownerOf(value(), chosen);
  renderTop();
  renderBanner();
  renderType();
  renderPools();
  renderProps();
  renderChances();
  renderSimulator();
  renderResult();
}
/** Draws a box anew; the field that had the focus gets it back. */
function redraw(box: HTMLElement, ...children: (Node | undefined)[]) {
  const a = document.activeElement as HTMLInputElement | null, key = a && box.contains(a) ? a.getAttribute('data-path') : null;
  const caret = key && 'selectionStart' in a! ? a.selectionStart : null, scroll = box.scrollTop;
  box.replaceChildren(...children.filter((x): x is Node => !!x));
  box.scrollTop = scroll;
  const n = key ? box.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(key)}"]`) : null;
  if (n) refocus(n);
  if (n && caret !== null) try { n.setSelectionRange(caret, caret); } catch { /* not a text field */ }
}

let issues: Issue[] = [];
function renderTop() {
  const versions = raw.registries.versions.map((v) => v.id).reverse();
  const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'),
    onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
  h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
  pick.value = file.choice.setting;
  const d = dirty(), lost = !!file.error;
  issues = draft === null || lost ? [] : getEngine().validate(L.tableRef(), draft).filter((i) => i.severity !== 'info');
  const errors = issues.some((i) => i.severity === 'error');
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    draft === null || lost ? '' : h('button', { type: 'button', class: `state ${!issues.length ? 'good' : errors ? 'bad' : 'warn'}`, disabled: !issues.length, 'aria-expanded': String(showIssues && issues.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, issues.length ? tr('enchant.problems', issues.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, 'Minecraft', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || lost, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || lost, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving || lost, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = draft === null ? '' : JSON.stringify(draft, null, 2);
  issuesBox.hidden = !showIssues || !issues.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...issues.slice(0, 30).map((i) => h('li', { class: 'sev-' + i.severity },
    h('button', { type: 'button', class: 'link', onclick: () => choose(L.ownerOf(value(), i.path)) }, i.path.join('.') || '/'), ' ', i.message))));
}

function renderBanner() {
  const e = getEngine();
  const other = !file.error && draft !== null && !L.isWrittenFor(e, draft);
  banner.hidden = !conflict && !other;
  banner.replaceChildren(...(conflict ? [tr('enchant.conflict')] : other ? [tr('loot.otherVersion', file.version), ' ',
    h('button', { type: 'button', class: 'secondary small', onclick: () => apply(L.rewrite(e, draft as Val)) }, tr('modifier.rewrite'))] : []));
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !file.error;
  document.body.classList.toggle('is-lost', !!file.error);
  body.inert = !!file.error;
}

/** What the table is used for, always there above the pools. */
function renderType() {
  const e = getEngine(), v = isObj(draft) && typeof draft.type === 'string' ? draft.type : '';
  const r = e.resolve(L.tableRef(), draft ?? {}), field = r.kind === 'struct' ? r.fields.find((f) => f.key === 'type') : undefined;
  const types = () => {
    const t = field && e.resolve(field.type, v || undefined);
    const all = t?.kind === 'enum' ? t.values.map((x) => full(String(x.value))) : e.data.ids('context_key_set');
    return [...new Set(all)].map((x) => ({ value: x }));
  };
  redraw(typeBox, h('label', { for: 'loot-type' }, tr('loot.type')),
    combo(v, types, { id: 'loot-type', 'data-path': id(['type']), placeholder: 'minecraft:generic', onvalue: (x: string, done: boolean) => { if (done && x !== v) apply(x ? { type: x, ...(isObj(draft) ? { ...draft, type: x } : {}) } : draft === null ? null : set(draft, ['type'], undefined)); } }));
}

// ---- the pools -------------------------------------------------------------------------------------------

const tool = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `icon ${cls}`, title, 'aria-label': title, onclick: (e: Event) => { e.stopPropagation(); onclick(); } }, text);
/** The entry or pool being dragged. */
let dragged: Path | undefined;
/** Where something dropped on `el` goes: before it, after it, or (`into`) in it. */
function droppable(el: HTMLElement, path: Path, into?: Path) {
  const clear = () => el.classList.remove('drop-before', 'drop-after', 'drop-into');
  const fits = () => dragged && (dragged.length === 2) === (path.length === 2 && !into) && !L.startsWith(path, dragged);
  el.addEventListener('dragover', (e) => {
    if (!fits()) return;
    e.preventDefault();
    e.stopPropagation();
    const r = el.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    clear();
    el.classList.add(path.length === 2 && into ? 'drop-into' : into && y > 0.3 && y < 0.7 ? 'drop-into' : y < 0.5 ? 'drop-before' : 'drop-after');
  });
  el.addEventListener('dragleave', clear);
  el.addEventListener('drop', (e) => {
    if (!fits()) return;
    e.preventDefault();
    e.stopPropagation();
    const how = ['drop-into', 'drop-after'].find((c) => el.classList.contains(c)), from = dragged!;
    clear();
    dragged = undefined;
    const list = into ? at(into) : undefined, i = path.at(-1) as number;
    const r = how === 'drop-into' ? L.move(draft as Val, from, into!, Array.isArray(list) ? list.length : 0) : L.move(draft as Val, from, path.slice(0, -1), how === 'drop-after' ? i + 1 : i);
    apply(r.value, r.at);
  });
}
function draggable(el: HTMLElement, path: Path) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => { e.stopPropagation(); dragged = path; e.dataTransfer?.setData('text/plain', id(path)); el.classList.add('dragged'); });
  el.addEventListener('dragend', () => { dragged = undefined; el.classList.remove('dragged'); });
}
/** The problems by the pool or entry they are in: looked for once, and not for each of thousands of entries. */
let marked: { of: Issue[]; in: unknown; is: Map<string, string> } | undefined;
const marks = (path: Path) => {
  if (marked?.of !== issues || marked.in !== draft) {
    marked = { of: issues, in: draft, is: new Map() };
    for (const i of issues) { const owner = id(L.ownerOf(value(), i.path)); if (i.severity === 'error' || !marked.is.has(owner)) marked.is.set(owner, i.severity === 'error' ? 'error' : 'warning'); }
  }
  const is = marked.is.get(id(path));
  return is ? ` has-${is}` : '';
};
/** What limits or changes a pool or an entry, in one line each. `counted`: how many there are is said beside its name. */
function notes(path: Path, counted = false): HTMLElement[] {
  const e = getEngine(), v = at(path);
  const join = (all: Path[], text: (v: Val | undefined) => { name: string; about: string }) => all.map((p) => { const x = text(get(v, p)); return x.name + (x.about ? ` (${x.about})` : ''); }).join(', ');
  const line = (sign: string, text: string, title: string) => (text ? [h('div', { class: 'note', title: `${title}: ${text}` }, h('span', { class: 'note-sign', 'aria-hidden': 'true' }, sign), h('span', { class: 'note-text' }, text))] : []);
  return [...line('⛛', join(L.conditionsOf(e, v), conditionText), tr('loot.conditions')), ...line('ƒ', join(L.functionsOf(e, v).filter((p) => !counted || M.typeOf(get(v, p)) !== 'set_count'), functionText), tr('modifier.functions'))];
}

function entryRow(path: Path, chance: Map<string, number>): HTMLElement {
  const v = at(path), f = face(v), group = L.isComposite(v), on = id(path) === id(chosen), p = chance.get(id(path)) ?? 0;
  const c = L.countOf(getEngine(), v), many = c && (c.min !== 1 || c.max !== 1) ? ` ×${c.min === c.max ? c.min : `${c.min}–${c.max}`}` : '';
  const row = h('div', { class: `entry${group ? ' group' : ''}${marks(path)}`, 'aria-current': String(on), 'data-entry': id(path), onclick: () => choose(path) },
    h('div', { class: 'entry-line' }, f.icon,
      h('button', { type: 'button', class: 'entry-name', title: group ? named('loot.about.', L.typeOf(v)!, '') : undefined }, f.name, many ? h('span', { class: 'many' }, many) : undefined),
      h('span', { class: 'entry-tools' }, tool('⧉', tr('component.duplicate'), () => duplicatePart(path)), tool('✕', tr('component.delete'), () => removePart(path), 'danger')),
      group ? undefined : h('span', { class: 'weight', title: tr('loot.weight') }, number(L.weightOf(v)))),
    ...notes(path, !!many),
    on && !group ? h('div', { class: 'share', title: percent(p) }, h('i', { style: `width:${p * 100}%` })) : undefined);
  draggable(row, path);
  droppable(row, path, group ? L.entriesKey(path) : undefined);
  if (!group) return row;
  return h('div', { class: 'entry-group' }, row, h('div', { class: 'children' }, ...L.entriesOf(value(), path).map((x) => entryRow(x, chance)), adder(path)));
}
function adder(path: Path): HTMLElement {
  const b = h('button', { type: 'button', class: 'add-entry', 'data-path': id([...path, '%add']), onclick: () => addEntry(path) }, '+ ' + tr('loot.addEntry'));
  droppable(b, path, L.entriesKey(path));
  return b;
}
function poolCard(path: Path): HTMLElement {
  const i = path[1] as number, v = at(path), on = id(path) === id(chosen), closed = folded.has(i);
  const chance = R.chances(v as Val, path, world(() => true));
  const head = h('div', { class: 'pool-head', onclick: () => choose(path) },
    tool(closed ? '▸' : '▾', tr(closed ? 'component.expand' : 'component.collapse'), () => { if (closed) folded.delete(i); else folded.add(i); renderPools(); }),
    h('button', { type: 'button', class: 'pool-name' }, tr('loot.pool', i + 1)),
    h('span', { class: 'entry-tools' }, tool('⧉', tr('component.duplicate'), () => duplicatePart(path)), tool('✕', tr('component.delete'), () => removePart(path), 'danger')),
    h('span', { class: 'weight' }, tr('loot.rolls', numberText(isObj(v) ? v.rolls : undefined))));
  const card = h('article', { class: `pool${marks(path)}`, 'aria-current': String(on), 'data-pool': i }, head, ...notes(path),
    ...(closed ? [] : [...L.entriesOf(value(), path).map((x) => entryRow(x, chance)), adder(path)]));
  draggable(head, path);
  droppable(card, path);
  return card;
}
function renderPools() {
  const list = L.poolsOf(value());
  const v = value(), extra = notes([]).length, table = h('button', { type: 'button', class: `table-row${marks([])}`, 'aria-current': String(!chosen.length), onclick: () => choose([]) }, h('span', { class: 'grow' }, tr('loot.table')), extra ? h('small', { class: 'hint' }, tr('loot.functionCount', L.functionsOf(getEngine(), v).length)) : undefined);
  redraw(pools, draft === null ? undefined : table, ...notes([]), h('h2', {}, tr('loot.pools')),
    ...(list.length ? list.map(poolCard) : [h('p', { class: 'hint' }, tr('loot.noPools'))]),
    h('button', { type: 'button', class: 'add-pool', 'data-path': id(['%pool']), onclick: addPool }, '+ ' + tr('loot.addPool')));
}

// ---- the properties --------------------------------------------------------------------------------------

function field(path: Path, label: string, control: HTMLElement, about = '', tools: (HTMLElement | undefined)[] = []): HTMLElement {
  return h('div', { class: 'prop', 'data-field': id(path) }, h('div', { class: 'prop-name' }, h('span', { title: about }, label), ...tools), control, h('div', { class: 'field-issues' }));
}
function numberInput(path: Path, v: number | undefined, whole: boolean, least: number, onnumber: (n: number | undefined) => void, more: Record<string, unknown> = {}): HTMLInputElement {
  const el = h('input', { type: 'text', inputMode: 'decimal', class: 'number', value: v === undefined ? '' : String(v), 'data-path': id(path), ...more });
  const read = () => {
    const text = el.value.trim(), n = Number(text), fine = text === '' ? !!more.placeholder : Number.isFinite(n) && n >= least && (!whole || Number.isInteger(n));
    el.classList.toggle('invalid', !fine);
    if (fine) onnumber(text === '' ? undefined : n);
  };
  el.addEventListener('input', read);
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const by = (e.key === 'ArrowUp' ? 1 : -1) * (whole ? (e.shiftKey ? 10 : 1) : 0.1);
    el.value = String(Math.max(least, Number(((Number(el.value) || 0) + by).toFixed(6))));
    read();
  });
  return el;
}
/** The least and the most, for a number that is one of those between them. */
function range(path: Path, r: { min: number; max: number }, whole: boolean, least: number, onrange: (min: number, max: number) => void): HTMLElement {
  let { min, max } = r;
  const from = numberInput([...path, '%min'], min, whole, least, (n) => { min = n!; if (max < min) { max = min; to.value = String(max); } to.classList.remove('invalid'); onrange(min, max); }, { 'aria-label': tr('loot.least'), title: tr('loot.least') });
  const to = numberInput([...path, '%max'], max, whole, least, (n) => { if (n! < min) { to.classList.add('invalid'); return; } max = n!; onrange(min, max); }, { 'aria-label': tr('loot.most'), title: tr('loot.most') });
  return h('div', { class: 'range' }, from, h('span', {}, '–'), to);
}
/** A number of the table: a plain one or a range, or a formula in its form. */
function amount(path: Path, key: string, label: string, whole: boolean, fallback?: number): HTMLElement | undefined {
  const at_ = [...path, key], v = at(at_), r = v === undefined ? (fallback === undefined ? undefined : { min: fallback, max: fallback }) : L.rangeOf(v);
  const type = L.typeOf(at(path)) ? L.entryRef() : L.poolRef(), found = getEngine().resolve(type, at(path));
  const f = found.kind === 'struct' ? found.fields.find((x) => x.key === key) : undefined;
  if (!f) return undefined;
  if (r && !formulas.has(id(at_))) return field(at_, label, range(at_, r, whole, whole ? 0 : -1e6, (min, max) => put(at_, fallback !== undefined && min === fallback && max === fallback ? undefined : L.ofRange(min, max))), f.desc,
    [h('button', { type: 'button', class: 'link small', title: tr('loot.formulaTip'), onclick: () => { formulas.add(id(at_)); apply(set(draft as Val, at_, { type: 'minecraft:uniform', min: r.min, max: r.max })); } }, tr('loot.formula'))]);
  return field(at_, label, form(host, f.type, at_, 1), f.desc, [r ? h('button', { type: 'button', class: 'link small', onclick: () => { formulas.delete(id(at_)); renderProps(); } }, tr('loot.range')) : undefined]);
}

const opens = (text: string, title: string, onclick: () => void) => h('button', { type: 'button', class: 'secondary textER', title, onclick }, text);

/** Opens the conditions or functions of a pool or an entry in their editor, which adds them too: there is something to open then. */
function edit(path: Path, start: Val, message: ToExtension) {
  if (!complete()) return;
  if (at(path) === undefined) apply(set(draft as Val, path, start));
  send(message);
}
/** The title of the conditions or functions with the button of their editor, how many there are, and one that removes them all. */
function part(path: Path, title: string, count: number, button: HTMLElement): HTMLElement {
  return h('section', { class: 'part', 'data-field': id(path) }, h('div', { class: 'part-head' }, h('h3', {}, title), button,
    ...(at(path) === undefined ? [] : [h('small', { class: 'hint' }, `(${count})`), tool('✕', tr('component.removeValue', String(path.at(-1))), () => apply(set(draft as Val, path, undefined)), 'danger')])), h('div', { class: 'field-issues' }));
}
function conditionSection(path: Path): HTMLElement {
  const e = getEngine(), key = [...path, L.conditionKey(e)];
  return part(key, tr('loot.conditions'), L.conditionsOf(e, at(path)).length, opens(tr('component.editInPredicatER'), tr('component.editInPredicatERTip'),
    () => edit(key, L.isNew(e) ? { type: 'minecraft:all_of', terms: [] } : [], { type: 'editPredicate', path: key, root: L.isNew(e) ? 'ref' : 'list' })));
}
function functionSection(path: Path): HTMLElement {
  const e = getEngine(), key = [...path, L.functionKey(e)];
  return part(key, tr('modifier.functions'), L.functionsOf(e, at(path)).length, opens(tr('component.editInModifiER'), tr('component.editInModifiERTip'),
    () => edit(key, L.isNew(e) ? M.build(e, [], 'modifier') : [], { type: 'editModifier', path: key, root: L.isNew(e) ? 'modifier' : 'functions' })));
}
/** The components of the item, in the function that sets them, which is added when there is none. */
function editItem(path: Path) {
  if (!complete()) return;
  const r = L.withFunction(getEngine(), at(path) as Obj, 'set_components');
  apply(set(draft as Val, path, r.holder));
  send({ type: 'editComponents', path: [...path, ...r.at, 'components'] });
}

/** The fields each kind of entry has of its own, by their names on the page. */
const LABELS: Record<string, string> = { item: 'item', tag: 'tag', loot_table: 'table', dynamic: 'dynamic', slots: 'slots' };
function entryFields(path: Path): (HTMLElement | undefined)[] {
  const e = getEngine(), v = at(path) as Obj, type = L.typeOf(v) ?? '', r = e.resolve(L.entryRef(), v);
  const other = new Set(['type', 'weight', 'quality', 'children', 'condition', 'conditions', 'modifier', 'functions']);
  return (r.kind === 'struct' ? r.fields : []).filter((f) => !other.has(f.key)).map((f) => {
    const p = [...path, f.key], label = f.key === 'expand' ? tr('loot.field.expand') : named('loot.field.', LABELS[type] ?? f.key, f.key);
    if (f.key === 'expand') {
      const c = h('input', { type: 'checkbox', checked: v.expand === true, 'data-path': id(p), onchange: () => host.set(p, c.checked || !f.optional ? c.checked : undefined, false) });
      return h('div', { class: 'prop', 'data-field': id(p) }, h('label', { class: 'switch', title: f.desc }, c, label), h('div', { class: 'field-issues' }));
    }
    return h('div', { class: 'prop', 'data-field': id(p) }, h('div', { class: 'prop-name' }, label),
      v[f.key] === undefined ? h('button', { type: 'button', class: 'primary small', onclick: () => host.set(p, e.generate(f.type), true) }, tr('component.fillInRequiredValue', label)) : form(host, f.type, p, 1),
      type === 'item' && v[f.key] ? opens(tr('component.editInItemComponentER'), tr('loot.editItemTip'), () => editItem(path)) : undefined,
      h('div', { class: 'field-issues' }));
  });
}
function entryProps(path: Path): (HTMLElement | undefined)[] {
  const e = getEngine(), v = at(path) as Obj, type = L.typeOf(v);
  const pick = h('select', { 'data-path': id([...path, 'type']), onchange: () => { const p = path; apply(L.changeType(e, draft as Val, p, pick.value), p); } },
    ...(type && L.entryTypes(e).includes(type) ? [] : [h('option', { value: '' }, type ?? '')]), ...L.entryTypes(e).map((t) => h('option', { value: t }, `${typeName(t)} · ${t}`)));
  pick.value = type ?? '';
  const about = type ? named('loot.about.', type, '') : '', count = ['item', 'tag'].includes(type ?? '') ? L.countOf(e, v) : undefined;
  const whole = (key: string, label: string, least: number, normal: number, tip: string) => field([...path, key], label, numberInput([...path, key], num(v[key]), true, least, (n) => put([...path, key], n), { placeholder: String(normal) }), tip);
  return [
    field([...path, 'type'], tr('loot.entryType'), pick), about ? h('p', { class: 'hint about' }, about) : undefined,
    ...entryFields(path),
    count ? field([...path, '%count'], tr('loot.count'), range([...path, '%count'], count, true, 0, (min, max) => put(path, min === 1 && max === 1 && !L.functionsOf(e, at(path)).some((p) => M.typeOf(get(at(path), p)) === 'set_count') ? at(path) : L.withCount(e, at(path) as Obj, min, max)))) : undefined,
    L.isComposite(v) ? undefined : h('div', { class: 'pair' }, whole('weight', tr('loot.weight'), 1, 1, tr('loot.weightTip')), whole('quality', tr('loot.quality'), -1e9, 0, tr('loot.qualityTip'))),
  ];
}
function renderProps() {
  const path = chosen, v = at(path);
  if (!isObj(v)) { redraw(props, h('p', { class: 'hint' }, tr('loot.empty'))); return; }
  const kind = !path.length ? 'table' : path.length === 2 ? 'pool' : 'entry';
  const sequence = () => {
    const p = ['random_sequence'], cur = at(p);
    return field(p, tr('loot.sequence'), combo(typeof cur === 'string' ? cur : '', () => getEngine().data.ids('random_sequence').map((x) => ({ value: x })), { 'data-path': id(p), placeholder: file.id, onvalue: (x: string) => put(p, x || undefined) }), tr('loot.sequenceTip'));
  };
  const title = kind === 'table' ? tr('loot.table') : kind === 'pool' ? tr('loot.pool', (path[1] as number) + 1) : face(v).name;
  redraw(props, h('div', { 'data-field': id(path) },
    h('div', { class: 'prop-head' }, h('h2', {}, title), ...(path.length ? [tool('⧉', tr('component.duplicate'), () => duplicatePart(path)), tool('✕', tr('component.delete'), () => removePart(path), 'danger')] : [])),
    h('div', { class: 'field-issues' }),
    ...(kind === 'table' ? [sequence()] : kind === 'pool' ? [amount(path, 'rolls', tr('loot.rollsLabel'), true), amount(path, 'bonus_rolls', tr('loot.bonusRolls'), false, 0)] : entryProps(path)),
    kind === 'table' ? undefined : conditionSection(path),
    functionSection(path)));
  check();
}

/** Shows the problems next to the closest value. */
function check() {
  props.querySelectorAll('.field-issues').forEach((x) => x.replaceChildren());
  // Written as another version has it: the banner says so, once.
  if (draft === null || !L.isWrittenFor(getEngine(), draft)) return;
  for (const i of issues) {
    if (id(L.ownerOf(value(), i.path)) !== id(chosen)) continue;
    let slot: Element | null | undefined;
    for (let p: Path = i.path; !slot && p.length >= chosen.length; p = p.slice(0, -1)) {
      slot = props.querySelector(`[data-field="${CSS.escape(id(p))}"]`)?.querySelector(':scope > .field-issues');
      if (!p.length) break;
    }
    slot?.append(h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon' }, i.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, ...rich(i.message)),
      ...(i.fixes ?? []).slice(0, 2).map((f) => h('button', { type: 'button', class: 'secondary small', onclick: () => {
        let next = draft as Val;
        for (const op of f.ops) next = set(next, op.path, op.value) as Val;
        apply(next);
      } }, f.title))));
  }
}

// ---- chances ---------------------------------------------------------------------------------------------

let luck = 0;
let level = 0;
let runs = 1000;
/** Conditions of the game that are taken as failed, by their keys. */
const failing = new Set<string>();
const world = (passes = (key: string) => !failing.has(key)): R.World => ({ luck, level, passes, tables, tags, random: Math.random });

/** A slider is held: its panel is not drawn anew under it. */
let sliding = false;
/** Changes the numbers of the panel in place. */
let follow = () => {};
/** The colors of the entries in their order; those after the eighth are gray. */
const color = (i: number) => (i < 8 ? `var(--series-${i + 1})` : 'var(--muted)');

function renderChances() {
  if (sliding) { follow(); return; }
  const pool: Path = chosen.length ? chosen.slice(0, 2) : ['pools', 0], v = at(pool), all = v === undefined ? [] : L.weighted(value(), pool);
  chanceBox.hidden = !all.length;
  if (!all.length) { chanceBox.replaceChildren(); return; }
  const top_ = Math.max(...all.map((p) => L.weightOf(at(p)))), most = top_ <= 100 ? 100 : 10 ** Math.ceil(Math.log10(top_));
  const updates: ((chance: Map<string, number>) => void)[] = [];
  const bar = h('div', { class: 'stack', role: 'img' });
  const rows = all.map((path, i) => {
    const f = face(at(path)), w = [...path, 'weight'], share = h('strong', { class: 'share-text' });
    const change = (n: number) => put(w, n === 1 && num((at(path) as Obj).weight) === undefined ? undefined : n, sliding && moved);
    const input = numberInput([...w, '%chance'], L.weightOf(at(path)), true, 1, (n) => change(n!), { 'aria-label': `${f.name}: ${tr('loot.weight')}` });
    const slider = h('input', { type: 'range', min: '1', max: String(most), step: '1', value: String(L.weightOf(at(path))), style: `accent-color:${color(i)}`, 'data-path': id([...w, '%slider']), 'aria-label': `${f.name}: ${tr('loot.weight')}` });
    let moved = false;
    slider.addEventListener('input', () => { sliding = true; change(Number(slider.value)); moved = true; });
    // Let go of where it began, a slider tells no change.
    const done = () => { if (!moved) return; sliding = false; moved = false; renderProps(); renderChances(); };
    for (const name of ['change', 'pointerup', 'pointercancel', 'blur']) slider.addEventListener(name, done);
    const part = h('i', { style: `background:${color(i)}` });
    bar.append(part);
    updates.push((chance) => {
      const p = chance.get(id(path)) ?? 0, n = L.weightOf(at(path));
      share.textContent = percent(p);
      if (document.activeElement !== input) input.value = String(n);
      if (document.activeElement !== slider) slider.value = String(n);
      part.style.flexGrow = String(p);
      part.hidden = !p;
      part.title = `${f.name} ${percent(p)}`;
    });
    return h('div', { class: 'chance', 'aria-current': String(id(path) === id(chosen)) },
      h('div', { class: 'chance-line' }, h('span', { class: 'swatch', style: `background:${color(i)}` }), f.icon, h('button', { type: 'button', class: 'entry-name', onclick: () => choose(path) }, f.name), h('label', { class: 'chance-weight' }, tr('loot.weight'), input), share), slider);
  });
  follow = () => {
    const chance = R.chances(at(pool) as Val, pool, world());
    updates.forEach((u) => u(chance));
    bar.setAttribute('aria-label', all.map((p) => `${face(at(p)).name} ${percent(chance.get(id(p)) ?? 0)}`).join(', '));
  };
  // Those of the file, for entries that are still what they were there.
  const saved = all.flatMap((p) => { const a = at(p), b = get(baseline ?? undefined, p); return isObj(a) && isObj(b) && a.type === b.type && json(a.name ?? a.items ?? a.value) === json(b.name ?? b.items ?? b.value) && L.weightOf(a) !== L.weightOf(b) ? [[p, b.weight] as const] : []; });
  redraw(chanceBox, h('h2', {}, tr('loot.chances'), h('small', { class: 'hint' }, tr('loot.pool', (pool[1] as number) + 1) + (luck ? ` · ${tr('loot.luck')} ${luck}` : ''))), ...rows, bar,
    h('button', { type: 'button', class: 'secondary wide', disabled: !saved.length, title: tr('loot.resetTip'), onclick: () => { let next = draft as Val; for (const [p, w] of saved) next = set(next, [...p, 'weight'], w); apply(next); } }, tr('loot.reset')));
  follow();
}

// ---- the simulation --------------------------------------------------------------------------------------

let result: R.Result | undefined;
/** The table the result is of. */
let resultOf = '';
function renderSimulator() {
  const n = needs(), ready = L.poolsOf(value()).length > 0;
  simulator.hidden = !ready;
  if (!ready) return;
  const count = h('select', { 'data-path': 'runs', onchange: () => { runs = Number(count.value); } }, ...[1, 10, 100, 1000, 10_000, 100_000].map((x) => h('option', { value: String(x) }, number(x))));
  count.value = String(runs);
  const slide = (label: string, key: string, min: number, max: number, v: number, onslide: (n: number) => void, tip: string) => {
    const text = h('span', {}, `${label}: ${v}`);
    const el = h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(v), 'data-path': key, 'aria-label': label });
    el.addEventListener('input', () => { onslide(Number(el.value)); text.textContent = `${label}: ${el.value}`; renderChances(); });
    return h('label', { class: 'sim-field', title: tip }, text, el);
  };
  const unknown = [...n.unknown].slice(0, 40);
  redraw(controls, h('h2', {}, tr('loot.simulator')),
    h('div', { class: 'sim-fields' }, h('label', { class: 'sim-field' }, h('span', {}, tr('loot.runs')), count),
      slide(tr('loot.luck'), 'luck', -10, 10, luck, (x) => { luck = x; }, tr('loot.luckTip')),
      n.level ? slide(tr('loot.level'), 'level', 0, 10, level, (x) => { level = x; }, tr('loot.levelTip')) : undefined),
    unknown.length ? h('fieldset', { class: 'assume' }, h('legend', { title: tr('loot.assumeTip') }, tr('loot.assume')), ...unknown.map(([key, v]) => {
      const x = conditionText(v), c = h('input', { type: 'checkbox', checked: !failing.has(key), 'data-path': 'c' + key, onchange: () => { if (c.checked) failing.delete(key); else failing.add(key); renderChances(); } });
      return h('label', { class: 'switch' }, c, h('span', {}, x.name, x.about ? h('small', { class: 'hint' }, ' ' + x.about) : undefined));
    })) : undefined,
    h('button', { type: 'button', class: 'primary wide', 'data-path': 'run', onclick: run }, tr('loot.run')));
}
function run() {
  if (!complete() || draft === null) return;
  resultBox.replaceChildren(h('p', { class: 'hint' }, '…'));
  // The page shows that it began first.
  setTimeout(() => {
    result = R.simulate(draft as Val, world(), runs);
    resultOf = json(draft);
    renderResult();
  }, 20);
}
function renderResult() {
  if (!result) { resultBox.replaceChildren(h('p', { class: 'hint' }, tr('loot.runFirst'))); return; }
  const r = result, total = r.items.reduce((a, x) => a + x.count, 0);
  const row = (pic: HTMLElement, name: string, times: number, count?: number) => h('tr', {}, h('th', { scope: 'row' }, h('span', { class: 'result-name' }, pic, h('span', {}, name))),
    h('td', { class: 'result-bar' }, h('div', { class: 'track' }, h('i', { style: `width:${(times / r.runs) * 100}%` }))), h('td', { class: 'n' }, percent(times / r.runs)),
    h('td', { class: 'n' }, count === undefined ? '' : number(count / r.runs, 2)), h('td', { class: 'n' }, count === undefined ? '' : number(count)));
  const special = (x: string): [HTMLElement, string] => {
    const [kind, ...rest] = x.slice(1).split(' '), name = rest.join(' ');
    return kind === 'tag' || kind === 'table' ? [icon(undefined, SIGNS[kind === 'tag' ? 'tag' : 'loot_table']), tr('loot.missing', name)] : [icon(undefined, SIGNS[kind] ?? '?'), typeName(kind)];
  };
  resultBox.replaceChildren(
    h('p', { class: 'hint' }, tr('loot.resultHead', number(r.runs), number(total / r.runs, 2)) + (json(draft) === resultOf ? '' : ' ' + tr('loot.stale'))),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, tr('loot.item')), h('th', { colSpan: 2, title: tr('loot.oddsTip') }, tr('loot.odds')), h('th', { class: 'n', title: tr('loot.averageTip') }, tr('loot.average')), h('th', { class: 'n' }, tr('loot.total')))),
      h('tbody', {}, ...r.items.slice(0, 200).map((x) => (x.id.startsWith('%') ? row(...special(x.id), x.runs, x.count) : row(icon(picture(x.id), itemName(x.id).charAt(0)), itemName(x.id), x.runs, x.count))),
        r.empty ? row(icon(undefined, SIGNS.empty), tr('loot.nothing'), r.empty) : undefined)));
}

// ---- messages --------------------------------------------------------------------------------------------

const fromFile = (next: FileState): Val | null => (isObj(next.saved as Val) ? clone(next.saved as Val) : null);
/** Another version has other pictures, tags and tables. */
function forget() {
  pictures.clear();
  asked = new Set();
  for (const o of [tags, tables]) for (const k of Object.keys(o)) delete o[k];
}

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    showProblem(tr('loot.drawError', e instanceof Error ? e.message : String(e)));
  }
});

/** Whether the table came: until then the page asks for it again (a message may be lost while the tab moves to its window). */
let started = false;

function receive(data: ToPage) {
  switch (data.type) {
    case 'read':
      void received(data);
      break;
    case 'names':
      names = data.names;
      if (engine) { engine.data.workspace = names; if (file) renderTop(); }
      break;
    case 'init':
      started = true;
      setTexts(data.texts.lang as never, data.texts.own, data.texts.english);
      document.documentElement.lang = data.texts.lang.split('_')[0];
      setNamespacedIds(data.namespacedIds);
      raw = data.raw;
      uri = data.uri;
      file = data;
      conflict = data.conflict;
      baseline = fromFile(data);
      draft = data.pending !== undefined ? clone(data.pending as Val | null) : clone(baseline);
      undoStack = [];
      redoStack = [];
      report();
      render();
      break;
    case 'update': {
      const wasDirty = dirty(), version = file.version;
      file = data;
      uri = data.uri;
      conflict = data.conflict;
      if (file.version !== version) forget();
      // What was there stays on the page until it is back.
      if (file.error) { render(); break; }
      // Without unsaved changes the page follows the file.
      if (!wasDirty || !conflict) {
        baseline = fromFile(data);
        if (!wasDirty && json(draft) !== json(baseline)) { draft = clone(baseline); undoStack = []; redoStack = []; }
        report();
      }
      render();
      break;
    }
    case 'saved':
      saving = false;
      file = data;
      uri = data.uri;
      conflict = false;
      baseline = fromFile(data);
      // Changed while it was written: those changes stay, unsaved.
      if (json(draft) === savedDraft) draft = clone(baseline);
      report();
      renderTop();
      renderBanner();
      renderChances();
      break;
    case 'tagNamed':
      nameTag(host, data.path, data.id);
      break;
    case 'saveFailed':
      saving = false;
      renderTop();
      break;
  }
}

undoKeys({ undo: () => { if (file) undo(); }, redo: () => { if (file) redo(); }, now: () => draft });
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  const typing = (e.target instanceof HTMLInputElement && !['checkbox', 'range'].includes(e.target.type)) || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  if (typing || file?.error) return;
  // Text that is selected on the page is copied as such.
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'c' && chosen.length && getSelection()?.isCollapsed !== false) { e.preventDefault(); copyPart(); }
  else if (mod && !e.shiftKey && e.key.toLowerCase() === 'v') { e.preventDefault(); void pastePart(); }
  else if (isDelete(e) && chosen.length) { e.preventDefault(); removePart(chosen); }
});

send({ type: 'ready' });
{
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
