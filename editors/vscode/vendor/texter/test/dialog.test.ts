import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/dialog/core.ts';
import { columns, labelled, layout, type Measure, sliderStart, sliderValue, wrap } from '../src/dialog/layout.ts';
import { dialogsIn, rewrite } from '../src/dialog/locate.ts';
import { sceneOf } from '../src/dialog/scene.ts';
import { fontFor } from '../src/item/core/look.ts';
import { RAW, set, type Val } from '../src/item/core/value.ts';

const six: Measure = (ch) => (ch === ' ' ? 4 : 6);
const scene = (d: unknown) => sceneOf(d as Val, { 'gui.ok': 'OK', 'gui.yes': 'Yes', 'gui.no': 'No', 'options.generic_value': '%s: %s' }, async (r) => (Array.isArray(r) ? r : [r]).map((id) => ({ id: String(id) })));

test('dialogs of commands are found, with what stands around them', () => {
  const text = ['# dialog show @s {}', 'dialog show @s {type:"notice",title:"a b"}', '$execute as @a[tag=x, limit=1] run dialog show @s {type:notice,title:$(name)}', 'dialog show @a example:shop', 'dialog show @s ', 'dialog clear @s', 'say dialog show @s {}', 'dialog show @s {type:notice', 'return run dialog show @p \\', '  {type:notice,title:"x"}', ''].join('\n');
  const found = dialogsIn(text);
  assert.deepEqual(found.map((s) => [s.macro, s.id ?? (s.node ? text.slice(s.start, s.end) : null), !!s.broken]), [
    [false, '{type:"notice",title:"a b"}', false], [true, '{type:notice,title:$(name)}', false], [false, 'example:shop', false], [false, null, false], [false, '{type:notice', true], [false, '{type:notice,title:"x"}', false],
  ]);
  assert.deepEqual(found[1].node!.val, { type: 'notice', title: { [RAW]: '$(name)' } });
});

test('what did not change in a command stays as it was written', () => {
  const text = "dialog show @s { type : 'minecraft:multi_action', title:'a', actions:[ {label:'x', width: 100}, {label:'y'} ], pause: 0b }";
  const { node } = dialogsIn(text)[0], v = node!.val;
  assert.equal(rewrite(text, node, v), text.slice(15));
  assert.equal(rewrite(text, node, set(v, ['title'], "it's")), text.slice(15).replace("title:'a'", 'title:"it\'s"'));
  assert.equal(rewrite(text, node, D.remove(v, ['actions', 0])), "{ type : 'minecraft:multi_action', title:'a', actions:[{label:'y'}], pause: 0b }");
  assert.equal(rewrite(text, node, set(v, ['columns'], { [RAW]: '$(n)' })), "{type:'minecraft:multi_action',title:'a',actions:[ {label:'x', width: 100}, {label:'y'} ],pause:0b,columns:$(n)}");
});

test('another type keeps what it has a place for', () => {
  const buttons = [{ label: 'a' }, { label: 'b' }];
  const multi: Val = { type: 'minecraft:multi_action', title: 't', body: [{ type: 'plain_message', contents: 'm' }], actions: buttons, exit_action: { label: 'x' }, columns: 3 };
  const yes = D.changeKind(multi, 'confirmation', 'new') as any;
  assert.deepEqual([yes.type, yes.yes, yes.no, yes.actions, yes.columns, yes.body.length], ['minecraft:confirmation', { label: 'a' }, { label: 'x' }, undefined, undefined, 1]);
  assert.deepEqual((D.changeKind(yes, 'multi_action', 'new') as any).actions, [{ label: 'a' }]);
  assert.deepEqual((D.changeKind({ type: 'notice', title: '' }, 'multi_action', 'new') as any).actions, [{ label: 'new' }]);
  // The game cannot load one without a title.
  assert.deepEqual(D.changeKind({}, 'multi_action', 'new'), { type: 'minecraft:multi_action', title: '', actions: [{ label: 'new' }] });
});

test('parts are put in, copied and taken out', () => {
  let d: Val = { type: 'notice', title: 't', body: { type: 'plain_message', contents: 'one' } };
  d = D.add(d, 'body', D.newPart('item', '')).json;
  assert.equal((d as any).body.length, 2);
  d = D.add(d, 'inputs', D.newPart('text', 'l', d)).json;
  d = D.add(d, 'inputs', D.newPart('boolean', 'l', d)).json;
  assert.deepEqual((d as any).inputs.map((x: any) => x.key), ['input_1', 'input_2']);
  assert.deepEqual((D.duplicate(d, 'inputs', 0) as any).inputs.map((x: any) => x.key), ['input_1', 'input_3', 'input_2']);
  d = D.remove(D.remove(d, ['inputs', 0]), ['inputs', 0]);
  assert.ok(!('inputs' in (d as any)));
});

test('macros: of the function, of a template, and where they do not work', () => {
  const template = (t: string) => ({ type: 'notice', title: 't', inputs: [{ type: 'text', key: 'n', label: '' }], action: { label: 'b', action: { type: 'dynamic/run_command', template: t } } }) as Val;
  assert.equal(D.needsMacro(undefined, template('say $(n)')), false);
  assert.equal(D.needsMacro(undefined, set(template(''), ['title'], 'hi $(who)')), true);
  assert.equal(D.needsMacro({ title: '$(who)' }, { title: '$(who)', pause: false }), false);
  assert.equal(D.needsMacro({}, { columns: { [RAW]: '$(c)' } }), true);
  const codes = (d: Val, command: boolean, macro: boolean) => D.problems(d, { command, macro }).map((i) => i.path.join('.'));
  assert.deepEqual(codes(template('say $(n)'), false, false), []);
  assert.deepEqual(codes(template('say $(x)'), false, false), ['action.action.template']);
  assert.deepEqual(codes(template('say $(n)'), true, true), ['action.action.template']);
  assert.deepEqual(codes({ type: 'notice', title: '$(who)' }, false, false), ['title']);
  assert.deepEqual(codes({ type: 'notice', title: '$(who)' }, true, true), []);
  assert.equal(D.fillTemplate('say "$(n)" $(gone)', { n: { text: D.escaped('a"b'), value: '' } }), 'say "a\\"b" ');
});

test('the screen is laid out as the game does', async () => {
  // A dialog without a title: its warning button is 5 to the right of the middle, as in a screenshot of the game.
  const s = await scene({ type: 'multi_action', title: '', body: { type: 'plain_message', contents: 'abc' }, actions: [{ label: 'x' }] });
  const l = layout(s, 480, 270, six);
  const box = (k: string) => l.boxes.find((b) => b.kind === k)!;
  assert.deepEqual([box('warning').x, box('warning').y], [235, 6]);
  assert.deepEqual([l.view.y, box('button').x, box('button').y, box('button').w], [63, 165, 63 + 17 + 10, 150]);
  // The content moves up when it needs the room, and scrolls when that is not enough.
  const tall = await scene({ type: 'notice', title: 't', body: Array.from({ length: 7 }, () => ({ type: 'plain_message', contents: 'a' })) });
  assert.deepEqual([layout(tall, 480, 270, six).view.y, layout(tall, 480, 270, six).most], [270 - 33 - (7 * 27 - 10), 0]);
  const long = await scene({ type: 'notice', title: 't', body: Array.from({ length: 20 }, () => ({ type: 'plain_message', contents: 'a' })) });
  const m = layout(long, 480, 270, six, [], 9999);
  assert.deepEqual([m.view.y, m.view.h, m.most, m.scroll], [33, 204, 530 - 204, 530 - 204]);
  const footer = layout(await scene({ type: 'confirmation', title: 't', yes: { label: 'y' }, no: { label: 'n' } }), 480, 270, six).boxes.filter((b) => b.kind === 'button');
  assert.deepEqual(footer.map((b) => [b.x, b.y]), [[86, 243], [244, 243]]);
});

test('text wraps at spaces and line ends; buttons fill rows and the rest is in the middle', () => {
  assert.deepEqual(wrap([{ text: 'aaa bbb cc\n\nd' }], 40, six).map((l) => l.spans.map((s) => s.text).join('')), ['aaa bbb', 'cc', '', 'd']);
  assert.deepEqual(wrap([{ text: 'aaaaaaaa' }], 30, six).map((l) => l.width), [30, 18]);
  const b = (w: number) => ({ w, h: 20, boxes: [{ kind: 'warning' as const, x: 0, y: 0, w, h: 20 }] });
  assert.deepEqual(columns([b(150), b(100), b(50)], 2).boxes.map((x) => [x.x, x.y]), [[0, 0], [152, 0], [101, 22]]);
});

test('sliders go in steps from their first value', () => {
  assert.equal(sliderValue({ start: 0, end: 10, step: 3, initial: 1 }, 0.5), 4);
  assert.equal(sliderValue({ start: 1, end: 10, step: 1 }, 1), 9.5);
  assert.equal(sliderStart({ start: 0, end: 4, initial: 1 }), 0.25);
  assert.deepEqual(labelled('%2$s%% of %1$s', [{ text: 'L' }], [{ text: '5' }]).map((s) => s.text).join(''), '5% of L');
});

test('letters without a bitmap come from Unifont, as wide as the game says', async () => {
  const wide = '0'.repeat(64), narrow = '01'.repeat(16);
  const font = await fontFor({
    json: async (p) => (p.endsWith('font/default.json') ? { providers: [{ type: 'unihex', hex_file: 'minecraft:font/unifont.zip', size_overrides: [{ from: '가', to: '힣', left: 1, right: 15 }] }] } : undefined),
    texture: async () => undefined, lang: async () => ({}), hex: async (_zip, chars) => Object.fromEntries(chars.map((c) => [c, c === '재' ? wide : narrow])),
  }, '재é');
  assert.deepEqual([font.hex!['재'].left, font.hex!['재'].right], [1, 15]);
  assert.deepEqual([font.hex!['é'].left, font.hex!['é'].right], [7, 7]);
});
