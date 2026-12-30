import test from 'node:test';
import assert from 'node:assert/strict';
import { buildView, escapeAt, realOffset, viewOffset } from '../src/mcsViewCore.ts';

const source = `// asm say comment
use ItemLib;
static string s = "asm say in-a-string";
static Item wand = new Item("stick[custom_name='a \\"b\\"']");
public static void Main() {
    asm tellraw @a {"text":"hi"};
    asm {
        say one
        data merge storage a:b {x:"}"}
    }
    Tui.Print(Text.Raw(@"{""text"":""v""}"));
    Tui.Print(Text.Raw("""{"text":"r"}"""));
    Player.All.SetSlot(0, "stone");
    Player.All.Give("apple", 2);
    asm $"say {1}"
}
`;

test('the view holds commands and component strings only', () => {
	assert.deepEqual(buildView(source).text.split('\n'), [
		`give @s stick[custom_name='a "b"']`,
		'tellraw @a {"text":"hi"}',
		'say one',
		'data merge storage a:b {x:"}"}',
		'tellraw @a {"text":"v"}',
		'tellraw @a {"text":"r"}',
		'give @s stone',
		'give @s apple',
	]);
});

/** Replace a piece found in the view and return the resulting view line. */
function edit(find: string, replacement: string) {
	const v = buildView(source);
	const at = v.text.indexOf(find);
	assert.ok(at >= 0, find);
	const start = realOffset(v, at), end = realOffset(v, at + find.length);
	const out = source.slice(0, start) + escapeAt(v, start, replacement) + source.slice(end);
	return { out, view: buildView(out) };
}

test('edits are written in the spelling of the literal and read back unchanged', () => {
	for (const [find, next] of [
		[`'a "b"'`, `'c "d" \\\\ e'`],
		['{"text":"v"}', '{"text":"w","bold":true}'],
		['{"text":"r"}', '{"text":"q"}'],
		['{"text":"hi"}', '{"text":"yo \\"x\\""}'],
	]) {
		const { view } = edit(find, next);
		assert.ok(view.text.includes(next), `${next} in ${view.text}`);
		assert.equal(view.text.split('\n').length, 8);
	}
});

test('regular literals stay valid C#', () => {
	assert.ok(edit(`'a "b"'`, '"x"').out.includes('new Item("stick[custom_name=\\"x\\"]")'));
});

test('offsets round-trip and the rest of the file is outside the view', () => {
	const v = buildView(source);
	for (const [from, to] of v.spans) for (let o = from; o <= to; o++) assert.equal(viewOffset(v, realOffset(v, o)), o);
	assert.equal(viewOffset(v, source.indexOf('use ItemLib')), -1);
});

test('apostrophes and comments in asm are read as the compiler does', () => {
	const v = buildView("asm {\n say don't\n say a // it's }\n}\nasm say don't; asm say http://b;   // note\np.Give(\"stick\");");
	assert.deepEqual(v.text.split('\n'), ["say don't", 'say a', "say don't", 'say http://b', 'give @s stick']);
	assert.equal(v.literals.length, 1);
});
