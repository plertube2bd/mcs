/** Advancements as the editor holds them, and what can be worked out from them alone. Used by both sides and by the tests. */
import { L, type Text } from './texts.ts';
import { triggerFor } from './triggers.ts';
import { validateAdvancement } from './validate.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** One advancement file. */
export interface NodeData {
  /** namespace:path */
  id: string;
  /** The advancement, or null when the file is not valid JSON. */
  json: JsonObject | null;
  /** The text of the file as read; kept for files that could not be read. */
  text: string;
  /** Indentation of the file, such as four spaces or a tab. */
  indent: string;
  error?: string;
}

export interface Point { x: number; y: number }

export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Adds minecraft: to an ID without a namespace; lowercases nothing, so that mistakes stay visible. */
export function fullId(id: string): string {
  const s = id.trim().replace(/^#/, '');
  return s.includes(':') ? s : 'minecraft:' + s;
}

/**
 * namespace:path of a-z 0-9 _ - . (and / between the parts of the path). No part may be . or .., which would
 * lead out of the folder of the advancements, nor empty.
 */
export const ID_PATTERN = /^(?!\.\.?:)[a-z0-9_.-]+:(?:(?!\.\.?\/)[a-z0-9_.-]+\/)*(?!\.\.?$)[a-z0-9_.-]+$/;

export function parentOf(json: JsonObject | null): string | undefined {
  const p = json?.parent;
  return typeof p === 'string' && p.trim() ? fullId(p) : undefined;
}

export function displayOf(json: JsonObject | null): JsonObject | undefined {
  return isObject(json?.display) ? json!.display as JsonObject : undefined;
}

export type Frame = 'task' | 'goal' | 'challenge';
export function frameOf(json: JsonObject | null): Frame {
  const f = displayOf(json)?.frame;
  return f === 'goal' || f === 'challenge' ? f : 'task';
}

/** The plain text of a text component, as far as it can be known without the game. */
export function plainText(c: Json | undefined, depth = 0): string {
  if (depth > 20 || c === undefined || c === null) return '';
  if (typeof c === 'string' || typeof c === 'number' || typeof c === 'boolean') return String(c);
  if (Array.isArray(c)) return c.map(x => plainText(x, depth + 1)).join('');
  let s = '';
  if (typeof c.text === 'string' || typeof c.text === 'number') s = String(c.text);
  else if (typeof c.translate === 'string') s = typeof c.fallback === 'string' ? c.fallback : c.translate;
  else if (typeof c.keybind === 'string') s = c.keybind;
  else if (isObject(c.score)) s = `[${String(c.score.objective ?? '')}]`;
  else if (typeof c.selector === 'string') s = c.selector;
  else if (typeof c.nbt === 'string') s = `[${c.nbt}]`;
  if (Array.isArray(c.extra)) s += c.extra.map(x => plainText(x, depth + 1)).join('');
  return s;
}

/** The first colour of a text component, for the title of a node. */
export function textColor(c: Json | undefined): string | undefined {
  if (Array.isArray(c)) return textColor(c[0]);
  if (isObject(c) && typeof c.color === 'string') return c.color;
  return undefined;
}

export const NAMED_COLORS: Record<string, string> = {
  black: '#000000', dark_blue: '#0000AA', dark_green: '#00AA00', dark_aqua: '#00AAAA', dark_red: '#AA0000', dark_purple: '#AA00AA',
  gold: '#FFAA00', gray: '#AAAAAA', dark_gray: '#555555', blue: '#5555FF', green: '#55FF55', aqua: '#55FFFF', red: '#FF5555',
  light_purple: '#FF55FF', yellow: '#FFFF55', white: '#FFFFFF',
};
export const cssColor = (c: string | undefined) => (c ? NAMED_COLORS[c] ?? (/^#[0-9a-f]{6}$/i.test(c) ? c : undefined) : undefined);

/** The item ID of the icon, in either form. */
export function iconOf(json: JsonObject | null): string | undefined {
  const icon = displayOf(json)?.icon;
  if (typeof icon === 'string') return fullId(icon);
  if (isObject(icon)) {
    const id = icon.id ?? icon.item;
    if (typeof id === 'string' && id) return fullId(id);
  }
  return undefined;
}

export function serialize(json: Json, indent: string): string {
  return JSON.stringify(json, null, indent || 4) + '\n';
}

/** The indentation of a JSON text: that of its first indented line. */
export function detectIndent(text: string, fallback: string): string {
  const m = /\n([ \t]+)\S/.exec(text);
  return m ? m[1] : fallback;
}

/** Whether making `parent` the parent of `child` would close a loop. */
export function wouldCycle(parents: Map<string, string | undefined>, child: string, parent: string): boolean {
  const seen = new Set<string>();
  for (let p: string | undefined = parent; p !== undefined && !seen.has(p); p = parents.get(p)) {
    if (p === child) return true;
    seen.add(p);
  }
  return false;
}

// ---------- layout ----------

export const NODE_W = 210, NODE_H = 52, COL = 270, ROW = 74;

/**
 * Places every tree as the game does: the root on the left and children to the right, one row per leaf,
 * a parent in the middle of its children. Trees are stacked from top to bottom.
 * `ids` are all nodes to place; parents not among them are placed as well when children refer to them.
 */
export function layOut(ids: string[], parents: Map<string, string | undefined>): Map<string, Point> {
  const all = new Set(ids);
  for (const id of ids) { const p = parents.get(id); if (p) all.add(p); }
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const id of all) {
    const p = parents.get(id);
    // A child in a loop is shown as a root, so that it is not lost.
    if (p && all.has(p) && !wouldCycle(parents, id, p)) {
      if (!children.has(p)) children.set(p, []);
      children.get(p)!.push(id);
    } else roots.push(id);
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  roots.sort(byName);
  for (const list of children.values()) list.sort(byName);
  const out = new Map<string, Point>();
  let row = 0;
  const place = (id: string, depth: number, seen: Set<string>): number => {
    seen.add(id);
    const kids = (children.get(id) ?? []).filter(k => !seen.has(k));
    let y: number;
    if (!kids.length) y = row++;
    else {
      const ys = kids.map(k => place(k, depth + 1, seen));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    out.set(id, { x: depth * COL, y: y * ROW });
    return y;
  };
  const seen = new Set<string>();
  for (const r of roots) {
    if (seen.has(r)) continue;
    place(r, 0, seen);
    row += 0.6; // room between trees
  }
  return out;
}

// ---------- ranges ----------

export type Range = number | { min?: number; max?: number };

/** 5, 1..3, 2.., ..4 (also 1~3); undefined for nothing, null for what is not a range. */
export function parseRange(text: string, integer: boolean): Range | undefined | null {
  const s = text.trim();
  if (!s) return undefined;
  const num = (t: string) => {
    if (!t) return undefined;
    const n = Number(t);
    if (!Number.isFinite(n) || (integer && !Number.isInteger(n))) return null;
    return n;
  };
  const m = /^(-?[\d.]*)\s*(?:\.\.|~)\s*(-?[\d.]*)$/.exec(s);
  if (!m) { const n = num(s); return n === undefined ? undefined : n; }
  const min = num(m[1]), max = num(m[2]);
  if (min === null || max === null || (min === undefined && max === undefined)) return null;
  const r: { min?: number; max?: number } = {};
  if (min !== undefined) r.min = min;
  if (max !== undefined) r.max = max;
  return r;
}

export function formatRange(v: Json | undefined): string {
  if (typeof v === 'number') return String(v);
  if (isObject(v) && (typeof v.min === 'number' || typeof v.max === 'number')) {
    if (v.min === v.max) return String(v.min);
    return `${typeof v.min === 'number' ? v.min : ''}..${typeof v.max === 'number' ? v.max : ''}`;
  }
  return v === undefined ? '' : JSON.stringify(v);
}

// ---------- criteria and requirements ----------

export function criteriaNames(json: JsonObject | null): string[] {
  return isObject(json?.criteria) ? Object.keys(json!.criteria as JsonObject) : [];
}

/** requirements as lists of lists; when absent, every criterion is needed (one list each). */
export function requirementsOf(json: JsonObject | null): string[][] {
  const r = json?.requirements;
  if (Array.isArray(r)) return r.map(g => (Array.isArray(g) ? g.filter((x): x is string => typeof x === 'string') : []));
  return criteriaNames(json).map(n => [n]);
}

/** Renames a criterion everywhere it is named. Keeps the order of the criteria. */
export function renameCriterion(json: JsonObject, from: string, to: string): void {
  if (!isObject(json.criteria) || from === to) return;
  const next: JsonObject = {};
  for (const [k, v] of Object.entries(json.criteria)) next[k === from ? to : k] = v;
  json.criteria = next;
  if (Array.isArray(json.requirements)) json.requirements = json.requirements.map(g => (Array.isArray(g) ? g.map(x => (x === from ? to : x)) : g));
}

export function removeCriterion(json: JsonObject, name: string): void {
  if (isObject(json.criteria)) delete json.criteria[name];
  if (Array.isArray(json.requirements)) {
    const groups = json.requirements.map(g => (Array.isArray(g) ? g.filter(x => x !== name) : g)).filter(g => !Array.isArray(g) || g.length > 0);
    if (groups.length) json.requirements = groups; else delete json.requirements;
  }
}

/** A name for a new criterion that is not taken yet. */
export function freshName(taken: string[], base: string): string {
  const b = base.replace(/^minecraft:/, '') || 'criterion';
  if (!taken.includes(b)) return b;
  for (let i = 2; ; i++) if (!taken.includes(`${b}_${i}`)) return `${b}_${i}`;
}

// ---------- problems ----------

export interface Problem { level: 'error' | 'warning'; text: Text; /** Where in the file, such as criteria.kill.conditions.player. */ path?: string }

/** What the game would refuse or what is likely a mistake. */
export function problemsOf(node: NodeData, version: string, known: Set<string>): Problem[] {
  const out: Problem[] = [];
  const err = (text: Text) => out.push({ level: 'error', text });
  const warn = (text: Text) => out.push({ level: 'warning', text });
  const json = node.json;
  if (!json) { err(L('advancement.problem.notJson', node.error ?? '')); return out; }
  if (!ID_PATTERN.test(node.id)) err(L('advancement.problem.idCharacters'));
  const parent = parentOf(json);
  if (parent && !known.has(parent) && !parent.startsWith('minecraft:')) warn(L('advancement.problem.parentMissing', parent));
  const names = criteriaNames(json);
  if (!names.length) err(L('advancement.problem.noCriteria'));
  if (json.criteria !== undefined && !isObject(json.criteria)) err(L('advancement.problem.criteriaObject'));
  for (const name of names) {
    const c = (json.criteria as JsonObject)[name];
    if (!isObject(c) || typeof c.trigger !== 'string') { err(L('advancement.problem.noTrigger', name)); continue; }
    const t = triggerFor(version, c.trigger);
    // Mods add triggers of their own namespaces.
    if (!t && fullId(c.trigger).startsWith('minecraft:')) warn(L('advancement.problem.unknownTrigger', c.trigger));
  }
  if (Array.isArray(json.requirements)) {
    if (!json.requirements.length) err(L('advancement.problem.requirementsEmpty'));
    const used = new Set<string>();
    for (const g of json.requirements) {
      if (!Array.isArray(g) || !g.length) { err(L('advancement.problem.emptyGroup')); continue; }
      for (const x of g) {
        if (typeof x !== 'string' || !names.includes(x)) err(L('advancement.problem.notACriterion', String(x)));
        else used.add(x);
      }
    }
    for (const n of names) if (!used.has(n)) warn(L('advancement.problem.unusedCriterion', n));
  }
  const display = displayOf(json);
  if (json.display !== undefined && !display) err(L('advancement.problem.displayObject'));
  if (display && !parent && typeof display.background !== 'string') warn(L('advancement.problem.rootBackground'));
  // Everything else as the definitions of the game say (what Spyglass reports): missing and unknown keys, wrong values.
  for (const issue of validateAdvancement(json, version)) {
    out.push({ level: 'error', text: L('advancement.problem.at', issue.path || L('advancement.problem.file'), issue.message), path: issue.path });
  }
  return out;
}

/** A new advancement with what the game needs. */
export function newAdvancement(parent: string | undefined, title: string, background: string): JsonObject {
  const json: JsonObject = {};
  if (parent) json.parent = parent;
  const display: JsonObject = { icon: { id: 'minecraft:grass_block' }, title, description: '' };
  if (!parent) display.background = background;
  json.display = display;
  json.criteria = { requirement: { trigger: 'minecraft:impossible' } };
  return json;
}

/** The background texture in the form of the version: a texture ID since 1.21.5, a path before. */
export function defaultBackground(version: string, atLeast: (v: string, s: string) => boolean): string {
  return atLeast(version, '1.21.5') ? 'minecraft:block/stone' : 'minecraft:textures/block/stone.png';
}
