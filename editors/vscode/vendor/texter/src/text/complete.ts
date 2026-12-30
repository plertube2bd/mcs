import { argumentEnd, tokenEnd } from './commands.ts';
import { fitting, randomUuid, type Completion, type Context } from './completions.ts';
import { NO_FACTS, type ProjectFacts } from './project.ts';
import type { CommandNode } from './schema.ts';
import { compareVersions } from './versions.ts';

/**
 * Completes what is written in a field, from what comes with the extension (the game's commands, IDs and
 * NBT, by version) and what the project's own files declare. No other extension is needed.
 */

/** Keys of NBT: each struct maps a key to "" (anything else), "n" (struct n), or "[" / "[n" (a list of it). */
export interface NbtKeys { structs: Record<string, string>[]; entity: Record<string, string>; blockEntity: string }

export interface CompletionData {
  version: string;
  commands: { root: number; nodes: CommandNode[] };
  ids: Record<string, string[]>;
  entityTypes: string[];
  nbt?: NbtKeys;
  /** Translation keys of the game. */
  lang: string[];
  /** The sprites of each atlas, with namespaces. */
  sprites: { atlas: string; sprites: string[] }[];
  project: ProjectFacts;
  /** Item tags of the game and of the project, as #namespace:path; only the recipe editor asks for them. */
  itemTags?: string[];
  /** Whether IDs of the game are put in with minecraft: (by default) or without it. */
  namespaced?: boolean;
}

export const NO_DATA: CompletionData = { version: '26.4', commands: { root: 0, nodes: [{}] }, ids: {}, entityTypes: [], lang: [], sprites: [], project: NO_FACTS };

/** Most offered at once; more are found by typing. */
const MOST = 2000;

export function complete(context: Context, text: string, cursor: number, data: CompletionData): Completion[] {
  namespaced = data.namespaced ?? true;
  const items = (() => {
    switch (context.type) {
      case 'command': {
        // Written in a chat or a click event, a command may start with a slash.
        const skip = text.startsWith('/') ? 1 : 0;
        return shift(commandItems(text.slice(skip), Math.max(0, cursor - skip), data), skip);
      }
      case 'selector': return selectorItems(text, cursor, data, !!context.holders);
      case 'objective': return words(data.project.objectives, 0, text.length);
      case 'position': return words(['~ ~ ~', '^ ^ ^'], 0, text.length);
      case 'nbt': return nbtItems(text, cursor, data, context);
      case 'ids': return words(idList(context.list, data), 0, text.length);
      case 'sprite': return words(data.sprites.find(a => a.atlas === full(context.atlas))?.sprites ?? data.sprites.flatMap(a => a.sprites), 0, text.length);
      case 'components': return objectKeys(text, cursor, (data.ids.data_component_type ?? []).flatMap(c => [c, '!' + c]), true);
      case 'component': return componentItems(text, cursor, data);
      case 'ingredient': return ingredientItems(text, cursor, data, context.tags);
      // The recipe editor offers what it knows itself, with listCompletions.
      case 'recipeField': return [];
      case 'advancementIds': return [];
    }
  })();
  return fitting(items, text, cursor).slice(0, MOST);
}

const full = (id: string) => (id.includes(':') ? id : 'minecraft:' + id);
const shift = (items: Completion[], by: number) => (by ? items.map(i => ({ ...i, start: i.start + by, end: i.end + by })) : items);

/** Each as a completion of the text from start to end. */
function words(list: Iterable<string>, start: number, end: number, after = ''): Completion[] {
  const out: Completion[] = [];
  for (const label of list) out.push({ label, filter: label, start, end, text: label + after, cursor: label.length + after.length });
  return out;
}

/** IDs with their namespace, and those of minecraft without, too. */
/** As set for this question: whether IDs of the game are put in with minecraft:. */
let namespaced = true;
/** IDs of the game written as set; they are found either way. */
function withShort(ids: string[]): string[] {
  return namespaced ? ids : ids.map(id => id.replace(/^(#?)minecraft:/, '$1'));
}

/** A list completed as the IDs of the game are: written with or without minecraft: as set, in the part between | at the cursor. */
export function listCompletions(list: string[], text: string, cursor: number, isNamespaced = true, separator = '|'): Completion[] {
  namespaced = isNamespaced;
  const from = text.lastIndexOf(separator, cursor - 1) + 1;
  const start = from + (/^\s*/.exec(text.slice(from))?.[0].length ?? 0);
  const bar = text.indexOf(separator, cursor);
  const end = Math.max(cursor, start + text.slice(start, bar < 0 ? text.length : bar).trimEnd().length);
  return fitting(words(withShort(list), Math.min(start, cursor), end), text, cursor).slice(0, MOST);
}

/** The ingredient at the cursor, of several joined by |: an item, or a #tag. */
function ingredientItems(text: string, cursor: number, data: CompletionData, tags: boolean): Completion[] {
  const from = text.lastIndexOf('|', cursor - 1) + 1;
  const start = from + (/^\s*/.exec(text.slice(from))?.[0].length ?? 0);
  const bar = text.indexOf('|', cursor);
  const end = Math.max(cursor, start + text.slice(start, bar < 0 ? text.length : bar).trimEnd().length);
  return words(withShort([...(data.ids.item ?? []).map(full), ...(tags ? data.itemTags ?? [] : [])]), Math.min(start, cursor), end);
}

function idList(list: string, data: CompletionData): string[] {
  const vanilla = (name: string) => (data.ids[name] ?? []).map(full);
  switch (list) {
    case 'item': return withShort(vanilla('item'));
    case 'entity_type': return withShort(data.entityTypes.map(full));
    case 'dialog': return withShort([...vanilla('dialog'), ...data.project.dialogs]);
    case 'storage': return data.project.storages;
    case 'translation': return [...data.project.lang, ...data.lang];
    case 'atlas': return withShort(data.sprites.map(a => a.atlas));
  }
  return [];
}

// ---------- selectors ----------

const SELECTOR_OPTIONS = ['type', 'tag', 'limit', 'sort', 'distance', 'name', 'scores', 'team', 'gamemode', 'nbt', 'level', 'x', 'y', 'z', 'dx', 'dy', 'dz',
  'x_rotation', 'y_rotation', 'predicate', 'advancements'];
const GAME_MODES = ['survival', 'creative', 'adventure', 'spectator'];
const SORTS = ['nearest', 'furthest', 'random', 'arbitrary'];

function selectorsOf(version: string) {
  return ['@s', '@a', '@e', '@p', '@r', ...(compareVersions(version, '1.21') >= 0 ? ['@n'] : [])];
}

function selectorItems(text: string, cursor: number, data: CompletionData, holders: boolean): Completion[] {
  const open = text.indexOf('[');
  if (text[0] !== '@' || open < 0 || cursor <= open) {
    const names = holders ? ['*', ...data.project.holders] : [];
    return words([...selectorsOf(data.version), ...names], 0, open < 0 ? text.length : open);
  }
  // Inside the brackets: the option being written, as far as the cursor.
  const inside = text.slice(open + 1, cursor);
  let start = 0, depth = 0, quote = '';
  for (let i = 0; i < inside.length; i++) {
    const c = inside[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 0) start = i + 1;
  }
  const option = inside.slice(start);
  const at = open + 1 + start;
  const equals = option.indexOf('=');
  const endOfWord = (from: number) => from + /^[^,\]=}]*/.exec(text.slice(from))![0].length;
  if (equals < 0) {
    const lead = option.length - option.trimStart().length;
    return words(SELECTOR_OPTIONS, at + lead, endOfWord(at + lead), '=');
  }
  const key = option.slice(0, equals).trim();
  const raw = option.slice(equals + 1);
  const lead = raw.length - raw.replace(/^\s*!?\s*/, '').length;
  const from = at + equals + 1 + lead;
  const value = (list: Iterable<string>) => words(list, from, endOfWord(from));
  switch (key) {
    case 'type': return value(withShort(data.entityTypes.map(full)));
    case 'gamemode': return value(GAME_MODES);
    case 'predicate': return value((data.ids.predicate ?? []).map(full));
    case 'sort': return value(SORTS);
    case 'tag': return value(data.project.tags);
    case 'team': return value(data.project.teams);
    case 'name': return value(data.project.holders);
    case 'limit': return value(['1']);
    case 'scores': {
      // {objective=range, ...}
      const brace = raw.lastIndexOf('{');
      if (brace < 0) return words(['{}'], from, endOfWord(from));
      const inner = raw.slice(brace + 1);
      const comma = inner.lastIndexOf(',');
      const part = inner.slice(comma + 1);
      if (part.includes('=')) return [];
      const keyStart = at + equals + 1 + brace + 1 + comma + 1 + (part.length - part.trimStart().length);
      return words(data.project.objectives, keyStart, endOfWord(keyStart), '=');
    }
  }
  return [];
}

// ---------- commands ----------

const PARSER_WORDS: Record<string, string[]> = {
  'brigadier:bool': ['true', 'false'],
  gamemode: GAME_MODES,
  entity_anchor: ['eyes', 'feet'],
  color: ['black', 'dark_blue', 'dark_green', 'dark_aqua', 'dark_red', 'dark_purple', 'gold', 'gray', 'dark_gray', 'blue', 'green', 'aqua', 'red', 'light_purple', 'yellow', 'white', 'reset'],
  operation: ['=', '+=', '-=', '*=', '/=', '%=', '<', '>', '><'],
  swizzle: ['x', 'y', 'z', 'xy', 'xz', 'yz', 'xyz'],
  heightmap: ['world_surface', 'motion_blocking', 'motion_blocking_no_leaves', 'ocean_floor'],
  template_mirror: ['none', 'front_back', 'left_right'],
  template_rotation: ['none', 'clockwise_90', '180', 'counterclockwise_90'],
  scoreboard_slot: ['list', 'sidebar', 'below_name', 'sidebar.team.red'],
  objective_criteria: ['dummy', 'trigger', 'deathCount', 'playerKillCount', 'totalKillCount', 'health', 'xp', 'level', 'food', 'air', 'armor'],
  vec3: ['~ ~ ~', '^ ^ ^'], block_pos: ['~ ~ ~', '^ ^ ^'], vec2: ['~ ~'], column_pos: ['~ ~'], rotation: ['~ ~'],
  dimension: ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end'],
};
PARSER_WORDS.team_color = PARSER_WORDS.color;

/** What fits an argument; `typed` is what is written of it so far. */
function argumentWords(node: CommandNode, typed: string, data: CompletionData, words: string[]): Completion[] | string[] {
  // Plain words that the project uses for the same.
  if (node.p === 'brigadier:string' && words[0] === 'tag') return data.project.tags;
  if (node.p === 'brigadier:string' && words[0] === 'team' && words[1] !== 'add') return data.project.teams;
  switch (node.p) {
    case 'entity': case 'game_profile': return selectorItems(typed, typed.length, data, false);
    case 'score_holder': return selectorItems(typed, typed.length, data, true);
    case 'objective': return data.project.objectives;
    case 'team': return data.project.teams;
    case 'item_stack': case 'item_predicate': return idList('item', data);
    case 'block_state': case 'block_predicate': return withShort((data.ids.block ?? []).map(full));
    case 'function': return data.project.functions;
    // What such an ID is of is told by the command alone.
    case 'resource_location': { const of = words.includes('template') ? 'structure' : words[0] === 'advancement' || words[0] === 'recipe' ? words[0] : undefined; return of ? (data.ids[of] ?? []).map(full) : []; }
    case 'dimension': return [...(data.ids.dimension ?? []).map(full), ...PARSER_WORDS.dimension];
    case 'loot_table': return (data.ids.loot_table ?? []).map(full);
    case 'loot_predicate': return (data.ids.predicate ?? []).map(full);
    case 'loot_modifier': return (data.ids.item_modifier ?? []).map(full);
    case 'dialog': return idList('dialog', data);
    case 'particle': return withShort((data.ids.particle_type ?? []).map(full));
    case 'uuid': return [randomUuid()];
    case 'resource': case 'resource_key': case 'resource_or_tag': case 'resource_or_tag_key': case 'resource_selector': {
      if (node.g === 'entity_type') return withShort(data.entityTypes.map(full));
      return withShort([...(data.ids[node.g ?? ''] ?? []).map(full), ...(node.p.includes('or_tag') ? (data.ids['tag/' + node.g] ?? []).map((t) => '#' + full(t)) : [])]);
    }
  }
  return PARSER_WORDS[node.p ?? ''] ?? [];
}

function commandItems(text: string, cursor: number, data: CompletionData): Completion[] {
  const { nodes, root } = data.commands;
  const out: Completion[] = [];
  const seen = new Set<string>();
  const endOfText = text.length;
  let budget = 5000;
  const skipSpace = (i: number) => { while (i < text.length && text[i] === ' ') i++; return i; };
  const at = (path: string[]) => {
    let node = nodes[root];
    for (const p of path) node = nodes[node.c?.[p] ?? -1] ?? {};
    return node;
  };
  const add = (items: Completion[]) => {
    for (const item of items) {
      const key = `${item.start} ${item.text}`;
      if (!seen.has(key)) { seen.add(key); out.push(item); }
    }
  };
  /** The literals on the way, from the last command on. */
  const visit = (node: CommandNode, i: number, path: string[]) => {
    if (budget-- <= 0 || i > cursor) return;
    const target = node.r ? at(node.r) : node;
    const isRoot = target === nodes[root];
    const own = isRoot ? [] : path;
    for (const [name, id] of Object.entries(target.c ?? {})) {
      const child = nodes[id];
      if (!child.p) {
        const word = /^\S*/.exec(text.slice(i))![0];
        if (cursor <= i + word.length) add(words([name], i, i + word.length));
        else if (word === name || (isRoot && word === 'minecraft:' + name)) visit(child, skipSpace(i + word.length), [...own, name]);
        continue;
      }
      const end = argumentEnd(text, i, child, endOfText);
      const token = tokenEnd(text, i);
      if (cursor <= (end ?? token)) {
        const typed = text.slice(i, cursor);
        const found = argumentWords(child, typed, data, own);
        // Plain words replace the whole argument; completions of selectors know their own place.
        add(typeof found[0] === 'string' || !found.length ? words(found as string[], i, end ?? token) : shift(found as Completion[], i));
      } else if (end !== undefined) visit(child, skipSpace(end), own);
    }
  };
  visit(nodes[root], skipSpace(0), []);
  return out;
}

// ---------- NBT ----------

function nbtItems(text: string, cursor: number, data: CompletionData, context: Extract<Context, { type: 'nbt' }>): Completion[] {
  const nbt = data.nbt;
  // A storage holds whatever the project put there.
  if (context.storage !== undefined) {
    const paths = data.project.storagePaths[full(context.storage)] ?? data.project.storagePaths[context.storage] ?? [];
    return pathItems(text, cursor, treeOfPaths(paths));
  }
  if (!nbt) return [];
  const struct = (ref: string) => (/^\d+$/.test(ref) ? nbt.structs[Number(ref)] : undefined);
  let rootKeys: Record<string, string> | undefined;
  if (context.block) rootKeys = struct(nbt.blockEntity);
  else {
    const type = entityTypeOf(context.entity ?? '');
    rootKeys = type ? struct(nbt.entity[type] ?? '') : undefined;
    // Not known: what any entity may have.
    rootKeys ??= Object.assign({}, ...Object.values(nbt.entity).map(struct).filter(Boolean));
  }
  return pathItems(text, cursor, { keys: rootKeys ?? {}, child: ref => struct(ref.replace(/^\[/, '')) });
}

function entityTypeOf(selector: string): string | undefined {
  if (/^@[sapr]\b/.test(selector) && !/type\s*=/.test(selector)) return 'player';
  const m = /[[,]\s*type\s*=\s*([a-z0-9_:./-]+)/.exec(selector);
  return m ? m[1].replace(/^minecraft:/, '') : undefined;
}

interface Tree { keys: Record<string, string>; child(ref: string): Record<string, string> | undefined }

/** The paths the project wrote as a tree of keys. */
function treeOfPaths(paths: string[]): Tree {
  const nodes: Record<string, string>[] = [{}];
  for (const path of paths) {
    let node = 0;
    for (const name of path.split(/[.[\]{}]+/).filter(n => n && !/^-?\d+$/.test(n))) {
      const ref = nodes[node][name];
      if (ref) node = Number(ref);
      else node = Number(nodes[node][name] = String(nodes.push({}) - 1));
    }
  }
  return { keys: nodes[0], child: ref => nodes[Number(ref)] };
}

/** Follows the names written before the one at the cursor. */
function pathItems(text: string, cursor: number, tree: Tree): Completion[] {
  const before = text.slice(0, cursor);
  const start = before.length - /[^.[\]{}]*$/.exec(before)![0].length;
  let keys: Record<string, string> | undefined = tree.keys;
  for (const name of before.slice(0, start).split(/[.]|\[[^\]]*\]|\{[^}]*\}/).filter(Boolean)) {
    const ref: string | undefined = keys?.[name.replace(/^["']|["']$/g, '')];
    keys = ref ? tree.child(ref) : undefined;
  }
  const end = start + /^[^.[\]{} ]*/.exec(text.slice(start))![0].length;
  return words(Object.keys(keys ?? {}), start, end);
}

// ---------- written out ----------

/** Keys of the object that the cursor is in, at the top level only with `top`. */
function objectKeys(text: string, cursor: number, keys: string[], top: boolean): Completion[] {
  const where = keyPlace(text, cursor);
  if (!where || (top && where.depth !== 1)) return [];
  return keys.map(k => ({ label: k, filter: k, start: where.start, end: where.end, text: `"${k}": `, cursor: k.length + 4 }));
}

/** Where a key of an object is being written; undefined elsewhere. */
function keyPlace(text: string, cursor: number): { start: number; end: number; depth: number } | undefined {
  let depth = 0, quote = '', last = '', start = 0;
  for (let i = 0; i < cursor; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) { quote = ''; last = 'value'; }
      continue;
    }
    if (c === '"' || c === "'") { quote = c; if (last === '{' || last === ',') start = i; continue; }
    if (/\s/.test(c)) continue;
    if (c === '{' || c === '[') { depth++; last = c; start = i + 1; }
    else if (c === '}' || c === ']') { depth--; last = 'value'; }
    else if (c === ',') { last = ','; start = i + 1; }
    else if (c === ':') last = ':';
    else if (last === '{' || last === ',') { start = i; last = 'key'; }
  }
  // Still in the quotes of a key, or in a word that is one.
  const writingKey = (quote && (text.slice(start, start + 1) === quote)) || last === 'key' || last === '{' || last === ',';
  if (!writingKey || depth < 1) return undefined;
  while (start < cursor && /\s/.test(text[start])) start++;
  const end = cursor + /^[^\s,:{}[\]]*["']?/.exec(text.slice(cursor))![0].length;
  return { start, end, depth };
}

const TEXT_KEYS = ['text', 'translate', 'with', 'fallback', 'score', 'selector', 'separator', 'keybind', 'nbt', 'block', 'entity', 'storage', 'interpret',
  'extra', 'color', 'font', 'bold', 'italic', 'underlined', 'strikethrough', 'obfuscated', 'insertion', 'type', 'source'];

function componentItems(text: string, cursor: number, data: CompletionData): Completion[] {
  const since = (v: string) => compareVersions(data.version, v) >= 0;
  const keys = [
    ...TEXT_KEYS,
    ...(since('1.21.4') ? ['shadow_color'] : []),
    ...(since('1.21.5') ? ['click_event', 'hover_event'] : ['clickEvent', 'hoverEvent']),
    ...(since('1.21.9') ? ['object', 'sprite', 'atlas', 'player', 'hat'] : []),
    ...(since('26.1') ? ['plain'] : []),
  ];
  // The value of a color.
  const m = /["']?color["']?\s*:\s*["']?([a-z_]*)$/.exec(text.slice(0, cursor));
  if (m) {
    const start = cursor - m[1].length;
    return words(PARSER_WORDS.color.filter(c => c !== 'reset'), start, start + /^[a-z_]*/.exec(text.slice(start))![0].length);
  }
  return objectKeys(text, cursor, keys, false);
}
