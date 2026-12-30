/**
 * Density functions as a formula: what is arithmetic is written as in a calculator, and everything else is a block in
 * brackets, such as `[Noise: hills] * 0.5`. A formula that is read gives the same functions that it was written from.
 */
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { kindOf, make, read, type Form } from './core.ts';

export interface Written { text: string; /** The blocks in it, by what is in the brackets. */ blocks: Map<string, Val> }
export type FormulaError = { code: 'end' | 'unexpected' | 'block' | 'function' | 'values' | 'missing'; at: number; what: string };

/** Functions with one value. */
const ONE = ['abs', 'sqrt', 'log', 'sign', 'reciprocal', 'invert', 'squeeze', 'half_negative', 'quarter_negative'];
/** Those that change nothing of a value, but keep it: written too, so that what is in them can be read. */
const KEPT = ['cache', 'cache_once', 'cache_2d', 'flat_cache', 'cache_all_in_cell', 'blend_density'];
const ROUND = ['floor', 'ceil', 'round', 'truncate'];
export const CALLS = ['abs', 'sqrt', 'cbrt', ...ONE.slice(2), ...ROUND, 'min', 'max', 'clamp', 'lerp'];
const SIGN: Record<string, [string, number]> = { add: ['+', 1], sub: ['-', 1], mul: ['*', 2], div: ['/', 2] };

/** Whether a function is never below 0, as far as can be told from its kind. */
function positive(v: Val): boolean {
  const kind = kindOf(v), part = (key: string) => (isObj(v) ? read(v, key, 'new') ?? 0 : 0);
  if (kind === 'constant') return (num(isObj(v) ? part('value') : v) ?? 0) >= 0;
  if (kind === 'clamp') return (num(part('min')) ?? 0) >= 0;
  if (kind === 'max') return positive(part('left')) || positive(part('right'));
  if (['add', 'mul', 'min'].includes(kind)) return positive(part('left')) && positive(part('right'));
  return ['abs', 'square', 'sqrt'].includes(kind);
}
const third = (v: Val | undefined) => kindOf(v) === 'constant' && Math.abs((num(isObj(v) ? read(v, 'value', 'new') : v) ?? 0) - 1 / 3) < 1e-6;
/**
 * The game has no cube root, and its power of a value below 0 is no number. So it is the power of the value without its
 * sign, times the sign: the value is there twice, and both are the same. `paths`: where it is.
 */
export function cbrtOf(v: Val): { value: Val; paths: Path[] } | undefined {
  if (!isObj(v)) return undefined;
  if (kindOf(v) === 'pow') return third(v.exponent) && v.base !== undefined && positive(v.base) ? { value: v.base, paths: [['base']] } : undefined;
  const { left: a, right: b } = v, inner = isObj(b) && isObj(b.base) ? b.base : undefined;
  if (kindOf(v) !== 'mul' || kindOf(a) !== 'sign' || !isObj(a) || a.input === undefined || !isObj(b) || kindOf(b) !== 'pow' || !third(b.exponent) || kindOf(inner) !== 'abs') return undefined;
  return JSON.stringify(a.input) === JSON.stringify(inner!.input) ? { value: a.input, paths: [['left', 'input'], ['right', 'base', 'input']] } : undefined;
}
/** After something at `path` was changed in the value of a cube root, the other one of the two is made the same. */
export function mirror(before: Val, after: Val, path: Path): Val {
  let out = after;
  for (let n = path.length; n >= 0; n--) {
    const at = path.slice(0, n), old = get(before, at), paths = old === undefined ? undefined : cbrtOf(old)?.paths;
    if (paths?.length !== 2) continue;
    const rest = JSON.stringify(path.slice(n)).slice(0, -1), i = paths.findIndex((p) => (rest + ',').startsWith(JSON.stringify(p).slice(0, -1) + ','));
    if (i < 0) continue;
    const now = get(out, [...at, ...paths[i]]);
    if (now !== undefined) out = set(out, [...at, ...paths[1 - i]], clone(now));
  }
  return out;
}

/** `label`: what a block is called. */
export function print(node: Val, form: Form, label: (v: Val) => string): Written {
  const blocks = new Map<string, Val>();
  const block = (v: Val): string => {
    if (typeof v === 'string') return `[${v.includes(':') ? v : 'minecraft:' + v}]`;
    const name = label(v).replace(/[[\]\n]/g, ' ').trim();
    let key = name;
    for (let i = 2; blocks.has(key); i++) key = `${name} ${i}`;
    blocks.set(key, v);
    return `[${key}]`;
  };
  /** Its text, and how tightly it holds together: 1 sums, 2 products, 3 a sign, 4 a power, 5 one thing. */
  const write = (v: Val): [string, number] => {
    const kind = kindOf(v), part = (key: string) => (isObj(v) ? read(v, key, form) ?? 0 : 0), at = (x: Val, least: number) => { const [t, p] = write(x); return p < least ? `(${t})` : t; };
    if (kind === 'constant') { const n = num(isObj(v) ? part('value') : v) ?? 0; return [String(n), n < 0 || Object.is(n, -0) ? 3 : 5]; }
    const root = cbrtOf(v);
    if (root) return [`cbrt(${write(root.value)[0]})`, 5];
    if (SIGN[kind]) { const [sign, p] = SIGN[kind]; return [`${at(part('left'), p)} ${sign} ${at(part('right'), p + 1)}`, p]; }
    // -(5) is not the number -5.
    if (kind === 'negate') { const x = part('input'); return ['-' + (kindOf(x) === 'constant' ? `(${write(x)[0]})` : at(x, 4)), 3]; }
    if (kind === 'square' || kind === 'cube') return [`${at(part('input'), 5)}^${kind === 'square' ? 2 : 3}`, 4];
    if (kind === 'pow' && !['2', '3'].includes(write(part('exponent'))[0])) return [`${at(part('base'), 5)}^${at(part('exponent'), 5)}`, 4];
    if (kind === 'pow') return [`pow(${write(part('base'))[0]}, ${write(part('exponent'))[0]})`, 5];
    if (kind === 'abs') return [`|${write(part('input'))[0]}|`, 5];
    if (ONE.includes(kind) || KEPT.includes(kind)) return [`${kind}(${write(part('input'))[0]})`, 5];
    if (ROUND.includes(kind)) return [`${kind}(${write(part('input'))[0]}${isObj(v) && v.multiple !== undefined ? ', ' + write(v.multiple)[0] : ''})`, 5];
    if (kind === 'min' || kind === 'max') {
      const all: string[] = [];
      let x: Val = v;
      while (kindOf(x) === kind) { all.unshift(write(read(x as Obj, 'right', form) ?? 0)[0]); x = read(x as Obj, 'left', form) ?? 0; }
      return [`${kind}(${[write(x)[0], ...all].join(', ')})`, 5];
    }
    if (kind === 'clamp') return [`clamp(${write(part('input'))[0]}, ${num(part('min')) ?? 0}, ${num(part('max')) ?? 0})`, 5];
    if (kind === 'lerp') return [`lerp(${['alpha', 'first', 'second'].map((k) => write(part(k))[0]).join(', ')})`, 5];
    return [block(v), 5];
  };
  return { text: write(node)[0], blocks };
}

type Token = { t: 'number' | 'name' | 'block' | 'sign' | 'end'; v: string; at: number };
function tokens(text: string): Token[] | FormulaError {
  const out: Token[] = [], re = /\s+|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([a-z_][a-z0-9_]*)|\[([^\]]*)\]|([-+*/^(),|×÷−·])/iy;
  while (re.lastIndex < text.length) {
    const at = re.lastIndex, m = re.exec(text);
    if (!m) return { code: 'unexpected', at, what: text[at] };
    if (m[1]) out.push({ t: 'number', v: m[1], at });
    else if (m[2]) out.push({ t: 'name', v: m[2].toLowerCase(), at });
    else if (m[3] !== undefined) out.push({ t: 'block', v: m[3].trim(), at });
    else if (m[4]) out.push({ t: 'sign', v: ({ '×': '*', '·': '*', '÷': '/', '−': '-' } as Record<string, string>)[m[4]] ?? m[4], at });
  }
  return [...out, { t: 'end', v: '', at: text.length }];
}

/** `has`: whether there is a kind in the version. */
export function parse(text: string, form: Form, blocks: ReadonlyMap<string, Val>, has: (kind: string) => boolean): { node: Val } | { error: FormulaError } {
  const found = tokens(text);
  if (!Array.isArray(found)) return { error: found };
  const list: Token[] = found;
  let i = 0;
  class Stop extends Error { constructor(readonly error: FormulaError) { super(error.code); } }
  const fail = (code: FormulaError['code'], t: Token, what = t.v): never => { throw new Stop({ code: t.t === 'end' && code === 'unexpected' ? 'end' : code, at: t.at, what }); };
  const is = (sign: string) => list[i].t === 'sign' && list[i].v === sign, take = (sign: string) => is(sign) && !!++i, want = (sign: string) => { if (!take(sign)) fail('unexpected', list[i]); };
  /** Made of a kind that there is in this version, or as it was done before it. */
  const build = (kind: string, parts: Val[], t: Token): Val => {
    if (has(kind)) return make(kind, form, parts);
    const [a, b] = parts, minus = (v: Val): Val => (typeof v === 'number' ? -v : make('mul', form, [v, -1]));
    if (kind === 'sub') return make('add', form, [a, minus(b)]);
    if (kind === 'negate') return minus(a);
    if (kind === 'div' && typeof b === 'number' && b) return make('mul', form, [a, 1 / b]);
    if (kind === 'div' && has('invert')) return make('mul', form, [a, make('invert', form, [b])]);
    if (kind === 'reciprocal' && has('invert')) return make('invert', form, [a]);
    return fail('missing', t, kind);
  };
  function sum(): Val { let a = product(); for (;;) { const t = list[i]; if (take('+')) a = build('add', [a, product()], t); else if (take('-')) a = build('sub', [a, product()], t); else return a; } }
  function product(): Val { let a = signed(); for (;;) { const t = list[i]; if (take('*')) a = build('mul', [a, signed()], t); else if (take('/')) a = build('div', [a, signed()], t); else return a; } }
  function signed(): Val {
    const t = list[i];
    if (take('+')) return signed();
    if (!take('-')) return power();
    const n = list[i], after = list[i + 1];
    if (n.t === 'number' && !(after.t === 'sign' && after.v === '^')) { i++; return -Number(n.v); }
    return build('negate', [signed()], t);
  }
  function power(): Val {
    const a = one(), t = list[i];
    if (!take('^')) return a;
    // Only a plain number: what is in parentheses is a function of its own.
    const n = list[i], b = is('-') ? signed() : one();
    if (n.t === 'number' && b === 2) return build('square', [a], t);
    if (n.t === 'number' && b === 3) return build('cube', [a], t);
    return build('pow', [a, b], t);
  }
  function one(): Val {
    const t = list[i++];
    if (t.t === 'number') return Number(t.v);
    if (t.t === 'block') {
      const known = blocks.get(t.v);
      if (known !== undefined) return clone(known);
      if (/^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(t.v)) return t.v.includes(':') ? t.v : 'minecraft:' + t.v;
      return fail('block', t);
    }
    if (t.t === 'sign' && t.v === '(') { const v = sum(); want(')'); return v; }
    // A line where a value begins opens, and the next one after a value closes.
    if (t.t === 'sign' && t.v === '|') { const v = sum(); want('|'); return build('abs', [v], t); }
    if (t.t !== 'name') { i--; return fail('unexpected', t, t.v); }
    const kind = ({ ln: 'log', sgn: 'sign', trunc: 'truncate' } as Record<string, string>)[t.v] ?? t.v;
    if (!CALLS.includes(kind) && !KEPT.includes(kind) && !['pow', 'square', 'cube', 'negate'].includes(kind)) return fail('function', t);
    want('(');
    const args: Val[] = [];
    if (!is(')')) do args.push(sum()); while (take(','));
    want(')');
    const [least, most] = kind === 'min' || kind === 'max' ? [2, Infinity] : ROUND.includes(kind) ? [1, 2] : kind === 'clamp' || kind === 'lerp' ? [3, 3] : kind === 'pow' ? [2, 2] : [1, 1];
    if (args.length < least || args.length > most) return fail('values', t, `${kind} ${least}`);
    if (kind === 'min' || kind === 'max') return args.slice(1).reduce((a, b) => build(kind, [a, b], t), args[0]);
    if (kind === 'cbrt') { const a = args[0]; return positive(a) ? build('pow', [a, 1 / 3], t) : build('mul', [build('sign', [a], t), build('pow', [build('abs', [clone(a)], t), 1 / 3], t)], t); }
    const made = build(kind, args, t);
    if (kind === 'clamp') { if (typeof args[1] !== 'number' || typeof args[2] !== 'number') return fail('values', t, 'clamp 3'); Object.assign(made as Obj, { min: args[1], max: args[2] }); }
    if (ROUND.includes(kind) && args.length === 2) (made as Obj).multiple = args[1];
    return made;
  }
  try {
    const node = sum();
    if (list[i].t !== 'end') fail('unexpected', list[i]);
    return { node };
  } catch (e) {
    if (e instanceof Stop) return { error: e.error };
    throw e;
  }
}
/** Whether a kind is a block in a formula: everything that is not arithmetic. */
export const isBlock = (kind: string) => kind !== 'constant' && !SIGN[kind] && !CALLS.includes(kind) && !KEPT.includes(kind) && !['negate', 'square', 'cube', 'pow'].includes(kind);
/** What a noise or another function is called in short. */
export const shortName = (id: string) => id.split(/[/:]/).pop()!;
