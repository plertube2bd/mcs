import test from 'node:test';
import assert from 'node:assert/strict';
import { follow } from '../src/text/follow.ts';
import { findIn, speaksOfLineBreaks } from '../src/text/find.ts';
import { editJson } from '../src/computer/jsonEdit.ts';
import { isDelete, stepper, turns } from '../src/item/webview/keys.ts';
import { withCmd } from '../src/lang.ts';
import { ProjectIndex } from '../src/text/projectIndex.ts';
import { files, Uri } from './fakeVscode.ts';

const options = (query: string, regex = false) => ({ query, matchCase: false, wholeWord: false, regex });

test('a component put in right before the one being edited moves it along', () => {
  // [{"text":"a"},{"text":"b"}] with the second one open at 14.
  const ours = '{"text":"b"}';
  const put = '{"text":"new"},';
  assert.equal(follow(14, ours, [{ rangeOffset: 14, rangeLength: 0, text: put }]).start, 14 + put.length);
  // Typing in it, or replacing what it starts with, keeps it where it is.
  assert.equal(follow(14, ours, [{ rangeOffset: 15, rangeLength: 0, text: 'x' }]).start, 14);
  assert.equal(follow(14, ours, [{ rangeOffset: 14, rangeLength: 1, text: '{' }]).start, 14);
  // Before it, or deleted and put back.
  assert.equal(follow(14, ours, [{ rangeOffset: 2, rangeLength: 3, text: '' }]).start, 11);
  const gone = follow(14, ours, [{ rangeOffset: 13, rangeLength: 13, text: '' }]);
  assert.deepEqual(gone.deleted, { at: 13, inside: 1 });
  assert.equal(follow(gone.start, ours, [{ rangeOffset: 13, rangeLength: 0, text: ',' + ours }], gone.deleted).start, 14);
  // A line moves only for new lines put in at its start; other text there becomes part of it.
  assert.equal(follow(10, 'compute x', [{ rangeOffset: 10, rangeLength: 0, text: 'say hi\n' }], undefined, true).start, 17);
  assert.equal(follow(10, 'compute x', [{ rangeOffset: 10, rangeLength: 0, text: '$' }], undefined, true).start, 10);
});

test('the most matches counted are those in the selection searched in, and replacing all takes all', () => {
  const lines = ['a'.repeat(25_000), 'xx a a a'];
  const inLast = (start: number) => start > 25_000;
  assert.equal(findIn(lines, options('a'))!.length, 20_000);
  assert.equal(findIn(lines, options('a'), { keep: inLast })!.length, 3);
  assert.equal(findIn(lines, options('a'), { all: true })!.length, 25_003);
});

test('line breaks written as escapes make a regular expression go across lines', () => {
  for (const query of ['a\\x0Ab', 'a\\x0db', 'a\\u000Ab', 'a\\u{a}b', 'a\\cJb', 'a\\nb']) assert.ok(speaksOfLineBreaks(query), query);
  for (const query of ['a\\x41b', 'a\\\\x0Ab', 'a\\u0041b', 'a\\cAb']) assert.ok(!speaksOfLineBreaks(query), query);
  assert.equal(findIn(['a', 'b'], options('a\\x0Ab', true))!.length, 1);
});

test('the calculator keeps comments and trailing commas of a provider file', () => {
  const text = '{\n  // how much\n  "type": "minecraft:add",\n  "inputs": [1, 2,], /* two */\n}\n';
  const out = editJson(text, { type: 'minecraft:add', inputs: [1, 5] }, 2, '\n')!;
  assert.ok(out.includes('// how much') && out.includes('/* two */'), out);
  assert.ok(out.includes('[1, 5,]'), out);
  // Kinds that change, keys that come and go.
  const other = editJson(text, { type: 'minecraft:mul', inputs: [1, 2], extra: 3 }, 2, '\n')!;
  assert.ok(other.includes('// how much') && other.includes('"minecraft:mul"') && other.includes('"extra": 3'), other);
  assert.equal(editJson('{ not json', { a: 1 }, 2, '\n'), undefined);
});

test('a deleted file does not come back in the names of the datapack', async () => {
  const fn = Uri.file('/pack/data/n/function/old.mcfunction');
  files.all = [];
  const index = new ProjectIndex();
  assert.ok(!(await index.facts()).functions.includes('n:old'));
  // Being read when it is deleted: the read ends after.
  let finish!: (bytes: Uint8Array) => void;
  files.read = () => new Promise(resolve => { finish = resolve; });
  files.changed.fire(fn);
  await new Promise(r => setTimeout(r, 400));
  files.deleted.fire(fn);
  finish(new TextEncoder().encode('scoreboard objectives add old.score dummy\n'));
  await new Promise(r => setTimeout(r, 20));
  const facts = await index.facts();
  assert.ok(!facts.functions.includes('n:old'), 'function');
  assert.ok(!facts.objectives.includes('old.score'), 'objective');
  // Waiting to be read when it is deleted.
  files.read = async () => new TextEncoder().encode('');
  files.changed.fire(fn);
  files.deleted.fire(fn);
  await new Promise(r => setTimeout(r, 400));
  assert.ok(!(await index.facts()).functions.includes('n:old'), 'waiting');
  // Gone from the disk before it is read.
  files.read = async () => { throw new Error('not found'); };
  files.changed.fire(fn);
  await new Promise(r => setTimeout(r, 400));
  assert.ok(!(await index.facts()).functions.includes('n:old'), 'not found');
  index.dispose();
});

test('a long file is written in one go: only what differs, and as fast as a short one', () => {
  const pad = 'p'.repeat(61_000), old = `{\n    // first\n    "a": [\n        1, // one\n        2, // two\n        3\n    ],\n    "pad": "${pad}", /* p */\n    "z": 1,\n}\n`;
  assert.equal(editJson(old, { a: [1, 2, 5, 6], pad, y: { q: [1] } }, 4, '\n')!.replace(pad, ''), '{\n    // first\n    "a": [\n        1, // one\n        2, // two\n        5,\n        6\n    ],\n    "pad": "",\n    "y": {\n        "q": [\n            1\n        ]\n    },\n}\n');
  const list = Array.from({ length: 7000 }, (_, i) => ({ biome: `example:b${i % 60}`, parameters: { temperature: [i / 7000, 1], offset: 0 } })), text = JSON.stringify({ list }, null, 4), read = (json: unknown) => JSON.parse(editJson(text, json, 4, '\n')!);
  const start = Date.now();
  // One gone, one more, one at the beginning, each with another name, none.
  for (const next of [list.slice(1), [...list, list[0]], [list[5], ...list], list.map((x) => ({ ...x, biome: 'a:b' })), []]) assert.deepEqual(read({ list: next, more: 1 }), { list: next, more: 1 });
  assert.ok(Date.now() - start < 8000, `${Date.now() - start} ms`);
});

test('the delete key of a Mac removes what is chosen, but in a field only its text', () => {
  const key = (name: string, field = false) => ({ key: name, target: { closest: () => (field ? {} : null) } }) as unknown as KeyboardEvent;
  assert.deepEqual([isDelete(key('Delete'), false), isDelete(key('Backspace'), false), isDelete(key('Backspace'), true), isDelete(key('Backspace', true), true)], [true, false, true, false]);
  assert.deepEqual(withCmd({ a: 'Save (Ctrl+S)', b: 'Ctrl을 누르고', c: 'Alt+C, Ctrlx' }), { a: 'Save (Cmd+S)', b: 'Cmd을 누르고', c: 'Alt+C, Ctrlx' });
});

test('a notch of a wheel is one step, and a touchpad goes in parts of one', () => {
  const at = (deltaY: number, timeStamp = 0, ctrlKey = false, deltaMode = 0) => ({ deltaY, timeStamp, ctrlKey, deltaMode }) as WheelEvent;
  assert.deepEqual([at(100), at(-120), at(3, 0, false, 1), at(6), at(-6, 0, true)].map(turns), [1, -1, 1, 0.1, -0.5]);
  const step = stepper();
  assert.deepEqual([at(100, 1000), at(100, 1010), at(20, 1020), at(20, 1030), at(20, 1040), at(20, 1050), at(-40, 1060), at(-40, 1070), at(20, 9000)].map(step), [1, 1, 0, 0, 1, 0, 0, -1, 0]);
});
