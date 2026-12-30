/**
 * An item modifier as the functions it applies one after another, and how they change. Nothing of the page or VS Code here.
 * One function is written alone, several as a `sequence`. Since 26.3, functions are told by `type` (before: `function`)
 * and may be IDs of other modifiers, and the modifier of a file is no list.
 */
import { short, written } from '../item/core/data.ts';
import type { Engine, Ref } from '../item/core/engine.ts';
import { clone, get, isObj, set, type Obj, type Path, type Val } from '../item/core/value.ts';
import { rewrite as rewriteCondition } from '../predicate/core.ts';

/** Where the modifier is: a file, a modifier in another one (which may be an ID), or a list of functions in one. */
export type Root = 'file' | 'modifier' | 'functions';

export const MODIFIER = '::java::data::item_modifier::ItemModifier';
const FUNCTION = '::java::data::loot::function::LootFunction';
const ref = (p: string): Ref => ({ n: { k: 'ref', p }, e: {} });
export const functionRef = () => ref(FUNCTION);
export const isNew = (e: Engine) => e.data.atLeast('26.3');
export const typeKey = (e: Engine) => (isNew(e) ? 'type' : 'function');
export function rootRef(e: Engine, root: Root): Ref {
  if (root === 'file') return ref('::java::data::item_modifier::ItemModifierRoot');
  if (root === 'modifier' || isNew(e)) return ref(MODIFIER);
  return { n: { k: 'list', i: { k: 'ref', p: FUNCTION } }, e: {} };
}

/** What a function is, without minecraft:; also when it is written as another version has it. */
export function typeOf(v: Val | undefined): string | undefined {
  if (!isObj(v)) return undefined;
  const t = v.function ?? v.type;
  return typeof t === 'string' ? short(t) : undefined;
}
const isSequence = (v: Val | undefined): v is Obj => typeOf(v) === 'sequence';

/** The functions of a modifier, by their paths. */
export function functionsOf(root: Val | undefined): Path[] {
  if (root === undefined || root === null) return [];
  if (Array.isArray(root)) return root.map((_, i) => [i]);
  if (!isSequence(root)) return [[]];
  const f = root.functions;
  return f === undefined ? [] : Array.isArray(f) ? f.map((_, i) => ['functions', i]) : [['functions']];
}
/** What the sequence around all of them has beside them: its condition. */
const around = (root: Val | undefined): Obj => (isSequence(root) ? Object.fromEntries(Object.entries(root).filter(([k]) => !['type', 'function', 'functions'].includes(k))) : {});

/** A modifier of these functions: one alone, several (or none) in a sequence, which keeps what it had beside them. */
export function build(e: Engine, items: Val[], root: Root, old?: Val): Val {
  if (root === 'functions') return items;
  const kept = around(old);
  // The modifier of a file is a function, not the ID of another modifier.
  if (items.length === 1 && !Object.keys(kept).length && !(root === 'file' && typeof items[0] === 'string')) return items[0];
  return isSequence(old) ? { ...old, functions: items } : { [typeKey(e)]: written('sequence'), functions: items };
}

const itemsOf = (root: Val | undefined) => functionsOf(root).map((p) => clone(get(root, p)) as Val);
/** Puts a function in; at the end when no place is given. */
export function add(e: Engine, old: Val | undefined, fn: Val, root: Root, at?: number): Val {
  const items = itemsOf(old);
  items.splice(at ?? items.length, 0, fn);
  return build(e, items, root, old);
}
export function remove(e: Engine, old: Val, index: number, root: Root): Val {
  return build(e, itemsOf(old).filter((_, i) => i !== index), root, old);
}
export function move(e: Engine, old: Val, from: number, to: number, root: Root): Val {
  const items = itemsOf(old);
  if (from === to || !items[from] || to < 0 || to >= items.length) return old;
  const [x] = items.splice(from, 1);
  items.splice(to, 0, x);
  return build(e, items, root, old);
}

// ---- new functions ----------------------------------------------------------------------------------------

/** Better starts than the least there can be. */
const STARTS: Record<string, Obj> = {
  apply_bonus: { enchantment: 'minecraft:fortune' },
  enchant_with_levels: { levels: 30 },
  enchanted_count_increase: { count: 1, enchantment: 'minecraft:looting' },
  looting_enchant: { count: 1 },
  limit_count: { limit: { max: 64 } },
  set_count: { count: 1 },
  set_damage: { damage: 1 },
  set_random_dyes: { number_of_dyes: 1 },
};
/** The modifiers inside of a function: none yet. */
const INNER = new Set(['modifier', 'functions']);

/** The types of functions the version has. */
export const functionTypes = (e: Engine): string[] =>
  Object.entries(e.data.raw.schema.disp['minecraft:loot_function'] ?? {}).filter(([k, ds]) => !k.startsWith('%') && ds.some((d) => e.data.active(d))).map(([k]) => k);

export function newFunction(e: Engine, type: string): Obj {
  let out: Obj = { [typeKey(e)]: written(type) };
  const fields = () => { const r = e.resolve(functionRef(), out); return r.kind === 'struct' ? r.fields : []; };
  for (const [key, value] of Object.entries(STARTS[type] ?? {})) {
    const f = fields().find((x) => x.key === key);
    if (f && !e.validate(f.type, value).some((i) => i.severity === 'error')) out = { ...out, [key]: clone(value) };
  }
  // One field may ask for others.
  for (let pass = 0; pass < 4; pass++) {
    const todo = fields().filter((f) => !f.optional && !(f.key in out));
    if (!todo.length) break;
    for (const f of todo) out = { ...out, [f.key]: INNER.has(f.key) ? (f.key === 'functions' ? [] : build(e, [], 'modifier')) : e.generate(f.type) };
  }
  return out;
}

// ---- another version --------------------------------------------------------------------------------------

/** The modifiers in a function. */
const NESTED = ['functions', 'modifier', 'on_pass', 'on_fail'];
const every = (v: Val | undefined, test: (f: Obj) => boolean): boolean => {
  if (Array.isArray(v)) return v.every((x) => every(x, test));
  if (!isObj(v)) return true;
  return test(v) && NESTED.every((k) => every(v[k], test));
};
/** Whether it is written as the version has it: `type` or `function`, `condition` or `conditions`, lists, IDs. */
export function isWrittenFor(e: Engine, v: Val | undefined, root: Root): boolean {
  if (root === 'file' && Array.isArray(v) && isNew(e)) return false;
  return every(v, (f) => (isNew(e) ? !('function' in f) && !('conditions' in f) : 'function' in f || !('type' in f)) && (isNew(e) || !('condition' in f)));
}

/** Writes the functions of another version as this one has them. What is in their other fields stays. */
export function rewrite(e: Engine, v: Val, root: Root): Val {
  const fresh = isNew(e);
  const inner = (x: Val): Val => {
    if (Array.isArray(x)) return x.map(inner);
    if (typeof x === 'string') return fresh || x.startsWith('#') ? x : { function: written('reference'), name: x };
    if (!isObj(x)) return x;
    const type = typeOf(x);
    if (type === undefined) return x;
    const { function: f, type: t, conditions, condition, ...rest } = x;
    const out: Obj = { [typeKey(e)]: f ?? t, ...rest };
    for (const k of NESTED) if (out[k] !== undefined) out[k] = inner(out[k]);
    if (type === 'filtered' && e.data.atLeast('1.21.11') && out.modifier !== undefined) { out.on_pass ??= out.modifier; delete out.modifier; }
    const given = conditions ?? condition;
    if (given !== undefined) {
      const list = Array.isArray(given) ? given : [given];
      if (!fresh) out.conditions = list.map((c) => rewriteCondition(e, c));
      // All of a list have to pass; an empty one asks for nothing.
      else if (list.length) out.condition = rewriteCondition(e, list.length === 1 ? list[0] : list);
    }
    if (type === 'reference' && fresh && typeof out.name === 'string') {
      return out.condition === undefined ? out.name : { [typeKey(e)]: written('sequence'), functions: out.name, condition: out.condition };
    }
    return out;
  };
  const next = inner(v);
  return root === 'file' && (Array.isArray(next) ? fresh : typeof next === 'string') ? build(e, Array.isArray(next) ? next : [next], root) : next;
}

/** Sets a value at a path of the modifier. */
export const change = (root: Val | undefined, path: Path, value: Val | undefined): Val => set(root as Val, path, value) as Val;
