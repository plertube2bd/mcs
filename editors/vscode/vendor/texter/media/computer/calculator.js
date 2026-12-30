/* Datapack ComputER — expression editor (Datapack EditER style)
 * Top: an editable page where math is typed as plain text and game data (storage, score, …) are pills.
 * Bottom: the JSON output.
 * The editor's content is serialized to an expression string where each pill is its JSON literal,
 * which CalcExpr.parse understands directly.
 */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const C = window.CalcCore;
  const E = window.CalcExpr;
  const tr = (...a) => window.CalcI18n.t(...a);
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const strip = (s) => (typeof s === 'string' ? s.replace(/^(#?)minecraft:/, '$1') : s);
  // From the text component editor (dist/calcFind.js): the find widget and the shortcuts of the settings.
  const X = window.TexterCalc;
  let find;

  const saved = vscode.getState() || {};
  const S = {
    kind: 'float', id: '', fileName: '', refs: {}, settings: {},
    root: 0, parsed: undefined, error: null, fileError: null,
    outH: saved.outH || 0, status: '',
    history: [], future: [],
  };
  const persist = () => vscode.setState({ ...(vscode.getState() || {}), outH: S.outH });

  // ───────────────────────── operation catalogue ─────────────────────────
  const TITLE = (n) => n.charAt(0).toUpperCase() + n.slice(1).replace(/_/g, ' ');
  // ⟦…⟧ marks the text selected after inserting; S = current selection (or a default)
  const TEMPLATES = {
    abs: (s) => `|${s || '⟦0⟧'}|`,
    add: (s) => `${wrapSel(s, 1) || '1'} + ⟦1⟧`,
    sub: (s) => `${wrapSel(s, 1) || '1'} - ⟦1⟧`,
    mul: (s) => `${wrapSel(s, 2) || '1'} * ⟦2⟧`,
    div: (s) => `${wrapSel(s, 2) || '1'} / ⟦2⟧`,
    mod: (s) => `${wrapSel(s, 2) || '1'} % ⟦2⟧`,
    floor_div: (s) => `${wrapSel(s, 2) || '1'} // ⟦2⟧`,
    pow: (s) => `${wrapSel(s, 5) || '2'}^⟦2⟧`,
    negate: (s) => (s ? `-(${s})` : '-(⟦1⟧)'),
    floor_mod: (s) => `floor_mod(${s || '1'}, ⟦2⟧)`,
    avg: (s) => `avg(${s || '1'}, ⟦2⟧)`,
    max: (s) => `max(${s || '1'}, ⟦2⟧)`,
    min: (s) => `min(${s || '1'}, ⟦2⟧)`,
    length: (s) => `length(${s || '3'}, ⟦4⟧)`,
    constant: () => 'constant(⟦1⟧)',
    uniform: (s) => `uniform(${s || '0'}, ⟦1⟧)`,
    binomial: () => 'binomial(⟦10⟧, 0.5)',
    weighted_list: (s) => `weighted_list(1, ${s || '0'}, 1, ⟦1⟧)`,
  };
  ['sqrt', 'sin', 'cos', 'ceil', 'floor', 'round', 'truncate', 'from_int', 'from_float'].forEach((n) => (TEMPLATES[n] = (s) => (s ? `${n}(${s})` : `${n}(⟦0⟧)`)));

  /** Wrap a selected sub-expression in parentheses when needed for the operator it goes into. */
  function wrapSel(s, level) {
    if (!s) return s;
    let j;
    try { j = E.parse(s); } catch { return `(${s})`; }
    if (isWrapped(s)) return s;
    const t = C.isObj(j) ? strip(j.type) : null;
    // precedence of the selected expression: 1 + -, 2 * / %, 3 unary minus, 4 power, 5 atom
    const lv = typeof j === 'number' ? (j < 0 ? 3 : 5)
      : ['add', 'sub'].includes(t) && /[+-]/.test(s.replace(/^\s*-/, '')) ? 1
      : ['mul', 'div', 'mod', 'floor_div'].includes(t) && !/^[a-z_]+\(/.test(s.trim()) ? 2
      : t === 'negate' ? 3 : t === 'pow' ? 4 : 5;
    return lv < level ? `(${s})` : s;
  }
  /** "(…)" where the first parenthesis closes at the very end. */
  function isWrapped(s) {
    s = s.trim();
    if (!s.startsWith('(') || !s.endsWith(')')) return false;
    let d = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"' || s[i] === '{' || s[i] === '[') { const e = scanLiteral(s, i); if (e > i) { i = e - 1; continue; } }
      if (s[i] === '(') d++;
      else if (s[i] === ')') { d--; if (d === 0 && i < s.length - 1) return false; }
    }
    return true;
  }

  // ───────────────────────── pills ─────────────────────────
  function pillInfo(v, cond) {
    if (cond) {
      if (typeof v === 'string') return { cls: 'cond', text: `Predicate: ${strip(v)}` };
      if (C.isObj(v) && strip(v.type ?? v.condition) === 'random_chance' && typeof v.chance === 'number') return { cls: 'cond', text: `Chance: ${+(v.chance * 100).toFixed(2)}%` };
      if (C.isObj(v) && strip(v.type ?? v.condition) === 'inverted') return { cls: 'cond', text: `Not: ${pillInfo(v.term, true).text}` };
      if (C.isObj(v)) return { cls: 'cond', text: `Condition: ${strip(v.type || v.condition || '?')}` };
      return { cls: 'cond', text: 'Condition: …' };
    }
    if (typeof v === 'string') {
      if (v.startsWith('#')) return { cls: 'ref', text: `Tag: ${strip(v)}` };
      return { cls: 'ref', text: `Reference: ${strip(v)}` };
    }
    const t = C.isObj(v) ? strip(v.type) : '';
    const fb = (n) => (n.fallback !== undefined ? ` ?? ${E.print(n.fallback)}` : '');
    switch (t) {
      case 'storage': return { cls: 'storage', text: `Storage: ${v.storage ?? ''} ${v.path ?? ''}${fb(v)}` };
      case 'score': {
        const tg = typeof v.target === 'string' ? v.target : C.isObj(v.target) ? (v.target.name ?? v.target.target ?? '?') : '?';
        return { cls: 'score', text: `Score: ${tg} ${v.score ?? ''}${fb(v)}` };
      }
      case 'environment_attribute': return { cls: 'env', text: `Environment: ${strip(v.attribute ?? '')}` };
      case 'enchantment_level': return { cls: 'ench', text: `Enchantment: ${C.lbvText(v.amount)}` };
    }
    return { cls: 'json', text: `JSON: ${t || (Array.isArray(v) ? '[…]' : '{…}')}` };
  }

  function makePill(json, cond) {
    let v;
    try { v = JSON.parse(json); } catch { return null; }
    const info = pillInfo(v, cond);
    // As in the text component editor: dark red for what Minecraft refuses, a red edge for what may give nothing.
    const p = C.pillProblems(v, !!cond, { refs: S.refs, facts: S.facts });
    const el = document.createElement('span');
    el.className = `atom ${info.cls}${p.invalid.length ? ' invalid' : p.warn ? ' bad' : ''}`;
    el.contentEditable = 'false';
    el.dataset.json = json;
    if (cond) el.dataset.cond = '1';
    el.textContent = info.text;
    el.title = [...(p.invalid.length ? [tr('pp.invalid'), ...p.invalid] : p.warn ? [p.warn] : []), tr('w.clickEdit')].join('\n');
    return el;
  }

  // ───────────────────────── editor model ─────────────────────────
  const ed = () => $('#ed');

  function serializeNode(node) {
    let out = '';
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) out += n.nodeValue.replace(/\u00a0/g, ' ');
      else if (n.nodeType === 1) {
        if (n.dataset && n.dataset.json !== undefined) out += n.dataset.json;
        else if (n.tagName === 'BR') out += '\n';
        else {
          if ((n.tagName === 'DIV' || n.tagName === 'P') && out && !out.endsWith('\n')) out += '\n';
          out += serializeNode(n);
        }
      }
    });
    return out;
  }
  const serialize = () => serializeNode(ed());

  /** String offsets of the current selection inside the editor. */
  function selOffsets() {
    const sel = window.getSelection();
    const root = ed();
    const len = serialize().length;
    if (!sel.rangeCount || !root.contains(sel.anchorNode)) return [len, len];
    const r = sel.getRangeAt(0);
    const off = (container, offset) => {
      const pre = document.createRange();
      pre.selectNodeContents(root);
      pre.setEnd(container, offset);
      const div = document.createElement('div');
      div.appendChild(pre.cloneContents());
      return serializeNode(div).length;
    };
    return [off(r.startContainer, r.startOffset), off(r.endContainer, r.endOffset)];
  }

  function domPoint(offset) {
    let acc = 0;
    const root = ed();
    for (const n of root.childNodes) {
      const len = n.nodeType === 3 ? n.nodeValue.length : n.dataset && n.dataset.json !== undefined ? n.dataset.json.length : serializeNode({ childNodes: [n] }).length;
      if (n.nodeType === 3 && offset <= acc + len) return [n, offset - acc];
      if (n.nodeType !== 3 && offset <= acc) return [root, [...root.childNodes].indexOf(n)];
      acc += len;
    }
    return [root, root.childNodes.length];
  }

  function setSel(a, b) {
    const r = document.createRange();
    const [n1, o1] = domPoint(a);
    const [n2, o2] = domPoint(b ?? a);
    r.setStart(n1, o1);
    r.setEnd(n2, o2);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }

  /** Rebuild the editor DOM from an expression string (JSON literals become pills). */
  function renderText(str) {
    const root = ed();
    root.textContent = '';
    let text = '';
    let ctxText = ''; // all plain text so far (for function-name lookups)
    const stack = [];
    const flush = () => { if (text) { root.appendChild(document.createTextNode(text)); text = ''; } };
    let i = 0;
    while (i < str.length) {
      const c = str[i];
      if (c === '"' || c === '{' || c === '[') {
        const end = scanLiteral(str, i);
        if (end > i) {
          const lit = str.slice(i, end);
          let ok = true;
          try { JSON.parse(lit); } catch { ok = false; }
          if (ok) {
            const top = stack[stack.length - 1];
            const after = str.slice(end).trimStart();
            const cond = !!top && (
              (['conditional', 'if'].includes(top.name) && top.arg === 0) ||
              (['number_dispatcher', 'case'].includes(top.name) && top.arg % 2 === 0 && !after.startsWith(')')) ||
              top.name === 'not');
            const pill = makePill(lit, cond);
            if (pill) { flush(); root.appendChild(pill); i = end; ctxText += ' X '; continue; }
          }
        }
      }
      if (c === '(') { const m = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(ctxText); stack.push({ name: m ? m[1] : '', arg: 0 }); }
      else if (c === ',' && stack.length) stack[stack.length - 1].arg++;
      else if (c === ')') stack.pop();
      text += c;
      ctxText += c;
      i++;
    }
    flush();
    if (!root.lastChild || root.lastChild.nodeType !== 3) root.appendChild(document.createTextNode(''));
  }

  function scanLiteral(s, i) {
    if (s[i] === '"') {
      for (let j = i + 1; j < s.length; j++) { if (s[j] === '\\') j++; else if (s[j] === '"') return j + 1; }
      return -1;
    }
    let depth = 0, inStr = false;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (inStr) { if (ch === '\\') j++; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') { depth--; if (!depth) return j + 1; }
    }
    return -1;
  }

  /** Kind (int/float) of the slot at a string offset, from the functions that enclose it. */
  function kindAt(offset) {
    const str = serialize().slice(0, offset);
    const stack = [];
    let txt = '';
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === '"' || c === '{' || c === '[') { const e = scanLiteral(str, i); if (e > i) { i = e - 1; txt += ' X '; continue; } }
      if (c === '(') { const m = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(txt); stack.push({ name: m ? m[1] : '', arg: 0 }); }
      else if (c === ',' && stack.length) stack[stack.length - 1].arg++;
      else if (c === ')') stack.pop();
      txt += c;
    }
    let k = S.kind;
    for (const f of stack) {
      if (['from_int', 'float'].includes(f.name)) k = 'int';
      else if (['from_float', 'int'].includes(f.name)) k = 'float';
      else if (f.name === 'binomial') k = f.arg === 1 ? 'float' : 'int';
    }
    return k;
  }

  // ───────────────────────── editing ─────────────────────────
  /** What can be undone: the expression, and whether the command is a float or an integer. */
  const now = () => ({ text: serialize(), kind: S.kind, scale: $('#scale').value });
  const sameState = (a, b) => !!a && !!b && a.text === b.text && a.kind === b.kind && a.scale === b.scale;
  function snapshot() {
    const t = now();
    if (!sameState(S.history[S.history.length - 1], t)) { S.history.push(t); if (S.history.length > 200) S.history.shift(); }
    S.future = [];
  }

  /** Replace the selection with `tpl` (⟦…⟧ marks the part to select afterwards). */
  function insert(tpl, range) {
    if (S.loadError) return;
    const text = serialize();
    const [a, b] = range || selOffsets();
    snapshot();
    let selStart = -1, selEnd = -1;
    const m = /⟦([^⟧]*)⟧/.exec(tpl);
    if (m) { selStart = m.index; selEnd = m.index + m[1].length; tpl = tpl.replace(/⟦([^⟧]*)⟧/, '$1'); }
    const next = text.slice(0, a) + tpl + text.slice(b);
    renderText(next);
    ed().focus();
    if (selStart >= 0) setSel(a + selStart, a + selEnd); else setSel(a + tpl.length);
    changed(true);
  }

  function selectedText() { const [a, b] = selOffsets(); return serialize().slice(a, b); }

  function insertOp(name) {
    if (S.loadError) return;
    const range = selOffsets();
    const sel = serialize().slice(range[0], range[1]).trim();
    // Caret right after a value (no selection): binary operators apply to it, like a calculator key.
    const OPERATOR_ONLY = { add: ' + ⟦1⟧', sub: ' - ⟦1⟧', mul: ' * ⟦2⟧', div: ' / ⟦2⟧', mod: ' % ⟦2⟧', floor_div: ' // ⟦2⟧', pow: '^⟦2⟧' };
    if (!sel && OPERATOR_ONLY[name] && /[\w)|"}\]]\s*$/.test(serialize().slice(0, range[0]))) return insert(OPERATOR_ONLY[name], range);
    if (TEMPLATES[name]) return insert(TEMPLATES[name](sel), range);
    const needKindWrap = (required) => {
      const k = kindAt(range[0]);
      if (required === k) return (s) => s;
      return (s) => (required === 'int' ? `from_int(${s})` : `from_float(${s})`);
    };
    switch (name) {
      case 'conditional':
      case 'number_dispatcher':
        return conditionDialog(undefined, (c) => { insert(`${name}(${JSON.stringify(c)}, ${sel || '1'}, ⟦0⟧)`, range); return atomAt(range[0] + name.length + 1); });
      case 'storage': return storageDialog(undefined, (v) => insert(JSON.stringify(v), range));
      case 'score': return scoreDialog(undefined, (v) => insert(needKindWrap('int')(JSON.stringify(v)), range));
      case 'environment_attribute': return envDialog(undefined, (v) => insert(needKindWrap('float')(JSON.stringify(v)), range));
      case 'enchantment_level': return enchDialog(undefined, (v) => insert(needKindWrap('float')(JSON.stringify(v)), range));
    }
  }

  /** The pill at an offset of the expression. */
  function atomAt(offset) {
    let at = 0;
    for (const n of ed().childNodes) {
      if (at === offset && n.nodeType === 1 && n.dataset.json !== undefined) return n;
      at += n.nodeType === 3 ? n.nodeValue.length : serializeNode({ childNodes: [n] }).length;
    }
    return undefined;
  }

  /** Opens a condition in the predicate editor, once the file has what is here. */
  function editInPredicatER(pill) {
    changed(true);
    if (S.error || S.parsed === undefined) { save(); return; }
    // Where it is in the JSON: found by a mark put in its place.
    const json = pill.dataset.json, mark = '%here';
    let path;
    const look = (v, p) => {
      if (Array.isArray(v)) v.forEach((x, i) => look(x, [...p, i]));
      else if (C.isObj(v)) { if (v.type === mark) path = p; else for (const k of Object.keys(v)) look(v[k], [...p, k]); }
    };
    try { pill.dataset.json = JSON.stringify({ type: mark }); look(E.parse(serialize()), []); } catch { /* not found */ } finally { pill.dataset.json = json; }
    if (path) vscode.postMessage({ type: 'editPredicate', path });
  }

  function editPill(pill) {
    if (S.loadError) return;
    const v = JSON.parse(pill.dataset.json);
    const replace = (nv) => {
      if (nv === null) { snapshot(); pill.remove(); changed(true); return; }
      snapshot();
      const np = makePill(JSON.stringify(nv), !!pill.dataset.cond);
      pill.replaceWith(np);
      changed(true);
      return np;
    };
    if (pill.dataset.cond) return conditionDialog(v, replace);
    if (typeof v === 'string') return refDialog(v, replace);
    switch (strip(v && v.type)) {
      case 'storage': return storageDialog(v, replace);
      case 'score': return scoreDialog(v, replace);
      case 'environment_attribute': return envDialog(v, replace);
      case 'enchantment_level': return enchDialog(v, replace);
    }
    return jsonDialog(v, replace);
  }

  // ───────────────────────── parse / output / save ─────────────────────────
  let commitTimer;
  function changed(now) {
    const text = serialize();
    S.error = null;
    S.parsed = undefined;
    if (!text.trim()) S.error = tr('w.typeExpr');
    else {
      try { S.parsed = E.parse(text); } catch (e) { S.error = tr('w.atChar', e.message, (e.pos ?? 0) + 1); }
    }
    if (S.parsed !== undefined) {
      const problems = [];
      C.walk(S.parsed, S.kind, (e) => {
        const n = e.node;
        if (!C.isObj(n) || typeof n.type !== 'string') return;
        const t = C.typeName(n);
        if (!C.opsFor(e.kind)[t] && C.opsFor(e.kind === 'int' ? 'float' : 'int')[t]) {
          problems.push(e.kind === 'float'
            ? tr('w.notInFloat', t)
            : tr('w.notInInt', t));
        }
      });
      if (problems.length) S.error = problems[0];
      else if (!isCommand() && hasMacro(S.parsed)) S.error = tr('w.macroOnlyCmd');
    }
    if (!S.error && isCommand() && S.kind === 'float') {
      const sc = scaleValue();
      if (sc && !/^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|\$\([A-Za-z0-9_]+\))$/i.test(sc)) S.error = tr('w.scaleBad', sc);
    }
    renderOutput();
    if (find) find.refresh();
    clearTimeout(commitTimer);
    if (now) commit(); else commitTimer = setTimeout(commit, 400);
  }

  /**
   * Nothing is written to the file here — only the "unsaved" state is updated.
   * The file is overwritten only by save() (Ctrl+S or the Save button).
   * S.root is the JSON currently in the file.
   */
  function commit() {
    if (S.loadError) return;
    const clean = !S.error && S.parsed !== undefined && E.same(S.parsed, S.root) && scaleValue() === (S.savedScale ?? '') && (!isCommand() || S.kind === S.savedKind);
    S.dirty = !clean;
    if (S.dirty && S.status === 'saved') S.status = '';
    // Tell VS Code: it marks the tab ●, saves on Ctrl+S and asks before closing an unsaved calculator.
    const valid = !S.error && S.parsed !== undefined;
    vscode.postMessage({ type: 'dirty', dirty: S.dirty, valid, json: S.parsed, scale: scaleValue() || undefined, kind: commandKind() });
    // Kept by VS Code with the tab, so that unsaved edits come back after a restart.
    vscode.setState({ ...(vscode.getState() || {}), pending: S.dirty && valid ? { json: S.parsed, scale: scaleValue() || undefined, kind: commandKind() } : undefined });
    renderStatus();
  }

  function save() {
    if (S.loadError) return;
    clearTimeout(commitTimer);
    changed(true);
    if (S.error || S.parsed === undefined) {
      const p = $('#problem');
      p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake');
      S.status = 'cantsave';
      renderStatus();
      return;
    }
    S.status = 'saving';
    renderStatus();
    vscode.postMessage({ type: 'save' }); // the extension writes the file
  }

  const commandKind = () => (isCommand() ? S.kind : undefined);
  const isCommand = () => S.target && S.target.type === 'command';
  /** The compute source of data modify, which has no scale. */
  const isSource = () => isCommand() && !!(window.CalcCompute.parseLine(S.target.line) || {}).source;
  const scaleValue = () => { const el = $('#scale'); return el && isCommand() && S.kind === 'float' && !isSource() ? el.value.trim() : ''; };
  const hasMacro = (v) => (C.isObj(v) && typeof v.$macro === 'string') || (typeof v === 'string' && /\$\([A-Za-z0-9_]+\)/.test(v))
    || (Array.isArray(v) ? v.some(hasMacro) : C.isObj(v) ? Object.values(v).some(hasMacro) : false);

  /** The command line as it will be written (command mode). */
  function commandPreview(json) {
    const Cmp = window.CalcCompute;
    const line = S.target.line;
    const p = Cmp.parseLine(line);
    if (!p || p.providerStart === undefined) return line;
    return Cmp.buildLine(line, p, json, scaleValue(), S.kind);
  }

  function renderOutput() {
    const shown = S.error ? S.root : S.parsed;
    const out = $('#out');
    out.textContent = isCommand() ? commandPreview(shown).trim() : JSON.stringify(shown, null, 2);
    out.classList.toggle('stale', !!S.error);
    $('#problem').textContent = S.error ? '⚠ ' + S.error : '';
    $('#problem').hidden = !S.error;
    // calculator result
    let res = '';
    if (!S.error) {
      const r = C.simulate(S.parsed, S.kind, { refs: S.refs, samples: 2000, stack: S.id ? [C.normId(S.id)] : [] });
      if (r.error) res = '';
      else if (!r.random) res = `= ${C.fmtNum(r.value, S.kind)}`;
      else res = `≈ ${C.fmtNum(r.mean, 'float')}  (${C.fmtNum(r.min, S.kind)} ~ ${C.fmtNum(r.max, S.kind)})`;
    }
    $('#result').textContent = res;
    $('#result').title = res ? tr('w.resultTip') : '';
    if (isCommand()) {
      const willAdd = !S.error && !/^\s*\$/.test(S.target.line) && /\$\([A-Za-z0-9_]+\)/.test(commandPreview(S.parsed));
      $('#cmdnote').textContent = willAdd ? tr('w.dollarNote') : '';
    }
  }

  function renderStatus() {
    const st = $('#status');
    $('#lostbar').textContent = S.loadError || '';
    $('#lostbar').hidden = !S.loadError;
    st.textContent = S.loadError ? (S.dirty && !S.orphan ? tr('w.unsaved') : '')
      : S.status === 'cantsave' ? tr('w.cantSave')
      : S.status === 'saving' ? tr('w.saving')
      : S.status === 'external' && S.dirty ? tr('w.external')
      : S.dirty ? tr('w.unsaved')
      : S.status === 'saved' ? tr('w.saved') : '';
    st.className = 'status' + (S.dirty || S.status === 'cantsave' ? ' unsaved' : '');
    $('#dot').hidden = !S.dirty;
    $('#save').disabled = !S.dirty || !!S.loadError;
    // Like the text component editor: what is written stays, but cannot be changed until the command is back.
    $('#cmdkind').disabled = !!S.loadError;
    const ed = $('#ed');
    if (ed) ed.contentEditable = S.loadError ? 'false' : 'true';
    document.body.classList.toggle('lost', !!S.loadError);
  }

  // ───────────────────────── dialogs ─────────────────────────
  const dlg = () => $('#dlg');

  /**
   * Generic TextER-style dialog.
   * fields: html; read(form) → value | throws Error(message)
   */
  /** Texts of the text component editor, so that the dialogs read the same. */
  const TS = window.STRINGS || {};
  const TF = TS.fields || {};

  function dialog({ title, body, read, editing, onDone, wide, setup }) {
    closePopup();
    const d = dlg();
    d.className = wide ? 'wide' : '';
    d.innerHTML = `<form method="dialog">
      <h2>${esc(title)}</h2>
      ${body}
      <p class="problem" hidden></p>
      <div class="buttons">
        ${editing ? `<button type="button" class="secondary remove">${esc(TS.remove || 'Delete')}</button>` : ''}
        <button type="button" class="secondary cancel">${esc(TS.cancel || 'Cancel')}</button>
        <button type="submit" class="primary">${esc(editing ? TS.apply || 'Apply' : TS.insert || 'Insert')}</button>
      </div></form>`;
    const form = d.querySelector('form');
    const prob = d.querySelector('.problem');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const v = read(form);
        d.close();
        onDone(v);
      } catch (err) {
        prob.textContent = err.message;
        prob.hidden = false;
      }
    });
    d.querySelector('.cancel').onclick = () => { d.close(); ed().focus(); };
    const rm = d.querySelector('.remove');
    if (rm) rm.onclick = () => { d.close(); onDone(null); };
    if (setup) setup(form);
    d.showModal();
    const first = form.querySelector('input:not([type=hidden]),select,textarea');
    if (first) { first.focus(); if (first.select) first.select(); }
  }

  const need = (v, what) => { if (!String(v).trim()) throw new Error(tr('w.enter', what)); return String(v).trim(); };
  function parseFallback(text, kind) {
    if (!text.trim()) return undefined;
    try { return E.parse(text); } catch (e) { throw new Error(tr('w.fallbackErr', e.message)); }
  }
  const field = (label, html, note, required) => `<label class="field"><span>${esc(label)}${required ? ' <b>*</b>' : ''}</span>${html}${note ? `<span class="note">${esc(note)}</span>` : ''}</label>`;

  /** "Choose from list / Type it in" picker. */
  function picker(name, items, value, placeholder) {
    const listed = !value || items.includes(value) || items.includes(strip(value));
    return `<div class="modes" data-picker="${name}">
        <button type="button" class="mode${listed ? ' active' : ''}" data-mode="list">Choose from list</button>
        <button type="button" class="mode${listed ? '' : ' active'}" data-mode="type">Type it in</button>
      </div>
      <div class="pick-list"${listed ? '' : ' hidden'}>
        <input type="text" class="search" placeholder="Search…">
        <div class="choices">${items.map((it) => `<div class="choice" data-v="${esc(it)}" aria-selected="${strip(value) === strip(it)}">${esc(it)}</div>`).join('') || `<div class="note pad">${tr('w.noItems')}</div>`}</div>
      </div>
      <div class="pick-type"${listed ? ' hidden' : ''}><input type="text" class="typed" value="${esc(listed ? '' : value)}" placeholder="${esc(placeholder || '')}"></div>`;
  }
  function setupPicker(form) {
    form.querySelectorAll('[data-picker]').forEach((modes) => {
      const list = modes.nextElementSibling, type = list.nextElementSibling;
      modes.addEventListener('click', (e) => {
        const b = e.target.closest('.mode');
        if (!b) return;
        modes.querySelectorAll('.mode').forEach((m) => m.classList.toggle('active', m === b));
        list.hidden = b.dataset.mode !== 'list';
        type.hidden = b.dataset.mode !== 'type';
        (b.dataset.mode === 'list' ? list.querySelector('.search') : type.querySelector('input')).focus();
      });
      const search = list.querySelector('.search');
      search.addEventListener('input', () => {
        const q = search.value.toLowerCase();
        list.querySelectorAll('.choice').forEach((c) => (c.hidden = !c.dataset.v.toLowerCase().includes(q)));
      });
      list.addEventListener('click', (e) => {
        const c = e.target.closest('.choice');
        if (!c) return;
        list.querySelectorAll('.choice').forEach((x) => x.setAttribute('aria-selected', String(x === c)));
      });
      list.addEventListener('dblclick', (e) => { if (e.target.closest('.choice')) form.requestSubmit(); });
    });
  }
  function readPicker(form) {
    const modes = form.querySelector('[data-picker]');
    const listMode = modes.querySelector('.mode.active').dataset.mode === 'list';
    if (listMode) {
      const c = form.querySelector('.choice[aria-selected=true]');
      if (!c) throw new Error(tr('w.pickOne'));
      return c.dataset.v;
    }
    return need(form.querySelector('.typed').value, tr('w.value'));
  }

  // ───────────── autocomplete (Spyglass-style suggestions under a field) ─────────────
  /**
   * items(): [{ v: value, d?: description }]. The list opens on focus/typing, filters by what is typed
   * (prefix matches first), and ↑/↓ + Enter/Tab picks one. Esc closes the list (not the dialog).
   */
  function autocomplete(input, items) {
    let pop = null, idx = 0, shown = [];
    const host = input.closest('dialog') || document.body;
    const close = () => { if (pop) { pop.remove(); pop = null; } };
    const pick = (i) => {
      input.value = shown[i].v;
      close();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const mark = () => pop && pop.querySelectorAll('.choice').forEach((c, i) => {
      c.setAttribute('aria-selected', String(i === idx));
      if (i === idx) c.scrollIntoView({ block: 'nearest' });
    });
    const open = () => {
      const q = input.value.trim().toLowerCase();
      const all = items();
      shown = all.map((it) => ({ it, at: it.v.toLowerCase().indexOf(q.replace(/^minecraft:/, '')) }))
        .filter((x) => !q || x.at >= 0)
        .sort((a, b) => (a.at === 0 ? 0 : 1) - (b.at === 0 ? 0 : 1)) // prefix matches first, otherwise keep order
        .map((x) => x.it)
        .filter((it) => it.v !== input.value)
        .slice(0, 300);
      if (!shown.length) { close(); return; }
      if (!pop) {
        pop = document.createElement('div');
        pop.className = 'choices popup complete';
        pop.addEventListener('mousedown', (e) => e.preventDefault());
        pop.addEventListener('click', (e) => { const c = e.target.closest('.choice'); if (c) pick(+c.dataset.i); });
        host.appendChild(pop);
      }
      idx = 0;
      pop.innerHTML = shown.map((it, i) => `<div class="choice" data-i="${i}"><span>${esc(it.v)}</span>${it.d ? `<span class="cd">${esc(it.d)}</span>` : ''}</div>`).join('');
      const r = input.getBoundingClientRect();
      pop.style.left = r.left + 'px';
      pop.style.top = r.bottom + 2 + 'px';
      pop.style.width = Math.max(r.width, 220) + 'px';
      pop.style.maxHeight = Math.max(120, Math.min(260, window.innerHeight - r.bottom - 12)) + 'px';
      mark();
    };
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('keydown', (e) => { if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); open(); } });
    input.addEventListener('input', (e) => { if (e.isTrusted) open(); });
    input.addEventListener('blur', () => setTimeout(close, 100));
    input.addEventListener('keydown', (e) => {
      if (!pop) { if (e.key === 'ArrowDown') { open(); e.preventDefault(); } return; }
      if (e.key === 'ArrowDown') { idx = Math.min(shown.length - 1, idx + 1); mark(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); mark(); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(idx); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
  }
  const facts = () => S.facts || { objectives: [], holders: [], storages: [], storagePaths: {} };

  function storageDialog(v, done) {
    v = v || {};
    dialog({
      title: 'Storage', editing: !!v.type, onDone: done,
      body: field(TF.storage || tr('w.storage'), `<input type="text" name="storage" value="${esc(v.storage || '')}" placeholder="namespace:name">`, '', true) +
        field(TF.path || tr('w.path'), `<input type="text" name="path" value="${esc(v.path || '')}" placeholder="Items[0].count">`, '', true) +
        field(tr('w.fallbackStorage'), `<input type="text" name="fallback" value="${esc(v.fallback !== undefined ? E.print(v.fallback) : '')}" placeholder="${tr('w.fallbackPh')}">`),
      setup: (f) => {
        autocomplete(f.storage, () => facts().storages.map((s) => ({ v: s })));
        autocomplete(f.path, () => (facts().storagePaths[f.storage.value.trim()] || []).map((p) => ({ v: p })));
      },
      read: (f) => {
        const o = { type: C.T('storage'), storage: need(f.storage.value, TF.storage || tr('w.storage')), path: need(f.path.value, TF.path || tr('w.path')) };
        const fb = parseFallback(f.fallback.value);
        if (fb !== undefined) o.fallback = fb;
        return o;
      },
    });
  }

  const targetInfo = (t) => tr('w.t.' + t);

  function scoreDialog(v, done) {
    v = v || {};
    const holder = typeof v.target === 'string' ? v.target
      : C.isObj(v.target) && strip(v.target.type) === 'fixed' ? v.target.name
      : C.isObj(v.target) && strip(v.target.type) === 'context' ? v.target.target : '';
    dialog({
      title: 'Score', editing: !!v.type, onDone: done,
      body: `<div class="columns">
          ${field(TF.holder || tr('w.holder'), `<input type="text" name="holder" value="${esc(holder)}" placeholder="@s">`, '', true)}
          ${field(TF.objective || tr('w.objective'), `<input type="text" name="score" value="${esc(v.score || '')}">`, '', true)}
        </div>` +
        field(tr('w.fallbackScore'), `<input type="text" name="fallback" value="${esc(v.fallback !== undefined ? E.print(v.fallback) : '')}" placeholder="${tr('w.fallbackPh')}">`) +
        `<p class="note">${tr('w.scoreNote')}${S.kind === 'float' ? tr('w.scoreNoteFloat') : ''}</p>`,
      setup: (f) => {
        autocomplete(f.holder, () => [
          ...C.ENTITY_TARGETS.map((t) => ({ v: t, d: targetInfo(t) })),
          ...facts().holders.filter((h) => !C.ENTITY_TARGETS.includes(h)).map((h) => ({ v: h, d: tr('w.holderName') })),
        ]);
        autocomplete(f.score, () => facts().objectives.map((o) => ({ v: o })));
      },
      read: (f) => {
        let h = need(f.holder.value, tr('w.holder'));
        if (h === '@s') h = 'this';
        if (/^@[parne]$/.test(h) || h.startsWith('@')) throw new Error(tr('w.noSelector'));
        const o = {
          type: C.T('score'),
          target: C.ENTITY_TARGETS.includes(h) ? h : { type: C.T('fixed'), name: h },
          score: need(f.score.value, tr('w.objective')),
        };
        const fb = parseFallback(f.fallback.value);
        if (fb !== undefined) o.fallback = fb;
        return o;
      },
    });
  }

  function envDialog(v, done) {
    v = v || {};
    dialog({
      title: 'Environment attribute', editing: !!v.type, onDone: done,
      body: picker('attr', C.FLOAT_ATTRS, strip(v.attribute || ''), 'namespace:attribute'),
      setup: setupPicker,
      read: (f) => { const a = readPicker(f); return { type: C.T('environment_attribute'), attribute: a.includes(':') ? a : 'minecraft:' + a }; },
    });
  }

  function enchDialog(v, done) {
    v = v || {};
    const a = v.amount ?? { type: 'linear', base: 1, per_level_above_first: 1 };
    const mode = typeof a === 'number' ? 'number' : C.isObj(a) && ['linear', 'levels_squared'].includes(strip(a.type)) ? strip(a.type) : 'json';
    dialog({
      title: 'Enchantment level', editing: !!v.type, onDone: done,
      body: field('Type', `<select name="mode"><option value="linear" ${mode === 'linear' ? 'selected' : ''}>${tr('w.ench.linear')}</option><option value="levels_squared" ${mode === 'levels_squared' ? 'selected' : ''}>${tr('w.ench.squared')}</option><option value="number" ${mode === 'number' ? 'selected' : ''}>${tr('w.ench.number')}</option><option value="json" ${mode === 'json' ? 'selected' : ''}>${tr('w.ench.json')}</option></select>`) +
        `<div class="m m-linear">${field(tr('w.ench.base'), `<input type="text" name="base" value="${esc(mode === 'linear' ? a.base : 1)}">`)}${field('Per level above first', `<input type="text" name="per" value="${esc(mode === 'linear' ? a.per_level_above_first : 1)}">`)}</div>` +
        `<div class="m m-levels_squared">${field('Added', `<input type="text" name="added" value="${esc(mode === 'levels_squared' ? a.added : 0)}">`)}</div>` +
        `<div class="m m-number">${field('Value', `<input type="text" name="num" value="${esc(mode === 'number' ? a : 1)}">`)}</div>` +
        `<div class="m m-json">${field('Level-based value JSON', `<textarea name="json" rows="6" spellcheck="false">${esc(JSON.stringify(mode === 'json' ? a : { type: 'minecraft:clamped', value: { type: 'minecraft:linear', base: 1, per_level_above_first: 1 }, min: 0, max: 5 }, null, 2))}</textarea>`)}</div>`,
      setup: (f) => { const upd = () => f.querySelectorAll('.m').forEach((m) => (m.hidden = !m.classList.contains('m-' + f.mode.value))); f.mode.onchange = upd; upd(); },
      read: (f) => {
        const num = (x, w) => { const n = Number(x); if (!isFinite(n) || String(x).trim() === '') throw new Error(tr('w.numberFor', w)); return n; };
        let amount;
        if (f.mode.value === 'linear') amount = { type: C.T('linear'), base: num(f.base.value, 'Base'), per_level_above_first: num(f.per.value, 'Per level') };
        else if (f.mode.value === 'levels_squared') amount = { type: C.T('levels_squared'), added: num(f.added.value, 'Added') };
        else if (f.mode.value === 'number') amount = num(f.num.value, 'Value');
        else { try { amount = JSON.parse(f.json.value); } catch (e) { throw new Error(tr('p.jsonError', e.message)); } }
        return { type: C.T('enchantment_level'), amount };
      },
    });
  }

  function refDialog(v, done, kind) {
    const k = kind || S.kind;
    const self = C.normId(S.id);
    const ids = Object.keys(S.refs).filter((id) => S.refs[id].kind === k && id !== self).sort();
    dialog({
      title: `Reference — ${k === 'int' ? 'context_int_provider' : 'context_float_provider'}`, editing: v !== undefined, onDone: done,
      body: picker('ref', ids, v || '', 'namespace:id') + `<p class="note">${tr('w.refNote')}</p>`,
      setup: setupPicker,
      read: (f) => readPicker(f),
    });
  }

  function conditionDialog(v, done) {
    const mode = v === undefined ? 'chance' : typeof v === 'string' ? 'predicate' : C.isObj(v) && strip(v.type ?? v.condition) === 'random_chance' && typeof v.chance === 'number' && Object.keys(v).length === 2 ? 'chance' : 'json';
    const preds = [];
    let then;
    dialog({
      title: 'Condition', editing: v !== undefined, onDone: (c) => { const go = then; const pill = done(c); if (go && pill) go(pill); },
      body: `<button type="button" class="secondary predicater" title="${esc(tr('w.editInPredicatERTip'))}">${esc(tr('w.editInPredicatER'))}</button>` +
        field('Type', `<select name="mode"><option value="chance" ${mode === 'chance' ? 'selected' : ''}>${tr('w.cond.chance')}</option><option value="predicate" ${mode === 'predicate' ? 'selected' : ''}>${tr('w.cond.pred')}</option><option value="json" ${mode === 'json' ? 'selected' : ''}>Loot condition (JSON)</option></select>`) +
        `<div class="m m-chance">${field('Chance (0 ~ 1)', `<input type="text" name="chance" value="${esc(mode === 'chance' && v ? v.chance : 0.5)}">`)}</div>` +
        `<div class="m m-predicate">${field('Predicate ID', `<input type="text" name="pred" value="${esc(mode === 'predicate' ? v : '')}" placeholder="namespace:predicate" list="predlist"><datalist id="predlist">${preds.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>`)}</div>` +
        `<div class="m m-json">${field('Condition JSON', `<textarea name="json" rows="7" spellcheck="false">${esc(JSON.stringify(mode === 'json' ? v : { type: C.T('weather_check'), raining: true }, null, 2))}</textarea>`)}</div>`,
      setup: (f) => { const upd = () => f.querySelectorAll('.m').forEach((m) => (m.hidden = !m.classList.contains('m-' + f.mode.value))); f.mode.onchange = upd; upd(); f.querySelector('.predicater').onclick = () => { then = editInPredicatER; f.requestSubmit(); then = undefined; }; },
      read: (f) => {
        if (f.mode.value === 'chance') {
          const c = Number(f.chance.value);
          if (!isFinite(c) || c < 0 || c > 1) throw new Error(tr('w.chanceRange'));
          return { type: C.T('random_chance'), chance: c };
        }
        if (f.mode.value === 'predicate') return need(f.pred.value, 'Predicate ID');
        try { return JSON.parse(f.json.value); } catch (e) { throw new Error(tr('p.jsonError', e.message)); }
      },
    });
  }

  function jsonDialog(v, done) {
    dialog({
      title: 'JSON', editing: true, onDone: done, wide: true,
      body: field('Value', `<textarea name="json" rows="10" spellcheck="false">${esc(JSON.stringify(v, null, 2))}</textarea>`, tr('w.jsonKeep')),
      read: (f) => { try { return JSON.parse(f.json.value); } catch (e) { throw new Error(tr('p.jsonError', e.message)); } },
    });
  }

  // ───────────────────────── function buttons ─────────────────────────
  // Every operation that is typed as plain math / a function (everything except the pills).
  const FUNCTION_GROUPS = [
    { label: 'grp.ops', ops: ['add', 'sub', 'mul', 'div', 'mod', 'floor_div', 'floor_mod', 'pow', 'negate', 'abs'] },
    { label: 'grp.funcs', ops: ['sqrt', 'sin', 'cos', 'ceil', 'floor', 'round', 'truncate', 'max', 'min', 'avg', 'length'] },
    { label: 'grp.random', ops: ['uniform', 'weighted_list', 'binomial'] },
    { label: 'grp.cond', ops: ['conditional', 'number_dispatcher'] },
    { label: 'grp.conv', ops: ['from_int', 'from_float', 'constant'] },
  ];
  const SYNTAX = {
    add: 'a + b', sub: 'a - b', mul: '@w.syn.mul', div: 'a / b', mod: 'a % b', floor_div: 'a // b', floor_mod: 'floor_mod(a, b)',
    pow: 'a^b', negate: '-(a)', abs: '|a|', sqrt: 'sqrt(a)', sin: 'sin(a)', cos: 'cos(a)', ceil: 'ceil(a)', floor: 'floor(a)', round: 'round(a)',
    truncate: 'truncate(a)', max: 'max(a, b, …)', min: 'min(a, b, …)', avg: 'avg(a, b, …)', length: 'length(a, b, …)',
    uniform: 'uniform(min, max)', weighted_list: '@w.syn.weighted', binomial: 'binomial(n, p)',
    conditional: '@w.syn.conditional', number_dispatcher: '@w.syn.dispatcher',
    from_int: '@w.syn.from_int', from_float: '@w.syn.from_float', constant: '@w.syn.constant',
  };

  function updateFunctionButtons() {
    const k = kindAt(selOffsets()[0]);
    document.querySelectorAll('.tool[data-op]').forEach((b) => {
      const op = b.dataset.op;
      const def = C.opsFor(k)[op] || C.opsFor(k === 'int' ? 'float' : 'int')[op];
      const ok = !!C.opsFor(k)[op];
      b.disabled = !ok;
      b.title = `${TITLE(op)} — ${def ? def.desc : ''}\n${(SYNTAX[op] || '').startsWith('@') ? tr(SYNTAX[op].slice(1)) : SYNTAX[op] || ''}` +
        (ok ? '' : '\n' + tr('w.notHereKind', tr('kind.' + k), op === 'from_int' ? tr('w.fromIntHint') : ''));
    });
  }

  // ───────────────────────── function popup ─────────────────────────
  function closePopup() { document.querySelectorAll('.choices.popup').forEach((p) => p.remove()); }

  function openFunctionPopup(btn) {
    closePopup();
    const range = selOffsets();
    const k = kindAt(range[0]);
    const names = Object.keys(C.opsFor(k)).sort();
    const pop = document.createElement('div');
    pop.className = 'choices popup';
    pop.innerHTML = names.map((n, i) => `<div class="choice" data-op="${n}" title="${esc(C.opsFor(k)[n].desc)}"${i === 0 ? ' aria-selected="true"' : ''}>${esc(TITLE(n))}</div>`).join('');
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect();
    pop.style.left = r.left + 'px';
    pop.style.top = r.bottom + 2 + 'px';
    pop.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 12) + 'px';
    pop.addEventListener('mousedown', (e) => e.preventDefault());
    pop.addEventListener('mouseover', (e) => {
      const c = e.target.closest('.choice');
      if (c) pop.querySelectorAll('.choice').forEach((x) => x.setAttribute('aria-selected', String(x === c)));
    });
    pop.addEventListener('click', (e) => {
      const c = e.target.closest('.choice');
      if (!c) return;
      closePopup();
      setSel(range[0], range[1]);
      insertOp(c.dataset.op);
    });
  }

  // ───────────────────────── shell ─────────────────────────
  const COPY_SVG = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M10 1H5.5L4 2.5V3H3.5L2 4.5v9L3.5 15h7l1.5-1.5V13h.5l1.5-1.5v-7L10 1zm1 12.5l-.5.5h-7l-.5-.5v-9l.5-.5H4v7.5L5.5 13H11v.5zm2-2l-.5.5h-7l-.5-.5v-9l.5-.5H9v3.5l.5.5H13v6zm0-7h-3V2h.3L13 4.2v.3z"/></svg>';

  function shell() {
    $('#app').innerHTML = `
      <header><span class="dot" id="dot" title="${tr('w.unsavedDot')}" hidden></span><h1 id="title"></h1><span class="kindchip" id="kind"></span><button class="detail" id="detail" title="${tr('w.openSource')}"></button><span class="spacer"></span><span class="status" id="status"></span><button class="tool save" id="save" title="${tr('w.saveTip')}" disabled>Save</button></header>
      <div class="toolbar">
        <div class="group insert"><span class="grouplabel">Insert</span>
          <button class="tool" data-ins="storage" title="${tr('w.ins.storage')}">Storage</button>
          <button class="tool" data-ins="score" title="${tr('w.ins.score')}">Score</button>
          <button class="tool" data-ins="environment_attribute" title="${tr('w.ins.env')}">Environment</button>
          <button class="tool" data-ins="enchantment_level" title="${tr('w.ins.ench')}">Enchantment</button>
          <button class="tool" data-ins="reference" title="${tr('w.ins.ref')}">Reference</button>
          <button class="tool" data-ins="condition" title="${tr('w.ins.cond')}">Condition</button>        </div>
        <div class="group"><button class="tool" data-act="undo" title="${tr('w.undo')}">↶</button><button class="tool" data-act="redo" title="${tr('w.redo')}">↷</button></div>
        <div class="fnrows">${FUNCTION_GROUPS.map((g) => `<div class="group insert fn"><span class="grouplabel">${esc(tr(g.label))}</span>${g.ops.map((op) => `<button class="tool" data-op="${op}">${esc(TITLE(op))}</button>`).join('')}</div>`).join('')}</div>
      </div>
      <div class="cmdbar" id="cmdbar" hidden>
        <span class="grouplabel">${tr('w.command')}</span><code id="cmdhead"></code><select id="cmdkind" title="${tr('w.kindTip')}" aria-label="${tr('w.kindTip')}"><option value="float">float</option><option value="int">integer</option></select><span class="provslot">${tr('w.provSlot')}</span>
        <label class="scalebox" id="scalebox">scale <input type="text" id="scale" placeholder="1.0" title="${tr('w.scaleTip')}"></label>
        <span class="cmdnote" id="cmdnote"></span>
      </div>
      <div class="banner" id="lostbar" role="alert" hidden></div>
      <main><div class="page"><div id="ed" contenteditable="true" spellcheck="false" autocorrect="off" autocapitalize="off" data-placeholder="${tr('w.typeExpr')}"></div></div></main>
      <div class="resizer" id="resizer" tabindex="0" title="${tr('w.resize')}"></div>
      <footer>
        <div class="label">Output<span class="result" id="result"></span><span class="problem" id="problem" hidden></span><button class="copy" id="copy" title="${tr('w.copy')}">${COPY_SVG}</button></div>
        <output id="out"></output>
      </footer>
      <dialog id="dlg"></dialog>`;

    const editor = ed();
    editor.addEventListener('input', () => { changed(false); });
    editor.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') { e.preventDefault(); insert('\n'); }
      if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); }
      if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); }
    });
    editor.addEventListener('keydown', (e) => {
      if (X.isPressed('undo', e)) { e.preventDefault(); undo(); }
      else if (X.isPressed('redo', e)) { e.preventDefault(); redo(); }
      else if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete') {
        // remember the state before a burst of typing
        clearTimeout(editor._snap);
        if (!editor._typing) { snapshot(); editor._typing = true; }
        editor._snap = setTimeout(() => (editor._typing = false), 800);
      }
    });
    editor.addEventListener('paste', (e) => {
      e.preventDefault();
      insert((e.clipboardData || window.clipboardData).getData('text/plain'));
    });
    // A click selects a pill (so Ctrl+C copies it); a double-click edits it.
    editor.addEventListener('click', (e) => {
      const p = e.target.closest('.atom');
      if (!p || e.detail > 1 || e.shiftKey) return;
      e.preventDefault();
      const r = document.createRange();
      r.selectNode(p);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    });
    editor.addEventListener('dblclick', (e) => {
      const p = e.target.closest('.atom');
      if (p) { e.preventDefault(); editPill(p); }
    });
    // Copy what is written, so that pills come back as pills when pasted.
    const copyOut = (e, cut) => {
      const [a, b] = selOffsets();
      if (a === b) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', serialize().slice(a, b));
      if (cut) insert('', [a, b]);
    };
    editor.addEventListener('copy', (e) => copyOut(e, false));
    editor.addEventListener('cut', (e) => copyOut(e, true));
    editor.addEventListener('blur', () => { clearTimeout(commitTimer); commit(); });
    $('#scale').addEventListener('beforeinput', (e) => {
      if (/^history/.test(e.inputType)) { e.preventDefault(); return; }
      clearTimeout(editor._snap);
      if (!editor._typing) { snapshot(); editor._typing = true; }
      editor._snap = setTimeout(() => (editor._typing = false), 800);
    });
    $('#scale').addEventListener('input', () => changed(false));
    $('#cmdkind').addEventListener('change', (e) => { changeKind(e.target.value); editor.focus(); });
    $('#save').addEventListener('click', save);
    document.addEventListener('keydown', (e) => {
      if (dlg().open) return;
      if (X.isPressed('save', e)) { e.preventDefault(); save(); }
      // Wherever the focus is, but for the fields that have nothing to do with the expression.
      else if ((X.isPressed('undo', e) || X.isPressed('redo', e)) && !ed().contains(e.target) && (e.target.id === 'scale' || !/^(INPUT|TEXTAREA)$/.test(e.target.tagName))) {
        e.preventDefault();
        e.stopPropagation();
        editor._typing = false;
        if (X.isPressed('undo', e)) undo(); else redo();
      }
      else if (X.isPressed('find', e) || X.isPressed('replace', e)) {
        e.preventDefault();
        // Not twice: the widget's own fields take these keys first.
        if (!e.target.closest || !e.target.closest('.findbar')) find.open(X.isPressed('replace', e));
      }
    }, true);
    find = X.createFind({
      root: ed,
      box: () => $('main'),
      selection: () => selOffsets(),
      setSelection: (a, b) => setSel(a, b),
      replace: (edits) => {
        snapshot();
        let text = serialize();
        for (const e of [...edits].reverse()) text = text.slice(0, e.from) + e.text + text.slice(e.to);
        renderText(text);
        changed(true);
      },
      locked: () => !!S.loadError,
    });

    document.querySelector('.toolbar').addEventListener('mousedown', (e) => { if (e.target.closest('.tool')) e.preventDefault(); });
    document.querySelector('.toolbar').addEventListener('click', (e) => {
      const b = e.target.closest('.tool');
      if (!b) return;
      if (b.dataset.act === 'undo') return undo();
      if (b.dataset.act === 'redo') return redo();
      if (b.disabled) return;
      const ins = b.dataset.ins;
      if (!editor.contains(window.getSelection().anchorNode)) { editor.focus(); setSel(serialize().length); }
      if (b.dataset.op) return insertOp(b.dataset.op);
      if (ins === 'reference') { const range = selOffsets(); return refDialog(undefined, (id) => insert(JSON.stringify(id), range), kindAt(range[0])); }
      if (ins === 'condition') return insertOp('conditional');      insertOp(ins);
    });
    document.addEventListener('mousedown', (e) => { if (!(e.target instanceof Element) || !e.target.closest('.choices.popup,[data-ins=function]')) closePopup(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopup(); });
    // enable only the functions that are allowed where the caret is (e.g. score-only inside from_int in a float file)
    let selTick = 0;
    document.addEventListener('selectionchange', () => {
      if (selTick) return;
      selTick = requestAnimationFrame(() => {
        selTick = 0;
        const sel = window.getSelection();
        // Show which pills are selected: the browser does not paint them.
        const r = sel.rangeCount ? sel.getRangeAt(0) : null;
        for (const p of editor.querySelectorAll('.atom')) p.classList.toggle('chosen', !!r && !r.collapsed && r.intersectsNode(p));
        if (editor.contains(sel.anchorNode)) updateFunctionButtons();
      });
    });
    updateFunctionButtons();

    $('#detail').onclick = () => vscode.postMessage({ type: 'openText' });
    $('#copy').onclick = () => vscode.postMessage({ type: 'copy', text: $('#out').textContent });

    // resizer between the page and the output
    const rz = $('#resizer');
    // One line, with the borders above and below it, while no height is chosen.
    const oneLine = Math.ceil(parseFloat(getComputedStyle($('#out')).lineHeight) || 20) + 16;
    const setH = (h) => { S.outH = Math.max(oneLine, Math.min(window.innerHeight - 220, h)); $('#out').style.height = S.outH + 'px'; };
    setH(S.outH);
    rz.addEventListener('pointerdown', (e) => {
      rz.setPointerCapture(e.pointerId);
      rz.classList.add('dragging');
      const y0 = e.clientY, h0 = S.outH;
      const move = (ev) => setH(h0 - (ev.clientY - y0));
      const up = () => { rz.classList.remove('dragging'); rz.removeEventListener('pointermove', move); persist(); };
      rz.addEventListener('pointermove', move);
      rz.addEventListener('pointerup', up, { once: true });
    });
    rz.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') setH(S.outH + 20); if (e.key === 'ArrowDown') setH(S.outH - 20); persist(); });
  }

  /** Tooltips with the shortcuts that are set. */
  function showShortcuts() {
    $('#save').title = X.withShortcut(tr('w.saveTip'), 'save');
    $('[data-act=undo]').title = X.withShortcut(tr('w.undo'), 'undo');
    $('[data-act=redo]').title = X.withShortcut(tr('w.redo'), 'redo');
  }

  function undo() {
    if (S.loadError) return;
    const cur = now();
    let prev = S.history.pop();
    while (sameState(prev, cur) && S.history.length) prev = S.history.pop();
    if (prev === undefined || sameState(prev, cur)) return;
    S.future.push(cur);
    showKind(prev.kind);
    $('#scale').value = prev.scale;
    renderText(prev.text);
    setSel(prev.text.length);
    changed(true);
  }
  function redo() {
    if (S.loadError) return;
    const next = S.future.pop();
    if (next === undefined) return;
    S.history.push(now());
    showKind(next.kind);
    $('#scale').value = next.scale;
    renderText(next.text);
    setSel(next.text.length);
    changed(true);
  }

  // ───────────────────────── float / integer ─────────────────────────
  function showKind(kind) {
    S.kind = kind;
    $('#kind').textContent = kind === 'float' ? 'Float' : 'Int';
    $('#cmdkind').value = kind;
    $('#scalebox').hidden = kind !== 'float' || isSource();
    updateFunctionButtons();
  }
  /** Only for a command: the kind of a file is that of its folder. */
  function changeKind(kind) {
    if (S.loadError || !isCommand() || kind === S.kind) return;
    snapshot();
    const from = S.kind;
    const json = S.parsed;
    showKind(kind);
    if (json !== undefined) {
      const next = C.toKind(json, from, kind, S.refs);
      // Written as it is, unless something has to change.
      if (!E.same(next, json)) renderText(E.print(next, { pills: true }));
    }
    changed(true);
  }

  /** Where the calculator is, kept by VS Code with the tab. */
  function place(m) {
    if (m.lineNumber !== undefined) {
      S.target.lineNumber = m.lineNumber;
      S.id = m.id;
      $('#title').textContent = S.id || S.fileName;
      $('#detail').textContent = `${S.fileName}:${S.target.lineNumber}`;
      $('#cmdhead').title = tr('w.lineOf', S.fileName, S.target.lineNumber);
    }
    vscode.setState({ ...(vscode.getState() || {}), ...(m.uri ? { uri: m.uri } : {}), line: isCommand() ? S.target.line : undefined });
  }

  /** Show `json` in the editor. `root` = what is saved in the file (defaults to json itself). */
  function loadJson(json, root) {
    S.root = root === undefined ? json : root;
    renderText(E.print(json, { pills: true }));
    changed(true);
  }

  /** Command mode: the read-only part of the command before the provider, and the scale field. */
  function renderCommandBar() {
    const bar = $('#cmdbar');
    bar.hidden = !isCommand();    if (!isCommand()) return;
    const p = window.CalcCompute.parseLine(S.target.line) || {};
    // float or integer is chosen beside it.
    const head = p.modeStart !== undefined ? S.target.line.slice(0, p.modeStart).trim() : S.target.line.trim();
    $('#cmdkind').hidden = p.modeStart === undefined;
    $('#cmdkind').value = S.kind;
    $('#cmdhead').textContent = head;
    $('#cmdhead').title = tr('w.lineOf', S.fileName, S.target.lineNumber);
    $('#scalebox').hidden = S.kind !== 'float' || !!p.source;
    $('#scale').value = S.savedScale ?? '';
  }

  // ───────────────────────── messages ─────────────────────────
  function parseFile(text) {
    try { return { json: text.trim() ? JSON.parse(text) : 0 }; } catch (e) { return { error: e.message }; }
  }

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    switch (m.type) {
      case 'init': {
        X.setShortcuts(m.shortcuts || {});
        if (m.uri) vscode.setState({ ...(vscode.getState() || {}), uri: m.uri });
        window.CalcI18n.setLang((m.settings && m.settings.lang) || 'en');
        C.applyLang();
        if (!$('#ed')) shell();
        S.kind = m.kind; S.id = m.id; S.fileName = m.fileName; S.refs = m.refs || {};
        S.settings = m.settings || {};
        const prefix = S.settings.namespacedTypes === false ? '' : 'minecraft:';
        C.setTypePrefix(prefix); E.setTypePrefix(prefix);
        S.target = m.target || { type: 'json' };
        S.macroNames = (S.target.macroNames || []);
        $('#title').textContent = S.id || S.fileName;
        $('#detail').textContent = isCommand() ? `${S.fileName}:${S.target.lineNumber}` : S.fileName;
        S.loadError = m.loadError || null;
        S.orphan = !!m.orphan;
        S.savedScale = m.saved && m.saved.scale;
        S.savedKind = (m.saved && m.saved.kind) || m.kind;
        // Unsaved edits may be of the other kind.
        if (isCommand() && m.pending && m.pending.kind) S.kind = m.pending.kind;
        renderCommandBar();
        showKind(S.kind);
        showShortcuts();
        place(m);
        S.history = []; S.future = [];
        if (S.orphan) {
          // Unsaved changes from before a restart, not linked to the file: shown to copy from.
          if (isCommand()) $('#scale').value = m.saved.scale ?? '';
          loadJson(m.saved.json);
        } else if (!S.loadError) {
          if (m.pending) {
            // unsaved edits restored after a restart
            if (isCommand()) $('#scale').value = m.pending.scale ?? '';
            loadJson(m.pending.json, m.saved.json);
          } else loadJson(m.saved.json);
        } else { renderText(''); S.error = S.loadError; renderOutput(); }
        S.status = '';
        renderStatus();
        ed().focus();
        setSel(serialize().length);
        updateFunctionButtons();
        break;
      }
      case 'update': {
        // the file changed outside the calculator
        const wasLost = !!S.loadError;
        S.loadError = m.loadError || null;
        place(m);
        if (S.loadError) { if (dlg().open) dlg().close(); closePopup(); renderStatus(); break; }
        if (m.line !== undefined) S.target.line = m.line;
        place(m);
        const same = E.same(m.saved.json, S.root) && (m.saved.scale ?? '') === (S.savedScale ?? '') && (m.saved.kind ?? S.savedKind) === S.savedKind;
        if (same) {
          // Only moved, or put back: what is written stays.
          const keep = scaleValue(); renderCommandBar(); if (isCommand()) $('#scale').value = keep;
          if (wasLost) changed(true); else renderStatus();
          break;
        }
        S.savedScale = m.saved.scale;
        S.savedKind = m.saved.kind ?? S.savedKind;
        if (S.dirty && !(S.parsed !== undefined && E.same(m.saved.json, S.parsed) && (!isCommand() || S.kind === S.savedKind))) {
          // keep the unsaved edits; Ctrl+S would overwrite the new file content
          S.root = m.saved.json;
          S.status = 'external';
          commit();
          break;
        }
        snapshot();
        if (isCommand()) S.kind = S.savedKind;
        renderCommandBar();
        showKind(S.kind);
        loadJson(m.saved.json);
        break;
      }
      case 'facts': {
        S.facts = m.facts;
        // The pills may now know whether their objectives and storages are in the datapack.
        const t = serialize(); const [a, b] = document.activeElement === ed() ? selOffsets() : [t.length, t.length]; renderText(t); if (document.activeElement === ed()) setSel(a, b);
        break;
      }
      case 'refs':
        S.refs = m.refs || {};
        // refresh pill labels (e.g. reference found / not found)
        { const t = serialize(); const [a, b] = document.activeElement === ed() ? selOffsets() : [t.length, t.length]; renderText(t); if (document.activeElement === ed()) setSel(a, b); }
        renderOutput();
        break;
      case 'saved':
        if (m.saved) { S.root = m.saved.json; S.savedScale = m.saved.scale; S.savedKind = m.saved.kind ?? S.savedKind; }
        if (m.line !== undefined) S.target.line = m.line;
        place(m);
        S.status = 'saved';
        if (isCommand()) { const keep = scaleValue(); renderCommandBar(); $('#scale').value = keep; }
        changed(true);
        break;
      case 'saveFailed':
        S.saving = undefined;
        S.status = '';
        commit();
        break;
      case 'focus': if ($('#ed')) ed().focus(); break;
      case 'shortcuts': X.setShortcuts(m.shortcuts || {}); showShortcuts(); break;
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
