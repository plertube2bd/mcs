import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { BASE, fromLines, fromRuns, linesToRuns, toRuns } from '../src/text/component.ts';
import { KINDS, contentLabel, readContent, writeContent, type Kind, type Values } from '../src/text/contents.ts';
import { characters, gradient, spread } from '../src/text/gradient.ts';
import { ACTIONS, DEFAULT_SHORTCUTS, parseShortcut, pressed, readShortcuts, showShortcut } from '../src/text/shortcuts.ts';
import { Jar } from '../src/text/jar.ts';
import { actionsOf, downgradeEvent } from '../src/text/events.ts';
import { splitLines } from '../src/text/component.ts';
import { fieldsOf, kindMissing, writeContent as write } from '../src/text/contents.ts';
import { findIn, replacementFor } from '../src/text/find.ts';
import { FORMATS, packVersion, VERSIONS } from '../src/text/versions.ts';
import { commandFor, eventChoices, eventCommandFor, fitting, wordStart, type Completion } from '../src/text/completions.ts';
import { isSingleTarget } from '../src/text/selectors.ts';
import { macroProblem } from '../src/text/macros.ts';
import { withMacros } from '../src/text/snbt.ts';
import { NO_SHADOW, readShadow, writeShadow } from '../src/text/shadow.ts';
import { checkEvent, eventLabel, EVENTS, readEvent, upgradeEvent, writeEvent, type EventKind, type EventValues } from '../src/text/events.ts';
import { parseValue } from '../src/text/snbt.ts';

const runs = (s: string) => toRuns(parseValue(s).value);
/** The tests below write the first element as "" for short. */
const short = (s: string) => s.replaceAll(BASE, '""');
const round = (s: string) => short(fromRuns(runs(s)));

test('the requested output format', () => {
  const base = '{"text":"","bold":false,"italic":false,"underlined":false,"strikethrough":false,"obfuscated":false,"color":"white"}';
  const full = `[${base},{"text":"abc"},{"text":"de","bold":true},{"text":"fgh"}]`;
  assert.equal(fromRuns([{ text: 'abc', style: {} }, { text: 'de', style: { bold: true } }, { text: 'fgh', style: {} }]), full);
  assert.equal(fromRuns(runs(full)), full);
  assert.equal(fromRuns(runs('[{"text":"a","bold":true},{"text":"b"}]')), `[${base},{"text":"ab","bold":true}]`);
  assert.equal(fromRuns([]), `[${base}]`);
  // White is what the first element gives, so it is neither shown nor written as a color.
  assert.deepEqual(runs(full).map(r => r.style.color), [undefined, undefined, undefined]);
  assert.equal(fromRuns([{ text: 'a', style: { color: 'white' } }, { text: 'b', style: {} }, { text: 'c', style: { color: 'red' } }]), `[${base},{"text":"ab"},{"text":"c","color":"red"}]`);
  assert.equal(fromRuns(runs('[{"text":"a","color":"red"},{"text":"b","color":"white"},"c"]')), `[${base},{"text":"a","color":"red"},{"text":"b"},{"text":"c","color":"red"}]`);
  assert.equal(fromLines([[{ text: 'a', style: {} }], []]), `[[${base},{"text":"a"}],[${base}]]`);
  const same = '["",{"text":"abc"},{"text":"de","bold":true},{"text":"fgh"}]';
  assert.equal(round(same), same);
});

test('simple shapes', () => {
  assert.equal(round('"hi"'), '["",{"text":"hi"}]');
  assert.equal(round('""'), '[""]');
  assert.equal(round('{"text":""}'), '[""]');
  assert.equal(round('["a","b"]'), '["",{"text":"ab"}]');
  assert.equal(round('"a\\n\\"b\\" 한글"'), '["",{"text":"a\\n\\"b\\" 한글"}]');
});

test('inheritance is resolved', () => {
  assert.equal(round('[{"text":"a","color":"red"},"b",{"text":"c","color":"blue"},"d"]'),
    '["",{"text":"ab","color":"red"},{"text":"c","color":"blue"},{"text":"d","color":"red"}]');
  assert.equal(round('{"text":"a","bold":true,"extra":[{"text":"b","bold":false},{"text":"c","italic":true},"d"]}'),
    '["",{"text":"a","bold":true},{"text":"b"},{"text":"c","bold":true,"italic":true},{"text":"d","bold":true}]');
  // Children of "extra" do not inherit from each other.
  assert.equal(round('{"text":"","extra":[{"text":"a","bold":true},"b"]}'), '["",{"text":"a","bold":true},{"text":"b"}]');
  // A nested list's style stays inside it.
  assert.equal(round('["",[{"text":"a","bold":true},"b"],"c"]'), '["",{"text":"ab","bold":true},{"text":"c"}]');
});

test('everything that is not formatting survives', () => {
  for (const s of [
    '["",{"selector":"@p","color":"red"},{"text":" x"}]',
    '{"translate":"a.b","with":["x",{"text":"y","bold":true}]}',
    '{"score":{"name":"@s","objective":"k"},"bold":true}',
    '{"text":"a","clickEvent":{"action":"run_command","value":"/say hi"}}',
    '{"text":"a","hover_event":{"action":"show_text","value":["",{"text":"z"}]}}',
    '{"text":"a","shadow_color":-12345678901}',
    '{"text":"a","font":"minecraft:alt","insertion":"b"}',
  ]) assert.equal(round(s), s.startsWith('[') ? s : `["",${s}]`);
});

test('SNBT input', () => {
  assert.equal(round(`{text:'it\\'s "ok"',bold:1b,italic:0b,color:red}`), '["",{"text":"it\'s \\"ok\\"","bold":true,"color":"red"}]');
  assert.equal(round(`[{text:a},'b',]`), '["",{"text":"ab"}]');
  assert.equal(round(String.raw`"\x41B\U0001F600"`), '["",{"text":"AB😀"}]');
});

test('content forms write the documented shapes', () => {
  const cases: [Kind, Values, string][] = [
    ['Translate', { translate: 'a.b', fallback: 'F', with: 'x\n{"text":"y","bold":true}\n{oops' }, '"translate":"a.b","fallback":"F","with":["x",{"text":"y","bold":true},"{oops"]'],
    ['Score', { 'score.name': '@s', 'score.objective': 'k' }, '"score":{"name":"@s","objective":"k"}'],
    ['Selector', { selector: '@a', separator: ' / ' }, '"selector":"@a","separator":" / "'],
    ['Keybind', { keybind: 'key.jump' }, '"keybind":"key.jump"'],
    ['Block', { block: '~ ~ ~', nbt: 'Items[0]', interpret: true, plain: false, separator: '' }, '"block":"~ ~ ~","nbt":"Items[0]","interpret":true'],
    ['Entity', { entity: '@s', nbt: 'Health', interpret: false, plain: true, separator: '{"text":","}' }, '"entity":"@s","nbt":"Health","plain":true,"separator":{"text":","}'],
    ['Storage', { storage: 'a:b', nbt: 'c', interpret: false, plain: false, separator: '' }, '"storage":"a:b","nbt":"c"'],
    ['Atlas', { sprite: 'block/stone', atlas: '' }, '"object":"atlas","sprite":"block/stone"'],
    ['Player', { player: 'Steve', hat: false }, '"object":"player","player":"Steve","hat":false'],
  ];
  for (const [kind, values, source] of cases) {
    assert.equal(writeContent(kind, values), source);
    const read = readContent(source)!;
    assert.equal(read.kind, kind);
    assert.equal(writeContent(read.kind, read.values, source), source, 'reading and writing changes nothing');
    assert.ok(contentLabel(source).startsWith(kind));
  }
  assert.equal(cases.length, Object.keys(KINDS).length);
});

test('editing keeps what the form does not show', () => {
  const edit = (source: string, change: Values) => {
    const { kind, values } = readContent(source)!;
    return writeContent(kind, { ...values, ...change }, source);
  };
  assert.equal(edit('"type":"score","score":{"name":"@s","objective":"k","value":"5"}', { 'score.name': '@p' }),
    '"score":{"value":"5","name":"@p","objective":"k"},"type":"score"');
  assert.equal(edit('"nbt":"a","source":"storage","storage":"x:y"', { nbt: 'b' }), '"storage":"x:y","nbt":"b","source":"storage"');
  assert.equal(edit('"player":{"name":"A","id":[I;1,2,3,4]}', { hat: false }), '"object":"player","player":{"name":"A","id":[I;1,2,3,4]},"hat":false');
  assert.equal(edit('"translate":"a","with":["","{\\"b\\":1}"]', { fallback: '' }), '"translate":"a","with":["","{\\"b\\":1}"]');
  assert.equal(readContent('"mystery":1'), undefined);
});

test('lists of lines', () => {
  assert.equal(short(fromLines([[{ text: 'a', style: {} }], [], [{ text: 'b', style: { bold: true } }]])), '[["",{"text":"a"}],[""],["",{"text":"b","bold":true}]]');
  assert.equal(fromLines([[]]), '[]');
  assert.deepEqual(linesToRuns(parseValue('[["",{"text":"a"}],"b"]').value).map(r => r.text), ['a', '\n', 'b']);
});

test('shadow colors', () => {
  assert.equal(writeShadow({ color: '#ff0000', alpha: 255 }), '-65536');
  assert.equal(writeShadow({ color: '#00ff00', alpha: 127 }), String(0x7f00ff00));
  for (const c of [{ color: '#000000', alpha: 255 }, { color: '#12ab0f', alpha: 3 }, { color: '#ffffff', alpha: 128 }]) {
    assert.deepEqual(readShadow(writeShadow(c)), c);
  }
  assert.equal(readShadow(NO_SHADOW)!.alpha, 0);
  assert.deepEqual(readShadow('[1.0f,0,0.5d,1]'), { color: '#ff0080', alpha: 255 });
  assert.deepEqual(readShadow('4294901760'), { color: '#ff0000', alpha: 255 });
  assert.equal(readShadow('"red"'), undefined);
  assert.equal(readShadow('[1,2]'), undefined);

  const styled = '["",{"text":"a","color":"red","shadow_color":-65536},{"text":"b","shadow_color":0},{"text":"c"}]';
  assert.equal(round(styled), styled);
  assert.equal(round('[{"text":"a","shadow_color":-65536},"b"]'), '["",{"text":"ab","shadow_color":-65536}]');
  assert.equal(round('{"selector":"@s","shadow_color":[1f,0f,0f,1f]}'), '["",{"selector":"@s","shadow_color":[1f,0f,0f,1f]}]');
});

test('events write the documented shapes', () => {
  const cases: [EventKind, string, EventValues, string][] = [
    ['click', 'run_command', { command: 'say hi' }, '{"action":"run_command","command":"say hi"}'],
    ['click', 'suggest_command', { command: '/msg @p ' }, '{"action":"suggest_command","command":"/msg @p "}'],
    ['click', 'open_url', { url: 'https://a.b/c' }, '{"action":"open_url","url":"https://a.b/c"}'],
    ['click', 'copy_to_clipboard', { value: ' a"b ' }, '{"action":"copy_to_clipboard","value":" a\\"b "}'],
    ['click', 'change_page', { page: '3' }, '{"action":"change_page","page":3}'],
    ['click', 'show_dialog', { dialog: 'a:b' }, '{"action":"show_dialog","dialog":"a:b"}'],
    ['click', 'show_dialog', { dialog: '{"type":"minecraft:notice","title":"x"}' }, '{"action":"show_dialog","dialog":{"type":"minecraft:notice","title":"x"}}'],
    ['click', 'custom', { id: 'a:b', payload: '{"x":1b}' }, '{"action":"custom","id":"a:b","payload":{"x":1b}}'],
    ['click', 'custom', { id: 'a:b', payload: 'two words' }, '{"action":"custom","id":"a:b","payload":"two words"}'],
    ['hover', 'show_text', { value: '["",{"text":"x","bold":true}]' }, '{"action":"show_text","value":["",{"text":"x","bold":true}]}'],
    ['hover', 'show_item', { id: 'stone', count: '2', components: '{"minecraft:custom_name":"a"}' }, '{"action":"show_item","id":"stone","count":2,"components":{"minecraft:custom_name":"a"}}'],
    ['hover', 'show_entity', { id: 'pig', uuid: '0-0-0-0-1', name: '' }, '{"action":"show_entity","id":"pig","uuid":"0-0-0-0-1"}'],
    ['hover', 'show_entity', { id: 'pig', uuid: '[I;1,2,3,4]', name: '"x"' }, '{"action":"show_entity","id":"pig","uuid":[I;1,2,3,4],"name":"x"}'],
  ];
  for (const [kind, action, values, source] of cases) {
    for (const field of EVENTS[kind][action]) assert.equal(checkEvent(field, values[field.name] ?? ''), undefined, action);
    assert.equal(writeEvent(kind, action, values), source);
    const read = readEvent(kind, source)!;
    assert.equal(writeEvent(kind, read.action, read.values, source), source, 'reading and writing changes nothing');
    assert.ok(eventLabel(kind, source).startsWith(action));
  }
  const numeric = '{"action":"custom","id":"a:b","payload":"5"}';
  assert.equal(writeEvent('click', 'custom', readEvent('click', numeric)!.values), numeric);
  assert.equal(readEvent('click', '{"action":"open_file","path":"x"}'), undefined);
  assert.equal(readEvent('click', '{"action":"toString"}'), undefined);
  const extra = '{"action":"run_command","command":"a","future":1}';
  assert.equal(writeEvent('click', 'run_command', { command: 'b' }, extra), '{"action":"run_command","command":"b","future":1}');
  assert.equal(writeEvent('click', 'open_url', { url: 'https://a' }, extra), '{"action":"open_url","url":"https://a"}');
});

test('event values are checked', () => {
  const check = (kind: EventKind, action: string, name: string, value: string) => checkEvent(EVENTS[kind][action].find(f => f.name === name)!, value);
  assert.equal(check('click', 'run_command', 'command', ''), 'required');
  assert.equal(check('click', 'open_url', 'url', 'example.com'), 'badUrl');
  assert.equal(check('click', 'open_url', 'url', 'javascript:alert(1)'), 'badUrl');
  assert.equal(check('click', 'change_page', 'page', '0'), 'badInteger');
  assert.equal(check('click', 'show_dialog', 'dialog', '{"a"'), 'badValue');
  assert.equal(check('hover', 'show_item', 'components', 'x'), 'badValue');
  assert.equal(check('hover', 'show_entity', 'uuid', 'x'), 'badValue');
  assert.equal(check('hover', 'show_item', 'count', ''), undefined);
});

test('events of the old format', () => {
  assert.equal(upgradeEvent('click', '{"action":"run_command","value":"/say hi"}'), '{"action":"run_command","command":"/say hi"}');
  assert.equal(upgradeEvent('click', '{"action":"change_page","value":"2"}'), '{"action":"change_page","page":2}');
  assert.equal(upgradeEvent('hover', '{"action":"show_text","contents":{"text":"a"}}'), '{"action":"show_text","value":{"text":"a"}}');
  assert.equal(upgradeEvent('hover', '{"action":"show_item","contents":{"id":"stone","count":1}}'), '{"action":"show_item","id":"stone","count":1}');
  assert.equal(upgradeEvent('hover', '{"action":"show_entity","contents":{"type":"pig","id":"0-0-0-0-1"}}'), '{"action":"show_entity","id":"pig","uuid":"0-0-0-0-1"}');
  assert.equal(upgradeEvent('click', '{"action":"run_command"}'), undefined);
  // Kept as it is until it is edited.
  const old = '{"text":"a","clickEvent":{"action":"run_command","value":"/say hi"}}';
  assert.equal(round(old), `["",${old}]`);
  const both = '["",{"text":"a","click_event":{"action":"open_url","url":"https://a"},"hover_event":{"action":"show_text","value":"x"}},{"text":"b"}]';
  assert.equal(round(both), both);
});

test('font and insertion', () => {
  const s = '["",{"text":"a","font":"minecraft:uniform","insertion":"x \\"y\\""},{"text":"b","font":"minecraft:uniform"},{"selector":"@s","insertion":"z"}]';
  assert.equal(round(s), s);
  assert.equal(round('[{"text":"a","font":"f","insertion":"i"},"b"]'), '["",{"text":"ab","font":"f","insertion":"i"}]');
  assert.deepEqual(runs(s)[0].style.insertion, 'x "y"');
  // An empty insertion is not the same as none.
  assert.equal(round('[{"text":"a","insertion":""},{"text":"b"}]'), '["",{"text":"ab","insertion":""}]');
  assert.equal(round('["",{"text":"a","insertion":""},{"text":"b"}]'), '["",{"text":"a","insertion":""},{"text":"b"}]');
});

test('gradients', () => {
  const even = (...colors: string[]) => spread(colors.map((color, i) => ({ color, at: i / 100 })));
  assert.deepEqual(gradient(even('#000000', '#ffffff'), 3), ['#000000', '#808080', '#ffffff']);
  assert.deepEqual(gradient(even('#ff0000', '#00ff00', '#0000ff'), 5), ['#ff0000', '#808000', '#00ff00', '#008080', '#0000ff']);
  assert.deepEqual(gradient(even('#123456', '#ffffff'), 1), ['#123456']);
  assert.deepEqual(gradient(even('#123456', '#ffffff'), 0), []);
  // Placed freely, in any order; the outer colors go on to the ends.
  const free = [{ color: '#ffffff', at: .75 }, { color: '#000000', at: .25 }];
  assert.deepEqual(gradient(free, 5), ['#000000', '#000000', '#808080', '#ffffff', '#ffffff']);
  assert.deepEqual(gradient([{ color: '#000000', at: .5 }, { color: '#ffffff', at: .5 }], 3), ['#000000', '#ffffff', '#ffffff']);
  assert.deepEqual(spread(free), [{ color: '#000000', at: 0 }, { color: '#ffffff', at: 1 }]);
  assert.deepEqual(characters('a한👨‍👩‍👧e\u0301'), ['a', '한', '👨‍👩‍👧', 'e\u0301']);
});

test('reading files out of a jar', async () => {
  const entry = (name: string, data: Buffer, method: 0 | 8) => {
    const body = method ? zlib.deflateRawSync(data) : data, n = Buffer.from(name);
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt32LE(body.length, 18); local.writeUInt16LE(n.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(method, 10); central.writeUInt32LE(body.length, 20); central.writeUInt16LE(n.length, 28);
    return { local: Buffer.concat([local, n, body]), central, n };
  };
  const all = [entry('a/stored.txt', Buffer.from('one'), 0), entry('b/packed.txt', Buffer.from('two'.repeat(500)), 8)];
  let offset = 0;
  const directory = Buffer.concat(all.flatMap(e => { e.central.writeUInt32LE(offset, 42); offset += e.local.length; return [e.central, e.n]; }));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'texter-'));
  const file = path.join(folder, 'x.jar'), bad = path.join(folder, 'bad.jar');
  fs.writeFileSync(file, Buffer.concat([...all.map(e => e.local), directory, end, Buffer.from('a comment')]));
  fs.writeFileSync(bad, 'nothing');
  const jar = await Jar.open(file);
  assert.equal((await jar.read('a/stored.txt'))!.toString(), 'one');
  assert.equal((await jar.read('b/packed.txt'))!.toString(), 'two'.repeat(500));
  assert.equal(await jar.read('missing'), undefined);
  await jar.close();
  await assert.rejects(Jar.open(bad));
  await assert.rejects(Jar.open(path.join(folder, 'none.jar')));
});

test('the sprite list', () => {
  const sprites: Record<string, [string | null, string, string[]][]> = JSON.parse(fs.readFileSync('definitions/sprites/26.3.json', 'utf8'));
  const has = (atlas: string, sprite: string) => sprites[atlas].some(([, start, names]) => names.some(n => start + n === sprite));
  assert.ok(has('items', 'item/apple'));
  assert.ok(has('blocks', 'block/stone'));
  assert.ok(has('blocks', 'entity/bell/bell_body'));
  assert.ok(has('gui', 'mob_effect/speed'));
  assert.ok(!has('blocks', 'item/apple'));
});

test('shortcuts', () => {
  const press = (key: string, keyCode: number, mods = '') => ({ key, keyCode, isComposing: false, ctrlKey: mods.includes('c'), metaKey: mods.includes('m'), altKey: mods.includes('a'), shiftKey: mods.includes('s') });
  for (const a of ACTIONS) assert.ok(parseShortcut(a, DEFAULT_SHORTCUTS[a])?.length, a);
  const d = readShortcuts({});
  assert.ok(pressed(d.bold, press('b', 66, 'c'), false));
  // A Hangul or another layout, and Caps Lock.
  assert.ok(pressed(d.bold, press('ㅠ', 66, 'c'), false));
  assert.ok(pressed(d.bold, press('B', 66, 'c'), false));
  assert.ok(!pressed(d.bold, press('b', 66, 'cs'), false));
  assert.ok(!pressed(d.bold, press('b', 66, 'ca'), false));
  assert.ok(!pressed(d.bold, press('b', 66), false));
  assert.ok(pressed(d.bold, press('b', 66, 'm'), true));
  assert.ok(!pressed(d.bold, press('b', 66, 'm'), false));
  assert.ok(!pressed(d.findNext, { ...press('Enter', 229), isComposing: true }, false));
  assert.ok(pressed(d.redo, press('Z', 90, 'cs'), false) && pressed(d.redo, press('y', 89, 'c'), false));
  assert.ok(pressed(d.clear, press('\\', 220, 'c'), false));
  assert.ok(!pressed(d.replaceAll, press('Enter', 13, 's'), false) && !pressed(d.replaceOne, press('Enter', 13, 's'), false));
  assert.ok(pressed(d.replaceAll, press('Enter', 13, 'ca'), false) && !pressed(d.replaceAll, press('Enter', 13, 'c'), false));
  const own = (text: string) => readShortcuts({ bold: text }).bold;
  assert.deepEqual(own(''), []);
  assert.deepEqual(own(' alt + shift+ f2 '), [{ mod: false, shift: true, alt: true, key: 'f2' }]);
  assert.ok(pressed(own('Ctrl++'), press('+', 187, 'cs'), false));
  assert.ok(pressed(own('Ctrl+?'), press('?', 191, 'cs'), false));
  assert.ok(pressed(own('Ctrl+1'), press('1', 49, 'c'), false) && !pressed(own('Ctrl+1'), press('!', 49, 'cs'), false));
  assert.ok(pressed(own('F8'), press('F8', 119), false));
  // Not usable: keys that are needed for typing, and mistakes.
  for (const bad of ['b', 'Shift+B', 'Enter', 'Ctrl+', 'Ctrl+Foo', 'Hyper+B', 'Ctrl+B |']) assert.deepEqual(own(bad), d.bold, bad);
  assert.deepEqual(readShortcuts({ bold: 5 }).bold, d.bold);
  assert.equal(parseShortcut('replaceOne', 'x'), undefined);
  assert.equal(parseShortcut('bold', 'Enter'), undefined);
  assert.equal(showShortcut(d.pastePlain, false), 'Ctrl+Shift+V');
  assert.equal(showShortcut(own('Cmd+PgUp'), true), 'Cmd+PageUp');
  // What the settings accept is what works.
  const settings = JSON.parse(fs.readFileSync('package.json', 'utf8')).contributes.configuration.properties;
  for (const a of ACTIONS) {
    const { pattern, default: value } = settings['datapackTexter.shortcuts.' + a];
    assert.equal(value, DEFAULT_SHORTCUTS[a]);
    for (const s of ['', value, 'Ctrl+B', 'shift+ctrl+b', 'Ctrl+B | F3', 'Ctrl++', 'b', 'Shift+B', 'Enter', 'Shift+Enter', 'Ctrl+', 'Ctrl+Foo', 'F25', 'Esc', 'Alt+Left', 'Ctrl+B |']) {
      assert.equal(new RegExp(pattern, 'u').test(s), parseShortcut(a, s) !== undefined, a + ': ' + s);
    }
  }
});

test('versions', () => {
  const OLD = '1.21.4';
  const roundIn = (s: string, v: string) => short(fromRuns(toRuns(parseValue(s).value, v), v));
  // The same names and formats come out.
  const same = (s: string) => assert.equal(roundIn(s, OLD), s);
  same('["",{"text":"a","clickEvent":{"action":"run_command","value":"/say hi"}}]');
  same('["",{"text":"a","clickEvent":{"action":"change_page","value":"3"},"hoverEvent":{"action":"show_text","contents":{"text":"b","clickEvent":{"action":"open_url","value":"https://a.b"}}}}]');
  same('["",{"text":"a","hoverEvent":{"action":"show_item","contents":{"id":"stone","count":2}}}]');
  same('["",{"text":"a","hoverEvent":{"action":"show_entity","contents":{"type":"pig","id":"0-0-0-0-1","name":"x"}}}]');
  assert.equal(roundIn('{"text":"a","hoverEvent":{"action":"show_text","value":"b"}}', OLD), '["",{"text":"a","hoverEvent":{"action":"show_text","contents":"b"}}]');
  const deep = '["",{"translate":"a","with":[{"text":"w","clickEvent":{"action":"open_url","value":"https://a.b"}}],"hoverEvent":{"action":"show_entity","contents":{"type":"pig","id":"0-0-0-0-1","name":{"text":"n","hoverEvent":{"action":"show_text","contents":"x"}}}}}]';
  same(deep);
  const all = short(fromRuns(toRuns(parseValue(deep).value, OLD)));
  assert.ok(!/clickEvent|hoverEvent|contents/.test(all), all);
  assert.equal(roundIn(all, OLD), deep);
  // Not understood, so carried along.
  same('["",{"text":"a","hoverEvent":{"action":"show_item","value":"{id:stone}"}}]');
  same('["",{"text":"a","clickEvent":{"action":"open_file","value":"x"}}]');
  // From a newer version, and back.
  const newer = '["",{"text":"a","click_event":{"action":"run_command","command":"/x"},"hover_event":{"action":"show_text","value":"b"}}]';
  const older = '["",{"text":"a","clickEvent":{"action":"run_command","value":"/x"},"hoverEvent":{"action":"show_text","contents":"b"}}]';
  assert.equal(roundIn(newer, OLD), older);
  assert.equal(short(fromRuns(toRuns(parseValue(older).value, OLD), '26.3')), newer);
  assert.equal(roundIn(newer, '1.21.5'), newer);
  // No such event there: kept as it is. The game takes only the old name.
  same('["",{"text":"a","click_event":{"action":"show_dialog","dialog":"a:b"}}]');
  assert.equal(roundIn('{"text":"a","click_event":{"action":"run_command","command":"/y"},"clickEvent":{"action":"run_command","value":"/x"}}', OLD), '["",{"text":"a","clickEvent":{"action":"run_command","value":"/x"}}]');
  // A child's own event replaces the one it inherits, whichever way they are known.
  assert.equal(roundIn('[{"text":"a","clickEvent":{"action":"open_file","value":"x"}},{"text":"b","clickEvent":{"action":"run_command","value":"/x"}}]', OLD),
    '["",{"text":"a","clickEvent":{"action":"open_file","value":"x"}},{"text":"b","clickEvent":{"action":"run_command","value":"/x"}}]');
  assert.equal(downgradeEvent('click', '{"action":"custom","id":"a:b"}'), undefined);
  assert.deepEqual(actionsOf('click', '1.21.5').includes('show_dialog'), false);
  assert.deepEqual(actionsOf('click', '1.21.6').includes('show_dialog'), true);
  const field = EVENTS.click.run_command[0];
  assert.equal(checkEvent(field, 'say hi', OLD), 'needsSlash');
  assert.equal(checkEvent(field, '/say hi', OLD), undefined);
  assert.equal(checkEvent(field, 'say hi', '1.21.5'), undefined);
  assert.equal(kindMissing('Atlas', '1.21.8'), '1.21.9');
  assert.equal(kindMissing('Atlas', '1.21.10'), undefined);
  assert.equal(kindMissing('Translate', '1.20.5'), undefined);
  assert.ok(!fieldsOf('Atlas', '1.21.11').some(f => f.name === 'fallback') && fieldsOf('Atlas', '26.1').some(f => f.name === 'fallback'));
  // A property the form does not show is not lost.
  assert.equal(write('Atlas', { sprite: 'b', atlas: '' }, '"object":"atlas","sprite":"a","fallback":"x"', '1.21.9'), '"object":"atlas","sprite":"b","fallback":"x"');
  const lines = toRuns(parseValue('"a\\n\\nb"').value);
  assert.equal(short(fromLines(splitLines(lines))), '[[""],[""],[""]]'.replace('[""]', '["",{"text":"a"}]').replace(/\[""\]\]$/, '["",{"text":"b"}]]'));
});

test('find and replace', () => {
  const find = (lines: string[], query: string, flags = '') => findIn(lines, { query, matchCase: flags.includes('c'), wholeWord: flags.includes('w'), regex: flags.includes('r') })?.map(h => lines.join('\n').slice(h.start, h.end) + '@' + h.start);
  assert.deepEqual(find(['Beta beta', 'x BETA'], 'beta'), ['Beta@0', 'beta@5', 'BETA@12']);
  assert.deepEqual(find(['Beta beta', 'x BETA'], 'beta', 'c'), ['beta@5']);
  assert.deepEqual(find(['a.b axb a-b'], 'a.b'), ['a.b@0']);
  assert.deepEqual(find(['a.b axb a-b'], 'a.b', 'r'), ['a.b@0', 'axb@4', 'a-b@8']);
  assert.deepEqual(find(['cat cats concat cat.'], 'cat', 'w'), ['cat@0', 'cat@16']);
  assert.deepEqual(find(['a-b'], 'a-b'), ['a-b@0']);
  assert.deepEqual(find(['글자 글자들'], '글자', 'w'), ['글자@0']);
  assert.deepEqual(find(['ab', 'cd'], '^.', 'r'), ['a@0', 'c@3']);
  assert.deepEqual(find(['ab', 'cd'], '$', 'r'), ['@2', '@5']);
  assert.deepEqual(find(['ab', 'cd'], 'b\\nc', 'r'), ['b\nc@1']);
  assert.deepEqual(find(['ab', 'cd'], '[^z]+', 'r'), ['ab@0', 'cd@3']);
  // A chip is not text.
  assert.deepEqual(find(['a\u2028b', 'c'], '^', 'r'), ['@0', '@4']);
  assert.deepEqual(find(['a\u2028b', 'c'], '^.|\\n$', 'r'), ['a@0', 'c@4']);
  assert.deepEqual(find(['a\u2028b'], '.+', 'r'), ['a@0', 'b@2']);
  assert.deepEqual(find(['a\u2028b'], 'a\\sb', 'r'), []);
  // \s matches line breaks, so it goes beyond a line; an escaped backslash before n or s does not.
  assert.deepEqual(find(['a', 'b'], 'a\\s+b', 'r'), ['a\nb@0']);
  assert.deepEqual(find(['a', 'b'], 'a\\nb', 'r'), ['a\nb@0']);
  assert.deepEqual(find(['a\u2028', 'b'], 'a\\s+b', 'r'), []);
  assert.deepEqual(find(['a\\s', 'b'], 'a\\\\s', 'r'), ['a\\s@0']);
  assert.deepEqual(find(['x y'], 'x\\sy', 'r'), ['x y@0']);
  assert.equal(find(['a'], '(', 'r'), undefined);
  assert.deepEqual(find(['(a'], '('), ['(@0']);
  assert.deepEqual(find(['a'], ''), []);
  const put = (template: string, ...groups: string[]) => replacementFor(template, { groups }, { regex: true, preserveCase: false });
  assert.equal(put('[$2-$1-$0-$&-$$-$9]', 'ab', 'a', 'b'), '[b-a-ab-ab-$-$9]');
  assert.equal(put('$10', 'ab', 'a'), 'a0');
  assert.equal(put('a\\n\\t\\\\n', ''), 'a\n\t\\n');
  assert.equal(put('\\U$1 \\u$1 \\L$2 \\l$2 \\u\\L$2 $1', '', 'abc', 'DEF'), 'ABC Abc def dEF Def abc');
  assert.equal(replacementFor('$1\\n', { groups: ['x'] }, { regex: false, preserveCase: false }), '$1\\n');
  const like = (found: string, text: string) => replacementFor(text, { groups: [found] }, { regex: false, preserveCase: true });
  assert.deepEqual([like('FOO', 'bar'), like('foo', 'BAR'), like('Foo', 'bar'), like('fOO', 'Bar'), like('Foo-BAR', 'one-two')], ['BAR', 'bar', 'Bar', 'bar', 'One-TWO']);
});

test('the version of a pack', () => {
  const of = (pack: unknown, folder?: string, overlays?: unknown[]) => packVersion({ pack, ...(overlays ? { overlays: { entries: overlays } } : {}) }, folder);
  assert.equal(of({ pack_format: 41 }), '1.20.6');
  assert.equal(of({ pack_format: 48 }), '1.21.1');
  assert.equal(of({ pack_format: 94.1 }), '1.21.11');
  assert.equal(of({ pack_format: [101, 1] }), '26.1.2');
  assert.equal(of({ pack_format: 121, min_format: 48, max_format: 121 }), '26.3');
  // Too old, a snapshot, unknown, or nothing that can be read.
  for (const bad of [26, 15, 45, 100, 9999, -1, '48', null, undefined, NaN, {}, []]) assert.equal(of({ pack_format: bad }), undefined, String(bad));
  for (const bad of [undefined, null, 5, 'x', [], {}, { pack: 5 }]) assert.equal(packVersion(bad), undefined);
  assert.equal(of({ min_format: [94, 1], max_format: 121 }), '1.21.11');
  assert.equal(of({ min_format: 90, max_format: [101, 1] }), '1.21.11');
  assert.equal(of({ min_format: 15, max_format: 121 }), undefined);
  assert.equal(of({ min_format: 95, max_format: 100 }), undefined);
  const overlays = [{ directory: 'old', formats: [48, 57] }, { directory: 'obj', formats: { min_inclusive: 61, max_inclusive: 71 } }, { directory: 'new', min_format: [101, 1], max_format: [121, 0] }, { directory: 'bad', formats: 'x' }];
  assert.deepEqual(['old', 'obj', 'new', 'bad', 'data', undefined].map(f => of({ pack_format: 88 }, f, overlays)), ['1.21.1', '1.21.4', '26.1.2', '1.21.10', '1.21.10', '1.21.10']);
  const files = fs.readdirSync('definitions').filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
  assert.deepEqual(Object.keys(FORMATS).sort(), files);
  const setting = JSON.parse(fs.readFileSync('package.json', 'utf8')).contributes.configuration.properties['datapackTexter.minecraftVersion'];
  assert.deepEqual(setting.enum, ['Auto', ...VERSIONS]);
});

test('macros', () => {
  const read = (s: string) => short(fromRuns(toRuns(parseValue(s).value)));
  assert.equal(read('{"text":"a","bold":$(b),"color":$(c),"shadow_color":$(s)}'), '["",{"text":"a","shadow_color":$(s),"bold":$(b),"color":$(c)}]');
  assert.equal(read('{text:$(t),color:"red"}'), '["",{"text":$(t),"color":"red"}]');
  assert.equal(read('["",{"text":"a $(x)"}]'), '["",{"text":"a $(x)"}]');
  assert.throws(() => toRuns(parseValue('["a",$(c)]').value));
  assert.equal(withMacros(false, () => { try { parseValue('{"bold":$(b)}'); return 'read'; } catch { return 'refused'; } }), 'refused');
  assert.deepEqual(macroProblem('tellraw @a "$(a) $(한글_1) $()"'), undefined);
  assert.deepEqual(macroProblem('tellraw @a "$(a b)"'), { kind: 'name', name: 'a b' });
  assert.deepEqual(macroProblem('tellraw @a "$(a.b)"'), { kind: 'name', name: 'a.b' });
  assert.deepEqual(macroProblem('tellraw @a "$(a"'), { kind: 'unterminated' });
  assert.deepEqual(macroProblem('tellraw @a "$(a $(b)"'), { kind: 'unterminated' });
  assert.deepEqual(macroProblem('tellraw @a "a $ ( b"'), { kind: 'none' });
});

test('selectors of one target', () => {
  for (const one of ['@s', '@n', '@p', '@r', '@a[limit=1]', '@e[type=pig,limit=1,sort=nearest]', '@e[ limit = 1 ]', '@s[tag=a]', '@n[type=pig]', '@p[limit=1]', '@e[nbt={a:"]"},limit=1]', '@e[name="a,limit=2",limit=1]', 'Steve', '#fake', '*', '0-0-0-0-1', '$(name)', '@e[limit=$(n)]', '', ' @s ']) assert.equal(isSingleTarget(one), true, one);
  for (const many of ['@a', '@e', '@e[type=pig]', '@a[limit=2]', '@p[limit=2]', '@r[limit=10]', '@n[limit=3]', '@e[limit=]', '@e[name="limit=1"]', '@e[nbt={limit=1}]', '@e[scores={limit=1}]', '@x', '@', '@e[limit=1', '@e[]x', '@a[limit=-1]', '@e[notlimit=1]']) assert.equal(isSingleTarget(many), false, many);
  assert.equal(isSingleTarget('@n', '1.20.6'), false);
  assert.equal(isSingleTarget('@n', '1.21'), true);
});

test('completions', () => {
  const field = (kind: Kind, name: string) => KINDS[kind].find(f => f.name === name)!;
  assert.deepEqual(commandFor('Score', field('Score', 'score.objective'), {}), { type: 'objective' });
  assert.deepEqual(commandFor('Score', field('Score', 'score.name'), {}), { type: 'selector', holders: true });
  assert.deepEqual(commandFor('Entity', field('Entity', 'nbt'), { entity: '@e[limit=1]' }), { type: 'nbt', entity: '@e[limit=1]' });
  assert.deepEqual(commandFor('Block', field('Block', 'nbt'), { block: '' }), { type: 'nbt', block: true });
  assert.deepEqual(commandFor('Translate', field('Translate', 'translate'), { translate: 'a"b' }), { type: 'ids', list: 'translation' });
  assert.equal(commandFor('Selector', field('Selector', 'separator'), { separator: ', ' }), undefined);
  assert.deepEqual(commandFor('Selector', field('Selector', 'separator'), { separator: '{"te' }), { type: 'component' });
  assert.equal(commandFor('Player', field('Player', 'player'), { player: 'x' }), undefined);
  assert.deepEqual(eventCommandFor('show_item', 'id'), { type: 'ids', list: 'item' });
  assert.equal(eventCommandFor('show_item', 'count'), undefined);
  assert.deepEqual(eventCommandFor('run_command', 'command'), { type: 'command' });
  assert.deepEqual(eventCommandFor('show_item', 'components'), { type: 'components' });
  assert.equal(eventCommandFor('show_text', 'value'), undefined);
  assert.match(eventChoices('show_entity', 'uuid')[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(eventChoices('show_item', 'count'), ['1', '16', '64', '99']);
  const item = (label: string, start: number, end: number): Completion => ({ label, filter: label, start, end, text: label, cursor: label.length });
  const list = [item('limit', 3, 5), item('distance', 3, 5), item('tag', 3, 5), item('not_li', 3, 5)];
  assert.deepEqual(fitting(list, '@e[li', 5).map(i => i.label), ['limit', 'not_li']);
  assert.deepEqual(fitting(list, '@e[li', 3).map(i => i.label), ['limit', 'distance', 'tag', 'not_li']);
  assert.deepEqual(fitting([item('@a', 0, 2)], '@a', 2), []);
  const keys = [item('!custom_name', 1, 5), item('max_damage', 1, 5), item('custom_name', 1, 5)];
  assert.deepEqual(fitting(keys.map(k => ({ ...k, start: 1, end: 1, filter: `"${k.label}": ` })), '{', 1).map(i => i.label), ['max_damage', 'custom_name', '!custom_name']);
  assert.deepEqual(fitting(keys, '{"cus', 5).map(i => i.label), ['custom_name', '!custom_name']);
  assert.deepEqual(fitting(keys, '{minecraft:cus', 14).map(i => i.label), ['custom_name', '!custom_name']);
  assert.deepEqual(fitting(keys.map(k => ({ ...k, end: 14 })), '{"minecraft:cus', 15).map(i => i.label), ['custom_name', '!custom_name']);
  assert.equal(wordStart('{a:1,"minecraft:cus', 19), 5);
});
