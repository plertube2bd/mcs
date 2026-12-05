import { parseValue, writeValue, type Value } from './snbt.ts';
import { LATEST, supports, type Feature } from './versions.ts';

/** Click and hover events: their actions, and the forms that edit them. */

export type EventKind = 'click' | 'hover';

export interface EventField {
  name: string;
  label: 'url' | 'command' | 'copy' | 'page' | 'dialog' | 'customId' | 'payload' | 'hoverText' | 'item' | 'count' | 'components' | 'entityType' | 'uuid' | 'entityName';
  /**
   * id: trimmed text. string: text as typed. integer: 1 or more. any: text, or a value's source.
   * ref: an ID, or an object's source. object: an object's source. uuid: text, or a list's source.
   * text: the source of a text component.
   */
  type: 'id' | 'string' | 'integer' | 'any' | 'ref' | 'object' | 'uuid' | 'text';
  required?: boolean;
  placeholder?: string;
  /** Commands that needed a slash before 1.21.5. */
  slash?: boolean;
}

export const EVENTS: Record<EventKind, Record<string, EventField[]>> = {
  click: {
    run_command: [{ name: 'command', label: 'command', type: 'string', required: true, placeholder: '/say hi', slash: true }],
    suggest_command: [{ name: 'command', label: 'command', type: 'string', required: true, placeholder: '/msg @p ' }],
    open_url: [{ name: 'url', label: 'url', type: 'id', required: true, placeholder: 'https://example.com' }],
    copy_to_clipboard: [{ name: 'value', label: 'copy', type: 'string', required: true }],
    change_page: [{ name: 'page', label: 'page', type: 'integer', required: true, placeholder: '1' }],
    show_dialog: [{ name: 'dialog', label: 'dialog', type: 'ref', required: true, placeholder: 'namespace:name' }],
    custom: [
      { name: 'id', label: 'customId', type: 'id', required: true, placeholder: 'namespace:name' },
      { name: 'payload', label: 'payload', type: 'any' },
    ],
  },
  hover: {
    show_text: [{ name: 'value', label: 'hoverText', type: 'text', required: true }],
    show_item: [
      { name: 'id', label: 'item', type: 'id', required: true, placeholder: 'minecraft:stone' },
      { name: 'count', label: 'count', type: 'integer' },
      { name: 'components', label: 'components', type: 'object', placeholder: '{"minecraft:custom_name":"a"}' },
    ],
    show_entity: [
      { name: 'id', label: 'entityType', type: 'id', required: true, placeholder: 'minecraft:pig' },
      { name: 'uuid', label: 'uuid', type: 'uuid', required: true, placeholder: '00000000-0000-0000-0000-000000000000' },
      { name: 'name', label: 'entityName', type: 'text' },
    ],
  },
};

const ACTION_SINCE: Record<string, Feature> = { show_dialog: 'dialogs', custom: 'dialogs' };

export const actionsOf = (kind: EventKind, version: string) =>
  Object.keys(EVENTS[kind]).filter(a => !ACTION_SINCE[a] || supports(version, ACTION_SINCE[a]));

type Entries = [string, Value][];
type Obj = Extract<Value, { t: 'object' }>;
export type EventValues = Record<string, string>;

const strip = (id: string) => id.replace(/^minecraft:/, '');

function parseObject(source: string): Obj | undefined {
  const value = parseAll(source);
  return value?.t === 'object' ? value : undefined;
}

function parseAll(source: string): Value | undefined {
  try {
    const { value, end } = parseValue(source);
    return source.slice(end).trim() === '' ? value : undefined;
  } catch {
    return undefined;
  }
}

const find = (entries: Entries, key: string) => entries.find(e => e[0] === key)?.[1];
const text = (v: Value | undefined) => (v?.t === 'string' ? v.v : undefined);

/** Form values of an event, or undefined when no form fits it. */
export function readEvent(kind: EventKind, source: string): { action: string; values: EventValues } | undefined {
  const entries = parseObject(source)?.entries;
  const action = strip(text(entries && find(entries, 'action')) ?? '');
  const fields = Object.hasOwn(EVENTS[kind], action) ? EVENTS[kind][action] : undefined;
  if (!entries || !fields) return undefined;
  const values: EventValues = {};
  for (const field of fields) {
    const value = find(entries, field.name);
    if (!value) values[field.name] = '';
    else if (field.type === 'text') values[field.name] = writeValue(value);
    else if (value.t !== 'string') values[field.name] = writeValue(value);
    // Text that would read back as something else keeps its quotes.
    else values[field.name] = field.type === 'any' && parseAll(value.v) ? JSON.stringify(value.v) : value.v;
  }
  return { action, values };
}

/** What is wrong with a value, if anything. */
export function checkEvent(field: EventField, value: string, version = LATEST): 'required' | 'needsSlash' | 'badUrl' | 'badInteger' | 'badValue' | undefined {
  const trimmed = value.trim();
  if ((field.type === 'string' ? value : trimmed) === '') return field.required ? 'required' : undefined;
  if (field.slash && value[0] !== '/' && !supports(version, 'snbt')) return 'needsSlash';
  if (field.label === 'url' && !/^https?:\/\/[^\s/]+/i.test(trimmed)) return 'badUrl';
  if (field.type === 'integer' && !/^[1-9]\d{0,8}$/.test(trimmed)) return 'badInteger';
  if (field.type === 'object' && !parseObject(trimmed)) return 'badValue';
  if (field.type === 'ref' && trimmed[0] === '{' && !parseObject(trimmed)) return 'badValue';
  if (field.type === 'uuid' && !/^[\da-f]{1,8}(-[\da-f]{1,4}){3}-[\da-f]{1,12}$/i.test(trimmed) && !/^\[.*\]$/.test(trimmed)) return 'badValue';
  if ((field.type === 'uuid' || field.type === 'text') && trimmed[0] === '[' && !parseAll(trimmed)) return 'badValue';
  return undefined;
}

/** Builds an event from checked values. Other properties of an original with the same action are kept. */
export function writeEvent(kind: EventKind, action: string, values: EventValues, original?: string): string {
  const fields = EVENTS[kind][action];
  const entries: Entries = [['action', { t: 'string', v: action }]];
  for (const field of fields) {
    const value = toValue(field, values[field.name] ?? '');
    if (value) entries.push([field.name, value]);
  }
  const before = original ? parseObject(original)?.entries ?? [] : [];
  if (strip(text(find(before, 'action')) ?? '') === action) {
    const covered = new Set(['action', ...fields.map(f => f.name)]);
    entries.push(...before.filter(e => !covered.has(e[0])));
  }
  return writeValue({ t: 'object', entries });
}

function toValue(field: EventField, input: string): Value | undefined {
  const trimmed = input.trim();
  if (field.type === 'string') return input === '' ? undefined : { t: 'string', v: input };
  if (trimmed === '') return undefined;
  switch (field.type) {
    case 'integer': return { t: 'raw', raw: trimmed };
    case 'any': return parseAll(trimmed) ?? { t: 'string', v: input };
    case 'object': case 'text': return parseAll(trimmed);
    case 'ref': case 'uuid': return '{['.includes(trimmed[0]) ? parseAll(trimmed) : { t: 'string', v: trimmed };
    default: return { t: 'string', v: trimmed };
  }
}

/** Names before 1.21.5, when the contents were also arranged differently. */
export const LEGACY: Record<EventKind, string> = { click: 'clickEvent', hover: 'hoverEvent' };

/** Rewrites an event of the old format, as far as it can be. */
export function upgradeEvent(kind: EventKind, source: string): string | undefined {
  const entries = parseObject(source)?.entries;
  if (!entries) return undefined;
  const action = strip(text(find(entries, 'action')) ?? '');
  // Other than text, an old "value" is data in yet another format.
  const value = find(entries, 'contents') ?? (kind === 'click' || action === 'show_text' ? find(entries, 'value') : undefined);
  if (!value) return undefined;
  const out = (...members: Entries) => writeValue({ t: 'object', entries: [['action', { t: 'string', v: action }], ...members] });
  if (kind === 'click') {
    const name = ({ run_command: 'command', suggest_command: 'command', open_url: 'url', copy_to_clipboard: 'value', change_page: 'page' } as Record<string, string>)[action];
    if (!name) return undefined;
    if (name !== 'page') return out([name, value]);
    const page = text(value) ?? (value.t === 'raw' ? value.raw : '');
    return /^\d+$/.test(page) ? out([name, { t: 'raw', raw: page }]) : undefined;
  }
  if (action === 'show_text') return out(['value', value]);
  if (action === 'show_item') return value.t === 'string' ? out(['id', value]) : value.t === 'object' ? out(...value.entries) : undefined;
  if (action === 'show_entity' && value.t === 'object') {
    const rename: Record<string, string> = { type: 'id', id: 'uuid' };
    return out(...value.entries.map(([k, v]): [string, Value] => [rename[k] ?? k, v]));
  }
  return undefined;
}

/** Rewrites an event to the old format; undefined when that did not have it. */
export function downgradeEvent(kind: EventKind, source: string): string | undefined {
  const entries = parseObject(source)?.entries;
  if (!entries) return undefined;
  const action = strip(text(find(entries, 'action')) ?? '');
  const out = (name: string, value: Value | undefined) =>
    value && writeValue({ t: 'object', entries: [['action', { t: 'string', v: action }], [name, value]] });
  if (kind === 'click') {
    const name = ({ run_command: 'command', suggest_command: 'command', open_url: 'url', copy_to_clipboard: 'value', change_page: 'page' } as Record<string, string>)[action];
    const value = name ? find(entries, name) : undefined;
    return out('value', value?.t === 'raw' ? { t: 'string', v: value.raw } : value);
  }
  if (action === 'show_text') return out('contents', find(entries, 'value'));
  const members = entries.filter(([k]) => k !== 'action');
  if (action === 'show_item') return out('contents', { t: 'object', entries: members });
  if (action === 'show_entity') {
    const rename: Record<string, string> = { id: 'type', uuid: 'id' };
    return out('contents', { t: 'object', entries: members.map(([k, v]): [string, Value] => [rename[k] ?? k, v]) });
  }
  return undefined;
}

/** Members of a component that hold other components. */
const NESTED = new Set(['extra', 'with', 'separator', 'fallback']);
const KIND_OF: Record<string, EventKind> = { clickEvent: 'click', hoverEvent: 'hover', click_event: 'click', hover_event: 'hover' };

/** Rewrites all events in a component, also those in the text they show, from the format before 1.21.5. */
export function upgradeText(value: Value): Value {
  if (value.t === 'list') return { ...value, items: value.items.map(upgradeText) };
  if (value.t !== 'object') return value;
  const legacy = new Set(value.entries.map(e => e[0]));
  return {
    ...value,
    entries: value.entries.flatMap(([key, v]): Entries => {
      const kind = KIND_OF[key];
      if (!kind) return [[key, NESTED.has(key) ? upgradeText(v) : v]];
      // The game only takes the old name.
      if (key !== LEGACY[kind]) return legacy.has(LEGACY[kind]) ? [] : [[key, v]];
      const event = upgradeEvent(kind, writeValue(v));
      return event === undefined ? [[key, v]] : [[kind + '_event', inEvent(parseValue(event).value, upgradeText)]];
    }),
  };
}

/** The other way around. Events that the old format does not have are kept, but mean nothing there. */
export function downgradeText(value: Value): Value {
  if (value.t === 'list') return { ...value, items: value.items.map(downgradeText) };
  if (value.t !== 'object') return value;
  return {
    ...value,
    entries: value.entries.map(([key, v]): [string, Value] => {
      const kind = KIND_OF[key];
      if (!kind || key === LEGACY[kind]) return [key, NESTED.has(key) ? downgradeText(v) : v];
      const event = downgradeEvent(kind, writeValue(inEvent(v, downgradeText)));
      return event === undefined ? [key, v] : [LEGACY[kind], parseValue(event).value];
    }),
  };
}

/** Changes the text that an event of the new format shows. */
function inEvent(event: Value, change: (text: Value) => Value): Value {
  if (event.t !== 'object') return event;
  const action = strip(text(find(event.entries, 'action')) ?? '');
  const name = action === 'show_text' ? 'value' : action === 'show_entity' ? 'name' : undefined;
  return { ...event, entries: event.entries.map(([k, v]): [string, Value] => [k, k === name ? change(v) : v]) };
}

/** One line that says what an event does. */
export function eventLabel(kind: EventKind, source: string): string {
  const event = readEvent(kind, source);
  if (!event) return source;
  const first = event.values[EVENTS[kind][event.action][0].name];
  return `${event.action}: ${first}`;
}
