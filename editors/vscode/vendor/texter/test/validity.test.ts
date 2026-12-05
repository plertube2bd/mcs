import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { kindMissing, readContent } from '../src/text/contents.ts';
import { isBlockPos, isId, isNbtPath, isPlayerName, isSelector, problemsOf } from '../src/text/validity.ts';

/**
 * The fixture holds what the game itself said about each component: read by the codecs of
 * 1.20.5 to 26.3 (one version stands for each group that answers alike), 1 for accepted.
 */
const fixture: { versions: string[]; cases: [string, string][] } = JSON.parse(fs.readFileSync('test/fixtures/validity.json', 'utf8'));
const entityTypes = (version: string) => new Set<string>(JSON.parse(fs.readFileSync(`definitions/${version}.json`, 'utf8')).entityTypes);

test('the game and this extension refuse the same components', () => {
  const wrong: string[] = [];
  fixture.versions.forEach((version, i) => {
    const types = entityTypes(version);
    for (const [component, answers] of fixture.cases) {
      const source = component.replace(/ \|$/, '');
      // In a JSON file, a macro is just text; in a function, it is filled in before the game reads it.
      if (source.includes('$(')) continue;
      const content = readContent(source.slice(1, -1))!;
      assert.ok(content, source);
      const refused = kindMissing(content.kind, version) !== undefined || problemsOf(content.kind, content.values, version, types).length > 0;
      if (refused !== (answers[i] === '0')) wrong.push(`${version} ${source}: the game ${answers[i] === '1' ? 'accepts' : 'refuses'} it`);
    }
  });
  assert.deepEqual(wrong, []);
});

test('the parts on their own', () => {
  assert.ok(isId('') && isId('a:') && isId(':b') && isId('a-b.c_d:e/f') && !isId('A') && !isId('a:b:c') && !isId('a/b:c'));
  assert.ok(isPlayerName('') && isPlayerName('!@#$%^&*()') && !isPlayerName('a b') && !isPlayerName('é') && !isPlayerName('abcdefghijklmnopq'));
  assert.ok(isBlockPos('~ ~ ~') && isBlockPos('^1 ^.5 ^-2') && !isBlockPos('~ ^ 0') && !isBlockPos('1 2'));
  assert.ok(isNbtPath('') && isNbtPath('a.b{c:1}[0]') && !isNbtPath('a[0]{c:1}') && !isNbtPath('a..b'));
  // Filled in by a function macro later.
  assert.ok(isSelector('@e[limit=$(n)]', '26.3') && isBlockPos('$(x) 1 2'));
  assert.ok(isSelector('@n', '1.21') && !isSelector('@n', '1.20.6'));
});
