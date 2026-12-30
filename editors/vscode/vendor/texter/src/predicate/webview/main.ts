/**
 * The page of PredicatER: the conditions of a predicate as a tree, and beside it the values of the chosen one, drawn
 * with the forms of the item component editor from the definitions of vanilla-mcdoc.
 */
import { isDelete } from '../../item/webview/keys.ts';
import { setTexts, tr } from '../../item/core/i18n.ts';
import { GameData, setNamespacedIds, short, writtenKey, type RawData } from '../../item/core/data.ts';
import { Engine, type Issue, type Ref } from '../../item/core/engine.ts';
import { clone, get, isObj, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h, refocus, rich } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { nameTag, idButton, tagButton, form, keyOptions, rawInput, type FormHost } from '../../item/webview/form.ts';
import { compareVersions } from '../../text/versions.ts';
import * as P from '../core.ts';
import type { FileState, ToExtension, ToPage } from '../protocol.ts';
import { categoriesOf, categoryOf, OTHER } from '../types.ts';
import { icon } from './icons.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

/** The ID of another predicate in place of a condition, in the lists of types. */
const REF = '%ref';
/** Optional values asked for most come first; the others are below them. */
const COMMON = ['type', 'entity_type', 'equipment', 'effects', 'location', 'flags', 'nbt', 'items', 'count', 'components', 'predicates', 'biomes', 'dimension', 'position', 'block', 'structures'];
const SHOWN = 10;

let raw: RawData;
let uri = '';
let file: FileState;
let engine: Engine | undefined;
/** The predicate of the page; null while there is no condition. It differs from the file while there are unsaved changes. */
let draft: Val | null = null;
let baseline: Val | null = null;
let selected: Path = [];
let conflict = false;
let saving = false;
let savedDraft = '';
/** Whether the tab that this one has a part of is unsaved. */
let outer = false;
let showIssues = false;
interface Step { draft: Val | null; selected: Path }
let undoStack: Step[] = [];
let redoStack: Step[] = [];
/** Groups folded in the tree. */
const folded = new Set<string>();
/** What the project names (scoreboards, its files), for the forms to suggest. */
let names: Record<string, string[]> = {};

const app = document.getElementById('app')!;
const json = (v: unknown) => JSON.stringify(v ?? null);
const id = (p: Path) => JSON.stringify(p);
const dirty = () => json(draft) !== json(baseline);
const root = () => draft ?? undefined;

function getEngine(): Engine {
  const known = raw.registries.versions.map((v) => v.id);
  const v = known.filter((x) => compareVersions(x, file.version) <= 0).at(-1) ?? known[0];
  if (engine?.data.version !== v) engine = new Engine(new GameData(raw, v));
  engine.data.workspace = names;
  return engine;
}

// ---- names -----------------------------------------------------------------------------------------------

/** A text built from an ID, or what stands in for it. */
function named(prefix: string, key: string, or: string): string {
  const name = tr(prefix + key);
  return name === prefix + key ? or : name;
}
/** In WorldER, the names of kinds and of values are those of the game in every language. */
const inWorld = () => P.dialect.name !== 'loot', title = (key: string) => short(key).split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const typeName = (type: string) => (type === REF ? tr('predicate.reference') : inWorld() ? ({ all_of: 'AND', any_of: 'OR', not: 'NOT' } as Record<string, string>)[type] ?? title(type) : named('predicate.type.', type, type));
const fieldName = (key: string) => (inWorld() ? title(key) : named('predicate.field.', short(key).replace(/^type_specific\//, ''), short(key)));
function nameOf(v: Val | undefined): string {
  const own = P.typeOf(v);
  if (inWorld() && own) return typeName(own);
  switch (P.kindOf(v)) {
    case 'list': case 'all': return tr('predicate.and');
    case 'any': return tr('predicate.or');
    case 'not': return tr('predicate.not');
    case 'ref': return tr('predicate.reference');
  }
  const type = P.typeOf(v);
  return type ? typeName(type) : tr('predicate.unknown');
}
const iconOf = (v: Val | undefined) => (P.kindOf(v) === 'ref' ? 'ref' : P.kindOf(v) === 'list' ? 'all_of' : P.typeOf(v) ?? 'unknown');
/** What the definitions say of a type of condition. */
function docOf(type: string): string {
  if (inWorld()) return named('predicate.world.', type, '');
  const d = raw.schema.disp['minecraft:loot_condition']?.[type]?.find((x) => getEngine().data.active(x));
  return d?.d ?? '';
}

// ---- editing ---------------------------------------------------------------------------------------------

function step() {
  showProblem(undefined);
  if (!goesOn()) undoStack.push({ draft: clone(draft), selected });
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
}
/** The shape of the predicate changed: all is drawn again. */
function apply(c: P.Changed) {
  if (json(c.value) === json(draft)) return;
  step();
  draft = c.value ?? null;
  selected = c.at;
  report();
  render();
}
function report() {
  const d = dirty();
  // Nothing cannot stand there: what was there stays until there is a condition again.
  if (file.within) { if (draft === null) showProblem(tr('predicate.needsOne')); else send({ type: 'dirty', dirty: d, json: draft }); vscode.setState({ uri, base: file.text }); return; }
  send({ type: 'dirty', dirty: d, json: d ? draft : undefined });
  vscode.setState({ uri, pending: d ? draft : undefined, base: file?.text });
}
function travel(from: Step[], to: Step[]) {
  if (file.error) return;
  const s = from.pop();
  if (!s) return;
  to.push({ draft: clone(draft), selected });
  ({ draft, selected } = s);
  report();
  render();
}
const undo = () => travel(undoStack, redoStack);
const redo = () => travel(redoStack, undoStack);

/** A value typed that the form could not take is not in the JSON, so say so. */
function complete(): boolean {
  const bad = props.querySelector<HTMLElement>('.invalid');
  if (!bad) return true;
  showProblem(tr('enchant.invalidInputs'));
  bad.scrollIntoView({ block: 'center' });
  bad.focus();
  return false;
}
function save() {
  if (file.error) return;
  if (!saving && !complete()) return;
  if (saving || !(dirty() || outer)) return;
  if (draft === null) { showProblem(tr('predicate.needsOne')); return; }
  saving = true;
  savedDraft = json(draft);
  send({ type: 'save' });
  renderTop();
}
function showProblem(text: string | undefined) {
  problemBar.textContent = text ?? '';
  problemBar.hidden = !text;
}

const editProvider: FormHost['editProvider'] = (path, kind) => { if (complete()) send({ type: 'editProvider', path, kind }); };
const editComponents: FormHost['editComponents'] = (path) => { if (complete()) send({ type: 'editComponents', path }); };
const editPart: FormHost['editPredicate'] = (path) => { if (complete()) send({ type: 'editPart', path }); };
const host: FormHost = {
  editTag(path, registry, id) { if (complete()) send({ type: 'editTag', path, registry, id }); },
  // What components have to be has a tab of its own, but in that tab.
  predicateRoots: ['components'],
  get editPredicate() { return file.root === 'components' ? undefined : editPart; },
  get engine() { return getEngine(); },
  snbt: false,
  get: (path) => get(root(), path),
  set(path, value, rerender, typing) {
    let next = set(root(), path, value);
    // Another type: what the old one had and the new one has not goes, what the new one needs comes. While it is
    // still being typed, only the value changes: a new form would take the focus from the field.
    if (!typing && (path.at(-1) === 'type' || path.at(-1) === 'predicate_type') && typeof value === 'string') next = fitTo(next, path.slice(0, -1));
    // Left with the value typed and nothing else changed: the form already shows it.
    if (json(next) === json(draft)) return;
    step();
    draft = next;
    report();
    renderTop();
    renderTree();
    check();
    if (rerender && !typing) setTimeout(renderProps);
  },
  get editProvider() { return file.inCommand ? undefined : editProvider; },
  get editComponents() { return file.inCommand ? undefined : editComponents; },
};

/** The object at `at` made to fit its type: unknown keys removed, missing required values added (the fixes of the check). */
function fitTo(value: Val, at: Path): Val {
  let next = value;
  for (let pass = 0; pass < 3; pass++) {
    const issues = getEngine().validate(P.rootRef(file.root), next).filter((i) =>
      (i.code === 'missing' && P.samePath(i.path, at)) || ((i.code === 'unknown' || i.code === 'key') && i.path.length === at.length + 1 && P.startsWith(i.path, at)));
    if (!issues.length) break;
    for (const i of issues) {
      // Removing is the last fix of an unknown key; adding the only one of a missing value.
      const fix = i.code === 'missing' ? i.fixes?.find((x) => x.preferred) ?? i.fixes?.[0] : i.fixes?.at(-1);
      for (const op of fix?.ops ?? []) next = set(next, op.path, op.value);
    }
  }
  return next;
}

function made(type: string): Val {
  return type === REF ? getEngine().data.ids('predicate')[0] ?? 'minecraft:example' : P.newCondition(getEngine(), type);
}
function addTo(at: Path, anchor: HTMLElement) {
  openPicker(anchor, (type) => {
    folded.delete(id(at));
    apply(P.add(getEngine(), root(), at, made(type)));
  });
}
/** Where the button below the tree adds: into the chosen group, or the one the chosen condition is in. */
function groupHere(): Path {
  for (let p: Path | undefined = selected; p; p = P.parentOf(p)) if (P.isGroup(P.kindOf(get(root(), p)))) return p;
  return [];
}
/** Whether the version has groups there: rules of what is replaced had none before 26.3. */
const canGroup = () => P.conditionTypes(getEngine()).includes('all_of');
function remove(at: Path) { apply(P.remove(root(), at)); }

// ---- the page --------------------------------------------------------------------------------------------

const top = h('header', { id: 'top' });
const issuesBox = h('div', { id: 'issues', hidden: true });
const banner = h('div', { class: 'banner', hidden: true });
/** Why the predicate cannot be edited now: what is written stays, but cannot be changed until it is back. */
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const tree = h('div', { class: 'tree', role: 'tree', tabIndex: 0 });
const left = h('section', { class: 'pane conditions' });
const props = h('section', { class: 'pane properties' });
const body = h('main', { id: 'body' }, left, props);
const output = h('pre', { class: 'output' });
app.append(top, issuesBox, lostBar, problemBar, banner, body, h('details', { class: 'output-box' }, h('summary', {}, 'JSON'), output));

const button = (cls: string, title: string, onclick: (e: Event) => void, ...content: (Node | string)[]) =>
  h('button', { type: 'button', class: cls, title, 'aria-label': title, onclick }, ...content);

function render() {
  if (get(root(), selected) === undefined) selected = root() === undefined ? [] : P.ownerOf(root(), selected);
  renderTop();
  renderBanner();
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !file.error;
  document.body.classList.toggle('is-lost', !!file.error);
  body.inert = !!file.error;
  // Never read: nothing to show.
  const usable = !file.error || root() !== undefined;
  body.hidden = !usable;
  // What an item or its components have to be is no tree of conditions: only the values are shown.
  left.hidden = file.root === 'item' || file.root === 'components';
  if (!usable) return;
  renderLeft();
  renderProps();
}

function renderTop() {
  const versions = raw.registries.versions.map((v) => v.id).reverse();
  const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'),
    onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
  h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
  pick.value = file.choice.setting;
  const d = dirty() || outer;
  issues = root() === undefined || file.error ? [] : getEngine().validate(P.rootRef(file.root), draft as Val).filter((i) => i.severity !== 'info');
  const errors = issues.some((i) => i.severity === 'error');
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    root() === undefined || file.error ? '' : h('button', { type: 'button', class: `state ${!issues.length ? 'good' : errors ? 'bad' : 'warn'}`, disabled: !issues.length, 'aria-expanded': String(showIssues && issues.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, issues.length ? tr('enchant.problems', issues.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, 'Minecraft', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || !!file.error, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || !!file.error, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving || !!file.error, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = draft === null ? '' : JSON.stringify(draft, null, 2);
  issuesBox.hidden = !showIssues || !issues.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...issues.slice(0, 30).map((i) => h('li', { class: 'sev-' + i.severity },
    h('button', { type: 'button', class: 'link', onclick: () => select(P.ownerOf(root(), i.path)) }, i.path.join('.') || '/'), ' ', i.message))));
}

function renderBanner() {
  const e = getEngine();
  const other = !file.error && !P.isWrittenFor(e, root());
  banner.hidden = !conflict && !other;
  banner.replaceChildren(...(conflict ? [tr('enchant.conflict')] : other ? [tr('predicate.otherVersion', file.version), ' ',
    h('button', { type: 'button', class: 'secondary small', onclick: () => apply({ value: P.rewrite(e, draft as Val), at: [] }) }, tr('predicate.rewrite'))] : []));
}

// ---- the tree --------------------------------------------------------------------------------------------

let issues: Issue[] = [];

function renderLeft() {
  const add = h('button', { type: 'button', class: 'add add-condition', onclick: (e: Event) => addTo(groupHere(), e.currentTarget as HTMLElement) }, icon('+'), tr('predicate.addCondition'));
  // Put in anew, the tree would lose the focus, and the keys with it.
  const focused = document.activeElement === tree;
  left.replaceChildren(h('h2', {}, tr('predicate.conditions')), ...(root() === undefined ? [h('p', { class: 'hint' }, tr('predicate.empty'))] : [tree]), ...(root() === undefined || canGroup() ? [add] : []));
  renderTree();
  if (focused) tree.focus({ preventScroll: true });
}

function select(path: Path) {
  selected = path;
  for (let p = P.parentOf(path); p; p = P.parentOf(p)) folded.delete(id(p));
  renderTree();
  renderProps();
}

/** The conditions that are shown: those in folded groups are not. */
const visible = () => P.walk(root()).filter(({ path }) => { for (let p = P.parentOf(path); p; p = P.parentOf(p)) if (folded.has(id(p))) return false; return true; });

function renderTree() {
  if (root() === undefined) { tree.replaceChildren(); return; }
  tree.setAttribute('aria-label', tr('predicate.conditions'));
  // Told on the condition itself, and on a folded group for what is in it.
  const marks = new Map<string, string>();
  const shown = visible();
  for (const i of issues) {
    let at: Path | undefined = P.ownerOf(root(), i.path);
    while (at && !shown.some((n) => P.samePath(n.path, at!))) at = P.parentOf(at);
    if (at && marks.get(id(at)) !== 'error') marks.set(id(at), i.severity);
  }
  tree.replaceChildren(...shown.map(({ path, depth }, n) => {
    const v = get(root(), path);
    const kind = P.kindOf(v);
    const kids = P.childrenOf(v).length > 0;
    const isFolded = folded.has(id(path));
    const isSelected = P.samePath(path, selected);
    const mark = marks.get(id(path));
    const about = P.summary(v);
    const canAdd = P.hasRoom(v);
    const row = h('div', {
      class: `node ${kind}${isSelected ? ' selected' : ''}${mark ? ' has-' + mark : ''}`, id: 'node-' + n, role: 'treeitem', draggable: path.length > 0, 'data-node': id(path),
      'aria-level': String(depth + 1), 'aria-selected': String(isSelected), 'aria-expanded': kids ? String(!isFolded) : undefined,
      // The keys go on from here.
      onclick: () => { select(path); tree.focus({ preventScroll: true }); },
    },
    kids ? button('icon fold', isFolded ? tr('component.expand') : tr('component.collapse'), (e) => { e.stopPropagation(); if (isFolded) folded.delete(id(path)); else folded.add(id(path)); renderTree(); }, icon(isFolded ? 'right' : 'down')) : h('span', { class: 'fold' }),
    icon(iconOf(v)),
    h('div', { class: 'node-text' }, h('span', { class: 'node-name' }, nameOf(v)),
      about ? h('span', { class: 'node-about' }, about) : undefined,
      canAdd && !kids ? h('span', { class: 'node-about' }, kind === 'not' ? tr('predicate.emptyNot') : tr('predicate.emptyGroup')) : undefined),
    mark ? h('span', { class: 'node-mark', title: issues.filter((i) => P.startsWith(i.path, path)).map((i) => i.message).slice(0, 5).join('\n') }, mark === 'error' ? '✖' : '▲') : undefined,
    canAdd ? button('icon node-add', tr('predicate.addCondition'), (e) => { e.stopPropagation(); addTo(path, e.currentTarget as HTMLElement); }, icon('+')) : undefined);
    row.style.setProperty('--depth', String(depth));
    drag(row, path);
    return row;
  }));
  const at = tree.querySelector('.selected');
  if (at) tree.setAttribute('aria-activedescendant', at.id);
}

/** Conditions are dragged before, after or into others. */
let dragged: Path | undefined;
function drag(row: HTMLElement, path: Path) {
  const clear = () => row.classList.remove('drop-before', 'drop-after', 'drop-into');
  const zone = (e: DragEvent): 'before' | 'after' | 'into' | undefined => {
    if (!dragged || P.startsWith(path, dragged)) return undefined;
    const into = P.hasRoom(get(root(), path));
    const box = row.getBoundingClientRect(), y = (e.clientY - box.top) / box.height;
    const beside = typeof path.at(-1) === 'number';
    if (into && (!beside || (y > .3 && y < .7))) return 'into';
    return beside ? (y < .5 ? 'before' : 'after') : undefined;
  };
  row.addEventListener('dragstart', (e) => { dragged = path; e.dataTransfer?.setData('text/plain', id(path)); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; });
  row.addEventListener('dragend', () => { dragged = undefined; });
  row.addEventListener('dragover', (e) => { const z = zone(e); clear(); if (z) { e.preventDefault(); row.classList.add('drop-' + z); } });
  row.addEventListener('dragleave', clear);
  row.addEventListener('drop', (e) => {
    const z = zone(e), from = dragged;
    clear();
    dragged = undefined;
    if (!z || !from) return;
    e.preventDefault();
    if (z === 'into') { folded.delete(id(path)); apply(P.move(getEngine(), draft as Val, from, path, P.childrenOf(get(root(), path)).length)); }
    else apply(P.move(getEngine(), draft as Val, from, P.parentOf(path)!, (path.at(-1) as number) + (z === 'after' ? 1 : 0)));
  });
}

tree.addEventListener('keydown', (e) => {
  if (e.target !== tree || e.ctrlKey || e.metaKey) return;
  const list = visible(), i = list.findIndex((n) => P.samePath(n.path, selected));
  const kids = P.childrenOf(get(root(), selected)).length > 0, key = id(selected);
  const go = (p: Path | undefined) => { if (p) { select(p); tree.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }); } };
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) apply(P.shift(draft as Val, selected, e.key === 'ArrowUp' ? -1 : 1));
  else if (e.key === 'ArrowDown') go(list[i + 1]?.path);
  else if (e.key === 'ArrowUp') go(list[i - 1]?.path);
  else if (e.key === 'ArrowRight' && kids) { if (folded.delete(key)) renderTree(); else go(list[i + 1]?.path); }
  else if (e.key === 'ArrowLeft') { if (kids && !folded.has(key)) { folded.add(key); renderTree(); } else go(P.parentOf(selected)); }
  else return;
  e.preventDefault();
});

// ---- the list of new conditions --------------------------------------------------------------------------

let picker: (() => void) | undefined;
function byCategory(): [string, string[]][] {
  const types = P.conditionTypes(getEngine());
  if (P.isNew(getEngine()) && !inWorld()) types.push(REF);
  const order = categoriesOf(P.dialect.name).map(([c, list]): [string, string[]] => [c, [...list.filter((x) => types.includes(x)), ...(c === 'logic' && types.includes(REF) ? [REF] : [])]]);
  return [...order, [OTHER, types.filter((x) => x !== REF && categoryOf(x, P.dialect.name) === OTHER)] as [string, string[]]].filter(([, list]) => list.length);
}
const categoryName = (c: string) => named('predicate.category.', c, c);

function openPicker(anchor: HTMLElement, onPick: (type: string) => void) {
  picker?.();
  const list = h('div', { class: 'pick-list', role: 'listbox' });
  let active = 0;
  const choices = () => [...list.querySelectorAll<HTMLElement>('.pick')];
  const mark = (n: number) => {
    const all = choices();
    active = all.length ? (n + all.length) % all.length : 0;
    all.forEach((x, i) => x.classList.toggle('active', i === active));
    all[active]?.scrollIntoView({ block: 'nearest' });
  };
  const choose = (type: string) => { close(); onPick(type); };
  const draw = () => {
    const words = search.value.toLowerCase().split(/[\s_]+/).filter(Boolean);
    const rows = byCategory().map(([c, types]) => {
      const found = types.filter((x) => words.every((w) => `${x} ${typeName(x)}`.toLowerCase().includes(w)));
      return found.length ? [h('h3', {}, categoryName(c)), ...found.map((x) => h('div', { class: 'pick', role: 'option', 'data-type': x, title: docOf(x), onclick: () => choose(x) },
        icon(x === REF ? 'ref' : x), h('span', { class: 'pick-name' }, typeName(x)), h('code', {}, x === REF ? 'namespace:id' : x)))] : [];
    }).flat();
    list.replaceChildren(...(rows.length ? rows : [h('p', { class: 'hint' }, tr('component.noResults'))]));
    mark(0);
  };
  const search = h('input', { type: 'search', placeholder: tr('predicate.searchConditions'), 'aria-label': tr('predicate.searchConditions'), oninput: draw, onkeydown: (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') mark(active + 1);
    else if (e.key === 'ArrowUp') mark(active - 1);
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) { const x = choices()[active]; if (x) choose(x.dataset.type!); }
    else if (e.key === 'Escape') { close(); anchor.focus(); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  } });
  const pop = h('div', { class: 'picker', role: 'dialog', 'aria-label': tr('predicate.addCondition') }, search, list);
  const outside = (e: Event) => { if (!pop.contains(e.target as Node)) close(); };
  function close() {
    pop.remove();
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', close);
    if (picker === close) picker = undefined;
  }
  picker = close;
  document.body.append(pop);
  draw();
  const at = anchor.getBoundingClientRect(), size = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(4, Math.min(at.left, innerWidth - size.width - 4))}px`;
  pop.style.top = `${Math.max(4, Math.min(at.bottom + 4, innerHeight - size.height - 4))}px`;
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', close);
  search.focus();
}

// ---- the properties --------------------------------------------------------------------------------------

type Struct = Extract<ReturnType<Engine['resolve']>, { kind: 'struct' }>;
interface More { key: string; doc?: string; add: () => void }

function renderProps() {
  const a = document.activeElement as HTMLInputElement | null;
  const focus = a && props.contains(a) ? a.getAttribute('data-path') : null;
  const caret = focus && a && 'selectionStart' in a ? a.selectionStart : null;
  const scroll = props.dataset.node === id(selected) ? props.scrollTop : 0;
  const v = get(root(), selected);
  props.replaceChildren(h('h2', {}, tr('predicate.properties')), ...(v === undefined ? [h('p', { class: 'hint' }, tr('predicate.selectOne'))] : propertiesOf(v)));
  props.dataset.node = id(selected);
  props.scrollTop = scroll;
  if (focus) {
    const n = props.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(focus)}"]`);
    if (n) refocus(n);
    if (n && caret !== null) try { n.setSelectionRange(caret, caret); } catch { /* not a text field */ }
  }
  check();
}

/** What an item has to be, as a condition such as match_tool asks for it. */
function itemProperties(v: Val): HTMLElement[] {
  const out = [h('div', { class: 'prop-head' }, icon('match_tool'), h('h3', {}, tr('predicate.item'))), h('p', { class: 'hint' }, tr('predicate.itemHint')), h('div', { class: 'card-issues' })];
  const r = isObj(v) ? getEngine().resolve(P.rootRef('item'), v) : undefined;
  if (r?.kind !== 'struct') return [...out, rawInput(host, [], v)];
  const more: More[] = [];
  const rows = fieldsOf(r, v as Obj, [], new Set(), more, false);
  return [...out, ...(rows.length ? [h('div', { class: 'props-list' }, ...rows)] : []), ...(more.length ? optional(more) : [])];
}

function propertiesOf(v: Val): HTMLElement[] {
  if (file.root === 'item') return itemProperties(v);
  if (file.root === 'components') return [h('div', { class: 'prop-head' }, icon('match_tool'), h('h3', {}, tr('predicate.field.predicates'))), h('p', { class: 'hint' }, tr('predicate.componentsHint')), h('div', { class: 'card-issues' }),
    h('div', { class: 'props-list' }, form(host, P.rootRef('components'), []))];
  const kind = P.kindOf(v);
  const type = kind === 'ref' ? REF : P.typeOf(v);
  const doc = type && type !== REF ? docOf(type) : '';
  const picked = h('select', { class: 'type', title: tr('predicate.changeType'), 'aria-label': tr('predicate.changeType'), onchange: () => {
    apply(picked.value === REF ? { value: set(root(), selected, made(REF)), at: selected } : P.changeType(getEngine(), draft as Val, selected, picked.value));
  } }, ...byCategory().map(([c, types]) => h('optgroup', { label: categoryName(c) }, ...types.map((x) => h('option', { value: x }, x === REF ? typeName(x) : `${typeName(x)} (${x})`)))));
  // One the version has not is shown as it is.
  if (type && !byCategory().some(([, types]) => types.includes(type))) picked.prepend(h('option', { value: type }, type));
  if (type) picked.value = type; else picked.selectedIndex = -1;
  const out = [
    h('div', { class: 'prop-head' }, icon(iconOf(v)), h('h3', {}, nameOf(v))),
    kind === 'list' ? h('p', { class: 'hint' }, tr('predicate.listHint')) : picked,
    actions(v),
    doc ? h('div', { class: 'desc' }, ...rich(doc)) : undefined,
    h('div', { class: 'card-issues' }),
  ].filter((x): x is HTMLElement => !!x);
  if (kind === 'ref') return [...out, reference(selected, v as string)];
  if (kind === 'list' || !isObj(v)) return Array.isArray(v) ? out : [...out, rawInput(host, selected, v)];

  const r = getEngine().resolve(P.conditionRef(), v);
  if (r.kind !== 'struct') return [...out, rawInput(host, selected, v)];
  const more: More[] = [];
  const rows = fieldsOf(r, v, selected, P.treeKeys(v), more, true);
  if (rows.length) out.push(h('div', { class: 'props-list' }, ...rows));
  if (more.length) out.push(...optional(more));
  return out;
}

/** The values there are, each with its name; what can be added goes to `more`. */
function fieldsOf(r: Struct, v: Obj, at: Path, skip: Set<string>, more: More[], lift: boolean): HTMLElement[] {
  const rows: HTMLElement[] = [];
  const e = getEngine();
  for (const f of r.fields) {
    if (skip.has(f.key)) continue;
    const p = [...at, f.key], value = v[f.key];
    if (value === undefined) {
      if (f.optional) { if (!f.deprecated) more.push({ key: f.key, doc: f.desc, add: () => addValue(p, f.type) }); }
      else rows.push(row(p, f.key, f.desc, undefined, h('button', { type: 'button', class: 'primary small', onclick: () => addValue(p, f.type) }, tr('component.fillInRequiredValue', f.key)), true));
      continue;
    }
    // What the entity, the place, the damage or the item has to be is what the condition is about.
    const inner = lift && f.key === 'predicate' && isObj(value) ? e.resolve(f.type, value) : undefined;
    if (inner?.kind === 'struct') { rows.push(...fieldsOf(inner, value as Obj, p, new Set(), more, false)); continue; }
    rows.push(row(p, f.key, f.desc, f.optional, form(host, f.type, p, 1), !f.optional));
  }
  for (const key of Object.keys(v)) {
    if (skip.has(key) || r.fields.some((f) => f.key === key)) continue;
    const p = [...at, key];
    const d = r.dyn.length ? e.dynFor(r, key) ?? r.dyn[0] : undefined;
    rows.push(row(p, key, d?.desc, true, d ? form(host, e.dynType(d, key), p, 1) : rawInput(host, p, v[key]), false, !d && !r.open));
  }
  for (const { value: key } of r.dyn.length ? keyOptions(host, r, v) : []) {
    const d = e.dynFor(r, key);
    if (d) more.push({ key: short(key), add: () => addValue([...at, writtenKey(key)], e.dynType(d, key)) });
  }
  return rows;
}
function addValue(p: Path, type: Ref) {
  step();
  draft = set(root(), p, getEngine().generate(type));
  report();
  render();
  const added = props.querySelector<HTMLElement>(`[data-field="${CSS.escape(id(p))}"]`);
  added?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  added?.querySelector<HTMLElement>('.prop-body input, .prop-body select, .prop-body textarea')?.focus({ preventScroll: true });
}

function row(p: Path, key: string, desc: string | undefined, removable: boolean | undefined, content: HTMLElement, required: boolean, unknown = false): HTMLElement {
  const name = fieldName(key);
  return h('div', { class: 'field prop', 'data-field': id(p) },
    h('div', { class: 'field-head' }, h('strong', {}, name), name === short(key) ? undefined : h('code', {}, short(key)),
      required ? h('span', { class: 'required', title: tr('component.required') }, '*') : undefined,
      unknown ? h('span', { class: 'badge unknown' }, tr('component.unknown')) : undefined,
      removable ? button('icon danger', tr('component.removeValue', name), () => { step(); draft = set(root(), p, undefined); report(); render(); }, '✕') : undefined),
    desc ? h('div', { class: 'desc' }, ...rich(desc)) : undefined,
    h('div', { class: 'prop-body' }, content),
    h('div', { class: 'field-issues' }));
}

/** The optional values that are not there: those asked for most, and the others below. */
function optional(more: More[]): HTMLElement[] {
  const rank = (m: More) => { const i = COMMON.indexOf(m.key); return i < 0 ? COMMON.length : i; };
  const sorted = [...more].sort((a, b) => rank(a) - rank(b));
  const draw = (m: More) => {
    const name = fieldName(m.key);
    return h('button', { type: 'button', class: 'option-add', title: m.doc || m.key, onclick: m.add }, icon('+'), h('span', {}, name), name === m.key ? undefined : h('code', {}, m.key));
  };
  const first = sorted.length > SHOWN + 2 ? sorted.slice(0, SHOWN) : sorted, rest = sorted.slice(first.length);
  return [h('h2', { class: 'divided' }, tr('predicate.optional')), h('div', { class: 'options' }, ...first.map(draw)),
    ...(rest.length ? [h('details', { class: 'chips-more', open: moreOpen, ontoggle: (e: Event) => { moreOpen = (e.target as HTMLDetailsElement).open; } }, h('summary', {}, tr('predicate.more', rest.length)), h('div', { class: 'options' }, ...rest.map(draw)))] : [])];
}
let moreOpen = false;

function reference(p: Path, name: string): HTMLElement {
  // A tag may stand for the list of a group.
  const tags = p.at(-1) === 'terms';
  return h('div', { class: 'props-list' }, h('div', { class: 'field prop', 'data-field': id(p) },
    h('div', { class: 'field-head' }, h('strong', {}, 'ID')),
    h('div', { class: 'prop-body' }, combo(name, () => [...getEngine().data.ids('predicate'), ...(tags ? getEngine().data.ids('tag/predicate').map((x) => '#' + x) : [])].map((value) => ({ value })), {
      'data-path': id(p), placeholder: tr('component.namespaceName'), onvalue: (x: string) => { if (x) host.set(p, x, false); },
    })),
    h('div', { class: 'field-issues' })), name.startsWith('#') ? tagButton(host, p, 'predicate') : idButton(host, p, 'predicate'));
}

/** What can be done with the condition as a whole. */
function actions(v: Val): HTMLElement {
  const last = selected.at(-1), siblings = typeof last === 'number' ? (get(root(), selected.slice(0, -1)) as Val[]).length : 0;
  const e = getEngine();
  const act = (text: string, title: string, run: () => void, disabled = false, cls = '') => h('button', { type: 'button', class: `tool ${cls}`, title, disabled, onclick: run }, text);
  const wrap = (type: 'all_of' | 'any_of' | 'inverted') => () => apply(P.wrap(e, draft as Val, selected, type));
  const kind = P.kindOf(v);
  return h('div', { class: 'actions', role: 'toolbar' },
    ...(siblings > 1 ? [act('↑', tr('predicate.moveUp'), () => apply(P.shift(draft as Val, selected, -1)), last === 0), act('↓', tr('predicate.moveDown'), () => apply(P.shift(draft as Val, selected, 1)), last === siblings - 1)] : []),
    ...(canGroup() ? [h('span', { class: 'hint' }, tr('predicate.wrap')), act('AND', tr('predicate.wrapAnd'), wrap('all_of')), act('OR', tr('predicate.wrapOr'), wrap('any_of')), act('NOT', tr('predicate.wrapNot'), wrap('inverted'))] : []),
    kind !== 'leaf' && kind !== 'ref' && P.onlyChild(v) ? act(tr('predicate.unwrap'), tr('predicate.unwrapTip'), () => apply(P.unwrap(draft as Val, selected))) : undefined,
    h('span', { class: 'grow' }),
    canGroup() ? act('⧉', tr('component.duplicate'), () => apply(P.duplicate(e, draft as Val, selected))) : undefined,
    act('✕', tr('predicate.removeCondition'), () => remove(selected), false, 'danger'));
}

/** The fixes of a problem, but none that would throw a condition away. */
function fixesOf(i: Issue) {
  const e = getEngine();
  const at = P.ownerOf(root(), i.path);
  // Written as another version has it: that is what to change, and all of it stays.
  if (!P.isWrittenFor(e, get(root(), at))) return [{ title: tr('predicate.rewrite'), ops: [{ path: [] as Path, value: P.rewrite(e, draft as Val) }] }];
  return P.samePath(at, i.path) && i.code === 'type' ? [] : i.fixes ?? [];
}

/** Shows the problems of the chosen condition next to the closest value. */
function check() {
  props.querySelectorAll('.card-issues, .field-issues').forEach((x) => x.replaceChildren());
  for (const i of issues) {
    if (!P.samePath(P.ownerOf(root(), i.path), selected)) continue;
    const fixes = fixesOf(i);
    let slot: Element | null | undefined;
    for (let p: Path = i.path; p.length > selected.length && !slot; p = p.slice(0, -1)) slot = props.querySelector(`[data-field="${CSS.escape(id(p))}"]`)?.querySelector(':scope > .field-issues');
    (slot ?? props.querySelector('.card-issues'))?.append(h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon' }, i.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, i.message),
      ...fixes.slice(0, 2).map((f) => h('button', { type: 'button', class: 'secondary small', onclick: () => {
        step();
        for (const op of f.ops) draft = set(root(), op.path, op.value) ?? null;
        report();
        render();
      } }, f.title))));
  }
}

// ---- messages --------------------------------------------------------------------------------------------

const fromFile = (next: FileState): Val | null => ((typeof next.saved === 'object' && next.saved !== null) || (next.root === 'ref' && typeof next.saved === 'string') ? clone(next.saved as Val) : null);

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    showProblem(tr('predicate.drawError', e instanceof Error ? e.message : String(e)));
  }
});

/** Whether the predicate came: until then the page asks for it again (a message may be lost while the tab moves to its window). */
let started = false;

function receive(data: ToPage) {
  switch (data.type) {
    case 'names':
      names = data.names;
      if (engine) { engine.data.workspace = names; if (file) render(); }
      break;
    case 'init':
      started = true;
      P.speak(data.root);
      setTexts(data.texts.lang as never, data.texts.own, data.texts.english);
      document.documentElement.lang = data.texts.lang.split('_')[0];
      setNamespacedIds(data.namespacedIds);
      raw = data.raw;
      uri = data.uri;
      file = data;
      conflict = data.conflict;
      baseline = fromFile(data);
      draft = data.pending !== undefined ? clone(data.pending as Val | null) : clone(baseline);
      selected = [];
      undoStack = [];
      redoStack = [];
      report();
      render();
      break;
    case 'update': {
      const wasDirty = dirty();
      file = data;
      uri = data.uri;
      conflict = data.conflict;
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
      render();
      break;
    case 'outer':
      outer = data.dirty;
      file = { ...file, id: data.id };
      renderTop();
      break;
    case 'within':
      if (json(draft) === json(data.json)) break;
      undoStack.push({ draft: clone(draft), selected });
      redoStack = [];
      draft = clone((data.json ?? null) as Val | null);
      report();
      render();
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
  const typing = (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') || e.target instanceof HTMLTextAreaElement;
  // The chosen condition, wherever the focus is; in a field, Delete is for its text.
  if (isDelete(e) && !mod && !e.altKey && !e.shiftKey && !typing && !file.error && !left.hidden && root() !== undefined) { e.preventDefault(); remove(selected); }
});

send({ type: 'ready' });
{
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
