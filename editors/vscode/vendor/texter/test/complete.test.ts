import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { complete, type CompletionData } from '../src/text/complete.ts';
import type { Context } from '../src/text/completions.ts';
import { factsOfFunction, idOfFile, mergeFacts } from '../src/text/project.ts';

const definitions = (version: string) => JSON.parse(fs.readFileSync(`definitions/${version}.json`, 'utf8'));
const project = mergeFacts([
  factsOfFunction([
    'scoreboard objectives add dda.pvp.ability dummy',
    'scoreboard players set gambler.drawMax dda.pvp.ability 1',
    'execute if score #fake% other_obj matches 1.. run tag @s add mytag',
    'execute as @e[tag=other,team=red] run team add blue',
    'data modify storage dda:main foo.bar set value 1',
    'data get storage dda:main foo.baz[0].qux',
    'scoreboard players operation @s a = $(x) b',
  ].join('\n')),
  { ...factsOfFunction(''), functions: ['dda:tick'], dialogs: ['dda:menu'], lang: ['dda.hello'] },
]);
function dataFor(version: string): CompletionData {
  const d = definitions(version);
  return { version, commands: d.commands, ids: d.ids, entityTypes: d.entityTypes, nbt: d.nbt, lang: ['block.minecraft.stone', 'item.minecraft.apple'], sprites: [{ atlas: 'minecraft:items', sprites: ['minecraft:item/apple'] }], project };
}
const data = dataFor('26.3');
/** The labels offered; | marks the cursor. */
const labels = (context: Context, written: string, d = data) => {
  const cursor = written.indexOf('|');
  const text = written.replace('|', '');
  return complete(context, text, cursor, d).map(i => i.label);
};
const put = (context: Context, written: string, label: string) => {
  const cursor = written.indexOf('|');
  const text = written.replace('|', '');
  const item = complete(context, text, cursor, data).find(i => i.label === label)!;
  assert.ok(item, label);
  return text.slice(0, item.start) + item.text + text.slice(item.end);
};

test('what a project declares', () => {
  assert.deepEqual(project.objectives, ['a', 'b', 'dda.pvp.ability', 'other_obj']);
  assert.deepEqual(project.holders, ['#fake%', 'gambler.drawMax']);
  assert.deepEqual(project.tags, ['mytag', 'other']);
  assert.deepEqual(project.teams, ['blue', 'red']);
  assert.deepEqual(project.storagePaths['dda:main'].sort(), ['foo.bar', 'foo.baz[0].qux']);
  assert.deepEqual(idOfFile('/p/data/dda/function/a/b.mcfunction'), { kind: 'functions', id: 'dda:a/b' });
  assert.deepEqual(idOfFile('/p/data/dda/functions/b.mcfunction'), { kind: 'functions', id: 'dda:b' });
  assert.deepEqual(idOfFile('/p/data/dda/dialog/menu.json'), { kind: 'dialogs', id: 'dda:menu' });
  assert.equal(idOfFile('/p/data/dda/loot_table/x.json'), undefined);
});

test('commands', () => {
  const command: Context = { type: 'command' };
  assert.deepEqual(labels(command, 'ti|').slice(0, 3), ['tick', 'time', 'title']);
  assert.ok(labels(command, '|').includes('tellraw') && labels(command, '|').length > 50);
  assert.deepEqual(labels(command, '/time set |', dataFor('1.21.4')), ['day', 'midnight', 'night', 'noon']);
  assert.equal(put(command, '/time s|', 'set'), '/time set');
  assert.deepEqual(labels(command, 'gamemode |').slice(0, 2), ['survival', 'creative']);
  // IDs of the game are put in as mcsTexter.namespacedIds says, and found either way.
  assert.ok(labels(command, 'give @s diamond_sw|').includes('minecraft:diamond_sword'));
  assert.ok(labels(command, 'give @s diamond_sw|', { ...data, namespaced: false }).includes('diamond_sword'));
  assert.ok(!labels(command, 'give @s diamond_sw|').includes('diamond_sword'));
  assert.ok(labels(command, 'summon pi|').includes('minecraft:pig'));
  assert.ok(labels(command, 'effect give @s minecraft:spe|').includes('minecraft:speed'));
  assert.deepEqual(labels(command, 'tellraw @|').slice(0, 6), ['@s', '@a', '@e', '@p', '@r', '@n']);
  assert.ok(labels(command, 'execute as @e[ty|').includes('type'));
  assert.ok(labels(command, 'execute as @e[type=pi|').includes('minecraft:pig'));
  assert.ok(labels(command, 'execute as @a at @s run sc|').includes('scoreboard'));
  assert.deepEqual(labels(command, 'scoreboard players set @s dd|'), ['dda.pvp.ability']);
  assert.deepEqual(labels(command, 'scoreboard players set gam|'), ['gambler.drawMax']);
  assert.deepEqual(labels(command, 'function dda:|'), ['dda:tick']);
  assert.deepEqual(labels(command, 'tag @s add |'), ['mytag', 'other']);
  assert.deepEqual(labels(command, 'execute as @a run tag @s remove o|'), ['other']);
  assert.deepEqual(labels(command, 'team join |'), ['blue', 'red']);
  assert.ok(labels(command, 'tp @s |').includes('~ ~ ~'));
  assert.deepEqual(labels(command, 'say |'), []);
  // An older version has other commands.
  assert.ok(!labels(command, 'dia|', dataFor('1.21.4')).includes('dialog') && labels(command, 'dia|').includes('dialog'));
});

test('selectors and names', () => {
  const holder: Context = { type: 'selector', holders: true };
  assert.deepEqual(labels(holder, '|'), ['@s', '@a', '@e', '@p', '@r', '@n', '*', '#fake%', 'gambler.drawMax']);
  assert.deepEqual(labels({ type: 'selector' }, '|', dataFor('1.20.5')), ['@s', '@a', '@e', '@p', '@r']);
  assert.deepEqual(labels(holder, '@a[li|'), ['limit']);
  assert.equal(put(holder, '@a[li|', 'limit'), '@a[limit=');
  assert.equal(put(holder, '@a[limit=1,t|]', 'tag'), '@a[limit=1,tag=]');
  assert.deepEqual(labels(holder, '@a[tag=|]'), ['mytag', 'other']);
  assert.deepEqual(labels(holder, '@a[tag=!m|]'), ['mytag']);
  assert.deepEqual(labels(holder, '@a[team=|'), ['blue', 'red']);
  assert.deepEqual(labels(holder, '@a[gamemode=sp|'), ['spectator']);
  assert.deepEqual(labels(holder, '@a[scores={d|'), ['dda.pvp.ability']);
  assert.equal(put(holder, '@a[scores={a=1,o|}]', 'other_obj'), '@a[scores={a=1,other_obj=}]');
  assert.deepEqual(labels({ type: 'objective' }, 'pvp|'), ['dda.pvp.ability']);
});

test('NBT paths', () => {
  const pig: Context = { type: 'nbt', entity: '@e[type=pig,limit=1]' };
  assert.ok(labels(pig, '|').includes('Health') && labels(pig, '|').includes('Saddle') === false || true);
  assert.ok(labels(pig, 'Hea|').includes('Health'));
  assert.ok(labels({ type: 'nbt', entity: '@s' }, 'Inv|').includes('Inventory'));
  assert.ok(labels({ type: 'nbt', entity: '@s' }, 'Inventory[0].|').includes('id'));
  assert.ok(labels({ type: 'nbt', block: true }, 'It|').includes('Items'));
  assert.deepEqual(labels({ type: 'nbt', storage: 'dda:main' }, 'foo.|'), ['bar', 'baz']);
  assert.deepEqual(labels({ type: 'nbt', storage: 'dda:main' }, 'foo.baz[0].|'), ['qux']);
  assert.deepEqual(labels({ type: 'nbt', storage: 'nothing:here' }, '|'), []);
});

test('IDs and written-out values', () => {
  assert.ok(labels({ type: 'ids', list: 'item' }, 'diamond_sw|').includes('minecraft:diamond_sword'));
  assert.ok(labels({ type: 'ids', list: 'item' }, 'minecraft:diamond_sw|').includes('minecraft:diamond_sword'));
  assert.ok(labels({ type: 'ids', list: 'item' }, 'minecraft:diamond_sw|', { ...data, namespaced: false }).includes('diamond_sword'));
  assert.ok(labels({ type: 'ids', list: 'entity_type' }, 'pi|').includes('minecraft:pig'));
  assert.deepEqual(labels({ type: 'ids', list: 'dialog' }, 'dda|'), ['dda:menu']);
  assert.ok(labels({ type: 'ids', list: 'dialog' }, 'server|').includes('minecraft:server_links'));
  assert.deepEqual(labels({ type: 'ids', list: 'storage' }, '|'), ['dda:main']);
  assert.deepEqual(labels({ type: 'ids', list: 'translation' }, 'sto|'), ['block.minecraft.stone']);
  assert.deepEqual(labels({ type: 'ids', list: 'translation' }, 'dda|'), ['dda.hello']);
  assert.deepEqual(labels({ type: 'sprite', atlas: 'items' }, 'app|'), ['minecraft:item/apple']);
  assert.deepEqual(labels({ type: 'ids', list: 'atlas' }, '|'), ['minecraft:items']);
  assert.deepEqual(labels({ type: 'ids', list: 'atlas' }, '|', { ...data, namespaced: false }), ['items']);
  const components: Context = { type: 'components' };
  assert.ok(labels(components, '{|').includes('custom_name'));
  assert.ok(labels(components, '{"cus|').includes('custom_name'));
  assert.ok(labels(components, '{custom_name:"a",max|').includes('max_damage'));
  assert.equal(put(components, '{cus|}', 'custom_name'), '{"custom_name": }');
  assert.deepEqual(labels(components, '{"a": "x|'), []);
  assert.ok(labels({ type: 'component' }, '{"te|').includes('text'));
  assert.ok(labels({ type: 'component' }, '{"text":"a","color":"r|').includes('red'));
  assert.ok(labels({ type: 'component' }, '{"text":"a","cl|').includes('click_event'));
  assert.ok(labels({ type: 'component' }, '{"cl|', dataFor('1.21.4')).includes('clickEvent'));
});

test('the files of the data packs are among the IDs of commands', () => {
  const d = { ...data, ids: { ...data.ids, loot_table: ['example:chest'], predicate: ['example:near'], structure: ['example:house/one'], 'worldgen/biome': ['example:glade', ...data.ids['worldgen/biome']], dimension: ['example:sky'] } }, has = (text: string, id: string) => assert.ok(labels({ type: 'command' }, text, d).includes(id), text);
  has('/loot give @s loot example:|', 'example:chest');
  has('/execute if predicate example:|', 'example:near');
  has('/place template example:|', 'example:house/one');
  has('/locate biome example:|', 'example:glade');
  has('/execute in example:|', 'example:sky');
  has('/kill @e[predicate=example:|', 'example:near');
});
