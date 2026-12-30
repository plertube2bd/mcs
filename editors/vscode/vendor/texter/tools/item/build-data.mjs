// Generates data/item/*.json from SpyglassMC/vanilla-mcdoc and misode/mcmeta.
//   node tools/item/build-data.mjs [--mcdoc <checkout>] [--mcmeta <dir>]
// Without arguments everything is downloaded into .cache/item/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMcdoc } from './mcdoc.mjs';
import { nameSprites, spritesOf } from './sprites.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? undefined : process.argv[i + 1]; };
const cache = path.join(root, '.cache', 'item');
const outDir = path.join(root, 'data', 'item');

// [version shown to the user, mcmeta tag providing its registries]
const VERSIONS = [
	['1.20.5', '1.20.6'], ['1.21', '1.21.1'], ['1.21.2', '1.21.3'], ['1.21.4', '1.21.4'], ['1.21.5', '1.21.5'],
	['1.21.6', '1.21.6'], ['1.21.7', '1.21.8'], ['1.21.9', '1.21.10'], ['1.21.11', '1.21.11'],
	['26.1', '26.1.2'], ['26.2', '26.2'], ['26.3', '26.3'], ['26.4', '26.4'],
];

async function download(url, file) {
	if (fs.existsSync(file)) return;
	const r = await fetch(url);
	if (!r.ok) throw new Error(`${r.status} ${url}`);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

let mcdocDir = arg('mcdoc');
if (!mcdocDir) {
	mcdocDir = path.join(cache, 'vanilla-mcdoc');
	if (!fs.existsSync(mcdocDir)) execFileSync('git', ['clone', '--depth', '1', '-q', 'https://github.com/SpyglassMC/vanilla-mcdoc', mcdocDir]);
	else execFileSync('git', ['-C', mcdocDir, 'pull', '-q']);
}
const metaDir = arg('mcmeta') ?? path.join(cache, 'mcmeta');
await download('https://raw.githubusercontent.com/misode/mcmeta/summary/versions/data.json', path.join(metaDir, 'versions.json'));
for (const [, tag] of VERSIONS)
	for (const f of ['registries', 'item_components', 'blocks'])
		await download(`https://raw.githubusercontent.com/misode/mcmeta/${tag}-summary/${f}/data.min.json`, path.join(metaDir, tag, `${f}.json`));
const readMeta = (...p) => JSON.parse(fs.readFileSync(path.join(metaDir, ...p), 'utf8'));
const short = (s) => s.replace(/^minecraft:/, '');

// ---- 1. mcdoc -------------------------------------------------------------------------------
const defs = new Map();
const disp = {};
function walk(dir, mod) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) walk(p, `${mod}::${e.name}`);
		else if (e.name.endsWith('.mcdoc')) {
			const base = e.name.slice(0, -6);
			const r = parseMcdoc(fs.readFileSync(p, 'utf8'), base === 'mod' ? mod : `${mod}::${base}`);
			for (const [k, v] of r.defs) defs.set(k, v);
			for (const d of r.dispatches)
				for (const key of d.ix) {
					const { r: reg, ix, ...rest } = d;
					((disp[reg] ??= {})[key] ??= []).push(rest);
				}
		}
	}
}
walk(path.join(mcdocDir, 'java'), '::java');
nameSprites(defs);

// Transitive closure from minecraft:data_component
const keepDefs = {};
const keepDisp = {};
const registries = new Set();
const missing = new Set();
function visit(n) {
	if (!n || typeof n !== 'object') return;
	if (Array.isArray(n)) return n.forEach(visit);
	if (n.k === 'ref') {
		if (!defs.has(n.p)) missing.add(n.p);
		else if (!keepDefs[n.p]) { keepDefs[n.p] = defs.get(n.p); visit(keepDefs[n.p]); }
	}
	if (n.k === 'disp') {
		if (!disp[n.r]) missing.add(n.r);
		else if (n.ix.every((x) => x.st !== undefined && !x.st.startsWith('%'))) for (const x of n.ix) keepOne(n.r, x.st);
		else for (const key of Object.keys(disp[n.r])) keepOne(n.r, key);
	}
	if (n.at?.id?.registry) registries.add(n.at.id.registry);
	if (n.at) { visit(n.at.nbt); }
	for (const [k, v] of Object.entries(n)) if (k !== 'at') visit(v);
}
function keepOne(r, key) {
	const e = disp[r][key];
	if (!e || keepDisp[r]?.[key]) return;
	(keepDisp[r] ??= {})[key] = e;
	visit(e);
}
for (const key of Object.keys(disp['minecraft:data_component'])) keepOne('minecraft:data_component', key);
visit({ k: 'ref', p: '::java::world::item::ItemStack' });

// Nothing from before the first supported version is reachable: prune it.
const cmp = (a, b) => {
	const x = a.split('.').map(Number), y = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
	return 0;
};
const first = VERSIONS[0][0];
(function prune(n) {
	if (!n || typeof n !== 'object') return;
	for (const k of Object.keys(n)) {
		if (Array.isArray(n[k])) n[k] = n[k].filter((x) => !(typeof x?.u === 'string' && cmp(x.u, first) <= 0));
		prune(n[k]);
	}
	if (typeof n.s === 'string' && cmp(n.s, first) <= 0) delete n.s;
})([keepDefs, keepDisp]);

// Corrections where mcdoc disagrees with the game (verified against vanilla default components).
for (const d of keepDisp['minecraft:data_component'].writable_book_content)
	for (const f of d.t.f) if (f.key === 'pages') f.o = 1; // the vanilla writable book has `{}`

const commit =execFileSync('git', ['-C', mcdocDir, 'rev-parse', 'HEAD']).toString().trim();
fs.mkdirSync(outDir, { recursive: true });
const write = (f, o) => {
	const s = JSON.stringify(o);
	fs.writeFileSync(path.join(outDir, f), s);
	console.log(f, (s.length / 1024).toFixed(0) + ' KiB');
};
write('schema.json', { commit, defs: keepDefs, disp: keepDisp });

// ---- 2. versions, registries ----------------------------------------------------------------
const metaVersions = readMeta('versions.json');
const versions = VERSIONS.map(([id, tag]) => {
	const m = metaVersions.find((x) => x.id === tag);
	return { id, tag, format: [m.data_pack_version, m.data_pack_version_minor ?? 0], release: m.type === 'release' };
});
/** [0,1,2,5] -> "0-2,5" */
const ranges = (idx) => {
	const o = [];
	for (const i of idx) {
		const l = o[o.length - 1];
		if (l && l[1] === i - 1) l[1] = i;
		else o.push([i, i]);
	}
	return o.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(',');
};
const wanted = new Set(['item', 'block', 'data_component_type', 'tag/item', 'tag/block']);
for (const r of registries) { wanted.add(r); wanted.add(`tag/${r}`); }
// Huge and only useful for suggestions inside a resource pack
for (const r of ['lang', 'recipe', 'structure', 'advancement', 'model', 'texture', 'sound']) wanted.delete(r);
const seen = {};
const have = {};
VERSIONS.forEach(([, tag], vi) => {
	const r = readMeta(tag, 'registries.json');
	const sprites = spritesOf(root, tag);
	if (sprites) r.sprite = sprites;
	for (const reg of Object.keys(r)) {
		if (!wanted.has(reg)) continue;
		(have[reg] ??= []).push(vi);
		for (const e of r[reg]) ((seen[reg] ??= {})[short(e)] ??= []).push(vi);
	}
});
const regOut = {};
for (const reg of Object.keys(seen).sort()) {
	const groups = {};
	for (const [e, idx] of Object.entries(seen[reg])) (groups[ranges(idx)] ??= []).push(e);
	regOut[reg] = { v: ranges(have[reg]), g: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.sort().join(' ')])) };
}
write('registries.json', { versions, reg: regOut });

// ---- 3. default item components, block states --------------------------------------------------
/** Per version maps -> {pool, items: id -> [[versions, poolIndex]]} */
function pooled(load) {
	const pool = [], index = new Map(), items = {};
	VERSIONS.forEach(([, tag], vi) => {
		for (const [id, v] of Object.entries(load(tag))) {
			const s = JSON.stringify(v);
			if (!index.has(s)) { index.set(s, pool.length); pool.push(v); }
			const m = (items[short(id)] ??= new Map());
			const p = index.get(s);
			if (!m.has(p)) m.set(p, []);
			m.get(p).push(vi);
		}
	});
	return { pool, items: Object.fromEntries(Object.entries(items).map(([id, m]) => [id, [...m].map(([p, idx]) => [ranges(idx), p])])) };
}
const valPool = [], valIndex = new Map();
const val = (v) => {
	const s = JSON.stringify(v);
	if (!valIndex.has(s)) { valIndex.set(s, valPool.length); valPool.push(v); }
	return valIndex.get(s);
};
const items = pooled((tag) => {
	const o = {};
	for (const [id, c] of Object.entries(readMeta(tag, 'item_components.json'))) {
		const map = Array.isArray(c) ? Object.fromEntries(c.map((x) => [x.type, x.value])) : c;
		o[id] = Object.fromEntries(Object.entries(map)
			// Unique per item and derivable from the id: only their presence matters
			.map(([k, v]) => [short(k), val(['item_name', 'item_model'].includes(short(k)) ? null : v)]));
	}
	return o;
});
write('items.json', { values: valPool, ...items });
write('blocks.json', pooled((tag) => Object.fromEntries(Object.entries(readMeta(tag, 'blocks.json')).map(([k, v]) => [k, v[0]]))));
console.log('defs', Object.keys(keepDefs).length, 'components', Object.keys(keepDisp['minecraft:data_component']).length, 'unresolved:', [...missing].join(' '));
