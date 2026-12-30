// Generates data/pack/versions.json from the summary of misode/mcmeta: the pack formats of each release and snapshot
// since 1.14, newest first, as src/pack/core.ts reads them. Usage: node tools/pack/build-versions.mjs [data.json]
import fs from 'node:fs';

const from = process.argv[2];
const all = from ? JSON.parse(fs.readFileSync(from, 'utf8')) : await (await fetch('https://raw.githubusercontent.com/misode/mcmeta/summary/versions/data.json')).json();
const rows = all.map((v) => JSON.stringify([v.id, [v.data_pack_version, v.data_pack_version_minor ?? 0], [v.resource_pack_version, v.resource_pack_version_minor ?? 0], v.type === 'release' ? 0 : 1]));
fs.mkdirSync('data/pack', { recursive: true });
fs.writeFileSync('data/pack/versions.json', `[\n${rows.join(',\n')}\n]\n`);
console.log(rows.length, 'versions');
