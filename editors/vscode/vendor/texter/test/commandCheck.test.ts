import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as D from '../src/dialog/core.ts';
import { commandIssues } from '../src/dialog/commands.ts';
import type { Val } from '../src/item/core/value.ts';
import { commandProblem } from '../src/text/commandCheck.ts';
import { Schema } from '../src/text/schema.ts';

const schema = new Schema(JSON.parse(fs.readFileSync('definitions/26.4.json', 'utf8')));
const kind = (s: string) => commandProblem(s, schema)?.kind;

test('commands the game can read are fine', () => {
  for (const s of [
    'trigger buy', '/trigger buy set 3', 'function example:shop', 'function example:shop {a:1}', 'function example:shop with storage a:b c.d', 'give @s minecraft:diamond 3', 'give @a[tag=x, limit=1] diamond_sword[damage=3]{a:1} 1'.replace('{a:1}', ''),
    'execute as @a at @s if score @s a matches 1.. run tp @s ~ ~1 ~', 'execute if entity @s', 'execute unless block ~ ~-1 ~ #minecraft:logs[axis=y] run say hi', 'say anything at all', 'tellraw @s {"text":"a b","color":"red"}', "tellraw @s [{text:'x'}, \"y\"]",
    'tp 1 2 3', 'xp add @s 5 levels', 'scoreboard players operation @s a += #x b', 'scoreboard players set $x a 1', 'effect give @s speed 10 1 true', 'gamemode creative', 'data merge storage a:b {x:[1b,2b]}', 'dialog show @s example:other', 'dialog clear @s', 'playsound minecraft:block.bell.use master @s ~ ~ ~ 1 1',
    'setblock ~ ~ ~ oak_sign[rotation=3]{front_text:{messages:["a","b","c","d"]}} replace', 'time set day', 'title @s title "x"', 'clear', 'kill', 'return run function a:b', 'particle flame ~ ~ ~ 0 0 0 0 1', 'random value 1..6', 'summon zombie ~ ~ ~ {NoAI:1b}', 'loot give @s loot a:b', 'item replace entity @s weapon.mainhand with stick',
  ]) assert.deepEqual(commandProblem(s, schema), undefined, s);
});

test('what is wrong with a command', () => {
  assert.deepEqual(commandProblem('hello world', schema), { kind: 'unknown', word: 'hello' });
  assert.deepEqual(commandProblem('execute as @s run foo', schema), { kind: 'unknown', word: 'foo' });
  assert.deepEqual(commandProblem('trigger buy sett 3', schema), { kind: 'argument', word: 'sett', expected: 'add, set' });
  assert.deepEqual(commandProblem('trigger buy set', schema), { kind: 'incomplete', expected: '<value>' });
  assert.deepEqual(commandProblem('trigger buy set 3 4', schema), { kind: 'extra', word: '4' });
  assert.deepEqual(commandProblem('trigger buy set x', schema), { kind: 'argument', word: 'x', expected: '<value>' });
  assert.deepEqual(commandProblem('give @s dimond', schema), { kind: 'id', word: 'dimond' });
  assert.deepEqual(commandProblem('effect give @s sped', schema), { kind: 'id', word: 'sped' });
  assert.equal(kind('give @s example:own'), undefined);
  assert.equal(kind('tellraw @s {"text":"a"'), 'syntax');
  assert.equal(kind('give @q stone'), 'syntax');
  assert.equal(kind(' / '), 'empty');
  assert.equal(kind('execute as @s'), 'incomplete');
  assert.deepEqual(commandProblem('msg @s hi', schema, true), { kind: 'signed', word: 'msg' });
  assert.equal(kind('msg @s hi'), undefined);
});

test('what a macro puts in is not known', () => {
  for (const s of ['trigger buy set $(n)', '$(all)', 'give @s $(item) $(n)', 'tp @s $(pos)', 'execute $(how) run say hi', 'trigger $(rest)', 'tellraw @s {text:"$(x)"}', 'give @s minecraft:$(id)']) assert.deepEqual(commandProblem(s, schema), undefined, s);
  assert.equal(kind('trigger buy set $(n) more'), 'extra');
  assert.equal(kind('buy $(n)'), 'unknown');
});

test('the commands of a dialog, and what else the game would not load', () => {
  const d = (action: Val, more = {}): Val => ({ type: 'notice', title: '', ...more, action: { label: '', action } });
  assert.deepEqual(commandIssues(d({ type: 'minecraft:run_command', command: 'buy it' }), schema, (p) => p.kind).map((i) => [i.path.join('.'), i.severity]), [['action.action.command', 'error']]);
  assert.deepEqual(commandIssues({ body: [{ contents: { text: 'x', click_event: { action: 'run_command', command: 'say x' } } }] }, schema, (p) => p.kind).map((i) => [i.path.join('.'), i.severity]), [['body.0.contents.click_event.command', 'warning']]);
  const wrong = (v: Val) => D.problems(v, { command: false, macro: false }).map((i) => `${i.path.join('.')} ${i.severity}`);
  assert.deepEqual(wrong(d({ type: 'dynamic/run_command', template: 'say hi' })), ['action.action.template error']);
  assert.deepEqual(wrong(d({ type: 'dynamic/run_command', template: 'say $(x' })), ['action.action.template error']);
  assert.deepEqual(wrong(d({ type: 'open_url', url: 'example.com' })), ['action.action.url error']);
  assert.deepEqual(wrong(d({ type: 'open_url', url: 'https://example.com' })), []);
  assert.deepEqual(wrong(d({ type: 'dynamic/run_command', template: 'trigger a set $(수량)' }, { inputs: [{ type: 'text', key: '수량', label: '' }] })), []);
  assert.deepEqual(wrong({ type: 'notice', title: '', inputs: [{ type: 'text', key: 'a b', label: '' }] }), ['inputs.0.key error']);
});
