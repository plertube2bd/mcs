/**
 * What the page edits: one advancement (the file of this window), drawn as nodes of its parts.
 * The other advancements of the pack are kept to name parents and to tell problems.
 */
import { serialize, type JsonObject, type NodeData, type Point } from '../core/model.ts';
import type { Change, Registries, VersionInfo } from '../core/protocol.ts';

export interface WNode extends NodeData {
  /** The ID of the file it was read from; undefined when it is new. */
  origin?: string;
}

interface Snapshot { nodes: WNode[]; positions: [string, Point][]; current: string; selected: string[] }

export const store = {
  packName: '',
  dataPath: '',
  folder: '',
  version: { setting: 'Auto', version: '26.4', auto: '26.4', versions: [] } as VersionInfo,
  registries: {} as Registries,
  nodes: new Map<string, WNode>(),
  /** The text of each file on disk, as it would be written: what tells changes apart. */
  base: new Map<string, string>(),
  /** The advancement of this window. */
  current: '',
  /** Where the parts are drawn, by the key of the part (see parts.ts). */
  positions: new Map<string, Point>(),
  /** Keys of the selected parts. */
  selected: new Set<string>(),
  /** The selected link, as "from>to". */
  edge: undefined as string | undefined,
  icons: new Map<string, string | null>(),
  saving: false,
  /** The file of the advancement of this window was deleted (or cannot be read): it is not edited until it is back. */
  gone: false,
  /** How many pictures a list shows at once (mcsTexter.spriteLimit); -1 for all. */
  spriteLimit: 800,
  /**
   * The criteria of each requirement when its place was last set (place in parts.ts). Requirements are
   * keyed by their index, which shifts when one before them goes: their places follow their criteria.
   * Undefined when the places are known to fit (loaded, undone).
   */
  groupsPlaced: undefined as string[][] | undefined,
};

const undoStack: Snapshot[] = [];
const redoStack: Snapshot[] = [];
/** What was there when a dialog opened, which its undo does not go beyond. */
let floor = 0;
/** Goes up with every change. */
export let revision = 0;
let lastKey = '';
let lastTime = 0;

export type Source = 'graph' | 'inspector' | 'other';
type Listener = (source: Source) => void;
const listeners: Listener[] = [];
export const onChange = (l: Listener) => listeners.push(l);
export function emit(source: Source = 'other') { revision++; for (const l of listeners) l(source); }

function snapshot(): Snapshot {
  return { nodes: [...store.nodes.values()].map(n => structuredClone(n)), positions: [...store.positions].map(([k, p]) => [k, { ...p }]), current: store.current, selected: [...store.selected] };
}
function restore(s: Snapshot) {
  store.nodes = new Map(s.nodes.map(n => [n.id, n]));
  store.positions = new Map(s.positions);
  store.current = s.current;
  store.selected = new Set(s.selected);
  store.edge = undefined;
  store.groupsPlaced = undefined;
}

/** Changes the advancement. Changes with the same `key` within a moment are undone together, so that typing a word is one step. */
export function mutate(fn: () => void, source: Source = 'other', key = '') {
  const now = Date.now();
  if (!key || key !== lastKey || now - lastTime > 1500) {
    undoStack.push(snapshot());
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  lastKey = key;
  lastTime = now;
  fn();
  emit(source);
}

export function undo() {
  const s = undoStack.length > floor ? undoStack.pop() : undefined;
  if (!s) return;
  redoStack.push(snapshot());
  restore(s);
  lastKey = '';
  emit();
}
export function redo() {
  const s = redoStack.pop();
  if (!s) return;
  undoStack.push(snapshot());
  restore(s);
  lastKey = '';
  emit();
}
export const canUndo = () => undoStack.length > floor;
export const canRedo = () => redoStack.length > 0;

export const textOf = (n: NodeData) => (n.json ? serialize(n.json, n.indent) : n.text);

export function load(nodes: NodeData[]) {
  store.groupsPlaced = undefined;
  store.nodes = new Map(nodes.map(n => [n.id, { ...n, origin: n.id }]));
  store.base = new Map(nodes.map(n => [n.id, textOf(n)]));
  undoStack.length = 0;
  redoStack.length = 0;
  floor = 0;
}

/** Files that changed on disk: taken unless they were changed here too. Returns the IDs that were kept as they are here. */
export function external(nodes: NodeData[], removed: string[]): string[] {
  const kept: string[] = [];
  for (const n of nodes) {
    const mine = [...store.nodes.values()].find(m => m.origin === n.id);
    const before = store.base.get(n.id);
    store.base.set(n.id, textOf(n));
    if (mine && before !== undefined && textOf(mine) !== before) { kept.push(n.id); continue; }
    if (mine) store.nodes.delete(mine.id);
    store.nodes.set(n.id, { ...n, origin: n.id });
    // Back again: edited again.
    if (n.id === store.current) store.gone = false;
  }
  for (const id of removed) {
    const mine = [...store.nodes.values()].find(m => m.origin === id);
    const before = store.base.get(id);
    store.base.delete(id);
    // The advancement of this window: as the text component editor does, it is no more edited.
    if (mine && mine.id === store.current) { store.nodes.delete(mine.id); store.gone = true; continue; }
    if (mine && before !== undefined && textOf(mine) === before && mine.id === id && id !== store.current) store.nodes.delete(id);
    else if (mine) mine.origin = undefined;
  }
  return kept;
}

/** What to write: only the advancement of this window is edited here. */
export function changes(): Change[] {
  const n = store.nodes.get(store.current);
  if (!n) return [];
  const text = textOf(n);
  if (n.origin === undefined) return [{ id: n.id, text }];
  if (n.origin !== n.id) return [{ id: n.id, from: n.origin, text }];
  return text !== store.base.get(n.origin) ? [{ id: n.id, text }] : [];
}

export function saved(list: Change[]) {
  for (const c of list) {
    if (c.from) store.base.delete(c.from);
    if (c.text === null) store.base.delete(c.id);
    else store.base.set(c.id, c.text);
  }
  for (const n of store.nodes.values()) if (store.base.has(n.id)) n.origin = n.id;
}

export function current(): WNode | undefined { return store.nodes.get(store.current); }

/** Edits the JSON of the advancement of this window. */
export function edit(fn: (json: JsonObject) => void, source: Source, key = '') {
  const n = current();
  if (!n?.json) return;
  mutate(() => fn(n.json!), source, key);
}

/** The one selected part, for the form. */
export function selectedPart(): string | undefined {
  return store.selected.size === 1 ? [...store.selected][0] : undefined;
}

// ---------- dialogs ----------

export interface Transaction { snapshot: Snapshot; depth: number; redo: Snapshot[]; floor: number }

/** Starts the edits of a dialog: they show at once, and are taken back or kept together. */
export function begin(): Transaction {
  const tx = { snapshot: snapshot(), depth: undoStack.length, redo: redoStack.splice(0), floor };
  floor = tx.depth;
  lastKey = '';
  return tx;
}

/** Keeps the edits as one step of undo, or takes them back. */
export function end(tx: Transaction, keep: boolean) {
  const changed = undoStack.length > tx.depth;
  undoStack.length = Math.min(undoStack.length, tx.depth);
  floor = tx.floor;
  redoStack.splice(0, Infinity, ...tx.redo);
  lastKey = '';
  if (!keep) { restore(tx.snapshot); emit(); return; }
  if (changed) { undoStack.push(tx.snapshot); redoStack.length = 0; }
  emit();
}
