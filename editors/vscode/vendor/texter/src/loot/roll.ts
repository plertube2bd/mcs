/**
 * Rolls a loot table as the game does (LootPool and its entries, checked against 26.4): the conditions of a pool, its
 * rolls, the entries whose conditions pass, and one of them by `weight + quality × luck`. What only a running game
 * knows, such as who killed the mob, is told by `World.passes`.
 */
import { full, short } from '../item/core/data.ts';
import { isObj, num, type Path, type Val } from '../item/core/value.ts';
import { typeOf as functionType } from '../modifier/core.ts';
import { typeOf as conditionType } from '../predicate/core.ts';
import { isComposite, typeOf } from './core.ts';

export interface World {
  luck: number;
  /** The level of whichever enchantment is asked for, such as Looting. */
  level: number;
  /** Whether a condition only the game can test passes. */
  passes(key: string): boolean;
  /** Other tables by their IDs, and the items of tags. */
  tables: Record<string, Val | null | undefined>;
  tags: Record<string, string[] | undefined>;
  random(): number;
  /** Whether something with a chance happens; by `random` when it is not said. */
  decide?(chance: number): boolean;
}
/** `id` of an item; that of anything else starts with %: `%dynamic`, `%slots`, `%tag …`, `%table …`. */
export interface Drop { id: string; count: number }

const array = (v: Val | undefined): Val[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const between = (w: World, min: number, max: number) => (max <= min ? min : min + Math.floor(w.random() * (max - min + 1)));

// ---- numbers -----------------------------------------------------------------------------------------------

/** What a number only the game knows counts as: a score, a storage, the provider of another file. */
const UNKNOWN = 1;
export function numberOf(v: Val | undefined, w: World, int: boolean): number {
  const n = num(v);
  if (n !== undefined) return int ? Math.round(n) : n;
  if (!isObj(v)) return UNKNOWN;
  const of = (x: Val | undefined) => numberOf(x, w, int), all = () => array((v.inputs ?? v.summands) as Val).map(of);
  switch (typeof v.type === 'string' ? short(v.type) : 'uniform') {
    case 'constant': return of(v.value);
    case 'uniform': { const min = of(v.min), max = of(v.max); return int ? between(w, min, max) : min + w.random() * Math.max(0, max - min); }
    case 'binomial': { let hits = 0; const p = numberOf(v.p, w, false); for (let i = Math.min(10_000, numberOf(v.n, w, true)); i > 0; i--) if (w.random() < p) hits++; return hits; }
    case 'sum': case 'add': return all().reduce((a, b) => a + b, 0);
    case 'mul': return all().reduce((a, b) => a * b, 1);
    case 'min': return Math.min(...all());
    case 'max': return Math.max(...all());
    case 'avg': { const x = all(), avg = x.reduce((a, b) => a + b, 0) / (x.length || 1); return int ? Math.trunc(avg) : avg; }
    case 'sub': return of(v.left) - of(v.right);
    case 'div': { const x = of(v.left) / (of(v.right) || 1); return int ? Math.trunc(x) : x; }
    case 'floor_div': return Math.floor(of(v.left) / (of(v.right) || 1));
    case 'mod': return of(v.left) % (of(v.right) || 1);
    case 'floor_mod': { const b = of(v.right) || 1; return ((of(v.left) % b) + b) % b; }
    case 'pow': return Math.pow(of(v.base), of(v.exponent));
    case 'abs': return Math.abs(of(v.input));
    case 'negate': return -of(v.input);
    case 'sqrt': return Math.sqrt(of(v.input));
    case 'floor': return Math.floor(of(v.input));
    case 'ceil': return Math.ceil(of(v.input));
    case 'round': return Math.round(of(v.input));
    case 'truncate': return Math.trunc(of(v.input));
    case 'from_float': return Math.trunc(numberOf(v.input, w, false));
    case 'from_int': return numberOf(v.input, w, true);
    case 'enchantment_level': return levelValue(v.amount, w.level);
    case 'conditional': return passes(v.condition, w) ? of(v.on_true) : v.on_false === undefined ? 0 : of(v.on_false);
    default: return v.fallback === undefined ? UNKNOWN : of(v.fallback);
  }
}
function levelValue(v: Val | undefined, level: number): number {
  const n = num(v);
  if (n !== undefined) return n;
  if (!isObj(v)) return 0;
  const of = (x: Val | undefined) => levelValue(x, level);
  switch (short(String(v.type ?? ''))) {
    case 'linear': return of(v.base) + of(v.per_level_above_first) * Math.max(0, level - 1);
    case 'clamped': return Math.min(of(v.max), Math.max(of(v.min), of(v.value)));
    case 'fraction': return of(v.denominator) ? of(v.numerator) / of(v.denominator) : 0;
    case 'exponent': return Math.pow(of(v.base), of(v.power));
    case 'levels_squared': return level * level + of(v.added);
    case 'lookup': { const list = array(v.values); return of(level >= 1 && level <= list.length ? list[level - 1] : v.fallback); }
    default: return 0;
  }
}

// ---- conditions --------------------------------------------------------------------------------------------

const GROUPS = new Set(['all_of', 'any_of', 'alternative', 'inverted']);
const COUNTED = new Set(['random_chance', 'random_chance_with_looting', 'random_chance_with_enchanted_bonus', 'table_bonus']);
const keys = new WeakMap<object, string>();
/** Tells a condition from others that ask for something else. */
export function keyOf(v: Val): string {
  if (typeof v !== 'object' || v === null) return String(v);
  let k = keys.get(v);
  if (!k) keys.set(v, (k = JSON.stringify(v)));
  return k;
}
/** All conditions of a list pass; so does no condition. */
export function passes(v: Val | undefined, w: World): boolean {
  if (v === undefined || v === null) return true;
  if (Array.isArray(v)) return v.every((x) => passes(x, w));
  if (!isObj(v)) return w.passes(keyOf(v));
  const chance = (p: number) => (w.decide ? w.decide(p) : w.random() < p);
  switch (conditionType(v)) {
    case 'all_of': return array(v.terms).every((x) => passes(x, w));
    case 'any_of': case 'alternative': return array(v.terms).some((x) => passes(x, w));
    case 'inverted': return !passes(v.term, w);
    case 'random_chance': return chance(numberOf(v.chance, w, false));
    case 'random_chance_with_looting': return chance((num(v.chance) ?? 0) + w.level * (num(v.looting_multiplier) ?? 0));
    case 'random_chance_with_enchanted_bonus': return chance(w.level > 0 ? levelValue(v.enchanted_chance, w.level) : num(v.unenchanted_chance) ?? 0);
    case 'table_bonus': { const list = array(v.chances); return chance(num(list[Math.min(w.level, list.length - 1)]) ?? 0); }
    default: return w.passes(keyOf(v));
  }
}

// ---- functions --------------------------------------------------------------------------------------------

const clamp = (n: number, v: Val | undefined, w: World) => {
  if (isObj(v) && v.type === undefined) return Math.min(v.max === undefined ? Infinity : numberOf(v.max, w, true), Math.max(v.min === undefined ? -Infinity : numberOf(v.min, w, true), n));
  return v === undefined ? n : numberOf(v, w, true);
};
/** What the functions make of the count and the item; how an item looks does not matter here. */
function decorate(drop: Drop, functions: Val | undefined, w: World): Drop {
  let { id, count } = drop;
  for (const f of array(functions)) {
    if (!isObj(f) || !passes(f.condition ?? f.conditions, w)) continue;
    const enchanted = () => { if (w.level) { count += Math.round(w.level * numberOf(f.count, w, false)); const limit = num(f.limit); if (limit) count = Math.min(count, limit); } };
    switch (functionType(f)) {
      case 'set_count': count = (f.add === true ? count : 0) + numberOf(f.count, w, true); break;
      case 'limit_count': count = clamp(count, f.limit, w); break;
      case 'looting_enchant': case 'enchanted_count_increase': enchanted(); break;
      case 'set_item': if (typeof f.item === 'string') id = full(f.item); break;
      case 'discard': count = 0; break;
      case 'sequence': ({ id, count } = decorate({ id, count }, f.functions, w)); break;
      // Whether an item is one of those is not known here.
      case 'filtered': ({ id, count } = decorate({ id, count }, f.on_pass ?? f.modifier, w)); break;
      case 'apply_bonus': {
        const p = isObj(f.parameters) ? f.parameters : {};
        const formula = short(String(f.formula ?? ''));
        if (formula === 'ore_drops' && w.level > 0) count *= Math.max(0, between(w, 0, w.level + 1) - 1) + 1;
        if (formula === 'uniform_bonus_count') count += between(w, 0, (num(p.bonusMultiplier) ?? 0) * w.level);
        if (formula === 'binomial_with_bonus_count') for (let i = w.level + (num(p.extra) ?? 0); i > 0; i--) if (w.random() < (num(p.probability) ?? 0)) count++;
      }
    }
  }
  return { id, count };
}

// ---- entries ---------------------------------------------------------------------------------------------

/** One the pool can draw. `path`: from the table, of the entry it comes from. */
export interface Candidate { path: Path; weight: number; drops(w: World, out: (d: Drop) => void, open: string[]): void }

const tablesOf = (v: Val | undefined) => array(v).filter((x) => typeof x === 'string' || isObj(x));
const nameOf = (id: string) => full(id.replace(/^#/, ''));

/** Puts in what can be drawn; false when the conditions do not let it. */
function expand(entry: Val, path: Path, w: World, out: Candidate[]): boolean {
  if (!isObj(entry) || !passes(entry.condition ?? entry.conditions, w)) return false;
  const type = typeOf(entry);
  if (isComposite(entry)) {
    const children = array(entry.children), one = (x: Val, i: number) => expand(x, [...path, 'children', i], w, out);
    if (type === 'alternatives') return children.some(one);
    if (type === 'sequence') return children.every(one);
    // A group of one says what that one does.
    if (children.length === 1) return one(children[0], 0);
    children.forEach(one);
    return true;
  }
  const weight = Math.max(0, Math.floor((num(entry.weight) ?? 1) + (num(entry.quality) ?? 0) * w.luck));
  const functions = entry.modifier ?? entry.functions;
  const add = (each: Drop[], tables: Val[] = []) => out.push({ path, weight, drops(world, to, open) {
    const done = (d: Drop) => to(decorate(d, functions, world));
    for (const d of each) done({ ...d });
    for (const t of tables) table(t, world, done, open);
  } });
  const item = (id: string): Drop => ({ id, count: 1 });
  switch (type) {
    case 'item': add([item(full(String(entry.name ?? 'air')))]); break;
    case 'tag': {
      const ids = array(entry.items ?? (typeof entry.name === 'string' ? '#' + entry.name.replace(/^#/, '') : [])).filter((x): x is string => typeof x === 'string')
        .flatMap((x) => { if (!x.startsWith('#')) return [full(x)]; const own = w.tags[nameOf(x)]; return own?.length ? own : ['%tag ' + nameOf(x)]; });
      if (entry.expand === true) for (const id of ids) add([item(id)]); else add(ids.map(item));
      break;
    }
    case 'loot_table': {
      const all = tablesOf((entry.value ?? entry.name) as Val);
      if (entry.expand === true) for (const t of all) add([], [t]); else add([], all);
      break;
    }
    case 'dynamic': add([item('%dynamic')]); break;
    case 'slots': add([item('%slots')]); break;
    default: add([]);
  }
  return true;
}
/** What a pool can draw now. */
export function candidates(pool: Val, path: Path, w: World): Candidate[] {
  const out: Candidate[] = [];
  if (isObj(pool)) array(pool.entries).forEach((x, i) => expand(x, [...path, 'entries', i], w, out));
  return out.filter((c) => c.weight > 0);
}
function pick(all: Candidate[], w: World): Candidate | undefined {
  if (all.length < 2) return all[0];
  let at = Math.floor(w.random() * all.reduce((n, c) => n + c.weight, 0));
  return all.find((c) => (at -= c.weight) < 0);
}

/** At most this many draws of a pool: numbers of a table being written may be anything. */
const MOST = 10_000;
/** Everything a table gives once. `open`: the tables it is in, which it cannot be drawn from again. */
export function table(v: Val, w: World, out: (d: Drop) => void, open: string[] = []) {
  if (typeof v === 'string') {
    const id = nameOf(v), found = w.tables[id];
    if (open.includes(id)) return;
    if (!found) { out({ id: '%table ' + v, count: 1 }); return; }
    table(found, w, out, [...open, id]);
    return;
  }
  if (!isObj(v) || open.length > 50) return;
  const whole = (d: Drop) => { const x = decorate(d, v.modifier ?? v.functions, w); if (x.count > 0 && short(x.id) !== 'air') out(x); };
  array(v.pools).forEach((pool, i) => {
    if (!isObj(pool) || !passes(pool.condition ?? pool.conditions, w)) return;
    const rolls = Math.min(MOST, numberOf(pool.rolls, w, true) + (pool.bonus_rolls === undefined ? 0 : Math.floor(numberOf(pool.bonus_rolls, w, false) * w.luck)));
    for (let r = 0; r < rolls; r++) pick(candidates(pool, ['pools', i], w), w)?.drops(w, (d) => whole(decorate(d, pool.modifier ?? pool.functions, w)), open);
  });
}

/** At most this many ways the conditions with a chance can turn out are gone through. */
const WAYS = 1024;
/** How likely each entry of a pool is at one roll, by its path as JSON: worked out over the ways its conditions with a chance can turn out. */
export function chances(pool: Val, path: Path, w: World): Map<string, number> {
  const out = new Map<string, number>(), todo: { passed: boolean[]; odds: number }[] = [{ passed: [], odds: 1 }];
  for (let way = todo.pop(), n = 0; way; way = todo.pop(), n++) {
    const passed = [...way.passed];
    let { odds } = way, at = 0;
    const all = candidates(pool, path, { ...w, random: () => 0.5, decide(p) {
      if (at === passed.length) {
        const sure = p <= 0 || p >= 1 || n + todo.length >= WAYS;
        if (!sure) todo.push({ passed: [...passed, false], odds: odds * (1 - p) });
        passed.push(p > 0);
        if (!sure) odds *= p;
      }
      return passed[at++];
    } });
    const total = all.reduce((sum, c) => sum + c.weight, 0);
    for (const c of all) { const key = JSON.stringify(c.path); out.set(key, (out.get(key) ?? 0) + (odds * c.weight) / total); }
  }
  return out;
}

export interface Result { runs: number; /** Those that gave nothing. */ empty: number; items: { id: string; count: number; runs: number }[] }
/** Rolls the table many times; fewer when it takes longer than `time` milliseconds. */
export function simulate(root: Val, w: World, runs: number, time = 4000): Result {
  const items = new Map<string, { id: string; count: number; runs: number; last: number }>(), end = Date.now() + time;
  let done = 0, empty = 0;
  while (done < runs) {
    let any = false;
    table(root, w, (d) => {
      any = true;
      let x = items.get(d.id);
      if (!x) items.set(d.id, (x = { id: d.id, count: 0, runs: 0, last: -1 }));
      x.count += d.count;
      if (x.last !== done) { x.last = done; x.runs++; }
    });
    if (!any) empty++;
    if (++done % 64 === 0 && Date.now() > end) break;
  }
  return { runs: done, empty, items: [...items.values()].map(({ id, count, runs: n }) => ({ id, count, runs: n })).sort((a, b) => b.runs - a.runs || b.count - a.count || (a.id < b.id ? -1 : 1)) };
}

// ---- what a table asks for ------------------------------------------------------------------------------

export interface Needs { tables: string[]; tags: string[]; /** Conditions only the game can test, by their keys. */ unknown: Map<string, Val>; /** Whether the level of an enchantment, or luck, changes anything. */ level: boolean; luck: boolean }
/** Goes through a table and the tables it names. */
export function needsOf(root: Val | undefined, tables: World['tables']): Needs {
  const seen = new Set<string>(), tags = new Set<string>(), unknown = new Map<string, Val>();
  let level = false, luck = false;
  const condition = (v: Val | undefined) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) { v.forEach(condition); return; }
    const type = conditionType(v);
    if (isObj(v) && type && GROUPS.has(type)) { condition(v.terms); condition(v.term); }
    else if (type && COUNTED.has(type)) level ||= type !== 'random_chance' || JSON.stringify(v).includes('enchantment_level');
    else unknown.set(keyOf(v), v);
  };
  const functions = (v: Val | undefined) => {
    for (const f of array(v)) if (isObj(f)) {
      condition(f.condition ?? f.conditions);
      if (['looting_enchant', 'enchanted_count_increase', 'apply_bonus'].includes(functionType(f) ?? '')) level = true;
      functions(f.functions); functions(f.on_pass ?? f.modifier);
    }
  };
  const entry = (x: Val) => {
    if (!isObj(x)) return;
    condition(x.condition ?? x.conditions); functions(x.modifier ?? x.functions);
    if (num(x.quality)) luck = true;
    array(x.children).forEach(entry);
    if (typeOf(x) === 'tag') for (const t of array(x.items ?? (typeof x.name === 'string' ? '#' + x.name.replace(/^#/, '') : []))) if (typeof t === 'string' && t.startsWith('#')) tags.add(nameOf(t));
    if (typeOf(x) === 'loot_table') tablesOf((x.value ?? x.name) as Val).forEach(one);
  };
  const one = (v: Val | undefined | null) => {
    if (typeof v === 'string') { const id = nameOf(v); if (!seen.has(id)) { seen.add(id); one(tables[id]); } return; }
    if (!isObj(v)) return;
    functions(v.modifier ?? v.functions);
    for (const pool of array(v.pools)) if (isObj(pool)) { condition(pool.condition ?? pool.conditions); functions(pool.modifier ?? pool.functions); if (pool.bonus_rolls !== undefined && num(pool.bonus_rolls) !== 0) luck = true; array(pool.entries).forEach(entry); }
  };
  one(root);
  return { tables: [...seen], tags: [...tags], unknown, level, luck };
}
