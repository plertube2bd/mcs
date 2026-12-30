import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { outside, packAtlases, type PackSources, type PackTexture, type SpriteFile } from '../src/text/packSprites.ts';

const game: SpriteFile = JSON.parse(fs.readFileSync('definitions/sprites/26.4.json', 'utf8'));
const textures = (...ids: string[]): PackTexture[] => ids.map(id => { const [namespace, path] = id.split(':'); return { namespace, path, file: `/p/${namespace}/${path}` }; });
const run = (files: PackTexture[], sources: Record<string, unknown[]> = {}) => packAtlases(game, files, new Map(Object.entries(sources)) as PackSources);
const names = (atlases: ReturnType<typeof run>) => Object.fromEntries([...atlases].filter(([, a]) => a.sprites.size).map(([n, a]) => [n, [...a.sprites.keys()]]));

test('the folders of the game are read in every namespace', () => {
  const atlases = run(textures('forge:item/ore/iron', 'forge:block/ore', 'forge:gui/sprites/icon', 'forge:gui/title/x', 'minecraft:item/apple'));
  assert.deepEqual(names(atlases), { blocks: ['forge:block/ore'], gui: ['forge:icon'], items: ['forge:item/ore/iron', 'minecraft:item/apple'] });
  assert.deepEqual(atlases.get('items')!.sprites.get('forge:item/ore/iron'), { file: '/p/forge/item/ore/iron' });
});

test('what a pack writes in its atlases', () => {
  const atlases = run(textures('forge:font/a', 'forge:font/b', 'forge:misc/c', 'forge:item/x'), {
    items: [
      { type: 'minecraft:directory', source: 'font', prefix: 'f/' },
      { type: 'single', resource: 'forge:misc/c', sprite: 'forge:c' }, { type: 'single', resource: 'forge:none' }, { type: 'single', resource: 'block/stone' },
      { type: 'unstitch', resource: 'forge:misc/c', regions: [{ sprite: 'forge:part', x: 0 }, null] },
      { type: 'paletted_permutations', textures: ['forge:trim'], permutations: { red: 'x', blue: 'y' } },
      { type: 'filter', pattern: { namespace: 'forge', path: 'item/.*' } }, { type: 'filter', pattern: { path: 'item/app.*' } }, { type: 'filter', pattern: { path: '(' } },
      { type: 'other' }, null, 5,
    ],
    mine: [{ type: 'directory', source: 'font', prefix: '' }],
  });
  const items = atlases.get('items')!;
  assert.deepEqual([...items.sprites.keys()], ['forge:f/a', 'forge:f/b', 'forge:c', 'minecraft:block/stone', 'forge:part', 'forge:trim_red', 'forge:trim_blue']);
  assert.deepEqual(items.sprites.get('minecraft:block/stone'), { jar: 'assets/minecraft/textures/block/stone.png' });
  assert.deepEqual(['minecraft:item/apple', 'minecraft:item/arrow'].map(s => items.removed(s)), [true, false]);
  // The game reads only its own atlases.
  assert.equal(atlases.has('mine'), false);
});

test('folders of a pack need an atlas', () => {
  const files = textures('forge:resource/ore/iron', 'forge:item/x', 'other:misc/a');
  assert.deepEqual(outside(files, run(files)), { forge: 1, other: 1 });
  // As written by hand, also with everything in one.
  for (const source of ['resource', 'resource/', '/resource', 'minecraft:resource']) {
    const atlases = run(files, { items: [{ type: 'directory', source, prefix: 'resource/' }] });
    assert.deepEqual(names(atlases).items, ['forge:item/x', 'forge:resource/ore/iron'], source);
    assert.deepEqual(outside(files, atlases), { other: 1 });
  }
  assert.deepEqual(outside(files, run(files, { blocks: [{ type: 'directory', source: '', prefix: '' }] })), {});
});
