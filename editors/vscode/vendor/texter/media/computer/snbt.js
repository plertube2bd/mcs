/*
 * Datapack ComputER — SNBT (command inline data) reader/writer.
 * Inline providers in commands such as `compute default float {type:"minecraft:add",inputs:[1,2]}` are SNBT.
 * Macro variables `$(name)` are read as { "$macro": "name" } and written back as `$(name)`.
 * Works in the webview (global `CalcSnbt`) and in Node (CommonJS).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalcSnbt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const I18n = typeof module === 'object' && module.exports ? require('./i18n.js') : self.CalcI18n;
  const tr = (...a) => I18n.t(...a);

  const MACRO_NAME = /^[A-Za-z0-9_]+$/;
  const UNQUOTED = /[A-Za-z0-9._+-]/;
  const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[bslfd]?$/i;

  class SnbtError extends Error {
    constructor(msg, pos) { super(msg); this.pos = pos; }
  }

  /** Read one SNBT value starting at `start`. Returns { value, end }. */
  function read(src, start) {
    let i = start || 0;
    const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
    const err = (m) => { throw new SnbtError(m, i); };

    function macro() {
      // at "$("
      const close = src.indexOf(')', i);
      if (close < 0) err(tr('p.macroUnclosed'));
      const name = src.slice(i + 2, close);
      if (!MACRO_NAME.test(name)) err(tr('p.macroName', name));
      i = close + 1;
      return { $macro: name };
    }
    function quoted() {
      const q = src[i++];
      let s = '';
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') {
          const n = src[i + 1];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n;
          i += 2;
        } else s += src[i++];
      }
      if (i >= src.length) err(tr('p.quoteUnclosed'));
      i++;
      return s;
    }
    function bare() {
      const s0 = i;
      // unquoted words may contain macros, e.g. abc_$(n)
      while (i < src.length && (UNQUOTED.test(src[i]) || (src[i] === '$' && src[i + 1] === '('))) {
        if (src[i] === '$') { const c = src.indexOf(')', i); if (c < 0) err(tr('p.macroUnclosed')); i = c + 1; }
        else i++;
      }
      return src.slice(s0, i);
    }
    function key() {
      ws();
      if (src[i] === '"' || src[i] === "'") return quoted();
      const k = bare();
      if (!k) err(tr('p.keyNeeded'));
      return k;
    }
    function value() {
      ws();
      const c = src[i];
      if (c === undefined) err(tr('p.valueNeeded'));
      if (c === '$' && src[i + 1] === '(') {
        const m = macro();
        // a macro followed directly by more unquoted text is a string with a macro inside
        if (i < src.length && UNQUOTED.test(src[i])) { const rest = bare(); return '$(' + m.$macro + ')' + rest; }
        return m;
      }
      if (c === '{') {
        i++;
        const o = {};
        ws();
        if (src[i] === '}') { i++; return o; }
        for (;;) {
          const k = key();
          ws();
          if (src[i] !== ':') err(tr('p.colonAfter', k));
          i++;
          o[k] = value();
          ws();
          if (src[i] === ',') { i++; continue; }
          if (src[i] === '}') { i++; return o; }
          err(tr('p.commaOrBrace'));
        }
      }
      if (c === '[') {
        i++;
        ws();
        // typed arrays [B; …], [I; …], [L; …]
        if (/[BIL]/.test(src[i]) && src[i + 1] === ';') i += 2;
        const a = [];
        ws();
        if (src[i] === ']') { i++; return a; }
        for (;;) {
          a.push(value());
          ws();
          if (src[i] === ',') { i++; continue; }
          if (src[i] === ']') { i++; return a; }
          err(tr('p.commaOrBracket'));
        }
      }
      if (c === '"' || c === "'") return quoted();
      const w = bare();
      if (!w) err(tr('p.notHere', c));
      if (w === 'true') return true;
      if (w === 'false') return false;
      if (NUMBER.test(w)) return Number(w.replace(/[bslfd]$/i, ''));
      return w;
    }
    const v = value();
    return { value: v, end: i };
  }

  function parse(src) {
    const r = read(src, 0);
    let i = r.end;
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i < src.length) throw new SnbtError(tr('p.trailing'), i);
    return r.value;
  }

  const isMacro = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.$macro === 'string' && Object.keys(v).length === 1;

  function str(s) {
    // strings that already contain a macro stay as written (quoted), so the macro still expands
    return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }
  function keyText(k) { return /^[A-Za-z0-9._+-]+$/.test(k) ? k : str(k); }

  function stringify(v) {
    if (isMacro(v)) return `$(${v.$macro})`;
    if (v === null || v === undefined) return '""';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'string') return str(v);
    if (Array.isArray(v)) return '[' + v.map(stringify).join(',') + ']';
    return '{' + Object.keys(v).map((k) => `${keyText(k)}:${stringify(v[k])}`).join(',') + '}';
  }

  /** Does the value contain a macro anywhere (marker or "$(x)" inside a string)? */
  function hasMacro(v) {
    if (isMacro(v)) return true;
    if (typeof v === 'string') return /\$\([A-Za-z0-9_]+\)/.test(v);
    if (Array.isArray(v)) return v.some(hasMacro);
    if (v && typeof v === 'object') return Object.values(v).some(hasMacro);
    return false;
  }

  return { read, parse, stringify, hasMacro, isMacro, SnbtError, MACRO_NAME };
});
