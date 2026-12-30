// Compiles the types advancements use from SpyglassMC/vanilla-mcdoc into data/advancement/schema.json.
//   node tools/advancement/build-schema.mjs [--mcdoc <checkout>]
// The parser is that of the item component editor (tools/item/mcdoc.mjs).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMcdoc } from '../item/mcdoc.mjs';
import { nameSprites } from '../item/sprites.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? undefined : process.argv[i + 1]; };
let mcdocDir = arg('mcdoc');
if (!mcdocDir) {
  mcdocDir = path.join(root, '.cache', 'item', 'vanilla-mcdoc');
  if (!fs.existsSync(mcdocDir)) execFileSync('git', ['clone', '--depth', '1', '-q', 'https://github.com/SpyglassMC/vanilla-mcdoc', mcdocDir]);
  else execFileSync('git', ['-C', mcdocDir, 'pull', '-q']);
}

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

// Everything reachable from an advancement and from item components.
const keepDefs = {};
const keepDisp = {};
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
  if (n.at) visit(n.at.nbt);
  for (const [k, v] of Object.entries(n)) if (k !== 'at') visit(v);
}
function keepOne(r, key) {
  const e = disp[r]?.[key];
  if (!e || keepDisp[r]?.[key]) return;
  (keepDisp[r] ??= {})[key] = e;
  visit(e);
}
keepOne('minecraft:resource', 'advancement');
for (const key of Object.keys(disp['minecraft:data_component'])) keepOne('minecraft:data_component', key);

// Nothing from before 1.20.5 is reachable: prune it.
const cmp = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
const first = '1.20.5';
(function prune(n) {
  if (!n || typeof n !== 'object') return;
  for (const k of Object.keys(n)) {
    if (Array.isArray(n[k])) n[k] = n[k].filter((x) => !(typeof x?.u === 'string' && cmp(x.u, first) <= 0));
    prune(n[k]);
  }
  if (typeof n.s === 'string' && cmp(n.s, first) <= 0) delete n.s;
})([keepDefs, keepDisp]);

// Corrections where mcdoc disagrees with the game (from Datapack EditER).
for (const d of keepDisp['minecraft:data_component']?.writable_book_content ?? [])
  for (const f of d.t.f ?? []) if (f.key === 'pages') f.o = 1;

const commit = execFileSync('git', ['-C', mcdocDir, 'rev-parse', 'HEAD']).toString().trim();
const s = JSON.stringify({ commit, defs: keepDefs, disp: keepDisp });
fs.writeFileSync(path.join(root, 'data', 'advancement', 'schema.json'), s);
console.log('data/advancement/schema.json', (s.length / 1024).toFixed(0) + ' KiB', 'defs', Object.keys(keepDefs).length, 'dispatchers', Object.keys(keepDisp).length, 'triggers', Object.keys(keepDisp['minecraft:trigger'] ?? {}).length, 'unresolved:', [...missing].join(' '));
