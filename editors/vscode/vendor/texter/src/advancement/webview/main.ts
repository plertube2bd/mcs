/** The page: a header and toolbars as in Datapack EditER, the work space with the form beside it, and the output below. */
import { receiveCompletions } from '../../../webview/suggest.ts';
import { forgetBackgroundImages, receiveBackgroundImages } from './backgroundPicker.ts';
import { forgetVanillaRoots, receiveVanillaRoot } from './tabBackground.ts';
import { L } from '../core/texts.ts';
import type { Change, ToPage } from '../core/protocol.ts';
import { displayOf, frameOf, iconOf, isObject, parentOf, type Frame } from '../core/model.ts';
import { getAt, setAt } from '../core/schema.ts';
import { canRedo, canUndo, changes, current, edit, external, load, mutate, redo, revision, saved, store, textOf, undo, onChange, type WNode } from './store.ts';
import { loadedPositions, place, relayout } from './parts.ts';
import { buildGraph, fit, onFocusField, onSelection, refreshTabBackground, renderGraph, restoreView, resetIcons, savePositions, zoom } from './graph.ts';
import { editorOpen, openEditor, renderEditor } from './editor.ts';
import { addCriterion, addDisplay, addParent, addRewards, duplicate, remove, setFrame, setParent } from './ops.ts';
import { pickTrigger } from './picker.ts';
import { arrangeTree, buildTree, fitTree, forgetTreeIcons, receiveTreeIcons, redoTree, renderTree, selectInTree, setTreePlaces, undoTree, zoomTree } from './tree.ts';
import { h, setTexts, t, toast, tr, typing, vscode, warn } from './ui.ts';
import { undoKeys } from '../../item/webview/undo.ts';

declare const PACK_ROOT: string;
declare const FOCUS_ID: string | null;
vscode.setState({ ...((vscode.getState() as object | null) ?? {}), root: PACK_ROOT, focus: FOCUS_ID });

const app = document.getElementById('app')!;
/** The window of the whole datapack shows its tree alone; that of an advancement can show it in place of its parts. */
const TREE_ONLY = FOCUS_ID === null;
let tree = TREE_ONLY || !!(vscode.getState() as { tree?: boolean } | undefined)?.tree;
let graphArea: HTMLElement, treeArea: HTMLElement, treeButton: HTMLButtonElement;
/** What is of no use while the tree is shown. */
let partTools: HTMLElement[] = [];
let started = false;

// ---------- header and toolbars ----------

let saveButton: HTMLButtonElement, undoButton: HTMLButtonElement, redoButton: HTMLButtonElement, dot: HTMLElement, detail: HTMLButtonElement, title: HTMLElement;
let versionSelect: HTMLSelectElement;
let parentButton: HTMLButtonElement, displayButton: HTMLButtonElement, criterionButton: HTMLButtonElement, rewardsButton: HTMLButtonElement, dupButton: HTMLButtonElement, delButton: HTMLButtonElement;
let frameButtons: Record<Frame, HTMLButtonElement>;
let output: HTMLOutputElement, outputLabel: HTMLElement, copiedLabel: HTMLElement;
let mainArea: HTMLElement;

function tool(label: string | Node, tip: string, run: () => void, cls = ''): HTMLButtonElement {
  return h('button', { class: 'tool ' + cls, title: tip, 'aria-label': tip, onclick: run }, label);
}

const shapeIcon = (frame: Frame) => h('span', { class: 'mini frame-' + frame });

function build() {
  saveButton = tool(t('advancement.save'), t('advancement.saveTip'), save, 'save');
  undoButton = tool('↶', t('advancement.undo'), undo);
  redoButton = tool('↷', t('advancement.redo'), redo);
  dot = h('span', { class: 'dot', hidden: true, title: t('advancement.unsaved') });
  title = h('span');
  const source = () => vscode.postMessage({ type: 'open', id: current()?.origin ?? store.current });
  detail = h('button', { class: 'idchip', onclick: source });
  versionSelect = h('select', { class: 'version', title: 'Minecraft' });
  versionSelect.addEventListener('change', () => vscode.postMessage({ type: 'setVersion', version: versionSelect.value }));

  parentButton = tool('＋ ' + t('advancement.parent'), tr(L('advancement.addAParentNode')), () => addParent());
  displayButton = tool('＋ ' + t('advancement.displayNode'), tr(L('advancement.addADisplayNode')), () => addDisplay());
  criterionButton = tool('＋ ' + t('advancement.criterionNode'), t('advancement.addCriterion'), () => {
    const r = criterionButton.getBoundingClientRect();
    pickTrigger(r.left, r.bottom + 2, trigger => addCriterion(trigger));
  });
  rewardsButton = tool('＋ ' + t('advancement.rewardsNode'), t('advancement.rewardsNode'), () => addRewards());
  dupButton = tool(t('advancement.duplicate'), tr(L('advancement.duplicateTheSelectedCriteria')), duplicate);
  delButton = tool(t('advancement.delete'), tr(L('advancement.deleteTheSelectedNodes')), remove);
  frameButtons = {
    task: tool(h('span', {}, shapeIcon('task'), t('advancement.task')), t('advancement.frame') + ': task', () => setFrame('task'), 'frame'),
    goal: tool(h('span', {}, shapeIcon('goal'), t('advancement.goal')), t('advancement.frame') + ': goal', () => setFrame('goal'), 'frame'),
    challenge: tool(h('span', {}, shapeIcon('challenge'), t('advancement.challenge')), t('advancement.frame') + ': challenge', () => setFrame('challenge'), 'frame'),
  };
  const header = h('header', {},
    h('div', { class: 'title-block' }, h('h1', {}, title, dot), detail),
    h('label', { class: 'versionlabel' }, t('advancement.minecraft'), versionSelect));
  treeButton = tool(t('advancement.viewTree'), t('advancement.viewTreeTip'), () => showTree(!tree), 'tree');
  const layoutButton = tool(t('advancement.layout'), tr(L('advancement.arrangeRootCriteriaRequirements')), () => (tree ? arrangeTree() : doLayout()));
  partTools = [
    h('div', { class: 'group' }, saveButton),
    h('div', { class: 'group' }, undoButton, redoButton),
    h('div', { class: 'group' }, parentButton, displayButton, criterionButton, rewardsButton),
    h('div', { class: 'group' }, dupButton, delButton),
    h('div', { class: 'group' }, h('span', { class: 'grouplabel' }, t('advancement.frame')), frameButtons.task, frameButtons.goal, frameButtons.challenge),
  ];
  const toolbar = h('div', { class: 'toolbar' }, h('div', { class: 'group', hidden: TREE_ONLY }, treeButton), ...partTools,
    h('div', { class: 'group' }, layoutButton, tool(t('advancement.fit'), t('advancement.fitTip'), () => (tree ? fitTree() : fit())), tool('−', t('advancement.zoomOut'), () => (tree ? zoomTree(1 / 1.2) : zoom(1 / 1.2))), tool('+', t('advancement.zoomIn'), () => (tree ? zoomTree(1.2) : zoom(1.2)))));

  graphArea = buildGraph();
  // The advancement of this window is edited here, any other in its own.
  treeArea = buildTree(id => { if (id === store.current) showTree(false); else vscode.postMessage({ type: 'openAdvancement', id }); });
  mainArea = h('div', { class: 'workspace' }, graphArea, treeArea);

  output = h('output', {});
  outputLabel = h('span', {}, t('advancement.outputNote'));
  copiedLabel = h('span', { class: 'copied', hidden: true }, t('advancement.copied'));
  const copy = h('button', { class: 'copy', title: t('advancement.copy'), 'aria-label': t('advancement.copy'), onclick: () => {
    vscode.postMessage({ type: 'copy', text: output.textContent ?? '' });
    copiedLabel.hidden = false;
    setTimeout(() => { copiedLabel.hidden = true; }, 1500);
  } }, '⧉');
  const footerResizer = h('div', { class: 'resizer', tabindex: 0 });
  const footer = h('footer', {}, h('div', { class: 'label' }, h('b', {}, t('advancement.output')), '  ', outputLabel, copiedLabel, copy), output);
  dragSize(footerResizer, 'y', v => { output.style.height = v + 'px'; output.style.maxHeight = 'none'; }, () => output.getBoundingClientRect().height, -1, 'outputHeight');

  app.replaceChildren(header, toolbar, mainArea, footerResizer, footer);
  partTools.push(footerResizer, footer);
  setView();

  const state = vscode.getState() as { outputHeight?: number } | undefined;
  if (state?.outputHeight) { output.style.height = state.outputHeight + 'px'; output.style.maxHeight = 'none'; }
}

/** The tree in place of the parts, or back. */
function setView() {
  graphArea.hidden = tree;
  treeArea.hidden = !tree;
  for (const el of partTools) el.hidden = tree;
  treeButton.setAttribute('aria-pressed', String(tree));
}
function showTree(on: boolean) {
  if (editorOpen()) return;
  tree = on;
  setView();
  vscode.setState({ ...((vscode.getState() as object | null) ?? {}), tree });
  renderAll();
  if (tree) selectInTree(store.current); else if (!graphShown) { graphShown = true; fit(); }
}
/** The graph was drawn in its place once: it can be fitted only then. */
let graphShown = !tree;

/** Drags a resizer: `sign` -1 grows as the pointer moves left or up. */
function dragSize(handle: HTMLElement, axis: 'x' | 'y', set: (v: number) => void, get: () => number, sign: number, key: string) {
  handle.addEventListener('pointerdown', e => {
    e.preventDefault();
    const start = axis === 'x' ? e.clientX : e.clientY, from = get();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
    let v = from;
    const move = (m: PointerEvent) => {
      v = Math.max(axis === 'x' ? 240 : 40, Math.min(axis === 'x' ? innerWidth - 260 : innerHeight - 260, from + sign * ((axis === 'x' ? m.clientX : m.clientY) - start)));
      set(v);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.classList.remove('dragging');
      vscode.setState({ ...(vscode.getState() as object), [key]: v });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
  });
}

// ---------- updating ----------

function renderToolbar() {
  const dirty = changes().length > 0;
  saveButton.disabled = !dirty || store.saving;
  dot.hidden = !dirty;
  undoButton.disabled = !canUndo();
  redoButton.disabled = !canRedo();
  const json = current()?.json ?? null;
  parentButton.disabled = !json || !!parentOf(json);
  displayButton.disabled = !json || !!displayOf(json);
  criterionButton.disabled = !json;
  rewardsButton.disabled = !json || isObject(json.rewards);
  dupButton.disabled = ![...store.selected].some(k => k.startsWith('c:'));
  delButton.disabled = !json || (!store.edge && ![...store.selected].some(k => k !== 'adv'));
  for (const [f, b] of Object.entries(frameButtons) as [Frame, HTMLButtonElement][]) {
    b.disabled = !json || !displayOf(json);
    b.setAttribute('aria-pressed', String(!!json && !!displayOf(json) && frameOf(json) === f));
  }
  // The tree is of the whole datapack, not of a file.
  title.textContent = tree ? store.packName : store.current;
  detail.textContent = tree ? 'AdvancementER - Tree View' : pathOf(store.current);
  detail.title = tree ? '' : t('advancement.treeOpenJson');
  detail.disabled = tree;
  const list = dirty ? changes() : [];
  vscode.postMessage({ type: 'dirty', dirty, changes: list });
  const n = current();
  vscode.setState({ ...((vscode.getState() as object | null) ?? {}), pending: dirty && n ? { node: n, base: n.origin === undefined ? undefined : store.base.get(n.origin) } : undefined });
}

/** The file of an advancement, from the workspace. */
const pathOf = (id: string) => `${store.dataPath}/${id.split(':')[0]}/${store.folder}/${id.split(':')[1]}.json`;

function renderOutput() {
  const n = current();
  outputLabel.textContent = n ? pathOf(n.id) : '';
  output.textContent = n ? textOf(n) : '';
}

function renderVersion() {
  const v = store.version;
  const sig = JSON.stringify(v);
  if (versionSelect.dataset.sig === sig) return;
  versionSelect.dataset.sig = sig;
  versionSelect.replaceChildren(h('option', { value: 'Auto' }, `${t('advancement.auto')} (${v.auto})`), ...v.versions.map(x => h('option', { value: x }, x)));
  versionSelect.value = v.setting;
}

/**
 * An empty file is an advancement with nothing in it yet: only its own node is shown. It is taken as what the
 * file has, so nothing is written until something is added. A file with something that is not JSON is left to
 * the text editor.
 */
function startEmpty(): boolean {
  const n = current();
  if (!n || n.json || n.text.trim()) return false;
  n.json = {};
  if (n.origin !== undefined) store.base.set(n.origin, textOf(n));
  return true;
}

/** Unsaved changes from before VS Code was restarted come back, once. */
let pendingTaken = false;
function restorePending(): 'no' | 'same' | 'changed' {
  if (pendingTaken) return 'no';
  pendingTaken = true;
  const kept = (vscode.getState() as { pending?: { node?: WNode; base?: string } } | undefined)?.pending;
  const node = kept?.node;
  if (!node || typeof node.id !== 'string' || node.id !== store.current && node.origin !== store.current) return 'no';
  if (node.origin !== undefined) store.nodes.delete(node.origin);
  store.nodes.set(node.id, node);
  store.current = node.id;
  // The file changed since: the changes here are kept, and saving writes them over it.
  return node.origin !== undefined && kept.base !== undefined && store.base.get(node.origin) !== kept.base ? 'changed' : 'same';
}

function renderAll(inspectorForce = true) {
  place();
  renderGraph();
  if (tree) renderTree();
  renderToolbar();
  renderOutput();
  renderEditor(inspectorForce);
}

onChange(source => {
  place();
  renderGraph();
  renderToolbar();
  renderOutput();
  if (source !== 'inspector') renderEditor(true);
  savePositions();
});
onSelection(() => renderToolbar());
onFocusField((key, made) => openEditor(key, made));

function doLayout() {
  mutate(() => relayout(), 'graph');
  fit();
}

// ---------- saving ----------

let saving: Change[] = [];
/** The icon in the item component editor, once the file has what is here. */
/** A text component of the display in the text component editor, once the file has what is here. */
document.addEventListener('edittext', e => {
  save();
  vscode.postMessage({ type: 'editText', id: store.current, key: (e as CustomEvent<string>).detail });
});

/** The conditions of a criterion in the predicate editor, once the file has what is here. */
document.addEventListener('editpredicate', e => {
  save();
  vscode.postMessage({ type: 'editPredicate', id: store.current, ...(e as CustomEvent<{ path: (string | number)[]; root: string }>).detail });
});

document.addEventListener('edittag', e => {
  vscode.postMessage({ type: 'editTag', id: store.current, ...(e as CustomEvent<{ path: (string | number)[]; registry: string; tag: string }>).detail });
});

document.addEventListener('editicon', () => {
  save();
  vscode.postMessage({ type: 'editIcon', id: store.current });
});

function save() {
  // What a dialog shows is not decided yet.
  if (editorOpen()) return;
  const list = changes();
  if (!list.length || store.saving) return;
  store.saving = true;
  saving = list;
  renderToolbar();
  vscode.postMessage({ type: 'save', changes: list });
}

// ---------- keys ----------

// In the dialog of a node, what was done in it can be undone; in one above it, only what its fields have.
undoKeys({
  undo: () => (tree && !editorOpen() ? undoTree() : undo()), redo: () => (tree && !editorOpen() ? redoTree() : redo()), now: () => revision,
  only: () => document.querySelectorAll('dialog[open]').length > (editorOpen() ? 1 : 0),
});
addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (typing(e) || editorOpen() || document.querySelector('dialog[open]')) return;
  if (tree) {
    if (!mod && (e.key === 'f' || e.key === 'F')) fitTree();
    return;
  }
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
  else if (e.key === 'f' || e.key === 'F') fit();
  else if (e.key === 'Escape') { store.selected.clear(); store.edge = undefined; renderAll(); }
  else if (e.key === 'F2' || e.key === 'Enter') { const k = [...store.selected][0]; if (store.selected.size === 1 && k) openEditor(k); }
});

document.addEventListener('addcriterion', e => addCriterion((e as CustomEvent<string>).detail));
document.addEventListener('relayout', doLayout);

// ---------- messages ----------

addEventListener('message', (e: MessageEvent<ToPage>) => {
  const m = e.data;
  switch (m.type) {
    case 'init': {
      setTexts(m.texts.lang, m.texts.own, m.texts.english);
      if (!started) { build(); started = true; }
      store.packName = m.packName;
      store.dataPath = m.dataPath;
      store.folder = m.folder;
      store.version = m.version;
      store.registries = m.registries;
      store.spriteLimit = m.spriteLimit;
      load(m.nodes);
      setTreePlaces(m.treePlaces);
      store.current = m.focus ?? FOCUS_ID ?? '';
      const restored = restorePending();
      // A new advancement in an empty file is laid out anew: places kept for the file are of what it had before
      // (or of changes that were not saved).
      const made = startEmpty();
      store.positions = made ? new Map() : loadedPositions(m.positions, store.nodes.get(store.current)?.json ?? undefined);
      const hadPositions = store.positions.size > 0;
      renderVersion();
      renderAll();
      if (restored === 'changed') warn(tr(L('advancement.theFileChangedOn')), 'warning');
      const state = vscode.getState() as { view?: unknown } | undefined;
      if (state?.view && hadPositions) restoreView(state.view);
      else requestAnimationFrame(() => fit());
      if (tree) requestAnimationFrame(() => { fitTree(); selectInTree(m.select ?? store.current); });
      break;
    }
    case 'backgroundImages':
      receiveBackgroundImages(m.images);
      break;
    case 'vanillaRoot':
      receiveVanillaRoot(m.id, m.background);
      refreshTabBackground();
      break;
    case 'spriteLimit':
      store.spriteLimit = m.limit;
      break;
    case 'completions':
      receiveCompletions(m.id, m.answer);
      break;
    case 'texts':
      // The language of VS Code changed: the page is built again in it.
      setTexts(m.texts.lang, m.texts.own, m.texts.english);
      document.documentElement.lang = m.texts.lang.split('_')[0];
      build();
      delete versionSelect.dataset.sig;
      renderVersion();
      renderAll();
      break;
    case 'external': {
      const kept = external(m.nodes, m.removed);
      if (kept.includes(store.current)) warn(tr(L('advancement.theFileChangedOn')), 'warning');
      renderAll(false);
      break;
    }
    case 'madeAs':
      if (parentOf(current()?.json ?? null) === m.from) { setParent(m.id); renderEditor(true); }
      break;
    case 'tagNamed':
      if (m.id !== store.current) break;
      edit(j => {
        const now = getAt(j, m.path), bare = typeof now === 'string' ? now.replace(/^#/, '') : undefined;
        if (bare !== undefined && (bare.includes(':') ? bare : 'minecraft:' + bare) === m.from) setAt(j, m.path, (String(now).startsWith('#') ? '#' : '') + m.tag);
      }, 'other');
      renderEditor(true);
      break;
    case 'saved':
      store.saving = false;
      if (m.ok) { saved(saving); toast(tr(L('advancement.saved'))); }
      else vscode.postMessage({ type: 'error', message: t('advancement.saveFailed') + ': ' + (m.message ?? '') });
      saving = [];
      renderAll(false);
      break;
    case 'icons': {
      for (const [k, v] of Object.entries(m.icons)) store.icons.set(k, v);
      renderGraph();
      const icon = iconOf(current()?.json ?? null);
      if (icon && m.icons[icon] !== undefined) renderEditor(false);
      break;
    }
    case 'focus':
      // Asked for from a tree: its parts, not the tree.
      if (tree) showTree(false);
      break;
    case 'select':
      if (tree) selectInTree(m.id);
      break;
    case 'treePlaces':
      setTreePlaces(m.places);
      break;
    case 'treeIcons':
      void receiveTreeIcons(m);
      break;
    case 'names':
      // Suggested from the next drawing of a field on; nothing typed is lost.
      for (const [k, v] of Object.entries(m.names)) store.registries[k] = [...new Set([...(store.registries[k] ?? []), ...v])].sort();
      break;
    case 'version':
      store.version = m.version;
      store.registries = m.registries;
      store.icons.clear();
      resetIcons();
      forgetBackgroundImages();
      forgetVanillaRoots();
      forgetTreeIcons();
      renderVersion();
      renderAll();
      break;
    case 'command':
      if (m.name === 'save') save(); else if (m.name === 'undo') undo(); else redo();
      break;
  }
});

vscode.postMessage({ type: 'ready' });
