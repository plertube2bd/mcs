/*
 * Datapack ComputER — the /compute command (Java Edition 26.3+).
 *
 *   compute <context> float <floatProvider> [<scale>]
 *   compute <context> integer <intProvider>
 *   <context> = default | block <x y z> | entity <target>
 *   <provider> = registry id (namespace:path) or an inline definition (SNBT)
 *
 * Macro lines: `$compute …` / `$execute … run compute …` may contain $(name) anywhere.
 * A $(name) on a line that does not start with $ is an error, as is a bad macro name.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./snbt.js'));
  else root.CalcCompute = factory(root.CalcSnbt);
})(typeof self !== 'undefined' ? self : this, function (Snbt) {
  'use strict';
  const I18n = typeof module === 'object' && module.exports ? require('./i18n.js') : self.CalcI18n;
  const tr = (...a) => I18n.t(...a);

  const MACRO_ANY = /\$\(([^)]*)\)/g;
  const MACRO = '\\$\\([A-Za-z0-9_]+\\)';
  const RESOURCE = new RegExp(`^(?:[a-z0-9_.-]|${MACRO})+(?::(?:[a-z0-9_./-]|${MACRO})+)?$`);
  const COORD = new RegExp(`^(?:[~^]?(?:-?(?:\\d+\\.?\\d*|\\.\\d+)|${MACRO})?|${MACRO})$`);
  const NUM = new RegExp(`^(?:[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?|${MACRO})$`, 'i');

  class ComputeError extends Error {
    constructor(msg, pos) { super(msg); this.pos = pos; }
  }

  /** Find a compute command in one line. Returns null when the line has none. */
  function parseLine(line) {
    const trimmed = line.trimStart();
    if (!trimmed || trimmed.startsWith('#')) return null;
    const m = /(^\s*\$?\s*|\brun\s+)compute(?=\s|$)/.exec(line);
    if (!m) return null;
    const macroLine = trimmed.startsWith('$');
    const res = { macroLine, commandStart: m.index + m[1].length, mode: null, kind: null };
    try {
      Object.assign(res, parseFrom(line, m.index + m[0].length, macroLine));
      res.ok = true;
    } catch (e) {
      res.ok = false;
      res.error = e.message;
      res.errorPos = e.pos ?? line.length;
    }
    return res;
  }

  function parseFrom(src, i, macroLine) {
    const out = {};
    const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
    // a whitespace-separated word; [..], {..} and quotes may contain spaces (selectors)
    const word = () => {
      ws();
      const s0 = i;
      let depth = 0, q = null;
      while (i < src.length) {
        const c = src[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = null; }
        else if (c === '"' || c === "'") q = c;
        else if (c === '[' || c === '{') depth++;
        else if (c === ']' || c === '}') depth--;
        else if (/\s/.test(c) && depth <= 0) break;
        i++;
      }
      return { text: src.slice(s0, i), start: s0, end: i };
    };
    const fail = (msg, pos) => { throw new ComputeError(msg, pos ?? i); };

    // macros: names must be valid, and only allowed on lines starting with $
    for (const mm of src.matchAll(MACRO_ANY)) {
      if (!macroLine) fail(tr('c.macroNeedsDollar'), mm.index);
      if (!Snbt.MACRO_NAME.test(mm[1])) fail(tr('p.macroName', mm[1]), mm.index);
    }

    // <context>
    const ctx = word();
    out.contextStart = ctx.start;
    if (ctx.text === 'default') { /* ok */ }
    else if (ctx.text === 'block') {
      for (let k = 0; k < 3; k++) {
        const c = word();
        if (!c.text) fail(tr('c.blockCoords'), c.start);
        if (!COORD.test(c.text)) fail(tr('c.notCoord', c.text), c.start);
      }
    } else if (ctx.text === 'entity') {
      const t = word();
      if (!t.text) fail(tr('c.entityTarget'), t.start);
    } else fail(ctx.text ? tr('c.badContext', ctx.text) : tr('c.needContext'), ctx.start);
    out.contextText = src.slice(ctx.start, i).trim();

    // float | integer
    const mode = word();
    if (mode.text === 'float') out.kind = 'float';
    else if (mode.text === 'integer') out.kind = 'int';
    else fail(mode.text ? tr('c.badMode', mode.text) : tr('c.needMode'), mode.start);
    out.mode = mode.text;

    // <provider>
    ws();
    out.providerStart = i;
    if (i >= src.length) fail(tr('c.needProvider'));
    if (src[i] === '{' || src[i] === '[') {
      try {
        const r = Snbt.read(src, i);
        out.provider = r.value;
        i = r.end;
      } catch (e) { fail(tr('c.inline', e.message), e.pos); }
    } else {
      const w = word();
      if (/^\$\([A-Za-z0-9_]+\)$/.test(w.text)) out.provider = { $macro: w.text.slice(2, -1) };
      else if (NUM.test(w.text) && !/\$\(/.test(w.text)) out.provider = Number(w.text);
      else if (RESOURCE.test(w.text)) out.provider = w.text;
      else fail(tr('c.notId', w.text), w.start);
    }
    out.providerEnd = i;
    out.providerText = src.slice(out.providerStart, out.providerEnd);

    // [<scale>] (float only)
    const sc = word();
    if (sc.text) {
      if (out.kind === 'int') fail(tr('c.intScale'), sc.start);
      if (!NUM.test(sc.text)) fail(tr('c.scaleNum', sc.text), sc.start);
      out.scale = sc.text;
      out.scaleStart = sc.start;
    }
    const rest = word();
    if (rest.text) fail(tr('c.end', rest.text), rest.start);
    return out;
  }

  /** Text of a provider as a command argument. */
  function providerText(v) {
    if (typeof v === 'string') return RESOURCE.test(v) ? v : Snbt.stringify(v);
    if (typeof v === 'number') return String(v);
    return Snbt.stringify(v);
  }

  /**
   * Rebuild a compute line with a new provider / scale, keeping everything before the provider.
   * The leading $ is added when a macro is used, and removed when none is left
   * (Minecraft rejects macro lines without variables).
   */
  function buildLine(line, parsed, provider, scale) {
    let out = line.slice(0, parsed.providerStart) + providerText(provider);
    if (parsed.kind === 'float' && scale !== undefined && scale !== null && String(scale).trim() !== '') out += ' ' + String(scale).trim();
    const body = out.replace(/^(\s*)\$/, '$1');
    const needsMacro = /\$\([A-Za-z0-9_]+\)/.test(body);
    const lead = /^\s*/.exec(body)[0];
    return needsMacro ? lead + '$' + body.slice(lead.length) : body;
  }

  return { parseLine, buildLine, providerText, ComputeError };
});
