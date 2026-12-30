/**
 * The page of ModifiER: the functions there are in a list at the left, as the components of the item component editor,
 * and those of the modifier as cards, in the order they are applied.
 */
import { setTexts, tr } from '../../item/core/i18n.ts';
import { GameData, setNamespacedIds, type RawData } from '../../item/core/data.ts';
import { Engine, type Issue } from '../../item/core/engine.ts';
import { clone, get, isObj, set, type Path, type Val } from '../../item/core/value.ts';
import { combo, h, refocus, rich } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { nameTag, tagButton, form, rawInput, type FormHost } from '../../item/webview/form.ts';
import { compareVersions } from '../../text/versions.ts';
import * as M from '../core.ts';
import type { FileState, ToExtension, ToPage } from '../protocol.ts';
import { CATEGORIES, categoryOf, OTHER } from '../types.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

/** The ID of another modifier in place of a function, in the list of functions. */
const REF = '%ref';

let raw: RawData;
let uri = '';
let file: FileState;
let engine: Engine | undefined;
/** The modifier of the page; null while there is no function. It differs from the file while there are unsaved changes. */
let draft: Val | null = null;
let baseline: Val | null = null;
let conflict = false;
let saving = false;
let savedDraft = '';
let showIssues = false;
let search = '';
let undoStack: (Val | null)[] = [];
let redoStack: (Val | null)[] = [];
/** Cards that are folded or shown as JSON, by their place. */
let folded = new Set<number>();
let rawCards = new Set<number>();
/** What the project names (scoreboards, its files), for the forms to suggest. */
let names: Record<string, string[]> = {};

const app = document.getElementById('app')!;
const json = (v: unknown) => JSON.stringify(v ?? null);
const id = (p: Path) => JSON.stringify(p);
const dirty = () => json(draft) !== json(baseline);
const value = () => draft ?? undefined;
const root = (): M.Root => (file.root === 'modifier' || file.root === 'functions' ? file.root : 'file');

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
const typeName = (type: string) => (type === REF ? tr('modifier.another') : named('modifier.type.', type, type));
/** What the definitions say of a function. */
const docOf = (type: string): string => raw.schema.disp['minecraft:loot_function']?.[type]?.find((x) => getEngine().data.active(x))?.d ?? '';

// ---- editing ---------------------------------------------------------------------------------------------

function step() {
  showProblem(undefined);
  if (!goesOn()) undoStack.push(clone(draft));
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
}
/** The functions changed: all is drawn again. */
function apply(next: Val | null) {
  if (json(next) === json(draft)) return;
  step();
  draft = next;
  report();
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

/** The marks of cards follow them to their new places. */
function places(now: (old: number) => number | undefined) {
  const moved = (s: Set<number>) => new Set([...s].map(now).filter((x): x is number => x !== undefined));
  folded = moved(folded);
  rawCards = moved(rawCards);
}
function addFunction(type: string) {
  const e = getEngine(), n = M.functionsOf(value()).length;
  apply(M.add(e, value(), type === REF ? e.data.ids('item_modifier')[0] ?? 'minecraft:example' : M.newFunction(e, type), root()));
  const card = document.querySelector(`[data-card="${n}"]`);
  card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  card?.classList.add('flash');
}
function removeFunction(i: number) {
  const next = M.remove(getEngine(), draft as Val, i, root());
  places((x) => (x === i ? undefined : x > i ? x - 1 : x));
  apply(next);
}
function moveFunction(from: number, to: number) {
  if (from === to || to < 0 || to >= M.functionsOf(value()).length) return;
  const next = M.move(getEngine(), draft as Val, from, to, root());
  places((x) => (x === from ? to : from < to && x > from && x <= to ? x - 1 : from > to && x >= to && x < from ? x + 1 : x));
  apply(next);
}
function duplicateFunction(i: number) {
  const copy = clone(get(value(), M.functionsOf(value())[i])) as Val;
  places((x) => (x > i ? x + 1 : x));
  apply(M.add(getEngine(), value(), copy, root(), i + 1));
}

/** A value typed that the form could not take is not in the JSON, so say so. */
function complete(): boolean {
  const bad = cards.querySelector<HTMLElement>('.invalid');
  if (!bad) return true;
  showProblem(tr('enchant.invalidInputs'));
  bad.scrollIntoView({ block: 'center' });
  bad.focus();
  return false;
}
function save() {
  if (file.error || saving || !complete() || !dirty()) return;
  if (draft === null) { showProblem(tr('modifier.needsOne')); return; }
  saving = true;
  savedDraft = json(draft);
  send({ type: 'save' });
  renderTop();
}
function showProblem(text: string | undefined) {
  problemBar.textContent = text ?? '';
  problemBar.hidden = !text;
}

const host: FormHost = {
  editTag(path, registry, id) { if (complete()) send({ type: 'editTag', path, registry, id }); },
  get engine() { return getEngine(); },
  snbt: false,
  get: (path) => get(value(), path),
  set(path, v, rerender, typing) {
    let next = set(value() as Val, path, v);
    // Another type of something: what the old one had and the new one has not goes, what the new one needs comes.
    if (!typing && (path.at(-1) === 'type' || path.at(-1) === 'function') && typeof v === 'string') next = fitTo(next, path.slice(0, -1));
    if (json(next) === json(draft)) return;
    step();
    draft = next;
    report();
    renderTop();
    check();
    if (rerender && !typing) setTimeout(renderBody);
  },
  textButtons: true,
  // The functions inside of a function: none yet.
  fresh: (ref) => (getEngine().named(ref) === M.MODIFIER ? M.build(getEngine(), [], 'modifier') : undefined),
  editText(path) {
    if (!complete()) return;
    // An empty lore gets its first line.
    const v = get(value(), path);
    if (Array.isArray(v) && !v.length) host.set(path, [''], true);
    send({ type: 'editText', path });
  },
  editProvider(path, kind) { if (complete()) send({ type: 'editProvider', path, kind }); },
  editPredicate(path, r) { if (complete()) send({ type: 'editPredicate', path, root: r }); },
  editPatch(path) { if (complete()) send({ type: 'editComponents', path }); },
  editModifier(path, r) { if (complete()) send({ type: 'editModifier', path, root: r }); },
};

/** The object at `at` made to fit its type: unknown keys removed, missing required values added (the fixes of the check). */
function fitTo(v: Val, at: Path): Val {
  const same = (a: Path, b: Path) => a.length === b.length && a.every((x, i) => x === b[i]);
  let next = v;
  for (let pass = 0; pass < 3; pass++) {
    const found = getEngine().validate(M.rootRef(getEngine(), root()), next).filter((i) =>
      (i.code === 'missing' && same(i.path, at)) || ((i.code === 'unknown' || i.code === 'key') && i.path.length === at.length + 1 && same(i.path.slice(0, -1), at)));
    if (!found.length) break;
    for (const i of found) {
      const fix = i.code === 'missing' ? i.fixes?.find((x) => x.preferred) ?? i.fixes?.[0] : i.fixes?.at(-1);
      for (const op of fix?.ops ?? []) next = set(next, op.path, op.value);
    }
  }
  return next;
}

// ---- the page --------------------------------------------------------------------------------------------

const top = h('header', { id: 'top' });
const issuesBox = h('div', { id: 'issues', hidden: true });
/** Why the modifier cannot be edited now: what is written stays, but cannot be changed until it is back. */
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const banner = h('div', { class: 'banner', hidden: true });
const sideList = h('div', { id: 'side-list' });
const searchBox = h('input', { type: 'search', oninput: () => { search = searchBox.value; renderSide(); } });
const side = h('nav', { id: 'side' }, h('div', { class: 'side-head' }, searchBox), sideList);
const cards = h('div', { id: 'cards' });
const body = h('main', { id: 'body' }, side, cards);
const output = h('pre', { class: 'output' });
app.append(top, issuesBox, lostBar, problemBar, banner, body, h('details', { class: 'output-box' }, h('summary', {}, 'JSON'), output));

function render() {
  renderTop();
  renderBanner();
  renderSide();
  renderBody();
}

let issues: Issue[] = [];
function renderTop() {
  const versions = raw.registries.versions.map((v) => v.id).reverse();
  const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'),
    onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
  h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
  pick.value = file.choice.setting;
  const d = dirty(), lost = !!file.error;
  issues = value() === undefined || lost ? [] : getEngine().validate(M.rootRef(getEngine(), root()), draft as Val).filter((i) => i.severity !== 'info');
  const errors = issues.some((i) => i.severity === 'error');
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    value() === undefined || lost ? '' : h('button', { type: 'button', class: `state ${!issues.length ? 'good' : errors ? 'bad' : 'warn'}`, disabled: !issues.length, 'aria-expanded': String(showIssues && issues.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, issues.length ? tr('enchant.problems', issues.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, 'Minecraft', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || lost, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || lost, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving || lost, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = draft === null ? '' : JSON.stringify(draft, null, 2);
  issuesBox.hidden = !showIssues || !issues.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...issues.slice(0, 30).map((i) => h('li', { class: 'sev-' + i.severity },
    h('button', { type: 'button', class: 'link', onclick: () => showCard(i.path) }, i.path.join('.') || '/'), ' ', i.message))));
}
/** The card that has a path; that of the whole when none has. */
const cardAt = (path: Path) => M.functionsOf(value()).findIndex((p) => p.every((x, i) => x === path[i]));
function showCard(path: Path) {
  const i = cardAt(path);
  if (folded.delete(i)) renderBody();
  document.querySelector(`[data-card="${i}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function renderBanner() {
  const e = getEngine();
  const other = !file.error && !M.isWrittenFor(e, value(), root());
  banner.hidden = !conflict && !other;
  banner.replaceChildren(...(conflict ? [tr('enchant.conflict')] : other ? [tr('modifier.otherVersion', file.version), ' ',
    h('button', { type: 'button', class: 'secondary small', onclick: () => apply(M.rewrite(e, draft as Val, root())) }, tr('modifier.rewrite'))] : []));
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !file.error;
  document.body.classList.toggle('is-lost', !!file.error);
  body.inert = !!file.error;
}

/** The functions of the version, as the list of components of the item component editor: a click adds one at the end. */
function renderSide() {
  const e = getEngine(), q = search.trim().toLowerCase(), scroll = sideList.scrollTop;
  side.setAttribute('aria-label', tr('modifier.functions'));
  searchBox.placeholder = tr('modifier.search');
  searchBox.setAttribute('aria-label', tr('modifier.search'));
  const there = M.functionsOf(value()).map((p) => { const v = get(value(), p); return typeof v === 'string' ? REF : M.typeOf(v); });
  // Since 26.3, the ID of another modifier stands for it, without a function.
  const types = [...M.functionTypes(e), ...(M.isNew(e) ? [REF] : [])];
  const row = (type: string) => {
    const count = there.filter((x) => x === type).length;
    const key = type === REF ? 'ID' : type;
    return h('div', { class: `comp${count ? ' on' : ''}`, 'data-comp': type },
      h('button', { type: 'button', class: 'comp-main', title: `${key}${type !== REF && docOf(type) ? '\n' + docOf(type) : ''}\n\n${count ? tr('enchant.addAnother') : tr('modifier.add')}`, onclick: () => addFunction(type) },
        h('span', { class: 'comp-name' }, typeName(type)), h('span', { class: 'comp-id' }, key)),
      count > 1 ? h('span', { class: 'count-badge', title: tr('enchant.times', count) }, '×' + count) : undefined,
      count === 1 ? h('button', { type: 'button', class: 'icon', title: tr('modifier.remove'), 'aria-label': tr('modifier.remove'), onclick: () => removeFunction(there.indexOf(type)) }, '✕') : undefined);
  };
  const matches = types.filter((x) => !q || [x === REF ? 'reference id' : x, typeName(x)].some((s) => s.toLowerCase().includes(q)));
  const out: HTMLElement[] = [];
  for (const [cat, list] of [...CATEGORIES, [OTHER, [] as string[]] as [string, string[]]]) {
    const rows = cat === OTHER ? matches.filter((x) => x !== REF && categoryOf(x) === OTHER) : [...list.filter((x) => matches.includes(x)), ...(cat === 'flow' && matches.includes(REF) ? [REF] : [])];
    if (rows.length) out.push(h('h3', {}, named('modifier.category.', cat, cat)), ...rows.map(row));
  }
  sideList.replaceChildren(...(out.length ? out : [h('p', { class: 'hint' }, tr('component.noResults'))]));
  sideList.scrollTop = scroll;
}

const tool = (text: string, title: string, onclick: () => void, cls = '', disabled = false) => h('button', { type: 'button', class: `tool ${cls}`, title, 'aria-label': title, disabled, onclick }, text);
/** The card being dragged. */
let dragged: number | undefined;

function renderBody() {
  const a = document.activeElement as HTMLInputElement | null;
  const focus = a && cards.contains(a) ? a.getAttribute('data-path') : null;
  const caret = focus && a && 'selectionStart' in a ? a.selectionStart : null;
  const scroll = cards.scrollTop;
  const list = M.functionsOf(value());
  cards.replaceChildren(...whole(list.length), ...(list.length ? list.map((p, i) => card(p, i, list.length))
    : [h('div', { class: 'empty' }, h('p', {}, tr('modifier.empty')), h('p', { class: 'hint' }, tr('modifier.emptyHint')))]));
  cards.scrollTop = scroll;
  if (focus) {
    const n = cards.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(focus)}"]`);
    if (n) refocus(n);
    if (n && caret !== null) try { n.setSelectionRange(caret, caret); } catch { /* not a text field */ }
  }
  check();
}

/** The condition of the sequence around all functions, which 26.3 and later take. */
function whole(count: number): HTMLElement[] {
  const v = value();
  if (!M.isNew(getEngine()) || M.typeOf(v) !== 'sequence' || !isObj(v)) return [];
  const r = getEngine().resolve(M.functionRef(), v);
  const f = r.kind === 'struct' ? r.fields.find((x) => x.key === 'condition') : undefined;
  if (!f) return [];
  if (v.condition === undefined) return count > 1 ? [h('button', { type: 'button', class: 'chip whole-add', onclick: () => host.set(['condition'], getEngine().generate(f.type), true) }, '+ ' + tr('modifier.wholeCondition'))] : [];
  return [h('article', { class: 'card effect whole' },
    h('div', { class: 'card-head' }, h('div', { class: 'card-title' }, h('strong', {}, tr('modifier.wholeCondition')), h('code', {}, 'condition')),
      tool('✕', tr('component.removeValue', 'condition'), () => apply(M.build(getEngine(), M.functionsOf(v).map((p) => get(v, p) as Val), root(), set(v, ['condition'], undefined))), 'danger')),
    h('div', { class: 'card-body', 'data-field': id(['condition']) }, h('div', { class: 'desc' }, tr('modifier.wholeHint')), form(host, f.type, ['condition']), h('div', { class: 'field-issues' })))];
}

function card(path: Path, i: number, count: number): HTMLElement {
  const v = get(value(), path) as Val;
  const isRef = typeof v === 'string';
  const type = isRef ? REF : M.typeOf(v);
  const known = isRef || (!!type && M.functionTypes(getEngine()).includes(type) && M.isWrittenFor(getEngine(), v, 'modifier'));
  const isRaw = rawCards.has(i) || !known, isFolded = folded.has(i);
  const doc = type && !isRef ? docOf(type) : '';
  const name = type ? typeName(type) : tr('modifier.unknown');
  const el: HTMLElement = h('article', {
    class: 'card effect' + (isFolded ? ' collapsed' : ''), 'data-card': String(i),
    ondragover: (e: DragEvent) => {
      if (dragged === undefined) return;
      e.preventDefault();
      const after = e.clientY > el.getBoundingClientRect().top + el.offsetHeight / 2;
      el.classList.toggle('drop-after', after);
      el.classList.toggle('drop-before', !after);
    },
    ondragleave: () => el.classList.remove('drop-after', 'drop-before'),
    ondrop: (e: DragEvent) => {
      if (dragged === undefined) return;
      e.preventDefault();
      const to = i + (el.classList.contains('drop-after') ? 1 : 0), from = dragged;
      dragged = undefined;
      el.classList.remove('drop-after', 'drop-before');
      moveFunction(from, to > from ? to - 1 : to);
    },
  },
  h('div', { class: 'card-head', draggable: count > 1, ondragstart: (e: DragEvent) => { dragged = i; e.dataTransfer?.setData('text/plain', name); el.classList.add('dragged'); }, ondragend: () => { dragged = undefined; el.classList.remove('dragged'); } },
    h('button', { type: 'button', class: 'icon fold', title: isFolded ? tr('component.expand') : tr('component.collapse'), 'aria-expanded': String(!isFolded), onclick: () => { if (isFolded) folded.delete(i); else folded.add(i); renderBody(); } }, isFolded ? '▸' : '▾'),
    count > 1 ? h('span', { class: 'order' }, String(i + 1)) : undefined,
    h('div', { class: 'card-title' }, h('strong', {}, name), type && !isRef ? h('code', {}, type) : undefined),
    count > 1 ? tool('↑', tr('modifier.moveUp'), () => moveFunction(i, i - 1), '', i === 0) : undefined,
    count > 1 ? tool('↓', tr('modifier.moveDown'), () => moveFunction(i, i + 1), '', i === count - 1) : undefined,
    tool('⧉', tr('component.duplicate'), () => duplicateFunction(i)),
    known && !isRef ? tool(isRaw ? tr('component.form') : tr('component.raw'), isRaw ? tr('component.editAsAForm') : tr('component.editTheRawValue'), () => { if (isRaw) rawCards.delete(i); else rawCards.add(i); renderBody(); }) : undefined,
    tool('✕', tr('modifier.remove'), () => removeFunction(i), 'danger')),
  isFolded ? undefined : h('div', { class: 'card-body', 'data-field': id(path) },
    doc ? h('div', { class: 'desc' }, ...rich(doc)) : undefined,
    h('div', { class: 'field-issues card-issues' }),
    isRef ? reference(path, v as string) : isRaw ? rawInput(host, path, v) : form(cardHost(path), M.functionRef(), path),
    type === 'reference' && isObj(v) && typeof v.name === 'string' ? openButton(v.name) : undefined));
  return el;
}
/** The host of a card: its type is its title, and not a field too. */
const cardHost = (path: Path): FormHost => Object.create(host, { hidden: { value: (p: Path, key: string) => id(p) === id(path) && key === M.typeKey(getEngine()) } });

const openButton = (name: string) => h('button', { type: 'button', class: 'secondary textER', onclick: () => send({ type: 'openModifier', id: name }) }, tr('modifier.open'));
/** The ID of another modifier; also a tag of them, where it stands alone for the functions. */
function reference(path: Path, name: string): HTMLElement {
  const e = getEngine(), tags = typeof path.at(-1) !== 'number';
  return h('div', { class: 'field' },
    combo(name, () => [...e.data.ids('item_modifier'), ...(tags ? e.data.ids('tag/item_modifier').map((x) => '#' + x) : [])].map((x) => ({ value: x })), {
      'data-path': id(path), placeholder: tr('component.namespaceName'), onvalue: (x: string) => { if (x) host.set(path, x, false); },
    }), name.startsWith('#') ? tagButton(host, path, 'item_modifier') : openButton(name));
}

/** Shows the problems next to the closest value. */
function check() {
  cards.querySelectorAll('.field-issues').forEach((x) => x.replaceChildren());
  // Written as another version has it: the banner says so, once.
  if (!M.isWrittenFor(getEngine(), value(), root())) return;
  for (const i of issues) {
    let slot: Element | null | undefined;
    for (let p: Path = i.path; !slot; p = p.slice(0, -1)) {
      slot = cards.querySelector(`[data-field="${CSS.escape(id(p))}"]`)?.querySelector(':scope > .field-issues');
      if (!p.length) break;
    }
    slot?.append(h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon' }, i.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, i.message),
      ...(i.fixes ?? []).slice(0, 2).map((f) => h('button', { type: 'button', class: 'secondary small', onclick: () => {
        let next = draft as Val;
        for (const op of f.ops) next = set(next, op.path, op.value) as Val;
        apply(next ?? null);
      } }, f.title))));
  }
}

// ---- messages --------------------------------------------------------------------------------------------

const fromFile = (next: FileState): Val | null => ((typeof next.saved === 'object' && next.saved !== null) || (next.root === 'modifier' && typeof next.saved === 'string') ? clone(next.saved as Val) : null);

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    showProblem(tr('modifier.drawError', e instanceof Error ? e.message : String(e)));
  }
});

/** Whether the modifier came: until then the page asks for it again (a message may be lost while the tab moves to its window). */
let started = false;

function receive(data: ToPage) {
  switch (data.type) {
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
      renderTop();
      renderBanner();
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
});

send({ type: 'ready' });
{
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
