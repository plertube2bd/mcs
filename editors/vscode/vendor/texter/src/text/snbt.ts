/**
 * Reads the values a text component can be written with: JSON, and the SNBT
 * accepted since 1.21.5. Writing always produces JSON syntax, which both accept.
 */

/** `at` is the range it was read from. */
export type Value = { at?: [number, number] } & (
  | { t: 'string'; v: string }
  /** Numbers, booleans, null and typed arrays, kept exactly as written. */
  | { t: 'raw'; raw: string }
  | { t: 'list'; items: Value[] }
  | { t: 'object'; entries: [string, Value][] });

export class SyntaxProblem extends Error {
  readonly offset: number;
  constructor(message: string, offset: number) {
    super(message);
    this.offset = offset;
  }
}

const BARE = /[A-Za-z0-9_.+-]/;
const NUMBER = /^[+-]?(\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(e[+-]?\d+)?([us]?[bsil]|[fd])?$/i;
const HEX_OR_BIN = /^[+-]?0(x[\da-f_]+?|b[01_]+?)([us]?[bsil])?$/i;

/** Whether $(name) may stand for a value, as in a macro line of a function. Most text that is read is the editor's own. */
let macros = true;

/** Reads with or without macros for the time of `read`. */
export function withMacros<T>(allowed: boolean, read: () => T): T {
  const before = macros;
  macros = allowed;
  try {
    return read();
  } finally {
    macros = before;
  }
}

export function parseValue(text: string, start = 0): { value: Value; end: number } {
  let i = start;
  const fail = (message: string): never => { throw new SyntaxProblem(message, i); };
  const space = () => { while (i < text.length && /\s/.test(text[i])) i++; };

  function value(depth: number): Value {
    if (depth > 512) fail('too deep');
    space();
    const from = i;
    const v = bareValue(depth);
    v.at = [from, i];
    return v;
  }

  function bareValue(depth: number): Value {
    const c = text[i];
    if (c === '"' || c === "'") return { t: 'string', v: quoted() };
    if (c === '{') return object(depth);
    if (c === '[') return list(depth);
    // A macro puts in whatever it holds, so it is kept as it is.
    if (macros && c === '$' && text[i + 1] === '(') {
      const end = text.indexOf(')', i);
      if (end < 0) fail('unterminated macro');
      const raw = text.slice(i, end + 1);
      i = end + 1;
      return { t: 'raw', raw };
    }
    const word = bare();
    if (word === '') fail('value expected');
    if (word === 'true' || word === 'false' || word === 'null' || NUMBER.test(word) || HEX_OR_BIN.test(word)) return { t: 'raw', raw: word };
    return { t: 'string', v: word };
  }

  function bare(): string {
    const from = i;
    while (i < text.length && BARE.test(text[i])) i++;
    return text.slice(from, i);
  }

  function object(depth: number): Value {
    i++;
    const entries: [string, Value][] = [];
    for (;;) {
      space();
      if (text[i] === '}') { i++; return { t: 'object', entries }; }
      const key = text[i] === '"' || text[i] === "'" ? quoted() : bare();
      if (key === '') fail('name expected');
      space();
      if (text[i] !== ':') fail('colon expected');
      i++;
      const v = value(depth + 1);
      // Later duplicates win, as in the game.
      const existing = entries.find(e => e[0] === key);
      if (existing) existing[1] = v; else entries.push([key, v]);
      space();
      if (text[i] === ',') i++;
      else if (text[i] !== '}') fail('comma expected');
    }
  }

  function list(depth: number): Value {
    const from = i;
    i++;
    if (/^[BIL];/.test(text.slice(i, i + 2))) {
      const close = text.indexOf(']', i);
      if (close < 0) fail('] expected');
      i = close + 1;
      return { t: 'raw', raw: text.slice(from, i) };
    }
    const items: Value[] = [];
    for (;;) {
      space();
      if (text[i] === ']') { i++; return { t: 'list', items }; }
      items.push(value(depth + 1));
      space();
      if (text[i] === ',') i++;
      else if (text[i] !== ']') fail('comma expected');
    }
  }

  function quoted(): string {
    const quote = text[i++];
    let out = '';
    for (;;) {
      if (i >= text.length) fail('closing quote expected');
      const c = text[i++];
      if (c === quote) return out;
      if (c !== '\\') { out += c; continue; }
      const e = text[i++];
      switch (e) {
        case 'n': out += '\n'; break;
        case 't': out += '\t'; break;
        case 'r': out += '\r'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 's': out += ' '; break;
        case '\\': case '/': case '"': case "'": out += e; break;
        case 'x': out += hex(2); break;
        case 'u': out += hex(4); break;
        case 'U': out += hex(8); break;
        default: i--; fail('unknown escape');
      }
    }
  }

  function hex(digits: number): string {
    const h = text.slice(i, i + digits);
    const code = parseInt(h, 16);
    if (h.length < digits || !/^[\da-f]+$/i.test(h) || code > 0x10ffff) fail('bad escape');
    i += digits;
    return digits === 8 ? String.fromCodePoint(code) : String.fromCharCode(code);
  }

  const result = value(0);
  return { value: result, end: i };
}

export function writeValue(value: Value): string {
  switch (value.t) {
    case 'string': return JSON.stringify(value.v);
    case 'raw': return value.raw;
    case 'list': return '[' + value.items.map(writeValue).join(',') + ']';
    case 'object': return '{' + value.entries.map(([k, v]) => JSON.stringify(k) + ':' + writeValue(v)).join(',') + '}';
  }
}
