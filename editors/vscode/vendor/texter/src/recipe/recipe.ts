// Crafting recipes as the crafting table shows them: 9 ingredient slots and a result. It came from RecipER.
// Java recipe codecs as in vanilla-mcdoc (java/data/recipe and java/world/item); each recipe keeps the
// encoding already in its JSON. Runs in the extension and in the page.
import * as jsonc from 'jsonc-parser';
import { compareVersions } from '../text/versions.ts';
import { tr } from './texts.ts';

type Json = any;
const identifier = /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/;
const SYMBOLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const isObject = (v: unknown): v is Record<string, Json> => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isId = (v: unknown): v is string => typeof v === 'string' && identifier.test(v);
export const isAir = (v: unknown) => v === 'air' || v === 'minecraft:air';

export type FormatName = 'legacy' | 'components' | 'modern' | 'shorthand' | 'bedrock';
export interface Format {
  name: FormatName;
  /** The versions of the game that write recipes this way. */
  versions: { min?: string; max?: string };
  ingredient: 'object' | 'string';
  resultKey: 'item' | 'id';
  maxCount: number;
}
const INT = 2147483647;
export const FORMATS: Record<FormatName, Format> = {
  legacy: { name: 'legacy', versions: { max: '1.20.4' }, ingredient: 'object', resultKey: 'item', maxCount: INT },
  components: { name: 'components', versions: { min: '1.20.5', max: '1.21.1' }, ingredient: 'object', resultKey: 'id', maxCount: 99 },
  modern: { name: 'modern', versions: { min: '1.21.2' }, ingredient: 'string', resultKey: 'id', maxCount: 99 },
  shorthand: { name: 'shorthand', versions: { min: '26.1' }, ingredient: 'string', resultKey: 'id', maxCount: 99 },
  bedrock: { name: 'bedrock', versions: {}, ingredient: 'object', resultKey: 'item', maxCount: INT },
};

/** As the header shows it, such as "Java · 1.21.2 and later". */
const FORMAT_KEY = 'recipe.format.';
export const formatLabel = (f: Format) => tr(FORMAT_KEY + f.name);

/** Whether a version of the game reads recipes written this way. */
export function formatFits(f: Format, version: string): boolean {
  if (f.name === 'bedrock') return true;
  return (!f.versions.min || compareVersions(version, f.versions.min) >= 0) && (!f.versions.max || compareVersions(version, f.versions.max) <= 0);
}

export interface Recipe {
  /** The whole JSON; `recipe` is the part with the ingredients (the same object in Java). */
  root: Json;
  recipe: Json;
  shaped: boolean;
  bedrock: boolean;
  format: Format;
  /** The 9 slots of the crafting grid, as written in the JSON; null when empty. */
  slots: Json[];
  result: Json;
  resultId: string;
  count: number;
  /** Being filled in from an empty file: slots and the result may still be empty. */
  blank: boolean;
}

export function validIngredient(entry: Json, format: Pick<Format, 'ingredient'>, bedrock: boolean): boolean {
  if (Array.isArray(entry)) {
    return !bedrock && entry.length > 0 && entry.every((v) =>
      format.ingredient === 'string' ? isId(v) && !isAir(v) : !Array.isArray(v) && validIngredient(v, format, bedrock));
  }
  if (format.ingredient === 'string') {
    return typeof entry === 'string' && (entry.startsWith('#') ? isId(entry.slice(1)) : isId(entry) && !isAir(entry));
  }
  if (!isObject(entry)) return false;
  if (Object.hasOwn(entry, 'item') === Object.hasOwn(entry, 'tag')) return false;
  return isId(entry.item ?? entry.tag);
}

const validCount = (count: unknown, format: Format): count is number => Number.isInteger(count) && (count as number) >= 1 && (count as number) <= format.maxCount;

/** Reads a recipe of the crafting table; throws with a message for the user when it cannot. */
export function readRecipe(text: string): Recipe {
  // Comments and trailing commas are read, as the other editors read JSON files; saving keeps them.
  const errors: jsonc.ParseError[] = [];
  const root: Json = jsonc.parse(text, errors, { allowTrailingComma: true });
  if (errors.length || root === undefined) throw new Error(tr('recipe.err.json'));
  return readRoot(root);
}

/**
 * Reads the JSON of a recipe. With `blank`, the recipe of an empty file being filled in, written in that
 * way: its slots and result may still be empty.
 */
export function readRoot(root: Json, blank?: FormatName): Recipe {
  const bedrockShaped = root?.['minecraft:recipe_shaped'];
  const bedrockShapeless = root?.['minecraft:recipe_shapeless'];
  const shaped = Boolean(bedrockShaped) || /^(minecraft:)?crafting_shaped$/.test(root?.type);
  const bedrock = Boolean(bedrockShaped || bedrockShapeless);
  if (!shaped && !bedrock && !/^(minecraft:)?crafting_shapeless$/.test(root?.type)) throw new Error(tr('recipe.err.type'));

  const recipe = bedrockShaped || bedrockShapeless || root;
  if (shaped && !isObject(recipe.key)) throw new Error(tr('recipe.err.key'));
  const entries: Json[] = shaped ? Object.values(recipe.key) : recipe.ingredients;
  if (!Array.isArray(entries) || (entries.length < 1 && !blank) || (!shaped && entries.length > 9)) throw new Error(tr('recipe.err.ingredientCount'));
  const slots: Json[] = Array(9).fill(null);
  if (shaped) {
    const { pattern, key } = recipe;
    if (!Array.isArray(pattern) || (pattern.length < 1 && !blank) || pattern.length > 3
      || pattern.some((row: unknown) => typeof row !== 'string' || row.length < 1 || row.length > 3 || (!bedrock && row.length !== pattern[0].length))) {
      throw new Error(tr('recipe.err.pattern'));
    }
    if (!bedrock && Object.keys(key).some((s) => s.length !== 1 || s === ' ' || !pattern.some((row: string) => row.includes(s)))) {
      throw new Error(tr('recipe.err.keySymbols'));
    }
    pattern.forEach((row: string, y: number) => {
      [...row].forEach((symbol, x) => {
        if (symbol === ' ') return;
        if (!Object.hasOwn(key, symbol)) throw new Error(tr('recipe.err.undefinedSymbol', symbol));
        slots[y * 3 + x] = key[symbol];
      });
    });
  } else {
    entries.forEach((entry, i) => { slots[i] = entry; });
  }

  const result = bedrock && Array.isArray(recipe.result) ? recipe.result[0] : recipe.result;
  const format = blank ? FORMATS[blank] : bedrock ? FORMATS.bedrock : typeof result === 'string' ? FORMATS.shorthand
    : isObject(result) && Object.hasOwn(result, 'item') ? FORMATS.legacy
    : entries.flat().some(isObject) ? FORMATS.components : FORMATS.modern;
  if ((!slots.some(Boolean) && !blank) || entries.some((e) => !validIngredient(e, format, bedrock))) throw new Error(tr('recipe.err.ingredients', formatLabel(format)));
  const resultId = typeof result === 'string' ? result : result?.[format.resultKey];
  if (!(blank && resultId === '') && (!isId(resultId) || (format.resultKey === 'id' && isAir(resultId)))) throw new Error(tr('recipe.err.result', format.resultKey));
  const count = typeof result === 'string' || !Object.hasOwn(result, 'count') ? 1 : result.count;
  if (!validCount(count, format)) throw new Error(tr('recipe.err.count', format.maxCount));
  return { root, recipe, shaped, bedrock, format, slots, result, resultId, count, blank: !!blank };
}

/** A slot as the page shows it: `minecraft:stick`, `#minecraft:planks`, or several joined by ` | `. */
export function displayIngredient(value: Json): string {
  if (Array.isArray(value)) return value.map(displayIngredient).join(' | ');
  if (typeof value === 'string') return value;
  if (value?.tag) return '#' + value.tag;
  return value?.item ?? value?.id ?? '';
}

/** Changes a slot (0–8 the grid, 9 the result) of the recipe in place; throws with a message when it cannot. */
export function updateSlot(model: Recipe, index: number, input: string, count = 1): void {
  const { recipe, shaped, bedrock, format, slots, result, resultId, blank } = model;
  if (!Number.isInteger(index) || index < 0 || index > 9 || typeof input !== 'string') throw new Error(tr('recipe.err.slot'));
  const value = input.trim();
  if (index === 9) {
    if (!isId(value) || (format.resultKey === 'id' && isAir(value)) || !validCount(count, format)) throw new Error(tr('recipe.err.resultInput', format.maxCount));
    if (value === resultId && count === (isObject(result) ? result.count ?? 1 : 1)) return;
    let next: Json;
    if (typeof result === 'string' && count === 1) next = value;
    else {
      next = { ...(isObject(result) ? result : {}), [format.resultKey]: value };
      if (count !== 1 || (isObject(result) && result.count !== undefined)) next.count = count;
    }
    recipe.result = Array.isArray(recipe.result) ? [next, ...recipe.result.slice(1)] : next;
    return;
  }

  const before = slots[index];
  if (value === displayIngredient(before)) return;
  const ids = value ? value.split('|').map((id) => id.trim()).filter(Boolean) : [];
  const existing = Array.isArray(before) ? before : [before];
  const ingredients = ids.map((id) => {
    const match = existing.find((e) => displayIngredient(e) === id);
    if (match !== undefined) return match;
    if (format.ingredient === 'string') return id;
    return id.startsWith('#') ? { tag: id.slice(1) } : { item: id };
  });
  const next = ingredients.length > 1 ? ingredients : ingredients[0] ?? null;
  if (next !== null && !validIngredient(next, format, bedrock)) throw new Error(tr('recipe.err.ingredientInput', formatLabel(format)));
  if (next === null && !blank && !slots.some((e, s) => s !== index && e)) throw new Error(tr('recipe.err.lastIngredient'));
  slots[index] = next;

  if (!shaped) {
    recipe.ingredients = slots.filter(Boolean);
    return;
  }
  const originalKeys = Object.entries(recipe.key);
  // An ingredient replaced in every slot it was in keeps its symbol: C stays C when coal becomes charcoal.
  const oldSymbol = originalKeys.find(([, e]) => e === before)?.[0];
  const reuse = oldSymbol !== undefined && !slots.some((e) => e === before);
  const used = new Map<string, Json>();
  const grid = slots.map((ingredient, slot) => {
    if (!ingredient) return ' ';
    const original = originalKeys.find(([, e]) => e === ingredient);
    if (original) {
      used.set(original[0], original[1]);
      return original[0];
    }
    if (reuse && slot === index && !used.has(oldSymbol)) {
      used.set(oldSymbol, ingredient);
      return oldSymbol;
    }
    const symbol = [...SYMBOLS].find((c) => !Object.hasOwn(recipe.key, c) && !used.has(c))!;
    used.set(symbol, ingredient);
    return symbol;
  });
  const filled = grid.flatMap((s, slot) => (s === ' ' ? [] : [slot]));
  if (!filled.length) {
    // Only while a blank recipe is filled in.
    recipe.pattern = [];
    recipe.key = {};
    return;
  }
  const left = Math.min(...filled.map((s) => s % 3));
  const right = Math.max(...filled.map((s) => s % 3));
  const firstRow = Math.floor(filled[0] / 3);
  const lastRow = Math.floor(filled[filled.length - 1] / 3);
  recipe.pattern = [];
  for (let row = firstRow; row <= lastRow; row++) recipe.pattern.push(grid.slice(row * 3 + left, row * 3 + right + 1).join(''));
  recipe.key = Object.fromEntries(used);
}

/** How the version of the game writes a recipe of the crafting table. */
export function formatFor(version: string): FormatName {
  return compareVersions(version, '1.20.5') < 0 ? 'legacy' : compareVersions(version, '1.21.2') < 0 ? 'components' : 'modern';
}

/** The empty crafting table of an empty file, written as the version of the game reads recipes. */
export function blankRoot(version: string): Json {
  return { type: 'minecraft:crafting_shaped', pattern: [], key: {}, result: formatFor(version) === 'legacy' ? { item: '' } : { id: '' } };
}

/** Why a recipe being filled in cannot be saved yet, if it cannot. */
export function incomplete(model: Recipe): string | undefined {
  return !model.slots.some(Boolean) || !model.resultId ? tr('recipe.err.incomplete') : undefined;
}

/** Recipe files: JSON in a recipe or recipes folder. */
export const RECIPE_PATH = /\/(?:recipe|recipes)\/(?:[^/]+\/)*[^/]+\.json$/i;

/**
 * A recipe of the crafting table written as another version reads recipes (see FORMATS): ingredients as
 * objects or strings, the result under `item` or `id`. Undefined when that version cannot say the same
 * thing: components or NBT of the result before 1.20.5, a #tag among alternatives from 1.21.2, a count
 * above 99, or a recipe of Bedrock Edition.
 */
export function convertFormat(root: Json, to: FormatName): Json | undefined {
  if (to === 'bedrock' || root?.['minecraft:recipe_shaped'] || root?.['minecraft:recipe_shapeless']) return undefined;
  const target = FORMATS[to];
  const out = JSON.parse(JSON.stringify(root));
  const ingredient = (v: Json, inList = false): Json | undefined => {
    if (Array.isArray(v)) {
      if (inList) return undefined;
      const list = v.map((x) => ingredient(x, true));
      if (list.some((x) => x === undefined)) return undefined;
      // A list of strings holds items only.
      if (target.ingredient === 'string' && list.some((x) => x.startsWith('#'))) return undefined;
      return list;
    }
    const id = typeof v === 'string' ? v : isObject(v) ? (typeof v.tag === 'string' ? '#' + v.tag : v.item) : undefined;
    if (typeof id !== 'string' || Object.keys(isObject(v) ? v : {}).some((k) => k !== 'item' && k !== 'tag')) return undefined;
    if (target.ingredient === 'string') return id;
    return id.startsWith('#') ? { tag: id.slice(1) } : { item: id };
  };
  if (isObject(out.key)) {
    for (const k of Object.keys(out.key)) {
      const v = ingredient(out.key[k]);
      if (v === undefined) return undefined;
      out.key[k] = v;
    }
  } else if (Array.isArray(out.ingredients)) {
    const list = out.ingredients.map((v: Json) => ingredient(v));
    if (list.some((v: Json) => v === undefined)) return undefined;
    out.ingredients = list;
  } else return undefined;
  const result = out.result;
  const id = typeof result === 'string' ? result : isObject(result) ? result.id ?? result.item : undefined;
  if (typeof id !== 'string') return undefined;
  const rest: Record<string, Json> = isObject(result) ? Object.fromEntries(Object.entries(result).filter(([k]) => k !== 'id' && k !== 'item')) : {};
  if (Object.keys(rest).some((k) => k !== 'count' && (to === 'legacy' || k !== 'components'))) return undefined;
  if (rest.count !== undefined && !validCount(rest.count, target)) return undefined;
  out.result = { [target.resultKey]: id, ...rest };
  return out;
}
