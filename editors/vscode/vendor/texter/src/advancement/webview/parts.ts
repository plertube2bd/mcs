/**
 * The parts of one advancement as a flowchart, from left to right:
 *   parent, display ──▶ root (namespace:name) ──▶ criteria ──▶ requirements ──▶ rewards
 * Every requirement must be met (AND); one criterion of a requirement will do (OR).
 */
import { criteriaNames, displayOf, isObject, parentOf, requirementsOf, type JsonObject, type Point } from '../core/model.ts';
import { store } from './store.ts';

export type Kind = 'adv' | 'parent' | 'display' | 'rewards' | 'criterion' | 'group';
export interface Part { key: string; kind: Kind; w: number; h: number; name?: string; index?: number }
export interface Link { from: string; to: string }

/** As in a flowchart: the root an ellipse, criteria and requirements diamonds (conditions), rewards a rounded box (the result). */
const SIZE: Record<Kind, [number, number]> = {
  adv: [300, 72], parent: [230, 52], display: [240, 60], rewards: [220, 60], criterion: [220, 100], group: [170, 86],
};

export const criterionKey = (name: string) => 'c:' + name;
export const groupKey = (i: number) => 'g:' + i;
export function kindOf(key: string): Kind {
  if (key.startsWith('c:')) return 'criterion';
  if (key.startsWith('g:')) return 'group';
  return key as Kind;
}
export const sizeOf = (kind: Kind) => SIZE[kind];

export function partsOf(json: JsonObject): Part[] {
  const out: Part[] = [];
  const add = (key: string, kind: Kind, extra: Partial<Part> = {}) => out.push({ key, kind, w: SIZE[kind][0], h: SIZE[kind][1], ...extra });
  if (parentOf(json)) add('parent', 'parent');
  if (displayOf(json)) add('display', 'display');
  add('adv', 'adv');
  criteriaNames(json).forEach(name => add(criterionKey(name), 'criterion', { name }));
  requirementsOf(json).forEach((_, i) => add(groupKey(i), 'group', { index: i }));
  if (isObject(json.rewards)) add('rewards', 'rewards');
  return out;
}

/** parent, display → root → every criterion → the requirements it is in → rewards. */
export function linksOf(json: JsonObject): Link[] {
  const out: Link[] = [];
  if (parentOf(json)) out.push({ from: 'parent', to: 'adv' });
  if (displayOf(json)) out.push({ from: 'display', to: 'adv' });
  const names = criteriaNames(json);
  for (const n of names) out.push({ from: 'adv', to: criterionKey(n) });
  const groups = requirementsOf(json);
  groups.forEach((g, i) => {
    for (const n of g) if (names.includes(n)) out.push({ from: criterionKey(n), to: groupKey(i) });
    if (isObject(json.rewards)) out.push({ from: groupKey(i), to: 'rewards' });
  });
  return out;
}

/** A part placed with its middle at (x, cy). */
const middle = (kind: Kind, x: number, cy: number): Point => ({ x, y: cy - SIZE[kind][1] / 2 });

/** Left to right: parent and display, the root, the criteria in a column, the requirements beside them, the rewards at the end. */
export function defaultLayout(json: JsonObject): Map<string, Point> {
  const out = new Map<string, Point>();
  const names = criteriaNames(json);
  const groups = requirementsOf(json);
  const GAP = 120;
  const cy = (i: number, count: number) => (i - (count - 1) / 2) * GAP;
  out.set('adv', middle('adv', 0, 0));
  // Before the root, the only parts that lead into it.
  out.set('parent', middle('parent', -340, -55));
  out.set('display', middle('display', -340, 55));
  names.forEach((n, i) => out.set(criterionKey(n), middle('criterion', 380, cy(i, names.length))));
  let lastY = -Infinity;
  groups.forEach((g, i) => {
    const ys = g.map(n => names.indexOf(n)).filter(j => j >= 0).map(j => cy(j, names.length));
    let y = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : cy(i, groups.length);
    y = Math.max(y, lastY + 100);
    lastY = y;
    out.set(groupKey(i), middle('group', 700, y));
  });
  out.set('rewards', middle('rewards', 960, 0));
  return out;
}

/** Gives every part without a place one. */
export function place() {
  const json = store.nodes.get(store.current)?.json;
  if (!json) return;
  followGroups(requirementsOf(json));
  const missing = partsOf(json).filter(p => !store.positions.has(p.key));
  if (!missing.length) return;
  const laid = defaultLayout(json);
  // A new criterion goes under the column, not where the layout of all of them would put it.
  const crits = [...store.positions].filter(([k]) => k.startsWith('c:')).map(([, p]) => p);
  let bottom = crits.length ? Math.max(...crits.map(p => p.y)) : undefined;
  const groups = requirementsOf(json);
  // The parent and the display go before the root wherever it is: at its upper left and lower left.
  const adv = store.positions.get('adv'), advLaid = laid.get('adv');
  for (const p of missing) {
    if (p.kind === 'group') continue;
    if ((p.kind === 'parent' || p.kind === 'display') && adv && advLaid) {
      const d = laid.get(p.key)!;
      store.positions.set(p.key, { x: adv.x + d.x - advLaid.x, y: adv.y + d.y - advLaid.y });
      continue;
    }
    if (p.kind === 'criterion' && bottom !== undefined) { bottom += 120; store.positions.set(p.key, { x: Math.min(...crits.map(c => c.x)), y: bottom }); continue; }
    store.positions.set(p.key, laid.get(p.key) ?? { x: 0, y: 0 });
  }
  // A new requirement goes beside its criteria, wherever they are, as the link from them runs straight.
  for (const p of missing) {
    if (p.kind !== 'group') continue;
    const at = (groups[p.index ?? -1] ?? []).map(n => store.positions.get(criterionKey(n))).filter((c): c is Point => !!c);
    if (!at.length) { store.positions.set(p.key, laid.get(p.key) ?? { x: 0, y: 0 }); continue; }
    const middleY = (Math.min(...at.map(c => c.y)) + Math.max(...at.map(c => c.y))) / 2 + SIZE.criterion[1] / 2;
    store.positions.set(p.key, middle('group', Math.max(...at.map(c => c.x)) + 320, middleY));
  }
}

const sameMembers = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));

/** Requirements that moved to another index take their places along; one that changed its criteria gets a new place. */
function followGroups(groups: string[][]) {
  const before = store.groupsPlaced;
  store.groupsPlaced = groups.map(g => [...g]);
  if (!before || before.length === groups.length && before.every((g, i) => sameMembers(g, groups[i]))) return;
  const old = before.map((_, i) => store.positions.get(groupKey(i)));
  before.forEach((_, i) => store.positions.delete(groupKey(i)));
  const used = new Set<number>();
  groups.forEach((g, i) => {
    const j = before.findIndex((b, k) => !used.has(k) && sameMembers(b, g));
    if (j >= 0 && old[j]) { used.add(j); store.positions.set(groupKey(i), old[j]!); }
  });
}

/** Places as kept between sessions: a requirement by its criteria (`G:a|b`), not by its index. */
export function savedPositions(json: JsonObject | undefined): Record<string, Point> {
  const groups = json ? requirementsOf(json) : [];
  const out: Record<string, Point> = {};
  for (const [k, p] of store.positions) {
    if (!k.startsWith('g:')) { out[k] = p; continue; }
    const g = groups[Number(k.slice(2))];
    if (g?.length) out['G:' + [...g].sort().join('|')] = p;
  }
  return out;
}

/** The places kept for an advancement; those of requirements kept by index (before 1.5.0) are left to place(). */
export function loadedPositions(saved: Record<string, Point>, json: JsonObject | undefined): Map<string, Point> {
  const groups = json ? requirementsOf(json) : [];
  const out = new Map<string, Point>();
  for (const [k, p] of Object.entries(saved)) {
    if (typeof p?.x !== 'number' || k.startsWith('g:')) continue;
    if (!k.startsWith('G:')) { out.set(k, p); continue; }
    const members = k.slice(2).split('|');
    const i = groups.findIndex((g, j) => !out.has(groupKey(j)) && sameMembers(g, members));
    if (i >= 0) out.set(groupKey(i), p);
  }
  return out;
}

export function relayout() {
  const json = store.nodes.get(store.current)?.json;
  if (!json) return;
  for (const [k, p] of defaultLayout(json)) store.positions.set(k, p);
}

// ---------- requirements ----------

/** Writes the groups; leaves `requirements` out when they are what the game assumes without it. */
export function setGroups(json: JsonObject, groups: string[][]) {
  const clean = groups.map(g => [...new Set(g)]).filter(g => g.length);
  const names = criteriaNames(json);
  const isDefault = clean.length === names.length && clean.every((g, i) => g.length === 1 && g[0] === names[i]);
  if (isDefault || !clean.length) delete json.requirements;
  else json.requirements = clean;
}

/** Puts a criterion into a requirement node (OR). Leaving the node it alone was in, as it is then merged. */
export function joinGroup(json: JsonObject, name: string, index: number) {
  const groups = requirementsOf(json);
  if (!groups[index] || groups[index].includes(name)) return;
  const target = groups[index];
  const out = groups.filter((g, i) => i === index || !(g.length === 1 && g[0] === name));
  target.push(name);
  setGroups(json, out);
  // Parts of the groups are known by their order; their places follow.
  movePositions(groups, out);
}

/** Takes a criterion out of every requirement node into one of its own. */
export function ownGroup(json: JsonObject, name: string) {
  const groups = requirementsOf(json);
  const out = groups.map(g => g.filter(n => n !== name)).filter(g => g.length);
  out.push([name]);
  setGroups(json, out);
  movePositions(groups, out);
}

export function leaveGroup(json: JsonObject, name: string, index: number) {
  const groups = requirementsOf(json);
  const out = groups.map((g, i) => (i === index ? g.filter(n => n !== name) : g)).filter(g => g.length);
  setGroups(json, out);
  movePositions(groups, out);
}

export function removeGroup(json: JsonObject, index: number) {
  const groups = requirementsOf(json);
  const out = groups.filter((_, i) => i !== index);
  // With no groups left, the game would need every criterion; an empty list is refused, so keep one.
  if (!out.length) return;
  json.requirements = out;
  setGroups(json, out);
  movePositions(groups, out);
}

/** After groups were removed or added: each remaining group keeps its place. */
function movePositions(before: string[][], after: string[][]) {
  // Done here: followGroups need not move them again.
  store.groupsPlaced = after.map(g => [...g]);
  const old = before.map((_, i) => store.positions.get(groupKey(i)));
  const used = new Set<number>();
  const next = after.map(g => {
    const i = before.findIndex((b, j) => !used.has(j) && b.some(n => g.includes(n)));
    if (i >= 0) { used.add(i); return old[i]; }
    return undefined;
  });
  before.forEach((_, i) => store.positions.delete(groupKey(i)));
  next.forEach((p, i) => { if (p) store.positions.set(groupKey(i), p); });
  // A new group goes beside the criterion it was made from.
  after.forEach((g, i) => {
    if (store.positions.has(groupKey(i))) return;
    const c = store.positions.get(criterionKey(g[0]));
    if (c) store.positions.set(groupKey(i), { x: c.x + 320, y: c.y + (SIZE.criterion[1] - SIZE.group[1]) / 2 });
  });
}
