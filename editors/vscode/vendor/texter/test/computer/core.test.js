// Plain-node tests for media/core.js — run with `npm test`.
const assert = require('assert');
require('../../media/computer/i18n.js').setLang('ko'); // messages below are checked in Korean
const C = require('../../media/computer/core.js');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓', name); };
const val = (node, kind, opts) => {
  const r = C.simulate(node, kind, opts);
  if (r.error) throw new Error(r.error);
  return r.value;
};

t('float arithmetic', () => {
  assert.strictEqual(val({ type: 'minecraft:add', inputs: [1, 2, 3.5] }, 'float'), 6.5);
  assert.strictEqual(val({ type: 'sub', left: 10, right: 4 }, 'float'), 6);
  assert.strictEqual(val({ type: 'minecraft:pow', base: 2, exponent: 10 }, 'float'), 1024);
  assert.strictEqual(val({ type: 'length', inputs: [3, 4] }, 'float'), 5);
  assert.strictEqual(val({ type: 'round', input: 2.5 }, 'float'), 3);
  assert.strictEqual(val({ type: 'round', input: -2.5 }, 'float'), -2);
});

t('int division semantics (mcdoc examples)', () => {
  assert.strictEqual(val({ type: 'floor_mod', left: -5, right: 2 }, 'int'), 1);
  assert.strictEqual(val({ type: 'mod', left: -5, right: 2 }, 'int'), -1);
  assert.strictEqual(val({ type: 'floor_div', left: -5, right: 2 }, 'int'), -3);
  assert.strictEqual(val({ type: 'div', left: -5, right: 2 }, 'int'), -2);
  assert.strictEqual(val({ type: 'avg', inputs: [1, 2] }, 'int'), 1);
  assert.ok(C.simulate({ type: 'div', left: 1, right: 0 }, 'int').error);
  assert.ok(C.simulate({ type: 'pow', base: 2, exponent: -1 }, 'int').error);
});

t('int overflow wraps like Java', () => {
  assert.strictEqual(val({ type: 'mul', inputs: [2147483647, 2] }, 'int'), -2);
  assert.strictEqual(val({ type: 'add', inputs: [2147483647, 1] }, 'int'), -2147483648);
});

t('enchantment level', () => {
  const node = { type: 'enchantment_level', amount: { type: 'linear', base: 1.5, per_level_above_first: 0.5 } };
  assert.strictEqual(val(node, 'float', { level: 3 }), 2.5);
});

t('variables, fallback and conditions', () => {
  const sto = { type: 'storage', storage: 'a:b', path: 'x', fallback: 7 };
  assert.strictEqual(val(sto, 'float'), 7);
  assert.strictEqual(val(sto, 'float', { vars: { [C.varKey('storage', sto)]: 3 } }), 3);
  const cond = { type: 'conditional', condition: 'my:pred', on_true: 1, on_false: 2 };
  assert.strictEqual(val(cond, 'float'), 1);
  assert.strictEqual(val(cond, 'float', { vars: { [C.varKey('pred', null, 'my:pred')]: false } }), 2);
  const vars = C.collectVars({ type: 'add', inputs: [sto, cond] }, 'float', {});
  assert.deepStrictEqual(vars.map((v) => v.type).sort(), ['bool', 'num']);
});

t('random statistics', () => {
  const r = C.simulate({ type: 'uniform', min: 1, max: 6 }, 'int', { samples: 3000 });
  assert.ok(r.random && r.min === 1 && r.max === 6 && Math.abs(r.mean - 3.5) < 0.2);
});

t('references and cycles', () => {
  const refs = { 'minecraft:a': { kind: 'float', json: 2 }, 'x:loop': { kind: 'float', json: 'x:loop' } };
  assert.strictEqual(val({ type: 'mul', inputs: ['a', 3] }, 'float', { refs }), 6);
  assert.ok(/순환/.test(C.simulate('x:loop', 'float', { refs }).error));
});

t('wrap / morph / unwrap', () => {
  C.setTypePrefix('minecraft:');
  let r = C.wrap(5, 'float', 'add');
  assert.deepStrictEqual(r.node, { type: 'minecraft:add', inputs: [5, 0] });
  assert.deepStrictEqual(r.focus, ['inputs', 1]);
  r = C.wrap(5, 'float', 'from_int');
  assert.deepStrictEqual(r.node, { type: 'minecraft:from_int', input: 5 });
  r = C.wrap({ type: 'minecraft:sin', input: 1 }, 'float', 'from_int');
  assert.strictEqual(r.node.input.type, 'minecraft:from_float');
  r = C.morph({ type: 'minecraft:add', inputs: [1, 2] }, 'float', 'sub');
  assert.deepStrictEqual(r.node, { type: 'minecraft:sub', left: 1, right: 2 });
  assert.strictEqual(C.unwrap({ type: 'minecraft:sin', input: 9 }, 'float'), 9);
  r = C.wrap(3, 'float', 'conditional');
  assert.deepStrictEqual(r.node.on_true, 3);
  assert.deepStrictEqual(r.focus, ['on_false']);
});

t('nearest slot + formula text', () => {
  const root = { type: 'add', inputs: [{ type: 'sin', input: 1 }, 2] };
  assert.deepStrictEqual(C.nearestSlot(root, 'float', ['inputs', 0, 'type']).path, ['inputs', 0]);
  assert.strictEqual(C.formulaText(C.formula(root, 'float')), '(sin(1) + 2)');
  const kinds = C.slotList({ type: 'binomial', n: 3, p: 0.5 }, 'int').map((e) => e.kind);
  assert.deepStrictEqual(kinds, ['int', 'int', 'float']);
});

t('pills Minecraft refuses, and pills that may give nothing', () => {
  const st = (storage, path) => C.pillProblems({ type: 'minecraft:storage', storage, path });
  assert.deepStrictEqual(st('a:b', 'x.y[0]').invalid, []);
  assert.strictEqual(st('Bad Id', 'x').invalid.length, 1);
  assert.strictEqual(st('a:b', 'x..y').invalid.length, 1);
  assert.strictEqual(st('a:b', '').invalid.length, 1);
  assert.deepStrictEqual(st('$(s)', '$(p)').invalid, []); // macros are filled in by the game
  const facts = { objectives: ['kills'], storages: ['minecraft:data'] };
  assert.ok(C.pillProblems({ type: 'minecraft:storage', storage: 'other:x', path: 'a' }, false, { facts }).warn);
  assert.strictEqual(C.pillProblems({ type: 'minecraft:storage', storage: 'data', path: 'a' }, false, { facts }).warn, undefined);
  const sc = (target, score) => C.pillProblems({ type: 'minecraft:score', target, score }, false, { facts });
  assert.deepStrictEqual(sc('this', 'kills'), { invalid: [], warn: undefined });
  assert.ok(sc('this', 'luck').warn);
  assert.strictEqual(sc('this', 'bad name').invalid.length, 1);
  assert.strictEqual(sc('nobody', 'kills').invalid.length, 1);
  assert.strictEqual(sc({ type: 'minecraft:fixed', name: '#const' }, 'kills').invalid.length, 0);
  assert.strictEqual(sc({ type: 'minecraft:fixed', name: '' }, 'kills').invalid.length, 1);
  assert.ok(C.pillProblems('my:missing', false, { refs: {} }).warn);
  assert.strictEqual(C.pillProblems('Not An Id', false, { refs: {} }).invalid.length, 1);
  assert.strictEqual(C.pillProblems({ type: 'minecraft:environment_attribute', attribute: 'visual/sky_light_factor' }).warn, undefined);
  assert.ok(C.pillProblems({ type: 'minecraft:environment_attribute', attribute: 'my:unknown' }).warn);
  // Conditions are told by `type` since 26.3, when providers came; the older way is refused, also inside of others.
  assert.strictEqual(C.pillProblems({ condition: 'minecraft:random_chance', chance: 0.5 }, true).invalid.length, 1);
  assert.strictEqual(C.pillProblems({ type: 'minecraft:inverted', term: { condition: 'minecraft:killed_by_player' } }, true).invalid.length, 1);
  assert.strictEqual(C.pillProblems({ type: 'minecraft:random_chance', chance: 0.5 }, true).invalid.length, 0);
  assert.strictEqual(C.pillProblems('Bad Name', true).invalid.length, 1);
  assert.strictEqual(C.pillProblems('my:pred', true).invalid.length, 0);
  for (const p of ['a.b', 'a.b[0].c', 'a[{x:1}].b', '"quoted name".x', 'a{b:1}', 'a[]']) assert.ok(C.nbtPathOk(p), p);
  for (const p of ['a..b', 'a b', '', 'a[', 'a.']) assert.ok(!C.nbtPathOk(p), p);
});

console.log(`\n${n} test groups passed`);
