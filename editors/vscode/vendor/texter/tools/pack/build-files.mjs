// Generates data/pack/files.json: the lists of files of the game that FiltER offers and the other data has not, by the
// versions of data/item/registries.json and in its form, from the registries of misode/mcmeta (kept in .cache).
// Usage: node tools/pack/build-files.mjs
import fs from 'node:fs';
import path from 'node:path';

const LISTS = ['block_definition', 'lang', 'sound', 'villager_trade'];
const { versions } = JSON.parse(fs.readFileSync('data/item/registries.json', 'utf8'));
const metas = await Promise.all(versions.map(async ({ tag }) => {
  const file = path.join('.cache', 'item', 'mcmeta', tag, 'registries.json');
  if (!fs.existsSync(file)) {
    const r = await fetch(`https://raw.githubusercontent.com/misode/mcmeta/${tag}-summary/registries/data.min.json`);
    if (!r.ok) throw new Error(`${r.status} ${tag}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}));
/** Indexes of versions as 0-3,5. */
const ranges = (at) => {
  const out = [];
  for (const i of at) { const l = out.at(-1); if (l && l[1] === i - 1) l[1] = i; else out.push([i, i]); }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(',');
};
const reg = {};
for (const list of LISTS) {
  const has = [], where = new Map();
  metas.forEach((m, i) => { if (m[list]?.length) { has.push(i); for (const id of m[list]) where.set(id, [...(where.get(id) ?? []), i]); } });
  const groups = {};
  for (const [id, at] of where) (groups[ranges(at)] ??= []).push(id);
  reg[list] = { v: ranges(has), g: Object.fromEntries(Object.entries(groups).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, ids]) => [k, ids.sort().join(' ')])) };
}
const text = JSON.stringify({ reg });
fs.mkdirSync('data/pack', { recursive: true });
fs.writeFileSync('data/pack/files.json', text);
console.log((text.length / 1024).toFixed(0) + ' KiB', LISTS.map((l) => `${l} ${reg[l].v}`).join(' | '));
