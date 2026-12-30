import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { idOfFile, packIds, packRootOf, scanAdvancements, versionInfo } from '../../src/advancement/ext/pack.ts';
import { registriesFor } from '../../src/advancement/ext/registries.ts';

const root = path.resolve('test', 'advancement', 'pack');

test('scans the sample pack', async () => {
  const scan = await scanAdvancements(root, '    ');
  const ids = scan.nodes.map(n => n.id).sort();
  assert.deepEqual(ids, ['example:hidden/first_join', 'example:story/diamonds', 'example:story/dragon', 'example:story/eat', 'example:story/get_wood', 'example:story/root']);
  assert.ok(scan.nodes.every(n => n.json));
  assert.equal(idOfFile(root, path.join(root, 'data', 'example', 'advancement', 'a', 'b.json')), 'example:a/b');
  assert.equal(idOfFile(root, path.join(root, 'data', 'example', 'function', 'b.json')), undefined);
  assert.equal(packRootOf(path.join(root, 'data', 'example', 'advancement', 'story', 'root.json')), root);
  assert.deepEqual((await packIds(root)).function, ['example:reward/dragon', 'example:welcome']);
  assert.equal(versionInfo(root).version, '26.3');
});

test('registries by version', () => {
  const r = registriesFor(path.resolve('.'), '26.3');
  assert.ok(r.item.includes('minecraft:diamond'));
  assert.ok(r.dimension.includes('minecraft:the_nether'));
  assert.ok(r['tag/item'].some(x => x.startsWith('#minecraft:')));
});
