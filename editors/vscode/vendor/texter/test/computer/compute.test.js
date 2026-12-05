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

t('messages follow the language setting (auto / en / ko)', () => {
  assert.strictEqual(I18n.resolve('auto', 'ko'), 'ko');
  assert.strictEqual(I18n.resolve('auto', 'ko-KR'), 'ko');
  assert.strictEqual(I18n.resolve('auto', 'en-us'), 'en');
  assert.strictEqual(I18n.resolve('auto', 'ja'), 'en');
  assert.strictEqual(I18n.resolve('ko', 'en'), 'ko');
  assert.strictEqual(I18n.resolve('en', 'ko'), 'en');
  I18n.setLang('en');
  assert.match(Cmp.parseLine('compute default float {type:"minecraft:add",inputs:[$(a),2]}').error, /line must start with \$/);
  assert.match(Cmp.parseLine('compute float 1').error, /context/);
  I18n.setLang('ko');
  assert.match(Cmp.parseLine('compute float 1').error, /컨텍스트/);
});

console.log(`\n${n} compute test groups passed`);
