/**
 * The page of DialogER: the parts of the dialog in a list at the left, the screen of the game in the middle, and the
 * properties of the chosen part at the right.
 */
import { isDelete } from '../../item/webview/keys.ts';
import { GameData, setNamespacedIds, short, written, type RawData } from '../../item/core/data.ts';
import { Engine, rangeText, type Field, type Issue, type Ref } from '../../item/core/engine.ts';
import { setTexts, tr } from '../../item/core/i18n.ts';
import type { Span } from '../../item/core/look.ts';
import { clone, get, isObj, isRaw, items, num, parse, RAW, set, toSnbt, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h, refocus, rich } from '../../item/webview/dom.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';
import { nameTag, idButton, tagButton, form, isTextComponent, rawInput, type FormHost } from '../../item/webview/form.ts';
import { compareVersions } from '../../text/versions.ts';
import { resizer } from '../../../webview/resizer.ts';
import * as D from '../core.ts';
import { type Box, sliderStart, sliderText, sliderValue, type Value } from '../layout.ts';
import type { FileState, ToExtension, ToPage } from '../protocol.ts';
import { GameScreen } from './screen.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const send = (m: ToExtension) => vscode.postMessage(m);

/** Screens of players: in pixels of the interface, which is the window divided by the GUI scale. */
const SIZES: [number, number, string][] = [[427, 240, '854×480 · GUI 2'], [480, 270, '1920×1080 · GUI 4'], [640, 360, '1920×1080 · GUI 3'], [960, 540, '1920×1080 · GUI 2']];

let raw: RawData;
let uri = '';
let file: FileState;
let engine: Engine | undefined;
/** The dialog of the page; null while there is none. It differs from the file while there are unsaved changes. */
let draft: Val | null = null;
let baseline: Val | null = null;
let conflict = false;
let saving = false;
let savedDraft = '';
let showIssues = false;
let undoStack: (Val | null)[] = [];
let redoStack: (Val | null)[] = [];
let chosen: Path = [];
let playing = false;
let outputLines: number | undefined = 1;
/** What stands for the $(name) of a function while the dialog is shown. */
let samples: Record<string, string> = {};
let names: Record<string, string[]> = {};

const app = document.getElementById('app')!;
const json = (v: unknown) => JSON.stringify(v ?? null);
const id = (p: Path) => JSON.stringify(p);
const dirty = () => json(draft) !== json(baseline);
/** The links of a server are not in the dialog: two examples stand for them, as buttons that open a link. */
const links = (): Val[] => [tr('dialog.linkWebsite'), tr('dialog.linkSupport')].map((label) => ({ label, action: { type: written('open_url'), url: 'https://' } }));
const isLinks = () => D.kindOf(draft ?? undefined) === 'server_links';
/** The dialog as the page shows it, with those examples. */
const shown = (): Val | undefined => (draft === null ? undefined : isLinks() ? { ...(draft as Obj), actions: links() } : draft);
/** The dialog to change something in. Only a dialog of several buttons has buttons of its own: with its first change, a link becomes one. */
const changing = (key: unknown): Val => (key === 'actions' && isLinks() ? { ...(D.changeKind(draft as Val, 'multi_action', '') as Obj), actions: links() } : draft as Val);
const value = (p: Path = []) => (draft === null ? undefined : get(shown(), p));

function getEngine(): Engine {
  const known = raw.registries.versions.map((v) => v.id);
  // Before 1.21.6 there are no dialogs: shown as that version has them, and the banner says so.
  const wanted = compareVersions(file.version, D.SINCE) < 0 ? D.SINCE : file.version;
  const v = known.filter((x) => compareVersions(x, wanted) <= 0).at(-1) ?? known[0];
  if (engine?.data.version !== v) engine = new Engine(new GameData(raw, v));
  engine.data.workspace = names;
  return engine;
}
/** A text built from an ID, or what stands in for it. */
function named(prefix: string, key: string, or = key): string {
  const k = prefix + key.replace(/\//g, '_'), name = tr(k);
  return name === k ? or : name;
}

// ---- editing ---------------------------------------------------------------------------------------------

function step() {
  showProblem(undefined);
  if (!goesOn()) undoStack.push(clone(draft));
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
}
/** `inPlace`: something is being typed, so the fields stay as they are. */
function apply(next: Val | null, inPlace = false) {
  if (json(next) === json(draft)) return;
  step();
  draft = next;
  report();
  if (inPlace) { renderTop(); renderSide(); renderSamples(); check(); redraw(); } else render();
}
function report() {
  const d = dirty();
  send({ type: 'dirty', dirty: d, json: d ? draft : undefined });
  keep();
}
const keep = () => vscode.setState({ uri, pending: dirty() ? draft : undefined, base: file?.text, chosen, size: screen.size, lines: outputLines, samples });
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
  chosen = path;
  renderSide();
  renderProps();
  screen.reveal(id(path));
  keep();
}
const put = (path: Path, v: Val | undefined, inPlace = false) => apply(set(changing(path[0]), path, v), inPlace);

/** A value typed that the form could not take is not in the dialog, so say so. */
function complete(): boolean {
  const bad = props.querySelector<HTMLElement>('.invalid');
  if (!bad) return true;
  showProblem(tr('enchant.invalidInputs'));
  bad.scrollIntoView({ block: 'center' });
  bad.focus();
  return false;
}
function save() {
  if (file.error || saving || !complete() || !dirty() || draft === null) return;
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
  get snbt() { return !!file.inCommand; },
  get: (path) => value(path),
  set(path, v, rerender, typing) { put(path, v, !rerender || typing); },
  textButtons: true,
  editText(path) { if (complete()) send({ type: 'editText', path }); },
  editItem(path) { if (complete()) send({ type: 'editItem', path }); },
};

// ---- the page --------------------------------------------------------------------------------------------

const top = h('header', { id: 'top' });
const issuesBox = h('div', { id: 'issues', hidden: true });
/** Why the dialog cannot be edited now: what is written stays, but cannot be changed until it is back. */
const lostBar = h('div', { class: 'banner lostbar', role: 'alert', hidden: true });
const problemBar = h('div', { class: 'banner error', role: 'alert', hidden: true });
const banner = h('div', { class: 'banner', hidden: true });
const parts = h('div', { class: 'parts' });
const addBox = h('div', { class: 'adder' });
const side = h('nav', { id: 'side' }, h('div', { class: 'pane-title', 'data-text': 'structure' }), parts, addBox);
const stageTools = h('div', { class: 'stage-tools' });
const screen = new GameScreen({ playing: () => playing, chosen: () => id(chosen), click: clicked, scrolled: () => closeField() });
const under = h('div', { class: 'under' });
const said = h('div', { class: 'said', role: 'status', 'aria-live': 'polite' });
const stage = h('section', { id: 'stage' }, stageTools, screen.dom, said, under);
const props = h('aside', { id: 'props' });
const body = h('main', { id: 'body' }, side, stage, props);
const output = h('pre', { class: 'dialog-output', tabIndex: 0 });
const sizer = resizer(output, '', (lines) => { outputLines = lines; keep(); });
const outputBox = h('footer', {}, sizer.dom, output);
app.append(top, issuesBox, lostBar, problemBar, banner, body, outputBox);

function render() {
  // What was chosen may be gone: the one before it, or the whole.
  if (draft !== null && !D.partsOf(shown()).some((p) => id(p.path) === id(chosen))) {
    const [key, i] = chosen;
    const before: Path = typeof i === 'number' && i > 0 ? [key, i - 1] : [];
    chosen = D.partsOf(shown()).some((p) => id(p.path) === id(before)) ? before : [];
  }
  renderTop();
  renderBanner();
  renderSide();
  renderStage();
  renderProps();
  redraw();
}

let issues: Issue[] = [];
/** Of the commands: the extension knows the commands of each version, and answers with the picture. */
let commands: Issue[] = [];
function renderTop() {
  const versions = raw.registries.versions.map((v) => v.id).reverse();
  const pick = h('select', { class: 'version', title: tr('enchant.minecraftVersion'), 'aria-label': tr('enchant.minecraftVersion'),
    onchange: (e: Event) => send({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
  h('option', { value: 'Auto' }, `Auto (${file.choice.auto.version})`), ...versions.map((v) => h('option', { value: v }, v)));
  pick.value = file.choice.setting;
  const d = dirty(), lost = !!file.error;
  issues = draft === null || lost ? [] : [
    // What is missing is told where it belongs, not at the whole around it.
    ...getEngine().validate(D.refs.dialog, draft).filter((i) => i.severity !== 'info').map((i) => (i.code === 'missing' ? { ...i, path: i.fixes?.[0]?.ops[0]?.path ?? i.path } : i)),
    ...D.problems(draft, { command: !!file.inCommand, macro: macroLine() }),
    ...commands.filter((i) => value(i.path) !== undefined),
    ...(macroLine() && !macroNeeded() ? [{ path: [], severity: 'error' as const, code: NEEDLESS, message: tr('dialog.macroNeedless') }] : []),
  ];
  const errors = issues.some((i) => i.severity === 'error');
  top.replaceChildren(
    h('div', { class: 'title-block' },
      h('h1', {}, file.id, d ? h('span', { class: 'dot', title: tr('enchant.unsaved'), 'aria-label': tr('enchant.unsaved') }, '●') : undefined),
      h('button', { type: 'button', class: 'idchip', title: tr('enchant.showSource'), onclick: () => send({ type: 'showSource' }) }, file.file)),
    h('span', { class: 'grow' }),
    macroLine() ? h('span', { class: 'state info', title: tr('dialog.macroLineTip') }, tr('dialog.macroLine')) : '',
    draft === null || lost ? '' : h('button', { type: 'button', class: `state ${!issues.length ? 'good' : errors ? 'bad' : 'warn'}`, disabled: !issues.length, 'aria-expanded': String(showIssues && issues.length > 0),
      onclick: () => { showIssues = !showIssues; renderTop(); } }, issues.length ? tr('enchant.problems', issues.length) : tr('component.noProblems')),
    h('label', { class: 'versionpick' }, 'Minecraft', pick),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.undo'), disabled: !undoStack.length || lost, onclick: undo }, '↶'),
    h('button', { type: 'button', class: 'tool', title: tr('enchant.redo'), disabled: !redoStack.length || lost, onclick: redo }, '↷'),
    h('button', { type: 'button', class: 'save-button', disabled: !d || saving || lost, title: tr('enchant.saveTip'), onclick: save }, tr('enchant.save')));
  output.textContent = draft === null ? '' : file.inCommand ? toSnbt(draft) : JSON.stringify(draft, null, 2);
  const lines = Math.min(30, file.inCommand ? 8 : (output.textContent.match(/\n/g)?.length ?? 0) + 1);
  sizer.set(Math.max(1, lines), 1, outputLines);
  issuesBox.hidden = !showIssues || !issues.length;
  issuesBox.replaceChildren(h('ul', { class: 'issue-list' }, ...issues.slice(0, 30).map((i) => h('li', { class: 'sev-' + i.severity },
    h('button', { type: 'button', class: 'link', onclick: () => choose(partAt(i.path)) }, i.path.join('.') || '/'), ' ', i.message, i.code === NEEDLESS ? plainButton() : ''))));
}
const plainButton = () => h('button', { type: 'button', class: 'secondary small', onclick: () => send({ type: 'plainLine' }) }, tr('dialog.takeDollar'));
/** The part a path is in. */
function partAt(path: Path, all = D.partsOf(shown()).map((p) => p.path)): Path {
  return all.filter((p) => p.every((x, i) => x === path[i])).sort((a, b) => b.length - a.length)[0] ?? [];
}
/** Whether the function has something to fill in the line. Without it, saving takes the $ away. */
const macroNeeded = () => !!file.macro?.head || D.ownMacros(draft ?? undefined);
/** Whether $(name) is filled by the function: now, or once this is saved. */
const macroLine = () => !!file.inCommand && (macroNeeded() ? !!file.macro?.line || (draft !== null && D.needsMacro(baseline ?? undefined, draft)) : !dirty() && !!file.macro?.line);
const NEEDLESS = 'needlessMacro';

function renderBanner() {
  const old = !file.error && compareVersions(file.version, D.SINCE) < 0;
  banner.hidden = !conflict && !old;
  banner.textContent = conflict ? tr('enchant.conflict') : old ? tr('dialog.tooOld', file.version) : '';
  lostBar.textContent = file.error ?? '';
  lostBar.hidden = !file.error;
  document.body.classList.toggle('is-lost', !!file.error);
  body.inert = !!file.error;
}

// ---- the list of parts -----------------------------------------------------------------------------------

/** The words of a text component, to tell a part by. */
function words(v: Val | undefined): string {
  if (typeof v === 'string') return v;
  if (isRaw(v)) return v[RAW];
  if (Array.isArray(v)) return v.map(words).join('');
  return isObj(v) ? words(v.text ?? v.translate ?? '') + (v.extra === undefined ? '' : words(v.extra)) : '';
}
const kindName = (type: string | undefined) => (type ? named('dialog.kind.', type) : tr('dialog.unknown'));
function partName(p: D.Part): { name: string; about: string } {
  const v = value(p.path);
  switch (p.kind) {
    case 'dialog': return { name: kindName(D.typeOf(v)), about: '' };
    case 'title': return { name: tr('dialog.title'), about: words(v) };
    case 'dialogs': return { name: tr('dialog.dialogs'), about: '' };
    case 'body': return { name: kindName(D.typeOf(v)), about: isObj(v) ? words(v.contents ?? (isObj(v.item) ? v.item.id : v.item)).replace(/^minecraft:/, '') : '' };
    case 'input': return { name: kindName(D.typeOf(v)), about: isObj(v) ? words(v.key) : '' };
    case 'button': {
      const role = typeof p.path[0] === 'string' && p.path.length === 1 ? named('dialog.role.', p.path[0]) : tr('dialog.button');
      return { name: role, about: isObj(v) ? words(v.label) : '' };
    }
  }
}
const GROUP: Partial<Record<D.PartKind, string>> = { body: 'body', input: 'inputs', button: 'actions', dialogs: 'actions' };
let dragged: { key: string; i: number } | undefined;

function renderSide() {
  side.querySelector('[data-text]')!.textContent = tr('dialog.structure');
  const scroll = parts.scrollTop;
  const all = D.partsOf(shown()), paths = all.map((p) => p.path), marked = new Map<string, string>();
  for (const i of issues) { const at = id(partAt(i.path, paths)); if (i.severity === 'error' || !marked.has(at)) marked.set(at, i.severity === 'error' ? ' has-error' : ' has-warning'); }
  const bad = (p: D.Part) => marked.get(id(p.path)) ?? '';
  const out: HTMLElement[] = [];
  let group = '';
  for (const p of all) {
    const g = GROUP[p.kind] ?? '';
    if (g && g !== group) out.push(h('h3', {}, named('dialog.group.', g)));
    group = g;
    const { name, about } = partName(p), [key, i] = p.path;
    const el: HTMLElement = h('button', {
      type: 'button', class: `part${g ? ' inner' : ''}${bad(p)}`, 'aria-current': String(id(p.path) === id(chosen)), 'data-part': id(p.path), draggable: !!p.listed, onclick: () => choose(p.path),
      ondragstart: (e: DragEvent) => { if (!p.listed) return; dragged = { key: String(key), i: i as number }; e.dataTransfer?.setData('text/plain', name); },
      ondragend: () => { dragged = undefined; },
      ondragover: (e: DragEvent) => { if (!p.listed || dragged?.key !== key) return; e.preventDefault(); el.classList.toggle('drop-after', dragged.i < (i as number)); el.classList.toggle('drop-before', dragged.i > (i as number)); },
      ondragleave: () => el.classList.remove('drop-after', 'drop-before'),
      ondrop: (e: DragEvent) => { if (dragged?.key !== key) return; e.preventDefault(); const from = dragged!.i; dragged = undefined; shift(String(key), from, i as number); },
      onkeydown: (e: KeyboardEvent) => { if (isDelete(e) && !p.needed) { e.preventDefault(); apply(D.remove(changing(p.path[0]), p.path)); } },
    }, h('span', { class: 'part-name' }, name), about ? h('span', { class: 'part-about' }, about) : undefined);
    out.push(el);
  }
  // Only that of the list: a property being typed in keeps its own.
  const focus = parts.contains(document.activeElement) ? document.activeElement?.getAttribute('data-part') : undefined;
  parts.replaceChildren(...out);
  parts.scrollTop = scroll;
  if (focus) parts.querySelector<HTMLElement>(`[data-part="${CSS.escape(focus)}"]`)?.focus();
  renderAdder();
}
function shift(key: string, from: number, to: number) {
  chosen = [key, to];
  apply(D.move(changing(key), key, from, to));
}

let adding = false;
function renderAdder() {
  if (draft === null) { addBox.replaceChildren(); return; }
  const kind = D.kindOf(draft);
  const list = (key: 'body' | 'inputs' | 'actions', types: readonly string[]) => [h('h4', {}, named('dialog.group.', key)), ...types.map((t) => h('button', { type: 'button', class: 'option', 'data-add': t, onclick: () => addPart(key, t) }, kindName(t)))];
  const one = (key: string) => (value([key]) === undefined ? [h('button', { type: 'button', class: 'option', 'data-add': key, onclick: () => { adding = false; chosen = [key]; put([key], { label: key === 'exit_action' ? tr('dialog.exitLabel') : tr('dialog.newButton') }); } }, named('dialog.role.', key))] : []);
  const buttons = [
    ...(kind === 'multi_action' || kind === 'server_links' ? [h('button', { type: 'button', class: 'option', 'data-add': 'button', onclick: () => addPart('actions', 'button') }, tr('dialog.button'))] : []),
    ...(kind === 'notice' ? one('action') : kind === 'confirmation' ? [] : one('exit_action')),
  ];
  const menu = h('div', { class: 'add-menu', hidden: !adding }, ...list('body', D.BODIES), ...list('inputs', D.INPUTS), ...(buttons.length ? [h('h4', {}, named('dialog.group.', 'actions')), ...buttons] : []));
  addBox.replaceChildren(menu, h('button', { type: 'button', class: 'secondary add-button', 'aria-expanded': String(adding), onclick: () => { adding = !adding; renderAdder(); } }, tr('dialog.addPart')));
}
function addPart(key: 'body' | 'inputs' | 'actions', type: string) {
  adding = false;
  const label = type === 'plain_message' ? tr('dialog.newMessage') : type === 'button' ? tr('dialog.newButton') : kindName(type);
  const r = D.add(changing(key), key, D.newPart(type, label, draft as Val));
  chosen = r.path;
  apply(r.json);
  screen.reveal(id(chosen));
}
document.addEventListener('mousedown', (e) => { if (adding && !addBox.contains(e.target as Node)) { adding = false; renderAdder(); } });

// ---- the screen ------------------------------------------------------------------------------------------

let turn = 0, timer = 0;
/** Asks for the picture again, once typing rests for a moment. */
function redraw() {
  clearTimeout(timer);
  if (draft === null) return;
  timer = window.setTimeout(() => {
    send({ type: 'draw', turn: ++turn, version: file.version, json: filled(), have: screen.known() });
    screen.draw();
  }, 40);
}
/** The dialog with the values tried for the macros put in as the game does: in the text of the command. */
function filled(): Val {
  const d = draft as Val;
  if (!macroLine() || !Object.values(samples).some(Boolean)) return d;
  const { node, errors } = parse(toSnbt(d).replace(D.MACRO, (all, n: string) => samples[n] || all), true);
  const wrong = errors.length > 0;
  under.querySelector('.sample-error')?.toggleAttribute('hidden', !wrong);
  return wrong ? d : node.val;
}

function renderStage() {
  stage.hidden = false;
  if (draft === null) {
    // Nothing yet: a click on a type makes one.
    stageTools.replaceChildren(h('span', { class: 'pane-title' }, tr('dialog.chooseType')));
    screen.dom.hidden = true;
    said.replaceChildren();
    under.replaceChildren(h('div', { class: 'types' }, ...D.KINDS.map((k) => h('button', { type: 'button', class: 'type', 'data-type': k, onclick: () => { chosen = ['title']; apply(D.newDialog(k, tr('dialog.newTitle'), tr('dialog.newButton'))); } },
      h('strong', {}, kindName(k)), h('span', { class: 'hint' }, named('dialog.about.', k))))));
    return;
  }
  screen.dom.hidden = false;
  const mode = (on: boolean, text: string, title: string) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(playing === on), title, onclick: () => { playing = on; screen.values = []; said.replaceChildren(); closeField(); renderStage(); screen.draw(); } }, text);
  const size = h('select', { title: tr('dialog.screenSize'), 'aria-label': tr('dialog.screenSize'), onchange: () => { const [w, hi] = SIZES[Number(size.value)]; screen.size = [w, hi]; closeField(); screen.draw(); keep(); } },
    ...SIZES.map(([w, hi, about], i) => h('option', { value: String(i), selected: screen.size[0] === w && screen.size[1] === hi }, about)));
  stageTools.replaceChildren(h('span', { class: 'pane-title' }, tr('dialog.preview')), h('span', { class: 'grow' }),
    h('div', { class: 'modes', role: 'radiogroup' }, mode(false, tr('dialog.modeEdit'), tr('dialog.modeEditTip')), mode(true, tr('dialog.modeTry'), tr('dialog.modeTryTip'))), size);
  renderSamples();
}
function renderSamples() {
  const all = macroLine() ? [...new Set(D.macros(draft ?? undefined).map((m) => m.name))].filter(Boolean) : [];
  if (draft === null || under.dataset.names === all.join() && !under.querySelector('.types')) return;
  under.dataset.names = all.join();
  under.replaceChildren(...(all.length ? [h('div', { class: 'samples' }, h('div', { class: 'hint' }, tr('dialog.samples')),
    ...all.map((n) => { const i = h('input', { type: 'text', value: samples[n] ?? '', spellcheck: false, 'data-sample': n, oninput: () => { samples = { ...samples, [n]: i.value }; keep(); redraw(); } }); return h('label', {}, h('code', {}, `$(${n})`), i); }),
    h('div', { class: 'sample-error sev-warning', hidden: true }, tr('dialog.sampleBroken')))] : []));
}

let field: HTMLInputElement | HTMLTextAreaElement | undefined;
function closeField() { const f = field; field = undefined; f?.remove(); }
/** What each input would send now. */
function sentNow(): Record<string, D.Sent> {
  const out: Record<string, D.Sent> = {};
  screen.scene?.inputs.forEach((x, i) => {
    const v = screen.values[i];
    if (x.kind === 'text') { const t = typeof v === 'string' ? v : x.initial; out[x.key] = { text: D.escaped(t), value: t }; }
    else if (x.kind === 'boolean') { const on = typeof v === 'boolean' ? v : x.initial; out[x.key] = { text: on ? x.on : x.off, value: on ? 1 : 0 }; }
    else if (x.kind === 'single_option') { const o = x.options[typeof v === 'number' ? v : x.initial]?.id ?? ''; out[x.key] = { text: D.escaped(o), value: o }; }
    else { const n = sliderValue(x, typeof v === 'number' ? v : sliderStart(x)); out[x.key] = { text: sliderText(n), value: n }; }
  });
  return out;
}

function clicked(box: Box | undefined, at: number, done: boolean) {
  if (!playing) { closeField(); if (box?.path) choose(partAt(box.path)); else choose([]); return; }
  closeField();
  const scene = screen.scene;
  if (!box || !scene) return;
  const i = box.input, x = i === undefined ? undefined : scene.inputs[i];
  const set = (v: Value) => { screen.values[i!] = v; screen.draw(); };
  if (x && i !== undefined) {
    if (x.kind === 'boolean') set(!(typeof screen.values[i] === 'boolean' ? screen.values[i] : x.initial));
    else if (x.kind === 'single_option') { if (box.kind === 'button') set(((typeof screen.values[i] === 'number' ? screen.values[i] as number : x.initial) + 1) % Math.max(1, x.options.length)); }
    else if (x.kind === 'number_range') {
      // Let go of, the handle goes to its step.
      const v = sliderValue(x, at);
      set(done && x.step && x.end !== x.start ? Math.min(1, Math.max(0, (v - x.start) / (x.end - x.start))) : at);
    } else if (box.kind === 'field') openField(i, x.max, x.height !== undefined, typeof screen.values[i] === 'string' ? screen.values[i] as string : x.initial);
    return;
  }
  if (box.kind === 'warning') { say(tr('dialog.didWarning')); return; }
  if (box.kind === 'button' && box.button) ran(box.button.action);
}
/** A real field over the drawn one, for as long as it is typed in. */
function openField(i: number, max: number, multi: boolean, text: string) {
  const r = screen.place(i);
  if (!r) return;
  const f = field = multi ? h('textarea', { class: 'typed', maxLength: max }) : h('input', { type: 'text', class: 'typed', maxLength: max });
  f.value = text;
  Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, fontSize: `${8 * r.k}px`, lineHeight: multi ? `${9 * r.k}px` : '', padding: `0 ${4 * r.k}px` });
  if (multi) f.style.paddingTop = `${4 * r.k}px`;
  const input = f as HTMLElement;
  input.addEventListener('input', () => { screen.values[i] = f.value; screen.draw(); });
  input.addEventListener('blur', () => { if (field === f) closeField(); });
  screen.dom.append(f);
  setTimeout(() => f.focus());
}
const say = (...what: (Node | string)[]) => said.replaceChildren(...what);
/** What a click on a button does in the game. */
function ran(action: any) {
  const after = screen.scene?.after ?? 'close';
  const then = named('dialog.then.', after);
  if (!action) { say(tr('dialog.didNothing'), ' ', then); return; }
  const type = short(String(action.type ?? '')), sent = sentNow();
  const text = type === 'dynamic/run_command' ? D.fillTemplate(String(action.template ?? ''), sent)
    : type === 'dynamic/custom' ? `${action.id ?? ''} ${toSnbt({ ...(isObj(action.additions) ? action.additions : {}), ...Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, v.value])) })}`
    : type === 'show_dialog' ? (typeof action.dialog === 'string' ? action.dialog : words(action.dialog?.title))
    : String(action.command ?? action.value ?? action.url ?? action.page ?? action.id ?? '');
  say(h('strong', {}, named('dialog.action.', type)), ' ', h('code', {}, text), ' ', then);
}

// ---- properties ------------------------------------------------------------------------------------------

/** What the game takes when a value is not written, by the part and the key. */
const DEFAULTS: Record<string, Val> = {
  'dialog.can_close_with_escape': true, 'dialog.pause': true, 'dialog.after_action': 'close', 'dialog.columns': 2, 'dialog.button_width': 150,
  'plain_message.width': 200, 'item.width': 16, 'item.height': 16, 'item.show_decorations': true, 'item.show_tooltip': true, 'button.width': 150,
  'text.width': 200, 'text.label_visible': true, 'text.max_length': 32, 'text.initial': '', 'boolean.initial': false, 'boolean.on_true': 'true', 'boolean.on_false': 'false',
  'single_option.width': 200, 'single_option.label_visible': true, 'number_range.width': 200, 'number_range.label_format': 'options.generic_value',
};

/** A property: its name, what edits it, and the problems found there. */
function row(name: string, path: Path, control: (HTMLElement | undefined)[], more: { about?: string; required?: boolean; inline?: boolean } = {}): HTMLElement {
  return h('div', { class: 'prop' + (more.inline ? ' inline' : ''), 'data-field': id(path) },
    h('div', { class: 'prop-name', title: more.about }, name, more.required ? h('span', { class: 'required', title: tr('component.required') }, ' *') : undefined),
    ...control, h('div', { class: 'field-issues' }));
}
const smallButton = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `icon ${cls}`, title, 'aria-label': title, onclick }, text);
const inTextER = (path: Path) => h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInTextERTip'), onclick: () => {
  // One that is not written yet is made first.
  if (value(path) === undefined) put(path, '');
  // A link of the server has to be a button of the file first.
  else if (path[0] === 'actions' && isLinks()) apply(changing('actions'));
  host.editText!(path);
} }, tr('component.editInTextER'));

/** A text: typed here while it is plain, and edited in the text component editor for everything else. */
function textControl(path: Path, more: { optional?: boolean; multi?: boolean; placeholder?: string } = {}): HTMLElement[] {
  const v = value(path);
  // One text of one style is typed here too, and keeps its style.
  if (isObj(v) && typeof v.text === 'string' && v.extra === undefined) return [textField([...path, 'text'], v.text, more), inTextER(path)];
  if (v !== undefined && typeof v !== 'string' && !isRaw(v)) {
    const w = words(v).replace(/\s+/g, ' ').trim();
    return [h('div', { class: 'styled' }, w || '—'), inTextER(path)];
  }
  return [textField(path, v === undefined ? '' : words(v), more), inTextER(path)];
}
function textField(path: Path, text: string, more: { optional?: boolean; multi?: boolean; placeholder?: string }): HTMLElement {
  const f = more.multi ? h('textarea', { rows: 3, 'data-path': id(path) }) : h('input', { type: 'text', 'data-path': id(path) });
  f.value = text;
  f.placeholder = more.placeholder ?? '';
  // The text of a style stays there, also when it is empty.
  const gone = more.optional && path.at(-1) !== 'text';
  (f as HTMLElement).addEventListener('input', () => put(path, f.value === '' && gone ? undefined : f.value, true));
  return f;
}
/** A line of text that is no text component. */
function stringControl(path: Path, more: { optional?: boolean; multi?: boolean; placeholder?: string } = {}): HTMLInputElement | HTMLTextAreaElement {
  const f = more.multi ? h('textarea', { rows: 3, spellcheck: false, 'data-path': id(path) }) : h('input', { type: 'text', spellcheck: false, 'data-path': id(path) });
  const v = value(path);
  f.value = v === undefined ? '' : words(v);
  f.placeholder = more.placeholder ?? '';
  (f as HTMLElement).addEventListener('input', () => put(path, f.value === '' && more.optional ? undefined : f.value, true));
  return f;
}
const WHOLE_MACRO = /^\$\([\p{L}\p{N}_]+\)$/u;
function numberControl(path: Path, more: { optional: boolean; whole: boolean; or?: Val; range?: string }): HTMLElement {
  const v = value(path), n = num(v);
  const f = h('input', { type: 'text', inputMode: file.inCommand ? 'text' : 'decimal', class: 'number', 'data-path': id(path), placeholder: more.or === undefined ? more.range ?? '' : String(more.or), title: more.range });
  f.value = n !== undefined ? String(n) : v === undefined ? '' : words(v);
  const note = h('div', { class: 'issue sev-error', hidden: true }, h('span', { class: 'sev-icon' }, '✖'), h('span', { class: 'grow' }, more.whole ? tr('dialog.notWhole') : tr('dialog.notNumber')));
  const commit = () => {
    const s = f.value.trim();
    // In a function, a macro may stand for the number.
    const next: Val | undefined = s === '' ? undefined : file.inCommand && WHOLE_MACRO.test(s) ? { [RAW]: s } : Number(s);
    const bad = (s === '' && !more.optional) || (typeof next === 'number' && (Number.isNaN(next) || (more.whole && !Number.isInteger(next))));
    f.classList.toggle('invalid', bad);
    // It is not in the dialog, so the check does not know it.
    note.hidden = !bad;
    if (!bad) put(path, next, true);
  };
  const by = (d: number) => { const now = Number(f.value || (typeof more.or === 'number' ? more.or : 0)); if (!Number.isNaN(now)) { f.value = String(Number((now + d).toFixed(6))); commit(); } };
  f.addEventListener('input', commit);
  f.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); by((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)); } });
  return h('div', {}, h('div', { class: 'row-inline' }, f, smallButton('−', tr('component.decrease'), () => by(-1)), smallButton('+', tr('component.increase'), () => by(1))), note);
}
/** The macro that stands for a value: its name is typed between $( and ). */
function macroName(path: Path, raw: string): HTMLElement {
  const f = h('input', { type: 'text', spellcheck: false, 'data-path': id(path), 'aria-label': tr('dialog.macroName'), title: tr('dialog.macroName') });
  f.value = /^\$\(([^)]*)\)$/.exec(raw)?.[1] ?? raw;
  f.addEventListener('input', () => {
    const next = `$(${f.value.trim()})`, bad = !WHOLE_MACRO.test(next);
    f.classList.toggle('invalid', bad);
    f.title = bad ? tr('dialog.badKey') : tr('dialog.macroName');
    if (!bad) put(path, { [RAW]: next }, true);
  });
  return h('span', { class: 'macro-name' }, '$(', f, ')');
}
/** A check mark. One that says what the game takes anyway is not written; in a function a macro may stand for it. */
function boolControl(path: Path, or: boolean | undefined): HTMLElement {
  const v = value(path);
  if (isRaw(v) && num(v) === undefined) return h('div', { class: 'row-inline' }, macroName(path, v[RAW]), smallButton('✕', tr('component.delete'), () => put(path, or === undefined ? false : undefined), 'danger'));
  const c = h('input', { type: 'checkbox', checked: v === undefined ? or === true : v === true || num(v) === 1, 'data-path': id(path), onchange: () => put(path, c.checked === or ? undefined : c.checked) });
  return h('div', { class: 'row-inline' }, c, file.inCommand ? smallButton('$( )', tr('dialog.macroHere'), () => put(path, { [RAW]: `$(${String(path.at(-1))})` })) : undefined);
}

/** The control of a field of the definitions. */
function control(f: Field, path: Path, part: string): HTMLElement {
  const name = named('dialog.field.', f.key), or = DEFAULTS[`${part}.${f.key}`];
  const more = { about: `${f.key}${f.desc ? '\n\n' + f.desc : ''}`, required: !f.optional };
  const v = value(path);
  if (isTextComponent(f.type)) return row(name, path, textControl(path, { optional: f.optional }), more);
  const r = getEngine().resolve(f.type, v);
  if (r.kind === 'number') return row(name, path, [numberControl(path, { optional: f.optional, whole: r.num !== 'float' && r.num !== 'double', or, range: r.range ? rangeText(r.range) : undefined })], more);
  if (r.kind === 'bool') return row(name, path, [boolControl(path, f.optional ? or === true : undefined)], { ...more, inline: true });
  if (r.kind === 'literal' && typeof r.value === 'boolean') return row(name, path, [boolControl(path, undefined)], { ...more, inline: true });
  if (r.kind === 'enum') {
    const s = h('select', { 'data-path': id(path), onchange: () => put(path, s.value === or ? undefined : s.value) }, ...r.values.map((x) => h('option', { value: String(x.value) }, named(`dialog.${f.key}.`, String(x.value)))));
    s.value = String(v ?? or ?? '');
    return row(name, path, [s], more);
  }
  if (r.kind === 'string' && !r.attrs.id) return row(name, path, [stringControl(path, { optional: f.optional, multi: f.key === 'command', placeholder: typeof or === 'string' ? or : undefined })], more);
  if (v === undefined) return row(name, path, [h('button', { type: 'button', class: 'secondary small', onclick: () => put(path, getEngine().generate(f.type)) }, '+ ' + name)], more);
  return row(name, path, [form(host, f.type, path), f.optional ? smallButton('✕', tr('component.removeValue', f.key), () => put(path, undefined), 'danger') : undefined], more);
}
function fieldsOf(ref: Ref, path: Path, without: string[]): Field[] {
  const r = getEngine().resolve(ref, value(path));
  return r.kind === 'struct' ? r.fields.filter((f) => !without.includes(f.key)) : [];
}
const label = (key: string) => named('dialog.field.', key);

/** What a click does: the type of the action, and what it needs. */
function actionRows(path: Path): HTMLElement[] {
  const v = value(path), type = D.typeOf(v);
  const e = getEngine();
  const types = Object.entries(raw.schema.disp['minecraft:dialog_action'] ?? {}).filter(([k, l]) => !k.startsWith('%') && l.some((x) => e.data.active(x))).map(([k]) => short(k));
  const ORDER = ['run_command', 'dynamic/run_command', 'show_dialog', 'suggest_command', 'copy_to_clipboard', 'open_url', 'change_page', 'custom', 'dynamic/custom'];
  types.sort((a, b) => (ORDER.indexOf(a) + 100) % 100 - (ORDER.indexOf(b) + 100) % 100);
  const s = h('select', { 'data-path': id([...path, 'type']), onchange: () => {
    if (!s.value) { put(path, undefined); return; }
    const old = isObj(v) ? v : {};
    const next: Obj = { type: written(s.value) };
    // A command stays one, whether the inputs fill it or not.
    const text = old.command ?? old.template ?? old.value ?? old.url;
    const need = e.resolve(D.refs.action, next);
    for (const f of need.kind === 'struct' ? need.fields : []) {
      if (f.optional || f.key === 'type') continue;
      if (f.key === 'url') next.url = typeof text === 'string' && /^https?:/.test(text) ? text : 'https://';
      else if (['command', 'template', 'value'].includes(f.key)) next[f.key] = typeof text === 'string' ? text : '';
      else next[f.key] = f.key === 'dialog' ? e.data.ids('dialog')[0] ?? written('server_links') : e.generate(f.type);
    }
    put(path, next);
  } }, h('option', { value: '' }, tr('dialog.noAction')), ...types.map((t) => h('option', { value: t }, named('dialog.action.', t))));
  s.value = type ?? '';
  const out = [row(tr('dialog.actionType'), path, [s])];
  if (!type) return out;
  for (const f of fieldsOf(D.refs.action, path, ['type'])) {
    const p = [...path, f.key];
    if (f.key === 'template') {
      const t = stringControl(p, { multi: true }) as HTMLTextAreaElement;
      const keys = (items(value(['inputs'])) ?? []).map((x) => (isObj(x) && typeof x.key === 'string' ? x.key : '')).filter(Boolean);
      out.push(row(label('template'), p, [t, keys.length ? h('div', { class: 'chips' }, ...keys.map((k) => h('button', { type: 'button', class: 'chip', title: tr('dialog.insertInput'), onclick: () => {
        t.setRangeText(`$(${k})`, t.selectionStart, t.selectionEnd, 'end');
        t.dispatchEvent(new Event('input'));
        t.focus();
      } }, `$(${k})`))) : h('small', { class: 'hint' }, tr('dialog.templateHint'))], { required: true, about: f.desc }));
    } else if (f.key === 'dialog') out.push(row(label('dialog'), p, dialogControl(p), { required: true }));
    else out.push(control(f, p, 'action'));
  }
  return out;
}
/** Another dialog: the ID of one, or one written out in this one. */
function dialogControl(path: Path): HTMLElement[] {
  const v = value(path);
  if (isObj(v)) return [h('div', { class: 'styled' }, words(v.title) || '—'), h('button', { type: 'button', class: 'secondary textER', onclick: () => { if (complete()) send({ type: 'editDialog', path }); } }, tr('dialog.editInDialogER'))];
  const s = typeof v === 'string' ? v : '', open = idButton(host, path, 'dialog');
  return [combo(s, () => getEngine().data.ids('dialog').map((x) => ({ value: x })), { 'data-path': id(path), placeholder: tr('component.namespaceName'), onvalue: (x: string) => { if (x) put(path, x, true); if (open) open.hidden = !x; } }),
    h('div', { class: 'row-inline' }, open,
      h('button', { type: 'button', class: 'link', onclick: () => put(path, D.newDialog('notice', tr('dialog.newTitle'), tr('dialog.newButton'))) }, tr('dialog.writeInside')))];
}

function dialogsRows(): HTMLElement[] {
  const v = value(['dialogs']);
  const list: Val[] = Array.isArray(v) ? v : v === undefined ? [] : [v];
  // One tag stands alone; IDs are a list.
  const write = (next: Val[], inPlace = false) => put(['dialogs'], next.length === 1 && typeof next[0] === 'string' && next[0].startsWith('#') ? next[0] : next, inPlace);
  const e = getEngine(), at = (i: number): Path => (Array.isArray(v) ? ['dialogs', i] : ['dialogs']);
  return [row(tr('dialog.dialogs'), ['dialogs'], [
    ...list.map((x, i) => h('div', { class: 'row-inline', 'data-field': id(at(i)) },
      isObj(x) ? h('button', { type: 'button', class: 'secondary grow', onclick: () => { if (complete()) send({ type: 'editDialog', path: at(i) }); } }, `${tr('dialog.editInDialogER')} · ${words(x.title)}`)
        : combo(words(x), () => [...e.data.ids('dialog'), ...(list.length === 1 ? e.data.ids('tag/dialog').map((t) => '#' + t) : [])].map((t) => ({ value: t })), { 'data-path': id(['dialogs', i]), placeholder: tr('component.namespaceName'), onvalue: (t: string) => write(list.map((y, j) => (j === i ? t : y)), true) }),
      typeof x === 'string' && x.startsWith('#') ? tagButton(host, at(i), 'dialog') : typeof x === 'string' ? idButton(host, at(i), 'dialog') : undefined,
      i ? smallButton('↑', tr('component.moveUp'), () => { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; write(n); }) : undefined,
      smallButton('✕', tr('component.delete'), () => write(list.filter((_, j) => j !== i)), 'danger'))),
    h('button', { type: 'button', class: 'add', onclick: () => write([...list, e.data.ids('dialog').find((x) => !list.includes(x)) ?? written('server_links')]) }, tr('dialog.addDialog')),
  ])];
}

function optionRows(path: Path): HTMLElement[] {
  const list = items(value([...path, 'options'])) ?? [];
  const at = [...path, 'options'];
  const object = (v: Val): Obj => (isObj(v) ? v : { id: v });
  const write = (next: Val[]) => put(at, next);
  const first = (o: Val) => isObj(o) && (o.initial === true || num(o.initial) === 1);
  return [row(label('options'), at, [
    ...list.map((o, i) => {
      const p = [...at, i];
      const key = h('input', { type: 'text', spellcheck: false, 'data-path': id([...p, 'id']), 'aria-label': 'id', oninput: () => { const now = value(p); put(p, isObj(now) ? { ...now, id: key.value } : key.value, true); } });
      key.value = words(isObj(o) ? o.id : o);
      const shown = object(o).display;
      const plain = shown === undefined || typeof shown === 'string';
      const name = h('input', { type: 'text', 'data-path': id([...p, 'display']), 'aria-label': label('display'), placeholder: key.value, disabled: !plain, oninput: () => { const { display: _, ...rest } = object(value(p) as Val); put(p, name.value ? { id: rest.id, display: name.value, ...rest } : rest, true); } });
      name.value = words(shown);
      return h('div', { class: 'option-row', 'data-field': id(p) },
        h('input', { type: 'radio', name: 'initial', checked: first(o), title: tr('dialog.firstOption'), 'aria-label': tr('dialog.firstOption'), onchange: () => write(list.map((x, j) => {
          if (j === i) return { ...object(x), initial: true };
          if (!isObj(x)) return x;
          const { initial: _, ...rest } = x;
          return rest;
        })) }),
        h('label', {}, h('small', {}, 'id'), key), h('label', {}, h('small', {}, label('display')), name),
        h('span', { class: 'option-tools' },
          smallButton('T', tr('component.editInTextER'), () => { if (shown === undefined) put(p, { id: object(o).id, display: words(object(o).id), ...object(o) }); host.editText!([...p, 'display']); }),
          i ? smallButton('↑', tr('component.moveUp'), () => { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; write(n); }) : undefined,
          list.length > 1 ? smallButton('✕', tr('component.delete'), () => write(list.filter((_, j) => j !== i)), 'danger') : undefined),
        h('div', { class: 'field-issues' }));
    }),
    h('button', { type: 'button', class: 'add', onclick: () => {
      let n = list.length + 1;
      while (list.some((o) => object(o).id === String(n))) n++;
      write([...list, { id: String(n), display: String(n) }]);
    } }, tr('dialog.addOption')),
  ], { required: true })];
}

function itemRows(path: Path): HTMLElement[] {
  const at = [...path, 'item'], v = value(at);
  const stack: Obj = isObj(v) ? v : { id: v ?? '' };
  const how = isObj(stack.components) ? Object.keys(stack.components).length : 0;
  const de = [...path, 'description'], d = value(de);
  // A text alone, or with the width of its lines.
  const wide = isObj(d) && 'contents' in d;
  return [
    row(tr('dialog.kind.item'), at, [
      combo(words(stack.id), () => getEngine().data.ids('item').map((x) => ({ value: x })), { 'data-path': id([...at, 'id']), placeholder: tr('component.namespaceName'), onvalue: (x: string) => { const now = value(at); if (x) put(at, isObj(now) ? { ...now, id: x } : { id: x }, true); } }),
      h('div', { class: 'row-inline' }, h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInItemComponentERTip'), onclick: () => { if (!isObj(value(at))) put(at, { id: value(at) ?? written('stone') }); host.editItem!(at); } }, tr('component.editInItemComponentER')), how ? h('small', { class: 'hint' }, `(${how})`) : undefined),
    ], { required: true }),
    ...(isObj(v) ? [row(label('count'), [...at, 'count'], [numberControl([...at, 'count'], { optional: true, whole: true, or: 1, range: '1–99' })])] : []),
    row(label('description'), de, textControl(wide ? [...de, 'contents'] : de, { optional: !wide, multi: true })),
    ...(d === undefined ? [] : [row(label('description_width'), [...de, 'width'], [wide ? numberControl([...de, 'width'], { optional: true, whole: true, or: 200, range: '1–1024' })
      : h('button', { type: 'button', class: 'secondary small', onclick: () => put(de, { contents: d, width: 200 }) }, tr('dialog.setWidth'))])]),
  ];
}
function multilineRows(path: Path): HTMLElement[] {
  const at = [...path, 'multiline'], on = value(at) !== undefined;
  const c = h('input', { type: 'checkbox', checked: on, 'data-path': id(at), onchange: () => put(at, c.checked ? {} : undefined) });
  return [row(label('multiline'), at, [c], { inline: true }), ...(on ? [
    row(label('max_lines'), [...at, 'max_lines'], [numberControl([...at, 'max_lines'], { optional: true, whole: true, range: '≥ 1' })]),
    row(label('height'), [...at, 'height'], [numberControl([...at, 'height'], { optional: true, whole: true, range: '1–512' })])] : [])];
}

function rowsOf(p: D.Part): HTMLElement[] {
  const path = p.path, v = value(path), type = D.typeOf(v);
  const plainRows = (ref: Ref, part: string, without: string[]) => fieldsOf(ref, path, ['type', ...without]).map((f) => control(f, [...path, f.key], part));
  switch (p.kind) {
    case 'dialog': {
      const s = h('select', { 'data-path': id(['type']), onchange: () => apply(D.changeKind(draft as Val, s.value as D.Kind, tr('dialog.newButton'))) },
        ...(D.kindOf(v) ? [] : [h('option', { value: '' }, type ?? '—')]), ...D.KINDS.map((k) => h('option', { value: k }, kindName(k))));
      s.value = D.kindOf(v) ?? '';
      const fields = fieldsOf(D.refs.dialog, [], ['type', 'title', 'body', 'inputs', 'action', 'actions', 'yes', 'no', 'exit_action', 'dialogs']);
      const after = value(['after_action']) === 'none';
      return [row(tr('dialog.type'), ['type'], [s, D.kindOf(v) ? h('small', { class: 'hint' }, named('dialog.about.', D.kindOf(v)!)) : undefined]), ...fields.flatMap((f) => {
        const r = control(f, [f.key], 'dialog');
        // Without anything done after a click, the game may not be paused.
        return f.key === 'pause' && after && value(['pause']) !== false ? [r, h('button', { type: 'button', class: 'secondary small', onclick: () => put(['pause'], false) }, tr('dialog.unpause'))] : [r];
      })];
    }
    case 'title': return [row(tr('dialog.title'), path, textControl(path), { required: true })];
    case 'dialogs': return [...dialogsRows()];
    case 'body':
      if (type === 'item') return [...itemRows(path), ...plainRows(D.refs.body, 'item', ['item', 'description'])];
      return fieldsOf(D.refs.body, path, ['type']).map((f) => (f.key === 'contents' ? row(label('contents'), [...path, 'contents'], textControl([...path, 'contents'], { multi: true }), { required: true }) : control(f, [...path, f.key], type ?? '')));
    case 'input': return fieldsOf(D.refs.input, path, ['type']).flatMap((f) => (f.key === 'options' ? optionRows(path) : f.key === 'multiline' ? multilineRows(path)
      : f.key === 'key' ? [row(label('key'), [...path, 'key'], [keyControl([...path, 'key'])], { required: true, about: f.desc })] : [control(f, [...path, f.key], type ?? '')]));
    case 'button':
      if (v === undefined) return [h('button', { type: 'button', class: 'secondary', onclick: () => put(path, { label: tr('dialog.newButton') }) }, '+ ' + partName(p).name)];
      return [...plainRows(D.refs.button, 'button', ['action']), ...actionRows([...path, 'action'])];
  }
}
/** The key of an input. The commands that use it follow it. */
function keyControl(path: Path): HTMLElement {
  const f = h('input', { type: 'text', spellcheck: false, 'data-path': id(path) });
  let old = words(value(path));
  f.value = old;
  f.addEventListener('input', () => put(path, f.value, true));
  f.addEventListener('change', () => {
    const now = f.value;
    if (!now || now === old || !/^[\p{L}\p{N}_]+$/u.test(now)) return;
    let next = draft as Val;
    for (const m of D.macros(next)) if (m.template && m.name === old) next = set(next, m.path, String(get(next, m.path)).split(`$(${old})`).join(`$(${now})`));
    old = now;
    // The field that is gone to next stays: the commands are properties of other parts.
    apply(next, true);
  });
  return f;
}

function renderProps() {
  const a = document.activeElement as HTMLInputElement | null;
  const focus = a && props.contains(a) ? a.getAttribute('data-path') : null;
  const caret = focus && a && 'selectionStart' in a ? a.selectionStart : null;
  const scroll = props.scrollTop, same = props.dataset.part === id(chosen);
  props.dataset.part = id(chosen);
  const p = D.partsOf(shown()).find((x) => id(x.path) === id(chosen));
  if (!p) { props.replaceChildren(); props.hidden = true; return; }
  props.hidden = false;
  const [key, i] = p.path as [string, number];
  const count = p.listed ? (items(value([key])) ?? []).length : 0;
  const known = p.kind !== 'body' && p.kind !== 'input' || !!D.typeOf(value(p.path));
  props.replaceChildren(
    h('div', { class: 'pane-title' }, tr('dialog.properties')),
    h('div', { class: 'prop-head' }, h('strong', {}, partName(p).name),
      p.listed ? h('span', {}, smallButton('↑', tr('component.moveUp'), () => shift(key, i, Math.max(0, i - 1))), smallButton('↓', tr('dialog.moveDown'), () => shift(key, i, Math.min(count - 1, i + 1))),
        smallButton('⧉', tr('component.duplicate'), () => { chosen = [key, i + 1]; apply(D.duplicate(changing(key), key, i)); })) : undefined,
      p.needed ? undefined : smallButton('✕', tr('component.delete'), () => apply(D.remove(changing(p.path[0]), p.path)), 'danger')),
    h('div', { class: 'field-issues rest' }),
    ...(known ? rowsOf(p) : [rawInput(host, p.path, value(p.path) ?? {})]));
  props.scrollTop = same ? scroll : 0;
  if (focus) {
    const n = props.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(focus)}"]`);
    if (n) refocus(n);
    if (n && caret !== null) try { n.setSelectionRange(caret, caret); } catch { /* not a text field */ }
  }
  check();
}

/** Shows the problems next to the closest value. */
function check() {
  props.querySelectorAll('.field-issues').forEach((x) => x.replaceChildren());
  for (const i of issues) {
    if (id(partAt(i.path)) !== id(chosen)) continue;
    let slot: Element | null | undefined;
    for (let p: Path = i.path; !slot; p = p.slice(0, -1)) {
      slot = props.querySelector(`[data-field="${CSS.escape(id(p))}"]`)?.querySelector(':scope > .field-issues');
      if (!p.length) break;
    }
    // One of no field is told above them all.
    (slot ?? props.querySelector('.field-issues.rest'))?.append(h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon' }, i.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, ...rich(i.message)), i.code === NEEDLESS ? plainButton() : undefined,
      ...(i.fixes ?? []).slice(0, 2).map((f) => h('button', { type: 'button', class: 'secondary small', onclick: () => {
        let next = draft as Val;
        for (const op of f.ops) next = set(next, op.path, op.value);
        apply(next ?? null);
      } }, f.title))));
  }
}

// ---- messages --------------------------------------------------------------------------------------------

const fromFile = (next: FileState): Val | null => (typeof next.saved === 'object' && next.saved !== null ? clone(next.saved as Val) : null);

window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  try {
    receive(data);
  } catch (e) {
    // Said on the page, not a blank page: the tab can be closed and opened again.
    console.error(e);
    showProblem(tr('dialog.drawError', e instanceof Error ? e.message : String(e)));
  }
});

/** Whether the dialog came: until then the page asks for it again (a message may be lost while the tab moves to its window). */
let started = false;

function receive(data: ToPage) {
  switch (data.type) {
    case 'names':
      names = data.names;
      if (engine) engine.data.workspace = names;
      break;
    case 'picture': {
      if (data.turn !== turn) break;
      if (json(data.issues) !== json(commands)) { commands = data.issues; renderTop(); renderSide(); check(); }
      void screen.setPicture(data).catch((e) => { console.error(e); showProblem(tr('dialog.drawError', String(e))); });
      const text = (s: Span[]) => s.map((x) => x.text).join('');
      screen.el.setAttribute('aria-label', `${text(data.scene.title)} · ${[...(data.scene.grid?.buttons ?? []), ...data.scene.footer].map((b) => text(b.label)).join(', ')}`);
      const note = stageTools.parentElement!.querySelector('.no-game');
      if (data.installed) note?.remove();
      else if (!note) said.before(h('div', { class: 'hint no-game' }, tr('component.minecraftIsNotInstalledSo', data.version)));
      break;
    }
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
      draft = data.pending !== undefined ? clone(data.pending as Val | null) : clone(baseline);
      undoStack = [];
      redoStack = [];
      const kept = vscode.getState();
      if (kept?.uri === uri || !kept) { if (Array.isArray(kept?.chosen)) chosen = kept.chosen; }
      if (SIZES.some(([w, hi]) => kept?.size?.[0] === w && kept.size[1] === hi)) screen.size = kept.size;
      if (kept && 'lines' in kept) outputLines = kept.lines;
      if (isObj(kept?.samples)) samples = kept.samples;
      sizer.dom.title = tr('dialog.dragHeight');
      sizer.dom.setAttribute('aria-label', tr('dialog.dragHeight'));
      report();
      render();
      break;
    }
    case 'update': {
      const wasDirty = dirty();
      file = data;
      uri = data.uri;
      conflict = data.conflict;
      // What was there stays on the page until it is back.
      if (file.error) { renderTop(); renderBanner(); break; }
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
  if (e.key === 'Escape' && playing && !field && !adding) { const s = screen.scene; if (s) { if (!s.escape) say(tr('dialog.escapeOff')); else ran(s.cancel); } }
});

send({ type: 'ready' });
{
  let tries = 0;
  const again = setInterval(() => { if (started || ++tries > 20) clearInterval(again); else send({ type: 'ready' }); }, 1500);
}
