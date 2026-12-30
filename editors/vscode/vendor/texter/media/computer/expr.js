/*
 * Datapack ComputER — expression language.
 *   parse("(2+7)*3")  →  { type: "minecraft:mul", inputs: [{ type: "minecraft:add", inputs: [2, 7] }, 3] }
 *   print(json)       →  "(2 + 7) * 3"
 * Anything that has no text form is written as an inline JSON literal {...}, so print → parse is lossless.
 * Works in the webview (global `CalcExpr`) and in Node (CommonJS).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalcExpr = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const I18n = typeof module === 'object' && module.exports ? require('./i18n.js') : self.CalcI18n;
  const tr = (...a) => I18n.t(...a);

  let prefix = 'minecraft:';
  function setTypePrefix(p) { prefix = p || ''; }
  const T = (n) => prefix + n;
  const strip = (s) => (typeof s === 'string' ? s.replace(/^(#?)minecraft:/, '$1') : s);
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isMacro = (v) => isObj(v) && typeof v.$macro === 'string' && Object.keys(v).length === 1;
  const tname = (n) => (isObj(n) && typeof n.type === 'string' ? strip(n.type) : undefined);

  class ParseError extends Error {
    constructor(msg, pos) { super(msg); this.pos = pos; }
  }

  // ───────────────────────── tokenizer ─────────────────────────
  const IDENT_RE = /^[A-Za-z_#][A-Za-z0-9_.]*(?::(?:[A-Za-z0-9_./]|\$\([A-Za-z0-9_]+\))*)?/;
  const NUM_RE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

  function tokenize(src) {
    const out = [];
    let i = 0;
    const map = { '×': '*', '·': '*', '÷': '/', '−': '-' };
    while (i < src.length) {
      let c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (map[c]) c = map[c];
      const rest = src.slice(i);
      let m;
      if ((m = NUM_RE.exec(rest))) { out.push({ t: 'num', v: Number(m[0]), pos: i, end: i + m[0].length }); i += m[0].length; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1, s = '';
        while (j < src.length && src[j] !== c) {
          if (src[j] === '\\' && j + 1 < src.length) { s += src[j + 1]; j += 2; } else s += src[j++];
        }
        if (j >= src.length) throw new ParseError(tr('p.quoteUnclosed'), i);
        if (c === '"') { try { s = JSON.parse(src.slice(i, j + 1)); } catch (e) { /* keep the simple unescape */ } }
        out.push({ t: 'str', v: s, pos: i, end: j + 1 });
        i = j + 1;
        continue;
      }
      if (c === '{' || c === '[') {
        // inline JSON literal — scan to the matching bracket (respecting strings)
        let depth = 0, j = i, inStr = false;
        for (; j < src.length; j++) {
          const ch = src[j];
          if (inStr) { if (ch === '\\') j++; else if (ch === '"') inStr = false; continue; }
          if (ch === '"') inStr = true;
          else if (ch === '{' || ch === '[') depth++;
          else if (ch === '}' || ch === ']') { depth--; if (depth === 0) break; }
        }
        if (j >= src.length) throw new ParseError(tr('p.jsonUnclosed'), i);
        const text = src.slice(i, j + 1);
        let v;
        try { v = JSON.parse(text); } catch (e) { throw new ParseError(tr('p.jsonError', e.message), i); }
        out.push({ t: 'json', v, pos: i, end: j + 1 });
        i = j + 1;
        continue;
      }
      if (rest.startsWith('$(')) {
        // macro variable $(name) (mcfunction macro lines only)
        const close = rest.indexOf(')');
        if (close < 0) throw new ParseError(tr('p.macroUnclosed'), i);
        const name = rest.slice(2, close);
        if (!/^[A-Za-z0-9_]+$/.test(name)) throw new ParseError(tr('p.macroName', name), i);
        out.push({ t: 'json', v: { $macro: name }, pos: i, end: i + close + 1 });
        i += close + 1;
        continue;
      }
      if ((m = IDENT_RE.exec(rest))) { out.push({ t: 'id', v: m[0], pos: i, end: i + m[0].length }); i += m[0].length; continue; }
      if (rest.startsWith('//')) { out.push({ t: 'op', v: '//', pos: i, end: i + 2 }); i += 2; continue; }
      if ('+-*/%^(),|!'.includes(c)) { out.push({ t: 'op', v: c, pos: i, end: i + 1 }); i++; continue; }
      throw new ParseError(tr('p.unknownChar', src[i]), i);
    }
    out.push({ t: 'eof', pos: src.length, end: src.length });
    return out;
  }

  // ───────────────────────── parser ─────────────────────────
  // AST: { k: 'val', v } | { k: 'id', name, pos } | { k: 'cond', v }  (cond = a predicate made by chance()/not())

  // Function names: the provider type names (from_int, uniform, conditional, …) plus short aliases.
  const UNARY = {
    abs: 'abs', sqrt: 'sqrt', sin: 'sin', cos: 'cos', ceil: 'ceil', floor: 'floor', round: 'round',
    truncate: 'truncate', trunc: 'truncate', negate: 'negate', neg: 'negate',
    from_int: 'from_int', float: 'from_int', from_float: 'from_float', int: 'from_float',
  };
  const AGG = { add: 'add', sum: 'add', mul: 'mul', prod: 'mul', max: 'max', min: 'min', avg: 'avg', length: 'length', len: 'length' };
  const BIN = { sub: 'sub', div: 'div', mod: 'mod', floor_div: 'floor_div', fdiv: 'floor_div', floor_mod: 'floor_mod', fmod: 'floor_mod' };
  const ALIAS = {
    uniform: 'rand', constant: 'const', conditional: 'if', number_dispatcher: 'case', weighted_list: 'pick',
    environment_attribute: 'env', enchantment_level: 'ench',
  };
  const CONSTS = { pi: Math.fround(Math.PI), e: Math.fround(Math.E) };
  const FUNCS = [...Object.keys(UNARY), ...Object.keys(AGG), ...Object.keys(BIN), ...Object.keys(ALIAS),
    'pow', 'rand', 'binomial', 'const', 'if', 'case', 'pick', 'score', 'storage', 'env', 'ench', 'ref', 'chance', 'not'];

  function parse(src) {
    const toks = tokenize(src);
    let p = 0;
    const peek = (o) => toks[p + (o || 0)];
    const next = () => toks[p++];
    const isOp = (v, o) => { const t = peek(o); return t.t === 'op' && t.v === v; };
    const expect = (v) => {
      const t = next();
      if (t.t !== 'op' || t.v !== v) throw new ParseError(t.t === 'eof' ? tr('p.expectedEnd', v) : tr('p.expected', v), t.pos);
      return t;
    };

    const value = (a) => {
      if (a.k === 'val') return a.v;
      if (a.k === 'cond') throw new ParseError(tr('p.condOnly'), a.pos);
      const n = a.name;
      if (n.startsWith('#') || n.includes(':')) return n;
      if (Object.prototype.hasOwnProperty.call(CONSTS, n)) return CONSTS[n];
      throw new ParseError(tr('p.unknownName', n), a.pos);
    };
    const nameOf = (a, what) => {
      if (a.k === 'id') return a.name;
      if (a.k === 'val' && typeof a.v === 'string') return a.v;
      throw new ParseError(tr('p.nameNeeded', tr(what)), a.pos);
    };
    const condOf = (a) => {
      if (a.k === 'cond') return a.v;
      if (a.k === 'id') return a.name;
      if (a.k === 'val' && (typeof a.v === 'string' || isObj(a.v) || Array.isArray(a.v))) return a.v;
      throw new ParseError(tr('p.condNeeded'), a.pos);
    };
    const V = (v, pos) => ({ k: 'val', v, pos });

    function expr() {
      let left = mul();
      let chain = null; // the add node created by this chain (so 1+2+3 → one add)
      while (isOp('+') || isOp('-')) {
        const op = next();
        const right = value(mul());
        if (op.v === '+') {
          if (chain && chain === left.v) chain.inputs.push(right);
          else { chain = { type: T('add'), inputs: [value(left), right] }; left = V(chain, op.pos); }
        } else {
          left = V({ type: T('sub'), left: value(left), right }, op.pos);
          chain = null;
        }
      }
      return left;
    }
    function mul() {
      let left = unary();
      let chain = null;
      while (isOp('*') || isOp('/') || isOp('//') || isOp('%')) {
        const op = next();
        const right = value(unary());
        if (op.v === '*') {
          if (chain && chain === left.v) chain.inputs.push(right);
          else { chain = { type: T('mul'), inputs: [value(left), right] }; left = V(chain, op.pos); }
        } else {
          const t = op.v === '/' ? 'div' : op.v === '//' ? 'floor_div' : 'mod';
          left = V({ type: T(t), left: value(left), right }, op.pos);
          chain = null;
        }
      }
      return left;
    }
    function unary() {
      if (isOp('-')) {
        const op = next();
        // "-5" is a negative number literal unless it is the base of a power ("-2^2" = -(2^2))
        // or of an implicit multiplication ("-2(3)" = -(2·3), "-2sqrt(4)" = -(2·sqrt(4)))
        if (peek().t === 'num' && !isOp('^', 1) && !against(1)) { const n = next(); return V(-n.v, op.pos); }
        return V({ type: T('negate'), input: value(unary()) }, op.pos);
      }
      if (isOp('+')) { next(); return unary(); }
      return implicit();
    }
    /**
     * Implicit multiplication: two values with no operator between them multiply, and bind tighter than * and /.
     * A value right against another one: numbers, pills (game data written as JSON), functions, constants and
     * brackets, on either side; before "(" a space may come between.
     *   5(2) = 5*2,  (5)(2) = 5*2,  8/2(2) = 8/(2*2) = 2,  8/2(2)(2) = 8/(2*2*2) = 1
     *   5sin(5) = 5*sin(5),  sin(5)2 = sin(5)*2,  2pi = 2*pi,  8/2sqrt(4) = 8/(2*sqrt(4)) = 2
     *   [Score][Storage],  2[Score],  [Score]2,  [Score]sin(1),  [Score](1+2),  (1+2)[Score]
     */
    const startsValue = (t) => t.t === 'num' || t.t === 'str' || t.t === 'json' || t.t === 'id' || (t.t === 'op' && t.v === '(');
    const against = (o = 0) => {
      const t = peek(o);
      const before = toks[p + o - 1];
      if (!before || !startsValue(t)) return false;
      if (t.t === 'op') return true;
      return t.pos === before.end;
    };
    function implicit() {
      let left = power();
      let chain = null;
      while (against()) {
        const op = peek();
        const right = value(power());
        if (chain && chain === left.v) chain.inputs.push(right);
        else { chain = { type: T('mul'), inputs: [value(left), right] }; left = V(chain, op.pos); }
      }
      return left;
    }
    function power() {
      const base = atom();
      if (isOp('^')) {
        const op = next();
        // The exponent is only a (signed) power, so 2^2(3) = (2^2)·3 and 2^3^2 = 2^(3^2).
        const exp = value(exponent());
        return V({ type: T('pow'), base: value(base), exponent: exp }, op.pos);
      }
      return base;
    }
    function exponent() {
      if (isOp('-')) {
        const op = next();
        if (peek().t === 'num' && !isOp('^', 1)) { const n = next(); return V(-n.v, op.pos); }
        return V({ type: T('negate'), input: value(exponent()) }, op.pos);
      }
      if (isOp('+')) { next(); return exponent(); }
      return power();
    }
    function atom() {
      const t = next();
      if (t.t === 'num') return V(t.v, t.pos);
      if (t.t === 'str') return V(t.v, t.pos);
      if (t.t === 'json') return V(t.v, t.pos);
      if (t.t === 'op' && t.v === '(') { const e = expr(); expect(')'); return e; }
      if (t.t === 'op' && t.v === '|') { const e = expr(); expect('|'); return V({ type: T('abs'), input: value(e) }, t.pos); }
      if (t.t === 'id') {
        if (isOp('(')) { next(); return call(t); }
        return { k: 'id', name: t.v, pos: t.pos };
      }
      if (t.t === 'eof') throw new ParseError(tr('p.incomplete'), t.pos);
      throw new ParseError(tr('p.notHere', t.v), t.pos);
    }
    function args() {
      const a = [];
      if (isOp(')')) { next(); return a; }
      for (;;) {
        a.push(expr());
        if (isOp(',')) { next(); continue; }
        expect(')');
        return a;
      }
    }
    function call(tok) {
      const name = ALIAS[tok.v] || tok.v;
      const pos = tok.pos;
      const a = args();
      const need = (min, max) => {
        if (a.length < min || a.length > (max ?? min)) {
          const r = max === undefined ? tr('p.count', min) : max === Infinity ? tr('p.countMin', min) : tr('p.countRange', min, max);
          throw new ParseError(tr('p.arity', tok.v, r, a.length), pos);
        }
      };
      if (UNARY[name]) { need(1); return V({ type: T(UNARY[name]), input: value(a[0]) }, pos); }
      if (AGG[name]) {
        need(1, Infinity);
        if (a.length === 1 && a[0].k === 'id' && a[0].name.startsWith('#')) return V({ type: T(AGG[name]), inputs: a[0].name }, pos);
        if (a.length === 1 && a[0].k === 'val' && typeof a[0].v === 'string' && a[0].v.startsWith('#')) return V({ type: T(AGG[name]), inputs: a[0].v }, pos);
        return V({ type: T(AGG[name]), inputs: a.map(value) }, pos);
      }
      if (BIN[name]) { need(2); return V({ type: T(BIN[name]), left: value(a[0]), right: value(a[1]) }, pos); }
      // Providers have no tan, csc, sec or cot: they are written with sin and cos.
      //   tan(x) = sin(x)/cos(x),  cot(x) = cos(x)/sin(x),  sec(x) = 1/cos(x),  csc(x) = 1/sin(x)
      const trig = { tan: ['sin', 'cos'], cot: ['cos', 'sin'], sec: [null, 'cos'], csc: [null, 'sin'] }[name];
      if (trig) {
        need(1);
        const x = value(a[0]);
        const of = (f) => (f ? { type: T(f), input: JSON.parse(JSON.stringify(x)) } : 1);
        return V({ type: T('div'), left: of(trig[0]), right: of(trig[1]) }, pos);
      }
      switch (name) {
        case 'pow': need(2); return V({ type: T('pow'), base: value(a[0]), exponent: value(a[1]) }, pos);
        case 'rand': need(2); return V({ type: T('uniform'), min: value(a[0]), max: value(a[1]) }, pos);
        case 'binomial': need(2); return V({ type: T('binomial'), n: value(a[0]), p: value(a[1]) }, pos);
        case 'const': {
          need(1);
          const v = value(a[0]);
          if (typeof v !== 'number') throw new ParseError(tr('p.constNum'), pos);
          return V({ type: T('constant'), value: v }, pos);
        }
        case 'if': {
          need(2, 3);
          const o = { type: T('conditional'), condition: condOf(a[0]), on_true: value(a[1]) };
          if (a.length === 3) o.on_false = value(a[2]);
          return V(o, pos);
        }
        case 'case': {
          need(2, Infinity);
          const cases = [];
          let i = 0;
          for (; i + 1 < a.length; i += 2) cases.push({ condition: condOf(a[i]), value: value(a[i + 1]) });
          const o = { type: T('number_dispatcher'), cases };
          if (i < a.length) o.default = value(a[i]);
          return V(o, pos);
        }
        case 'pick': {
          if (a.length < 2 || a.length % 2) throw new ParseError(tr('p.pickPairs'), pos);
          const d = [];
          for (let i = 0; i < a.length; i += 2) {
            const w = value(a[i]);
            if (typeof w !== 'number' || w < 0 || !Number.isInteger(w)) throw new ParseError(tr('p.weightInt'), a[i].pos);
            d.push({ weight: w, data: value(a[i + 1]) });
          }
          return V({ type: T('weighted_list'), distribution: d }, pos);
        }
        case 'score': {
          need(2, 3);
          let target;
          if (a[0].k === 'val' && typeof a[0].v === 'string') target = { type: T('fixed'), name: a[0].v };
          else if (a[0].k === 'val' && isObj(a[0].v)) target = a[0].v;
          else target = nameOf(a[0], 'p.what.target');
          const o = { type: T('score'), target, score: nameOf(a[1], 'p.what.objective') };
          if (a.length === 3) o.fallback = value(a[2]);
          return V(o, pos);
        }
        case 'storage': {
          need(2, 3);
          const o = { type: T('storage'), storage: nameOf(a[0], 'p.what.storage'), path: nameOf(a[1], 'p.what.path') };
          if (a.length === 3) o.fallback = value(a[2]);
          return V(o, pos);
        }
        case 'env': need(1); return V({ type: T('environment_attribute'), attribute: nameOf(a[0], 'p.what.attr') }, pos);
        case 'ench': {
          need(1, 2);
          if (a.length === 2) return V({ type: T('enchantment_level'), amount: { type: T('linear'), base: value(a[0]), per_level_above_first: value(a[1]) } }, pos);
          const v = value(a[0]);
          return V({ type: T('enchantment_level'), amount: v }, pos);
        }
        case 'ref': need(1); return V(nameOf(a[0], 'p.what.ref'), pos);
        case 'chance': {
          need(1);
          const v = value(a[0]);
          if (typeof v !== 'number') throw new ParseError(tr('p.chanceNum'), pos);
          return { k: 'cond', v: { type: T('random_chance'), chance: v }, pos };
        }
        case 'not': need(1); return { k: 'cond', v: { type: T('inverted'), term: condOf(a[0]) }, pos };
      }
      throw new ParseError(tr('p.unknownFn', name), pos);
    }

    const r = expr();
    const t = peek();
    // A pill is named by its JSON, shortened, rather than as an object.
    const shown = t.t === 'json' ? (JSON.stringify(t.v).length > 40 ? JSON.stringify(t.v).slice(0, 39) + '…' : JSON.stringify(t.v)) : t.v;
    if (t.t !== 'eof') throw new ParseError(t.t === 'op' && t.v === ')' ? tr('p.strayParen') : tr('p.needOperator', shown), t.pos);
    return value(r);
  }

  // ───────────────────────── printer ─────────────────────────
  function norm(v) {
    if (typeof v === 'string') return strip(v);
    if (typeof v === 'number') return Object.is(v, -0) ? 0 : v;
    if (Array.isArray(v)) return v.map(norm);
    if (isObj(v)) { const o = {}; for (const k of Object.keys(v).sort()) o[k] = norm(v[k]); return o; }
    return v;
  }
  function same(a, b) { return JSON.stringify(norm(a)) === JSON.stringify(norm(b)); }

  function numText(n) {
    if (!isFinite(n)) return null;
    return String(n);
  }
  function idText(s) {
    // bare when it re-tokenizes to the same identifier and is clearly an id (namespace or tag)
    if (typeof s === 'string' && (s.includes(':') || s.startsWith('#'))) {
      const m = IDENT_RE.exec(s);
      if (m && m[0] === s) return s;
    }
    return JSON.stringify(s);
  }
  function nameText(s) {
    if (typeof s === 'string') { const m = IDENT_RE.exec(s); if (m && m[0] === s && !FUNCS.includes(s)) return s; }
    return JSON.stringify(s);
  }

  /** Returns { s, lv } — lv: 1 additive, 2 multiplicative, 3 unary, 4 power, 5 atom. */
  function pr(n) {
    const raw = rawPrint(n);
    if (raw) {
      try { if (same(parse(raw.s), n)) return raw; } catch (e) { /* fall through */ }
    }
    return { s: JSON.stringify(n), lv: 5 };
  }

  // In pill mode, game data (storage, score, env, ench, references, conditions) prints as JSON literals,
  // which the editor turns into pills. Math always prints as plain math.
  let pillMode = false;
  const PILL_TYPES = ['storage', 'score', 'environment_attribute', 'enchantment_level'];

  function rawPrint(n) {
    if (typeof n === 'number') { const s = numText(n); return s === null ? null : { s, lv: n < 0 ? 3 : 5 }; }
    if (typeof n === 'string') return { s: pillMode ? JSON.stringify(n) : idText(n), lv: 5 };
    if (pillMode && PILL_TYPES.includes(tname(n))) return { s: JSON.stringify(n), lv: 5 };
    // macros are typed by the user as $(name) and stay plain text (never a pill)
    if (isMacro(n)) return { s: `$(${n.$macro})`, lv: 5 };
    const t = tname(n);
    if (!t) return null;
    const P = pr;
    const wrap = (r, cond) => (cond ? `(${r.s})` : r.s);
    const list = (arr) => arr.map((x) => P(x).s).join(', ');
    const fn = (name, inner) => ({ s: `${name}(${inner})`, lv: 5 });
    const aggInputs = () => (Array.isArray(n.inputs) ? list(n.inputs) : typeof n.inputs === 'string' ? n.inputs : null);
    switch (t) {
      case 'add': case 'mul': {
        if (!Array.isArray(n.inputs) || n.inputs.length < 2) { const i = aggInputs(); return i === null ? null : fn(t, i); }
        const lvl = t === 'add' ? 1 : 2;
        const parts = n.inputs.map((x, i) => {
          const r = P(x);
          const isSame = tname(x) === t;
          return wrap(r, i === 0 ? r.lv < lvl || isSame : r.lv <= lvl);
        });
        return { s: parts.join(t === 'add' ? ' + ' : ' * '), lv: lvl };
      }
      case 'sub': case 'div': case 'mod': case 'floor_div': {
        const lvl = t === 'sub' ? 1 : 2;
        const sym = { sub: '-', div: '/', mod: '%', floor_div: '//' }[t];
        if (n.left === undefined || n.right === undefined) return null;
        const l = P(n.left), r = P(n.right);
        return { s: `${wrap(l, l.lv < lvl)} ${sym} ${wrap(r, r.lv <= lvl)}`, lv: lvl };
      }
      case 'floor_mod': return n.left === undefined || n.right === undefined ? null : fn('floor_mod', `${P(n.left).s}, ${P(n.right).s}`);
      case 'negate': {
        if (n.input === undefined) return null;
        const r = P(n.input);
        return { s: '-' + wrap(r, r.lv < 4 || typeof n.input === 'number'), lv: 3 };
      }
      case 'pow': {
        if (n.base === undefined || n.exponent === undefined) return null;
        const b = P(n.base), e = P(n.exponent);
        return { s: `${wrap(b, b.lv < 5)}^${wrap(e, e.lv < 3)}`, lv: 4 };
      }
      case 'abs': return n.input === undefined ? null : { s: `|${P(n.input).s}|`, lv: 5 };
      case 'sqrt': case 'sin': case 'cos': case 'ceil': case 'floor': case 'round': case 'truncate': case 'from_int': case 'from_float':
        return n.input === undefined ? null : fn(t, P(n.input).s);
      case 'max': case 'min': case 'avg': case 'length': {
        const i = aggInputs();
        return i === null ? null : fn(t, i);
      }
      case 'uniform': return fn('uniform', `${P(n.min).s}, ${P(n.max).s}`);
      case 'binomial': return fn('binomial', `${P(n.n).s}, ${P(n.p).s}`);
      case 'constant': return typeof n.value === 'number' ? fn('constant', String(n.value)) : null;
      case 'conditional': {
        const parts = [condText(n.condition), P(n.on_true).s];
        if (n.on_false !== undefined) parts.push(P(n.on_false).s);
        return fn('conditional', parts.join(', '));
      }
      case 'number_dispatcher': {
        if (!Array.isArray(n.cases) || (!n.cases.length && n.default === undefined)) return null;
        const parts = [];
        for (const c of n.cases) { if (!isObj(c)) return null; parts.push(condText(c.condition), P(c.value).s); }
        if (n.default !== undefined) parts.push(P(n.default).s);
        return fn('number_dispatcher', parts.join(', '));
      }
      case 'weighted_list': {
        if (!Array.isArray(n.distribution) || !n.distribution.length) return null;
        return fn('weighted_list', n.distribution.map((e) => (isObj(e) ? `${e.weight}, ${P(e.data).s}` : '?')).join(', '));
      }
      case 'score': {
        let target;
        if (typeof n.target === 'string') target = nameText(n.target);
        else if (isObj(n.target) && strip(n.target.type) === 'fixed' && typeof n.target.name === 'string') target = JSON.stringify(n.target.name);
        else target = JSON.stringify(n.target);
        const parts = [target, nameText(n.score)];
        if (n.fallback !== undefined) parts.push(P(n.fallback).s);
        return fn('score', parts.join(', '));
      }
      case 'storage': {
        const parts = [nameText(n.storage), nameText(n.path)];
        if (n.fallback !== undefined) parts.push(P(n.fallback).s);
        return fn('storage', parts.join(', '));
      }
      case 'environment_attribute': return fn('env', nameText(n.attribute));
      case 'enchantment_level': {
        const a = n.amount;
        if (isObj(a) && strip(a.type) === 'linear') return fn('ench', `${P(a.base).s}, ${P(a.per_level_above_first).s}`);
        return fn('ench', typeof a === 'number' ? String(a) : JSON.stringify(a));
      }
    }
    return null;
  }

  function condText(c) {
    if (pillMode) return JSON.stringify(c);
    if (isObj(c) && strip(c.type) === 'random_chance' && typeof c.chance === 'number' && Object.keys(c).length === 2) return `chance(${c.chance})`;
    if (isObj(c) && strip(c.type) === 'inverted' && Object.keys(c).length === 2) return `not(${condText(c.term)})`;
    if (typeof c === 'string') return nameText(c);
    return JSON.stringify(c);
  }

  /** opts.pills: print game data as JSON literals (for the pill editor). */
  function print(n, opts) {
    const prev = pillMode;
    pillMode = !!(opts && opts.pills);
    try { return pr(n).s; } finally { pillMode = prev; }
  }

  // ───────────────────────── typeset (HTML, Desmos-like) ─────────────────────────
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const short = (s) => esc(strip(String(s)));

  function tex(n) { return tx(n).h; }

  function tx(n) {
    if (typeof n === 'number') return { h: `<span class="m-num">${esc(String(n).replace('-', '−'))}</span>`, lv: n < 0 ? 3 : 5 };
    if (typeof n === 'string') return { h: `<span class="m-chip ref">${short(n)}</span>`, lv: 5 };
    const t = tname(n);
    const W = (r, c) => (c ? `<span class="m-p">(</span>${r.h}<span class="m-p">)</span>` : r.h);
    const f = (name, inner) => ({ h: `<span class="m-fn">${name}</span><span class="m-p">(</span>${inner}<span class="m-p">)</span>`, lv: 5 });
    const L = (arr) => arr.map((x) => tx(x).h).join('<span class="m-c">, </span>');
    const chip = (cls, label) => ({ h: `<span class="m-chip ${cls}">${label}</span>`, lv: 5 });
    const raw = () => chip('json', '{ JSON }');
    switch (t) {
      case 'add': case 'mul':
        if (!Array.isArray(n.inputs) || n.inputs.length < 2) return f(t === 'add' ? 'sum' : 'prod', Array.isArray(n.inputs) ? L(n.inputs) : short(n.inputs));
        return {
          h: n.inputs.map((x, i) => { const r = tx(x); const lvl = t === 'add' ? 1 : 2; return W(r, i === 0 ? r.lv < lvl || tname(x) === t : r.lv <= lvl); })
            .join(t === 'add' ? '<span class="m-op"> + </span>' : '<span class="m-op"> · </span>'),
          lv: t === 'add' ? 1 : 2,
        };
      case 'sub': { const l = tx(n.left), r = tx(n.right); return { h: `${W(l, l.lv < 1)}<span class="m-op"> − </span>${W(r, r.lv <= 1)}`, lv: 1 }; }
      case 'div': return { h: `<span class="m-frac"><span class="m-numr">${tx(n.left).h}</span><span class="m-den">${tx(n.right).h}</span></span>`, lv: 5 };
      case 'floor_div': return { h: `<span class="m-p">⌊</span><span class="m-frac"><span class="m-numr">${tx(n.left).h}</span><span class="m-den">${tx(n.right).h}</span></span><span class="m-p">⌋</span>`, lv: 5 };
      case 'mod': { const l = tx(n.left), r = tx(n.right); return { h: `${W(l, l.lv < 2)}<span class="m-op"> mod </span>${W(r, r.lv <= 2)}`, lv: 2 }; }
      case 'floor_mod': return f('fmod', L([n.left, n.right]));
      case 'negate': { const r = tx(n.input); return { h: `<span class="m-op">−</span>${W(r, r.lv < 4 || typeof n.input === 'number')}`, lv: 3 }; }
      case 'pow': { const b = tx(n.base); return { h: `${W(b, b.lv < 5)}<sup class="m-sup">${tx(n.exponent).h}</sup>`, lv: 4 }; }
      case 'sqrt': return { h: `<span class="m-sqrt"><span class="m-rad">√</span><span class="m-under">${tx(n.input).h}</span></span>`, lv: 5 };
      case 'abs': return { h: `<span class="m-p">|</span>${tx(n.input).h}<span class="m-p">|</span>`, lv: 5 };
      case 'floor': return { h: `<span class="m-p">⌊</span>${tx(n.input).h}<span class="m-p">⌋</span>`, lv: 5 };
      case 'ceil': return { h: `<span class="m-p">⌈</span>${tx(n.input).h}<span class="m-p">⌉</span>`, lv: 5 };
      case 'sin': case 'cos': case 'round': return f(t, tx(n.input).h);
      case 'truncate': return f('trunc', tx(n.input).h);
      case 'from_int': return f('float', tx(n.input).h);
      case 'from_float': return f('int', tx(n.input).h);
      case 'max': case 'min': case 'avg': case 'length':
        return f(t === 'length' ? 'len' : t, Array.isArray(n.inputs) ? L(n.inputs) : short(n.inputs ?? '?'));
      case 'uniform': return f('rand', L([n.min, n.max]));
      case 'binomial': return f('B', L([n.n, n.p]));
      case 'constant': return tx(n.value);
      case 'conditional': {
        const rows = [`<span class="m-row">${tx(n.on_true).h}<span class="m-when">${condHtml(n.condition)}</span></span>`,
          `<span class="m-row">${n.on_false === undefined ? '<span class="m-num">0</span>' : tx(n.on_false).h}<span class="m-when">${tr('m.otherwise')}</span></span>`];
        return { h: `<span class="m-cases"><span class="m-brace">{</span><span class="m-rows">${rows.join('')}</span></span>`, lv: 5 };
      }
      case 'number_dispatcher': {
        const rows = (Array.isArray(n.cases) ? n.cases : []).map((c) => `<span class="m-row">${tx(c && c.value).h}<span class="m-when">${condHtml(c && c.condition)}</span></span>`);
        rows.push(`<span class="m-row">${n.default === undefined ? '<span class="m-num">0</span>' : tx(n.default).h}<span class="m-when">${tr('m.otherwise')}</span></span>`);
        return { h: `<span class="m-cases"><span class="m-brace">{</span><span class="m-rows">${rows.join('')}</span></span>`, lv: 5 };
      }
      case 'weighted_list':
        return f('pick', (Array.isArray(n.distribution) ? n.distribution : []).map((e) => `<span class="m-w">${esc(e && e.weight)}×</span>${tx(e && e.data).h}`).join('<span class="m-c">, </span>'));
      case 'score': {
        const tg = typeof n.target === 'string' ? n.target : isObj(n.target) && n.target.name ? `"${n.target.name}"` : '?';
        const r = chip('score', `score <b>${short(tg)}</b>·<b>${short(n.score)}</b>`);
        return n.fallback === undefined ? r : { h: r.h + `<span class="m-op"> ?? </span>${tx(n.fallback).h}`, lv: 1 };
      }
      case 'storage': {
        const r = chip('storage', `storage <b>${short(n.storage)}</b> ${esc(n.path)}`);
        return n.fallback === undefined ? r : { h: r.h + `<span class="m-op"> ?? </span>${tx(n.fallback).h}`, lv: 1 };
      }
      case 'environment_attribute': return chip('env', `env <b>${short(n.attribute)}</b>`);
      case 'enchantment_level': {
        const a = n.amount;
        if (isObj(a) && strip(a.type) === 'linear') return chip('ench', `ench <b>${esc(a.base)} + ${esc(a.per_level_above_first)}·(L−1)</b>`);
        return chip('ench', `ench <b>${typeof a === 'number' ? esc(a) : esc(strip(a && a.type))}</b>`);
      }
    }
    return raw();
  }

  function condHtml(c) {
    if (isObj(c) && strip(c.type ?? c.condition) === 'random_chance' && typeof c.chance === 'number') return `<span class="m-chip cond">${tr('m.chance', Math.round(c.chance * 1000) / 10)}</span>`;
    if (isObj(c) && strip(c.type ?? c.condition) === 'inverted') return `<span class="m-op">not </span>${condHtml(c.term)}`;
    if (typeof c === 'string') return `<span class="m-chip cond">${short(c)}</span>`;
    return `<span class="m-chip cond">${short(isObj(c) ? c.type ?? c.condition : tr('m.condition'))}</span>`;
  }

  return { parse, print, tex, same, setTypePrefix, ParseError, tokenize, FUNCS };
});
