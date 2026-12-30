import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fill, formatOf, formatText, isVersions, type Kind, matching, readSummary, type Version } from '../src/pack/core.ts';
import { bundledIds, FILES, filesOf, foldersOf, hasFilter, hidden, rangeOf, readRule, rule, rulesOf, versionFor, withRules } from '../src/pack/filter.ts';
import { FORMATS, packVersion } from '../src/text/versions.ts';

const versions: Version[] = JSON.parse(fs.readFileSync('data/pack/versions.json', 'utf8'));
const of = (id: string, kind: Kind = 'data') => formatOf(versions.find((v) => v[0] === id)!, kind);
const pack = (id: string, kind: Kind, text = '') => JSON.parse(fill(text, kind, of(id, kind))!).pack;

test('the versions have releases and snapshots, with the formats the extension knows', () => {
  assert.ok(isVersions(versions));
  for (const [id, format] of Object.entries(FORMATS)) assert.equal(of(id)[0], format, id);
  assert.ok(versions.filter((v) => v[3]).length > 300);
  assert.equal(formatText(of('26.3', 'resource')), '97.1');
});

test('an empty file gets the formats and an empty description', () => {
  assert.equal(fill('', 'data', of('1.21.8')), '{\n  "pack": {\n    "pack_format": 81,\n    "description": ""\n  }\n}\n');
  // Since 25w31a the game asks for min_format and max_format too.
  assert.deepEqual(pack('25w31a', 'data'), { pack_format: 82, min_format: 82, max_format: 82, description: '' });
  assert.deepEqual(pack('26.3', 'resource'), { pack_format: 97, min_format: [97, 1], max_format: 97, description: '' });
  assert.deepEqual(pack('1.21.8', 'resource'), { pack_format: 64, description: '' });
  for (const [id] of Object.entries(FORMATS)) assert.equal(FORMATS[packVersion(JSON.parse(fill('{}', 'data', of(id))!))!], FORMATS[id], id);
});

test('what is there stays, but for the formats of another version', () => {
  const text = '{\r\n  "pack": {\r\n    "description": {"text": "Mine"},\r\n    "supported_formats": [48, 81],\r\n    "pack_format": 48\r\n  },\r\n  "filter": {"block": []}\r\n}\r\n';
  const next = fill(text, 'data', of('26.4'), 2, '\r\n')!;
  assert.deepEqual(JSON.parse(next), { pack: { pack_format: 129, min_format: 129, max_format: 129, description: { text: 'Mine' } }, filter: { block: [] } });
  assert.ok(!/[^\r]\n/.test(next));
  assert.deepEqual(JSON.parse(fill(next, 'data', of('1.21.1'))!).pack, { pack_format: 48, description: { text: 'Mine' } });
  assert.deepEqual(JSON.parse(fill('{"filter": {}}', 'data', of('1.21.1'))!), { pack: { pack_format: 48, description: '' }, filter: {} });
  for (const bad of ['{', '[]', '"x"', '{"pack": {"pack_format": }}']) assert.equal(fill(bad, 'data', [1, 0]), undefined, bad);
});

test('the version typed is offered first', () => {
  const ids = (q: string) => matching(versions, q).map((v) => v[0]);
  assert.equal(ids('26.4')[0], '26.4');
  assert.ok(ids('26.4').includes('26.4.1') && ids('26.4').includes('26.4-snapshot-3'));
  assert.deepEqual(ids(' 25W31A '), ['25w31a']);
  assert.deepEqual(ids('99.9'), []);
  assert.equal(ids('').length, versions.length);
});

test('only a summary of versions is read', () => {
  assert.deepEqual(readSummary([{ id: 'x', type: 'snapshot', data_pack_version: 5, resource_pack_version: 6, resource_pack_version_minor: 1 }]), [['x', [5, 0], [6, 1], 1]]);
  for (const bad of [null, {}, [], [{}], [{ id: 'x', data_pack_version: '5', resource_pack_version: 6 }]]) assert.equal(readSummary(bad), undefined);
});

test('the version and the folders of a filter are those the pack is for', () => {
  const at = (p: object) => rangeOf({ pack: p })!;
  assert.deepEqual(at({ pack_format: 48 }), [48, 48]);
  assert.deepEqual(at({ pack_format: 48, supported_formats: [41, 81] }), [41, 81]);
  assert.deepEqual(at({ pack_format: 48, supported_formats: { min_inclusive: 41, max_inclusive: 81 } }), [41, 81]);
  assert.deepEqual(at({ min_format: [97, 1], max_format: 104 }), [97, 104]);
  for (const none of [undefined, {}, { pack: {} }, { pack: 1 }]) assert.equal(rangeOf(none), undefined);
  assert.equal(versionFor(versions, 'data', [129, 129])![0], '26.4.1');
  assert.equal(versionFor(versions, 'data', [41, 9999])![0], versions.find((v) => !v[3])![0]);
  assert.equal(versionFor(versions, 'data', [82, 82])![0], '25w31a');
  const recipe = FILES.data[0], texture = FILES.resource[0];
  assert.deepEqual(rule(recipe, 'data', [129, 129], ''), { namespace: '^minecraft$', path: '^recipe/' });
  assert.equal(rule(recipe, 'data', [41, 41], 'stick').path, '^recipes/stick\\.json$');
  const both = new RegExp(rule(recipe, 'data', [41, 129], 'stick').path!);
  assert.ok(both.test('recipe/stick.json') && both.test('recipes/stick.json') && !both.test('recipe/stick_2.json'));
  // Tags were renamed two snapshots before the others.
  const tag = FILES.data.find((f) => f.list === 'tag/item')!;
  assert.deepEqual([rule(tag, 'data', [42, 42], '').path, rule(tag, 'data', [43, 43], '').path, rule(recipe, 'data', [44, 44], '').path], ['^tags/items/', '^tags/item/', '^recipes/']);
  assert.ok(!filesOf('data', [94, 94]).some((f) => f.list === 'villager_trade') && filesOf('data', [94, 95]).length === FILES.data.length);
  assert.equal(rule(FILES.data[1], 'data', [129, 129], 'story/').path, '^advancement/story/');
  assert.equal(rule(texture, 'resource', [34, 104], 'block/stone').path, '^textures/block/stone\\.png$');
  assert.ok(!hasFilter('data', [9, 9]) && hasFilter('data', [10, 10]) && hasFilter('resource', [9, 9]));
  assert.deepEqual(foldersOf(['a', 'b/c', 'b/d/e', 'f/g']), [['b/', 2], ['f/', 1]]);
});

test('a rule is read as it is written, and others are left as they are', () => {
  for (const kind of ['data', 'resource'] as const) for (const range of [[41, 41], [41, 129], [129, 129]] as [number, number][]) for (const f of FILES[kind]) for (const chosen of ['', 'a/', 'a/b_c-d.e', 'x']) {
    const read = readRule(rule(f, kind, range, chosen), kind);
    assert.deepEqual([read?.files, read?.chosen], [f, chosen], JSON.stringify(rule(f, kind, range, chosen)));
  }
  const namespace = '^minecraft$';
  for (const other of [{ namespace, path: '^recipe/a.*' }, { namespace, path: 'recipe/' }, { path: '^recipe/' }, { namespace: '^my$', path: '^recipe/' }, { namespace, path: '^recipe/a' }, { namespace, path: '^recipe/', more: 1 }, 'x', null]) assert.equal(readRule(other, 'data'), undefined, JSON.stringify(other));
});

test('the rules of a pack are changed beside what else it has', () => {
  const pack = { pack: { pack_format: 129 } }, a = { path: '^a' };
  assert.deepEqual(rulesOf(withRules(pack, [a])), [a]);
  assert.deepEqual(withRules(withRules(pack, [a]), []), pack);
  assert.deepEqual(withRules({ filter: { block: [a], more: 1 } }, []), { filter: { more: 1 } });
  for (const none of [undefined, {}, { filter: 1 }, { filter: { block: {} } }]) assert.deepEqual(rulesOf(none), []);
});

test('what rules hide is counted in the newest version of the pack', () => {
  const recipe = FILES.data[0], ids = ['stick', 'stick_2', 'a/b'];
  const by = (...rules: unknown[]) => hidden(ids, recipe, 'data', [41, 129], rules);
  assert.deepEqual(by(rule(recipe, 'data', [41, 129], 'stick')), ['stick']);
  assert.deepEqual(by(rule(recipe, 'data', [41, 129], 'a/'), { path: 'stick' }), ids);
  assert.deepEqual(by({ namespace: '^other$' }, { path: '(' }, { path: '^recipes/' }, 3), []);
});

test('the lists of the extension are those of the version', () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(`data/${f}/registries.json`, 'utf8'));
  const data = { versions: read('item').versions, reg: { ...read('enchantment').reg, ...read('item').reg, ...JSON.parse(fs.readFileSync('data/pack/files.json', 'utf8')).reg } };
  const ids = (id: string, list: string) => bundledIds(data, versions.find((v) => v[0] === id)!, list);
  assert.deepEqual([ids('26.4', 'recipe')!.length, ids('26.4.1', 'recipe')!.length, ids('1.20.6', 'recipe')!.length, ids('26.4', 'tag/entity_type')!.length], [2107, 2107, 1175, 53]);
  assert.deepEqual(ids('26.4-snapshot-1', 'advancement'), ids('26.4', 'advancement'));
  // Every kind of files there is in the newest release.
  for (const f of Object.values(FILES).flat()) assert.ok(ids('26.4.1', f.list)?.length, f.list);
  assert.deepEqual([ids('26.4', 'villager_trade')!.length, ids('26.4', 'sound')!.length], [393, 5231]);
  for (const x of [ids('1.20.4', 'recipe'), ids('1.21.11', 'villager_trade'), ids('1.20.6', 'item_definition'), ids('1.20.6', 'sound')]) assert.equal(x, undefined);
});
