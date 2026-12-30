// The page of the recipe editor: the window of the block a recipe is made in (a crafting table, a furnace,
// a brewing stand, …), drawn with the game's own texture, whose slots are edited by double-clicking them.
// Changes stay here, with undo and redo, until they are saved, as in the text component editor.
import { isDelete } from '../../item/webview/keys.ts';
import { canvas, image, show, SIZE } from '../../item/webview/look.ts';
import type { Look, Span } from '../../item/core/look.ts';
import { pressed, readShortcuts, type Shortcuts } from '../../text/shortcuts.ts';
import type { FileState, ToExtension, ToPage } from '../protocol.ts';
import type { Pictures } from '../pictures.ts';
import { blankRoot, convertFormat, displayIngredient, FORMATS, formatFits, formatFor, formatLabel, incomplete, readRoot, updateSlot, type FormatName, type Recipe } from '../recipe.ts';
import {
  changeType, componentsAllowed, countAllowed, setPath, setFieldValue, potionsFrom, potionsText, fieldsOf, fieldText, getPath, missing, readResult, resultOf, setField, setIngredient, slotValues, typeDef, typeIn,
  typeLabel, typesOf, writeResult, slotLabel, fieldLabel, stationLabel, type FieldDef, type SlotDef, type Station, type TypeDef,
} from '../types.ts';
import { setTexts, tr } from '../texts.ts';
import { AUTO, VERSIONS } from '../../text/versions.ts';

// The completion of the text component editor, which asks the extension through the same connection.
import { vscode as host } from '../../../webview/host.ts';
import { receiveCompletions, suggest } from '../../../webview/suggest.ts';
import { resizer } from '../../../webview/resizer.ts';
import { goesOn, undoKeys } from '../../item/webview/undo.ts';

type Json = any;
const vscode = host as unknown as { postMessage(m: ToExtension): void; setState(s: unknown): void };
const send = (m: ToExtension) => vscode.postMessage(m);
const mac = /Mac/.test(navigator.platform);

// ---- the windows of the game ----------------------------------------------------------------------

/** Where a window has its slots, in pixels of its texture of 176 × 166, as in the game. */
interface Window {
  tex?: string; cut: number; places: Record<number, [number, number]>; title: [number, number] | 'center'; arrow?: [number, number];
  /** Slots of the window that no recipe uses: the fuel of a furnace, the middle bottle of a brewing stand. */
  fixed?: [number, number][];
}
const T = (n: string) => `assets/minecraft/textures/gui/container/${n}.png`;
const grid = (x: number, y: number): Record<number, [number, number]> => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, [x + (i % 3) * 18, y + Math.floor(i / 3) * 18]]));
const furnace = (tex: string): Window => ({ tex: T(tex), cut: 77, places: { 0: [56, 17], 2: [116, 35] }, title: 'center', fixed: [[56, 53]] });
const WINDOWS: Record<Station, Window> = {
  crafting: { tex: T('crafting_table'), cut: 77, places: { ...grid(30, 17), 9: [124, 35] }, title: [29, 6] },
  furnace: furnace('furnace'),
  blast_furnace: furnace('blast_furnace'),
  smoker: furnace('smoker'),
  // A campfire has no window: its two slots, drawn as the game draws slots.
  campfire: { cut: 60, places: { 0: [56, 26], 2: [116, 26] }, title: 'center', arrow: [80, 26] },
  stonecutter: { tex: T('stonecutter'), cut: 77, places: { 0: [20, 33], 2: [143, 33] }, title: [8, 4] },
  smithing: { tex: T('smithing'), cut: 77, places: { 0: [8, 48], 1: [26, 48], 2: [44, 48], 3: [98, 48] }, title: [44, 15] },
  brewing: { tex: T('brewing_stand'), cut: 77, places: { 0: [56, 51], 2: [102, 51], 3: [79, 17] }, title: 'center', fixed: [[79, 58], [17, 17]] },
};
/** Pixels of the screen for a pixel of the window, in halves: as large as the page allows, so that it fits beside a text editor too. */
const scale = (height: number) => Math.max(1, Math.min(4, Math.floor(Math.min((document.documentElement.clientWidth - 80) / 176, (ui.bench.offsetHeight - 48) / height) * 2) / 2));

// ---- the page ----------------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
function icon(...paths: Record<string, string>[]) {
  const root = document.createElementNS(NS, 'svg');
  root.setAttribute('viewBox', '160 160 704 704');
  root.setAttribute('aria-hidden', 'true');
  for (const attributes of paths) {
    const p = document.createElementNS(NS, 'path');
    for (const [name, value] of Object.entries(attributes)) p.setAttribute(name, value);
    root.append(p);
  }
  return root;
}
const line = { fill: 'none', stroke: 'currentColor' };
const clipboardIcon = () => icon(
  { ...line, 'stroke-width': '47', d: 'M372 260H300a26 26 0 0 0-26 26V804a26 26 0 0 0 26 26H724a26 26 0 0 0 26-26V286a26 26 0 0 0-26-26H652' },
  { fill: 'currentColor', 'fill-rule': 'evenodd', d: 'M409 217H465a47 47 0 0 1 94 0H616a14 14 0 0 1 14 14V296a14 14 0 0 1-14 14H409a14 14 0 0 1-14-14V231a14 14 0 0 1 14-14ZM512 197a20 20 0 1 0 0 40a20 20 0 1 0 0-40Z' },
  { ...line, 'stroke-width': '24', 'stroke-linecap': 'round', d: 'M446 416H662M362 490H662M362 565H662M362 641H662M362 716H540' });
const checkIcon = () => icon({ ...line, 'stroke-width': '70', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'M270 530L440 700L760 340' });

/** Builds the page once the texts are known. */
function build() {
  const ui = {
    title: el('h1', {}, tr('recipe.title')),
    dot: el('span', { class: 'dot', role: 'img', title: tr('recipe.unsaved'), 'aria-label': tr('recipe.unsaved'), hidden: '' }),
    detail: el('button', { class: 'detail', type: 'button', title: tr('recipe.showSource') }),
    type: el('select', { class: 'typepick', 'aria-label': tr('recipe.typeLabel'), title: tr('recipe.typeLabel') }),
    format: el('select', { class: 'typepick formatpick', 'aria-label': tr('recipe.formatLabel'), title: tr('recipe.formatLabel') }),
    formatAsk: el('div', { class: 'banner formatask', role: 'note', hidden: '' }),
    version: el('select', { class: 'version', 'aria-label': tr('recipe.minecraftVersion') }),
    components: el('button', { class: 'tool', type: 'button', title: tr('recipe.editComponentsTip'), hidden: '' }, tr('recipe.editComponents')),
    dialogComponents: el('button', { class: 'secondary', type: 'button', title: tr('recipe.editComponentsTip') }, tr('recipe.editComponents')),
    tag: el('button', { class: 'tool', type: 'button', hidden: '', title: tr('recipe.editTagTip') }, tr('recipe.editTag')),
    dialogTag: el('button', { class: 'secondary', type: 'button', title: tr('recipe.editTagTip') }, tr('recipe.editTag')),
    save: el('button', { class: 'tool save', type: 'button', disabled: '' }, tr('recipe.save')),
    undo: el('button', { class: 'tool', type: 'button', disabled: '' }, tr('recipe.undo')),
    redo: el('button', { class: 'tool', type: 'button', disabled: '' }, tr('recipe.redo')),
    hint: el('span', { class: 'grouplabel' }, tr('recipe.hint')),
    status: el('span', { class: 'status', role: 'status' }),
    banner: el('div', { class: 'banner', role: 'alert', hidden: '' }),
    note: el('div', { class: 'banner', role: 'note', hidden: '' }),
    pagebox: el('div', { class: 'pagebox' }),
    bench: el('section', { class: 'page', hidden: '' }),
    window: el('div', { class: 'mc-window' }),
    back: canvas(176, 166),
    windowTitle: el('span', { class: 'mc-window-title' }),
    fields: el('div', { class: 'fields', hidden: '' }),
    copy: el('button', { class: 'copy', type: 'button', title: tr('recipe.copy'), 'aria-label': tr('recipe.copy') }, clipboardIcon()),
    copied: el('span', { class: 'copied', role: 'status' }),
    output: el('output', { tabindex: '0', 'aria-label': 'JSON' }),
    dialog: el('dialog', { 'aria-labelledby': 'slot-title' }),
    form: el('form', {}),
    slotTitle: el('h2', { id: 'slot-title' }),
    help: el('p', { class: 'note' }),
    item: el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off' }),
    quantity: el('label', {}),
    count: el('input', { type: 'number', min: '1', step: '1', value: '1' }),
    problem: el('p', { class: 'problem', role: 'alert' }),
    clear: el('button', { class: 'secondary remove', type: 'button' }, tr('recipe.clearSlot')),
    cancel: el('button', { class: 'secondary', type: 'button' }, tr('recipe.cancel')),
    apply: el('button', { class: 'primary', type: 'submit' }, tr('recipe.apply')),
  };
  ui.back.className = 'mc-window-back';
  ui.window.append(ui.back, ui.windowTitle);
  ui.quantity.append(tr('recipe.count'), ui.count);
  ui.form.append(ui.slotTitle, ui.help, el('label', {}, tr('recipe.itemId'), ui.item), ui.quantity, ui.problem,
    el('div', { class: 'buttons' }, ui.clear, ui.dialogComponents, ui.dialogTag, ui.cancel, ui.apply));
  ui.dialog.append(ui.form);
  ui.bench.append(ui.window);
  ui.pagebox.append(ui.bench, ui.fields);
  const app = document.getElementById('app')!;
  const sizer = resizer(ui.output, tr('recipe.dragToChangeTheHeight'), (lines) => { outputLines = lines; send({ type: 'outputLines', lines }); });
  sizeOutput = () => {
    // As high as the window has room for, beside 240 pixels for the page.
    const line = parseFloat(getComputedStyle(ui.output).lineHeight);
    const room = ui.output.offsetHeight + ui.pagebox.offsetHeight - (app.scrollHeight - app.clientHeight) - 240;
    sizer.set(Math.max(3, Math.floor((room - 16) / line)), 1, outputLines);
  };
  app.replaceChildren(
    // The Minecraft version, chosen as in the text component editor.
    el('header', {}, ui.title, ui.dot, ui.detail, ui.type, ui.format, el('label', { class: 'versionpick' }, el('span', {}, 'Minecraft'), ui.version)),
    el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': tr('recipe.title') },
      el('div', { class: 'group' }, ui.save), el('div', { class: 'group' }, ui.undo, ui.redo), el('div', { class: 'group' }, ui.components, ui.tag), el('div', { class: 'group' }, ui.hint), ui.status),
    ui.banner, ui.formatAsk, ui.note,
    ui.pagebox,
    sizer.dom,
    el('footer', {}, el('div', { class: 'label' }, 'JSON', ui.copied, ui.copy), ui.output),
    ui.dialog,
  );
  return ui;
}
let ui: ReturnType<typeof build>;
/** The height of the JSON in lines, as far as the window has room; one while none is chosen. */
let outputLines: number | undefined;
let sizeOutput = () => {};

// ---- what is shown -------------------------------------------------------------------------------

let uri = '';
let file: FileState;
/** The recipe of the page; it differs from the file while there are unsaved changes. */
let draft: unknown;
let conflict = false;
/** The text of the file the unsaved changes started from, kept for a restart. */
let base = '';
let undoStack: string[] = [];
let redoStack: string[] = [];
let shortcuts: Shortcuts;
let saving = false;
/** An empty file: its crafting table is empty, and is filled in written as the version reads recipes. */
let blank: FormatName | undefined;
/** Why saving or a change did not happen, shown until the next change. */
let saveProblem: string | undefined;
function setFile(next: FileState) {
  file = next;
  blank = next.empty ? formatFor(next.version) : undefined;
}
/** The place the dialog edits. */
let selected = 0;
/** The place chosen by a click, for Ctrl+C, Ctrl+V and Delete. */
let picked: number | undefined;
/**
 * The slots of the grid the items were put in. The file keeps the pattern as small as the game does (and a
 * shapeless recipe has no places at all), so the page remembers where they stand instead of moving them.
 */
let layout: number[] | undefined;

const json = (v: unknown) => (v === undefined ? '' : JSON.stringify(v));
const dirty = () => draft !== undefined && json(draft) !== json(file.saved);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** A place of the window: what it holds, and what can be put in it. */
interface Place { value: string; label: string; count: number; result: boolean; tags: boolean; countable: boolean; slot?: SlotDef }
/** What the page shows: the recipe as its type reads it, or why it cannot be read. */
interface View {
  root: Json;
  def?: TypeDef;
  station: Station;
  places: Map<number, Place>;
  /** Crafting with a grid, read by recipe.ts. */
  grid?: Recipe;
}

/** A grid recipe that is still being filled in: an empty grid or result is fine until it is saved. */
const partial = (root: Json) => {
  if (blank) return blank;
  const r = root?.result;
  const empty = (Array.isArray(root?.pattern) && !root.pattern.length) || (Array.isArray(root?.ingredients) && !root.ingredients.length) || r === '' || r?.id === '' || r?.item === '';
  return empty ? formatFor(file.version) : undefined;
};

function view(): View | string | undefined {
  if (draft === undefined && !blank) return file.error;
  const root = clone(draft ?? blankRoot(file.version));
  const def = typeDef(root?.type);
  try {
    if (!def || def.grid) {
      const r = placed(readRoot(root, partial(root)));
      const places = new Map<number, Place>();
      r.slots.forEach((v, i) => places.set(i, { value: displayIngredient(v), label: tr('recipe.ingredientN', i + 1), count: 1, result: false, tags: true, countable: false }));
      places.set(9, { value: r.resultId, label: tr('recipe.result'), count: r.count, result: true, tags: false, countable: true });
      return { root: r.root, def, station: 'crafting', places, grid: r };
    }
    const places = new Map<number, Place>();
    for (const [place, { slot, value }] of slotValues(root, def, file.version)) {
      places.set(place, { value, label: slotLabel(slot.name), count: 1, result: false, tags: true, countable: false, slot });
    }
    const r = resultOf(def, file.version);
    if (r) {
      const { id, count } = readResult(root, r);
      places.set(r.place, { value: id, label: tr('recipe.result'), count, result: true, tags: false, countable: countAllowed(r.kind, file.version, getPath(root, r.path)) });
    }
    return { root, def, station: def.station, places };
  } catch (e) {
    return (e as Error).message;
  }
}

/** The grid recipe with its slots moved to the layout: a shaped one as a whole, a shapeless one item by item. */
function placed(r: Recipe): Recipe {
  const filled = r.slots.flatMap((v, i) => (v ? [i] : []));
  if (!layout || layout.length !== filled.length || !filled.length) return r;
  const slots: unknown[] = Array(9).fill(null);
  if (r.shaped) {
    const col = (i: number) => i % 3, row = (i: number) => Math.floor(i / 3);
    const dx = Math.min(...layout.map(col)) - Math.min(...filled.map(col));
    const dy = Math.min(...layout.map(row)) - Math.min(...filled.map(row));
    for (const i of filled) {
      const x = col(i) + dx, y = row(i) + dy;
      if (x < 0 || x > 2 || y < 0 || y > 2) return r;
      slots[y * 3 + x] = r.slots[i];
    }
  } else filled.forEach((i, j) => { slots[layout![j]] = r.slots[i]; });
  return { ...r, slots };
}
const layoutOf = (r: Recipe) => r.slots.flatMap((v, i) => (v ? [i] : []));

/** Tells the extension, and keeps what is needed to bring the tab back after a restart. */
function report() {
  const d = dirty();
  if (d && !base) base = file.text;
  if (!d) base = '';
  vscode.setState({ uri, pending: d ? draft : undefined, base: d ? base : undefined });
  send({ type: 'dirty', dirty: d, recipe: d ? draft : undefined });
}

const snapshot = () => JSON.stringify([draft ?? null, layout ?? null]);
function restore(text: string) {
  const [d, l] = JSON.parse(text) as [unknown, number[] | null];
  draft = d ?? undefined;
  layout = l ?? undefined;
}
/** The recipe written in another form (see FORMATS): an unsaved change; what that form cannot say is refused. */
function changeFormat(to: FormatName) {
  const v = view();
  if (typeof v !== 'object' || !v.grid) return;
  const next = convertFormat(clone(v.root), to);
  if (next === undefined) { problem(tr('recipe.err.cannotConvert', formatLabel(FORMATS[to]))); return; }
  change(next, layout);
}

/** The forms a recipe can be written in, the one it has chosen. */
let formatsShown = '';
function renderFormat(r: Recipe | undefined) {
  const pick = ui.format as HTMLSelectElement;
  pick.hidden = !r;
  if (!r) return;
  const names: FormatName[] = r.bedrock ? ['bedrock'] : ['legacy', 'components', 'modern', ...(r.format.name === 'shorthand' ? ['shorthand' as const] : [])];
  const key = JSON.stringify([names, document.documentElement.lang]);
  if (key !== formatsShown) {
    formatsShown = key;
    pick.replaceChildren(...names.map((n) => el('option', { value: n }, formatLabel(FORMATS[n]))));
  }
  pick.value = r.format.name;
  pick.disabled = r.bedrock;
}

/**
 * A form the version does not read: asks to write the recipe as the version reads recipes, or the other way
 * round, to set a version that reads this form.
 */
function renderFormatAsk(r: Recipe | undefined) {
  const ask = ui.formatAsk;
  if (!r || r.bedrock || r.blank || formatFits(r.format, file.version)) { ask.hidden = true; ask.replaceChildren(); return; }
  const to = formatFor(file.version);
  const canConvert = convertFormat(clone(r.root), to) !== undefined;
  // The newest version that reads this form.
  const version = VERSIONS.find((v) => formatFits(r.format, v));
  const button = (text: string, run: () => void) => {
    const b = el('button', { class: 'secondary', type: 'button' }, text);
    b.addEventListener('click', run);
    return b;
  };
  const buttons = [
    canConvert ? button(tr('recipe.changeFormat', formatLabel(FORMATS[to])), () => changeFormat(to)) : undefined,
    version ? button(tr('recipe.changeVersion', version), () => send({ type: 'version', version })) : undefined,
  ].filter((x): x is HTMLButtonElement => !!x);
  ask.replaceChildren(
    el('span', {}, tr('recipe.formatNotRead', file.version, formatLabel(r.format)) + (canConvert ? ' ' + tr('recipe.changeFormatQuestion') : '')),
    ...(buttons.length ? [el('span', { class: 'actions' }, ...buttons)] : []));
  ask.className = 'banner formatask';
  ask.hidden = false;
}

function change(next: unknown, nextLayout?: number[]) {
  saveProblem = undefined;
  if (!goesOn()) undoStack.push(snapshot());
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
  draft = next;
  layout = nextLayout;
  report();
  render();
}
function undo() {
  const prev = undoStack.pop();
  if (prev === undefined) return;
  redoStack.push(snapshot());
  restore(prev);
  report();
  render();
}
function redo() {
  const next = redoStack.pop();
  if (next === undefined) return;
  undoStack.push(snapshot());
  restore(next);
  report();
  render();
}
/** The recipe as it was when saving was asked: what was changed after it is not in the file. */
let savedDraft = '';
function save() {
  if (saving || ui.save.disabled) return;
  // A recipe being written is saved once it is one.
  const v = view();
  const problem = typeof v !== 'object' ? undefined : v.grid ? incomplete(v.grid) : v.def ? missing(v.root, v.def, file.version) : undefined;
  if (problem) {
    saveProblem = problem;
    render();
    return;
  }
  saving = true;
  savedDraft = json(draft);
  ui.save.disabled = true;
  send({ type: 'save' });
}

let statusTimer: ReturnType<typeof setTimeout> | undefined;
function showStatus(text: string) {
  ui.status.textContent = text;
  clearTimeout(statusTimer);
  if (text) statusTimer = setTimeout(() => { ui.status.textContent = ''; }, 3000);
}
function banner(target: HTMLElement, text: string | undefined, kind: 'warning' | 'error' = 'warning') {
  target.textContent = text ?? '';
  target.className = `banner ${kind}`;
  target.hidden = !text;
}

function render() {
  const v = view();
  const d = dirty();
  ui.dot.hidden = !d;
  ui.save.disabled = saving || !d;
  ui.undo.disabled = !undoStack.length;
  ui.redo.disabled = !redoStack.length;
  ui.detail.textContent = file.file;
  renderVersion();
  ui.output.textContent = draft === undefined ? file.text : JSON.stringify(draft, null, 2);
  const shown = typeof v === 'object' ? v : undefined;
  ui.bench.hidden = !shown;
  ui.hint.hidden = !shown;
  // The file changed, or cannot be read, while there are unsaved changes: they stay, and saving replaces it.
  banner(ui.banner, typeof v === 'string' ? v : saveProblem ?? (d && (conflict || file.error) ? tr('recipe.changedInFile') : undefined), (typeof v === 'string' && v !== file.error) || saveProblem ? 'error' : 'warning');
  renderTypes(shown);
  if (!shown) {
    ui.title.textContent = tr('recipe.title');
    renderFormat(undefined);
    renderFormatAsk(undefined);
    ui.fields.hidden = true;
    banner(ui.note, undefined);
    if (ui.dialog.open) ui.dialog.close();
    return;
  }
  const r = shown.grid;
  ui.title.textContent = r ? (r.shaped ? tr('recipe.shaped') : tr('recipe.shapeless')) : stationLabel(shown.station);
  renderFormat(r);
  renderFormatAsk(r);
  const multi = r && Array.isArray(r.recipe.result) && r.recipe.result.length > 1;
  const def = shown.def;
  const notes = [
    ...(blank && draft === undefined ? [tr('recipe.emptyNote')] : []),
    ...(def && !typeIn(def, file.version) ? [tr('recipe.typeNotIn', file.version, typeLabel(def.type))] : []),
    ...(def?.special && !shown.places.size ? [tr('recipe.specialNote')] : []),
    ...(multi ? [tr('recipe.multiResult')] : []),
  ];
  banner(ui.note, notes.join(' ') || undefined);
  renderWindow(shown);
  renderFields(shown);
  const res = resultPath(shown);
  ui.components.hidden = !res;
  ui.components.disabled = !res || !shown.places.get(res.place)?.value;
  showTag();
}

// ---- the version, and the components of the result ---------------------------------------------------

let versionsShown = '';
/** As the text component editor shows it: Auto with what it stands for, then the versions. */
function renderVersion() {
  const { setting, auto } = file.choice;
  const choices = [AUTO, ...VERSIONS];
  if (!choices.includes(setting)) choices.push(setting);
  const key = JSON.stringify([choices, setting, auto]);
  if (key === versionsShown) return;
  versionsShown = key;
  ui.version.replaceChildren(...choices.map((v) => el('option', { value: v }, v === AUTO ? `${AUTO} (${auto.version})` : v)));
  ui.version.value = setting;
  ui.version.title = file.versionNote;
}

/** Where the result is, if it can have components in this version. */
function resultPath(v: View): { path: string[]; place: number } | undefined {
  if (v.grid) return !v.grid.bedrock && v.grid.format.resultKey === 'id' ? { path: ['result'], place: 9 } : undefined;
  const r = v.def && resultOf(v.def, file.version);
  return r && componentsAllowed(r.kind, file.version) ? { path: r.path, place: r.place } : undefined;
}
/** Opens the item component editor on the result; a result written as an ID alone becomes an item stack first. */
/** The tag that is written somewhere, when it is one alone. */
const tagIn = (value: string | undefined) => { const m = /^#([a-z0-9_.-]+:)?([a-z0-9_./-]+)$/.exec(value?.trim() ?? ''); return m ? (m[1] ?? 'minecraft:') + m[2] : undefined; };
/** The slot that is chosen may have a tag, which TagER edits. */
function showTag() { ui.tag.hidden = picked === undefined || !tagIn(placeOf(picked)?.value); }
function editTag(place: number | undefined) { const id = place === undefined ? undefined : tagIn(placeOf(place)?.value); if (id) send({ type: 'editTag', place: place!, id }); }
function editComponents() {
  const v = view();
  if (typeof v !== 'object') return;
  const res = resultPath(v);
  if (!res || !v.places.get(res.place)?.value) return;
  const cur = getPath(v.root, res.path);
  if (typeof cur === 'string') {
    const root = clone(v.root);
    setPath(root, res.path, { id: cur });
    change(root, layout);
  }
  send({ type: 'editResult', path: res.path });
}

// ---- the type --------------------------------------------------------------------------------------

let typesShown = '';
function renderTypes(v: View | undefined) {
  const current = v?.def?.type ?? '';
  const bedrock = !!v && !v.def;
  const list = typesOf(file.version).map((t) => t.type);
  if (current && !list.includes(current)) list.push(current);
  const key = JSON.stringify([list, current, bedrock, !!v]);
  if (key === typesShown) return;
  typesShown = key;
  ui.type.hidden = !v;
  ui.type.disabled = bedrock;
  ui.type.replaceChildren(...(bedrock ? [el('option', { value: '' }, 'Bedrock')] : list.map((t) => {
    const o = el('option', { value: t }, typeLabel(t));
    if (t === current) o.selected = true;
    return o;
  })));
}
function chooseType(type: string) {
  const v = view();
  const def = typeDef(type);
  if (typeof v !== 'object' || !def || def.type === v.def?.type) return;
  change(changeType(v.root, def, file.version, file.namespacedIds));
}

// ---- the window and its slots ------------------------------------------------------------------------

const slotButtons = new Map<number, HTMLButtonElement>();
let windowShown = '';

/** Draws the window of the station: its texture, or slots drawn as the game draws them. */
function renderWindow(v: View) {
  const w = WINDOWS[v.station];
  const height = w.cut + 7;
  const S = scale(height);
  const key = JSON.stringify([v.station, S, !!(w.tex && known.textures[w.tex]), [...v.places.keys()]]);
  if (key !== windowShown) {
    windowShown = key;
    ui.window.style.width = `${176 * S}px`;
    ui.window.style.height = `${height * S}px`;
    ui.back.width = 176 * S;
    ui.back.height = height * S;
    ui.windowTitle.textContent = stationLabel(v.station);
    ui.windowTitle.style.fontSize = `${7 * S}px`;
    if (w.title === 'center') Object.assign(ui.windowTitle.style, { left: '0', right: '0', top: `${6 * S}px`, textAlign: 'center' });
    else Object.assign(ui.windowTitle.style, { left: `${w.title[0] * S}px`, right: '', top: `${w.title[1] * S}px`, textAlign: 'left' });
    void drawBack(w, S, height);
    for (const b of slotButtons.values()) b.remove();
    for (const u of ui.window.querySelectorAll('.mc-unused')) u.remove();
    // Slots this type does not use: faded, and nothing can be put in them.
    const unused = [...Object.entries(w.places).filter(([p]) => !v.places.has(Number(p))).map(([, at]) => at), ...(w.fixed ?? [])];
    for (const [x, y] of unused) {
      const u = el('div', { class: 'mc-unused', title: tr('recipe.unusedSlot'), 'aria-hidden': 'true' });
      Object.assign(u.style, { left: `${(x - 1) * S}px`, top: `${(y - 1) * S}px`, width: `${18 * S}px`, height: `${18 * S}px` });
      u.style.setProperty('--s', String(S));
      ui.window.append(u);
    }
    slotButtons.clear();
    for (const [p, [x, y]] of Object.entries(w.places)) {
      const place = Number(p);
      if (!v.places.has(place)) continue;
      const b = el('button', { class: 'mc-slot', type: 'button' });
      Object.assign(b.style, { left: `${(x - 1) * S}px`, top: `${(y - 1) * S}px`, width: `${18 * S}px`, height: `${18 * S}px` });
      b.style.setProperty('--s', String(S));
      wireSlot(b, place);
      slotButtons.set(place, b);
      ui.window.append(b);
    }
    if (picked !== undefined && !slotButtons.has(picked)) picked = undefined;
  }
  for (const [place, b] of slotButtons) {
    const p = v.places.get(place)!;
    renderSlot(b, p);
    b.classList.toggle('picked', place === picked);
  }
  askPictures([...v.places.values()].map((p) => p.value), w.tex);
}

async function drawBack(w: Window, S: number, height: number) {
  const x = ui.back.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  const img = w.tex ? await image(known.textures[w.tex]) : undefined;
  x.clearRect(0, 0, ui.back.width, ui.back.height);
  if (img) {
    // The window above the inventory, and its bottom edge; textures of 256 pixels, or more in resource packs.
    const k = img.width / 256;
    x.drawImage(img, 0, 0, 176 * k, w.cut * k, 0, 0, 176 * S, w.cut * S);
    // Below the cut, the plain inside of the window, then its bottom border alone (rows above it hold the hotbar).
    x.drawImage(img, 0, (w.cut - 1) * k, 176 * k, k, 0, w.cut * S, 176 * S, 3 * S);
    x.drawImage(img, 0, 162 * k, 176 * k, 4 * k, 0, (w.cut + 3) * S, 176 * S, 4 * S);
    return;
  }
  // Without the game: the grey of its windows, slots as it draws them, and an arrow.
  x.fillStyle = '#c6c6c6'; x.fillRect(0, 0, 176 * S, height * S);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 176 * S, 2 * S); x.fillRect(0, 0, 2 * S, height * S);
  x.fillStyle = '#555'; x.fillRect(0, (height - 2) * S, 176 * S, 2 * S); x.fillRect((176 - 2) * S, 0, 2 * S, height * S);
  for (const [sx, sy] of Object.values(w.places)) {
    x.fillStyle = '#373737'; x.fillRect((sx - 1) * S, (sy - 1) * S, 18 * S, 18 * S);
    x.fillStyle = '#fff'; x.fillRect(sx * S, sy * S, 17 * S, 17 * S);
    x.fillStyle = '#8b8b8b'; x.fillRect(sx * S, sy * S, 16 * S, 16 * S);
  }
  const [ax, ay] = w.arrow ?? [90, 35];
  x.fillStyle = '#8b8b8b';
  x.fillRect(ax * S, (ay + 6) * S, 14 * S, 4 * S);
  for (let i = 0; i < 8; i++) x.fillRect((ax + 14 + i) * S, (ay + i) * S, S, (16 - 2 * i) * S);
}

/**
 * The pictures the extension drew, for the slots and the suggestions: what each value (an item ID, a #tag,
 * or several joined by |) holds, and how those items look in the version of the datapack.
 */
const known = { version: '', lists: {} as Record<string, string[]>, looks: {} as Record<string, Look | null>, textures: {} as Pictures['textures'] };
const asking = new Set<string>();
/** Values holding several items show them in turn, a second each, as the game does. */
let tick = 0;
const plain = (spans: Span[]) => spans.map((s) => s.text).join('');

function forVersion() {
  if (known.version === file.version) return;
  Object.assign(known, { version: file.version, lists: {}, looks: {}, textures: {} });
  asking.clear();
}
/** Asks for the pictures, and the window, that are not known yet. */
function askPictures(values: string[], gui?: string) {
  forVersion();
  const need = [...new Set(values)].filter((v) => v && !(v in known.lists) && !asking.has(v));
  const window = gui && !(gui in known.textures) && !asking.has(gui) ? [gui] : [];
  if (!need.length && !window.length) return;
  [...need, ...window].forEach((v) => asking.add(v));
  send({ type: 'pictures', values: need, gui: window });
}
function remember(p: Pictures) {
  if (p.version !== known.version) return;
  p.values.forEach((v, i) => { known.lists[v] = p.slots[i] ?? []; asking.delete(v); });
  Object.assign(known.looks, p.looks);
  Object.assign(known.textures, p.textures);
  // A window that is not in the game stays as it is drawn without it.
  for (const k of [...asking]) if (k.startsWith('assets/')) { asking.delete(k); if (!(k in known.textures)) known.textures[k] = undefined as never; }
}
const drawable = (value: string) => (known.lists[value] ?? []).filter((id) => known.looks[id]);

function renderSlot(button: HTMLButtonElement, p: Place) {
  const ids = p.value ? drawable(p.value) : [];
  const id = ids.length ? ids[tick % ids.length] : '';
  const look = id ? known.looks[id] as Look : undefined;
  const key = JSON.stringify([p.value, id, p.count, p.label]);
  if (button.dataset.key === key) return;
  button.dataset.key = key;
  button.replaceChildren(el('span', { class: 'mc-slot-light' }));
  const name = look ? plain(look.name) : '';
  button.title = p.value ? `${p.label}\n${name && name !== p.value ? `${name}\n` : ''}${p.value}` : p.label;
  button.setAttribute('aria-label', p.value ? `${p.label}: ${name || p.value}` : tr('recipe.emptySlot', p.label));
  button.classList.toggle('filled', Boolean(p.value));
  if (!p.value) return;
  if (look) {
    const pic = canvas(SIZE, SIZE);
    pic.className = 'mc-slot-item';
    pic.setAttribute('aria-hidden', 'true');
    void show(pic, look, known.textures);
    button.append(pic);
  } else button.append(el('span', { class: 'item-name' }, p.value.replaceAll('minecraft:', '').replaceAll('_', ' ')));
  if (p.count > 1) button.append(el('span', { class: 'mc-count' }, String(p.count)));
}

setInterval(() => {
  tick++;
  const v = ui && view();
  if (typeof v === 'object') for (const [place, b] of slotButtons) { const p = v.places.get(place); if (p) renderSlot(b, p); }
}, 1000);
const redraw = () => { if (ui) { windowShown = ''; render(); } };
window.addEventListener('resize', () => { if (ui) { sizeOutput(); redraw(); } });

// ---- the fields that are no items ----------------------------------------------------------------------

let fieldsShown = '';
const CATEGORIES = { craftingCategory: ['building', 'redstone', 'equipment', 'misc'], cookingCategory: ['food', 'blocks', 'misc'] };
/** Objects are edited as the item component editor edits them: a row for each key, and + chips for the others. */
const OBJECTS = new Set(['bounds', 'potions']);
const isObject = (v: unknown): v is Record<string, Json> => v !== null && typeof v === 'object' && !Array.isArray(v);

function renderFields(v: View) {
  const list = v.def ? fieldsOf(v.def, file.version) : [];
  ui.fields.hidden = !list.length;
  const key = JSON.stringify([v.def?.type, file.version]);
  if (key !== fieldsShown) {
    fieldsShown = key;
    ui.fields.replaceChildren(...list.map((f) => {
      const name = el('span', {}, fieldLabel(f.name) + (f.required ? ' *' : ''));
      if (OBJECTS.has(f.kind)) {
        const box = el('div', { class: 'object' });
        box.dataset.field = f.name;
        return el('div', { class: 'field wide' }, name, box);
      }
      const input = fieldInput(f);
      input.dataset.field = f.name;
      input.addEventListener('change', () => editField(f, input.value));
      const label = el('label', { class: 'field' }, name, input);
      // The group, and IDs such as a trim pattern, are completed as in the text component editor.
      if (input instanceof HTMLInputElement && (f.kind === 'group' || f.kind === 'id')) {
        label.append(suggest(input, { around: () => ({ type: 'recipeField', field: f.kind === 'group' ? 'group' : 'id', registry: f.registry }) }).popup);
      }
      return label;
    }));
  }
  // What is being written stays as it is.
  for (const f of list) {
    const target = ui.fields.querySelector<HTMLElement>(`[data-field="${f.name}"]`);
    if (!target) continue;
    const focused = target.contains(document.activeElement) ? document.activeElement : null;
    if (OBJECTS.has(f.kind)) {
      // Only an input being written in stays; a choice of Number or Range, or a + chip, shows its fields at once.
      if (focused instanceof HTMLInputElement) continue;
      const value = getPath(v.root, f.path);
      if (target.dataset.shown === json(value) && target.childElementCount) continue;
      target.dataset.shown = json(value);
      target.replaceChildren(...(f.kind === 'bounds' ? boundsEditor(f, value) : potionsEditor(f, value)));
      if (focused instanceof HTMLSelectElement) target.querySelector('select')?.focus();
    } else if (!focused) (target as HTMLInputElement).value = fieldText(v.root, f);
  }
}
function fieldInput(f: FieldDef): HTMLInputElement | HTMLSelectElement {
  const byDefault: [string, string] = ['', tr('recipe.byDefault')];
  if (f.kind === 'bool') return options([byDefault, ['true', 'true'], ['false', 'false']]);
  if (f.kind === 'craftingCategory' || f.kind === 'cookingCategory') return options([byDefault, ...CATEGORIES[f.kind].map((c): [string, string] => [c, c])]);
  const input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off' });
  if (f.kind === 'json') { input.classList.add('code'); input.placeholder = '{ … }'; }
  if (f.kind === 'int' || f.kind === 'float') input.inputMode = 'decimal';
  if (f.kind === 'id') input.placeholder = 'minecraft:…';
  return input;
}
const options = (values: [string, string][], selected = '') => {
  const sel = el('select', {}, ...values.map(([value, label]) => el('option', { value }, label)));
  sel.value = selected;
  return sel;
};
function editField(f: FieldDef, text: string) {
  const v = view();
  if (typeof v !== 'object') return;
  const root = clone(v.root);
  try {
    setField(root, f, text);
    if (json(root) !== json(v.root)) change(root, layout);
  } catch (e) {
    saveProblem = (e as Error).message;
    render();
  }
}
/** A value set as it is, by the editors of objects; undefined removes it. */
function editValue(f: FieldDef, value: Json) {
  const v = view();
  if (typeof v !== 'object') return;
  const root = clone(v.root);
  setFieldValue(root, f, value);
  if (json(root) !== json(v.root)) change(root, layout);
}
const problem = (message: string) => { saveProblem = message; render(); };
const removeButton = (key: string, onclick: () => void) => {
  const b = el('button', { class: 'icon danger', type: 'button', title: tr('recipe.removeKey', key), 'aria-label': tr('recipe.removeKey', key) }, '✕');
  b.addEventListener('click', onclick);
  return b;
};
const chip = (key: string, onclick: () => void) => {
  const b = el('button', { class: 'chip', type: 'button' }, '+ ' + key);
  b.addEventListener('click', onclick);
  return b;
};
const row = (key: string, input: HTMLElement, remove: () => void) => el('div', { class: 'row' }, el('span', { class: 'key' }, key), input, removeButton(key, remove));

/** A whole number within the range of the field, set when it is written. */
function wholeNumber(f: FieldDef, value: unknown, set: (n: number) => void) {
  const [lo, hi] = f.range!;
  const input = el('input', { type: 'number', min: String(lo), max: String(hi), step: '1' });
  if (typeof value === 'number') input.value = String(value);
  input.addEventListener('change', () => {
    const n = Number(input.value);
    if (!Number.isInteger(n) || n < lo || n > hi) problem(tr('recipe.err.range', fieldLabel(f.name), lo, hi));
    else set(n);
  });
  return input;
}
/** MinMaxBounds: a number, or {min, max} with either left out. */
function boundsEditor(f: FieldDef, value: Json): HTMLElement[] {
  const [lo] = f.range!;
  const mode = value === undefined ? '' : typeof value === 'number' ? 'number' : 'range';
  const sel = options([['', tr('recipe.byDefault')], ['number', tr('recipe.bounds.number')], ['range', tr('recipe.bounds.range')]], mode);
  sel.addEventListener('change', () => {
    if (sel.value === '') editValue(f, undefined);
    else if (sel.value === 'number') editValue(f, isObject(value) ? value.min ?? value.max ?? lo : lo);
    else editValue(f, typeof value === 'number' ? { min: value, max: value } : {});
  });
  const out: HTMLElement[] = [el('div', { class: 'row' }, sel, ...(mode === 'number' ? [wholeNumber(f, value, (n) => editValue(f, n))] : []))];
  if (mode === 'range') {
    const obj = isObject(value) ? value : {};
    const inputs: Partial<Record<'min' | 'max', HTMLInputElement>> = {};
    for (const key of (['min', 'max'] as const).filter((k) => k in obj)) {
      const input = wholeNumber(f, obj[key], (n) => editValue(f, { ...obj, [key]: n }));
      inputs[key] = input;
      out.push(row(key, input, () => { const next = { ...obj }; delete next[key]; editValue(f, next); }));
    }
    // A range whose min is above its max takes no value at all; told while either is written.
    const warning = el('p', { class: 'field-warning', role: 'alert' });
    const check = () => {
      const [min, max] = [inputs.min?.value.trim(), inputs.max?.value.trim()].map((x) => (x ? Number(x) : NaN));
      const wrong = min > max;
      for (const input of [inputs.min, inputs.max]) input?.classList.toggle('invalid', wrong);
      warning.textContent = wrong ? tr('recipe.err.minAboveMax', fieldLabel(f.name), min, max) : '';
    };
    for (const input of [inputs.min, inputs.max]) input?.addEventListener('input', check);
    check();
    out.push(warning);
    const rest = ['min', 'max'].filter((k) => !(k in obj));
    if (rest.length) out.push(el('div', { class: 'chips' }, ...rest.map((key) => chip(key, () => editValue(f, { ...obj, [key]: key === 'max' ? obj.min ?? lo : lo })))));
  }
  return out;
}
/** PotionsPredicate: {potions, effects}, both optional. */
function potionsEditor(f: FieldDef, value: Json): HTMLElement[] {
  const obj = isObject(value) ? value : {};
  const put = (key: string, v: Json) => {
    const next = { ...obj };
    if (v === undefined) delete next[key]; else next[key] = v;
    editValue(f, next);
  };
  const out: HTMLElement[] = [];
  if ('potions' in obj) {
    const input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: tr('recipe.potionsHint') });
    input.value = potionsText(obj.potions);
    input.addEventListener('change', () => { try { put('potions', potionsFrom(input.value) ?? 'minecraft:water'); } catch (e) { problem((e as Error).message); } });
    const r = row('potions', input, () => put('potions', undefined));
    r.append(suggest(input, { around: () => ({ type: 'recipeField', field: 'potions' }) }).popup);
    out.push(r);
  }
  if ('effects' in obj) {
    const input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', class: 'code', placeholder: '{ "contains": [ … ] }' });
    input.value = JSON.stringify(obj.effects);
    input.addEventListener('change', () => { try { put('effects', JSON.parse(input.value)); } catch { problem(tr('recipe.err.fieldJson', 'effects')); } });
    out.push(row('effects', input, () => put('effects', undefined)));
  }
  const rest = ['potions', 'effects'].filter((k) => !(k in obj));
  if (rest.length) out.push(el('div', { class: 'chips' }, ...rest.map((key) => chip(key, () => put(key, key === 'potions' ? 'minecraft:water' : {})))));
  return out;
}

// ---- editing a slot ---------------------------------------------------------------------------------

function openSlot(place: number) {
  const v = view();
  const p = typeof v === 'object' ? v.places.get(place) : undefined;
  if (!p || ui.dialog.open) return;
  selected = place;
  ui.slotTitle.textContent = p.result ? tr('recipe.resultSlot') : p.label;
  ui.quantity.hidden = !p.result || !p.countable;
  ui.count.disabled = ui.quantity.hidden;
  ui.count.max = String(v && typeof v === 'object' && v.grid ? v.grid.format.maxCount : 99);
  ui.clear.hidden = p.result;
  ui.dialogComponents.hidden = !p.result || !resultPath(v as View);
  ui.item.value = p.value;
  ui.dialogTag.hidden = p.result || !tagIn(p.value);
  ui.count.value = String(p.count);
  ui.help.textContent = p.result ? tr('recipe.helpResult') : typeof v === 'object' && v.grid?.bedrock ? tr('recipe.helpIngredient') : tr('recipe.helpAlternatives');
  ui.problem.textContent = '';
  ui.dialog.showModal();
  ui.item.focus();
  ui.item.select();
}

/** Puts a value in a place; throws with a message when it cannot. */
function setAt(place: number, value: string, count: number) {
  const v = view();
  if (typeof v !== 'object') return;
  const p = v.places.get(place);
  if (!p) return;
  if (v.grid) {
    // Changed in a copy, with the items where they stand: what is shown stays as it is when the change cannot be made.
    const copy = placed(readRoot(clone(v.grid.root), partial(v.grid.root)));
    updateSlot(copy, place, value, count);
    if (json(copy.root) !== json(v.grid.root) || json(layoutOf(copy)) !== json(layoutOf(v.grid))) change(copy.root, layoutOf(copy));
    return;
  }
  const root = clone(v.root);
  if (p.result) writeResult(root, resultOf(v.def!, file.version)!, file.version, value, p.countable ? count : 1);
  else setIngredient(root, p.slot!, file.version, value);
  if (json(root) !== json(v.root)) change(root);
}

function apply(value: string) {
  try {
    setAt(selected, value, ui.count.valueAsNumber);
    ui.dialog.close();
  } catch (e) {
    ui.problem.textContent = (e as Error).message;
  }
}

// ---- choosing a slot, and copying, pasting and deleting it -----------------------------------------------

function pick(place: number | undefined) {
  picked = place;
  for (const [p, b] of slotButtons) b.classList.toggle('picked', p === place);
  if (place !== undefined) slotButtons.get(place)?.focus();
  showTag();
}
const placeOf = (place: number) => { const v = view(); return typeof v === 'object' ? v.places.get(place) : undefined; };
/** A change made with a key: what went wrong is shown above the window. */
function keyed(place: number, value: string) {
  const p = placeOf(place);
  if (!p) return;
  try {
    setAt(place, value, p.count);
  } catch (e) {
    saveProblem = (e as Error).message;
    render();
  }
}
/** The last slot copied here, for when the clipboard of the system is not given to the page. */
let copiedSlot: string | undefined;
let pastedNow = false;
const slotFocused = () => picked !== undefined && document.activeElement === slotButtons.get(picked) && !ui.dialog.open;
document.addEventListener('copy', (e) => {
  if (!slotFocused()) return;
  const text = placeOf(picked!)?.value;
  if (!text) return;
  e.preventDefault();
  e.clipboardData?.setData('text/plain', text);
  copiedSlot = text;
  showStatus(tr('recipe.slotCopied'));
});
document.addEventListener('paste', (e) => {
  if (!slotFocused()) return;
  const text = (e.clipboardData?.getData('text/plain') || copiedSlot || '').trim();
  if (!text) return;
  e.preventDefault();
  pastedNow = true;
  keyed(picked!, text);
});
/** The place next to one, in a direction, as the slots stand in the window. */
function neighbour(place: number, key: string): number | undefined {
  const v = view();
  if (typeof v !== 'object') return undefined;
  const w = WINDOWS[v.station];
  const [x, y] = w.places[place];
  const [dx, dy] = key === 'ArrowLeft' ? [-1, 0] : key === 'ArrowRight' ? [1, 0] : key === 'ArrowUp' ? [0, -1] : [0, 1];
  let best: number | undefined, bestScore = Infinity;
  for (const p of slotButtons.keys()) {
    const [px, py] = w.places[p];
    const along = (px - x) * dx + (py - y) * dy;
    if (along <= 0) continue;
    const score = along + 3 * Math.abs((px - x) * dy + (py - y) * dx);
    if (score < bestScore) { best = p; bestScore = score; }
  }
  return best;
}
function slotKeys(e: KeyboardEvent, place: number) {
  const mod = mac ? e.metaKey : e.ctrlKey;
  const p = placeOf(place);
  if (isDelete(e) && !mod && !e.altKey) {
    e.preventDefault();
    if (p?.result) { saveProblem = tr('recipe.resultCannotBeEmpty'); render(); }
    else if (p?.value) keyed(place, '');
  } else if (mod && e.code === 'KeyC') {
    // Kept here as well, in case the copy event does not come.
    copiedSlot = p?.value || copiedSlot;
  } else if (mod && e.code === 'KeyV') {
    pastedNow = false;
    setTimeout(() => { if (!pastedNow && copiedSlot) keyed(place, copiedSlot); }, 60);
  } else if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    const next = neighbour(place, e.key);
    if (next !== undefined) pick(next);
  }
}
function wireSlot(b: HTMLButtonElement, place: number) {
  b.addEventListener('dblclick', () => openSlot(place));
  // One click chooses the slot; Enter or Space on a chosen slot opens it.
  b.addEventListener('click', (e) => { if (e.detail === 0) openSlot(place); else pick(place); });
  b.addEventListener('focus', () => { if (picked !== place) pick(place); });
  b.addEventListener('keydown', (e) => slotKeys(e, place));
}

// ---- messages ------------------------------------------------------------------------------------------

function wire() {
  // Item IDs, and #tags but in the result, completed as in the text component editor.
  ui.item.setAttribute('aria-label', tr('recipe.itemId'));
  ui.form.append(suggest(ui.item, { around: () => ({ type: 'ingredient', tags: !placeOf(selected)?.result }) }).popup);
  ui.form.addEventListener('submit', (e) => { e.preventDefault(); apply(ui.item.value); });
  ui.clear.addEventListener('click', () => apply(''));
  ui.cancel.addEventListener('click', () => ui.dialog.close());
  ui.save.addEventListener('click', save);
  ui.undo.addEventListener('click', undo);
  ui.redo.addEventListener('click', redo);
  ui.type.addEventListener('change', () => chooseType(ui.type.value));
  ui.version.addEventListener('change', () => send({ type: 'version', version: ui.version.value }));
  ui.format.addEventListener('change', () => changeFormat((ui.format as HTMLSelectElement).value as FormatName));
  ui.components.addEventListener('click', editComponents);
  // What is written in the dialog goes in first.
  ui.dialogComponents.addEventListener('click', () => { apply(ui.item.value); if (!ui.dialog.open) editComponents(); });
  ui.tag.addEventListener('click', () => editTag(picked));
  ui.dialogTag.addEventListener('click', () => { apply(ui.item.value); if (!ui.dialog.open) editTag(selected); });
  ui.item.addEventListener('input', () => { ui.dialogTag.hidden = !!placeOf(selected)?.result || !tagIn(ui.item.value); });
  ui.detail.addEventListener('click', () => send({ type: 'showSource' }));
  ui.copy.addEventListener('click', () => send({ type: 'copy', text: ui.output.textContent ?? '' }));
}

undoKeys({ undo, redo, now: () => draft, pressed: (e) => (!shortcuts ? undefined : pressed(shortcuts.undo, e, mac) ? 'undo' : pressed(shortcuts.redo, e, mac) ? 'redo' : undefined) });
window.addEventListener('keydown', (e) => {
  if (!shortcuts) return;
  if (pressed(shortcuts.save, e, mac)) {
    e.preventDefault();
    // In the dialog, saving applies it first.
    if (ui.dialog.open) ui.form.requestSubmit();
    save();
    return;
  }
});

let copyTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
  switch (data.type) {
    case 'init': {
      setTexts(data.texts.lang, data.texts.own, data.texts.english);
      if (!ui) {
        ui = build();
        wire();
        // The window of the game takes the room the JSON leaves.
        let height = 0;
        new ResizeObserver(() => { const h = ui.bench.offsetHeight; if (h !== height) { height = h; requestAnimationFrame(redraw); } }).observe(ui.bench);
      }
      outputLines = data.outputLines;
      sizeOutput();
      uri = data.uri;
      shortcuts = readShortcuts(data.shortcuts);
      setFile(data);
      saveProblem = undefined;
      draft = data.pending ?? (data.saved === undefined ? undefined : clone(data.saved));
      layout = undefined;
      conflict = data.conflict;
      undoStack = [];
      redoStack = [];
      report();
      render();
      break;
    }
    case 'tagNamed': {
      const p = placeOf(data.place);
      if (p && tagIn(p.value) === data.from) setAt(data.place, '#' + data.id, p.count);
      break;
    }
    case 'outputLines':
      outputLines = data.lines;
      sizeOutput();
      break;
    case 'update':
      setFile(data);
      conflict = data.conflict;
      // Without unsaved changes the page follows the file.
      if (!conflict) {
        if (json(data.saved) !== json(draft)) layout = undefined;
        draft = data.saved === undefined ? undefined : clone(data.saved);
        undoStack = [];
        redoStack = [];
        report();
      }
      render();
      break;
    case 'saved':
      saving = false;
      setFile(data);
      conflict = false;
      // Changed while it was written: the changes stay, unsaved.
      if (draft === undefined || json(draft) === savedDraft) draft = data.saved === undefined ? draft : clone(data.saved);
      report();
      render();
      showStatus(tr('recipe.saved'));
      break;
    case 'saveFailed':
      saving = false;
      render();
      break;
    case 'shortcuts':
      shortcuts = readShortcuts(data.shortcuts);
      break;
    case 'pictures':
      remember(data);
      render();
      break;
    case 'completions':
      receiveCompletions(data.id, data.answer);
      break;
    case 'copied':
      ui.copy.replaceChildren(checkIcon());
      ui.copied.textContent = tr('recipe.copied');
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { ui.copy.replaceChildren(clipboardIcon()); ui.copied.textContent = ''; }, 1500);
      break;
  }
});

document.getElementById('app')!.append(el('div', { class: 'boot' }, '…'));
send({ type: 'ready' });
