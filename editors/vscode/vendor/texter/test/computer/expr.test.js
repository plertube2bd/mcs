// Tests for media/expr.js — run with `npm test`.
const assert = require('assert');
const I18n = require('../../media/computer/i18n.js');
I18n.setLang('ko'); // the messages below are checked in Korean
const fs = require('fs');
const path = require('path');
const E = require('../../media/computer/expr.js');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓', name); };
const P = (s) => E.parse(s);
const rt = (json) => { const s = E.print(json); assert.ok(E.same(E.parse(s), json), `round-trip failed: ${s}`); return s; };

t('user examples', () => {
  assert.deepStrictEqual(P('(1+1)'), { type: 'minecraft:add', inputs: [1, 1] });
  assert.deepStrictEqual(P('(2+7)*3'), { type: 'minecraft:mul', inputs: [{ type: 'minecraft:add', inputs: [2, 7] }, 3] });
  assert.strictEqual(E.print(P('(2+7)*3')), '(2 + 7) * 3');
});

t('precedence & associativity', () => {
  assert.deepStrictEqual(P('1+2+3'), { type: 'minecraft:add', inputs: [1, 2, 3] });
  assert.deepStrictEqual(P('(1+2)+3'), { type: 'minecraft:add', inputs: [{ type: 'minecraft:add', inputs: [1, 2] }, 3] });
  assert.deepStrictEqual(P('1-2-3'), { type: 'minecraft:sub', left: { type: 'minecraft:sub', left: 1, right: 2 }, right: 3 });
  assert.deepStrictEqual(P('2^3^2'), { type: 'minecraft:pow', base: 2, exponent: { type: 'minecraft:pow', base: 3, exponent: 2 } });
  assert.deepStrictEqual(P('-5'), -5);
  assert.deepStrictEqual(P('-2^2'), { type: 'minecraft:negate', input: { type: 'minecraft:pow', base: 2, exponent: 2 } });
  assert.deepStrictEqual(P('1 + 2 * 3'), { type: 'minecraft:add', inputs: [1, { type: 'minecraft:mul', inputs: [2, 3] }] });
  assert.deepStrictEqual(P('7 // 2'), { type: 'minecraft:floor_div', left: 7, right: 2 });
  assert.deepStrictEqual(P('|x:y|'), { type: 'minecraft:abs', input: 'x:y' });
  assert.deepStrictEqual(P('2 × 3 ÷ 4'), { type: 'minecraft:div', left: { type: 'minecraft:mul', inputs: [2, 3] }, right: 4 });
});

t('implicit multiplication binds tighter than * and /', () => {
  const C = require('../../media/computer/core.js');
  const v = (s) => C.simulate(P(s), 'float').value;
  assert.deepStrictEqual(P('5(2)'), { type: 'minecraft:mul', inputs: [5, 2] });
  assert.deepStrictEqual(P('(5)(2)'), { type: 'minecraft:mul', inputs: [5, 2] });
  assert.deepStrictEqual(P('8/2(2)'), { type: 'minecraft:div', left: 8, right: { type: 'minecraft:mul', inputs: [2, 2] } });
  assert.strictEqual(v('8/2(2)'), 2);
  assert.deepStrictEqual(P('8/2(2)(2)').right, { type: 'minecraft:mul', inputs: [2, 2, 2] });
  assert.strictEqual(v('8/2(2)(2)'), 1);
  assert.strictEqual(v('8/2*2'), 8); // explicit * stays left-to-right
  assert.strictEqual(v('2(3+4)'), 14);
  assert.strictEqual(v('-2(3)'), -6);
  assert.strictEqual(v('2^2(3)'), 12); // power first, then the implicit product
  assert.strictEqual(v('max(1, 2)(3)'), 6);
  assert.deepStrictEqual(P('sin(2)'), { type: 'minecraft:sin', input: 2 }); // function calls are not products
  // printing always uses explicit *, and round-trips
  rt(P('8/2(2)(2)'));
  assert.strictEqual(E.print(P('8/2(2)')), '8 / (2 * 2)');
});

t('a number right against a function or a constant multiplies', () => {
  const C = require('../../media/computer/core.js');
  const v = (s) => C.simulate(P(s), 'float').value;
  assert.deepStrictEqual(P('5sin(5)'), { type: 'minecraft:mul', inputs: [5, { type: 'minecraft:sin', input: 5 }] });
  assert.deepStrictEqual(P('2sqrt(2)'), { type: 'minecraft:mul', inputs: [2, { type: 'minecraft:sqrt', input: 2 }] });
  assert.ok(E.same(P('5sin(5)'), P('5*sin(5)')));
  assert.strictEqual(v('2sqrt(4)'), 4);
  assert.strictEqual(v('8/2sqrt(4)'), 2); // like 8/2(2): the product first
  assert.strictEqual(v('3max(1, 2)'), 6);
  assert.strictEqual(v('2sqrt(4)sqrt(9)'), 12);
  assert.strictEqual(v('(1+1)sqrt(4)'), 4);
  assert.strictEqual(v('-2sqrt(4)'), -4);
  assert.strictEqual(v('2^2sqrt(4)'), 8);
  assert.ok(E.same(P('2pi'), P('2*pi')));
  assert.ok(E.same(P('1.5e'), P('1.5*e')));
  assert.strictEqual(v('2e3'), 2000); // still a number with an exponent
  // with a space, or a name that is neither, it is not a product
  assert.throws(() => P('5 sin(5)'));
  assert.throws(() => P('5x'));
  rt(P('5sin(5)'));
});

t('two pills with nothing between them multiply', () => {
  const score = '{"type":"minecraft:score","target":"this","score":"luck"}';
  const storage = '{"type":"minecraft:storage","storage":"a:b","path":"x"}';
  assert.deepStrictEqual(P(score + storage), { type: 'minecraft:mul', inputs: [JSON.parse(score), JSON.parse(storage)] });
  assert.deepStrictEqual(P(score + storage + score).inputs.length, 3);
  // References are pills too; like 8/2(2), the product binds tighter than / and *.
  assert.deepStrictEqual(P('"my:a""my:b"'), { type: 'minecraft:mul', inputs: ['my:a', 'my:b'] });
  assert.deepStrictEqual(P('8/"my:a""my:b"'), { type: 'minecraft:div', left: 8, right: { type: 'minecraft:mul', inputs: ['my:a', 'my:b'] } });
  // With something between them, it is not a product.
  assert.throws(() => P(score + ' ' + storage));
  assert.deepStrictEqual(P(score + '+' + storage).type, 'minecraft:add');
  assert.ok(E.same(P(score + storage), P(score + '*' + storage)));
});

t('any two values with no operator between them multiply', () => {
  const C = require('../../media/computer/core.js');
  const v = (s) => C.simulate(P(s), 'float').value;
  const st = '{"type":"minecraft:storage","storage":"a:b","path":"x"}';
  const S = JSON.parse(st);
  const mul = (...inputs) => ({ type: 'minecraft:mul', inputs });
  // a pill and a number, either way round
  assert.deepStrictEqual(P('2' + st), mul(2, S));
  assert.deepStrictEqual(P(st + '2'), mul(S, 2));
  // a pill and a function or a constant, either way round
  assert.deepStrictEqual(P(st + 'sin(1)'), mul(S, { type: 'minecraft:sin', input: 1 }));
  assert.deepStrictEqual(P('sin(1)' + st), mul({ type: 'minecraft:sin', input: 1 }, S));
  assert.ok(E.same(P(st + 'pi'), P(st + '*pi')));
  // a pill and brackets, either way round
  assert.deepStrictEqual(P(st + '(1+2)'), mul(S, { type: 'minecraft:add', inputs: [1, 2] }));
  assert.deepStrictEqual(P('(1+2)' + st), mul({ type: 'minecraft:add', inputs: [1, 2] }, S));
  // a function and a number, either way round, and brackets and numbers
  assert.strictEqual(v('sqrt(4)3'), 6);
  assert.strictEqual(v('3sqrt(4)'), 6);
  assert.strictEqual(v('(2)3'), 6);
  assert.strictEqual(v('sqrt(4)sqrt(9)'), 6);
  assert.ok(Math.abs(v('(pi)2') / Math.PI - 2) < 1e-6); // pi2 would be one name, as names may have digits
  assert.strictEqual(v('-sqrt(4)3'), -6);
  assert.strictEqual(v('8/sqrt(4)2'), 2); // the product first, as 8/2(2)
  // a space, or a name that is not one, still needs an operator
  assert.throws(() => P('sin(1) 2'));
  assert.throws(() => P(st + ' 2'));
  assert.throws(() => P('2x'));
  assert.strictEqual(v('2 (3)'), 6); // before a bracket a space has always been allowed
});

t('tan, csc, sec and cot are written with sin and cos', () => {
  const C = require('../../media/computer/core.js');
  const v = (s) => C.simulate(P(s), 'float').value;
  const sin = (x) => ({ type: 'minecraft:sin', input: x }), cos = (x) => ({ type: 'minecraft:cos', input: x });
  const div = (left, right) => ({ type: 'minecraft:div', left, right });
  assert.deepStrictEqual(P('tan(2)'), div(sin(2), cos(2)));
  assert.deepStrictEqual(P('cot(2)'), div(cos(2), sin(2)));
  assert.deepStrictEqual(P('sec(2)'), div(1, cos(2)));
  assert.deepStrictEqual(P('csc(2)'), div(1, sin(2)));
  assert.deepStrictEqual(P('tan(1+1)'), div(sin({ type: 'minecraft:add', inputs: [1, 1] }), cos({ type: 'minecraft:add', inputs: [1, 1] })));
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} vs ${b}`);
  near(v('tan(0.5)'), Math.tan(0.5));
  near(v('cot(0.5)'), 1 / Math.tan(0.5));
  near(v('sec(0.5)'), 1 / Math.cos(0.5));
  near(v('csc(0.5)'), 1 / Math.sin(0.5));
  near(v('2tan(0.5)'), 2 * Math.tan(0.5)); // and in products, as other functions
  assert.ok(/1/.test(String((() => { try { P('tan(1, 2)'); } catch (e) { return e.message; } })())));
});

t('functions and game data', () => {
  assert.deepStrictEqual(P('score(this, luck, 3)'), { type: 'minecraft:score', target: 'this', score: 'luck', fallback: 3 });
  assert.deepStrictEqual(P('score("Steve", kills)').target, { type: 'minecraft:fixed', name: 'Steve' });
  assert.deepStrictEqual(P('storage(dda.pvp:abilities/knight/temp, shieldDashFallingBlockMax)'),
    { type: 'minecraft:storage', storage: 'dda.pvp:abilities/knight/temp', path: 'shieldDashFallingBlockMax' });
  assert.deepStrictEqual(P('storage(a:b, "list[0].x", 1)').path, 'list[0].x');
  assert.deepStrictEqual(P('if(chance(0.25), 4, 0)'), { type: 'minecraft:conditional', condition: { type: 'minecraft:random_chance', chance: 0.25 }, on_true: 4, on_false: 0 });
  assert.deepStrictEqual(P('case(my:pred, 1, chance(0.5), 2, 3)').default, 3);
  assert.deepStrictEqual(P('pick(1, 5, 3, 10)').distribution, [{ weight: 1, data: 5 }, { weight: 3, data: 10 }]);
  assert.deepStrictEqual(P('ench(1.5, 0.5)').amount, { type: 'minecraft:linear', base: 1.5, per_level_above_first: 0.5 });
  assert.deepStrictEqual(P('max(#my:tag)'), { type: 'minecraft:max', inputs: '#my:tag' });
  assert.deepStrictEqual(P('example:other * 2').inputs[0], 'example:other');
  assert.deepStrictEqual(P('{"type":"minecraft:constant","value":5} + 1').inputs[0], { type: 'minecraft:constant', value: 5 });
});

t('helpful errors', () => {
  const err = (s) => { try { P(s); } catch (e) { return e; } assert.fail('expected error for ' + s); };
  assert.strictEqual(err('(1+2').pos, 4);
  assert.ok(/알 수 없는 이름/.test(err('luck + 1').message));
  assert.ok(/알 수 없는 함수/.test(err('foo(1)').message));
  assert.ok(/1개/.test(err('sin(1, 2)').message));
  assert.ok(/연산자/.test(err('2 3').message));
});

t('round-trip of tricky shapes', () => {
  const cases = [
    { type: 'minecraft:add', inputs: [1, { type: 'minecraft:sub', left: 2, right: 3 }] },
    { type: 'minecraft:sub', left: 1, right: { type: 'minecraft:add', inputs: [2, 3] } },
    { type: 'minecraft:mul', inputs: [{ type: 'minecraft:mul', inputs: [1, 2] }, 3] },
    { type: 'minecraft:div', left: 1, right: { type: 'minecraft:div', left: 2, right: 3 } },
    { type: 'minecraft:negate', input: 5 },
    { type: 'minecraft:negate', input: -5 },
    { type: 'minecraft:pow', base: -2, exponent: 2 },
    { type: 'minecraft:pow', base: { type: 'minecraft:pow', base: 2, exponent: 3 }, exponent: 2 },
    { type: 'minecraft:add', inputs: [3] },
    { type: 'add', inputs: [1, 2] },
    { type: 'minecraft:constant', value: 2.5 },
    { type: 'minecraft:something_new', foo: 1 },
    { type: 'minecraft:score', target: { type: 'minecraft:context', target: 'attacker' }, score: 'max' },
    { type: 'minecraft:conditional', condition: { type: 'minecraft:weather_check', raining: true }, on_true: 1 },
    'foo',
    1e-7,
  ];
  for (const c of cases) rt(c);
  assert.strictEqual(E.print({ type: 'minecraft:negate', input: 5 }), '-(5)');
  assert.ok(E.print({ type: 'minecraft:something_new', foo: 1 }).startsWith('{'));
});

t('plain math text & type-name functions', () => {
  assert.strictEqual(E.print(P('|x:y|')), '|"x:y"|'.replace(/"/g, '') );
  assert.strictEqual(E.print(P('2^3')), '2^3');
  assert.strictEqual(E.print(P('a:b / 2')), 'a:b / 2');
  assert.strictEqual(E.print(P('sqrt(2) * sin(1)')), 'sqrt(2) * sin(1)');
  assert.strictEqual(E.print(P('float(5)')), 'from_int(5)');
  assert.deepStrictEqual(P('from_int(score(this, luck))'), { type: 'minecraft:from_int', input: { type: 'minecraft:score', target: 'this', score: 'luck' } });
  assert.deepStrictEqual(P('uniform(1, 2)'), P('rand(1, 2)'));
  assert.deepStrictEqual(P('conditional(chance(0.5), 1, 0)'), P('if(chance(0.5), 1, 0)'));
  assert.deepStrictEqual(P('weighted_list(1, 2, 3, 4)'), P('pick(1, 2, 3, 4)'));
  assert.deepStrictEqual(P('truncate(1.5)'), P('trunc(1.5)'));
});

t('pill mode prints game data as JSON literals', () => {
  const j = P('from_int(score(this, luck, 3)) * 2 + if(chance(0.25), example:x, 0)');
  const s = E.print(j, { pills: true });
  assert.ok(s.startsWith('from_int({"type":"minecraft:score"'), s);
  assert.ok(s.includes('conditional({"type":"minecraft:random_chance","chance":0.25}, "example:x", 0)'), s);
  assert.ok(E.same(P(s), j));
  assert.ok(E.same(P(E.print(P('max("#my:tag")'), { pills: true })), { type: 'max', inputs: '#my:tag' }));
});

t('sample datapack files round-trip', () => {
  const root = path.join(__dirname, '..', 'fixtures', 'computer-pack', 'data');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(root).filter((f) => f.endsWith('.json'))) {
    const json = JSON.parse(fs.readFileSync(f, 'utf8'));
    const s = rt(json);
    assert.ok(!s.includes('{'), `${path.basename(f)} should print without JSON fallback: ${s}`);
  }
});

console.log(`\n${n} expr test groups passed`);
