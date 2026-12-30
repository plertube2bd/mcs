// Generates the data of the world generation editors (WorldER):
//   data/world/schema.json      the definitions of SpyglassMC/vanilla-mcdoc, in the form of data/item/schema.json
//   data/world/dimensions.json  the dimension types of the game of each version, as presets, from misode/mcmeta
//   data/world/noises.json      its noises, in the same form
//   data/world/densities.json   its density functions, in the same form
//   data/world/settings.json    its noise settings, in the same form
//   data/world/rules.json       its material rules and (condition/…) conditions, in the same form
//   data/world/biomes.json      its biomes, in the same form; what several have is once in `parts`, and "@n" is one of them
//   data/world/warmths.json     how warm they are
//   data/world/plants.json      what grows in them: placed features, features and block state providers
//   data/world/features.json    its features, placed features and block state providers, in the form of biomes.json
//   data/world/structures.json  its structures, structure sets, template pools and processor lists, in the form of biomes.json
//   data/world/timelines.json   its timelines, and with a # the tags of them, in the same form as noises.json
//   data/world/carvers.json     its carvers, in the same form as noises.json
//   data/world/realms.json      its dimensions, those of its world types and its flat worlds, in the same form
//   data/world/presets.json    its world types and (flat/…) presets of flat worlds, in the same form
//   data/world/tags.json        the tags of its biomes
//   data/world/climates.json    where its biomes are by climate, from the reports of its data generator in Ersatz77/mcdata
//   node tools/world/build-schema.mjs [--mcdoc <checkout>] [--data <dir>]
// Without arguments the checkout of tools/item/build-data.mjs is used, and the data packs of the game are downloaded to
// .cache/world/<tag>.tgz.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { collect } from '../item/collect.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), out = path.join(root, 'data', 'world');
const arg = (n, or) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? or : process.argv[i + 1]; };
const mcdocDir = arg('mcdoc', path.join(root, '.cache', 'item', 'vanilla-mcdoc')), dir = arg('data', path.join(root, '.cache', 'world'));
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(dir, { recursive: true });
const write = (name, value, about) => {
  const s = JSON.stringify(value);
  fs.writeFileSync(path.join(out, name), s);
  console.log(name, (s.length / 1024).toFixed(0) + ' KiB', about);
};

const { defs, disp, missing } = collect(mcdocDir, ['dimension', 'timeline', 'world_clock', 'worldgen/world_preset', 'worldgen/flat_level_generator_preset', 'worldgen/block_state_provider', 'dimension_type', 'worldgen/noise', 'worldgen/density_function', 'worldgen/noise_settings', 'worldgen/material_rule', 'worldgen/material_condition', 'worldgen/biome', 'worldgen/configured_feature', 'worldgen/feature', 'worldgen/placed_feature', 'worldgen/structure', 'worldgen/structure_set', 'worldgen/template_pool', 'worldgen/processor_list', 'worldgen/configured_carver', 'worldgen/carver']);
// There a list counts as something around its entries, and here it does not: the modifier of a track, from within one of its keyframes.
for (const all of [defs, disp]) for (const k of Object.keys(all)) all[k] = JSON.parse(JSON.stringify(all[k]).replaceAll('"%parent","%parent","modifier"', '"%parent","modifier"'));
const commit = execFileSync('git', ['-C', mcdocDir, 'rev-parse', 'HEAD']).toString().trim();
write('schema.json', { commit, defs, disp }, `defs ${Object.keys(defs).length} unresolved: ${missing.join(' ') || 'none'}`);

/** The JSON files of the data pack of the game in a version, by their paths below data/minecraft. */
async function dataOf(tag) {
  const f = path.join(dir, tag + '.tgz');
  if (!fs.existsSync(f)) {
    const r = await fetch(`https://codeload.github.com/misode/mcmeta/tar.gz/refs/tags/${tag}-data-json`);
    if (!r.ok) throw new Error(`${tag}: ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
  const b = gunzipSync(fs.readFileSync(f)), files = new Map(), text = (at, n) => b.toString('utf8', at, at + n).replace(/\0.*$/s, '');
  for (let at = 0; at + 512 <= b.length && b[at];) {
    const size = parseInt(text(at + 124, 12), 8) || 0, prefix = text(at + 345, 155), name = (prefix ? prefix + '/' : '') + text(at, 100);
    const m = /\/data\/minecraft\/(.+)\.json$/.exec(name);
    if (m && b[at + 156] !== 120 && b[at + 156] !== 103) files.set(m[1], b.toString('utf8', at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
const { versions } = JSON.parse(fs.readFileSync(path.join(root, 'data', 'item', 'registries.json'), 'utf8'));
/** Each with the versions it is from; one that is as in the version before is not repeated. `null`: gone from then on. */
const dimensions = Object.fromEntries(['overworld', 'overworld_caves', 'the_nether', 'the_end'].map((n) => [n, []])), noises = {}, densities = {}, settings = {}, rules = {}, biomes = {}, realms = {}, worldTypes = {}, tags = {}, timelines = {};
const put = (all, name, s, json) => { const list = (all[name] ??= []); if (JSON.stringify(list.at(-1)?.json ?? null) !== JSON.stringify(json)) list.push({ s, json }); };
const packs = await Promise.all(versions.map((v) => dataOf(v.tag)));
versions.forEach((v, i) => {
  const files = packs[i], get = (p) => (files.has(p) ? JSON.parse(files.get(p)) : null);
  for (const name of Object.keys(dimensions)) put(dimensions, name, v.id, get('dimension_type/' + name));
  for (const [all, folder, prefix = ''] of [[biomes, 'worldgen/biome/'], [noises, 'worldgen/noise/'], [densities, 'worldgen/density_function/'], [settings, 'worldgen/noise_settings/'], [rules, 'worldgen/material_rule/'], [rules, 'worldgen/material_condition/', 'condition/'], [timelines, 'timeline/'], [timelines, 'tags/timeline/', '#']]) {
    const here = [...files.keys()].filter((p) => p.startsWith(folder)).map((p) => prefix + p.slice(folder.length));
    for (const name of new Set([...Object.keys(all).filter((n) => (all !== rules && all !== timelines) || /^(condition\/|#)/.test(n) === !!prefix), ...here])) put(all, name, v.id, get(folder + name.slice(prefix.length)));
  }
  // As dimensions: what the world types have in place of the overworld, and the presets of flat worlds.
  const world = (name, id) => get('worldgen/world_preset/' + name)?.dimensions['minecraft:' + id] ?? null;
  for (const id of ['overworld', 'the_nether', 'the_end']) put(realms, id, v.id, world('normal', id));
  for (const name of ['amplified', 'large_biomes', 'single_biome_surface', 'debug_all_block_states']) put(realms, name, v.id, world(name, 'overworld'));
  for (const p of [...files.keys()].filter((x) => x.startsWith('worldgen/flat_level_generator_preset/')).sort()) put(realms, 'flat/' + p.split('/').pop(), v.id, { type: 'minecraft:overworld', generator: { type: 'minecraft:flat', settings: get(p).settings } });
  for (const [folder, before] of [['worldgen/world_preset/', ''], ['worldgen/flat_level_generator_preset/', 'flat/']]) {
    const here = [...files.keys()].filter((p) => p.startsWith(folder)).sort().map((p) => before + p.slice(folder.length));
    for (const name of new Set([...Object.keys(worldTypes).filter((n) => n.startsWith('flat/') === !!before), ...here])) put(worldTypes, name, v.id, get(folder + name.slice(before.length)));
  }
  for (const p of [...files.keys()].filter((x) => x.startsWith('tags/worldgen/biome/')).sort()) put(tags, p.slice(20), v.id, { values: get(p).values });
});
write('dimensions.json', dimensions, Object.entries(dimensions).map(([n, l]) => `${n} ${l.length}`).join(', '));
write('realms.json', realms, `${Object.keys(realms).length} dimensions`);
write('presets.json', worldTypes, `${Object.keys(worldTypes).length} presets`);
write('timelines.json', timelines, `${Object.keys(timelines).length} timelines and tags of them`);
write('tags.json', tags, `${Object.keys(tags).length} tags of biomes`);

// Where the biomes are: some thousands of ranges, of which only few differ. A row is a letter for the biome and for its range of each parameter; a
// later version tells what is other than in the one before, as [from, how many go, what comes].
const PARAMETERS = ['temperature', 'humidity', 'continentalness', 'erosion', 'weirdness', 'depth'], climates = { biomes: [], ranges: PARAMETERS.map(() => []), lists: { overworld: [], nether: [] } };
const letter = (list, x) => { const text = JSON.stringify(x); let i = list.findIndex((y) => JSON.stringify(y) === text); if (i < 0) i = list.push(x) - 1; return String.fromCharCode(48 + i + (48 + i >= 92 ? 1 : 0)); };
const reports = await Promise.all(versions.flatMap((v) => Object.keys(climates.lists).map(async (list) => {
  const f = path.join(dir, `${v.tag}-${list}.json`);
  if (!fs.existsSync(f)) { const r = await fetch(`https://raw.githubusercontent.com/Ersatz77/mcdata/refs/tags/${v.tag}/generated/reports/biome_parameters/minecraft/${list}.json`); if (!r.ok) throw new Error(`${v.tag} ${list}: ${r.status}`); fs.writeFileSync(f, await r.text()); }
  return { v, list, biomes: JSON.parse(fs.readFileSync(f, 'utf8')).biomes };
})));
const last = {};
for (const { v, list, biomes: all } of reports) {
  const rows = all.map(({ biome, parameters: p }) => { if (list === 'overworld' && p.offset) throw new Error('offset'); return letter(climates.biomes, biome.replace('minecraft:', '')) + PARAMETERS.map((k, i) => letter(climates.ranges[i], Array.isArray(p[k]) && p[k][0] === p[k][1] ? p[k][0] : p[k])).join('') + (p.offset ? `|${p.offset}|` : ''); });
  const was = last[list];
  last[list] = rows;
  if (!was) { climates.lists[list].push({ s: v.id, rows: list === 'nether' ? rows : rows.join('') }); continue; }
  const other = [];
  if (was.length === rows.length) { for (let i = 0; i < rows.length; i++) if (rows[i] !== was[i]) { let n = 1; while (i + n < rows.length && rows[i + n] !== was[i + n]) n++; other.push([i, n, rows.slice(i, i + n).join('')]); i += n; } } else {
    let a = 0, z = 0;
    while (rows[a] === was[a]) a++;
    while (z < Math.min(rows.length, was.length) - a && rows[rows.length - 1 - z] === was[was.length - 1 - z]) z++;
    other.push([a, was.length - a - z, rows.slice(a, rows.length - z).join('')]);
  }
  if (other.length) { if (list === 'nether') throw new Error('nether'); climates.lists[list].push({ s: v.id, other }); }
}
write('climates.json', climates, Object.entries(last).map(([n, l]) => `${n} ${l.length}`).join(', '));
for (const [name, all] of Object.entries({ noises, densities, settings, rules })) write(name + '.json', Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))), `${Object.keys(all).length} files`);
// Most biomes have the same ores, monsters and sounds.
const seen = new Map(), parts = [], count = (v) => { if (!v || typeof v !== 'object') return; const text = JSON.stringify(v); if (text.length > 60) seen.set(text, (seen.get(text) ?? 0) + 1); if (seen.get(text) > 1 && text.length > 60) return; Object.values(v).forEach(count); };
const share = (v) => {
  if (!v || typeof v !== 'object') return v;
  const text = JSON.stringify(v), inner = () => (Array.isArray(v) ? v.map(share) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, share(x)])));
  if (!(seen.get(text) > 1)) return inner();
  let i = seen.get('@' + text);
  if (i === undefined) { const made = inner(); seen.set('@' + text, (i = parts.push(made) - 1)); }
  return '@' + i;
};
const names = Object.keys(biomes).sort();
for (const n of names) for (const x of biomes[n]) count(x.json);
write('biomes.json', { biomes: Object.fromEntries(names.map((n) => [n, biomes[n].map(({ s, json }) => ({ s, json: json && (Array.isArray(json) ? json : Object.fromEntries(Object.entries(json).map(([k, x]) => [k, share(x)]))) }))])), parts }, `${names.length} files, ${parts.length} parts`);
write('warmths.json', Object.fromEntries(names.map((n) => [n, biomes[n].findLast((x) => x.json).json.temperature])), `${names.length} biomes`);

// What grows in the biomes, as the latest version that has it says: the features of the step of plants, with all they name.
const plants = { placed: {}, features: {}, states: {} };
for (let i = packs.length - 1; i >= 0; i--) {
  const files = packs[i], get = (p) => (files.has(p) ? JSON.parse(files.get(p)) : undefined), folder = files.has('worldgen/feature/oak') ? 'worldgen/feature/' : 'worldgen/configured_feature/';
  const take = (v) => {
    if (typeof v === 'string' && v.startsWith('minecraft:')) for (const [kind, from] of [['placed', 'worldgen/placed_feature/'], ['features', folder], ['states', 'worldgen/block_state_provider/']]) { const id = v.slice(10), json = !(id in plants[kind]) && get(from + id); if (json) { plants[kind][id] = json; take(json); } }
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!['decorators', 'predicate', 'minimum_size', 'below_trunk_provider', 'dirt_provider'].includes(k)) take(x); else if (!Array.isArray(v)) delete v[k]; });
  };
  for (const [p, text] of files) if (p.startsWith('worldgen/biome/')) for (const f of [JSON.parse(text).features[9] ?? []].flat()) take(f);
}
write('plants.json', plants, Object.entries(plants).map(([k, v]) => `${k} ${Object.keys(v).length}`).join(', '));

// All of its features: most of what is in one is in others too.
const kinds = { shapes: {}, placed: {}, states: {} };
versions.forEach((v, i) => {
  const files = packs[i], here = { shapes: files.has('worldgen/feature/oak') ? 'worldgen/feature/' : 'worldgen/configured_feature/', placed: 'worldgen/placed_feature/', states: 'worldgen/block_state_provider/' };
  for (const [kind, folder] of Object.entries(here)) for (const name of new Set([...Object.keys(kinds[kind]), ...[...files.keys()].filter((p) => p.startsWith(folder)).map((p) => p.slice(folder.length))])) put(kinds[kind], name, v.id, files.has(folder + name) ? JSON.parse(files.get(folder + name)) : null);
});
const often = new Map(), made = new Map(), pieces = [], big = (v) => v && typeof v === 'object' && JSON.stringify(v).length > 40;
const tally = (v) => { if (!big(v)) return; const t = JSON.stringify(v), n = often.get(t) ?? 0; often.set(t, n + 1); if (!n) Object.values(v).forEach(tally); };
const piece = (v) => { if (!v || typeof v !== 'object') return v; const t = JSON.stringify(v), inner = () => (Array.isArray(v) ? v.map(piece) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, piece(x)]))); if (!big(v) || often.get(t) < 2) return inner(); if (!made.has(t)) { const x = inner(); made.set(t, pieces.push(x) - 1); } return '@' + made.get(t); };
const each = (f) => Object.fromEntries(Object.entries(kinds).map(([kind, all]) => [kind, Object.fromEntries(Object.keys(all).sort().map((n) => [n, all[n].map(({ s, json }) => ({ s, json: json && f(json) }))]))]));
each((json) => (Object.values(json).forEach(tally), json));
write('features.json', { ...each((json) => Object.fromEntries(Object.entries(json).map(([k, x]) => [k, piece(x)]))), parts: pieces }, Object.entries(kinds).map(([k, v]) => `${k} ${Object.keys(v).length}`).join(', '));

// Its carvers, which have had their values in `config` until 26.3.
const carvers = {};
versions.forEach((v, i) => {
  const files = packs[i], folder = files.has('worldgen/carver/cave') ? 'worldgen/carver/' : 'worldgen/configured_carver/';
  for (const name of new Set([...Object.keys(carvers), ...[...files.keys()].filter((p) => p.startsWith(folder)).map((p) => p.slice(folder.length))])) put(carvers, name, v.id, files.has(folder + name) ? JSON.parse(files.get(folder + name)) : null);
});
write('carvers.json', carvers, `${Object.keys(carvers).length} files`);

// All of its structures, with what they are made from. What several pools have is there once.
const built = { structures: {}, sets: {}, pools: {}, processors: {} };
versions.forEach((v, i) => {
  const files = packs[i];
  for (const [kind, folder] of Object.entries({ structures: 'worldgen/structure/', sets: 'worldgen/structure_set/', pools: 'worldgen/template_pool/', processors: 'worldgen/processor_list/' })) for (const name of new Set([...Object.keys(built[kind]), ...[...files.keys()].filter((p) => p.startsWith(folder)).map((p) => p.slice(folder.length))])) put(built[kind], name, v.id, files.has(folder + name) ? JSON.parse(files.get(folder + name)) : null);
});
{
  const often = new Map(), made = new Map(), pieces = [], big = (v) => v && typeof v === 'object' && JSON.stringify(v).length > 30;
  const tally = (v) => { if (!v || typeof v !== 'object') return; if (big(v)) { const t = JSON.stringify(v), n = often.get(t) ?? 0; often.set(t, n + 1); if (n) return; } Object.values(v).forEach(tally); };
  const piece = (v) => { if (!v || typeof v !== 'object') return v; const t = JSON.stringify(v), inner = () => (Array.isArray(v) ? v.map(piece) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, piece(x)]))); if (!big(v) || often.get(t) < 2) return inner(); let i = made.get(t); if (i === undefined) { const x = inner(); made.set(t, (i = pieces.push(x) - 1)); } return '@' + i; };
  const each = (f) => Object.fromEntries(Object.entries(built).map(([kind, all]) => [kind, Object.fromEntries(Object.keys(all).sort().map((n) => [n, all[n].map(({ s, json }) => ({ s, json: json && f(json) }))]))]));
  each((json) => (Object.values(json).forEach(tally), json));
  write('structures.json', { ...each((json) => (Array.isArray(json) ? json.map(piece) : Object.fromEntries(Object.entries(json).map(([k, x]) => [k, piece(x)])))), parts: pieces }, Object.entries(built).map(([k, v]) => `${k} ${Object.keys(v).length}`).join(', '));
}
