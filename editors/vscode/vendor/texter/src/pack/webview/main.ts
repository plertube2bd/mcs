/**
 * The page of FiltER: the kinds of files of the game are in a list at the left, as the components of the item component
 * editor, and those that are hidden as cards. Rules written in another way have cards with their patterns.
 */
import { setTexts, tr } from '../../item/core/i18n.ts';
import type { RegistryFile } from '../../extraRegistries.ts';
import type { RawData } from '../../item/core/data.ts';
import { clone, isObj, type Obj } from '../../item/core/value.ts';
import { combo, h, refocus } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { formatOf, formatText, type Kind, type Version } from '../core.ts';
import { bundledIds, type Files, filesOf, folderPattern, foldersOf, hasFilter, hidden, rangeOf, readRule, rule, rulesOf, versionFor, withRules } from '../filter.ts';
import type { FileState, ToExtension, ToPage } from '../protocol.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

let raw: RawData;
let file: FileState;
let uri = '';
/** The whole pack.mcmeta. It differs from the file while there are unsaved changes. */
let draft: Obj = {};
let baseline: Obj = {};
let conflict = false;
let saving = false;
let savedDraft = '';
let undoStack: Obj[] = [];
let redoStack: Obj[] = [];
let showIssues = false;
let search = '';
/** How many of the files found are drawn; more follow where the list is scrolled to its end. */
let drawn = 100;
/** The kind of the pack: chosen on the page, or told by its folders. */
let chosenKind: Kind | undefined;
let toldKind: Kind | undefined;
let versions: Version[] = [];
let lists: RegistryFile = {};
/** Lists that were asked for; null while they are on the way, undefined when they could not be fetched. */
const fetched = new Map<string, string[] | null | undefined>();
/** Kinds whose cards are open although nothing of them is hidden yet, and cards that are folded. */
let open = new Set<string>();
let folded = new Set<string>();

const json = (v: unknown) => JSON.stringify(v ?? null);
const dirty = () => json(draft) !== json(baseline);
const rules = () => rulesOf(draft);
const range = () => rangeOf(draft);
/** Told by the folders or the rules; a data pack where nothing tells. */
const kind = (): Kind => chosenKind ?? toldKind ?? (rules().some((r) => readRule(r, 'resource')) ? 'resource' : 'data');
const version = (): Version | undefined => { const r = range(); return r && versions.length ? versionFor(versions, kind(), r) : undefined; };

const nameOf = (f: Files): string => ({
  recipe: tr('filter.recipe'), advancement: tr('filter.advancement'), loot_table: tr('filter.lootTable'), enchantment: tr('filter.enchantment'), villager_trade: tr('filter.villagerTrade'),
  damage_type: tr('filter.damageType'), structure: tr('filter.structure'), 'tag/item': tr('filter.itemTag'), 'tag/block': tr('filter.blockTag'), 'tag/entity_type': tr('filter.entityTag'),
  texture: tr('filter.texture'), model: tr('filter.model'), item_definition: tr('filter.itemModel'), block_definition: tr('filter.blockState'), sound: tr('filter.sound'), font: tr('filter.font'), lang: tr('filter.language'),
})[f.list] ?? f.list;
const folderName = (f: Files) => folderPattern(f, kind(), range() ?? [Infinity, Infinity]).replace('?', '') + '/';

/** The files of the game of a kind: those of the extension, or fetched ones. Null while they are on the way. */
function idsOf(f: Files): string[] | null | undefined {
  const v = version();
  if (!v) return versions.length ? undefined : null;
  const own = bundledIds({ versions: raw.registries.versions, reg: { ...raw.registries.reg, ...lists } }, v, f.list);
  if (f.unlisted || (own && !v[3])) return own;
  const key = `${v[0]} ${f.list}`;
  if (!fetched.has(key)) { fetched.set(key, null); send({ type: 'files', version: v[0], list: f.list }); }
  const got = fetched.get(key);
  return got === undefined ? own : got;
}

// ---- editing ---------------------------------------------------------------------------------------------

function apply(next: Obj) {
  if (json(next) === json(draft)) return;
  showProblem(undefined);
  if (!goesOn()) undoStack.push(clone(draft));
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
  draft = next;
  report();
}
const setRules = (next: unknown[]) => apply(withRules(draft, next) as Obj);
function report() {
  const d = dirty();
  send({ type: 'dirty', dirty: d, json: d ? draft : undefined });
  vscode.setState({ uri, pending: d ? draft : undefined, base: file?.text, kind: chosenKind });
}
function travel(from: Obj[], to: Obj[]) {
  if (file.error || !from.length) return;
  to.push(clone(draft));
  draft = from.pop()!;
  report();
  render();
}
const undo = () => travel(undoStack, redoStack);
const redo = () => travel(redoStack, undoStack);

const isOf = (r: unknown, f: Files) => readRule(r, kind())?.files === f;
const chosenOf = (f: Files) => rules().flatMap((r) => { const x = readRule(r, kind()); return x?.files === f ? [x.chosen] : []; });
/** Hides something more of a kind. All of it has the rest in it, and a folder its files. */
function hide(f: Files, what: string) {
  const covers = (a: string, b: string) => a === '' || a === b || (a.endsWith('/') && b.startsWith(a));
  if (chosenOf(f).some((x) => covers(x, what))) return;
  open.add(f.list);
  folded.delete(f.list);
  setRules([...rules().filter((r) => { const x = readRule(r, kind()); return !(x?.files === f && covers(what, x.chosen)); }), rule(f, kind(), range()!, what)]);
}
function show(f: Files, what: string) {
  open.add(f.list);
  setRules(rules().filter((r) => { const x = readRule(r, kind()); return !(x?.files === f && x.chosen === what); }));
}
/** Takes a card away, with all of its rules. */
function removeKind(f: Files) {
  open.delete(f.list);
  setRules(rules().filter((r) => !isOf(r, f)));
  render();
}

function save() {
  if (file.error || saving || !dirty()) return;
  if (issues().some((x) => x.bad)) { showIssues = true; render(); showProblem(tr('enchant.invalidInputs')); return; }
  saving = true;
  savedDraft = json(draft);
  send({ type: 'save' });
  renderTop();
}
function showProblem(text: string | undefined) {
  problemBar.textContent = text ?? '';
  problemBar.hidden = !text;
}

// ---- problems --------------------------------------------------------------------------------------------

const badPattern = (v: unknown) => { if (v === undefined) return false; if (typeof v !== 'string') return true; try { new RegExp(v); return false; } catch { return true; } };
interface Problem { at: number; text: string; bad?: boolean; fix?: () => void; fixText?: string }
/** What is wrong with a rule. */
function problemOf(r: unknown, at: number): Problem | undefined {
  const read = readRule(r, kind()), now = range();
  if (read) {
    if (!now || read.folder === folderPattern(read.files, kind(), now)) return undefined;
    return { at, text: tr('filter.otherFolder', folderPattern(read.files, kind(), now).replace('s?', '(s)') + '/'), fixText: tr('filter.fixFolder'),
      fix: () => { setRules(rules().map((x) => { const y = readRule(x, kind()); return y ? rule(y.files, kind(), now, y.chosen) : x; })); render(); } };
  }
  if (!isObj(r as never)) return { at, text: tr('filter.noRule'), bad: true };
  const { namespace, path } = r as Record<string, unknown>;
  if (badPattern(namespace) || badPattern(path)) return { at, text: tr('filter.badPattern'), bad: true };
  if ((!namespace || namespace === '^') && (!path || path === '^')) return { at, text: tr('filter.hidesAll') };
  return undefined;
}
const issues = (): Problem[] => rules().flatMap((r, i) => problemOf(r, i) ?? []);

// ---- the page --------------------------------------------------------------------------------------------

const app = document.getElementById('app')!;
const top = h('header', { id: 'top' });
const issuesBox = h('div', { id: 'issues', hidden: true });
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const banner = h('div', { class: 'banner', hidden: true });
const sideList = h('div', { id: 'side-list' });
sideList.addEventListener('scroll', () => {
  if (sideList.querySelectorAll('.found').length < drawn || sideList.scrollTop + sideList.clientHeight < sideList.scrollHeight - 200) return;
  drawn += 200;
  renderSide();
});
const searchBox = h('input', { type: 'search', oninput: () => { search = searchBox.value; drawn = 100; renderSide(); sideList.scrollTop = 0; } });
const side = h('nav', { id: 'side' }, h('div', { class: 'side-head' }, searchBox), sideList);
const cards = h('div', { id: 'cards' });
const body = h('main', { id: 'body' }, side, cards);
const output = h('pre', { class: 'output' });
app.append(top, issuesBox, lostBar, problemBar, banner, body, h('details', { class: 'output-box' }, h('summary', {}, 'JSON'), output));

function render() {
  renderTop();
  renderSide();
  renderCards();
}

function renderTop() {
  const d = dirty(), lost = !!file.error, list = lost ? [] : issues(), v = version();
  const pick = h('select', { class: 'version', title: tr('pack.chooseKind'), 'aria-label': tr('pack.chooseKind'), disabled: lost,
    onchange: () => { chosenKind = pick.value as Kind; open = new Set(); report(); render(); } },
  h('option', { value: 'data' }, tr('pack.dataPack')), h('option', { value: 'resource' }, tr('pack.resourcePack')));
  pick.value = kind();
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    lost ? '' : h('button', { type: 'button', class: `state ${!list.length ? 'good' : list.some((x) => x.bad) ? 'bad' : 'warn'}`, disabled: !list.length, 'aria-expanded': String(showIssues && list.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, list.length ? tr('enchant.problems', list.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, v ? `Minecraft ${v[0]} (${formatText(formatOf(v, kind()))})` : '', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || lost, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || lost, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving || lost, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = JSON.stringify(draft, null, 2);
  issuesBox.hidden = !showIssues || !list.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...list.map((x) => h('li', { class: x.bad ? 'sev-error' : 'sev-warning' }, x.text))));

  const r = range(), old = !!r && !hasFilter(kind(), r);
  banner.hidden = lost || (!conflict && !!r && !old);
  banner.replaceChildren(...(!r ? [tr('filter.noVersion'), h('button', { type: 'button', class: 'secondary small', onclick: () => send({ type: 'autoFill' }) }, tr('pack.autoFill'))] : [old ? tr('filter.since') : tr('enchant.conflict')]));
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !lost;
  document.body.classList.toggle('is-lost', lost);
  body.inert = lost || !r || old;
}

const plural = (n: number, all: number) => tr('filter.hides', n.toLocaleString(), all.toLocaleString());

/** The kinds of files; with something typed, also the files that have it. */
function renderSide() {
  const q = search.trim().toLowerCase(), scroll = sideList.scrollTop;
  side.setAttribute('aria-label', tr('filter.files'));
  searchBox.placeholder = tr('filter.search');
  searchBox.setAttribute('aria-label', tr('filter.search'));
  const all = filesOf(kind(), range() ?? [Infinity, Infinity]);
  const own = rules().filter((r) => !readRule(r, kind())).length;
  const row = (id: string, name: string, about: string, count: number, onclick: () => void, remove?: () => void) => h('div', { class: `comp${count || open.has(id) ? ' on' : ''}`, 'data-comp': id },
    h('button', { type: 'button', class: 'comp-main', title: about, onclick }, h('span', { class: 'comp-name' }, name), h('span', { class: 'comp-id' }, about)),
    count ? h('span', { class: 'count-badge', title: tr('filter.rules', count) }, String(count)) : undefined,
    remove && (count || open.has(id)) ? h('button', { type: 'button', class: 'icon', title: tr('filter.remove'), 'aria-label': tr('filter.remove'), onclick: remove }, '✕') : undefined);
  const out: HTMLElement[] = [];
  const kinds = all.filter((f) => !q || nameOf(f).toLowerCase().includes(q) || folderName(f).includes(q));
  if (kinds.length) out.push(h('h3', {}, tr('filter.files')), ...kinds.map((f) => row(f.list, nameOf(f), folderName(f), chosenOf(f).length, () => openCard(f), () => removeKind(f))));
  if (!q) out.push(h('h3', {}, tr('filter.others')), row('own', tr('filter.ownPattern'), tr('filter.ownPatternAbout'), own, addPattern));
  if (q) {
    const found = all.flatMap((f) => (idsOf(f) ?? []).filter((id) => id.includes(q)).map((id) => ({ f, id }))).sort((a, b) => Number(b.id === q) - Number(a.id === q) || Number(b.id.startsWith(q)) - Number(a.id.startsWith(q)));
    if (found.length) out.push(h('h3', {}, tr('filter.found', found.length.toLocaleString())), ...found.slice(0, drawn).map(({ f, id }) => {
      const on = chosenOf(f).includes(id);
      return h('button', { type: 'button', class: `found${on ? ' on' : ''}`, title: `${folderName(f)}${id}${f.ending}`, 'aria-pressed': String(on), onclick: () => { if (on) show(f, id); else hide(f, id); render(); } },
        h('span', { class: 'comp-name' }, id), h('small', {}, on ? '✓ ' + nameOf(f) : nameOf(f)));
    }));
  }
  sideList.replaceChildren(...(out.length ? out : [h('p', { class: 'hint' }, tr('component.noResults'))]));
  sideList.scrollTop = scroll;
}
function flash(id: string) {
  const card = document.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);
  card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  card?.classList.add('flash');
  return card;
}
function openCard(f: Files) {
  open.add(f.list);
  folded.delete(f.list);
  render();
  // Its suggestions would lie over the card: they open with a click.
  const input = flash(f.list)?.querySelector<HTMLElement>('.combo-input');
  if (input) refocus(input);
}
function addPattern() {
  setRules([...rules(), { namespace: '^minecraft$', path: '^' }]);
  render();
  flash(`rule${rules().length - 1}`)?.querySelector<HTMLInputElement>('[data-path$="path"]')?.focus();
}

function renderCards() {
  const a = document.activeElement as HTMLInputElement | null;
  const focus = a && cards.contains(a) ? a.getAttribute('data-path') : null, caret = focus && a && 'selectionStart' in a ? a.selectionStart : null;
  const scroll = cards.scrollTop;
  const all = filesOf(kind(), range() ?? [Infinity, Infinity]);
  const first = (f: Files) => { const i = rules().findIndex((r) => isOf(r, f)); return i < 0 ? Infinity : i; };
  const list = [
    ...all.filter((f) => open.has(f.list) || chosenOf(f).length).map((f) => ({ at: first(f), card: () => kindCard(f) })),
    ...rules().flatMap((r, i) => (readRule(r, kind()) ? [] : [{ at: i, card: () => patternCard(r, i) }])),
  ].sort((x, y) => (x.at === y.at ? 0 : x.at - y.at));
  cards.replaceChildren(...(list.length ? list.map((x) => x.card()) : [h('div', { class: 'empty' }, h('p', {}, tr('filter.empty')), h('p', { class: 'hint' }, tr('filter.emptyHint')))]));
  cards.scrollTop = scroll;
  if (!focus) return;
  const n = cards.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(focus)}"]`);
  if (n) refocus(n);
  if (n && caret !== null) try { n.setSelectionRange(caret, caret); } catch { /* not a text field */ }
}

const issueRow = (x: Problem) => h('div', { class: `issue sev-${x.bad ? 'error' : 'warning'}` }, h('span', { class: 'sev-icon' }, x.bad ? '✖' : '▲'), h('span', { class: 'grow' }, x.text),
  x.fix ? h('button', { type: 'button', class: 'secondary small', onclick: x.fix }, x.fixText) : undefined);
function frame(id: string, title: string, code: string, about: string, remove: () => void, content: (HTMLElement | undefined)[]): HTMLElement {
  const isFolded = folded.has(id);
  return h('article', { class: 'card effect' + (isFolded ? ' collapsed' : ''), 'data-card': id },
    h('div', { class: 'card-head' },
      h('button', { type: 'button', class: 'icon fold', title: isFolded ? tr('component.expand') : tr('component.collapse'), 'aria-expanded': String(!isFolded), onclick: () => { if (isFolded) folded.delete(id); else folded.add(id); renderCards(); } }, isFolded ? '▸' : '▾'),
      h('div', { class: 'card-title' }, h('strong', {}, title), h('code', {}, code)),
      h('span', { class: 'hides' }, about),
      h('button', { type: 'button', class: 'tool danger', title: tr('filter.remove'), 'aria-label': tr('filter.remove'), onclick: remove }, '✕')),
    isFolded ? undefined : h('div', { class: 'card-body' }, ...content));
}

/** What is hidden of a kind of files. */
function kindCard(f: Files): HTMLElement {
  const chosen = chosenOf(f), ids = idsOf(f), whole = chosen.includes(''), now = range();
  const about = ids && now ? plural(hidden(ids, f, kind(), now, rules().filter((r) => isOf(r, f))).length, ids.length) : '';
  const problem = rules().map((r, i) => (isOf(r, f) ? problemOf(r, i) : undefined)).find(Boolean);
  const folders = foldersOf(ids ?? []), known = new Set([...(ids ?? []), ...folders.map(([x]) => x)]);
  const add = (v: string, done: boolean) => {
    const what = v.trim().replace(/^minecraft:/, '');
    // Any file can be written while the list is not there.
    if (!done || !what || (ids ? !known.has(what) : !/^[a-z0-9_./-]+$/.test(what))) return;
    hide(f, what);
    // Another one may follow.
    setTimeout(() => { render(); const n = cards.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(f.list)}"]`); if (n) refocus(n); });
  };
  return frame(f.list, nameOf(f), folderName(f), about, () => removeKind(f), [
    problem ? issueRow(problem) : undefined,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: whole, onchange: () => { if (whole) show(f, ''); else hide(f, ''); render(); } }), tr('filter.all')),
    whole || !chosen.length ? undefined : h('div', { class: 'chosen' }, ...chosen.map((x) => h('span', { class: ids && !known.has(x) ? 'gone' : '', title: ids && !known.has(x) ? tr('filter.notThere') : `${folderName(f)}${x}${x.endsWith('/') ? '' : f.ending}` },
      x, h('button', { type: 'button', class: 'icon', title: tr('filter.showAgain'), 'aria-label': `${tr('filter.showAgain')}: ${x}`, onclick: () => { show(f, x); render(); } }, '✕')))),
    whole ? undefined : combo('', () => [...folders.filter(([x]) => !chosen.includes(x)).map(([x, n]) => ({ value: x, hint: tr('filter.folder', n.toLocaleString()) })), ...(ids ?? []).filter((x) => !chosen.includes(x)).map((value) => ({ value }))],
      { 'data-path': f.list, placeholder: tr('filter.add'), 'aria-label': tr('filter.add'), onvalue: add }),
    whole || ids ? undefined : h('div', { class: 'hint' }, ids === null ? tr('filter.loading') : tr('filter.noList')),
  ]);
}

/** A rule with patterns of its own. */
function patternCard(r: unknown, i: number): HTMLElement {
  const remove = () => { setRules(rules().filter((_, j) => j !== i)); render(); };
  const problem = problemOf(r, i);
  if (!isObj(r as never)) return frame(`rule${i}`, tr('filter.ownPattern'), '', '', remove, [problem && issueRow(problem), h('code', {}, json(r))]);
  const now = range(), of = r as Record<string, unknown>;
  const count = () => {
    const lists = filesOf(kind(), now ?? [0, 0]).map((f) => ({ f, ids: idsOf(f) }));
    return problemOf(rules()[i], i)?.bad || !now ? '' : tr('filter.hidesOf', lists.reduce((n, { f, ids }) => n + (ids ? hidden(ids, f, kind(), now, [rules()[i]]).length : 0), 0).toLocaleString());
  };
  const field = (key: 'namespace' | 'path', about: string) => h('label', { class: 'field' }, h('span', { class: 'desc' }, about), h('input', {
    type: 'text', spellcheck: false, value: typeof of[key] === 'string' ? of[key] : '', class: badPattern(of[key]) ? 'invalid' : '', 'data-path': `${i}.${key}`,
    oninput: (e: Event) => {
      const input = e.target as HTMLInputElement, { [key]: _, ...rest } = rules()[i] as Record<string, unknown>;
      // Left out, it stands for all.
      const next = input.value ? { ...rest, [key]: input.value } : rest;
      setRules(rules().map((x, j) => (j === i ? { ...('namespace' in next ? { namespace: next.namespace } : {}), ...next } : x)));
      input.classList.toggle('invalid', badPattern(input.value || undefined));
      renderTop();
      const card = input.closest('.card')!;
      card.querySelector('.hides')!.textContent = count();
      const p = problemOf(rules()[i], i);
      card.querySelector('.card-issues')!.replaceChildren(...(p ? [issueRow(p)] : []));
    },
    // It may be one that has a card of its kind now.
    onchange: () => setTimeout(render),
  }));
  return frame(`rule${i}`, tr('filter.ownPattern'), '', count(), remove, [
    h('div', { class: 'card-issues' }, problem && issueRow(problem)),
    h('div', { class: 'pattern' }, field('namespace', tr('filter.namespacePattern')), field('path', tr('filter.pathPattern'))),
  ]);
}

// ---- messages --------------------------------------------------------------------------------------------

const fromFile = (next: FileState): Obj => (isObj(next.saved as never) ? clone(next.saved as Obj) : {});
let started = false;

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    showProblem(tr('filter.drawError', e instanceof Error ? e.message : String(e)));
  }
});
function receive(data: ToPage) {
  switch (data.type) {
    case 'init':
      started = true;
      setTexts(data.texts.lang as never, data.texts.own, data.texts.english);
      document.documentElement.lang = data.texts.lang.split('_')[0];
      raw = data.raw;
      uri = data.uri;
      file = data;
      conflict = data.conflict;
      baseline = fromFile(data);
      draft = data.pending !== undefined ? clone(data.pending as Obj) : clone(baseline);
      chosenKind ??= vscode.getState()?.kind;
      undoStack = [];
      redoStack = [];
      report();
      render();
      send({ type: 'about' });
      break;
    case 'about':
      toldKind = data.kind;
      versions = data.versions;
      lists = data.lists;
      render();
      break;
    case 'files':
      fetched.set(`${data.version} ${data.list}`, data.ids);
      renderSide();
      renderCards();
      break;
    case 'update': {
      const wasDirty = dirty();
      file = data;
      uri = data.uri;
      conflict = data.conflict;
      // Without unsaved changes the page follows the file; what was there stays while it cannot be read.
      if (!file.error && (!wasDirty || !conflict)) {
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
