import { parseValue, writeValue, type Value } from './snbt.ts';
import { LATEST, SINCE, supports, type Feature } from './versions.ts';

/** The content types a text component can hold besides formatted text, and their forms. */

export type Kind = 'Translate' | 'Score' | 'Selector' | 'Keybind' | 'Block' | 'Entity' | 'Storage' | 'Atlas' | 'Player';

export interface Field {
  /** Property name; "score.name" is inside an object. */
  name: string;
  label: 'key' | 'fallback' | 'arguments' | 'holder' | 'objective' | 'selector' | 'separator' | 'keybind'
    | 'path' | 'position' | 'entity' | 'storage' | 'interpret' | 'plain' | 'atlas' | 'sprite' | 'player' | 'hat';
  /**
   * string: plain text. component: plain text, or a component's source.
   * list: one component per line. profile: a name, or an object's source.
   */
  type: 'string' | 'component' | 'list' | 'profile' | 'bool';
  required?: boolean;
  /** The game's default, for yes/no fields. Left out of the output when unchanged. */
  default?: boolean;
  placeholder?: string;
  since?: Feature;
}

export type Values = Record<string, string | boolean>;

const separator: Field = { name: 'separator', label: 'separator', type: 'component' };
const nbt: Field[] = [{ name: 'nbt', label: 'path', type: 'string', required: true, placeholder: 'Items[0].id' }];
const nbtOptions: Field[] = [
  { name: 'interpret', label: 'interpret', type: 'bool', default: false },
  { name: 'plain', label: 'plain', type: 'bool', default: false, since: 'fallbacks' },
  separator,
];

export const KINDS: Record<Kind, Field[]> = {
  Translate: [
    { name: 'translate', label: 'key', type: 'string', required: true, placeholder: 'block.minecraft.stone' },
    { name: 'fallback', label: 'fallback', type: 'string' },
    { name: 'with', label: 'arguments', type: 'list' },
  ],
  Score: [
    { name: 'score.name', label: 'holder', type: 'string', required: true, placeholder: '@s' },
    { name: 'score.objective', label: 'objective', type: 'string', required: true },
  ],
  Selector: [{ name: 'selector', label: 'selector', type: 'string', required: true, placeholder: '@a' }, separator],
  Keybind: [{ name: 'keybind', label: 'keybind', type: 'string', required: true, placeholder: 'key.jump' }],
  Block: [{ name: 'block', label: 'position', type: 'string', required: true, placeholder: '~ ~ ~' }, ...nbt, ...nbtOptions],
  Entity: [{ name: 'entity', label: 'entity', type: 'string', required: true, placeholder: '@s' }, ...nbt, ...nbtOptions],
  Storage: [{ name: 'storage', label: 'storage', type: 'string', required: true, placeholder: 'namespace:name' }, ...nbt, ...nbtOptions],
  Atlas: [
    { name: 'sprite', label: 'sprite', type: 'string', required: true, placeholder: 'block/emerald_block' },
    { name: 'atlas', label: 'atlas', type: 'string', placeholder: 'minecraft:blocks' },
    { name: 'fallback', label: 'fallback', type: 'component', since: 'fallbacks' },
  ],
  Player: [
    { name: 'player', label: 'player', type: 'profile', required: true },
    { name: 'hat', label: 'hat', type: 'bool', default: true },
    { name: 'fallback', label: 'fallback', type: 'component', since: 'fallbacks' },
  ],
};

const KIND_SINCE: Partial<Record<Kind, Feature>> = { Atlas: 'objects', Player: 'objects' };

/** The first version that has this kind, when the given one does not. */
export function kindMissing(kind: Kind, version: string): string | undefined {
  const feature = KIND_SINCE[kind];
  return feature && !supports(version, feature) ? SINCE[feature] : undefined;
}

export const fieldsOf = (kind: Kind, version: string) => KINDS[kind].filter(f => !f.since || supports(version, f.since));

/** Written first so the game never has to guess the type. */
const OBJECT: Partial<Record<Kind, string>> = { Atlas: 'atlas', Player: 'player' };

type Entries = [string, Value][];

function parseMembers(source: string): Entries {
  const { value } = parseValue('{' + source + '}');
  return value.t === 'object' ? value.entries : [];
}

function kindOf(entries: Entries): Kind | undefined {
  const get = (name: string) => entries.find(e => e[0] === name)?.[1];
  const has = (name: string) => get(name) !== undefined;
  const text = (name: string) => { const v = get(name); return v?.t === 'string' ? v.v : undefined; };
  // The same order in which the game looks.
  if (has('translate')) return 'Translate';
  if (has('score')) return 'Score';
  if (has('selector')) return 'Selector';
  if (has('keybind')) return 'Keybind';
  if (has('nbt')) {
    const named = ({ entity: 'Entity', block: 'Block', storage: 'Storage' } as Record<string, Kind>)[text('source') ?? ''];
    return named ?? (has('entity') ? 'Entity' : has('block') ? 'Block' : has('storage') ? 'Storage' : undefined);
  }
  if (text('object') === 'player' || (!has('object') && has('player'))) return 'Player';
  if (has('sprite')) return 'Atlas';
  return undefined;
}

/** Form values of an existing component, or undefined when no form fits it. */
export function readContent(source: string): { kind: Kind; values: Values } | undefined {
  let entries: Entries;
  try { entries = parseMembers(source); } catch { return undefined; }
  const kind = kindOf(entries);
  if (!kind) return undefined;
  const values: Values = {};
  for (const field of KINDS[kind]) {
    const value = lookup(entries, field.name);
    if (field.type === 'bool') values[field.name] = value?.t === 'raw' ? /^(true|1b?)$/i.test(value.raw) : field.default!;
    else if (!value) values[field.name] = '';
    else if (field.type === 'list') values[field.name] = value.t === 'list' ? value.items.map(showComponent).join('\n') : showComponent(value);
    else if (field.type === 'component' || field.type === 'profile') values[field.name] = showComponent(value);
    else values[field.name] = value.t === 'string' ? value.v : writeValue(value);
  }
  return { kind, values };
}

/** Builds the members of a component. Properties the form does not cover are kept from the original. */
export function writeContent(kind: Kind, values: Values, original = '', version = LATEST): string {
  // Properties the version does not have are like any other the form does not cover.
  const fields = fieldsOf(kind, version);
  const before = original ? parseMembers(original) : [];
  const entries: Entries = [];
  const object = OBJECT[kind];
  if (object) entries.push(['object', { t: 'string', v: object }]);
  for (const field of fields) {
    const value = toValue(field, values[field.name]);
    if (!value) continue;
    const [outer, inner] = field.name.split('.');
    if (!inner) {
      entries.push([outer, value]);
      continue;
    }
    let parent = entries.find(e => e[0] === outer)?.[1];
    if (!parent) {
      parent = { t: 'object', entries: [] };
      entries.push([outer, parent]);
      const old = before.find(e => e[0] === outer)?.[1];
      const covered = fields.map(f => f.name);
      if (old?.t === 'object') parent.entries.push(...old.entries.filter(e => !covered.includes(`${outer}.${e[0]}`)));
    }
    if (parent.t === 'object') parent.entries.push([inner, value]);
  }
  const covered = new Set(fields.map(f => f.name.split('.')[0]));
  if (object) covered.add('object');
  entries.push(...before.filter(e => !covered.has(e[0])));
  return writeValue({ t: 'object', entries }).slice(1, -1);
}

/** Short text for the chip that stands for a component on the page. */
export function contentLabel(source: string): string {
  const content = readContent(source);
  if (!content) return source.length > 40 ? source.slice(0, 40) + '…' : source;
  const { kind, values } = content;
  const main = kind === 'Score' ? `${values['score.name']} ${values['score.objective']}` : values[KINDS[kind][0].name];
  const path = values.nbt ? ' ' + values.nbt : '';
  return `${kind}: ${main}${path}`;
}

function lookup(entries: Entries, name: string): Value | undefined {
  const [outer, inner] = name.split('.');
  const value = entries.find(e => e[0] === outer)?.[1];
  if (!inner) return value;
  return value?.t === 'object' ? value.entries.find(e => e[0] === inner)?.[1] : undefined;
}

function toValue(field: Field, input: string | boolean | undefined): Value | undefined {
  if (field.type === 'bool') return input === field.default ? undefined : { t: 'raw', raw: String(!!input) };
  const text = String(input ?? '');
  if (field.type === 'list') {
    const lines = text.replace(/\n+$/, '');
    return lines === '' ? undefined : { t: 'list', items: lines.split('\n').map(l => readComponent(l, '{["')) };
  }
  if (text === '') return undefined;
  if (field.type === 'component') return readComponent(text, '{["');
  if (field.type === 'profile') return readComponent(text, '{');
  return { t: 'string', v: text };
}

/** Plain words are text; complete source starting with one of the given characters is taken as such. */
function readComponent(text: string, starts: string): Value {
  const trimmed = text.trim();
  if (trimmed && starts.includes(trimmed[0])) {
    try {
      const { value, end } = parseValue(trimmed);
      if (end === trimmed.length) return value;
    } catch { /* just text */ }
  }
  return { t: 'string', v: text };
}

function showComponent(value: Value): string {
  if (value.t !== 'string') return writeValue(value);
  // Quoted only when the bare text would read back as something else.
  return /^\s*[{["]/.test(value.v) || value.v.includes('\n') || value.v === '' ? JSON.stringify(value.v) : value.v;
}
