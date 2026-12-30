/**
 * Forms made from the definitions of the game.
 * data/mcdoc.json is SpyglassMC/vanilla-mcdoc compiled by tools/build-schema.mjs (see data/NOTICE.md): type definitions
 * (`defs`) and dispatchers (`disp`) of everything an advancement can hold. This turns them into the schemas of shared/schema.ts.
 */
import { L, raw, type Text } from './texts.ts';
import type { Json } from './model.ts';
import { defaultOf, inVersion, type Choice, type F, type Part, type S } from './schema.ts';
import data from '../../../data/advancement/schema.json';

export interface MNode {
  k: string; s?: string; u?: string; at?: Record<string, any>; m?: MNode[]; f?: MField[]; i?: MNode;
  v?: any; t?: any; r?: any; p?: string; a?: MNode[]; n?: string; len?: [number | null, number | null, number];
  ix?: { st?: string; dy?: string[] }[];
}
export interface MField { key?: string; dyn?: MNode; spread?: MNode; t?: MNode; o?: 1; d?: string; s?: string; u?: string }
export interface Def { t: MNode; ps?: string[]; d?: string }
export interface Dispatch { t: MNode; s?: string; u?: string; d?: string }

export const defs = (data as unknown as { defs: Record<string, Def> }).defs;
export const disp = (data as unknown as { disp: Record<string, Record<string, Dispatch[]>> }).disp;

export type Params = Map<string, MNode>;
/** What a part is for: which kind of loot condition a new one should be. */
interface Context { prefer?: string; /** One or a list may be given: start with the list (terms of all_of, any_of). */ preferList?: boolean }

const short = (id: string) => id.replace(/^minecraft:/, '');
const doc = (d?: string): Text | undefined => (d ? raw(d) : undefined);
const json: S = { k: 'json' };
const isObj = (v: Json | undefined) => typeof v === 'object' && v !== null && !Array.isArray(v);
const active = (version: string, x: { s?: string; u?: string }) => inVersion(version, { since: x.s, until: x.u });

/** The registry an `id` attribute names, as data/registries.json calls it. */
function registryOf(at?: Record<string, any>): string | undefined {
  // Names the project uses (scoreboard objectives, teams, …), listed under %attribute.
  const name = ['objective', 'team', 'tag', 'score_holder', 'nbt_path', 'translation_key', 'item_slots', 'entity'].find(a => at?.[a] !== undefined);
  if (name) return '%' + name;
  const id = at?.id;
  if (typeof id === 'string') return id;
  if (id && typeof id === 'object' && typeof id.registry === 'string') return id.registry;
  return undefined;
}

/** The entry of a dispatcher for a version. */
/** Whether an ID can be a tag: with # before it, or also without. */
const tagsOf = (at?: Record<string, any>): 'marked' | 'bare' | undefined => { const t = at?.id?.tags; return !t ? undefined : t === 'implicit' ? 'bare' : 'marked'; };
export function dispatchFor(registry: string, key: string, version: string): Dispatch | undefined {
  return disp[registry]?.[short(key)]?.find(d => active(version, d));
}
/** The keys of a dispatcher in a version, as IDs. */
export function dispatchKeys(registry: string, version: string): string[] {
  return Object.entries(disp[registry] ?? {}).filter(([k, ds]) => !k.startsWith('%') && ds.some(d => active(version, d))).map(([k]) => (k.includes(':') ? k : 'minecraft:' + k)).sort();
}

const MIN_MAX = '::java::data::util::MinMaxBounds';
/** One condition, an ID, or a list of them (terms of all_of and any_of). */
const LIST_REF = '::java::data::predicate::PredicateListRef';
const PARTS: Record<string, Part> = {
  '::java::data::advancement::predicate::ItemPredicate': 'item',
  '::java::world::component::DataComponentPredicate': 'components',
  '::java::world::component::DataComponentExactPredicate': 'exact',
};
/** Types whose new value should be a certain loot condition. */
const PREFER: Record<string, string> = {
  '::java::data::advancement::trigger::AdvancementEntityPredicate': 'minecraft:entity_properties',
  '::java::data::advancement::trigger::AdvancementLocationPredicate': 'minecraft:location_check',
};

/** A type of mcdoc as a schema; `depth` keeps recursive types (text components) from going on forever. */
export function toSchema(node: MNode | undefined, params: Params = new Map(), depth = 0, ctx: Context = {}): S {
  if (!node || depth > 60) return json;
  switch (node.k) {
    case 'ref': {
      if (node.p === MIN_MAX) {
        const arg = node.a?.[0];
        return { k: 'range', int: arg?.k === 'num' && arg.t !== 'float' && arg.t !== 'double' };
      }
      const def = node.p ? defs[node.p] : undefined;
      if (!def) return json;
      const next: Params = new Map(params);
      def.ps?.forEach((name, i) => { const arg = node.a?.[i]; if (arg) next.set(name, arg); });
      const inner: Context = node.p && PREFER[node.p] ? { prefer: PREFER[node.p] } : { prefer: ctx.prefer, preferList: node.p === LIST_REF || undefined };
      // Made when drawn: types refer to themselves.
      return { k: 'lazy', get: () => toSchema(def.t, next, depth + 1, inner), part: PARTS[node.p ?? ''] };
    }
    case 'param': {
      const arg = node.n ? params.get(node.n) : undefined;
      return arg ? toSchema(arg, params, depth + 1, ctx) : json;
    }
    case 'struct': return { k: 'lazy', get: version => structOf(node, params, depth, ctx, version) };
    case 'union': return { k: 'lazy', get: version => unionOf(node, params, depth, ctx, version) };
    case 'str': return { k: 'string', registry: registryOf(node.at), tags: tagsOf(node.at) };
    case 'num': return node.t === 'float' || node.t === 'double' ? { k: 'float' } : { k: 'int', min: Array.isArray(node.r) && typeof node.r[0] === 'number' ? node.r[0] : undefined };
    case 'bool': return { k: 'bool' };
    case 'enum': return { k: 'enum', values: (node.v ?? []).map((x: { v: string | number; d?: string }) => ({ value: x.v, doc: x.d })) };
    case 'lit': return { k: 'enum', values: [{ value: node.v }] };
    case 'list': {
      const min = typeof node.len?.[0] === 'number' && node.len[0] > 0 ? node.len[0] : undefined;
      // terms of all_of and any_of start with one condition.
      return { k: 'list', of: toSchema(node.i, params, depth + 1, { prefer: ctx.prefer }), min: ctx.preferList ? Math.max(min ?? 0, 1) : min };
    }
    case 'arr': return { k: 'list', of: node.t === 'float' || node.t === 'double' ? { k: 'float' } : { k: 'int' } };
    case 'disp': {
      // A dispatcher with a fixed key, such as minecraft:loot_condition[entity_properties].
      const key = node.ix?.length === 1 ? node.ix[0].st : undefined;
      if (key && !key.startsWith('%') && typeof node.r === 'string') {
        const r = node.r;
        return { k: 'lazy', get: version => { const d = dispatchFor(r, key, version); return d ? toSchema(d.t, new Map(), depth + 1, ctx) : json; } };
      }
      return json;
    }
    default: return json;
  }
}

/** The fields of a struct in a version, with spread structs in place. Returns also a dispatch by one of its fields, if any. */
function fieldsOf(node: MNode, params: Params, depth: number, ctx: Context, version: string): { fields: F[]; by?: { key: string; registry: string }; dyn?: MField } {
  const fields: F[] = [];
  let by: { key: string; registry: string } | undefined;
  let dyn: MField | undefined;
  for (const f of node.f ?? []) {
    if (!active(version, f)) continue;
    if (f.key !== undefined) {
      fields.push({ key: f.key, s: toSchema(f.t, params, depth + 1, ctx), doc: doc(f.d), required: !f.o });
    } else if (f.spread) {
      const sp = f.spread;
      // `...minecraft:loot_condition[[type]]`: the other fields depend on the value of a field.
      if (sp.k === 'disp' && sp.ix?.length === 1 && sp.ix[0].dy?.length === 1 && typeof sp.r === 'string') {
        by = { key: sp.ix[0].dy[0], registry: sp.r };
        continue;
      }
      const r = resolveNode(sp, params);
      if (r?.node.k === 'struct') {
        const inner = fieldsOf(r.node, r.params, depth + 1, ctx, version);
        fields.push(...inner.fields);
        by ??= inner.by;
        dyn ??= inner.dyn;
      } else if (r?.node.k === 'disp') {
        const s = toSchema(r.node, r.params, depth + 1, ctx);
        const rs = s.k === 'lazy' ? s.get(version) : s;
        if (rs.k === 'struct') fields.push(...rs.fields);
      }
    } else if (f.dyn) dyn = f;
  }
  return { fields, by, dyn };
}

function structOf(node: MNode, params: Params, depth: number, ctx: Context, version: string): S {
  const { fields, by, dyn } = fieldsOf(node, params, depth, ctx, version);
  if (by) {
    // A struct told apart by one of its fields: one case per key of the dispatcher.
    const common = fields.filter(x => x.key !== by.key);
    const cases = dispatchKeys(by.registry, version).map(id => {
      const d = dispatchFor(by.registry, id, version)!;
      const target = resolveNode(d.t, new Map());
      const own = target?.node.k === 'struct' ? fieldsOf(target.node, target.params, depth + 1, ctx, version).fields : [];
      return { id, fields: [...common, ...own] };
    });
    return { k: 'dispatch', key: by.key, registry: by.registry, cases, prefer: ctx.prefer };
  }
  // Only keys of a kind, such as the levels of enchantments: a map.
  if (!fields.length && dyn) {
    const t = dyn.t;
    // `[id]: minecraft:entity_sub_predicate[[%key]]`: the value depends on the key.
    const r = keyDispatcher(t, version);
    if (r === 'minecraft:data_component') {
      // About a hundred components: the usual ones as chips, all of them by name.
      return {
        k: 'map', keyRegistry: 'data_component_type', chips: COMMON_COMPONENTS, keyLabel: L('advancement.component'), value: json,
        valueFor: componentSchema, docOf: componentDoc,
      };
    }
    if (r) {
      const keys = dispatchKeys(r, version);
      // A dispatcher the game does not fill (mcdoc:custom_data): any keys, with values of any kind.
      if (!keys.length) return { k: 'map', keyLabel: L('advancement.key'), value: { k: 'free' } };
      return {
        k: 'map', keyOptions: keys, chips: keys, keyLabel: L('advancement.kind'), value: json,
        valueFor: (key, v) => { const d = dispatchFor(r, key, v); return d ? toSchema(d.t, new Map(), depth + 1, ctx) : json; },
        docOf: key => dispatchFor(r, key, version)?.d,
      };
    }
    const value: S = toSchema(t, params, depth + 1, ctx);
    const map: S = { k: 'map', keyLabel: L('advancement.key'), value };
    const registry = registryOf(dyn.dyn?.at);
    if (registry && map.k === 'map') map.keyRegistry = registry;
    // Keys from an enum (such as equipment slots) are chips.
    const keyNode = dyn.dyn ? resolveNode(dyn.dyn, params)?.node : undefined;
    if (keyNode?.k === 'enum' && map.k === 'map') {
      const values = (keyNode.v ?? []).filter((x: { s?: string; u?: string }) => active(version, x)).map((x: { v: string }) => String(x.v));
      map.keyOptions = values;
      map.chips = values;
    }
    return map;
  }
  return { k: 'struct', fields };
}

/** The dispatcher of `[[%key]]` in a value type (or in the first member of a union that has one). */
function keyDispatcher(t: MNode | undefined, version: string): string | undefined {
  if (!t) return undefined;
  if (t.k === 'disp' && t.ix?.length === 1 && t.ix[0].dy?.[0] === '%key' && typeof t.r === 'string') return t.r;
  if (t.k === 'union') for (const m of t.m ?? []) if (active(version, m)) { const r = keyDispatcher(m, version); if (r) return r; }
  return undefined;
}

export function resolveNode(node: MNode, params: Params): { node: MNode; params: Params } | undefined {
  let n: MNode | undefined = node, p = params;
  for (let i = 0; i < 20 && n; i++) {
    if (n.k === 'ref' && n.p === MIN_MAX) return { node: n, params: p };
    if (n.k === 'ref' && n.p && defs[n.p]) {
      const def: Def = defs[n.p];
      const next: Params = new Map(p);
      def.ps?.forEach((name: string, j: number) => { const arg = n!.a?.[j]; if (arg) next.set(name, arg); });
      n = def.t; p = next;
    } else if (n.k === 'param' && n.n && p.get(n.n)) n = p.get(n.n);
    else return { node: n, params: p };
  }
  return undefined;
}

/** The kind of JSON value a type takes, to tell the members of a union apart. */
function jsonKind(node: MNode, params: Params): string {
  const r = resolveNode(node, params);
  if (!r) return 'any';
  switch (r.node.k) {
    case 'str': return 'string';
    case 'num': return 'number';
    case 'bool': return 'boolean';
    case 'list': case 'arr': return 'array';
    case 'struct': return 'object';
    case 'ref': return r.node.p === MIN_MAX ? 'range' : 'any';
    case 'enum': return typeof r.node.v?.[0]?.v === 'number' ? 'number' : 'string';
    case 'lit': return typeof r.node.v;
    case 'union': return 'union';
    default: return 'any';
  }
}

const LABELS: Record<string, Text> = {
  string: L('advancement.textID'), number: L('advancement.number'), boolean: L('advancement.trueFalse'), array: L('advancement.list'), object: L('advancement.object'),
};

/** A name for a form, from what it is. */
function labelOf(kind: string, s: S, version: string): Text {
  let r = s;
  for (let i = 0; i < 8 && r.k === 'lazy'; i++) r = r.get(version);
  if (kind === 'string' && r.k === 'string' && r.registry === 'predicate') return L('advancement.predicateID');
  // Only loot conditions are conditions; providers of numbers and the like are objects told apart by their type.
  if (kind === 'object' && r.k === 'dispatch' && (r.key === 'condition' || r.registry === 'minecraft:loot_condition')) return L('advancement.condition');
  if (kind === 'object' && r.k === 'map' && r.keyOptions?.length) return L('advancement.entityConditions');
  if (kind === 'object' && r.k === 'struct' && r.fields.some(f => f.key === 'type_specific')) return L('advancement.entityConditions');
  if (kind === 'array' && r.k === 'list') {
    let of = r.of;
    for (let i = 0; i < 8 && of.k === 'lazy'; i++) of = of.get(version);
    if (of.k === 'dispatch') return L('advancement.conditionList');
  }
  return LABELS[kind] ?? raw(kind);
}

function unionOf(node: MNode, params: Params, depth: number, ctx: Context, version: string): S {
  const members = (node.m ?? []).filter(m => active(version, m));
  if (!members.length) return json;
  if (members.length === 1) return toSchema(members[0], params, depth + 1, ctx);
  // One form per kind of value; nested unions are flattened.
  const flat: { node: MNode; params: Params }[] = [];
  const flatten = (ms: MNode[], p: Params) => {
    for (const m of ms) {
      const r = resolveNode(m, p);
      if (r?.node.k === 'union') flatten((r.node.m ?? []).filter(x => active(version, x)), r.params);
      else flat.push({ node: m, params: p });
    }
  };
  flatten(members, params);
  const byKind = new Map<string, { node: MNode; params: Params }>();
  for (const m of flat) { const kind = jsonKind(m.node, m.params); if (!byKind.has(kind) && kind !== 'any') byKind.set(kind, m); }
  if (byKind.size <= 1) return toSchema(flat[0].node, flat[0].params, depth + 1, ctx);
  const options: Choice[] = [...byKind].map(([kind, m]) => {
    const s = toSchema(m.node, m.params, depth + 1, ctx);
    const test = (v: Json | undefined) =>
      kind === 'array' ? Array.isArray(v) : kind === 'object' ? isObj(v) : kind === 'range' ? typeof v === 'number' || isObj(v) : typeof v === kind;
    return { label: labelOf(kind, s, version), s, test, make: () => null };
  });
  if (ctx.prefer) {
    // Where conditions are written, a new one is a condition (of the preferred type), not an empty ID.
    const i = options.findIndex(o => {
      if (!('key' in o.label) || o.label.key !== 'advancement.condition') return false;
      let r = o.s;
      for (let j = 0; j < 8 && r.k === 'lazy'; j++) r = r.get(version);
      return r.k === 'dispatch' && r.cases.some(c => c.id === ctx.prefer);
    });
    if (i > 0) options.unshift(...options.splice(i, 1));
  }
  if (ctx.preferList) {
    // Several conditions are what all_of and any_of are for: the list first, with one condition in it.
    const i = options.findIndex(o => o.test([]));
    if (i > 0) options.unshift(...options.splice(i, 1));
    const list = options[0];
    if (i >= 0) list.make = v => { let r = list.s; for (let j = 0; j < 8 && r.k === 'lazy'; j++) r = r.get(v); return r.k === 'list' ? [defaultOf(r.of, v)] : null; };
  }
  // A value of no listed kind is shown as JSON.
  options.push({ label: raw('JSON'), s: json, test: () => true, make: () => ({}) });
  return { k: 'choice', options };
}

// ---------- triggers ----------

/** The conditions of a trigger in a version: the `conditions` of its criterion. */
export function triggerConditions(trigger: string, version: string): S | undefined {
  const d = dispatchFor('minecraft:trigger', trigger, version);
  if (!d) return undefined;
  let s = toSchema(d.t);
  for (let i = 0; i < 20 && s.k === 'lazy'; i++) s = s.get(version);
  if (s.k !== 'struct') return undefined;
  return s.fields.find(f => f.key === 'conditions')?.s;
}

/** A new criterion of a trigger: with the conditions the game needs (some triggers need a recipe or loot table). */
export function newCriterion(trigger: string, version: string): { [k: string]: Json } {
  const out: { [k: string]: Json } = { trigger };
  const d = dispatchFor('minecraft:trigger', trigger, version);
  if (!d) return out;
  let s = toSchema(d.t);
  for (let i = 0; i < 20 && s.k === 'lazy'; i++) s = s.get(version);
  if (s.k === 'struct') for (const f of s.fields) if (f.required) out[f.key] = defaultOf(f.s, version);
  return out;
}

/** The triggers of a version. */
export const triggerIds = (version: string) => dispatchKeys('minecraft:trigger', version);

// ---------- components ----------

export const componentSchema = (key: string, version: string): S => { const d = dispatchFor('minecraft:data_component', key, version); return d ? toSchema(d.t) : json; };
export const componentPredicateSchema = (key: string, version: string): S => { const d = dispatchFor('minecraft:data_component_predicate', key, version); return d ? toSchema(d.t) : json; };
export const predicateKeys = (version = '99'): string[] => dispatchKeys('minecraft:data_component_predicate', version);
export const componentDoc = (key: string): string | undefined => disp['minecraft:data_component']?.[short(key)]?.[0]?.d;

/** Shown as chips; the others are found by typing. */
export const COMMON_COMPONENTS = ['custom_name', 'item_name', 'lore', 'enchantments', 'custom_data', 'damage', 'max_damage', 'unbreakable', 'rarity', 'potion_contents', 'custom_model_data', 'dyed_color', 'trim', 'max_stack_size'].map(k => 'minecraft:' + k);
