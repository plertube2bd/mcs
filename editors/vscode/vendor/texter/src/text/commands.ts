import { pageRange, type CommandNode, type PageRange, type Schema, type Type } from './schema.ts';
import { parseValue, type Value } from './snbt.ts';
import { supports } from './versions.ts';

/** Finds the text components in one command, following the game's own command tree. */

export interface CommandSpot {
  label: string;
  /** Offsets in the command. */
  start: number;
  end: number;
  /** Undefined when it is unreadable; null when it has not been written yet. */
  value?: Value | null;
  /** A list of components that are edited together, one per line. */
  lines?: boolean;
  /** The component is in a string, or each line of it is. */
  quoted?: boolean;
  /** Not known to be text, but may be edited as such when asked to; "inner" when it is part of another one. */
  loose?: 'outer' | 'inner';
  /** It is a page of a written book. */
  page?: PageRange;
}

interface Arg { name: string; parser?: string; start: number; end: number }

/** Resource folder that each parser accepts written out in place. */
const INLINE_RESOURCE: Record<string, string> = {
  dialog: 'dialog', loot_table: 'loot_table', loot_modifier: 'item_modifier', loot_predicate: 'predicate',
  slot_source: 'slot_source', feature: 'worldgen/feature',
  context_float_provider: 'context_float_provider', context_int_provider: 'context_int_provider',
};
const ANY_ENTITY: Type = { d: 'entity', i: ['%fallback'] };
const ANY_BLOCK_ENTITY: Type = { d: 'block_entity', i: ['%fallback'] };
const ITEM_ENTITY: Type = { d: 'entity', i: ['item'] };

export function findInCommand(text: string, schema: Schema): CommandSpot[] {
  const args = matchCommand(text, schema);
  const spots: CommandSpot[] = [];
  args.forEach((arg, i) => readArgument(text, schema, args, i, spots));
  return spots;
}

// ---------- matching the tree ----------

function matchCommand(text: string, schema: Schema): (Arg & { last: boolean })[] {
  const { nodes, root } = schema.definitions.commands;
  const endOfText = text.trimEnd().length;
  let best: { reached: number; args: (Arg & { last: boolean })[] } = { reached: -1, args: [] };
  let budget = 20_000; // a guard; real commands need a few dozen steps

  const skipSpace = (i: number) => { while (i < text.length && /\s/.test(text[i])) i++; return i; };
  const at = (path: string[]): CommandNode => {
    let node = nodes[root];
    for (const p of path) node = nodes[node.c![p]];
    return node;
  };

  /** Returns true when the whole command was matched. */
  const visit = (node: CommandNode, i: number, args: (Arg & { last: boolean })[]): boolean => {
    if (i > best.reached) best = { reached: i, args };
    if (budget-- <= 0) return true;
    if (i >= endOfText) {
      // Nothing written yet, but a component belongs here.
      const next = Object.entries(node.c ?? {}).find(([, id]) => nodes[id].p === 'component');
      if (next && i > 0 && /\s/.test(text[i - 1])) best = { reached: i + 1, args: [...args, { name: next[0], parser: 'component', start: i, end: i, last: true }] };
      return true;
    }
    const target = node.r ? at(node.r) : node;
    const children = Object.entries(target.c ?? {});
    const word = /^\S+/.exec(text.slice(i))?.[0] ?? '';
    const literal = target === nodes[root] ? strip(word) : word;
    // Literals come first, as in the game.
    for (const [name, id] of children) {
      const child = nodes[id];
      if (child.p || name !== literal) continue;
      const end = i + word.length;
      if (visit(child, skipSpace(end), [...args, { name, start: i, end, last: false }])) return true;
    }
    for (const [name, id] of children) {
      const child = nodes[id];
      if (!child.p) continue;
      const end = argumentEnd(text, i, child, endOfText);
      if (end === undefined) continue;
      const last = !child.c && !child.r;
      if (visit(child, skipSpace(end), [...args, { name, parser: child.p, start: i, end, last }])) return true;
    }
    return false;
  };
  visit(nodes[root], skipSpace(0), []);
  return best.args;
}

const COORDINATE = /^(\^|~|[+-]?[\d.]|\$\()/;

export function argumentEnd(text: string, start: number, node: CommandNode, endOfText: number): number | undefined {
  const words = (count: number): number | undefined => {
    let i = start;
    for (let n = 0; n < count; n++) {
      const m = /^(\s*)(\S+)/.exec(text.slice(i));
      if (!m || !COORDINATE.test(m[2])) return undefined;
      i += m[0].length;
    }
    return i;
  };
  const end = tokenEnd(text, start);
  const token = text.slice(start, end);
  const macro = token.includes('$(');
  const check = (ok: boolean) => (ok || macro ? end : undefined);
  switch (node.p) {
    case 'vec3': case 'block_pos': return words(3);
    case 'vec2': case 'column_pos': case 'rotation': return words(2);
    case 'message': return endOfText;
    case 'brigadier:string':
      if (node.q === 'greedy') return endOfText;
      return node.q === 'phrase' && /["']/.test(text[start]) ? quotedEnd(text, start) : end;
    case 'brigadier:bool': return check(token === 'true' || token === 'false');
    case 'brigadier:integer': case 'brigadier:long': return check(/^[+-]?\d+$/.test(token));
    case 'brigadier:float': case 'brigadier:double': return check(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token));
    case 'time': return check(/^[+-]?[\d.]+[dst]?$/.test(token));
    case 'entity': case 'game_profile': return check(/^(@|[\w.+-]+$|")/.test(token));
    case 'component': case 'style': case 'nbt_tag': case 'nbt_compound_tag':
      if (node.p === 'nbt_compound_tag' && text[start] !== '{' && !macro) return undefined;
      try {
        return parseValue(text, start).end;
      } catch {
        // A component is never the wrong choice here, only badly written; take the rest.
        return node.p === 'component' || node.p === 'style' ? (node.c ? end : endOfText) : end;
      }
    default: return end;
  }
}

/** End of a word, where brackets and the quotes inside them may hold spaces. */
export function tokenEnd(text: string, start: number): number {
  let depth = 0;
  let quote = '';
  let i = start;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && (depth || i === start)) quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (!depth && /\s/.test(c)) break;
  }
  return Math.min(i, text.length);
}

function quotedEnd(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length && text[i] !== text[start]) i += text[i] === '\\' ? 2 : 1;
  return Math.min(i + 1, text.length);
}

const strip = (id: string) => id.replace(/^minecraft:/, '');

// ---------- reading arguments ----------

function readArgument(text: string, schema: Schema, args: (Arg & { last: boolean })[], index: number, out: CommandSpot[]) {
  const arg = args[index];
  const source = text.slice(arg.start, arg.end);
  const command = args[0].name;
  const search = (value: Value, type: Type, prefix = '', key?: string, inside = '') => {
    for (const spot of schema.find(value, type, key)) {
      const [start, end] = spot.value.at!;
      out.push({ label: [command, prefix, [inside, spot.path].filter(Boolean).join('.')].filter(Boolean).join(' '), start, end, value: spot.value, lines: spot.lines, quoted: spot.quoted, page: pageRange(spot) });
    }
  };
  const searchAt = (start: number, types: Type[], prefix = '', key?: string) => {
    if (!types.some(t => schema.reaches(t))) return;
    let value: Value;
    try { value = parseValue(text, start).value; } catch { return; }
    for (const t of types) search(value, t, prefix, key);
  };

  switch (arg.parser) {
    case 'component': {
      const literals = args.slice(0, index).filter(a => !a.parser).map(a => a.name);
      // The last command's own words: "title subtitle", without what "execute ... run" put before it.
      const run = literals.lastIndexOf('run');
      const label = literals.slice(run + 1).join(' ');
      if (arg.start === arg.end) {
        out.push({ label, start: arg.start, end: arg.end, value: null });
        return;
      }
      const rest = text.slice(arg.end).trim();
      const stop = arg.last && rest ? text.trimEnd().length : arg.end;
      try {
        const { value, end } = parseValue(text, arg.start);
        // Anything left over means the game would reject it, so do not touch it.
        out.push({ label, start: arg.start, end: stop, value: end === stop ? value : undefined });
      } catch {
        out.push({ label, start: arg.start, end: stop });
      }
      return;
    }
    case 'item_stack': case 'item_predicate':
      readItem(text, schema, arg, command, out);
      return;
    case 'block_state': case 'block_predicate': {
      const m = /^(#?[\w.:/-]+)(\[[^\]]*\])?\{/.exec(source);
      if (m) searchAt(arg.start + m[0].length - 1, [m[1][0] === '#' ? ANY_BLOCK_ENTITY : { d: 'block', i: [m[1]] }]);
      return;
    }
    case 'entity': case 'score_holder': case 'game_profile':
      readSelector(text, arg, searchAt);
      return;
    case 'particle': {
      const m = /^([\w.:/-]+)\{/.exec(source);
      if (m) searchAt(arg.start + m[0].length - 1, [{ d: 'particle', i: [m[1]] }]);
      return;
    }
    case 'nbt_compound_tag': case 'nbt_tag':
      if (inStorage(args, index)) {
        const steps = dataSteps(text, args, index);
        const inside = steps && componentSteps(steps);
        if (inside) searchAt(arg.start, schema.follow(ITEM_ENTITY, ['Item', 'components', ...inside]), '', dataKey(text, args, index));
        else {
          let value: Value;
          try { value = parseValue(text, arg.start).value; } catch { return; }
          for (const { path, components } of itemsIn(value)) {
            for (const type of schema.follow(ITEM_ENTITY, ['Item', 'components'])) search(components, type, '', undefined, path);
          }
          // The object of "merge" is the storage itself, never a component.
          const merge = ownArgs(args, index)[1]?.name === 'merge';
          for (const spot of looseIn(value, text, !supports(schema.definitions.version, 'snbt'), merge)) {
            out.push({ ...spot, label: [command, spot.label].filter(Boolean).join(' ') });
          }
        }
        return;
      }
      searchAt(arg.start, dataTypes(text, schema, args, index), '', dataKey(text, args, index));
      return;
    default: {
      const folder = INLINE_RESOURCE[arg.parser ?? ''];
      const type = folder && schema.resource(folder);
      if (type && /^[{[]/.test(source)) searchAt(arg.start, [{ u: [type, { l: type }] }]);
    }
  }
}

/** What an NBT argument holds, judged by the arguments before it. */
function dataTypes(text: string, schema: Schema, args: Arg[], index: number): Type[] {
  const own = ownArgs(args, index);
  const command = own[0]?.name;
  if (command === 'summon') {
    const entity = own.find(a => a.parser);
    return entity ? [{ d: 'entity', i: [text.slice(entity.start, entity.end)] }] : [];
  }
  if (command !== 'data') return [];
  const action = own[1]?.name;
  const target: Type | undefined = ({ entity: ANY_ENTITY, block: ANY_BLOCK_ENTITY } as Record<string, Type>)[own[2]?.name];
  if (target === undefined) return [];
  if (action === 'merge') return [target];
  const steps = dataSteps(text, args, index);
  return steps ? schema.follow(target, steps) : [];
}

/** The words of the last command before an argument, without what "execute ... run" put before it. */
function ownArgs(args: Arg[], index: number): Arg[] {
  const before = args.slice(0, index);
  return before.slice(before.map(a => a.name).lastIndexOf('run') + 1);
}

/** Where "data modify" writes its value, as the steps of its NBT path. */
function dataSteps(text: string, args: Arg[], index: number): (string | null)[] | undefined {
  const own = ownArgs(args, index);
  const path = own.find(a => a.parser === 'nbt_path');
  const steps = path && pathSteps(text.slice(path.start, path.end));
  if (steps && own.some(a => !a.parser && ['append', 'prepend', 'insert'].includes(a.name))) steps.push(null);
  return steps;
}

/** Whether an NBT argument is written to command storage. */
function inStorage(args: Arg[], index: number): boolean {
  const own = ownArgs(args, index);
  return own[0]?.name === 'data' && !own[2]?.parser && own[2]?.name === 'storage';
}

/** The steps after the "components" of an item, when a path leads into them. */
function componentSteps(steps: (string | null)[]): (string | null)[] | undefined {
  const i = steps.indexOf('components');
  return i < 0 ? undefined : steps.slice(i + 1);
}

/**
 * The components of the items in a value of command storage. It can hold anything,
 * so only what looks like an item is taken: an object with an object named "components".
 */
function* itemsIn(value: Value, path = ''): Generator<{ path: string; components: Value }> {
  if (value.t === 'list') for (const [i, item] of value.items.entries()) yield* itemsIn(item, `${path}[${i}]`);
  if (value.t !== 'object') return;
  for (const [key, child] of value.entries) {
    const inside = path ? `${path}.${key}` : key;
    if (key === 'components' && child.t === 'object') yield { path: inside, components: child };
    else yield* itemsIn(child, inside);
  }
}

/** The keys of a text component, in every version. */
const TEXT_KEYS = new Set([
  'type', 'text', 'translate', 'fallback', 'with', 'score', 'selector', 'separator', 'keybind', 'nbt', 'source', 'block', 'entity', 'storage',
  'interpret', 'plain', 'object', 'atlas', 'sprite', 'player', 'hat', 'extra', 'color', 'shadow_color', 'font', 'insertion',
  'bold', 'italic', 'underlined', 'strikethrough', 'obfuscated', 'click_event', 'hover_event', 'clickEvent', 'hoverEvent',
]);
const TEXT_CONTENT = ['text', 'translate', 'selector', 'keybind', 'nbt', 'sprite'];
/** An ID with its namespace, which is no text to show. */
const NAMESPACED = /^#?[a-z0-9_.-]+:[a-z0-9_./-]+$/;

/** An object, or a list with one, that has all the looks of a component. */
function isWritten(v: Value): boolean {
  if (v.t === 'object') {
    // {score:5,player:"x"} is data of the pack.
    const content = v.entries.some(([key, c]) => (c.t === 'string' && TEXT_CONTENT.includes(key)) || (c.t === 'object' && (key === 'score' || key === 'player'))
      || (key === 'player' && v.entries.some(e => e[0] === 'object')) || (key === 'text' && c.t === 'raw' && c.raw.startsWith('$(')));
    return content && v.entries.every(e => TEXT_KEYS.has(e[0]));
  }
  return v.t === 'list' && v.items.some(i => i.t !== 'string') && v.items.every(i => i.t === 'string' || (i.t === 'object' && isWritten(i)));
}

/** Whether a string holds a component, as storages did before 1.21.5. */
function holdsWritten(text: string): boolean {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    const { value, end } = parseValue(text);
    return !text.slice(end).trim() && isWritten(value);
  } catch {
    return false;
  }
}

/**
 * The text in a value of command storage: what is written as a component, and strings in quotes, which are only
 * text if the user says so. Items are left out, as their text is known. `old`: components have to be strings.
 */
function* looseIn(value: Value, text: string, old: boolean, root = false, path = '', loose: 'outer' | 'inner' = 'outer'): Generator<CommandSpot> {
  const [start, end] = value.at!;
  if (value.t === 'string') {
    if (/["']/.test(text[start]) && !NAMESPACED.test(value.v)) {
      const written = holdsWritten(value.v);
      yield { label: path, start, end, value, quoted: old || written, loose: old && written && loose === 'outer' ? undefined : loose };
    }
    return;
  }
  if (!root && !old && isWritten(value)) {
    yield { label: path, start, end, value, loose: loose === 'outer' ? undefined : loose };
    // The parts too: one that is being edited stays found when it makes what is around it look like a component.
    loose = 'inner';
  }
  if (value.t === 'list') for (const [i, item] of value.items.entries()) yield* looseIn(item, text, old, false, `${path}[${i}]`, loose);
  if (value.t !== 'object') return;
  const item = value.entries.some(([key, v]) => key === 'components' && v.t === 'object');
  for (const [key, child] of value.entries) {
    if (item && (key === 'components' || key === 'id')) continue;
    yield* looseIn(child, text, old, false, path ? `${path}.${key}` : key, loose);
  }
}

/** The field that "data modify ... set value" writes to. */
function dataKey(text: string, args: Arg[], index: number): string | undefined {
  if (!args.slice(0, index).some(a => !a.parser && a.name === 'set')) return undefined;
  const path = args.slice(0, index).reverse().find(a => a.parser === 'nbt_path');
  return (path && pathSteps(text.slice(path.start, path.end))?.pop()) ?? undefined;
}

/** Field names of an NBT path; null for a list element. */
function pathSteps(path: string): (string | null)[] | undefined {
  const steps: (string | null)[] = [];
  let i = 0;
  while (i < path.length) {
    const c = path[i];
    if (c === '.') i++;
    else if (c === '[') {
      steps.push(null);
      i = bracketEnd(path, i);
    } else if (c === '{') {
      i = bracketEnd(path, i); // a filter
    } else if (c === '"' || c === "'") {
      const end = quotedEnd(path, i);
      try {
        const { value } = parseValue(path, i);
        if (value.t === 'string') steps.push(value.v);
      } catch { return undefined; }
      i = end;
    } else {
      const m = /^[^.[\]{}"']+/.exec(path.slice(i));
      if (!m) return undefined;
      steps.push(m[0]);
      i += m[0].length;
    }
  }
  return steps;
}

function bracketEnd(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") i = quotedEnd(text, i) - 1;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return i + 1;
  }
  return text.length;
}

/** id[component=value,predicate~value|...,!removed] */
function readItem(text: string, schema: Schema, arg: Arg, command: string, out: CommandSpot[]) {
  const open = /^[^[{\s]*\[/.exec(text.slice(arg.start, arg.end));
  if (!open) return;
  let i = arg.start + open[0].length;
  while (i < arg.end) {
    const m = /^[\s,|]*(!?)\s*([\w.:/-]+|\*)?\s*([=~])?\s*/.exec(text.slice(i, arg.end))!;
    i += m[0].length;
    if (!m[3] || !m[2]) {
      if (i >= arg.end || text[i] === ']' || m[0] === '') return;
      continue;
    }
    const key = strip(m[2]);
    const type: Type = { d: m[3] === '=' ? 'data_component' : 'data_component_predicate', i: [key] };
    try {
      const { value, end } = parseValue(text, i);
      for (const spot of schema.find(value, type, key)) {
        out.push({ label: [command, spot.path ? `${key}.${spot.path}`.replace('.[', '[') : key].join(' '), start: spot.value.at![0], end: spot.value.at![1], value: spot.value, lines: spot.lines, quoted: spot.quoted, page: pageRange(spot) });
      }
      i = end;
    } catch {
      // Show the error only where the whole value is a text component.
      if (['T', 'J'].includes(schema.definitions.registries.data_component?.[key] as string) && m[3] === '=') {
        out.push({ label: `${command} ${key}`, start: i, end: Math.max(i, arg.end - (text[arg.end - 1] === ']' ? 1 : 0)) });
      }
      return;
    }
  }
}

/** @e[type=...,nbt={...}] */
function readSelector(text: string, arg: Arg, searchAt: (start: number, types: Type[], prefix?: string) => void) {
  const open = /^@\w\[/.exec(text.slice(arg.start, arg.end));
  if (!open) return;
  let entity: Type = ANY_ENTITY;
  const data: number[] = [];
  let i = arg.start + open[0].length;
  while (i < arg.end) {
    const m = /^[\s,]*([\w]+)\s*=\s*(!?)\s*/.exec(text.slice(i, arg.end));
    if (!m) break;
    i += m[0].length;
    if (m[1] === 'nbt') data.push(i);
    const start = i;
    let depth = 0;
    for (; i < arg.end; i++) {
      const c = text[i];
      if (c === '"' || c === "'") i = quotedEnd(text, i) - 1;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') { if (depth-- === 0) break; }
      else if (c === ',' && depth === 0) break;
    }
    const value = text.slice(start, i).trim();
    if (m[1] === 'type' && !m[2] && /^[\w.:/-]+$/.test(value)) entity = { d: 'entity', i: [value] };
  }
  for (const start of data) searchAt(start, [entity], '@nbt');
}
