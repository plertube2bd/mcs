import { parseValue } from './snbt.ts';
import { compareVersions } from './versions.ts';

/**
 * What the game refuses when it reads a text component: then the whole file or function is not loaded.
 * Found by reading components with the game itself, 1.20.5 to 26.3; see test/validity.test.ts.
 */

/** From these on, the game reads the values below when it reads the component, and refuses wrong ones. */
const STRICT = {
  /** The selector of Selector. */
  selector: '1.21.2',
  /** The rest must be empty after a selector, a position or an NBT path; the entity of Entity, positions and paths are read. */
  whole: '26.1',
};

class Wrong extends Error {}

/** Reads a value the way the game's command reader does. */
class Reader {
  at = 0;
  constructor(readonly text: string) {}
  canRead(n = 1) { return this.at + n <= this.text.length; }
  peek(n = 0) { return this.text[this.at + n]; }
  skip(n = 1) { this.at += n; }
  skipSpace() { while (this.canRead() && /\s/.test(this.peek())) this.skip(); }
  expect(c: string) {
    if (this.peek() !== c) throw new Wrong(c);
    this.skip();
  }
  /** Letters, digits and _ - . + */
  unquoted(): string {
    const start = this.at;
    while (this.canRead() && /[0-9A-Za-z_\-.+]/.test(this.peek())) this.skip();
    return this.text.slice(start, this.at);
  }
  quoted(): string {
    const quote = this.peek();
    this.skip();
    let out = '';
    for (;;) {
      if (!this.canRead()) throw new Wrong('unclosed');
      const c = this.peek();
      this.skip();
      if (c === quote) return out;
      if (c === '\\') {
        const e = this.peek();
        if (e !== quote && e !== '\\') throw new Wrong('escape');
        out += e;
        this.skip();
      } else out += c;
    }
  }
  string(): string {
    return this.peek() === '"' || this.peek() === "'" ? this.quoted() : this.unquoted();
  }
  /** Digits, - and . as a number reader takes them. */
  numberText(): string {
    const start = this.at;
    while (this.canRead() && /[0-9.-]/.test(this.peek())) this.skip();
    return this.text.slice(start, this.at);
  }
  int(): number {
    const n = javaInt(this.numberText());
    if (n === undefined) throw new Wrong('int');
    return n;
  }
  double(): number {
    const n = javaDouble(this.numberText());
    if (n === undefined) throw new Wrong('double');
    return n;
  }
  boolean(): boolean {
    const s = this.string();
    if (s !== 'true' && s !== 'false') throw new Wrong('boolean');
    return s === 'true';
  }
  /** A resource location: reads what may be in one, then checks it. */
  id(): string {
    const start = this.at;
    while (this.canRead() && /[0-9a-z_\-.:/]/.test(this.peek())) this.skip();
    const id = this.text.slice(start, this.at);
    if (!isId(id)) throw new Wrong('id');
    return id;
  }
}

function javaInt(text: string): number | undefined {
  if (!/^[+-]?\d+$/.test(text)) return undefined;
  const n = Number(text);
  return n >= -2147483648 && n <= 2147483647 ? n : undefined;
}
function javaDouble(text: string): number | undefined {
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : undefined;
}

/** namespace:path; both may be empty. */
export function isId(id: string): boolean {
  const parts = id.split(':');
  if (parts.length > 2) return false;
  const [namespace, path] = parts.length === 2 ? parts : ['minecraft', parts[0]];
  return /^[a-z0-9_.-]*$/.test(namespace) && /^[a-z0-9_.\-/]*$/.test(path);
}

// ---------- ranges ----------

/** min, min..max, ..max or min.. */
function range(r: Reader, read: (text: string) => number | undefined): [number | undefined, number | undefined] {
  if (!r.canRead()) throw new Wrong('range');
  const part = () => {
    const start = r.at;
    while (r.canRead() && (/[0-9-]/.test(r.peek()) || (r.peek() === '.' && r.peek(1) !== '.'))) r.skip();
    const text = r.text.slice(start, r.at);
    if (text === '') return undefined;
    const n = read(text);
    if (n === undefined) throw new Wrong('number');
    return n;
  };
  const min = part();
  let max = min;
  if (r.peek() === '.' && r.peek(1) === '.') {
    r.skip(2);
    max = part();
  }
  if (min === undefined && max === undefined) throw new Wrong('empty range');
  if (min !== undefined && max !== undefined && min > max) throw new Wrong('swapped');
  return [min, max];
}

// ---------- selectors ----------

interface Selector {
  version: string;
  entityTypes?: Set<string>;
  current: boolean;
  limited: boolean;
  sorted: boolean;
  typeLimited: boolean;
  typeNot: boolean;
  set: Set<string>;
}

const GAME_MODES = ['survival', 'creative', 'adventure', 'spectator'];
const SORTS = ['nearest', 'furthest', 'random', 'arbitrary'];

function negated(r: Reader): boolean {
  r.skipSpace();
  if (r.peek() !== '!') return false;
  r.skip();
  r.skipSpace();
  return true;
}

function option(r: Reader, s: Selector, key: string) {
  const once = (name: string) => {
    if (s.set.has(name)) throw new Wrong('twice');
    s.set.add(name);
  };
  /** Several that are not, but only one that is. */
  const equals = (name: string) => {
    const not = negated(r);
    if (s.set.has(name + '=')) throw new Wrong('twice');
    if (s.set.has(name + '!') && !not) throw new Wrong('after not');
    s.set.add(name + (not ? '!' : '='));
  };
  switch (key) {
    case 'name':
      equals('name');
      r.string();
      return;
    case 'distance': {
      once(key);
      if (range(r, javaDouble).some(n => n !== undefined && n < 0)) throw new Wrong('negative');
      return;
    }
    case 'level': {
      once(key);
      if (range(r, javaInt).some(n => n !== undefined && n < 0)) throw new Wrong('negative');
      return;
    }
    case 'x': case 'y': case 'z': case 'dx': case 'dy': case 'dz':
      once(key);
      r.double();
      return;
    case 'x_rotation': case 'y_rotation':
      once(key);
      range(r, javaDouble);
      return;
    case 'limit':
      if (s.current || s.limited) throw new Wrong('not here');
      s.limited = true;
      if (r.int() < 1) throw new Wrong('limit');
      return;
    case 'sort':
      if (s.current || s.sorted) throw new Wrong('not here');
      s.sorted = true;
      if (!SORTS.includes(r.unquoted())) throw new Wrong('sort');
      return;
    case 'gamemode':
      equals('gamemode');
      if (!GAME_MODES.includes(r.unquoted())) throw new Wrong('gamemode');
      return;
    case 'team':
      equals('team');
      r.unquoted();
      return;
    case 'type': {
      if (s.typeLimited) throw new Wrong('not here');
      const not = negated(r);
      if (s.typeNot && !not) throw new Wrong('after not');
      if (not) s.typeNot = true;
      else s.typeLimited = true;
      if (r.peek() === '#') {
        r.skip();
        r.id();
      } else {
        const id = r.id();
        const name = id.includes(':') ? id : 'minecraft:' + id;
        if (s.entityTypes && !(name.startsWith('minecraft:') && s.entityTypes.has(name.slice(10)))) throw new Wrong('entity type');
      }
      return;
    }
    case 'tag':
      negated(r);
      r.unquoted();
      return;
    case 'nbt': {
      negated(r);
      if (r.peek() !== '{') throw new Wrong('compound');
      try {
        r.at = parseValue(r.text, r.at).end;
      } catch {
        throw new Wrong('snbt');
      }
      return;
    }
    case 'scores':
      once(key);
      r.expect('{');
      r.skipSpace();
      while (r.canRead() && r.peek() !== '}') {
        r.skipSpace();
        r.unquoted();
        r.skipSpace();
        r.expect('=');
        r.skipSpace();
        range(r, javaInt);
        r.skipSpace();
        if (r.peek() === ',') r.skip();
      }
      r.expect('}');
      return;
    case 'advancements':
      once(key);
      r.expect('{');
      r.skipSpace();
      while (r.canRead() && r.peek() !== '}') {
        r.skipSpace();
        r.id();
        r.skipSpace();
        r.expect('=');
        r.skipSpace();
        if (r.peek() === '{') {
          r.skip();
          r.skipSpace();
          while (r.canRead() && r.peek() !== '}') {
            r.skipSpace();
            r.unquoted();
            r.skipSpace();
            r.expect('=');
            r.skipSpace();
            r.boolean();
            r.skipSpace();
            if (r.peek() === ',') r.skip();
          }
          r.expect('}');
        } else r.boolean();
        r.skipSpace();
        if (r.peek() === ',') r.skip();
      }
      r.expect('}');
      return;
    case 'predicate':
      negated(r);
      r.id();
      return;
    default:
      throw new Wrong('unknown option');
  }
}

/** Reads a selector, a name or a UUID; returns where it ended. */
function selector(r: Reader, version: string, entityTypes?: Set<string>) {
  if (r.peek() !== '@') {
    const name = r.string();
    if (!isUuid(name) && (name === '' || name.length > 16)) throw new Wrong('name');
    return;
  }
  r.skip();
  const kind = r.peek();
  const kinds = compareVersions(version, '1.21') >= 0 ? 'parsen' : 'parse';
  if (!kind || !kinds.includes(kind)) throw new Wrong('selector');
  r.skip();
  const players = 'apr'.includes(kind);
  const s: Selector = {
    version, entityTypes, current: kind === 's', limited: false, sorted: false,
    // Since 26.2, players may be asked for by type, too.
    typeLimited: players && compareVersions(version, '26.2') < 0, typeNot: false, set: new Set(),
  };
  if (r.peek() !== '[') return;
  r.skip();
  r.skipSpace();
  while (r.canRead() && r.peek() !== ']') {
    r.skipSpace();
    const key = r.string();
    r.skipSpace();
    r.expect('=');
    r.skipSpace();
    option(r, s, key);
    r.skipSpace();
    if (r.peek() === ',') r.skip();
    else if (r.peek() !== ']') throw new Wrong('expected end');
  }
  r.expect(']');
}

function isUuid(text: string): boolean {
  return /^[0-9a-f]{1,8}-[0-9a-f]{1,4}-[0-9a-f]{1,4}-[0-9a-f]{1,4}-[0-9a-f]{1,12}$/i.test(text);
}

// ---------- NBT paths and positions ----------

function nbtPath(r: Reader) {
  let first = true;
  while (r.canRead() && r.peek() !== ' ') {
    const c = r.peek();
    if (c === '{') {
      if (!first) throw new Wrong('filter');
      compound(r);
    } else if (c === '[') {
      r.skip();
      const inside = r.peek();
      if (inside === '{') {
        compound(r);
        r.expect(']');
      } else if (inside === ']') r.skip();
      else {
        r.int();
        r.expect(']');
      }
    } else {
      if (c === '"' || c === "'") r.quoted();
      else {
        const start = r.at;
        while (r.canRead() && !' "\'[].{}'.includes(r.peek())) r.skip();
        if (r.at === start) throw new Wrong('name');
      }
      if (r.peek() === '{') compound(r);
    }
    first = false;
    if (r.canRead()) {
      const next = r.peek();
      if (next !== ' ' && next !== '[' && next !== '{') r.expect('.');
    }
  }
}

function compound(r: Reader) {
  try {
    const { value, end } = parseValue(r.text, r.at);
    if (value.t !== 'object') throw new Wrong('compound');
    r.at = end;
  } catch {
    throw new Wrong('compound');
  }
}

function blockPos(r: Reader) {
  const local = r.peek() === '^';
  for (let i = 0; i < 3; i++) {
    if (i) r.expect(' ');
    const sign = r.peek();
    if ((sign === '^') !== local) throw new Wrong('mixed');
    if (sign === '^' || sign === '~') {
      r.skip();
      // Relative ones may have a fraction.
      if (r.canRead() && r.peek() !== ' ') r.double();
    } else r.int();
  }
}

// ---------- the parts of a component ----------

/** Runs a reader over a value; with `whole`, nothing may follow. */
function reads(text: string, read: (r: Reader) => void, whole: boolean): boolean {
  const r = new Reader(text);
  try {
    read(r);
    return !whole || !r.canRead();
  } catch (e) {
    if (e instanceof Wrong) return false;
    throw e;
  }
}

const since = (version: string, from: string) => compareVersions(version, from) >= 0;
/** A function macro fills it in later; it cannot be judged now. */
const macro = (text: string) => text.includes('$(');

export const isSelector = (text: string, version: string, entityTypes?: Set<string>) =>
  macro(text) || reads(text, r => selector(r, version, entityTypes), since(version, STRICT.whole));
export const isNbtPath = (text: string) => macro(text) || reads(text, nbtPath, true);
export const isBlockPos = (text: string) => macro(text) || reads(text, blockPos, true);

/** Player names: up to 16 characters of printable ASCII, no spaces. */
export const isPlayerName = (name: string) => name.length <= 16 && /^[\x21-\x7e]*$/.test(name);

export type Problem = 'selector' | 'entity' | 'position' | 'path' | 'storage' | 'atlas' | 'sprite' | 'player' | 'plainAndInterpret';

/** What makes the game refuse a content, by the values of its form. */
export function problemsOf(kind: string, values: Record<string, string | boolean>, version: string, entityTypes?: Set<string>): Problem[] {
  const text = (name: string) => String(values[name] ?? '');
  const problems: Problem[] = [];
  const add = (problem: Problem, wrong: boolean) => { if (wrong) problems.push(problem); };
  const strict = since(version, STRICT.whole);
  switch (kind) {
    case 'Selector':
      add('selector', since(version, STRICT.selector) && !isSelector(text('selector'), version, entityTypes));
      break;
    case 'Entity':
      add('entity', strict && !isSelector(text('entity'), version, entityTypes));
      break;
    case 'Block':
      add('position', strict && !isBlockPos(text('block')));
      break;
    case 'Storage':
      add('storage', !isId(text('storage')));
      break;
    case 'Atlas':
      add('atlas', !isId(text('atlas')));
      add('sprite', !isId(text('sprite')));
      break;
    case 'Player':
      add('player', !playerValid(text('player')));
      break;
  }
  if (['Entity', 'Block', 'Storage'].includes(kind)) {
    add('path', strict && !isNbtPath(text('nbt')));
    add('plainAndInterpret', strict && values.plain === true && values.interpret === true);
  }
  return problems;
}

/** A name, or a profile written out. */
function playerValid(source: string): boolean {
  if (!source.trim().startsWith('{')) return isPlayerName(source);
  try {
    const { value } = parseValue(source.trim());
    if (value.t !== 'object') return false;
    for (const [key, v] of value.entries) {
      if (key === 'name' && (v.t !== 'string' || !isPlayerName(v.v))) return false;
      if (key === 'id' && v.t !== 'raw' && v.t !== 'list') return false;
      if (key === 'model' && (v.t !== 'string' || !['slim', 'wide'].includes(v.v))) return false;
      if (['texture', 'cape', 'elytra'].includes(key) && (v.t !== 'string' || !isId(v.v))) return false;
    }
    return true;
  } catch {
    return false;
  }
}
