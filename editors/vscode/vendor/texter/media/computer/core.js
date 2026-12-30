/*
 * Datapack ComputER — shared core.
 * Schema for context_float_provider / context_int_provider (Minecraft 26.3+),
 * based on SpyglassMC/vanilla-mcdoc java/data/number_provider/context_{float,int}.mcdoc.
 * Loaded both by the extension host (CommonJS) and by the webview (global `CalcCore`).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalcCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const I18n = typeof module === 'object' && module.exports ? require('./i18n.js') : self.CalcI18n;
  const tr = (...a) => I18n.t(...a);

  // ───────────────────────────── schema ─────────────────────────────
  // Field types:
  //  ref        a provider slot (FloatRef / IntRef)
  //  agg        aggregate operands: provider | id/tag string | [ref, ...]
  //  cases      [{ condition, value: ref }]
  //  weighted   [{ weight, data: ref }]
  //  pred       a predicate (inline loot condition or predicate id)
  //  str        plain string
  //  attr       environment attribute id
  //  lbv        enchantment LevelBasedValue
  //  scoreTarget score provider (entity target or {type: fixed|context})
  //  num        a raw number (constant.value)
  // `num` on a field: 'same' (same kind as the owner), 'float' or 'int'.
  // `opt` optional, `inc` include by default when created.

  const R = (n, extra) => Object.assign({ n, t: 'ref', num: 'same' }, extra || {});
  const AGG = { n: 'inputs', t: 'agg', num: 'same' };
  const UNARY = [R('input')];
  const BINARY = [R('left'), R('right')];

  const COMMON = {
    add: { sym: '+', cat: 'arith', fields: [AGG] },
    sub: { sym: '−', cat: 'arith', fields: BINARY },
    mul: { sym: '×', cat: 'arith', fields: [AGG] },
    abs: { sym: '|x|', cat: 'func', fields: UNARY },
    negate: { sym: '−x', cat: 'func', fields: UNARY },
    div: null, // kind specific
    mod: null,
    avg: { sym: 'avg', cat: 'agg', fields: [AGG] },
    pow: { sym: 'xʸ', cat: 'func', fields: [R('base'), R('exponent')] },
    max: { sym: 'max', cat: 'agg', fields: [AGG] },
    min: { sym: 'min', cat: 'agg', fields: [AGG] },
    conditional: {
      sym: 'IF', cat: 'cond',
      fields: [{ n: 'condition', t: 'pred' }, R('on_true'), R('on_false', { opt: true, inc: true })],
    },
    number_dispatcher: {
      sym: 'CASE', cat: 'cond',
      fields: [{ n: 'cases', t: 'cases', num: 'same' }, R('default', { opt: true, inc: true })],
    },
    weighted_list: {
      sym: 'WGT', cat: 'rand',
      fields: [{ n: 'distribution', t: 'weighted', num: 'same' }],
    },
    constant: { sym: 'CONST', cat: 'const', fields: [{ n: 'value', t: 'num', num: 'same' }] },
    uniform: { sym: 'RAND', cat: 'rand', fields: [R('min'), R('max')] },
    storage: {
      sym: 'STO', cat: 'ctx',
      fields: [
        { n: 'storage', t: 'str', def: 'minecraft:example', ph: 'namespace:id' },
        { n: 'path', t: 'str', def: 'value', ph: 'NBT path' },
        R('fallback', { opt: true }),
      ],
    },
    environment_attribute: {
      sym: 'ENV', cat: 'ctx',
      fields: [{ n: 'attribute', t: 'attr' }],
    },
  };

  const FLOAT_OPS = {
    add: COMMON.add,
    sub: COMMON.sub,
    mul: COMMON.mul,
    abs: COMMON.abs,
    negate: COMMON.negate,
    div: { sym: '÷', cat: 'arith', fields: BINARY },
    mod: { sym: 'mod', cat: 'arith', fields: BINARY },
    avg: COMMON.avg,
    pow: COMMON.pow,
    sqrt: { sym: '√', cat: 'func', fields: UNARY },
    length: { sym: '‖v‖', cat: 'agg', fields: [AGG] },
    sin: { sym: 'sin', cat: 'trig', fields: UNARY },
    cos: { sym: 'cos', cat: 'trig', fields: UNARY },
    ceil: { sym: '⌈x⌉', cat: 'round', fields: UNARY },
    floor: { sym: '⌊x⌋', cat: 'round', fields: UNARY },
    round: { sym: 'rnd', cat: 'round', fields: UNARY },
    truncate: { sym: 'trunc', cat: 'round', fields: UNARY },
    max: COMMON.max,
    min: COMMON.min,
    conditional: COMMON.conditional,
    number_dispatcher: COMMON.number_dispatcher,
    weighted_list: COMMON.weighted_list,
    constant: COMMON.constant,
    uniform: COMMON.uniform,
    from_int: { sym: 'float', cat: 'conv', fields: [R('input', { num: 'int' })] },
    storage: COMMON.storage,
    enchantment_level: {
      sym: 'ENCH', cat: 'ctx',
      fields: [{ n: 'amount', t: 'lbv' }],
    },
    environment_attribute: COMMON.environment_attribute,
  };

  const INT_OPS = {
    add: COMMON.add,
    sub: COMMON.sub,
    mul: COMMON.mul,
    abs: COMMON.abs,
    negate: COMMON.negate,
    floor_div: { sym: '⌊÷⌋', cat: 'arith', fields: BINARY },
    div: { sym: '÷', cat: 'arith', fields: BINARY },
    floor_mod: { sym: 'fmod', cat: 'arith', fields: BINARY },
    mod: { sym: 'mod', cat: 'arith', fields: BINARY },
    avg: Object.assign({}, COMMON.avg),
    pow: Object.assign({}, COMMON.pow),
    max: COMMON.max,
    min: COMMON.min,
    conditional: COMMON.conditional,
    number_dispatcher: COMMON.number_dispatcher,
    weighted_list: COMMON.weighted_list,
    constant: COMMON.constant,
    binomial: {
      sym: 'B(n,p)', cat: 'rand',
      fields: [R('n', { num: 'int' }), R('p', { num: 'float' })],
    },
    uniform: Object.assign({}, COMMON.uniform),
    from_float: { sym: 'int', cat: 'conv', fields: [R('input', { num: 'float' })] },
    score: {
      sym: 'SCR', cat: 'ctx',
      fields: [
        { n: 'target', t: 'scoreTarget' },
        { n: 'score', t: 'str', def: 'objective', ph: 'objective' },
        R('fallback', { opt: true }),
      ],
    },
    storage: COMMON.storage,
    environment_attribute: COMMON.environment_attribute,
  };

  const OPS = { float: FLOAT_OPS, int: INT_OPS };

  const FLOAT_ATTRS = [
    'visual/cloud_height', 'visual/fog_start_distance', 'visual/moon_angle', 'visual/star_angle',
    'visual/sun_angle', 'visual/water_fog_start_distance', 'visual/cloud_fog_end_distance',
    'visual/fog_end_distance', 'visual/sky_fog_end_distance', 'visual/water_fog_end_distance',
    'visual/sky_light_factor', 'visual/star_brightness', 'audio/music_volume',
    'gameplay/cat_waking_up_gift_chance', 'gameplay/creature_world_gen_spawn_probability',
    'gameplay/surface_slime_spawn_chance', 'gameplay/turtle_egg_hatch_chance', 'gameplay/sky_light_level',
  ];
  const ATTRS = { float: FLOAT_ATTRS, int: [] };
  const ENTITY_TARGETS = ['this', 'attacker', 'direct_attacker', 'attacking_player', 'target_entity', 'interacting_entity'];
  const LBV_TYPES = ['linear', 'clamped', 'exponent', 'fraction', 'levels_squared', 'lookup'];
  const CAT_NAMES = {};

  /** Fill operation names/descriptions and category names in the current language. */
  function applyLang() {
    for (const kind of ['float', 'int']) {
      for (const [name, op] of Object.entries(OPS[kind])) {
        op.name = tr('op.' + name);
        op.desc = tr(I18n.has(`desc.${kind}.${name}`) ? `desc.${kind}.${name}` : 'desc.' + name);
      }
    }
    for (const c of ['arith', 'func', 'trig', 'round', 'agg', 'cond', 'rand', 'const', 'conv', 'ctx']) CAT_NAMES[c] = tr('cat.' + c);
  }
  applyLang();

  // ───────────────────────────── helpers ─────────────────────────────
  let typePrefix = 'minecraft:';
  function setTypePrefix(p) { typePrefix = p || ''; }
  function T(name) { return typePrefix + name; }
  function stripNs(s) { return typeof s === 'string' ? s.replace(/^minecraft:/, '') : s; }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function typeName(node) { return isObj(node) && typeof node.type === 'string' ? stripNs(node.type) : undefined; }
  function opOf(node, kind) { const t = typeName(node); return t ? OPS[kind][t] : undefined; }
  function fieldKind(f, kind) { return !f.num || f.num === 'same' ? kind : f.num; }
  function normId(id) {
    if (typeof id !== 'string') return id;
    const tag = id.startsWith('#');
    const s = tag ? id.slice(1) : id;
    return (tag ? '#' : '') + (s.includes(':') ? s : 'minecraft:' + s);
  }
  function shortId(id) { return typeof id === 'string' ? id.replace(/^(#?)minecraft:/, '$1') : String(id); }

  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function getAt(root, path) {
    let n = root;
    for (const k of path) {
      if (n === null || typeof n !== 'object') return undefined;
      n = n[k];
    }
    return n;
  }
  function setAt(root, path, val) {
    if (!path.length) return clone(val);
    const r = clone(root);
    let n = r;
    for (let i = 0; i < path.length - 1; i++) {
      const k = path[i];
      if (n[k] === null || typeof n[k] !== 'object') n[k] = typeof path[i + 1] === 'number' ? [] : {};
      n = n[k];
    }
    const last = path[path.length - 1];
    if (val === undefined) {
      if (Array.isArray(n)) n.splice(last, 1); else delete n[last];
    } else n[last] = clone(val);
    return r;
  }
  function deleteAt(root, path) { return setAt(root, path, undefined); }
  function samePath(a, b) { return a.length === b.length && a.every((x, i) => x === b[i]); }
  function isPrefix(pre, p) { return pre.length <= p.length && pre.every((x, i) => x === p[i]); }

  function fmtNum(n, kind) {
    if (typeof n !== 'number' || !isFinite(n)) return String(n);
    if (kind === 'int') return String(Math.trunc(n));
    const r = Math.abs(n) >= 1e7 || (Math.abs(n) < 1e-4 && n !== 0) ? n.toExponential(4) : String(+n.toPrecision(7));
    return r;
  }

  // ───────────────────────────── tree walking ─────────────────────────────
  /** Child provider slots of a node: [{ rel, kind, label, missing, optional, field }] */
  function childSlots(node, kind) {
    const op = opOf(node, kind);
    if (!op) return [];
    const out = [];
    for (const f of op.fields) {
      const k = fieldKind(f, kind);
      const v = node[f.n];
      switch (f.t) {
        case 'ref':
          out.push({ rel: [f.n], kind: k, label: f.n, field: f.n, missing: v === undefined, optional: !!f.opt });
          break;
        case 'agg':
          if (Array.isArray(v)) v.forEach((_, i) => out.push({ rel: [f.n, i], kind: k, label: `${f.n}[${i}]`, field: f.n, index: i, agg: true }));
          else out.push({ rel: [f.n], kind: k, label: f.n, field: f.n, missing: v === undefined });
          break;
        case 'cases':
          if (Array.isArray(v)) v.forEach((_, i) => out.push({ rel: [f.n, i, 'value'], kind: k, label: `case ${i + 1}`, field: f.n, index: i, caseItem: true }));
          break;
        case 'weighted':
          if (Array.isArray(v)) v.forEach((e, i) => out.push({ rel: [f.n, i, 'data'], kind: k, label: `weight ${isObj(e) ? e.weight : '?'}`, field: f.n, index: i, weighted: true }));
          break;
      }
    }
    return out;
  }

  /** Visit every provider slot (including missing ones). */
  function walk(node, kind, cb, path, depth, meta) {
    path = path || [];
    depth = depth || 0;
    cb(Object.assign({ node, kind, path, depth, label: 'root' }, meta || {}));
    for (const s of childSlots(node, kind)) {
      walk(node === undefined ? undefined : getAt(node, s.rel), s.kind, cb, path.concat(s.rel), depth + 1, {
        label: s.label, missing: s.missing, optional: s.optional, parentPath: path, slot: s,
      });
    }
  }

  function slotList(root, kind) { const a = []; walk(root, kind, (e) => a.push(e)); return a; }
  function slotAt(root, kind, path) { return slotList(root, kind).find((e) => samePath(e.path, path)); }
  /** The deepest provider slot whose path is a prefix of `path`. */
  function nearestSlot(root, kind, path) {
    let best = { path: [], kind };
    for (const e of slotList(root, kind)) if (isPrefix(e.path, path) && e.path.length >= best.path.length) best = e;
    return best;
  }

  // ───────────────────────────── formula ─────────────────────────────
  // A formula is { path, kind, cls, parts: (string | formula | {sup: formula} | {pred, path})[] }

  /** What a condition is: told by `type`, as providers came with 26.3; by `condition` where it was written the older way. */
  const condName = (c) => (isObj(c) ? stripNs(c.type ?? c.condition) : undefined);
  /** Written the older way, which the game refuses in a provider. */
  const isOldCond = (c) => (Array.isArray(c) ? c.some(isOldCond) : isObj(c) && ((c.type === undefined && c.condition !== undefined) || isOldCond(c.term) || isOldCond(c.terms)));

  function predText(c) {
    if (typeof c === 'string') return shortId(c);
    if (isObj(c)) {
      const t = shortId(c.type || c.condition || '?');
      if (t === 'random_chance' && typeof c.chance === 'number') return `${Math.round(c.chance * 1000) / 10}%`;
      return t;
    }
    if (Array.isArray(c)) return c.map(predText).join(' ∧ ');
    return '?';
  }

  function lbvText(v) {
    if (typeof v === 'number') return fmtNum(v, 'float');
    if (!isObj(v)) return '?';
    const t = stripNs(v.type);
    switch (t) {
      case 'linear': return `${fmtNum(v.base, 'float')} + ${fmtNum(v.per_level_above_first, 'float')}·(L−1)`;
      case 'clamped': return `clamp(${lbvText(v.value)}, ${v.min}, ${v.max})`;
      case 'exponent': return `(${lbvText(v.base)})^(${lbvText(v.power)})`;
      case 'fraction': return `(${lbvText(v.numerator)})/(${lbvText(v.denominator)})`;
      case 'levels_squared': return `L² + ${fmtNum(v.added, 'float')}`;
      case 'lookup': return `lookup[${(v.values || []).map(lbvText).join(', ')}; ${lbvText(v.fallback)}]`;
      default: return t || '?';
    }
  }

  function scoreTargetText(t) {
    if (typeof t === 'string') return t;
    if (isObj(t)) {
      const ty = stripNs(t.type);
      if (ty === 'fixed') return `"${t.name}"`;
      if (ty === 'context') return String(t.target);
    }
    return '?';
  }

  function formula(node, kind, path) {
    path = path || [];
    const F = (cls, parts) => ({ path, kind, cls, parts });
    if (node === undefined) return F('missing', ['0']);
    if (typeof node === 'number') return F('num', [fmtNum(node, kind)]);
    if (typeof node === 'string') return node.startsWith('#') ? F('tag', [shortId(node)]) : F('ref', ['⟨' + shortId(node) + '⟩']);
    if (Array.isArray(node)) return F('list', ['[', ...join(node.map((n, i) => formula(n, kind, path.concat([i]))), ', '), ']']);
    const name = typeName(node);
    const op = opOf(node, kind);
    if (!op) return F('err', ['?' + (name || tr('ev.noType'))]);
    const sub = (field, k) => {
      const f = op.fields.find((x) => x.n === field);
      return formula(node[field], k || (f ? fieldKind(f, kind) : kind), path.concat([field]));
    };
    const list = (field) => {
      const v = node[field];
      if (Array.isArray(v)) return v.map((n, i) => formula(n, kind, path.concat([field, i])));
      return [formula(v, kind, path.concat([field]))];
    };
    const pred = (p, pp) => ({ pred: predText(p), path: pp });
    const fn = (nm, args) => F('op', [nm + '(', ...join(args, ', '), ')']);
    switch (name) {
      case 'add': return F('op', ['(', ...join(list('inputs'), ' + '), ')']);
      case 'mul': return F('op', ['(', ...join(list('inputs'), ' × '), ')']);
      case 'sub': return F('op', ['(', sub('left'), ' − ', sub('right'), ')']);
      case 'div': return F('op', ['(', sub('left'), ' ÷ ', sub('right'), ')']);
      case 'mod': return F('op', ['(', sub('left'), ' mod ', sub('right'), ')']);
      case 'floor_div': return F('op', ['⌊', sub('left'), ' ÷ ', sub('right'), '⌋']);
      case 'floor_mod': return F('op', ['(', sub('left'), ' fmod ', sub('right'), ')']);
      case 'pow': return F('op', [sub('base'), { sup: sub('exponent') }]);
      case 'abs': return F('op', ['|', sub('input'), '|']);
      case 'negate': return F('op', ['−', sub('input')]);
      case 'sqrt': return F('op', ['√(', sub('input'), ')']);
      case 'length': return F('op', ['‖', ...join(list('inputs'), ', '), '‖']);
      case 'sin': case 'cos': return fn(name, [sub('input')]);
      case 'ceil': return F('op', ['⌈', sub('input'), '⌉']);
      case 'floor': return F('op', ['⌊', sub('input'), '⌋']);
      case 'round': return fn('round', [sub('input')]);
      case 'truncate': return fn('trunc', [sub('input')]);
      case 'max': case 'min': case 'avg': return fn(name, list('inputs'));
      case 'conditional':
        return F('op', ['(', pred(node.condition, path.concat(['condition'])), ' ? ', sub('on_true'), ' : ', sub('on_false'), ')']);
      case 'number_dispatcher': {
        const parts = ['case{ '];
        (Array.isArray(node.cases) ? node.cases : []).forEach((c, i) => {
          parts.push(pred(c && c.condition, path.concat(['cases', i, 'condition'])), ' → ', formula(c && c.value, kind, path.concat(['cases', i, 'value'])), '; ');
        });
        parts.push('else → ', sub('default'), ' }');
        return F('op', parts);
      }
      case 'weighted_list': {
        const parts = ['pick{ '];
        const d = Array.isArray(node.distribution) ? node.distribution : [];
        d.forEach((e, i) => {
          if (i) parts.push(', ');
          parts.push(`${isObj(e) ? e.weight : '?'}:`, formula(isObj(e) ? e.data : undefined, kind, path.concat(['distribution', i, 'data'])));
        });
        parts.push(' }');
        return F('op', parts);
      }
      case 'constant': return F('num', [fmtNum(Number(node.value), kind)]);
      case 'uniform': return F('op', [kind === 'int' ? 'randInt[' : 'rand[', sub('min'), ', ', sub('max'), ']']);
      case 'binomial': return F('op', ['B(', sub('n'), ', ', sub('p'), ')']);
      case 'from_int': return fn('float', [sub('input')]);
      case 'from_float': return fn('int', [sub('input')]);
      case 'storage': {
        const parts = [`storage〔${shortId(node.storage)} ${node.path ?? ''}〕`];
        if (node.fallback !== undefined) parts.push(' ?? ', sub('fallback'));
        return F('ctx', parts);
      }
      case 'score': {
        const parts = [`score〔${scoreTargetText(node.target)} · ${node.score ?? ''}〕`];
        if (node.fallback !== undefined) parts.push(' ?? ', sub('fallback'));
        return F('ctx', parts);
      }
      case 'environment_attribute': return F('ctx', [`env〔${shortId(node.attribute)}〕`]);
      case 'enchantment_level': return F('ctx', [`ench(${lbvText(node.amount)})`]);
      default: return F('err', ['?' + name]);
    }
  }

  function join(arr, sep) {
    const out = [];
    arr.forEach((x, i) => { if (i) out.push(sep); out.push(x); });
    return out;
  }

  function formulaText(f) {
    if (typeof f === 'string') return f;
    if (f.sup) return '^' + wrapIfComplex(formulaText(f.sup));
    if (f.pred !== undefined) return '[' + f.pred + ']';
    return f.parts.map(formulaText).join('');
  }
  function wrapIfComplex(s) { return /^[\w.−-]+$/.test(s) ? s : '(' + s + ')'; }

  // ───────────────────────────── evaluation ─────────────────────────────
  class EvalError extends Error {}

  function varKey(kind, node, extra) {
    switch (kind) {
      case 'storage': return `storage:${normId(node.storage)}:${node.path}`;
      case 'score': return `score:${JSON.stringify(node.target)}:${node.score}`;
      case 'env': return `env:${normId(node.attribute)}`;
      case 'pred': return `pred:${typeof extra === 'string' ? normId(extra) : JSON.stringify(extra)}`;
      case 'ref': return `ref:${normId(node)}`;
      case 'tag': return `tag:${normId(node)}`;
    }
    return kind;
  }

  function isRandomChance(c) {
    return condName(c) === 'random_chance' && typeof c.chance === 'number';
  }

  function testPred(c, env) {
    if (isRandomChance(c)) return env.rng() < c.chance;
    if (condName(c) === 'inverted') return !testPred(c.term, env);
    if (Array.isArray(c)) return c.every((x) => testPred(x, env));
    const v = env.vars[varKey('pred', null, c)];
    return v === undefined ? true : !!v;
  }

  function lbvEval(v, L) {
    if (typeof v === 'number') return v;
    if (!isObj(v)) throw new EvalError(tr('ev.badLbv'));
    switch (stripNs(v.type)) {
      case 'linear': return (+v.base || 0) + (+v.per_level_above_first || 0) * (L - 1);
      case 'clamped': return Math.min(Math.max(lbvEval(v.value, L), +v.min), +v.max);
      case 'exponent': return Math.pow(lbvEval(v.base, L), lbvEval(v.power, L));
      case 'fraction': { const d = lbvEval(v.denominator, L); return d === 0 ? 0 : lbvEval(v.numerator, L) / d; }
      case 'levels_squared': return L * L + (+v.added || 0);
      case 'lookup': {
        const vals = Array.isArray(v.values) ? v.values : [];
        return L - 1 < vals.length && L >= 1 ? lbvEval(vals[L - 1], L) : lbvEval(v.fallback, L);
      }
      default: throw new EvalError(tr('ev.unknownLbv', v.type));
    }
  }

  function intPow(b, e) {
    let r = 1;
    b |= 0;
    while (e > 0) {
      if (e & 1) r = Math.imul(r, b);
      b = Math.imul(b, b);
      e >>>= 1;
    }
    return r;
  }

  function ev(node, kind, env) {
    if (++env.depth > 400) throw new EvalError(tr('ev.tooDeep'));
    try { return evInner(node, kind, env); } finally { env.depth--; }
  }

  function evInner(node, kind, env) {
    const I = kind === 'int';
    const fix = (v) => (I ? Math.trunc(v) | 0 : Math.fround(v));
    if (node === undefined || node === null) return 0;
    if (typeof node === 'number') return fix(node);
    if (typeof node === 'string') return evRef(node, kind, env);
    if (!isObj(node)) throw new EvalError(tr('ev.badValue'));
    if (typeof node.$macro === 'string') return fix(+(env.vars['macro:' + node.$macro] ?? 0)); // $(name): value known only when the macro runs
    const name = typeName(node);
    const op = OPS[kind][name];
    if (!op) throw new EvalError(tr('ev.notInKind', tr('kind.' + kind), node.type));
    const need = (f) => {
      if (node[f] === undefined) throw new EvalError(tr('ev.needField', name, f));
    };
    const c = (f, k) => { const fd = op.fields.find((x) => x.n === f); need(f); return ev(node[f], k || (fd ? fieldKind(fd, kind) : kind), env); };
    const opt = (f) => (node[f] === undefined ? 0 : c(f));
    const list = () => {
      const v = node.inputs;
      if (v === undefined) throw new EvalError(tr('ev.needField', name, 'inputs'));
      if (Array.isArray(v)) {
        if (!v.length) throw new EvalError(tr('ev.emptyInputs', name));
        return v.map((x) => ev(x, kind, env));
      }
      if (typeof v === 'string' && v.startsWith('#')) {
        const tv = env.vars[varKey('tag', v)];
        return Array.isArray(tv) ? tv : [tv === undefined ? 0 : +tv];
      }
      return [ev(v, kind, env)];
    };
    const nz = (r) => { if (I && r === 0) throw new EvalError(tr('ev.divZero')); return r; };
    switch (name) {
      case 'add': return fix(list().reduce((a, b) => (I ? (a + b) | 0 : a + b), 0));
      case 'mul': return I ? list().reduce((a, b) => Math.imul(a, b), 1) : fix(list().reduce((a, b) => a * b, 1));
      case 'sub': return fix(c('left') - c('right'));
      case 'abs': return fix(Math.abs(c('input')));
      case 'negate': return fix(-c('input'));
      case 'div': { const l = c('left'), r = nz(c('right')); return fix(I ? Math.trunc(l / r) : l / r); }
      case 'floor_div': { const l = c('left'), r = nz(c('right')); return fix(Math.floor(l / r)); }
      case 'mod': { const l = c('left'), r = nz(c('right')); return fix(l % r); }
      case 'floor_mod': { const l = c('left'), r = nz(c('right')); return fix(((l % r) + r) % r); }
      case 'avg': { const v = list(); const s = v.reduce((a, b) => a + b, 0); return fix(I ? Math.trunc(s / v.length) : s / v.length); }
      case 'pow': {
        const b = c('base'), e = c('exponent');
        if (I) { if (e < 0) throw new EvalError(tr('ev.negPow')); return intPow(b, e); }
        return fix(Math.pow(b, e));
      }
      case 'sqrt': return fix(Math.sqrt(c('input')));
      case 'length': return fix(Math.sqrt(list().reduce((a, b) => a + b * b, 0)));
      case 'sin': return fix(Math.sin(c('input')));
      case 'cos': return fix(Math.cos(c('input')));
      case 'ceil': return fix(Math.ceil(c('input')));
      case 'floor': return fix(Math.floor(c('input')));
      case 'round': return fix(Math.floor(c('input') + 0.5));
      case 'truncate': return fix(Math.trunc(c('input')));
      case 'max': return fix(Math.max(...list()));
      case 'min': return fix(Math.min(...list()));
      case 'conditional': need('condition'); return testPred(node.condition, env) ? c('on_true') : opt('on_false');
      case 'number_dispatcher': {
        for (const cs of Array.isArray(node.cases) ? node.cases : []) {
          if (isObj(cs) && testPred(cs.condition, env)) return ev(cs.value, kind, env);
        }
        return opt('default');
      }
      case 'weighted_list': {
        const d = (Array.isArray(node.distribution) ? node.distribution : []).filter(isObj);
        const total = d.reduce((a, e) => a + Math.max(0, +e.weight || 0), 0);
        if (!d.length || total <= 0) throw new EvalError(tr('ev.zeroWeight'));
        let r = env.rng() * total;
        for (const e of d) { r -= Math.max(0, +e.weight || 0); if (r < 0) return ev(e.data, kind, env); }
        return ev(d[d.length - 1].data, kind, env);
      }
      case 'constant': return fix(+node.value || 0);
      case 'uniform': {
        const lo = c('min'), hi = c('max');
        if (I) return hi < lo ? lo : (lo + Math.floor(env.rng() * (hi - lo + 1))) | 0;
        return fix(lo + env.rng() * (hi - lo));
      }
      case 'binomial': {
        const n = c('n'), p = c('p');
        let k = 0;
        for (let i = 0; i < n && i < 100000; i++) if (env.rng() < p) k++;
        return k;
      }
      case 'from_int': return Math.fround(c('input'));
      case 'from_float': return Math.floor(c('input')) | 0;
      case 'storage': {
        const v = env.vars[varKey('storage', node)];
        return v === undefined || v === '' ? opt('fallback') : fix(+v);
      }
      case 'score': {
        const v = env.vars[varKey('score', node)];
        return v === undefined || v === '' ? opt('fallback') : fix(+v);
      }
      case 'environment_attribute': { const v = env.vars[varKey('env', node)]; return fix(+(v ?? 0)); }
      case 'enchantment_level': return fix(lbvEval(node.amount, env.level));
      default: throw new EvalError(tr('ev.unknownType', node.type));
    }
  }

  function evRef(s, kind, env) {
    const id = normId(s);
    if (id.startsWith('#')) return +(env.vars[varKey('tag', s)] ?? 0);
    const ref = env.refs && env.refs[id];
    if (ref && ref.kind === kind && ref.json !== undefined) {
      if (env.stack.includes(id)) throw new EvalError(tr('ev.loop', env.stack.concat(id).map(shortId).join(' → ')));
      env.stack.push(id);
      try { return ev(ref.json, kind, env); } finally { env.stack.pop(); }
    }
    return +(env.vars[varKey('ref', s)] ?? 0);
  }

  /** Evaluate many times, returns statistics. opts: { vars, refs, level, samples } */
  function simulate(node, kind, opts) {
    opts = opts || {};
    let draws = 0;
    const rng = opts.rng || Math.random;
    const env = { vars: opts.vars || {}, refs: opts.refs || {}, level: opts.level ?? 1, rng: () => { draws++; return rng(); }, depth: 0, stack: opts.stack ? opts.stack.slice() : [] };
    let first;
    try { first = ev(node, kind, env); } catch (e) { return { error: e instanceof EvalError ? e.message : String(e && e.message || e) }; }
    if (draws === 0) return { value: first, random: false };
    const n = Math.max(2, opts.samples || 2000);
    const vals = [first];
    try { for (let i = 1; i < n; i++) vals.push(ev(node, kind, env)); } catch (e) { return { error: e.message, random: true }; }
    let min = Infinity, max = -Infinity, sum = 0;
    for (const v of vals) { if (v < min) min = v; if (v > max) max = v; sum += v; }
    const mean = sum / vals.length;
    const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) * (v - mean), 0) / vals.length);
    // histogram
    let bins;
    if (kind === 'int' && max - min <= 40) {
      bins = [];
      for (let x = min; x <= max; x++) bins.push({ x0: x, x1: x, c: 0 });
      for (const v of vals) bins[v - min].c++;
    } else {
      const B = 24;
      const w = (max - min) / B || 1;
      bins = Array.from({ length: B }, (_, i) => ({ x0: min + i * w, x1: min + (i + 1) * w, c: 0 }));
      for (const v of vals) bins[Math.min(B - 1, Math.floor((v - min) / w))].c++;
    }
    return { random: true, value: first, min, max, mean, sd, n: vals.length, bins };
  }

  /** Collect all external inputs the expression depends on. */
  function collectVars(root, kind, refs, seen) {
    seen = seen || new Set();
    const out = new Map();
    const add = (key, v) => { if (!out.has(key)) out.set(key, Object.assign({ key }, v)); };
    const predWalk = (c) => {
      if (isRandomChance(c)) return;
      if (condName(c) === 'inverted') return predWalk(c.term);
      if (Array.isArray(c)) return c.forEach(predWalk);
      if (c === undefined) return;
      add(varKey('pred', null, c), { type: 'bool', label: tr('var.cond', predText(c)), def: true });
    };
    walk(root, kind, (e) => {
      const n = e.node;
      if (typeof n === 'string') {
        const id = normId(n);
        if (id.startsWith('#')) { add(varKey('tag', n), { type: 'num', kind: e.kind, label: tr('var.tag', shortId(n)), def: 0 }); return; }
        const r = refs && refs[id];
        if (r && r.kind === e.kind && r.json !== undefined && !seen.has(id)) {
          seen.add(id);
          for (const v of collectVars(r.json, r.kind, refs, seen)) add(v.key, v);
        } else if (!r || r.kind !== e.kind) add(varKey('ref', n), { type: 'num', kind: e.kind, label: tr('var.refMissing', shortId(n)), def: 0 });
        return;
      }
      const t = typeName(n);
      if (!t) return;
      if (t === 'storage') add(varKey('storage', n), { type: 'num', kind: e.kind, label: `storage ${shortId(n.storage)} ${n.path}`, def: '', fallback: n.fallback !== undefined || true });
      else if (t === 'score') add(varKey('score', n), { type: 'num', kind: e.kind, label: `score ${scoreTargetText(n.target)} · ${n.score}`, def: '', fallback: true });
      else if (t === 'environment_attribute') add(varKey('env', n), { type: 'num', kind: 'float', label: `env ${shortId(n.attribute)}`, def: 0 });
      else if (t === 'enchantment_level') add('level', { type: 'level', label: tr('var.level'), def: 1 });
      else if (t === 'conditional') predWalk(n.condition);
      else if (t === 'number_dispatcher') (Array.isArray(n.cases) ? n.cases : []).forEach((c) => isObj(c) && predWalk(c.condition));
      else if (t === 'storage' || t === 'score') {}
      if (isObj(n.inputs) === false && typeof n.inputs === 'string' && n.inputs.startsWith('#')) {
        add(varKey('tag', n.inputs), { type: 'num', kind: e.kind, label: tr('var.tag', shortId(n.inputs)), def: 0 });
      }
    });
    return [...out.values()];
  }

  // ───────────────────────────── editing ─────────────────────────────
  function defaultPred() { return { type: T('random_chance'), chance: 0.5 }; }

  function convertSeed(slotKind, node, nodeKind) {
    if (node === undefined) return 0;
    if (slotKind === nodeKind) return clone(node);
    if (typeof node === 'number') return slotKind === 'int' ? Math.trunc(node) : node;
    return { type: T(slotKind === 'int' ? 'from_float' : 'from_int'), input: clone(node) };
  }

  /**
   * Build a fresh op node of `name`, filling provider slots with `seeds` ([{node, kind}]).
   * Returns { node, focus } where focus is the relative path of the first un-seeded slot.
   */
  function fresh(name, kind, seeds) {
    seeds = seeds || [];
    const op = OPS[kind][name];
    if (!op) throw new Error('unknown op ' + name);
    const o = { type: T(name) };
    let si = 0;
    let focus = null;
    const take = (k, rel) => {
      if (si < seeds.length) { const s = seeds[si++]; return convertSeed(k, s.node, s.kind); }
      if (!focus) focus = rel;
      return 0;
    };
    for (const f of op.fields) {
      const k = fieldKind(f, kind);
      switch (f.t) {
        case 'ref':
          if (f.opt && !f.inc && si >= seeds.length) break;
          o[f.n] = take(k, [f.n]);
          break;
        case 'agg': {
          const arr = [];
          while (si < seeds.length) arr.push(take(k));
          while (arr.length < 2) arr.push(take(k, [f.n, arr.length]));
          o[f.n] = arr;
          break;
        }
        case 'cases': {
          const arr = [];
          do arr.push({ condition: defaultPred(), value: take(k, [f.n, arr.length, 'value']) }); while (si < seeds.length);
          o[f.n] = arr;
          break;
        }
        case 'weighted': {
          const arr = [];
          while (si < seeds.length) arr.push({ weight: 1, data: take(k) });
          while (arr.length < 2) arr.push({ weight: 1, data: take(k, [f.n, arr.length, 'data']) });
          o[f.n] = arr;
          break;
        }
        case 'pred': o[f.n] = defaultPred(); break;
        case 'str': o[f.n] = f.def || ''; break;
        case 'attr': o[f.n] = ATTRS[kind][0] ? 'minecraft:' + ATTRS[kind][0] : ''; break;
        case 'lbv': o[f.n] = { type: T('linear'), base: 1, per_level_above_first: 1 }; break;
        case 'scoreTarget': o[f.n] = 'this'; break;
        case 'num': {
          const s = seeds[si];
          if (s && typeof s.node === 'number') { si++; o[f.n] = kind === 'int' ? Math.trunc(s.node) : s.node; }
          else o[f.n] = 0;
          break;
        }
      }
    }
    return { node: o, focus };
  }

  function hasSlots(name, kind) {
    const op = OPS[kind][name];
    return !!op && op.fields.some((f) => ['ref', 'agg', 'cases', 'weighted', 'num'].includes(f.t) && !(f.t === 'ref' && f.opt && !f.inc));
  }

  /** Wrap `node` with op `name`. Leaf/context ops replace the node instead. */
  function wrap(node, kind, name) {
    if (!hasSlots(name, kind) || name === 'constant') {
      const seeds = name === 'constant' && typeof node === 'number' ? [{ node, kind }] : [];
      return fresh(name, kind, seeds);
    }
    return fresh(name, kind, node === undefined ? [] : [{ node, kind }]);
  }

  /** Change the type of an op node while keeping children / compatible fields. */
  function morph(node, kind, name) {
    const seeds = [];
    if (typeof node === 'number') seeds.push({ node, kind });
    else if (typeof node === 'string') seeds.push({ node, kind });
    else for (const s of childSlots(node, kind)) if (!s.missing) seeds.push({ node: getAt(node, s.rel), kind: s.kind });
    const oldName = typeName(node);
    if (oldName === 'constant' && typeof node.value === 'number') seeds.push({ node: node.value, kind });
    const res = fresh(name, kind, seeds);
    const newOp = OPS[kind][name];
    if (isObj(node) && newOp) {
      for (const f of newOp.fields) {
        if (['pred', 'str', 'attr', 'lbv', 'scoreTarget'].includes(f.t) && node[f.n] !== undefined) res.node[f.n] = clone(node[f.n]);
      }
      // keep namespace style of the original type
      if (typeof node.type === 'string' && !node.type.includes(':')) res.node.type = name;
    }
    return res;
  }

  /** Replace an op node with its first child (unwrap). */
  function unwrap(node, kind) {
    const first = childSlots(node, kind).find((s) => !s.missing);
    if (!first) return undefined;
    return convertSeed(kind, getAt(node, first.rel), first.kind);
  }

  function opsFor(kind) { return OPS[kind]; }

  // ───────────────────────────── problems of pills ─────────────────────────────
  // As the text component editor does: what Minecraft refuses (and with it the whole provider or function),
  // and what it takes but that may give nothing, so that the fallback is used.

  const RL = /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/;
  const MACRO = /\$\([A-Za-z0-9_]+\)/;
  /** Whether an NBT path is written as the game reads it: names, quoted names, [index], [{…}], {…}, joined by dots. */
  function nbtPathOk(p) {
    if (typeof p !== 'string' || !p.length) return false;
    let i = 0;
    const s = p;
    const skipString = () => { const q = s[i++]; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; } if (s[i] !== q) return false; i++; return true; };
    const skipCompound = () => { let depth = 0; while (i < s.length) { const c = s[i]; if (c === '"' || c === "'") { if (!skipString()) return false; continue; } if (c === '{') depth++; if (c === '}') { depth--; if (!depth) { i++; return true; } } i++; } return false; };
    let first = true;
    while (i < s.length) {
      if (!first) { if (s[i] !== '.') { if (s[i] !== '[' && s[i] !== '{') return false; } else { i++; if (i >= s.length) return false; } }
      first = false;
      const start = i;
      if (s[i] === '"' || s[i] === "'") { if (!skipString()) return false; }
      else while (i < s.length && !/[\s.[\]{}"']/.test(s[i])) i++;
      if (s[i] === '{') { if (!skipCompound()) return false; }
      while (s[i] === '[') {
        i++;
        if (s[i] === '{') { if (!skipCompound()) return false; }
        else while (i < s.length && /[-0-9]/.test(s[i])) i++;
        if (s[i] !== ']') return false;
        i++;
      }
      if (i === start) return false;
      if (i < s.length && s[i] !== '.' && s[i] !== '[' && s[i] !== '{') return false;
    }
    return true;
  }

  /**
   * The problems of a pill: `invalid` lists what makes Minecraft refuse it; `warn` says why it may give nothing.
   * facts: the objectives and storages of the datapack, when known; refs: the providers of the workspace.
   */
  function pillProblems(v, cond, { refs, facts } = {}) {
    const invalid = [];
    let warn;
    const known = (list, x) => !facts || !Array.isArray(list) || !list.length || list.includes(x);
    if (cond) {
      if (isOldCond(v)) invalid.push(tr('pp.oldCondition'));
      else if (typeof v === 'string' && !MACRO.test(v) && !RL.test(v)) invalid.push(tr('pp.badId', v));
      return { invalid, warn };
    }
    if (typeof v === 'string') {
      if (MACRO.test(v)) return { invalid, warn };
      const tag = v.startsWith('#');
      if (!RL.test(tag ? v.slice(1) : v)) invalid.push(tr('pp.badId', v));
      else if (refs && !refs[normId(v)] && !tag) warn = tr('pp.refMissing');
      return { invalid, warn };
    }
    switch (typeName(v)) {
      case 'storage': {
        if (typeof v.storage !== 'string' || !RL.test(v.storage)) { if (!MACRO.test(v.storage ?? '')) invalid.push(tr('pp.badStorage', v.storage ?? '')); }
        if (typeof v.path !== 'string' || (!MACRO.test(v.path) && !nbtPathOk(v.path))) invalid.push(tr('pp.badPath', v.path ?? ''));
        if (!invalid.length && !MACRO.test(v.storage) && facts && !known((facts.storages || []).map(normId), normId(v.storage))) warn = tr('pp.storageUnknown');
        break;
      }
      case 'score': {
        const t = v.target;
        if (typeof t === 'string' ? !ENTITY_TARGETS.includes(stripNs(t)) && !MACRO.test(t) : isObj(t) ? (stripNs(t.type) === 'fixed' ? typeof t.name !== 'string' || !t.name.length : stripNs(t.type) === 'context' ? !ENTITY_TARGETS.includes(stripNs(t.target)) : false) : true) invalid.push(tr('pp.badHolder'));
        if (typeof v.score !== 'string' || (!MACRO.test(v.score) && !/^[A-Za-z0-9_.+-]+$/.test(v.score))) invalid.push(tr('pp.badObjective', v.score ?? ''));
        if (!invalid.length && !MACRO.test(v.score) && facts && !known(facts.objectives, v.score)) warn = tr('pp.objectiveUnknown');
        break;
      }
      case 'environment_attribute': {
        if (typeof v.attribute !== 'string' || !RL.test(v.attribute)) invalid.push(tr('pp.badId', v.attribute ?? ''));
        else if (!FLOAT_ATTRS.includes(stripNs(v.attribute))) warn = tr('pp.attrUnknown');
        break;
      }
    }
    return { invalid, warn };
  }

  /**
   * A provider of one kind as one of the other, for a command that changes between float and integer.
   * What both have is kept; what only the old kind has goes into from_float / from_int, and what was
   * converted from the new kind no longer is.
   */
  function toKind(node, from, to, refs) {
    if (from === to || node === undefined) return node;
    const wrapped = () => ({ type: T('from_' + from), input: clone(node) });
    // An integer would cut off each decimal by itself: computed as it is, only the result is cut.
    if (to === 'int' && !Array.isArray(node) && slotList(node, from).some((e) => e.kind === from && (typeof e.node === 'number' ? !Number.isInteger(e.node) : isObj(e.node) && typeName(e.node) === 'constant' && !Number.isInteger(e.node.value ?? 0)))) {
      if (!(isObj(node) && typeName(node) === 'from_' + to)) return wrapped();
    }
    if (Array.isArray(node)) return node.map((n) => toKind(n, from, to, refs));
    if (typeof node === 'string') {
      const ref = refs && refs[normId(node)];
      return ref && ref.kind === from ? wrapped() : node;
    }
    if (!isObj(node) || typeof node.type !== 'string') return clone(node);
    const name = typeName(node);
    if (name === 'from_' + to && node.input !== undefined) return clone(node.input);
    if (!OPS[from][name]) return clone(node);
    // Fields of another kind (the chance of binomial) are the same in both.
    if (!OPS[to][name]) return wrapped();
    // The attributes there are belong to one kind.
    if (name === 'environment_attribute' && ATTRS[from].includes(stripNs(String(node.attribute))) && !ATTRS[to].includes(stripNs(String(node.attribute)))) return wrapped();
    let out = clone(node);
    for (const s of childSlots(node, from)) {
      if (s.kind === from && !s.missing) out = setAt(out, s.rel, toKind(getAt(node, s.rel), from, to, refs));
    }
    return out;
  }

  return {
    toKind,
    OPS, FLOAT_OPS, INT_OPS, ATTRS, FLOAT_ATTRS, ENTITY_TARGETS, LBV_TYPES, CAT_NAMES,
    applyLang, setTypePrefix, T, stripNs, typeName, opOf, opsFor, normId, shortId, isObj, fieldKind,
    clone, getAt, setAt, deleteAt, samePath, isPrefix, fmtNum,
    childSlots, walk, slotList, slotAt, nearestSlot,
    formula, formulaText, predText, lbvText, scoreTargetText,
    simulate, collectVars, varKey, lbvEval, EvalError,
    fresh, wrap, morph, unwrap, defaultPred, convertSeed,
    pillProblems, nbtPathOk,
  };
});
