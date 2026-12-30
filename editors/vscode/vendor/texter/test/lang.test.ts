import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The texts of the text component editor (text.*), the calculator (computer.*), the item component
// editor (component.*), the recipe editor (recipe.*), the advancement editor (advancement.*) and package.json (package.*) are in lang/<code>.json, as the language files of
// Minecraft. en_us.json has them all; another language may leave keys out, which then stay English.

const read = (f: string): Record<string, string> => JSON.parse(fs.readFileSync(path.join('lang', f), 'utf8'));
const en = read('en_us.json'), ko = read('ko_kr.json');
const files = fs.readdirSync('lang').filter((f) => f.endsWith('.json'));
const KO = /[가-힣]/;
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));

test('every language file is named as in the game, and says its name and code', () => {
  assert.ok(files.includes('en_us.json') && files.includes('ko_kr.json'));
  for (const f of files) {
    assert.match(f, /^[a-z]{2,3}_[a-z0-9]{2,4}\.json$/, f);
    const l = read(f);
    assert.equal(l['language.code'], f.slice(0, -5), f);
    assert.ok(l['language.name'], f);
  }
});

test('languages have only the keys of English, named as the game names its own, and Korean has all', () => {
  for (const key of Object.keys(en)) assert.match(key, /^(language|package|text|computer|component|recipe|advancement|enchant|predicate|modifier|usage|pack|filter|dialog|loot|tag|create|world|dimension|noise|density|ground|realm|biome|feature|carver|preset|timeline|structure|seed)\.[A-Za-z0-9_./-]+$/, key);
  for (const f of files) assert.deepEqual(Object.keys(read(f)).filter((k) => !(k in en)), [], f);
  assert.deepEqual(Object.keys(ko), Object.keys(en));
});

test('the texts of a key have the same places for values', () => {
  const slots = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
  for (const f of files) {
    const l = read(f);
    assert.deepEqual(Object.keys(l).filter((k) => k in en && slots(en[k]) !== slots(l[k])), [], f);
  }
});

test('the language setting offers every file', () => {
  const setting = JSON.parse(fs.readFileSync('package.json', 'utf8')).contributes.configuration.properties['mcsTexter.language'];
  const codes = files.map((f) => f.slice(0, -5));
  assert.deepEqual([...setting.enum].sort(), ['auto', ...codes].sort());
});

test('English is English, and Korean is mostly Korean', () => {
  assert.deepEqual(Object.keys(en).filter((k) => KO.test(en[k])), []);
  const korean = Object.keys(ko).filter((k) => KO.test(ko[k])).length;
  assert.ok(korean / Object.keys(ko).length > 0.9, `${korean} of ${Object.keys(ko).length}`);
});

/** A whole key of the calculator; `tr('w.t.' + target)` builds one, and is not one. */
const CALCULATOR = /(?<![\w.$])tr\('([a-z]+\.[A-Za-z0-9_.]*[A-Za-z0-9_])'/g;

test('every key the code asks for is there', () => {
  const asked = new Set<string>();
  for (const f of [...walk('src'), ...walk('webview')].filter((f) => f.endsWith('.ts'))) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?<![\w.$])(?:t|tr|L)\('((?:text|component|computer|recipe|advancement|enchant|predicate|modifier|usage|pack|filter|dialog|loot|tag|create|world|dimension|noise|density|ground|realm|biome|feature|carver|preset|timeline|structure|seed)\.[^']+)'/g)) asked.add(m[1]);
    for (const m of text.matchAll(/why: '(component\.[^']+)'/g)) asked.add(m[1]);
    // The calculator's own keys, without their prefix.
    if (f.startsWith('src/computer/')) for (const m of text.matchAll(CALCULATOR)) asked.add('computer.' + m[1]);
  }
  for (const f of walk('media/computer').filter((f) => f.endsWith('.js'))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(CALCULATOR)) asked.add('computer.' + m[1]);
  }
  assert.ok(asked.size > 500, String(asked.size));
  assert.deepEqual([...asked].filter((k) => !(k in en)), []);
  // Those of the editors are all used; the calculator, the descriptions of components and the recipe formats also build keys.
  // The names of the effects and values of enchantments are built from their IDs too.
  const unused = Object.keys(en).filter((k) => /^(text|component|recipe|advancement|enchant|predicate|modifier|usage|pack|filter|dialog|loot|tag|create|world|dimension|noise|density|ground|realm|biome|feature|carver|preset|timeline|structure|seed)\./.test(k) && !/^(component\.(info|category|mob|part)|recipe\.(format|type|slot|field|station)|enchant\.(effect|field)|predicate\.(type|field|category|world)|modifier\.(type|category)|dialog\.(kind|about|role|group|field|action|after_action|then)|loot\.(type|field|about)|tag\.registry|dimension\.(field|attribute|preset|tab|group)|density\.(kind|about|group|slot|field|axis|tiling|height|rarity|metric|mode)|ground\.(about|group|height|route)|realm\.(generator|source|flat)|structure\.(type|processor)|seed\.(layer|at|side)|feature\.(type|modifier|mode))\./.test(k) && !asked.has(k));
  assert.deepEqual(unused, []);
});

test('the texts of package.json are there, and only those', () => {
  const asked = [...new Set([...fs.readFileSync('package.json', 'utf8').matchAll(/"%([^%"]+)%"/g)].map((m) => 'package.' + m[1]))];
  assert.ok(asked.length > 50, String(asked.length));
  // Names such as "Datapack EditER" stay the same in Korean.
  assert.deepEqual(asked.filter((k) => !en[k] || !ko[k]), []);
  assert.deepEqual(Object.keys(en).filter((k) => k.startsWith('package.') && !asked.includes(k)), []);
});
