/**
 * A loot table as pools of entries, and how they change. Nothing of the page or VS Code here.
 * Since 26.3 a table, a pool and an entry have one `modifier` and one `condition`, before lists of `functions` and
 * `conditions`.
 */
import { short, written } from '../item/core/data.ts';
import type { Engine, Ref } from '../item/core/engine.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../item/core/value.ts';
import * as M from '../modifier/core.ts';
import * as P from '../predicate/core.ts';

export const TABLE = '::java::data::loot::LootTable';
const ref = (p: string): Ref => ({ n: { k: 'ref', p }, e: {} });
export const tableRef = () => ref(TABLE);
export const poolRef = () => ref('::java::data::loot::LootPool');
export const entryRef = () => ref('::java::data::loot::LootPoolEntry');
export const isNew = P.isNew;
export const conditionKey = (e: Engine) => (isNew(e) ? 'condition' : 'conditions');
export const functionKey = (e: Engine) => (isNew(e) ? 'modifier' : 'functions');

export const typeOf = (v: Val | undefined): string | undefined => (isObj(v) && typeof v.type === 'string' ? short(v.type) : undefined);
const COMPOSITE = new Set(['alternatives', 'group', 'sequence']);
/** An entry of other entries, which has no weight of its own. */
export const isComposite = (v: Val | undefined) => COMPOSITE.has(typeOf(v) ?? '');

const list = (root: Val | undefined, at: Path): Path[] => { const v = get(root, at); return Array.isArray(v) ? v.map((_, i) => [...at, i]) : []; };
export const poolsOf = (root: Val | undefined): Path[] => list(root, ['pools']);
/** The list of the entries in a pool or in an entry of others. */
export const entriesKey = (path: Path): Path => [...path, path.length === 2 && path[0] === 'pools' ? 'entries' : 'children'];
export const entriesOf = (root: Val | undefined, path: Path): Path[] => list(root, entriesKey(path));
/** All entries of a pool that have a weight, with those in others. */
export const weighted = (root: Val | undefined, path: Path): Path[] => entriesOf(root, path).flatMap((p) => (isComposite(get(root, p)) ? weighted(root, p) : [p]));
export const startsWith = P.startsWith;

/** The table, pool or entry a path is in. */
export function ownerOf(root: Val | undefined, path: Path): Path {
  if (path[0] !== 'pools' || typeof path[1] !== 'number') return [];
  let at: Path = path.slice(0, 2);
  while (path[at.length] === entriesKey(at).at(-1) && typeof path[at.length + 1] === 'number') at = path.slice(0, at.length + 2);
  return get(root, at) === undefined ? [] : at;
}

// ---- new parts ---------------------------------------------------------------------------------------------

/** The types of entries, those most used first. */
const ORDER = ['item', 'tag', 'loot_table', 'empty', 'alternatives', 'group', 'sequence', 'dynamic', 'slots'];
export const entryTypes = (e: Engine): string[] => {
  const all = Object.entries(e.data.raw.schema.disp['minecraft:loot_pool_entry'] ?? {}).filter(([k, ds]) => !k.startsWith('%') && ds.some((d) => e.data.active(d))).map(([k]) => k);
  return [...ORDER.filter((x) => all.includes(x)), ...all.filter((x) => !ORDER.includes(x))];
};

function complete(e: Engine, type: Ref, v: Obj): Obj {
  let out = v;
  for (let pass = 0; pass < 4; pass++) {
    const r = e.resolve(type, out);
    const todo = r.kind === 'struct' ? r.fields.filter((f) => !f.optional && !(f.key in out)) : [];
    if (!todo.length) break;
    for (const f of todo) out = { ...out, [f.key]: e.generate(f.type) };
  }
  return out;
}
export function newEntry(e: Engine, type: string): Obj {
  const start: Obj = { type: written(type) };
  if (COMPOSITE.has(type)) return { ...start, children: [newEntry(e, 'item')] };
  if (type === 'item') return { ...start, name: 'minecraft:stone' };
  if (type === 'tag') return isNew(e) ? { ...start, items: '#minecraft:planks', expand: true } : { ...start, name: 'minecraft:planks', expand: true };
  if (type === 'loot_table') return { ...start, value: 'minecraft:chests/simple_dungeon' };
  if (type === 'slots') return { ...start, slot_source: { type: 'minecraft:slot_range', source: 'block_entity', slots: 'container.*' } };
  return complete(e, entryRef(), start);
}
export const newPool = (e: Engine): Obj => ({ rolls: 1, entries: [newEntry(e, 'item')] });

/** What the tables in a folder are used for, by the names the game gives its own folders. */
export function typeFor(id: string): string | undefined {
  const path = id.replace(/^[^:]*:/, '');
  return path.startsWith('gameplay/fishing') ? 'fishing' : ({ blocks: 'block', entities: 'entity', chests: 'chest', archaeology: 'archaeology', shearing: 'shearing', equipment: 'equipment' } as Record<string, string>)[path.split('/')[0]];
}

/** Another type in its place: the weight, conditions and functions stay, and the entries of one of others. */
export function changeType(e: Engine, root: Val, at: Path, type: string): Val {
  const old = get(root, at) as Val;
  if (!isObj(old) || typeOf(old) === type) return root;
  const own = [conditionKey(e), functionKey(e)];
  const kept = (keys: string[]) => Object.fromEntries(keys.filter((k) => old[k] !== undefined).map((k) => [k, old[k]]));
  const made = newEntry(e, type);
  if (!COMPOSITE.has(type)) return set(root, at, { ...made, ...(typeof made.expand === 'boolean' ? kept(['expand']) : {}), ...kept(['weight', 'quality', ...own]) });
  if (isComposite(old)) return set(root, at, { ...made, ...kept(['children', ...own]) });
  // An entry goes into a group as its first.
  return set(root, at, { ...made, children: [old] });
}

// ---- lists -------------------------------------------------------------------------------------------------

export interface Changed { value: Val; at: Path }
/** Puts a pool or an entry in a list; at the end when no place is given. */
export function insert(root: Val, at: Path, value: Val, index?: number): Changed {
  const items = [...((get(root, at) as Val[] | undefined) ?? [])], i = index ?? items.length;
  items.splice(i, 0, value);
  return { value: set(root, at, items), at: [...at, i] };
}
/** `at` of the result: the one that took its place, the one before, or what it was in. */
export function remove(root: Val, at: Path): Changed {
  const from = at.slice(0, -1), i = at.at(-1) as number, items = (get(root, from) as Val[]).filter((_, x) => x !== i);
  return { value: set(root, from, items), at: items.length ? [...from, Math.min(i, items.length - 1)] : from.slice(0, -1) };
}
/** Puts in a copied pool or entry: after the chosen one, or at the end of what is chosen; undefined when it is neither. */
export function paste(e: Engine, root: Val | undefined, chosen: Path, part: Val): Changed | undefined {
  if (!isObj(part)) return undefined;
  const base = root ?? {}, last = chosen.at(-1) as number;
  if (Array.isArray(part.entries)) return insert(base, ['pools'], part, chosen.length ? (chosen[1] as number) + 1 : undefined);
  if (!entryTypes(e).includes(typeOf(part) ?? '')) return undefined;
  if (chosen.length > 2) return insert(base, chosen.slice(0, -1), part, last + 1);
  // Of the whole table, into its last pool; without one, into a new one.
  const pool = chosen.length ? chosen : poolsOf(base).at(-1);
  if (pool) return insert(base, entriesKey(pool), part);
  const made = insert(base, ['pools'], { ...newPool(e), entries: [part] });
  return { value: made.value, at: [...made.at, 'entries', 0] };
}
export function move(root: Val, from: Path, to: Path, index: number): Changed {
  if (startsWith(to, from)) return { value: root, at: from };
  const out = clone(root), source = get(out, from.slice(0, -1)) as Val[], target = get(out, to) as Val[] | undefined;
  if (!Array.isArray(source) || !Array.isArray(target)) return { value: root, at: from };
  const [x] = source.splice(from.at(-1) as number, 1);
  target.splice(source === target && (from.at(-1) as number) < index ? index - 1 : index, 0, x);
  // Taking it out may have moved what it goes into.
  const find = (v: Val, path: Path): Path | undefined => {
    if (v === x) return path;
    if (typeof v !== 'object' || v === null) return undefined;
    for (const [k, y] of Object.entries(v)) { const p = find(y as Val, [...path, Array.isArray(v) ? Number(k) : k]); if (p) return p; }
    return undefined;
  };
  return { value: out, at: find(out, [])! };
}

// ---- conditions and functions ------------------------------------------------------------------------------

/** The conditions of a pool or an entry, which must all pass, by their paths from it. */
export function conditionsOf(e: Engine, holder: Val | undefined): Path[] {
  const key = conditionKey(e), v = isObj(holder) ? holder[key] : undefined;
  if (v === undefined) return [];
  return (['list', 'all'].includes(P.kindOf(v)) ? P.childrenOf(v) : [[] as Path]).map((p) => [key, ...p]);
}
const functionRoot = (e: Engine): M.Root => (isNew(e) ? 'modifier' : 'functions');
export const functionsOf = (e: Engine, holder: Val | undefined): Path[] => {
  const key = functionKey(e);
  return isObj(holder) ? M.functionsOf(holder[key]).map((p) => [key, ...p]) : [];
};
export function addFunction(e: Engine, holder: Obj, fn: Val): Obj {
  const key = functionKey(e);
  return { ...holder, [key]: M.add(e, holder[key], fn, functionRoot(e)) };
}
/** The first function of a type that is applied always, by its path. */
const always = (e: Engine, holder: Val | undefined, type: string) => functionsOf(e, holder).find((p) => { const f = get(holder, p); return M.typeOf(f) === type && isObj(f) && f.condition === undefined && f.conditions === undefined; });
/** The function of a type, which is added when it is not there. */
export function withFunction(e: Engine, holder: Obj, type: string): { holder: Obj; at: Path } {
  const there = always(e, holder, type);
  if (there) return { holder, at: there };
  const next = addFunction(e, holder, M.newFunction(e, type));
  return { holder: next, at: functionsOf(e, next).at(-1)! };
}

/** The least and the most of a number, when it is one or anything between two. */
export function rangeOf(v: Val | undefined): { min: number; max: number } | undefined {
  const n = num(v);
  if (n !== undefined) return { min: n, max: n };
  if (!isObj(v)) return undefined;
  const type = typeof v.type === 'string' ? short(v.type) : 'uniform';
  if (type === 'constant') return rangeOf(v.value);
  const min = num(v.min), max = num(v.max);
  return type === 'uniform' && min !== undefined && max !== undefined ? { min, max } : undefined;
}
export const ofRange = (min: number, max: number): Val => (min === max ? min : { type: written('uniform'), min, max });
/** How many of an item there are: one without set_count; undefined when it is no plain number or range. */
export function countOf(e: Engine, entry: Val | undefined): { min: number; max: number } | undefined {
  const at = always(e, entry, 'set_count');
  if (!at) return functionsOf(e, entry).some((p) => M.typeOf(get(entry, p)) === 'set_count') ? undefined : { min: 1, max: 1 };
  const f = get(entry, at) as Obj;
  return f.add === true ? undefined : rangeOf(f.count);
}
export function withCount(e: Engine, entry: Obj, min: number, max: number): Obj {
  const { holder, at } = withFunction(e, entry, 'set_count');
  return set(holder, [...at, 'count'], ofRange(min, max)) as Obj;
}
export const weightOf = (v: Val | undefined) => (isObj(v) ? num(v.weight) ?? 1 : 1);

/** The components the functions of an entry always give its item. */
export function componentsOf(e: Engine, entry: Val | undefined): Obj {
  let out: Obj = {};
  for (const p of functionsOf(e, entry)) {
    const f = get(entry, p);
    if (!isObj(f) || f.condition !== undefined || f.conditions !== undefined) continue;
    if (M.typeOf(f) === 'set_components' && isObj(f.components)) out = { ...out, ...f.components };
    if (M.typeOf(f) === 'set_name' && f.name !== undefined) out = { ...out, [f.target === 'item_name' ? 'minecraft:item_name' : 'minecraft:custom_name']: f.name };
  }
  return out;
}

// ---- another version ---------------------------------------------------------------------------------------

/** A table, its pools and their entries, also those of tables written out in entries. */
function holders(v: Val | undefined): Obj[] {
  if (!isObj(v)) return [];
  const entry = (x: Val): Obj[] => (isObj(x) ? [x, ...(Array.isArray(x.children) ? x.children.flatMap(entry) : []), ...(typeOf(x) === 'loot_table' ? (Array.isArray(x.value) ? x.value : [x.value]).flatMap(holders) : [])] : []);
  return [v, ...(Array.isArray(v.pools) ? v.pools : []).flatMap((p) => (isObj(p) ? [p, ...(Array.isArray(p.entries) ? p.entries.flatMap(entry) : [])] : []))];
}
export function isWrittenFor(e: Engine, root: Val | undefined): boolean {
  const [cond, fn] = isNew(e) ? ['conditions', 'functions'] : ['condition', 'modifier'];
  return holders(root).every((x) => !(cond in x) && !(fn in x) && (typeOf(x) !== 'tag' || !((isNew(e) ? 'name' : 'items') in x))
    && P.isWrittenFor(e, x[conditionKey(e)]) && M.isWrittenFor(e, x[functionKey(e)], functionRoot(e)));
}
/** Writes the table of another version as this one has it. */
export function rewrite(e: Engine, root: Val): Val {
  const out = clone(root), fresh = isNew(e);
  for (const x of holders(out)) {
    const cond = x.condition ?? x.conditions, fn = x.modifier ?? x.functions;
    for (const k of ['condition', 'conditions', 'modifier', 'functions']) delete x[k];
    if (typeOf(x) === 'tag') {
      if (fresh && typeof x.name === 'string') { x.items = '#' + x.name; delete x.name; }
      if (!fresh && typeof x.items === 'string' && x.items.startsWith('#')) { x.name = x.items.slice(1); delete x.items; }
    }
    if (cond !== undefined && !(Array.isArray(cond) && !cond.length)) {
      const terms = Array.isArray(cond) ? cond : [cond];
      x[conditionKey(e)] = fresh ? P.rewrite(e, terms.length === 1 ? terms[0] : terms) : terms.map((c) => P.rewrite(e, c));
    }
    if (fn !== undefined && !(Array.isArray(fn) && !fn.length)) {
      // A sequence with a condition stays one.
      const whole = isObj(fn) && (fn.condition !== undefined || fn.conditions !== undefined);
      const each = Array.isArray(fn) ? fn : whole ? [fn] : M.functionsOf(fn).map((p) => get(fn, p) as Val);
      const items = each.map((f) => M.rewrite(e, f, 'modifier'));
      x[functionKey(e)] = fresh ? M.build(e, items, 'modifier') : items;
    }
  }
  return out;
}
