/**
 * The page of EnchantER: an enchantment in three tabs (effects, general values, costs), each value drawn with
 * the forms of the item component editor from the definitions of vanilla-mcdoc.
 */
import { setTexts, tr } from '../../item/core/i18n.ts';
import { GameData, setNamespacedIds, type RawData } from '../../item/core/data.ts';
import { Engine, type Issue, type Ref } from '../../item/core/engine.ts';
import { clone, get, isObj, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { h, rich } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { nameTag, form, rawInput, type FormHost } from '../../item/webview/form.ts';
import { compareVersions } from '../../text/versions.ts';
import type { FileState, ToExtension, ToPage } from '../protocol.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

const EFFECTS = 'minecraft:effect_component';
/** Enchantments are data from 1.21. */
const FIRST = '1.21';
type Tab = 'effects' | 'general' | 'costs';
const GENERAL = ['description', 'exclusive_set', 'supported_items', 'primary_items', 'weight', 'max_level', 'anvil_cost', 'slots'];
const COSTS = ['min_cost', 'max_cost'];

let raw: RawData;
let uri = '';
let file: FileState;
let engine: Engine | undefined;
/** The enchantment of the page; it differs from the file while there are unsaved changes. */
let draft: Obj = {};
/** What the file says, or for an empty file the new enchantment it starts as. */
let baseline: Obj = {};
let conflict = false;
let saving = false;
let savedDraft = '';
let tab: Tab = 'general';
let search = '';
let undoStack: Obj[] = [];
let redoStack: Obj[] = [];
const folded = new Set<string>();
/** Text components opened; they start folded, as in the item component editor. */
const openTexts = new Set<string>();
const rawCards = new Set<string>();

const app = document.getElementById('app')!;
const json = (v: unknown) => JSON.stringify(v ?? null);
const dirty = () => json(draft) !== json(baseline);

// ---- the schema ------------------------------------------------------------------------------------------

/** The version the forms are drawn for: that of the datapack, among those the data knows. */
function engineVersion(): string {
  const known = raw.registries.versions.map((v) => v.id);
  const want = compareVersions(file.version, FIRST) < 0 ? FIRST : file.version;
  return known.filter((v) => compareVersions(v, want) <= 0).at(-1) ?? known.at(-1)!;
}
/** What the project names (scoreboards, storages, functions, its files), for the forms to suggest. */
let names: Record<string, string[]> = {};
function getEngine(): Engine {
  const v = engineVersion();
  if (engine?.data.version !== v) engine = new Engine(new GameData(raw, v));
  engine.data.workspace = names;
  return engine;
}
/** The enchantment as the version reads it. */
function rootRef(): Ref {
  const e = getEngine();
  const d = raw.schema.disp['minecraft:resource'].enchantment.find((x) => e.data.active(x)) ?? raw.schema.disp['minecraft:resource'].enchantment[0];
  return { n: d.t, e: { frame: { value: draft } } };
}
function rootFields() {
  const r = getEngine().resolve(rootRef(), draft);
  return r.kind === 'struct' ? r : undefined;
}
/** The effect components of the version, by full ID. */
function effectIds(): string[] {
  const e = getEngine();
  return Object.entries(raw.schema.disp[EFFECTS] ?? {}).filter(([, ds]) => ds.some((d) => e.data.active(d))).map(([k]) => 'minecraft:' + k).sort();
}
const shortId = (id: string) => id.replace(/^minecraft:/, '');
/** The name of an effect component in the language set, or its ID. */
function effectName(id: string): string {
  const key = 'enchant.effect.' + shortId(id);
  const name = tr(key);
  return name === key ? shortId(id) : name;
}
function fieldName(key: string): string {
  const k = 'enchant.field.' + key;
  const name = tr(k);
  return name === k ? key : name;
}

// ---- editing ---------------------------------------------------------------------------------------------

function change(next: Obj, rerender = true) {
  showProblem(undefined);
  if (!goesOn()) undoStack.push(clone(draft) as Obj);
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
  draft = next;
  report();
  if (rerender) render(); else renderTop();
}
function report() {
  const d = dirty();
  send({ type: 'dirty', dirty: d, json: d ? draft : undefined });
  vscode.setState({ uri, pending: d ? draft : undefined, base: file?.text });
}
function undo() {
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push(clone(draft) as Obj);
  draft = prev;
  report();
  render();
}
function redo() {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(clone(draft) as Obj);
  draft = next;
  report();
  render();
}
/** A value typed that the form could not take (an empty or wrong number) is not in the JSON, so say so, as the advancement editor does. */
function complete(): boolean {
  const bad = body.querySelector<HTMLElement>('.invalid');
  if (!bad) return true;
  showProblem(tr('enchant.invalidInputs'));
  bad.scrollIntoView({ block: 'center' });
  bad.focus();
  return false;
}
function save() {
  if (file.error) return;
  if (!saving && !complete()) return;
  if (saving || !dirty()) return;
  saving = true;
  savedDraft = json(draft);
  send({ type: 'save' });
  renderTop();
}

/** Why the page cannot be saved, in red at the top as the recipe editor shows it; until the next change. */
function showProblem(text: string | undefined) {
  problemBar.textContent = text ?? '';
  problemBar.hidden = !text;
}

const host: FormHost = {
  editTag(path, registry, id) { if (complete()) send({ type: 'editTag', path, registry, id }); },
  get engine() { return getEngine(); },
  snbt: false,
  get: (path) => get(draft, path),
  set(path, value, rerender, typing) {
    let next = set(draft, path, value) as Obj;
    // An ID still being typed: only the value changes. Drawing the form again at each key would put a new field
    // in place of the one being typed into (the focus, the suggestions and a Korean syllable being composed are
    // lost), and a type half typed (minecraft:ap) would remove the values of the type there was.
    // When it is chosen, entered or left, the form follows it.
    if (typing) { change(next, false); return; }
    // Another type: what the old one had and the new one has not goes, what the new one needs comes.
    if (path.at(-1) === 'type' && typeof value === 'string') next = fitTo(next, path.slice(0, -1));
    // Left with the value typed and nothing else changed: the form already shows it.
    if (json(next) === json(draft)) return;
    change(next, false);
    // The form is drawn again when its shape changed (a choice, a list); typing keeps it.
    if (rerender) setTimeout(renderBody);
  },
  editPredicate(path, root) { if (complete()) send({ type: 'editPredicate', path, root }); },
};

/** The object at `at` made to fit its type: unknown keys removed, missing required values added (the fixes of the check). */
function fitTo(value: Obj, at: Path): Obj {
  const same = (a: Path, b: Path) => a.length === b.length && a.every((x, i) => String(x) === String(b[i]));
  let next = value;
  for (let pass = 0; pass < 3; pass++) {
    const issues = getEngine().validate({ ...rootRef(), e: { frame: { value: next } } }, next).filter((i) =>
      (i.code === 'missing' && same(i.path, at)) || ((i.code === 'unknown' || i.code === 'key') && i.path.length === at.length + 1 && same(i.path.slice(0, -1), at)));
    if (!issues.length) break;
    for (const i of issues) {
      // Removing is the last fix of an unknown key; adding the only one of a missing value.
      const fix = i.code === 'missing' ? i.fixes?.find((x) => x.preferred) ?? i.fixes?.[0] : i.fixes?.at(-1);
      for (const op of fix?.ops ?? []) next = set(next, op.path, op.value) as Obj;
    }
  }
  return next;
}

// ---- drawing ---------------------------------------------------------------------------------------------

const top = h('header', { id: 'top' });
const tabs = h('div', { class: 'tabs', role: 'tablist' });
const issuesBox = h('div', { id: 'issues' });
const banner = h('div', { class: 'banner', hidden: true });
/** Why the enchantment cannot be edited now: what is written stays, but cannot be changed until it is back. */
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const body = h('main', { id: 'body' });
const output = h('pre', { class: 'output' });
app.append(top, tabs, issuesBox, lostBar, problemBar, banner, body, h('details', { class: 'output-box' }, h('summary', {}, 'JSON'), output));

function render() {
  renderTop();
  renderTabs();
  renderBody();
}

let issues: Issue[] = [];
/** Whether the problems are listed below the header: they are not said beside the values here. */
let showIssues = true;
function renderTop() {
  const versions = raw.registries.versions.map((v) => v.id).filter((v) => compareVersions(v, FIRST) >= 0).reverse();
  const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'),
    onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
  h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
  pick.value = file.choice.setting;
  const d = dirty();
  issues = file.error ? [] : getEngine().validate(rootRef(), draft).filter((i) => i.severity !== 'info');
  const errors = issues.some((i) => i.severity === 'error');
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    file.error ? '' : h('button', { type: 'button', class: `state ${!issues.length ? 'good' : errors ? 'bad' : 'warn'}`, disabled: !issues.length, 'aria-expanded': String(showIssues && issues.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, issues.length ? tr('enchant.problems', issues.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, 'Minecraft', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = JSON.stringify(draft, null, 2);
  issuesBox.hidden = !showIssues || !issues.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...[...issues].sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error')).slice(0, 30)
    .map((i) => h('li', { class: 'sev-' + i.severity }, h('code', {}, i.path.join('.') || '/'), ' ', i.message))));
}

function renderTabs() {
  const count = Object.keys(isObj(draft.effects) ? draft.effects : {}).length;
  const item = (id: Tab, label: string) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; render(); } }, label);
  tabs.replaceChildren(item('general', tr('enchant.tab.general')), item('costs', tr('enchant.tab.costs')), item('effects', tr('enchant.tab.effects') + (count ? ` (${count})` : '')));
}

function renderBody() {
  banner.hidden = !conflict && compareVersions(file.version, FIRST) >= 0;
  banner.textContent = conflict ? tr('enchant.conflict') : tr('enchant.beforeVersion', file.version);
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !file.error;
  document.body.classList.toggle('is-lost', !!file.error);
  body.inert = !!file.error;
  // Never read: nothing to show.
  if (file.error && !Object.keys(draft).length) { body.replaceChildren(); return; }
  const r = rootFields();
  if (!r) { body.replaceChildren(rawInput(host, [], draft)); return; }
  // The effects with the list of those there are beside them, as the components of the item component editor.
  // A new drawing of the same tab stays where it was scrolled to (as the item component editor does).
  const same = drawnTab === tab;
  const scroll = same ? (document.getElementById('cards') ?? body).scrollTop : 0;
  const sideScroll = same ? document.getElementById('side-list')?.scrollTop ?? 0 : 0;
  body.classList.toggle('with-side', tab === 'effects');
  if (tab === 'effects') {
    const cards = h('div', { id: 'cards' }, ...effectsTab(r));
    body.replaceChildren(effectSide(r), cards);
    cards.scrollTop = scroll;
    const side = document.getElementById('side-list');
    if (side) side.scrollTop = sideScroll;
  } else {
    body.replaceChildren(...fieldsTab(r, tab === 'general' ? GENERAL : COSTS));
    body.scrollTop = scroll;
  }
  drawnTab = tab;
  renderTop();
}
/** The tab the body was last drawn for. */
let drawnTab: Tab | undefined;

type Struct = NonNullable<ReturnType<typeof rootFields>>;

/** One card for each effect component, as the cards of the item component editor. */
function effectsTab(r: Struct): HTMLElement[] {
  const f = r.fields.find((x) => x.key === 'effects');
  if (!f) return [h('p', { class: 'hint' }, tr('enchant.noEffects'))];
  const effects: Obj = isObj(draft.effects) ? draft.effects : {};
  const map = getEngine().resolve(f.type, effects);
  const cards = Object.keys(effects).map((key) => {
    const p: Path = ['effects', key];
    const d = map.kind === 'struct' ? getEngine().dynFor(map, key) ?? map.dyn[0] : undefined;
    const known = !!raw.schema.disp[EFFECTS]?.[shortId(key)];
    const isRaw = rawCards.has(key) || !d || !known;
    const isFolded = folded.has(key);
    const tool = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `tool ${cls}`, title, onclick }, text);
    return h('article', { class: 'card effect' + (isFolded ? ' collapsed' : ''), 'data-card': key },
      h('div', { class: 'card-head' },
        h('button', { type: 'button', class: 'icon fold', title: isFolded ? tr('component.expand') : tr('component.collapse'), 'aria-expanded': String(!isFolded), onclick: () => { if (isFolded) folded.delete(key); else folded.add(key); renderBody(); } }, isFolded ? '▸' : '▾'),
        h('div', { class: 'card-title' }, h('strong', {}, effectName(key)), h('code', {}, shortId(key))),
        known && d ? tool(isRaw ? tr('component.form') : tr('component.raw'), isRaw ? tr('component.editAsAForm') : tr('component.editTheRawValue'), () => { if (isRaw) rawCards.delete(key); else rawCards.add(key); renderBody(); }) : undefined,
        tool('✕', tr('enchant.removeEffect'), () => change(set(draft, p, undefined) as Obj), 'danger')),
      isFolded ? undefined : h('div', { class: 'card-body' },
        effectDoc(key),
        isRaw ? rawInput(host, p, effects[key]) : form(host, getEngine().dynType(d!, key), p)));
  });
  return cards.length ? cards : [h('p', { class: 'hint' }, tr('enchant.noEffectsYet'))];
}

/** The key an effect has in the file, whether it is written with minecraft: or not. */
function effectKey(id: string): string | undefined {
  const effects: Obj = isObj(draft.effects) ? draft.effects : {};
  return id in effects ? id : shortId(id) in effects ? shortId(id) : undefined;
}

/**
 * Adds an effect. Unlike an item, which has a component once, an enchantment may have an effect more than once:
 * most effects are lists, and one more goes at the end. An effect that is one value is there once.
 */
function addEffect(r: Struct, id: string) {
  const f = r.fields.find((x) => x.key === 'effects');
  if (!f) return;
  const e = getEngine();
  const map = e.resolve(f.type, (isObj(draft.effects) ? draft.effects : {}) as Val);
  if (map.kind !== 'struct') return;
  const d = e.dynFor(map, id) ?? map.dyn[0];
  if (!d) return;
  const type = e.dynType(d, id);
  const key = effectKey(id);
  folded.delete(key ?? id);
  if (key === undefined) { change(set(draft, ['effects', id], e.generate(type)) as Obj); return scrollToCard(id); }
  const now = (draft.effects as Obj)[key];
  const t = e.resolve(type, now);
  if (t.kind === 'list' && Array.isArray(now)) change(set(draft, ['effects', key, now.length], e.generate(t.item)) as Obj);
  scrollToCard(key);
}
function scrollToCard(key: string) {
  setTimeout(() => document.querySelector(`[data-card="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}

/** The effects of the version, as the list of components of the item component editor: a click adds one. */
function effectSide(r: Struct): HTMLElement {
  const q = search.trim().toLowerCase();
  const e = getEngine();
  const rows = effectIds().filter((id) => !q || [id, effectName(id)].some((s) => s.toLowerCase().includes(q))).map((id) => {
    const key = effectKey(id);
    const value = key === undefined ? undefined : (draft.effects as Obj)[key];
    const count = Array.isArray(value) ? value.length : value === undefined ? 0 : 1;
    const doc = (raw.schema.disp[EFFECTS]?.[shortId(id)]?.find((x) => e.data.active(x)) as { d?: string } | undefined)?.d ?? '';
    return h('div', { class: `comp${count ? ' on' : ''}`, 'data-comp': id },
      h('button', { type: 'button', class: 'comp-main', title: `${id}${doc ? '\n' + doc : ''}\n\n${count ? tr('enchant.addAnother') : tr('enchant.addEffect')}`, onclick: () => addEffect(r, id) },
        h('span', { class: 'comp-name' }, effectName(id)), h('span', { class: 'comp-id' }, shortId(id))),
      count > 1 ? h('span', { class: 'count-badge', title: tr('enchant.times', count) }, '×' + count) : undefined,
      count ? h('button', { type: 'button', class: 'icon', title: tr('enchant.removeEffect'), onclick: () => change(set(draft, ['effects', key!], undefined) as Obj) }, '✕') : undefined);
  });
  const input = h('input', { type: 'search', placeholder: tr('enchant.searchEffects'), 'aria-label': tr('enchant.searchEffects'), value: search,
    oninput: (ev: Event) => { search = (ev.target as HTMLInputElement).value; const list = document.getElementById('side-list'); if (list) list.replaceChildren(...effectSide(r).querySelector('#side-list')!.childNodes); } });
  return h('nav', { id: 'side', 'aria-label': tr('enchant.tab.effects') },
    h('div', { class: 'side-head' }, input),
    h('div', { id: 'side-list' }, h('h3', {}, tr('enchant.effectList')), ...(rows.length ? rows : [h('p', { class: 'hint' }, tr('component.noResults'))])));
}

/** What the definitions say of an effect component. */
function effectDoc(key: string): HTMLElement | undefined {
  const d = raw.schema.disp[EFFECTS]?.[shortId(key)]?.find((x) => getEngine().data.active(x));
  const doc = (d as { d?: string } | undefined)?.d;
  return doc ? h('div', { class: 'desc' }, ...rich(doc)) : undefined;
}

/** The values of a tab: each with its name, its key and its form. */
function fieldsTab(r: Struct, keys: string[]): HTMLElement[] {
  return keys.map((key) => {
    const f = r.fields.find((x) => x.key === key);
    if (!f) return undefined;
    const has = Object.prototype.hasOwnProperty.call(draft, key);
    const p: Path = [key];
    const remove = f.optional && has ? h('button', { type: 'button', class: 'icon danger', title: tr('component.removeValue', key), onclick: () => change(set(draft, p, undefined) as Obj) }, '✕') : undefined;
    const content = has
      ? form(host, f.type, p)
      : h('button', { type: 'button', class: f.optional ? 'chip' : 'primary small', onclick: () => change(set(draft, p, getEngine().generate(f.type)) as Obj) }, f.optional ? '+ ' + key : tr('component.fillInRequiredValue', key));
    // The description is a text component: the text component editor edits it best.
    const textER = key === 'description' && has ? h('button', { type: 'button', class: 'secondary textER', title: tr('enchant.editInTextERTip'), onclick: () => send({ type: 'editDescription' }) }, tr('enchant.editInTextER')) : undefined;
    // As in the item component editor: a text component starts folded, with its TextER button there anyway.
    const isText = key === 'description' && has;
    const isFolded = isText ? !openTexts.has(key) : folded.has('field:' + key);
    const toggle = () => {
      if (isText) { if (isFolded) openTexts.add(key); else openTexts.delete(key); }
      else if (isFolded) folded.delete('field:' + key); else folded.add('field:' + key);
      renderBody();
    };
    return h('section', { class: 'card field-card' + (isFolded ? ' collapsed' : '') },
      h('div', { class: 'card-head' },
        h('button', { type: 'button', class: 'icon fold', title: isFolded ? tr('component.expand') : tr('component.collapse'), 'aria-expanded': String(!isFolded), onclick: toggle }, isFolded ? '▸' : '▾'),
        h('div', { class: 'card-title' }, h('strong', {}, fieldName(key)), h('code', {}, key), f.optional ? undefined : h('span', { class: 'required', title: tr('component.required') }, '*')),
        remove),
      isFolded ? undefined : h('div', { class: 'card-body' }, f.desc ? h('div', { class: 'desc' }, ...rich(f.desc)) : undefined, content),
      textER ? h('div', { class: 'card-foot' }, textER) : undefined);
  }).filter((x): x is HTMLElement => !!x);
}

// ---- messages --------------------------------------------------------------------------------------------

/** The file as the page starts from: what it has, or for an empty file a new enchantment. */
function fromFile(next: FileState): Obj {
  if (isObj(next.saved as Val)) return clone(next.saved as Val) as Obj;
  const made = getEngine().generate(rootRef());
  return isObj(made) ? made : {};
}

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    body.replaceChildren(h('div', { class: 'empty' }, tr('enchant.drawError', e instanceof Error ? e.message : String(e))));
  }
});

/** Whether the enchantment came: until then the page asks for it again (a message may be lost while the tab moves to its window). */
let started = false;

function receive(data: ToPage) {
  switch (data.type) {
    case 'names':
      names = data.names;
      if (engine) engine.data.workspace = names;
      break;
    case 'init': {
      started = true;
      setTexts(data.texts.lang as never, data.texts.own, data.texts.english);
      document.documentElement.lang = data.texts.lang.split('_')[0];
      setNamespacedIds(data.namespacedIds);
      raw = data.raw;
      uri = data.uri;
      file = data;
      conflict = data.conflict;
      baseline = fromFile(data);
      draft = data.pending !== undefined && isObj(data.pending as Val) ? clone(data.pending as Val) as Obj : clone(baseline) as Obj;
      undoStack = [];
      redoStack = [];
      report();
      render();
      break;
    }
    case 'update': {
      file = data;
      conflict = data.conflict;
      // What was there stays on the page until it is back.
      if (file.error) { render(); break; }
      // Without unsaved changes the page follows the file.
      if (!dirty() || !conflict) {
        const wasDirty = dirty();
        baseline = fromFile(data);
        if (!wasDirty) { draft = clone(baseline) as Obj; undoStack = []; redoStack = []; }
        report();
      }
      render();
      break;
    }
    case 'saved':
      saving = false;
      file = data;
      conflict = false;
      baseline = fromFile(data);
      // Changed while it was written: those changes stay, unsaved.
      if (json(draft) === savedDraft) draft = clone(baseline) as Obj;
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
});

send({ type: 'ready' });
{
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
