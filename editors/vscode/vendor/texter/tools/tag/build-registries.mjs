// Generates data/tag/registries.json from the registries of misode/mcmeta: those that can have tags and that the data of
// the item and the enchantment editor has not, with the tags of the game, in the form of data/item/registries.json.
//   node tools/tag/build-registries.mjs [--mcmeta <dir>]
// Without arguments the files of tools/item/build-data.mjs are used (.cache/item/mcmeta).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const i = process.argv.indexOf('--mcmeta');
const metaDir = i < 0 ? path.join(root, '.cache', 'item', 'mcmeta') : process.argv[i + 1];
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const item = read(path.join(root, 'data', 'item', 'registries.json')), have = new Set([...Object.keys(item.reg), ...Object.keys(read(path.join(root, 'data', 'enchantment', 'registries.json')).reg)]);
/** Lists of mcmeta that are no registries: files of resource packs, commands, and what the game only names. */
const NONE = /^(atlas|block_definition|context_key_set|data_pack|datapack|dispense_behavior|equipment|experiment\/.*|font|item_definition|lang|model|post_effect|resourcepack|sound|sprite|texture|trial_spawner|tag\/experiment.*)$/;

const metas = item.versions.map((v) => read(path.join(metaDir, v.tag, 'registries.json')));
const ranges = (idx) => {
  const out = [];
  for (let a = 0; a < idx.length; a++) {
    let b = a;
    while (b + 1 < idx.length && idx[b + 1] === idx[b] + 1) b++;
    out.push(idx[a] === idx[b] ? `${idx[a]}` : `${idx[a]}-${idx[b]}`);
    a = b;
  }
  return out.join(',');
};
const reg = {};
for (const name of [...new Set(metas.flatMap((m) => Object.keys(m)))].sort()) {
  if (have.has(name) || NONE.test(name)) continue;
  const where = new Map(), has = [];
  metas.forEach((m, n) => {
    if (!Array.isArray(m[name])) return;
    has.push(n);
    for (const e of m[name]) (where.get(e) ?? where.set(e, []).get(e)).push(n);
  });
  if (!where.size) continue;
  const groups = {};
  for (const [e, idx] of where) (groups[ranges(idx)] ??= []).push(e);
  reg[name] = { v: ranges(has), g: Object.fromEntries(Object.entries(groups).map(([k, es]) => [k, es.sort().join(' ')])) };
}
fs.mkdirSync(path.join(root, 'data', 'tag'), { recursive: true });
const s = JSON.stringify({ reg });
fs.writeFileSync(path.join(root, 'data', 'tag', 'registries.json'), s);
console.log('registries.json', (s.length / 1024).toFixed(0) + ' KiB', Object.keys(reg).length, Object.keys(reg).join(' '));
