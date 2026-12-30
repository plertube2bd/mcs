// Both editors on a .mcs file: what they find through the view, and writing an edit back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildView, escapeAt, realOffset } from '../src/mcsViewCore.ts';
import { detectAll as detect } from '../vendor/texter/src/text/detect.ts';
import { Schema } from '../vendor/texter/src/text/schema.ts';
import { locateFunction, writeComponents } from '../vendor/texter/src/item/core/locate.ts';

const source = `use ItemLib;
use TuiLib;
static Item wand = new Item("stick[custom_name='Wand']");
public static void Main() {
    asm tellraw @a {"text":"from asm","color":"red"};
    Tui.Print(Text.Raw("{\\"text\\":\\"from string\\"}"));
}
`;
const schema = new Schema(JSON.parse(fs.readFileSync('definitions/26.3.json', 'utf8')));

test('text components are found in asm and in Text.Raw', () => {
	const view = buildView(source);
	const found = detect(view.text, 'function', schema).filter((f) => f.runs);
	assert.deepEqual(found.map((f) => view.text.slice(f.start, f.end)), ["'Wand'", '{"text":"from asm","color":"red"}', '{"text":"from string"}']);
});

test('item components are found in new Item and written back', () => {
	const view = buildView(source);
	const target = locateFunction(view.text, () => true).targets.find((t) => t.itemId?.endsWith('stick'))!;
	assert.ok(target, 'the item');
	const e = writeComponents(view.text, target, { ...target.components, max_stack_size: 1 });
	const start = realOffset(view, e.start);
	const out = source.slice(0, start) + escapeAt(view, start, e.text) + source.slice(realOffset(view, e.end));
	const again = locateFunction(buildView(out).text, () => true).targets.find((t) => t.itemId?.endsWith('stick'))!;
	assert.deepEqual(Object.keys(again.components).sort(), ['custom_name', 'max_stack_size']);
	assert.match(out, /new Item\("stick\[.*max_stack_size=1.*\]"\);/);
});
