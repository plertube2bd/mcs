import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { componentAt, detect, detectAll, fileKind } from '../src/text/detect.ts';
import { fromRuns } from '../src/text/component.ts';
import { layOut } from '../src/text/format.ts';
import { Schema } from '../src/text/schema.ts';
import { compareVersions } from '../src/text/versions.ts';

const schema = new Schema(JSON.parse(fs.readFileSync('definitions/26.3.json', 'utf8')));
const fn = (s: string) => detect(s, 'function', schema).map(f => [f.label, s.slice(f.start, f.end), f.runs ? 'ok' : 'bad']);
const json = (path: string, value: unknown) => {
  const source = JSON.stringify(value, null, 2);
  const kind = fileKind(path, schema);
  return kind ? detect(source, kind, schema).map(f => [f.label, JSON.stringify(JSON.parse(source.slice(f.start, f.end))), f.inline]) : undefined;
};
const one = (label: string, text: string) => [[label, text, 'ok']];

test('tellraw and title', () => {
  assert.deepEqual(fn('tellraw @a {"text":"x"}'), one('tellraw', '{"text":"x"}'));
  assert.deepEqual(fn('tellraw @a[name="a b",tag=x]  "x"  '), one('tellraw', '"x"'));
  assert.deepEqual(fn('execute as @a at @s run title @s actionbar "run tellraw @a 1"'), one('title actionbar', '"run tellraw @a 1"'));
  assert.deepEqual(fn('execute if entity @e[name="run tellraw @a"] run say hi'), []);
  assert.deepEqual(fn('return run execute run minecraft:tellraw @a ["",{"text":"x"}]'), one('tellraw', '["",{"text":"x"}]'));
  assert.deepEqual(fn('$tellraw @a {"text":"$(v)"}'), one('tellraw', '{"text":"$(v)"}'));
  assert.deepEqual(fn('title @a times 1 2 3\ntitle @a clear\n# tellraw @a "x"\nsay tellraw @a "x"'), []);
  assert.deepEqual(fn('tellraw @a {"text":"x"'), [['tellraw', '{"text":"x"', 'bad']]);
  assert.deepEqual(fn('tellraw @a "x" y'), [['tellraw', '"x" y', 'bad']]);
  assert.deepEqual(fn('$tellraw @a $(whole)'), [['tellraw', '$(whole)', 'bad']]);
  assert.deepEqual(fn('tellraw @a \ntellraw @a'), one('tellraw', ''));
  assert.deepEqual(fn('say 1\r\ntitle @a subtitle "x"\r\n'), one('title subtitle', '"x"'));
});

test('continued lines', () => {
  const s = 'tellraw @a \\\n    ["", \\\r\n     {"text":"x"}]\nsay 1';
  assert.deepEqual(fn(s), one('tellraw', '["", \\\r\n     {"text":"x"}]'));
});

test('other commands with a component argument', () => {
  assert.deepEqual(fn('bossbar add a:b {"text":"x"}'), one('bossbar add', '{"text":"x"}'));
  assert.deepEqual(fn('bossbar set a:b name "x"'), one('bossbar set name', '"x"'));
  assert.deepEqual(fn('scoreboard objectives add a dummy {text:x}'), one('scoreboard objectives add', '{text:x}'));
  assert.deepEqual(fn('scoreboard objectives modify a displayname "x"'), one('scoreboard objectives modify displayname', '"x"'));
  assert.deepEqual(fn('scoreboard players display numberformat @s a fixed "x"'), one('scoreboard players display numberformat fixed', '"x"'));
  assert.deepEqual(fn('team add t "x"'), one('team add', '"x"'));
  assert.deepEqual(fn('team modify t prefix [{"text":"x"}]'), one('team modify prefix', '[{"text":"x"}]'));
  assert.deepEqual(fn('datapack create a "x"'), one('datapack create', '"x"'));
});

test('item components', () => {
  assert.deepEqual(fn('give @s minecraft:item_frame[minecraft:custom_name=[{"text":"123"}]]'), one('give custom_name', '[{"text":"123"}]'));
  assert.deepEqual(fn('give @s stick[ custom_name = "a" , lore = ["b", {text: "c"}], !damage, item_name={text:"d"}] 3'),
    [['give custom_name', '"a"', 'ok'], ['give lore', '["b", {text: "c"}]', 'ok'], ['give item_name', '{text:"d"}', 'ok']]);
  assert.deepEqual(fn('item replace entity @s weapon with written_book[written_book_content={pages:["p1",{raw:"p2",filtered:"p3"}],title:"t",author:"a"}]'),
    [['item written_book_content.pages[0]', '"p1"', 'ok'], ['item written_book_content.pages[1].raw', '"p2"', 'ok'], ['item written_book_content.pages[1].filtered', '"p3"', 'ok']]);
  assert.deepEqual(fn('clear @a *[custom_name="x"|custom_name="y",written_book_content~{pages:{contains:["z"]}}]'),
    [['clear custom_name', '"x"', 'ok'], ['clear custom_name', '"y"', 'ok'], ['clear written_book_content.pages.contains[0]', '"z"', 'ok']]);
  assert.deepEqual(fn('give @s chest[container=[{slot:0,item:{id:"stick",components:{"minecraft:custom_name":"in"}}}]]'),
    one('give container[0].item.components.custom_name', '"in"'));
  assert.deepEqual(fn('execute if items entity @s weapon *[item_name="x"] run say'), one('execute item_name', '"x"'));
  assert.deepEqual(fn('give @s stick[custom_name={"text":"x"]'), [['give custom_name', '{"text":"x"', 'bad']]);
  assert.deepEqual(fn('give @s stick[custom_data={custom_name:"x"},item_model="a"]'), []);
});

test('entities, blocks and inline data', () => {
  assert.deepEqual(fn('summon zombie ~ ~ ~ {CustomName:"x",Tags:["a"]}'), one('summon CustomName', '"x"'));
  assert.deepEqual(fn('summon text_display ~ ~1 ~ {text:{text:"x"},Passengers:[{id:"minecraft:item_display",CustomName:"y"}]}'),
    [['summon text', '{text:"x"}', 'ok'], ['summon Passengers[0].CustomName', '"y"', 'ok']]);
  assert.deepEqual(fn('summon item ~ ~ ~ {Item:{id:"stone",count:1,components:{custom_name:"n"}}}'), one('summon Item.components.custom_name', '"n"'));
  assert.deepEqual(fn('setblock ~ ~ ~ oak_sign[rotation=1]{front_text:{messages:["a","b","",""]}}').map(x => x[0]),
    [0, 1, 2, 3].map(i => `setblock front_text.messages[${i}]`));
  assert.deepEqual(fn('data merge entity @s {CustomName:"x"}'), one('data CustomName', '"x"'));
  assert.deepEqual(fn('data modify entity @e[limit=1] CustomName set value {text:"x"}'), one('data', '{text:"x"}'));
  assert.deepEqual(fn('data modify entity @s Item.components."minecraft:lore" append value "x"'), one('data', '"x"'));
  assert.deepEqual(fn('data modify block ~ ~ ~ front_text.messages[0] set value "x"'), one('data', '"x"'));
  assert.deepEqual(fn('data modify storage a:b CustomName set value "x"'), []);
  assert.deepEqual(fn('kill @e[type=zombie,nbt={CustomName:"x"},name=!b]'), one('kill @nbt CustomName', '"x"'));
  assert.deepEqual(fn('dialog show @s {type:"minecraft:notice",title:"x",body:[{type:"plain_message",contents:{text:"y"}}]}'),
    [['dialog title', '"x"', 'ok'], ['dialog body[0].contents', '{text:"y"}', 'ok']]);
  assert.deepEqual(fn('item modify entity @s weapon {type:"minecraft:set_name",name:"x"}'), one('item name', '"x"'));
  assert.deepEqual(fn('item modify entity @s weapon [{type:"set_name",name:"x"}]'), one('item [0].name', '"x"'));
  assert.deepEqual(fn('tp @s 1 2 3\nteleport @s @p\ngive @s stick 3\nfunction a:b {CustomName:"x"}'), []);
});

test('items in command storage', () => {
  const item = '{id:"minecraft:paper",components:{"minecraft:custom_data":{id:"a"},"minecraft:custom_name":[{text:"n"}],"minecraft:lore":[["a",{text:"b"}],"c"]}}';
  const both = (at: string) => [[`data ${at}components.custom_name`, '[{text:"n"}]', 'ok'], [`data ${at}components.lore`, '[["a",{text:"b"}],"c"]', 'ok']];
  assert.deepEqual(fn(`data modify storage a:b ore.x.Item set value ${item}`), both(''));
  assert.deepEqual(fn(`execute as @a run data modify storage a:b list append value ${item}`), both('').map(([label, ...rest]) => [label.replace('data', 'execute'), ...rest]));
  assert.deepEqual(fn(`data modify storage a:b x set value {list:[{n:1},{item:${item}}]}`), both('list[1].item.'));
  assert.deepEqual(fn(`data merge storage a:b {ore:${item}}`), both('ore.'));
  // Items inside of an item.
  assert.deepEqual(fn('data modify storage a:b x set value {id:"chest",components:{container:[{slot:0,item:{id:"stick",components:{custom_name:"in"}}}]}}'),
    one('data components.container[0].item.components.custom_name', '"in"'));
  // Paths into the components of an item.
  assert.deepEqual(fn('data modify storage a:b x.components set value {custom_name:"n"}'), one('data custom_name', '"n"'));
  assert.deepEqual(fn('data modify storage a:b x.components."minecraft:custom_name" set value {text:"x"}'), one('data', '{text:"x"}'));
  assert.deepEqual(fn('data modify storage a:b x[0].components."minecraft:lore" set value ["x","y"]'), one('data', '["x","y"]'));
  assert.deepEqual(fn('data modify storage a:b x.components."minecraft:lore" append value "x"'), one('data', '"x"'));
  assert.deepEqual(fn('$data modify storage a:b x set value {id:"a",components:{custom_name:"$(n)"}}'), one('data components.custom_name', '"$(n)"'));
  // Everything else may be anything.
  assert.deepEqual(fn('data modify storage a:b x set value {text:"x",lore:["y"],custom_name:"z"}'), []);
  assert.deepEqual(fn('data modify storage a:b x set value {components:["a"]}\ndata modify storage a:b x.components.custom_data set value {text:"x"}'), []);
  assert.deepEqual(fn('data modify storage a:b x set value {id:"a",components:{custom_name:"x"}'), []);
  // As the button of the item component editor finds them.
  const s = `data modify storage a:b x set value ${item}`;
  const found = detect(s, 'function', schema);
  assert.equal(componentAt(found, s.indexOf('{'), s.length, ['minecraft:lore', 1]), found[1]);
});

test('strings in command storage that may be text', () => {
  const old = new Schema(JSON.parse(fs.readFileSync('definitions/1.21.4.json', 'utf8')));
  const all = (s: string, of = schema) => detectAll(s, 'function', of).filter(f => f.loose);
  const loose = (s: string, of = schema) => all(s, of).filter(f => f.loose === 'outer').map(f => [f.label, s.slice(f.start, f.end), f.runs?.map(r => r.text).join('')]);
  assert.deepEqual(loose('data merge storage test {text:""}'), [['data text', '""', '']]);
  assert.deepEqual(fn('data merge storage test {text:""}'), []);
  assert.deepEqual(loose(`data merge storage a:b {a:{b:["x",'y z']},n:1,bare:word,id:"minecraft:stone"}`), [['data a.b[0]', '"x"', 'x'], ['data a.b[1]', "'y z'", 'y z']]);
  assert.deepEqual(loose('data modify storage a:b x set value "hi"'), [['data', '"hi"', 'hi']]);
  // What is written as a component needs no question.
  assert.deepEqual(loose('data modify storage a:b x append value {text:"hi",color:"red"}'), []);
  assert.deepEqual(fn('data modify storage a:b x append value {text:"hi",color:"red"}'), one('data', '{text:"hi",color:"red"}'));
  const mixed = 'data merge storage a:b {m:["",{text:"hi"}],n:{text:"a",mine:1},o:{score:5,player:"x"}}';
  assert.deepEqual(fn(mixed), one('data m', '["",{text:"hi"}]'));
  assert.deepEqual(loose(mixed), [['data n.text', '"a"', 'a'], ['data o.player', '"x"', 'x']]);
  // Items have their own; entities and blocks are known.
  assert.deepEqual(loose('data modify storage a:b x set value {id:"paper",note:"n",components:{custom_name:"x",custom_data:{a:"b"}}}'), [['data note', '"n"', 'n']]);
  assert.deepEqual(loose('data modify storage a:b x.components.item_model set value "a"\ndata merge entity @s {data:{a:"b"}}\ntellraw @a "x"\ndata merge storage a:b {a:"b"'), []);
  // Before 1.21.5 a component in a storage is a string.
  assert.deepEqual(loose(`data merge storage a:b {a:"",b:"hi there",c:'{"text":"x"}'}`, old), [['data a', '""', ''], ['data b', '"hi there"', 'hi there']]);
  assert.deepEqual(detect(`data merge storage a:b {c:'{"text":"x"}'}`, 'function', old).map(f => [f.label, f.quoted, f.runs?.[0].text]), [['data c', true, 'x']]);
  assert.ok(all('data merge storage a:b {a:""}', old)[0].quoted);
  assert.ok(!all('data merge storage a:b {a:""}')[0].quoted);
});

test('a string edited as text is found again where it was', () => {
  for (const version of ['26.4', '1.21.4']) {
    const of = new Schema(JSON.parse(fs.readFileSync(`definitions/${version}.json`, 'utf8')));
    for (const s of ['data merge storage test {text:""}', 'data merge storage test {list:["a","","b"]}', 'data modify storage a:b x set value ""']) {
      const at = s.indexOf('""');
      const first = detectAll(s, 'function', of).find(f => f.start === at)!;
      for (const runs of [[{ text: 'say "hi"', style: { color: 'red' } }], [{ text: 'plain', style: {} }], [{ text: 'a', style: {} }, { text: 'b', style: { bold: true } }]]) {
        const text = layOut(fromRuns(runs, version), { inline: true, quote: first.quoted ? { style: 'snbt', lines: false } : undefined });
        const again = detectAll(s.slice(0, first.start) + text + s.slice(first.end), 'function', of).find(f => f.start === at);
        assert.deepEqual([again?.label, again?.end, again?.runs?.map(r => r.text).join('')], [first.label, at + text.length, runs.map(r => r.text).join('')], `${version} ${s} ${text}`);
        assert.equal(again?.loose, undefined);
      }
    }
  }
});

test('JSON files', () => {
  const d = '/w/data/ns/';
  assert.deepEqual(json('/w/pack.mcmeta', { pack: { description: 'x', min_format: 121, max_format: 121 } }), [['pack.description', '"x"', false]]);
  assert.deepEqual(json(d + 'advancement/a/b.json', { display: { icon: { id: 'stone', components: { 'minecraft:custom_name': 'n' } }, title: { text: 't' }, description: ['', { text: 'd' }] }, criteria: {} }),
    [['display.icon.components.custom_name', '"n"', false], ['display.title', '{"text":"t"}', false], ['display.description', '["",{"text":"d"}]', false]]);
  assert.deepEqual(json(d + 'loot_table/a.json', { pools: [{ rolls: 1, entries: [{ type: 'minecraft:item', name: 'minecraft:stick', modifier: [{ type: 'minecraft:set_name', name: 'x' }, { type: 'set_lore', lore: ['y'], mode: 'append' }, { type: 'set_components', components: { 'minecraft:item_name': 'z' } }] }] }] }),
    [['pools[0].entries[0].modifier[0].name', '"x"', false], ['pools[0].entries[0].modifier[1].lore', '["y"]', false], ['pools[0].entries[0].modifier[2].components.item_name', '"z"', false]]);
  assert.deepEqual(json(d + 'item_modifier/a.json', { type: 'set_name', name: 'x' }), [['name', '"x"', false]]);
  assert.deepEqual(json(d + 'enchantment/a.json', { description: { translate: 'x' } }), [['description', '{"translate":"x"}', false]]);
  assert.deepEqual(json(d + 'jukebox_song/a.json', { description: 'x', sound_event: 'y' }), [['description', '"x"', false]]);
  assert.deepEqual(json(d + 'recipe/a.json', { type: 'minecraft:crafting_shapeless', ingredients: ['stone'], result: { id: 'stone', components: { custom_name: 'x' } } }),
    [['result.components.custom_name', '"x"', false]]);
  assert.deepEqual(json(d + 'dialog/a.json', { type: 'minecraft:multi_action', title: 't', actions: [{ label: 'l', tooltip: 'p', action: { type: 'run_command', command: 'x' } }] })!.map(x => x[0]),
    ['title', 'actions[0].label', 'actions[0].tooltip']);
  assert.equal(json(d + 'tags/block/a.json', { values: ['x'] }), undefined);
  assert.equal(json('/w/package.json', { description: 'x' }), undefined);
  assert.deepEqual(json('/data/x/y/data/ns/worldgen/biome/a.json', { temperature: 1 }), []);
});

test('an error elsewhere in a JSON file does not hide the rest', () => {
  const s = '{"display":{"title":"x","description":"y",},}';
  const kind = fileKind('/data/n/advancement/a.json', schema)!;
  assert.deepEqual(detect(s, kind, schema).map(f => [f.label, !!f.runs]), [['display.title', true], ['display.description', true]]);
  const bad = '{"display":{"title":{"text":"x",},"description":"y"}}';
  assert.deepEqual(detect(bad, kind, schema).map(f => [f.label, !!f.runs]), [['display.title', false], ['display.description', true]]);
});

test('layout', () => {
  const source = '["",{"text":"hello"},{"text":" test"}]';
  assert.equal(layOut(source, { inline: true }), source);
  const expected = '[\n  "",\n  {\n    "text": "hello"\n  },\n  {\n    "text": " test"\n  }\n]';
  assert.equal(layOut(source, { inline: false, indent: '  ', base: '', eol: '\n' }), expected);
  assert.equal(layOut(source, { inline: false, indent: '  ', base: '\t', eol: '\r\n' }), expected.replaceAll('\n', '\r\n\t'));
  assert.equal(layOut('["",{"text":"a","x":[],"n":12345678901234567890}]', { inline: false, indent: ' ', base: '', eol: '\n' }),
    '[\n "",\n {\n  "text": "a",\n  "x": [],\n  "n": 12345678901234567890\n }\n]');
});

test('lore is edited as a whole', () => {
  const lines = (s: string) => detect(s, 'function', schema).map(f => [f.label, s.slice(f.start, f.end), f.lines]);
  assert.deepEqual(lines('give @s stick[lore=[]]'), [['give lore', '[]', true]]);
  assert.deepEqual(lines('summon item ~ ~ ~ {Item:{id:"stone",components:{"minecraft:lore":["a","b"]}}}'), [['summon Item.components.lore', '["a","b"]', true]]);
  assert.deepEqual(lines('data modify entity @s Item.components."minecraft:lore" set value ["a","b"]'), [['data', '["a","b"]', true]]);
  assert.deepEqual(lines('data modify entity @s Item.components."minecraft:lore" append value "a"'), [['data', '"a"', false]]);
  assert.deepEqual(lines('give @s stick[custom_name=["a"]]'), [['give custom_name', '["a"]', false]]);
  const source = JSON.stringify({ type: 'minecraft:set_lore', lore: [['', { text: 'a' }], ['', { text: 'b' }, { text: 'c' }]], mode: 'replace_all' });
  const found = detect(source, fileKind('/data/n/item_modifier/a.json', schema)!, schema);
  assert.deepEqual(found.map(f => [f.label, f.lines]), [['lore', true]]);
  assert.deepEqual(found[0].runs!.map(r => r.text), ['a', '\n', 'bc']);
});

test('older versions', () => {
  const load = (v: string) => new Schema(JSON.parse(fs.readFileSync(`definitions/${v}.json`, 'utf8')));
  const versions = fs.readdirSync('definitions').filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
  assert.ok(versions.length >= 19 && versions.includes('1.20.5'));
  for (const v of versions) {
    const s = load(v);
    assert.equal(s.definitions.version, v);
    assert.equal(s.definitions.keybinds.includes('key.jump'), true, v);
    const old = compareVersions(v, '1.21.5') < 0;
    const find = (text: string) => detect(text, 'function', s).map(f => [f.label, text.slice(f.start, f.end), f.quoted, f.lines, f.runs?.map(r => r.text ?? r.atom).join('|')]);
    assert.deepEqual(find('tellraw @a {"text":"x"}'), [['tellraw', '{"text":"x"}', false, false, 'x']], v);
    assert.deepEqual(find('title @a title "x"'), [['title title', '"x"', false, false, 'x']], v);
    const name = old ? `'{"text":"x"}'` : '{"text":"x"}';
    assert.deepEqual(find(`give @s stick[custom_name=${name},damage=1] 2`), [['give custom_name', name, old, false, 'x']], v);
    assert.deepEqual(find(`summon pig ~ ~ ~ {CustomName:${name}}`), [['summon CustomName', name, old, false, 'x']], v);
    assert.deepEqual(find(`summon text_display ~ ~ ~ {text:${name}}`), [['summon text', name, old, false, 'x']], v);
    assert.deepEqual(find(`give @s stick[lore=[${name},${name}]]`), [['give lore', `[${name},${name}]`, old, true, 'x|\n|x']], v);
    assert.deepEqual(find(`setblock ~ ~ ~ oak_sign{front_text:{messages:[${name},${name},${name},${name}]}}`).length, 4, v);
    assert.deepEqual(find(`data modify entity @s CustomName set value ${name}`), [['data CustomName', name, old, false, 'x']].map(x => [find(`data modify entity @s CustomName set value ${name}`)[0][0], ...x.slice(1)]), v);
    const plural = compareVersions(v, '1.21') < 0;
    assert.equal(!!fileKind('/p/data/a/loot_table/x.json', s), !plural, v);
    assert.equal(!!fileKind('/p/data/a/loot_tables/x.json', s), plural, v);
    assert.equal(!!fileKind('/p/data/a/item_modifiers/x.json', s), plural, v);
    assert.equal(!!fileKind('/p/data/a/dialog/x.json', s), compareVersions(v, '1.21.6') >= 0, v);
    const advancement = JSON.stringify({ display: { title: { text: 'a' }, description: 'b', icon: { id: 'stone' } } });
    assert.equal(detect(advancement, fileKind(`/p/data/a/advancement${plural ? 's' : ''}/x.json`, s)!, s).length, 2, v);
  }
  const s = load('1.20.5');
  const runs = (text: string) => detect(text, 'function', s)[0].runs;
  // Strings in strings.
  assert.deepEqual(runs(String.raw`give @s stick[custom_name='{"text":"it\'s \\"q\\" \\n"}']`), [{ text: 'it\'s "q" \n', style: { rest: {} } }]);
  assert.deepEqual(runs(String.raw`give @s stick[custom_name="{\"text\":\"x\"}"]`)![0].text, 'x');
  assert.equal(runs(`give @s stick[custom_name='{"text":']`), undefined);
  assert.deepEqual(runs(`summon pig ~ ~ ~ {CustomName:''}`), []);
  // Written for a newer version: saving puts it into a string.
  assert.equal(detect('give @s stick[custom_name={"text":"x"}]', 'function', s)[0].quoted, true);
  const content = String.raw`["",{"text":"it's \"q\" \n"}]`;
  const inString = layOut(content, { inline: true, quote: { style: 'snbt', lines: false } });
  assert.equal(inString, String.raw`'["",{"text":"it\'s \\"q\\" \\n"}]'`);
  assert.equal(runs(`give @s stick[custom_name=${inString}]`)![0].text, 'it\'s "q" \n');
  assert.equal(layOut('[["",{"text":"a"}],[""]]', { inline: true, quote: { style: 'snbt', lines: true } }), `['["",{"text":"a"}]','[""]']`);
  // JSON files hold them as strings, too.
  const item = JSON.stringify({ pools: [{ rolls: 1, entries: [{ type: 'item', name: 'stone', functions: [{ function: 'set_components', components: { custom_name: '{"text":"x"}', lore: ['"a"', '"b"'] } }, { function: 'set_name', name: { text: 'y' } }] }] }] });
  const found = detect(item, fileKind('/p/data/a/loot_tables/x.json', s)!, s);
  assert.deepEqual(found.map(f => [f.quoted, f.lines, f.runs?.map(r => r.text).join('|')]), [[true, false, 'x'], [true, true, 'a|\n|b'], [false, false, 'y']]);
  assert.equal(layOut('["",{"text":"a"}]', { inline: false, indent: '  ', base: '', eol: '\n', quote: { style: 'json', lines: false } }), JSON.stringify('["",{"text":"a"}]'));
  assert.equal(layOut('[[""],[""]]', { inline: false, indent: '  ', base: '', eol: '\n', quote: { style: 'json', lines: true } }), '[\n  "[\\"\\"]",\n  "[\\"\\"]"\n]');
});

test('the item component editor finds the text component of a field of its item', () => {
  const s = 'give @s chest[custom_name="a",lore=["b","c"],container=[{slot:0,item:{id:"stick",components:{"minecraft:custom_name":"in"}}}]] 1\nsay x';
  const found = detect(s, 'function', schema);
  const at = (path: (string | number)[]) => { const f = componentAt(found, 0, s.indexOf('\n'), path); return f && s.slice(f.start, f.end); };
  assert.equal(at(['minecraft:custom_name']), '"a"');
  // A line of the lore opens the whole lore, as TextER edits its lines together.
  assert.equal(at(['minecraft:lore', 1]), '["b","c"]');
  assert.equal(at(['minecraft:item_name']), undefined);
  // Outside of the item: nothing.
  assert.equal(componentAt(found, s.indexOf('\n'), s.length, ['minecraft:custom_name']), undefined);
});

test('the advancement editor finds the title and the description of the display', () => {
  const source = JSON.stringify({ display: { icon: { id: 'minecraft:grass_block' }, title: '새 발전과제', description: '' }, criteria: { requirement: { trigger: 'minecraft:impossible' } } }, null, 4);
  const kind = fileKind('/pack/data/example/advancement/hello.json', schema);
  assert.ok(kind);
  const found = detect(source, kind, schema);
  const at = (key: string) => { const f = componentAt(found, 0, source.length, ['display', key]); return f && [source.slice(f.start, f.end), !!f.runs]; };
  assert.deepEqual(at('title'), ['"새 발전과제"', true]);
  assert.deepEqual(at('description'), ['""', true]);
});

test('texts of items inside of an item are found from the item component editor', () => {
  const inner = { id: 'minecraft:bowl', components: { 'minecraft:custom_name': 'IN', 'minecraft:lore': ['a', 'b'] } };
  const components = { 'minecraft:custom_name': 'OUT', 'minecraft:use_remainder': inner, 'minecraft:bundle_contents': ['minecraft:apple', inner], 'minecraft:container': [{ slot: 3, item: inner }] };
  const command = `give @s minecraft:bundle[${Object.entries(components).map(([k, v]) => k + '=' + JSON.stringify(v)).join()}]`;
  const file = JSON.stringify({ type: 'minecraft:crafting_shapeless', ingredients: ['minecraft:stick'], result: { id: 'minecraft:bundle', components } });
  for (const [source, found] of [[command, detect(command, 'function', schema)], [file, detect(file, fileKind('/w/data/a/recipe/x.json', schema)!, schema)]] as const) {
    const at = (...path: (string | number)[]) => { const f = componentAt(found, 0, source.length, path); return f && source.slice(f.start, f.end); };
    assert.equal(at('minecraft:custom_name'), '"OUT"');
    for (const place of [['minecraft:use_remainder'], ['minecraft:bundle_contents', 1], ['minecraft:container', 0, 'item']]) {
      assert.equal(at(...place, 'components', 'minecraft:custom_name'), '"IN"');
      assert.equal(at(...place, 'components', 'minecraft:lore', 1), '["a","b"]');
    }
  }
});
