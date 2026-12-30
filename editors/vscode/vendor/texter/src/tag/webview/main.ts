/**
 * The page of TagER: everything the registry of the tag has at the left, to search and add, and what is in the tag at
 * the right.
 */
import { isDelete } from '../../item/webview/keys.ts';
import { FILE, isId, LINKS } from '../../erLinks.ts';
import { setTexts, tr } from '../../item/core/i18n.ts';
import { compareVersions, setNamespacedIds, written, type RawData } from '../../item/core/data.ts';
import { clone, isObj, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { canvas, ctx2d, image, show, SIZE } from '../../item/webview/look.ts';
import * as T from '../core.ts';
import type { FileState, Pictures, Resources, ToExtension, ToPage } from '../protocol.ts';
import { finder } from './find.ts';
import { icon } from './icons.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

let raw: RawData;
let uri = '';
let file: FileState;
/** The tag of the page; null while there is none. It differs from the file while there are unsaved changes. */
let draft: Val | null = null;
let baseline: Val | null = null;
let conflict = false;
let saving = false;
let savedDraft = '';
let showIssues = false;
let undoStack: (Val | null)[] = [];
let redoStack: (Val | null)[] = [];
/** What the datapacks of the workspace have, by registry. */
let names: Record<string, string[]> = {};
let there: Resources | undefined;

const app = document.getElementById('app')!;
const json = (v: unknown) => JSON.stringify(v ?? null);
const dirty = () => json(draft) !== json(baseline);
const value = () => draft ?? undefined;
/** The ID of the tag that is edited, without #. */
const self = () => file.id.replace(/^#/, '');
const version = () => { const known = raw.registries.versions.map((v) => v.id); return known.filter((x) => compareVersions(x, file.version) <= 0).at(-1) ?? known[0]; };
/** An ID as the user wants them written, with minecraft: or without. */
const write = (id: string) => (T.isTag(id) ? '#' + written(id.slice(1)) : written(id));

/** A text built from an ID, or what stands in for it. */
function named(prefix: string, key: string, or: string): string {
  const name = tr(prefix + key);
  return name === prefix + key ? or : name;
}
const registryName = () => (there ? named('tag.registry.', there.registry, there.registry) : '');

// ---- pictures -------------------------------------------------------------------------------------------

const pictures = new Map<string, string | null>();
let asked = new Set<string>();
let wanted: string[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/** Only the pictures that are in sight are asked for. */
const sight = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    sight.unobserve(e.target);
    const id = (e.target as HTMLElement).dataset.pic!;
    if (asked.has(id)) continue;
    asked.add(id);
    wanted.push(id);
    clearTimeout(timer);
    timer = setTimeout(() => { send({ type: 'pictures', version: version(), ids: wanted }); wanted = []; }, 30);
  }
}, { rootMargin: '200px' });

function face(id: string): HTMLElement {
  const box = h('span', { class: 'pic' });
  if (T.isTag(id)) { box.append(icon('tag')); return box; }
  box.dataset.pic = id;
  draw(box, pictures.get(id));
  if (!asked.has(id)) sight.observe(box);
  return box;
}
const draw = (box: HTMLElement, uri: string | null | undefined) => box.replaceChildren(uri ? h('img', { src: uri, alt: '', draggable: false }) : icon(there?.registry ?? 'other'));
async function received(data: Pictures) {
  if (data.version !== version()) return;
  await Promise.all(Object.entries(data.pictures).map(async ([id, p]) => {
    if (!p) { pictures.set(id, null); return; }
    const c = canvas(SIZE, SIZE);
    if ('look' in p) await show(c, p.look, data.textures);
    else {
      const t = data.textures[p.texture], img = await image(t);
      // An animation has its pictures below each other: the first is shown.
      if (img) { const w = t.w, tall = t.animated ? w : t.h, k = SIZE / Math.max(w, tall); ctx2d(c).drawImage(img, 0, 0, w, tall, (SIZE - w * k) / 2, (SIZE - tall * k) / 2, w * k, tall * k); }
    }
    pictures.set(id, c.toDataURL());
  }));
  for (const box of document.querySelectorAll<HTMLElement>('[data-pic]')) if (box.dataset.pic! in data.pictures) draw(box, pictures.get(box.dataset.pic!));
}

// ---- what there is --------------------------------------------------------------------------------------

/** The IDs of the registry, those of the game and of the workspace. */
let resources: string[] = [];
let tagIds: string[] = [];
let known: Set<string> | undefined;
/** Tags this one is in, directly or not: with one of them it would contain itself. */
let around = new Set<string>();
function gather() {
  if (!there) return;
  resources = [...new Set([...there.ids, ...(names[there.registry] ?? [])])];
  tagIds = there.tags.map((x) => '#' + x);
  known = new Set([...resources, ...tagIds, '#' + self()]);
  // The tags in each tag, turned around.
  const holders = new Map<string, string[]>();
  for (const [tag, inner] of Object.entries(there.graph)) for (const x of inner) holders.set(x, [...(holders.get(x) ?? []), tag]);
  around = new Set([self()]);
  for (const at of around) for (const x of holders.get(at) ?? []) around.add(x);
}
/** The tags in each tag; those other files put into this one count only while it does not replace them. */
const graph = (): T.Graph => { const g = there?.graph ?? {}; return isObj(draft) && draft.replace === true ? { ...g, [self()]: [] } : g; };

// ---- editing ---------------------------------------------------------------------------------------------

function step() {
  showProblem(undefined);
  if (!goesOn()) undoStack.push(clone(draft));
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
}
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
  editing = undefined;
  report();
  render();
}
const undo = () => travel(undoStack, redoStack);
const redo = () => travel(redoStack, undoStack);
const setValues = (values: Val[]) => apply(T.withValues(value(), values));
const removeAt = (i: number) => setValues(T.valuesOf(value()).filter((_, x) => x !== i));
const removeIds = (ids: string[]) => { const gone = new Set(ids); setValues(T.valuesOf(value()).filter((v) => !gone.has(T.named(T.idOf(v))))); };
const replaceAt = (i: number, v: Val) => setValues(T.valuesOf(value()).map((x, n) => (n === i ? v : x)));
const addIds = (ids: string[]) => apply(T.add(value(), ids.map(write)));

function save() {
  if (file.error || saving || !dirty()) return;
  if (draft === null) { showProblem(tr('tag.needsValues')); return; }
  saving = true;
  savedDraft = json(draft);
  send({ type: 'save' });
  renderTop();
}
function showProblem(text: string | undefined) {
  problemBar.textContent = text ?? '';
  problemBar.hidden = !text;
}

// ---- the page --------------------------------------------------------------------------------------------

const top = h('header', { id: 'top' });
const issuesBox = h('div', { id: 'issues', hidden: true });
/** Why the tag cannot be edited now: what is written stays, but cannot be changed until it is back. */
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const banner = h('div', { class: 'banner', hidden: true });
let query = '';
let show_: 'all' | 'ids' | 'tags' = 'all';
let hideAdded = false;
const hiddenSpaces = new Set<string>();
let filterOpen = false;
const search = h('input', { type: 'search', spellcheck: false, oninput: () => { query = search.value; renderBrowser(); listBox.scrollTop = 0; }, onkeydown: (e: KeyboardEvent) => {
  // Enter adds the first that can be.
  if (e.key === 'Enter' && !e.isComposing && query.trim()) { const id = shown.find(addable); if (id) addIds([id]); }
} });
const browserHead = h('div', { class: 'pane-head' });
const modes = h('div', { class: 'modes', role: 'radiogroup' });
const bulk = h('div', { class: 'bulk' });
const listBox = h('div', { class: 'resources' });
const valuesHead = h('div', { class: 'pane-head' });
const options = h('div', { class: 'options' });
const valuesBox = h('div', { class: 'values' });
const body = h('main', { id: 'body' },
  h('section', { id: 'browser' }, browserHead, h('label', { class: 'searchbox' }, icon('search'), search), modes, bulk, listBox),
  h('section', { id: 'content' }, valuesHead, options, valuesBox));
const find = finder({
  // Those that are listed at the left, and those in the tag.
  find(test, valuesOnly) {
    const values = [...present].filter((id) => id !== '' && test(id)), listed = valuesOnly ? [] : shown.filter(test);
    return { ids: [...new Set([...listed, ...values])], add: listed.filter(addable), remove: values };
  },
  names: (id) => there?.names[id],
  add: (ids) => addIds(ids),
  remove: (ids) => removeIds(ids),
  mark(ids, current, reveal) {
    for (const box of [listBox, valuesBox]) for (const el of box.children as HTMLCollectionOf<HTMLElement>) {
      const id = el.dataset.id ?? el.dataset.of, at = id !== undefined && id === current;
      el.classList.toggle('hit', id !== undefined && ids.has(id));
      el.classList.toggle('hit-now', at);
      if (at && reveal) el.scrollIntoView({ block: 'nearest' });
    }
  },
});
body.append(find.box);

// ---- selecting ---------------------------------------------------------------------------------------------

/** The IDs that are selected at the left, and the places of those at the right. */
let pickedIds: T.Picked<string> = { keys: new Set() };
let pickedValues: T.Picked<number> = { keys: new Set() };
/** The list that was clicked last: the keys are for it. */
let active: 'list' | 'values' = 'values';
/** What the places are of. */
let placed: string[] = [];
const addPicked = h('button', { type: 'button', class: 'secondary small', onclick: () => addIds(listPicked().filter(addable)) });
const removePicked = h('button', { type: 'button', class: 'secondary small', onclick: () => removeSelected() });
/** Those selected that are listed now. */
const listPicked = () => shown.filter((id) => pickedIds.keys.has(id));
const removeSelected = () => setValues(T.valuesOf(value()).filter((_, i) => !pickedValues.keys.has(i)));
function unpick() { pickedIds = { keys: new Set() }; pickedValues = { keys: new Set() }; showPicked(); }
function showPicked() {
  const on = (el: HTMLElement, yes: boolean) => { el.classList.toggle('selected', yes); el.setAttribute('aria-selected', String(yes)); };
  for (const el of listBox.querySelectorAll<HTMLElement>('[data-id]')) on(el, pickedIds.keys.has(el.dataset.id!));
  for (const el of valuesBox.querySelectorAll<HTMLElement>('[data-value]')) on(el, pickedValues.keys.has(Number(el.dataset.value)));
  const more = listPicked().filter(addable).length;
  addPicked.hidden = !more;
  addPicked.textContent = tr('tag.addPicked', more);
  removePicked.hidden = !pickedValues.keys.size;
  removePicked.textContent = tr('tag.removePicked', pickedValues.keys.size);
}
/** Whether a click was on something of its own in a row. */
const onControl = (e: Event) => !!(e.target as HTMLElement).closest('button, input, label');
const how = (e: MouseEvent) => ({ ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
listBox.addEventListener('click', (e) => {
  if (onControl(e)) return;
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
  active = 'list';
  pickedValues = { keys: new Set() };
  pickedIds = id === undefined ? { keys: new Set() } : T.pick(pickedIds, shown, id, how(e));
  showPicked();
});
listBox.addEventListener('dblclick', (e) => {
  const id = onControl(e) ? undefined : (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
  if (id && addable(id)) addIds([id]);
});
valuesBox.addEventListener('click', (e) => {
  if (onControl(e)) return;
  const at = (e.target as HTMLElement).closest<HTMLElement>('[data-value]')?.dataset.value;
  active = 'values';
  pickedIds = { keys: new Set() };
  pickedValues = at === undefined ? { keys: new Set() } : T.pick(pickedValues, T.valuesOf(value()).map((_, i) => i), Number(at), how(e));
  showPicked();
});
// Anywhere but in the two halves nothing stays selected.
document.addEventListener('mousedown', (e) => { if (!(e.target as HTMLElement).closest('#browser, #content')) unpick(); });
/** The keys for what is selected; whether it was one. */
function pickedKey(e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'a') {
    if (active === 'list') pickedIds = { keys: new Set(shown), from: shown[0] };
    else pickedValues = { keys: new Set(T.valuesOf(value()).keys()), from: 0 };
    showPicked();
    return true;
  }
  if (e.key === 'Escape') { unpick(); return true; }
  if (isDelete(e)) {
    if (active === 'values' && pickedValues.keys.size) removeSelected();
    else if (active === 'list') removeIds(listPicked());
    return true;
  }
  if (e.key === 'Enter' && active === 'list' && !onControl(e)) { addIds(listPicked().filter(addable)); return true; }
  if (e.key === 'F2' && active === 'values' && pickedValues.keys.size === 1) { editing = [...pickedValues.keys][0]; renderValues(); return true; }
  return false;
}

/** Whether the values are shown in one line each. It stays for the next tag. */
let compact = false;
try { compact = localStorage.getItem('compact') === '1'; } catch { /* Without it, every tag starts in full. */ }
const output = h('pre', { class: 'output' });
app.append(top, issuesBox, lostBar, problemBar, banner, body, h('details', { class: 'output-box' }, h('summary', {}, 'JSON'), output));

function render() {
  problems = file.error || draft === null ? [] : T.problemsOf(draft, self(), graph(), known, there?.complete ?? { ids: false, tags: false });
  renderTop();
  renderBanner();
  renderBrowser();
  renderValues();
}

let problems: T.Problem[] = [];
const chain = (way: string[]) => way.map((x) => '#' + x.replace(/^minecraft:/, '')).join(' → ');
function say(p: T.Problem): string {
  switch (p.kind) {
    case 'id': return tr('tag.badId');
    case 'twice': return tr('tag.twice');
    case 'missing': return tr('tag.missing', registryName());
    case 'elsewhere': return tr('tag.elsewhere');
    case 'circle': return tr('tag.circle', chain(p.way!));
    case 'below': return tr('tag.circleBelow', chain(p.way!));
  }
}
function renderTop() {
  const versions = raw.registries.versions.map((v) => v.id).reverse();
  const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'),
    onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
  h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
  pick.value = file.choice.setting;
  const d = dirty(), lost = !!file.error, errors = problems.some((p) => p.severity === 'error');
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    draft === null || lost ? '' : h('button', { type: 'button', class: `state ${!problems.length ? 'good' : errors ? 'bad' : 'warn'}`, disabled: !problems.length, 'aria-expanded': String(showIssues && problems.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, problems.length ? tr('enchant.problems', problems.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, 'Minecraft', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || lost, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || lost, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving || lost, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = draft === null ? '' : JSON.stringify(draft, null, 2);
  issuesBox.hidden = !showIssues || !problems.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...problems.slice(0, 50).map((p) => h('li', { class: 'sev-' + p.severity },
    h('button', { type: 'button', class: 'link', onclick: () => valuesBox.querySelector(`[data-value="${p.index}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, T.idOf(T.valuesOf(value())[p.index]) || String(p.index)), ' ', say(p)))));
}
function renderBanner() {
  banner.hidden = !conflict;
  banner.textContent = conflict ? tr('enchant.conflict') : '';
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !file.error;
  document.body.classList.toggle('is-lost', !!file.error);
  body.inert = !!file.error;
}

// ---- the registry ----------------------------------------------------------------------------------------

const spaceOf = (id: string) => id.replace(/^#/, '').split(':')[0];
let present = new Set<string>();
/** Those that are listed now. */
let shown: string[] = [];
const addable = (id: string) => !present.has(id) && !(T.isTag(id) && around.has(id.slice(1)));
const iconButton = (name: string, title: string, onclick: () => void, more: Record<string, unknown> = {}) => { const b = h('button', { type: 'button', class: 'icon', title, 'aria-label': title, onclick, ...more }); b.append(icon(name)); return b; };

function renderBrowser() {
  const scroll = listBox.scrollTop;
  present = new Set(T.valuesOf(value()).map((v) => T.named(T.idOf(v))));
  const all = [...resources, ...tagIds], spaces = [...new Set(all.map(spaceOf))].sort();
  browserHead.replaceChildren(h('h2', {}, tr('tag.browser'), there ? h('code', { title: tr('tag.registryTip') }, there.registry) : undefined),
    iconButton('filter', tr('tag.filter'), () => { filterOpen = !filterOpen; renderBrowser(); }, { 'aria-expanded': String(filterOpen), 'aria-pressed': String(hideAdded || hiddenSpaces.size > 0) }),
    ...(filterOpen ? [h('div', { class: 'filter-menu' },
      h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: hideAdded, onchange: (e: Event) => { hideAdded = (e.target as HTMLInputElement).checked; renderBrowser(); } }), tr('tag.hideAdded')),
      h('h4', {}, tr('tag.namespaces')),
      ...spaces.map((s) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !hiddenSpaces.has(s), onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) hiddenSpaces.delete(s); else hiddenSpaces.add(s); renderBrowser(); } }), s)))] : []));
  search.placeholder = tr('tag.search');
  search.setAttribute('aria-label', tr('tag.search'));
  const mode = (key: typeof show_, text: string) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(show_ === key), onclick: () => { show_ = key; renderBrowser(); listBox.scrollTop = 0; } }, text);
  modes.replaceChildren(mode('all', tr('tag.all')), mode('ids', registryName() || tr('tag.resources')), mode('tags', tr('tag.tags')));
  shown = T.search(all.filter((id) => (show_ === 'all' || T.isTag(id) === (show_ === 'tags')) && !hiddenSpaces.has(spaceOf(id)) && !(hideAdded && present.has(id))), query, there?.names ?? {});
  const free = shown.filter(addable);
  bulk.replaceChildren(h('span', { class: 'hint grow' }, tr('tag.found', shown.length)), addPicked, h('button', { type: 'button', class: 'secondary small', disabled: !free.length, title: tr('tag.addAllTip'), onclick: () => addIds(free) }, tr('tag.addAll', free.length)));
  listBox.replaceChildren(...(!there ? [h('p', { class: 'hint' }, tr('tag.loading'))] : shown.length ? shown.map(row) : [h('p', { class: 'hint' }, all.length ? tr('component.noResults') : tr('tag.nothing'))]));
  listBox.scrollTop = scroll;
  showPicked();
  find.refresh();
}
function row(id: string): HTMLElement {
  const has = present.has(id), loops = T.isTag(id) && around.has(id.slice(1)), name = there?.names[id];
  const title = has ? tr('tag.remove') : loops ? tr('tag.wouldCircle') : tr('tag.add');
  const mark = h('button', { type: 'button', class: 'mark', title, 'aria-label': title, disabled: loops && !has, onclick: () => { if (has) removeIds([id]); else addIds([id]); } }, loops && !has ? undefined : has ? '✓' : '+');
  if (loops && !has) mark.append(icon('loop'));
  return h('div', { class: `resource${T.isTag(id) ? ' is-tag' : ''}${has ? ' added' : ''}${loops && !has ? ' no' : ''}`, 'data-id': id, title: `${id}\n${title}` },
    face(id), h('span', { class: 'id' }, T.isTag(id) ? id : id.replace(/^minecraft:/, '')), name ? h('small', {}, name) : undefined, mark);
}

// ---- what is in the tag ----------------------------------------------------------------------------------

/** The value whose ID is typed; -1 for a new one. */
let editing: number | undefined;
let dragged: number | undefined;
function idField(id: string, done: (id: string | undefined) => void): HTMLElement {
  // Taken with Enter, Tab or a click on a suggestion; one that is left is given up.
  let taken = false, over = false;
  const finish = (x: string | undefined) => { if (over) return; over = true; editing = undefined; done(x); };
  const box = combo(id, () => [...resources, ...tagIds].map((x) => ({ value: write(x), hint: there?.names[x] })), { class: 'id-field', placeholder: tr('tag.customHint'), 'aria-label': tr('tag.customHint'), onvalue: (v: string, d: boolean) => { if (d && taken) finish(v.trim() || undefined); } });
  const input = box.querySelector('input')!;
  box.addEventListener('keydown', (e) => { taken = e.key === 'Enter' || e.key === 'Tab'; if (e.key === 'Escape') finish(undefined); }, true);
  box.querySelector('.popup')!.addEventListener('mousedown', () => { taken = true; }, true);
  input.addEventListener('blur', () => setTimeout(() => finish(undefined)));
  setTimeout(() => input.focus());
  return box;
}
function card(v: Val, i: number): HTMLElement {
  const written_ = T.idOf(v), id = T.named(written_), tag = T.isTag(id), own = problems.filter((p) => p.index === i), required = T.isRequired(v);
  const worst = own.some((p) => p.severity === 'error') ? ' has-error' : own.length ? ' has-warning' : '';
  const el: HTMLElement = h('article', { class: `value${tag ? ' is-tag' : ''}${worst}`, 'data-value': String(i), 'data-of': id, draggable: editing !== i,
    ondragstart: (e: DragEvent) => { dragged = i; e.dataTransfer?.setData('text/plain', written_); el.classList.add('dragged'); },
    ondragend: () => { dragged = undefined; el.classList.remove('dragged'); },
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
      const to = i + (el.classList.contains('drop-after') ? 1 : 0), from = pickedValues.keys.has(dragged) ? [...pickedValues.keys] : [dragged];
      dragged = undefined;
      el.classList.remove('drop-after', 'drop-before');
      const done = T.move(draft as Val, from, to);
      apply(done.tag);
      active = 'values';
      pickedIds = { keys: new Set() };
      pickedValues = { keys: new Set(done.at), from: done.at[0] };
      showPicked();
    } });
  const grip = h('span', { class: 'grip', title: tr('tag.drag') });
  grip.append(icon('grip'));
  const box = h('input', { type: 'checkbox', checked: required, title: tr('tag.required'), 'aria-label': tr('tag.required'), onchange: () => {
    // Of one of several that are selected, it is for all of them.
    const all = pickedValues.keys.has(i) ? pickedValues.keys : new Set([i]);
    setValues(T.valuesOf(value()).map((x, n) => (all.has(n) ? T.valueFor(T.idOf(x), box.checked, x) : x)));
  } });
  const files = there?.files ?? [], remove = h('button', { type: 'button', class: 'icon danger', title: tr('tag.remove'), 'aria-label': tr('tag.remove'), onclick: () => removeAt(i) }, '✕');
  const name = editing === i ? idField(written_, (x) => { if (x && x !== written_) replaceAt(i, T.valueFor(x, required, v)); else renderValues(); })
    : h('span', { class: 'id', title: `${written_}\n${tr('tag.edit')}`, ondblclick: () => { editing = i; renderValues(); } }, (compact && !tag ? written_.replace(/^minecraft:/, '') : written_) || '?');
  if (compact) {
    el.append(h('div', { class: 'value-line' }, grip, name,
      ...own.map((p) => h('span', { class: `sev-icon sev-${p.severity}`, title: say(p) }, p.severity === 'error' ? '✖' : '▲')), box, remove));
    return el;
  }
  el.append(h('div', { class: 'value-line' }, grip, face(id), name, remove),
  h('div', { class: 'value-line sub' }, h('span', { class: 'kind' }, tag ? tr('tag.reference') : there?.names[id] ?? registryName()),
    tag && files.includes(id.slice(1)) ? h('button', { type: 'button', class: 'link small', onclick: () => send({ type: 'openTag', id: id.slice(1) }) }, tr('tag.open')) : undefined,
    !tag && there && LINKS[there.registry] && isId(id) ? h('button', { type: 'button', class: 'link small', title: tr('component.editInTip'), onclick: () => send({ type: 'editTag', path: ['values', i], registry: FILE + there!.registry, id }) }, tr('component.editIn', LINKS[there.registry].name)) : undefined,
    h('span', { class: 'grow' }), h('label', { class: 'switch', title: tr('tag.requiredTip') }, box, tr('tag.required'))),
  ...own.map((p) => h('div', { class: `issue sev-${p.severity}` }, h('span', { class: 'sev-icon' }, p.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, say(p)),
    ['missing', 'elsewhere'].includes(p.kind) ? h('button', { type: 'button', class: 'secondary small', onclick: () => replaceAt(i, T.valueFor(written_, false, v)) }, tr('tag.makeOptional')) : undefined)));
  return el;
}
function renderValues() {
  const values = T.valuesOf(value()), scroll = valuesBox.scrollTop;
  valuesHead.replaceChildren(h('h2', {}, tr('tag.values')), h('span', { class: 'hint' }, tr('tag.count', values.length)),
    iconButton('compact', tr('tag.compact'), () => { compact = !compact; try { localStorage.setItem('compact', compact ? '1' : '0'); } catch { /* Only for this page then. */ } renderValues(); }, { 'aria-pressed': String(compact) }));
  valuesBox.classList.toggle('compact', compact);
  // The places are of other values once some before them came, went or moved.
  const ids = values.map(T.idOf);
  if (!placed.every((x, i) => x === ids[i])) pickedValues = { keys: new Set() };
  placed = ids;
  const replace = h('input', { type: 'checkbox', checked: isObj(draft) && draft.replace === true, onchange: () => {
    const { replace: _, ...rest } = isObj(draft) ? draft : {};
    apply(replace.checked ? { replace: true, values: [], ...rest } : { ...rest, values });
  } });
  options.replaceChildren(h('label', { class: 'switch', title: tr('tag.replaceTip') }, replace, tr('tag.replace')), h('span', { class: 'grow' }), removePicked,
    h('button', { type: 'button', class: 'secondary small', disabled: !values.length, title: tr('tag.removeAllTip'), onclick: () => setValues([]) }, tr('tag.removeAll', values.length)));
  valuesBox.replaceChildren(...values.map(card),
    editing === -1 ? h('article', { class: 'value' }, h('div', { class: 'value-line' }, idField('', (x) => { if (x) addIds([T.named(x)]); renderValues(); })))
      : h('button', { type: 'button', class: 'custom', onclick: () => { editing = -1; renderValues(); valuesBox.scrollTop = valuesBox.scrollHeight; } }, '+ ' + tr('tag.custom')));
  valuesBox.scrollTop = scroll;
  showPicked();
  find.refresh();
}

// ---- messages --------------------------------------------------------------------------------------------

const fromFile = (next: FileState): Val | null => (isObj(next.saved as Val) ? clone(next.saved as Val) : null);
const ask = () => send({ type: 'resources', version: version() });
/** Other files may have changed while the window was away. */
window.addEventListener('focus', () => { if (file) ask(); });

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    showProblem(tr('tag.drawError', e instanceof Error ? e.message : String(e)));
  }
});

/** Whether the tag came: until then the page asks for it again (a message may be lost while the tab moves to its window). */
let started = false;
let seen = '';

function receive(data: ToPage) {
  switch (data.type) {
    case 'pictures':
      void received(data);
      break;
    case 'resources':
      if (data.version !== version() || json(data) === seen) break;
      seen = json(data);
      there = data;
      gather();
      render();
      break;
    case 'tagNamed': {
      // One of the game was copied: the copy is in the tag in its place.
      const i = Number(data.path[1]), v = T.valuesOf(value())[i];
      if (v !== undefined) replaceAt(i, T.valueFor(data.id, T.isRequired(v), v));
      break;
    }
    case 'names':
      names = data.names;
      if (file) { gather(); render(); ask(); }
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
      ask();
      break;
    case 'update': {
      const wasDirty = dirty(), before = file.version;
      file = data;
      uri = data.uri;
      conflict = data.conflict;
      if (file.version !== before) { pictures.clear(); asked = new Set(); there = undefined; ask(); }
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
    case 'saveFailed':
      saving = false;
      renderTop();
      break;
  }
}

document.addEventListener('mousedown', (e) => { if (filterOpen && !browserHead.contains(e.target as Node)) { filterOpen = false; renderBrowser(); } });
undoKeys({ undo: () => { if (file) undo(); }, redo: () => { if (file) redo(); }, now: () => draft });
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); if (file && !file.error) find.open(); return; }
  if (e.key === 'F3' && find.isOpen) { e.preventDefault(); find.step(e.shiftKey ? -1 : 1); return; }
  const typing = e.target instanceof HTMLInputElement && e.target.type !== 'checkbox';
  if (typing || !file || file.error) return;
  if (pickedKey(e)) {
    // VS Code hears the keys at the window and would do its own with them: with Ctrl+A it selects all text of the page.
    e.preventDefault();
    e.stopPropagation();
    getSelection()?.removeAllRanges();
    return;
  }
});

send({ type: 'ready' });
{
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
