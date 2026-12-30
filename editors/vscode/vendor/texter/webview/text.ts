import { baseKeymap } from 'prosemirror-commands';
import { closeHistory, history } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, Plugin, Selection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { fromLines } from '../src/text/component.ts';
import { layOut, type Layout } from '../src/text/format.ts';
import { AUTO_OUTPUT_LINES, MAX_OUTPUT_LINES, type OutputLines, type PageState, type Place, type ToTextWebview } from '../src/text/protocol.ts';
import type { VersionChoice } from '../src/text/definitions.ts';
import { AUTO, VERSIONS } from '../src/text/versions.ts';
import { macroProblem } from '../src/text/macros.ts';
import { followCaret } from './caret.ts';
import { nodeViews } from './chip.ts';
import { closeColorPicker, setRecentColors } from './colorPicker.ts';
import { closeDialogs, isDialogOpen, submitDialog } from './dialog.ts';
import { lineRuns, toDoc, writeText } from './document.ts';
import { el } from './dom.ts';
import { formatting, keepFocus } from './formatting.ts';
import { vscode } from './host.ts';
import { arrowIcon, checkIcon, clipboardIcon, closeIcon } from './icons.ts';
import { resizer } from './resizer.ts';
import { isPressed, setShortcuts, withShortcut } from './shortcuts.ts';
import { receiveSprites } from './sprites.ts';
import { S } from './strings.ts';
import { receiveCompletions, setListsShown } from './suggest.ts';
import { currentVersion, has, setDefinitions, setVersion } from './version.ts';

const DRAFT_DELAY = 100;

/** The page as one text component, or as a list with one per line. */
function write(doc: PMNode): string {
  return asLines ? fromLines(lineRuns(doc), currentVersion()) : writeText(doc, currentVersion());
}

// ---------- page ----------

let view: EditorView;
let revision = 0;
/** Layout of the output box: as in the file, but not indented as a whole. */
let shown: Layout = { inline: true };
let lost = true;
/** Each line of the page is an element of a list. */
let asLines = false;
let keybinds: string[] = [];
let onSign = false;
let macro: { others: boolean } | undefined;
/** Unsaved content from before a restart that is not linked to the file. */
let orphan = false;
/** Kept by VS Code, so that the tab comes back after a restart. */
let place: Place | undefined;
function keepPlace() {
  if (place) vscode.setState({ ...place, draft: told });
}
let timer: number | undefined;
/** The content that is in the file, as the page would write it. */
let saved = '';
/** The last draft the extension was told about; null when there is none. */
let told: string | null = null;

function save(): boolean {
  // A number still being typed counts.
  tools.commit();
  clearTimeout(timer);
  timer = undefined;
  if (!lost) vscode.postMessage({ type: 'save', revision, source: told = draft() });
  return true;
}

const versionSelect = el('select', { className: 'version', 'aria-label': S.version, onchange: () => {
  vscode.postMessage({ type: 'version', version: versionSelect.value });
  view.focus();
} });
function showVersion({ setting, auto }: VersionChoice) {
  const choices = [AUTO, ...VERSIONS];
  if (!choices.includes(setting)) choices.push(setting);
  versionSelect.replaceChildren(...choices.map(v => el('option', { value: v }, v === AUTO ? `${AUTO} (${auto.version})` : v)));
  versionSelect.value = setting;
  versionSelect.title = setting === AUTO ? `${S.version}: ${auto.fromPack ? S.autoFromPack : S.autoLatest}` : S.version;
}

const tools = formatting(() => view, { json: () => !shown.inline || !has('snbt'), keybinds: () => keybinds, onSign: () => onSign }, () => lost);

const title = el('h1');
const detail = el('button', { type: 'button', className: 'detail', title: S.showSource, onclick: () => vscode.postMessage({ type: 'showSource' }) });
const dot = el('span', { className: 'dot', role: 'img', title: S.unsaved, 'aria-label': S.unsaved, hidden: true });
const banner = el('div', { className: 'banner', role: 'status', hidden: true });
/** A macro line that the game refuses takes the whole function with it. */
const macroBanner = el('div', { className: 'banner', role: 'status', hidden: true });
const page = el('div', { className: 'page' });
const linesHint = el('span', { className: 'hint', hidden: true }, S.linesHint);
const copyButton = el('button', { type: 'button', className: 'copy', title: S.copy, 'aria-label': S.copy, onclick: () => vscode.postMessage({ type: 'copy', text: output.textContent ?? '' }) }, clipboardIcon());
const copyStatus = el('span', { className: 'copied', role: 'status' });
let copyTimer: number | undefined;
const output = el('output', { tabIndex: 0, 'aria-label': S.output });
const saveButton = el('button', { type: 'button', className: 'tool save', onmousedown: keepFocus, onclick: () => tools.run(save) }, S.save);
function refreshSave() {
  const dirty = (!lost && content() !== saved) || !!pages?.unsaved;
  saveButton.disabled = !dirty;
  saveButton.title = withShortcut(S.save, 'save');
  dot.hidden = !dirty;
}

// ---------- pages of a written book ----------

let pages: PageState | undefined;
function turn(action: 'previous' | 'next' | 'delete') {
  tools.commit();
  // What was typed on this page is kept until all are saved.
  flush();
  vscode.postMessage({ type: 'page', revision, action });
}
const pageButton = (action: 'previous' | 'next' | 'delete', icon: SVGSVGElement) =>
  el('button', { type: 'button', className: 'tool turn', onmousedown: keepFocus, onclick: () => turn(action) }, icon);
const previousButton = pageButton('previous', arrowIcon('left'));
const nextButton = pageButton('next', arrowIcon('right'));
const deleteButton = pageButton('delete', closeIcon());
deleteButton.classList.add('deletepage');
deleteButton.title = S.deletePage;
deleteButton.setAttribute('aria-label', S.deletePage);
const pageNumber = el('span', { className: 'pagenumber', role: 'status' });
const pageBar = el('nav', { className: 'pagebar', hidden: true }, previousButton, pageNumber, nextButton);
function showPages(now: PageState | undefined) {
  pages = now;
  pageBar.hidden = deleteButton.hidden = !now;
  if (!now) return;
  pageNumber.textContent = `(${now.index + 1}/${now.count})`;
  previousButton.title = now.index === 0 ? S.addPageBefore : S.previousPage;
  nextButton.title = now.index === now.count - 1 ? S.addPageAfter : S.nextPage;
  for (const b of [previousButton, nextButton]) b.setAttribute('aria-label', b.title);
}
showPages(undefined);

const toolbar = el('div', { className: 'toolbar', role: 'toolbar', 'aria-label': S.formatting },
  el('div', { className: 'group' }, saveButton),
  ...tools.groups, deleteButton);

let outputLines: OutputLines = {};
const outputKind = () => (shown.inline ? 'inline' : 'json');
const outputResizer = resizer(output, S.resize, lines => {
  outputLines = { ...outputLines, [outputKind()]: lines };
  vscode.postMessage({ type: 'outputLines', outputLines });
});
function sizeOutput(lines = outputLines) {
  outputLines = lines;
  outputResizer.set(MAX_OUTPUT_LINES, AUTO_OUTPUT_LINES[outputKind()], lines[outputKind()]);
}

document.getElementById('app')!.append(
  el('header', {}, title, dot, detail, el('label', { className: 'versionlabel' }, el('span', {}, 'Minecraft'), versionSelect)), toolbar, banner, macroBanner, el('div', { className: 'pagebox' }, page, tools.find.dom),
  pageBar, outputResizer.dom,
  el('footer', {}, el('div', { className: 'label' }, S.output, linesHint, copyStatus, copyButton), output));

function content(): string {
  return write(view.state.doc);
}

function draft(): string | null {
  const now = content();
  return now === saved ? null : now;
}

function newState(doc: PMNode): EditorState {
  return EditorState.create({
    doc,
    plugins: [
      history(),
      ...tools.plugins,
      keymap(baseKeymap),
      new Plugin({
        props: {
          attributes: { 'aria-label': S.page, role: 'textbox', 'aria-multiline': 'true', spellcheck: 'false' },
          editable: () => !lost,
        },
      }),
    ],
  });
}

view = new EditorView(page, { state: newState(toDoc([])), nodeViews, dispatchTransaction: dispatch });

const updateCaret = followCaret(() => view, page);

function dispatch(tr: Transaction) {
  view.updateState(view.state.apply(tr));
  if (tr.docChanged) {
    output.textContent = layOut(content(), shown);
    clearTimeout(timer);
    timer = window.setTimeout(flush, DRAFT_DELAY);
    // The first change is reported at once, so closing right after it still asks.
    if (told === null) flush();
  }
  refresh();
}

function refresh() {
  showMacroProblem();
  tools.refresh();
  refreshSave();
  updateCaret();
}

/** Tells the extension what is on the page, so it can ask before that is lost. Nothing is written to the file. */
function flush() {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  if (!lost) vscode.postMessage({ type: 'draft', revision, source: told = draft() });
  keepPlace();
}

function setLayout(layout: Layout) {
  shown = layout.inline ? layout : { ...layout, base: '', eol: '\n' };
  sizeOutput();
}

function showMacroProblem() {
  const problem = macro && !lost ? macroProblem(content() + (macro.others ? '$()' : '')) : undefined;
  macroBanner.hidden = !problem;
  if (problem) macroBanner.textContent = problem.kind === 'name' ? S.macroName.replace('{0}', `$(${problem.name})`) : problem.kind === 'unterminated' ? S.macroOpen : S.macroNone;
}

function setBanner(text: string) {
  banner.textContent = text;
  banner.hidden = !text;
}

function show(message: ToTextWebview) {
  if (message.type === 'moved') {
    detail.textContent = message.detail;
    if (place) place = { ...place, start: message.start, text: message.text };
    keepPlace();
    return;
  }
  if (message.type === 'layout') {
    setLayout(message.layout);
    // What is in the file stays as it is until it is saved again.
    if (content() !== saved) output.textContent = layOut(content(), shown);
    return;
  }
  if (message.type === 'outputLines') {
    sizeOutput(message.outputLines);
    return;
  }
  if (message.type === 'version') {
    showVersion(message.choice);
    return;
  }
  if (message.type === 'completions') {
    receiveCompletions(message.id, message.answer);
    return;
  }
  if (message.type === 'showLists') {
    setListsShown(message.showLists);
    return;
  }
  if (message.type === 'recentColors') {
    setRecentColors(message.recentColors);
    return;
  }
  if (message.type === 'shortcuts') {
    setShortcuts(message.shortcuts);
    refresh();
    return;
  }
  if (message.type === 'sprites' || message.type === 'spriteImages') {
    receiveSprites(message);
    return;
  }
  if (message.type === 'copied') {
    copyButton.replaceChildren(checkIcon());
    copyStatus.textContent = S.copied;
    clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyButton.replaceChildren(clipboardIcon());
      copyStatus.textContent = '';
    }, 1500);
    return;
  }
  if (message.type === 'pages') {
    showPages(message.pages);
    // All was saved, and the file is as shown.
    if (!message.pages.unsaved) setBanner('');
    refresh();
    return;
  }
  if (message.type === 'conflict') {
    setBanner(S.conflict);
    return;
  }
  if (message.type === 'saved') {
    saved = message.source;
    if (place) place = { ...place, text: message.text };
    setBanner('');
    told = draft();
    keepPlace();
    refresh();
    return;
  }
  clearTimeout(timer);
  timer = undefined;
  // Its position may no longer be right.
  closeColorPicker(false);
  closeDialogs();
  if (message.type === 'lost') {
    lost = true;
    showPages(message.pages);
  } else {
    const { state } = message;
    revision = state.revision;
    orphan = !!state.orphan;
    lost = orphan;
    showPages(state.pages);
    title.textContent = state.title;
    detail.textContent = state.detail;
    outputLines = state.outputLines;
    setLayout(state.layout);
    asLines = state.lines;
    setDefinitions(state.entityTypes, state.keybinds);
    setVersion(state.version);
    showVersion(state.choice);
    keybinds = state.keybinds;
    onSign = state.onSign;
    macro = state.macro;
    place = state.place;
    setListsShown(state.showLists);
    setRecentColors(state.recentColors);
    setShortcuts(state.shortcuts);
    linesHint.hidden = !asLines;
    saved = write(toDoc(state.runs));
    told = null;
    output.textContent = state.source;
    const at = view.state.selection.from;
    view.updateState(newState(toDoc(state.draft ?? state.runs)));
    if (state.draft) {
      told = content();
      output.textContent = layOut(told, shown);
    }
    setBanner(state.conflict ? S.conflict : '');
    keepPlace();
    if (state.opened) {
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
      view.focus();
    } else {
      // Same place as before, as near as the new text allows.
      const $pos = view.state.doc.resolve(Math.min(at, view.state.doc.content.size));
      view.dispatch(view.state.tr.setSelection(Selection.near($pos)));
    }
  }
  if (lost) setBanner(orphan ? S.orphan : S.lost);
  document.body.classList.toggle('lost', lost);
  view.setProps({});
  refresh();
}

window.addEventListener('message', (e: MessageEvent<ToTextWebview>) => show(e.data));
// The window may only become focused after the page has loaded.
window.addEventListener('focus', () => { if (document.activeElement === document.body) view.focus(); });
window.addEventListener('blur', () => {
  flush();
  // Typing after coming back is a separate undo step.
  if (!lost) view.dispatch(closeHistory(view.state.tr));
});
// VS Code also acts on keys the page did not stop, e.g. Ctrl+B toggles its sidebar.
document.addEventListener('keydown', e => {
  if (!e.defaultPrevented) onKey(e);
  if (e.defaultPrevented) e.stopPropagation();
});
/** Whether an element has a text of its own that is being written. */
const writes = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.matches('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color])'));
/** Wherever the focus is. */
function onKey(e: KeyboardEvent) {
  if (isPressed('save', e)) {
    closeColorPicker(true);
    // In a dialog, saving confirms it; what it changes is then saved by the next one.
    if (!submitDialog()) save();
  } else if (isDialogOpen()) return;
  else if (isPressed('find', e)) tools.find.open(false);
  else if (isPressed('replace', e)) tools.find.open(true);
  else if (!writes(e.target) && tools.undo(e)) view.focus();
  else return;
  e.preventDefault();
}

refresh();
vscode.postMessage({ type: 'ready' });
