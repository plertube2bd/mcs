// Every type of recipe of Java Edition, as vanilla-mcdoc (java/data/recipe.mcdoc) describes it: where its
// items go in the window of its block, its result, and its other fields, by version. Crafting with a grid
// (shaped and shapeless) is read by recipe.ts; the others are read here. Runs in the extension and the page.
import { compareVersions } from '../text/versions.ts';
import * as jsonc from 'jsonc-parser';
import { displayIngredient, isId, isAir, readRoot, validIngredient } from './recipe.ts';
import { tr } from './texts.ts';

type Json = any;
const since = (version: string, v?: string) => !v || compareVersions(version, v) >= 0;
const until = (version: string, v?: string) => !v || compareVersions(version, v) < 0;

/** The window a recipe is made in. */
export type Station = 'crafting' | 'furnace' | 'blast_furnace' | 'smoker' | 'campfire' | 'stonecutter' | 'smithing' | 'brewing';

/** An item of the recipe: where it is in the JSON, and where in the window. */
export interface SlotDef {
  /** Also the key of its label, recipe.slot.<name>. */
  name: string;
  path: string[];
  /** The place in the window; `also` shows the same ingredient in more places (eight materials around one item). */
  place: number;
  also?: number[];
  optional?: boolean;
}
/**
 * `bounds`: a whole number or {min, max} (MinMaxBounds) within `range`; `potions`: {potions, effects} (PotionsPredicate).
 * `group` and `id` are completed: the groups of the workspace, the IDs of the registry `registry`.
 */
export type FieldKind = 'text' | 'group' | 'int' | 'float' | 'bool' | 'craftingCategory' | 'cookingCategory' | 'id' | 'json' | 'bounds' | 'potions';
/** A value of the recipe that is no item. */
export interface FieldDef { name: string; path: string[]; kind: FieldKind; required?: boolean; range?: [number, number]; registry?: string }
/** How the result is written, which changed between versions. */
export type ResultKind = 'template' | 'cooking' | 'stonecutting' | 'smithing' | 'transmute';

export interface TypeDef {
  type: string;
  since?: string;
  until?: string;
  station: Station;
  /** Shaped and shapeless crafting: a grid, read by recipe.ts. */
  grid?: boolean;
  /** Made by the game: in versions before 26.1 it has no fields. */
  special?: boolean;
  slots: SlotDef[];
  result?: { path: string[]; place: number; kind: ResultKind };
  /** Fields by version: [field, since, until]. */
  fields: [FieldDef, string?, string?][];
}

const slot = (name: string, place: number, more: Partial<SlotDef> = {}): SlotDef => ({ name, path: [name], place, ...more });
const field = (name: string, kind: FieldKind, more: Partial<FieldDef> = {}): FieldDef => ({ name, path: [name], kind, ...more });
const notification = field('show_notification', 'bool');
const craftingBook: [FieldDef, string?, string?][] = [[field('group', 'group')], [field('category', 'craftingCategory')]];
const cookingBook: [FieldDef, string?, string?][] = [[field('group', 'group')], [field('category', 'cookingCategory')]];
const RESULT = { path: ['result'], place: 9, kind: 'template' as ResultKind };
const cooking = (type: string, station: Station): TypeDef => ({
  type, station, slots: [slot('ingredient', 0)], result: { path: ['result'], place: 2, kind: 'cooking' },
  fields: [[notification, '26.1'], ...cookingBook, [field('experience', 'float')], [field('cookingtime', 'int'), undefined, '26.3'], [field('cookingtime', 'int', { required: true }), '26.3']],
});
/** A special crafting recipe: no fields before 26.1, the items named here since. */
const special = (type: string, slots: SlotDef[], more: Partial<TypeDef> = {}): TypeDef => ({ type, station: 'crafting', special: true, slots, result: RESULT, fields: [], ...more });

export const TYPES: TypeDef[] = [
  { type: 'crafting_shaped', station: 'crafting', grid: true, slots: [], result: RESULT, fields: [[notification], ...craftingBook] },
  { type: 'crafting_shapeless', station: 'crafting', grid: true, slots: [], result: RESULT, fields: [[notification, '26.1'], ...craftingBook] },
  {
    type: 'crafting_transmute', since: '1.21.2', station: 'crafting', slots: [slot('input', 3), slot('material', 4)], result: { path: ['result'], place: 9, kind: 'transmute' },
    fields: [[notification, '26.1'], ...craftingBook, [field('material_count', 'bounds', { range: [1, 8] }), '26.1'], [field('add_material_count_to_result', 'bool'), '26.1']],
  },
  { type: 'crafting_dye', since: '26.1', station: 'crafting', slots: [slot('target', 3), slot('dye', 4)], result: RESULT, fields: [[notification], ...craftingBook] },
  { type: 'crafting_imbue', since: '26.1', station: 'crafting', slots: [slot('source', 4), slot('material', 0, { also: [1, 2, 3, 5, 6, 7, 8] })], result: RESULT, fields: [[notification], ...craftingBook] },
  special('crafting_decorated_pot', [slot('back', 1), slot('left', 3), slot('right', 5), slot('front', 7)]),
  special('crafting_special_armordye', [], { until: '26.1' }),
  special('crafting_special_bannerduplicate', [slot('banner', 3, { also: [4] })]),
  special('crafting_special_bookcloning', [slot('source', 3), slot('material', 4)], { fields: [[field('allowed_generations', 'bounds', { range: [0, 2] }), '26.1']] }),
  special('crafting_special_firework_rocket', [slot('shell', 3), slot('fuel', 4), slot('star', 5)]),
  special('crafting_special_firework_star', [slot('fuel', 0), slot('dye', 1), slot('trail', 2), slot('twinkle', 3),
    ...['small_ball', 'large_ball', 'star', 'creeper', 'burst'].map((s, i) => ({ name: 'shape.' + s, path: ['shapes', s], place: 4 + i, optional: true }))]),
  special('crafting_special_firework_star_fade', [slot('target', 3), slot('dye', 4)]),
  special('crafting_special_mapcloning', [], { until: '26.1' }),
  special('crafting_special_mapextending', [slot('map', 4), slot('material', 0, { also: [1, 2, 3, 5, 6, 7, 8] })]),
  special('crafting_special_repairitem', [], { result: undefined }),
  special('crafting_special_shielddecoration', [slot('target', 3), slot('banner', 4)]),
  special('crafting_special_shulkerboxcoloring', [], { until: '1.21.2' }),
  special('crafting_special_suspiciousstew', [], { until: '1.21.2' }),
  special('crafting_special_tippedarrow', [], { until: '26.1' }),
  cooking('smelting', 'furnace'),
  cooking('blasting', 'blast_furnace'),
  cooking('smoking', 'smoker'),
  cooking('campfire_cooking', 'campfire'),
  {
    type: 'stonecutting', station: 'stonecutter', slots: [slot('ingredient', 0)], result: { path: ['result'], place: 2, kind: 'stonecutting' },
    fields: [[notification, '26.1'], [field('group', 'group'), undefined, '26.1']],
  },
  {
    type: 'smithing_transform', station: 'smithing', slots: [slot('template', 0, { optional: true }), slot('base', 1), slot('addition', 2, { optional: true })],
    result: { path: ['result'], place: 3, kind: 'smithing' }, fields: [[notification, '26.1'], [field('group', 'group'), undefined, '26.1']],
  },
  {
    type: 'smithing_trim', station: 'smithing', slots: [slot('template', 0), slot('base', 1), slot('addition', 2)],
    fields: [[notification, '26.1'], [field('group', 'group'), undefined, '26.1'], [field('pattern', 'id', { required: true, registry: 'trim_pattern' }), '1.21.5']],
  },
  {
    type: 'brewing', since: '26.3', station: 'brewing', slots: [{ name: 'input', path: ['input', 'item'], place: 0 }, { name: 'reagent', path: ['reagent', 'item'], place: 3 }],
    result: { path: ['output'], place: 2, kind: 'template' },
    fields: [[field('input_potion', 'potions', { path: ['input', 'potion_contents'] })], [field('reagent_potion', 'potions', { path: ['reagent', 'potion_contents'] })]],
  },
];

const short = (type: unknown) => (typeof type === 'string' ? type.replace(/^minecraft:/, '') : '');
export const typeDef = (type: unknown): TypeDef | undefined => TYPES.find((t) => t.type === short(type));
/** Whether a version of the game has a type of recipe. */
export const typeIn = (t: TypeDef, version: string) => since(version, t.since) && until(version, t.until);
/** The types of recipe of a version, as the type picker offers them. */
export const typesOf = (version: string) => TYPES.filter((t) => typeIn(t, version));
// Texts of names that are built: recipe.type.<type>, recipe.slot.<name>, recipe.field.<name>, recipe.station.<station>.
const TYPE = 'recipe.type.', SLOT = 'recipe.slot.', FIELD = 'recipe.field.', STATION = 'recipe.station.';
export const typeLabel = (type: string) => tr(TYPE + type);
export const slotLabel = (name: string) => tr(SLOT + name);
export const fieldLabel = (name: string) => tr(FIELD + name);
export const stationLabel = (station: Station) => tr(STATION + station);

/** The items of a type in a version: a special recipe has none before 26.1. */
export const slotsOf = (t: TypeDef, version: string) => (t.special && !since(version, '26.1') ? [] : t.slots);
export const resultOf = (t: TypeDef, version: string) => (t.special && !since(version, '26.1') ? undefined : t.result);
export const fieldsOf = (t: TypeDef, version: string): FieldDef[] => t.fields.filter(([, s, u]) => since(version, s) && until(version, u)).map(([f]) => f);

// ---- JSON paths ----------------------------------------------------------------------------------------

export function getPath(root: Json, path: string[]): Json {
  let v = root;
  for (const k of path) v = v !== null && typeof v === 'object' ? v[k] : undefined;
  return v;
}
/** Sets a value; undefined removes it, and an object left empty by that too (but the root). */
export function setPath(root: Json, path: string[], value: Json) {
  let o = root;
  for (const k of path.slice(0, -1)) {
    if (o[k] === null || typeof o[k] !== 'object' || Array.isArray(o[k])) {
      if (value === undefined) return;
      o[k] = {};
    }
    o = o[k];
  }
  const last = path[path.length - 1];
  if (value === undefined) delete o[last];
  else o[last] = value;
  if (value === undefined && path.length > 1 && !Object.keys(o).length) setPath(root, path.slice(0, -1), undefined);
}

// ---- ingredients and results by version ----------------------------------------------------------------

/** How a version writes ingredients: as IDs and #tags since 1.21.2, as {item} and {tag} objects before. */
export const ingredientStyle = (version: string): 'string' | 'object' => (since(version, '1.21.2') ? 'string' : 'object');

/** An ingredient from what is typed (an ID, a #tag, or several joined by |), written as the version does. */
export function ingredientFrom(text: string, style: 'string' | 'object', before?: Json): Json {
  const ids = text.split('|').map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return undefined;
  // Written as the recipe has its ingredients already.
  const own = before !== undefined && before !== null ? (JSON.stringify(before).includes('{') ? 'object' : 'string') : style;
  const existing = Array.isArray(before) ? before : [before];
  const list = ids.map((id) => existing.find((e) => e !== undefined && displayIngredient(e) === id) ?? (own === 'string' ? id : id.startsWith('#') ? { tag: id.slice(1) } : { item: id }));
  const value = list.length > 1 ? list : list[0];
  if (!validIngredient(value, { ingredient: own } as never, false)) throw new Error(tr('recipe.err.ingredientInput', own === 'string' ? '1.21.2+' : '1.21.1−'));
  return value;
}

/** The empty result of a new recipe, written as the version reads it. */
export function newResult(kind: ResultKind, version: string): Json {
  switch (kind) {
    case 'cooking': case 'stonecutting': return since(version, '1.20.5') ? { id: '' } : '';
    case 'transmute': return since(version, '1.21.5') ? { id: '' } : '';
    default: return since(version, '1.20.5') ? { id: '' } : { item: '' };
  }
}
/** Whether a result written so may have a count. */
export function countAllowed(kind: ResultKind, version: string, current: Json): boolean {
  if (kind === 'stonecutting') return true;
  if (typeof current === 'string' && kind !== 'transmute') return false;
  if (kind === 'cooking') return since(version, '26.1');
  if (kind === 'transmute') return since(version, '1.21.5');
  if (kind === 'smithing') return since(version, '1.20.5');
  return true;
}
/** Whether a result written so can have data components (an item stack rather than an ID alone). */
export function componentsAllowed(kind: ResultKind, version: string): boolean {
  if (kind === 'cooking') return since(version, '26.1');
  if (kind === 'transmute') return since(version, '1.21.5');
  return since(version, '1.20.5');
}

/** A transmute result may leave out its ID since 26.3: it is then the input item. */
export const resultIdOptional = (kind: ResultKind, version: string) => kind === 'transmute' && since(version, '26.3');

export function readResult(root: Json, r: NonNullable<TypeDef['result']>): { id: string; count: number } {
  const v = getPath(root, r.path);
  const id = typeof v === 'string' ? v : typeof v?.id === 'string' ? v.id : typeof v?.item === 'string' ? v.item : '';
  const count = typeof v === 'object' && v && Number.isInteger(v.count) ? v.count : r.kind === 'stonecutting' && Number.isInteger(root?.count) ? root.count : 1;
  return { id, count };
}

export function writeResult(root: Json, r: NonNullable<TypeDef['result']>, version: string, id: string, count: number) {
  const value = id.trim();
  if (!(value === '' && resultIdOptional(r.kind, version)) && (!isId(value) || isAir(value))) throw new Error(tr('recipe.err.resultInput', 99));
  const cur = getPath(root, r.path) ?? newResult(r.kind, version);
  const most = r.kind === 'cooking' || r.kind === 'stonecutting' ? 99 : 2147483647;
  if (!Number.isInteger(count) || count < 1 || count > most) throw new Error(tr('recipe.err.resultInput', most));
  // A stonecutter recipe before 1.20.5 writes its count beside the result.
  if (r.kind === 'stonecutting' && typeof cur === 'string') {
    setPath(root, r.path, value);
    root.count = count;
    return;
  }
  const allowed = countAllowed(r.kind, version, cur);
  if (typeof cur === 'string') {
    if (count === 1 || !allowed) setPath(root, r.path, value);
    else setPath(root, r.path, { id: value, count });
    return;
  }
  const key = cur && Object.hasOwn(cur, 'item') ? 'item' : 'id';
  const next = { ...(cur ?? {}), [key]: value };
  if (value === '') delete next[key];
  if (allowed && (count !== 1 || cur?.count !== undefined)) next.count = count;
  else delete next.count;
  setPath(root, r.path, next);
}

// ---- a recipe of any type but the grid ----------------------------------------------------------------

/** The empty recipe of a type, written as the version reads it; the type as namespaced IDs are written. */
export function blankOf(t: TypeDef, version: string, namespaced = true): Json {
  const root: Json = { type: (namespaced ? 'minecraft:' : '') + t.type };
  if (t.grid) Object.assign(root, t.type === 'crafting_shaped' ? { pattern: [], key: {} } : { ingredients: [] });
  const r = resultOf(t, version);
  if (r) setPath(root, r.path, newResult(r.kind, version));
  if (r?.kind === 'stonecutting' && !since(version, '1.20.5')) root.count = 1;
  for (const f of fieldsOf(t, version)) if (f.required && f.kind === 'int') setPath(root, f.path, 200);
  return root;
}

/** Another type for a recipe: what both have (the result, the recipe book) is kept. */
export function changeType(root: Json, to: TypeDef, version: string, namespaced = true): Json {
  const next = blankOf(to, version, namespaced);
  const from = typeDef(root?.type);
  const fr = from && resultOf(from, version), tr2 = resultOf(to, version);
  if (fr && tr2) {
    const { id, count } = readResult(root, fr);
    try { if (id) writeResult(next, tr2, version, id, countAllowed(tr2.kind, version, getPath(next, tr2.path)) ? count : 1); } catch { /* not for this type */ }
  }
  for (const name of ['group', 'show_notification']) if (root?.[name] !== undefined && fieldsOf(to, version).some((f) => f.name === name)) next[name] = root[name];
  return next;
}

/** What each place of the window shows: the ingredient written there, as it is typed. */
export function slotValues(root: Json, t: TypeDef, version: string): Map<number, { slot: SlotDef; value: string }> {
  const out = new Map<number, { slot: SlotDef; value: string }>();
  for (const s of slotsOf(t, version)) {
    const value = displayIngredient(getPath(root, s.path) ?? null);
    for (const p of [s.place, ...(s.also ?? [])]) out.set(p, { slot: s, value });
  }
  return out;
}

export function setIngredient(root: Json, s: SlotDef, version: string, text: string) {
  const value = ingredientFrom(text, ingredientStyle(version), getPath(root, s.path));
  setPath(root, s.path, value);
}

export function setField(root: Json, f: FieldDef, text: string) {
  const t = text.trim();
  if (t === '') { setPath(root, f.path, undefined); return; }
  let value: Json;
  switch (f.kind) {
    case 'int': value = Number(t); if (!Number.isInteger(value)) throw new Error(tr('recipe.err.int', fieldLabel(f.name))); break;
    case 'float': value = Number(t); if (!Number.isFinite(value)) throw new Error(tr('recipe.err.number', fieldLabel(f.name))); break;
    case 'bool': value = t === 'true'; break;
    case 'json': try { value = JSON.parse(t); } catch { throw new Error(tr('recipe.err.fieldJson', fieldLabel(f.name))); } break;
    case 'id': if (!isId(t)) throw new Error(tr('recipe.err.id', fieldLabel(f.name))); value = t; break;
    default: value = t;
  }
  setPath(root, f.path, value);
}
/** Sets a value as it is, as the editors of bounds and potions give it; undefined removes it. */
export function setFieldValue(root: Json, f: FieldDef, value: Json) {
  setPath(root, f.path, value);
}

/** Potions written as typed: an ID, a #tag, or several IDs joined by |. */
export function potionsFrom(text: string): Json {
  const ids = text.split('|').map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return undefined;
  if (ids.some((id) => !isId(id.replace(/^#/, ''))) || (ids.length > 1 && ids.some((id) => id.startsWith('#')))) throw new Error(tr('recipe.err.potions'));
  return ids.length > 1 ? ids : ids[0];
}
export const potionsText = (v: Json) => (Array.isArray(v) ? v.join(' | ') : typeof v === 'string' ? v : '');

export function fieldText(root: Json, f: FieldDef): string {
  const v = getPath(root, f.path);
  return v === undefined ? '' : f.kind === 'json' ? JSON.stringify(v) : String(v);
}

/** Reads a recipe file of any type; throws with a message for the user when it cannot. */
export function readFile(text: string): Json {
  const errors: jsonc.ParseError[] = [];
  const root: Json = jsonc.parse(text, errors, { allowTrailingComma: true });
  if (errors.length || root === undefined) throw new Error(tr('recipe.err.json'));
  const t = typeDef(root?.type);
  // Crafting with a grid, and recipes of Bedrock Edition, are checked as the grid reads them.
  if (!t || t.grid) return readRoot(root).root;
  return root;
}

/** Why a recipe being written cannot be saved yet, if it cannot: an item, the result or a field missing. */
export function missing(root: Json, t: TypeDef, version: string): string | undefined {
  for (const s of slotsOf(t, version)) if (!s.optional && !displayIngredient(getPath(root, s.path) ?? null)) return tr('recipe.err.missingSlot', slotLabel(s.name));
  const r = resultOf(t, version);
  if (r && !readResult(root, r).id && !resultIdOptional(r.kind, version)) return tr('recipe.err.missingResult');
  for (const f of fieldsOf(t, version)) if (f.required && getPath(root, f.path) === undefined) return tr('recipe.err.missingField', fieldLabel(f.name));
  return undefined;
}
