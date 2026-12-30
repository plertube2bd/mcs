// Tests for media/snbt.js and media/compute.js — run with `npm test`.
const assert = require('assert');
const I18n = require('../../media/computer/i18n.js');
I18n.setLang('ko'); // the messages below are checked in Korean
const Snbt = require('../../media/computer/snbt.js');
const Cmp = require('../../media/computer/compute.js');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓', name); };

t('snbt read/write', () => {
  assert.deepStrictEqual(Snbt.parse('{type:"minecraft:add",inputs:[1,2.5f,3b]}'), { type: 'minecraft:add', inputs: [1, 2.5, 3] });
  assert.deepStrictEqual(Snbt.parse("{'type':'minecraft:sin', input:{type:\"minecraft:storage\",storage:\"a:b\",path:\"x.y[0]\"}}").input.path, 'x.y[0]');
  assert.deepStrictEqual(Snbt.parse('{type:"minecraft:add",inputs:[$(a),2]}'), { type: 'minecraft:add', inputs: [{ $macro: 'a' }, 2] });
  assert.deepStrictEqual(Snbt.parse('{condition:"minecraft:weather_check",raining:true}').raining, true);
  assert.strictEqual(Snbt.stringify({ type: 'minecraft:add', inputs: [{ $macro: 'a' }, 2] }), '{type:"minecraft:add",inputs:[$(a),2]}');
  assert.throws(() => Snbt.parse('{a:$(b-c)}'), /매크로 이름/);
});

t('compute lines', () => {
  let p = Cmp.parseLine('compute default float example:damage 100');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.kind, 'float');
  assert.strictEqual(p.provider, 'example:damage');
  assert.strictEqual(p.scale, '100');
  p = Cmp.parseLine('execute as @a run compute entity @e[type=zombie, limit=1] integer {type:"minecraft:add",inputs:[1,2]}');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.kind, 'int');
  assert.deepStrictEqual(p.provider, { type: 'minecraft:add', inputs: [1, 2] });
  p = Cmp.parseLine('compute block ~ ~1 ~ float 2.5');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.provider, 2.5);
  assert.strictEqual(Cmp.parseLine('say compute'), null);
  assert.strictEqual(Cmp.parseLine('# compute default float 1'), null);
});

t('compute errors', () => {
  assert.match(Cmp.parseLine('compute float 1').error, /컨텍스트/);
  assert.match(Cmp.parseLine('compute default double 1').error, /float 또는 integer/);
  assert.match(Cmp.parseLine('compute default integer 1 10').error, /scale/);
  assert.match(Cmp.parseLine('compute default float {type:"minecraft:add",inputs:[1,2]').error, /인라인/);
});

t('data modify … compute (the source, without a scale)', () => {
  let line = 'data modify storage minecraft:foo baz set compute entity @s integer {type:"minecraft:add",inputs:[1,2]}';
  let p = Cmp.parseLine(line);
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.source, true);
  assert.strictEqual(p.kind, 'int');
  assert.strictEqual(p.commandStart, line.indexOf('compute'));
  assert.deepStrictEqual(p.provider, { type: 'minecraft:add', inputs: [1, 2] });
  p = Cmp.parseLine('data modify storage minecraft:foo list append compute default float {type:"minecraft:constant",value:2.5f}');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.kind, 'float');
  p = Cmp.parseLine('execute as @a run data modify entity @s data."a b"[0] insert -1 compute block ~ ~1 ~ float ns:speed');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.provider, 'ns:speed');
  p = Cmp.parseLine('data modify block 1 2 3 Items prepend compute entity @e[type=zombie, limit=1] float 1');
  assert.ok(p.ok, p.error);
  p = Cmp.parseLine('$data modify storage ns:s $(path) merge compute default integer ns:$(id)');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.provider, 'ns:$(id)');
  // no scale here, as the game has none
  assert.match(Cmp.parseLine('data modify storage a:b x set compute default float 1 10').error, /scale/);
  // not a compute source
  assert.strictEqual(Cmp.parseLine('data modify storage a:b x set value "set compute default float 1"'), null);
  assert.strictEqual(Cmp.parseLine('data modify storage a:b x set from storage a:b compute'), null);
  assert.strictEqual(Cmp.parseLine('data get storage a:b x'), null);
  // rebuilt without a scale, even when one is given
  line = 'data modify storage a:b x set compute default float ns:old';
  assert.strictEqual(Cmp.buildLine(line, Cmp.parseLine(line), 'ns:new', '10'), 'data modify storage a:b x set compute default float ns:new');
});

t('macro rules: $ needed, names checked, otherwise accepted', () => {
  assert.match(Cmp.parseLine('compute default float {type:"minecraft:add",inputs:[$(a),2]}').error, /맨 앞에 \$/);
  let p = Cmp.parseLine('$compute default float {type:"minecraft:add",inputs:[$(a),2]} $(scale)');
  assert.ok(p.ok, p.error);
  assert.deepStrictEqual(p.provider.inputs[0], { $macro: 'a' });
  assert.strictEqual(p.scale, '$(scale)');
  p = Cmp.parseLine('$compute entity $(who) float $(provider)');
  assert.ok(p.ok, p.error);
  assert.deepStrictEqual(p.provider, { $macro: 'provider' });
  p = Cmp.parseLine('$execute positioned $(x) 0 0 run compute default integer ns:$(id)');
  assert.ok(p.ok, p.error);
  assert.strictEqual(p.provider, 'ns:$(id)');
  assert.match(Cmp.parseLine('$compute default float $(bad name)').error, /매크로 이름/);
});

t('rebuild keeps the prefix and manages the leading $', () => {
  const line = 'execute store result score @s x run compute default float example:old 10';
  const p = Cmp.parseLine(line);
  assert.strictEqual(Cmp.buildLine(line, p, { type: 'minecraft:add', inputs: [1, 2] }, '10'),
    'execute store result score @s x run compute default float {type:"minecraft:add",inputs:[1,2]} 10');
  assert.strictEqual(Cmp.buildLine(line, p, { type: 'minecraft:add', inputs: [{ $macro: 'a' }, 2] }, ''),
    '$execute store result score @s x run compute default float {type:"minecraft:add",inputs:[$(a),2]}');
  const m = '  $compute default integer $(p)';
  assert.strictEqual(Cmp.buildLine(m, Cmp.parseLine(m), 5), '  compute default integer 5');
});

t('messages follow the language, from any file in lang/', () => {
  // The extension picks the language (src/lang.ts); the calculator reads lang/<code>.json.
  I18n.setLang('en_us');
  assert.match(Cmp.parseLine('compute default float {type:"minecraft:add",inputs:[$(a),2]}').error, /line must start with \$/);
  assert.match(Cmp.parseLine('compute float 1').error, /context/);
  I18n.setLang('ja_jp');
  assert.match(Cmp.parseLine('compute float 1').error, /コンテキスト/);
  // A language without a file stays English; the old codes still work.
  I18n.setLang('xx_xx');
  assert.match(Cmp.parseLine('compute float 1').error, /context/);
  I18n.setLang('ko');
  assert.match(Cmp.parseLine('compute float 1').error, /컨텍스트/);
});

t('the page has its texts in English and in other languages', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '../../media/computer/i18n.js'), 'utf8');
  const page = (CalcL10n) => { const self = { CalcL10n }; new Function('self', 'module', source)(self, undefined); return self.CalcI18n; };
  const english = { 'computer.a': 'A', 'computer.b': 'B' };
  assert.strictEqual(page({ lang: 'en_us', own: {}, english }).t('a'), 'A');
  const ko = page({ lang: 'ko_kr', own: { 'computer.a': '가' }, english });
  assert.deepStrictEqual([ko.t('a'), ko.t('b')], ['가', 'B']);
});

t('float / integer of a command', () => {
  const change = (line, kind, provider, scale) => { const p = Cmp.parseLine(line); return Cmp.buildLine(line, p, provider ?? p.provider, scale ?? p.scale, kind); };
  assert.strictEqual(change('compute default float a:b 10', 'int'), 'compute default integer a:b');
  assert.strictEqual(change('compute default float a:b 10', 'float'), 'compute default float a:b 10');
  assert.strictEqual(change('  execute as @a run compute entity @e[name="float x"]  integer   5', 'float', 5, '2'), '  execute as @a run compute entity @e[name="float x"]  float   5 2');
  assert.strictEqual(change('data modify storage a:b float set compute default float 1', 'int'), 'data modify storage a:b float set compute default integer 1');
  assert.strictEqual(change('$compute block ~ ~ ~ integer $(p)', 'float'), '$compute block ~ ~ ~ float $(p)');
});

t('a provider of the other kind', () => {
  const C = require('../../media/computer/core.js');
  const op = (type, rest) => ({ type: 'minecraft:' + type, ...rest });
  const refs = { 'a:f': { kind: 'float' }, 'a:i': { kind: 'int' } };
  const both = (float, int) => {
    assert.deepStrictEqual(C.toKind(float, 'float', 'int', refs), int);
    assert.deepStrictEqual(C.toKind(int, 'int', 'float', refs), float);
  };
  both(5, 5);
  both(op('add', { inputs: [1, op('storage', { storage: 'a:b', path: 'x' })] }), op('add', { inputs: [1, op('storage', { storage: 'a:b', path: 'x' })] }));
  // only in one of them
  both(op('add', { inputs: [1, op('sin', { input: 2 })] }), op('add', { inputs: [1, op('from_float', { input: op('sin', { input: 2 }) })] }));
  const score = op('score', { target: 'this', score: 's' });
  both(op('mul', { inputs: [op('from_int', { input: score }), 2] }), op('mul', { inputs: [score, 2] }));
  both(op('from_int', { input: 'a:i' }), 'a:i');
  both('a:f', op('from_float', { input: 'a:f' }));
  both(op('environment_attribute', { attribute: 'visual/star_angle' }), op('from_float', { input: op('environment_attribute', { attribute: 'visual/star_angle' }) }));
  // decimals are not cut off one by one
  both(op('mul', { inputs: [1.5, 3] }), op('from_float', { input: op('mul', { inputs: [1.5, 3] }) }));
  // unknown files, macros and slots of a fixed kind stay
  assert.strictEqual(C.toKind('x:y', 'float', 'int', refs), 'x:y');
  assert.deepStrictEqual(C.toKind({ $macro: 'a' }, 'float', 'int', refs), { $macro: 'a' });
  const binomial = op('binomial', { n: 3, p: 0.5 });
  both(op('from_int', { input: binomial }), binomial);
});

console.log(`\n${n} compute test groups passed`);
