// Compiles the home page example with the real `mcs` and records which generated commands come from which
// source lines. Writes site/data/home-demo.json (committed: the Pages build has no compiler).
// Run:  node site/tools/gen-home.mjs   (needs `mcs` on PATH)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
// the example is Body.Step of the cookbook's physics recipe: the lines around it are always compiled,
// each statement of the method is one group
const recipe = readFileSync(join(root, 'docs/cookbook/examples/r08_physics.mcs'), 'utf8').split('\n');
const at = recipe.indexOf('    public void Step()');
const end = recipe.indexOf('    }', at);
if (at < 0 || end < 0) throw new Error('r08_physics.mcs: Step() not found');
const before = recipe.slice(0, at), after = recipe.slice(end + 1);
const header = recipe.slice(at, at + 2).map((l) => l.slice(4));
const groups = recipe.slice(at + 2, end).map((l) => [l.slice(4).replace(/\s+\/\/.*$/, '')]);
const footer = ['}'];

function compile(k) {
  const dir = mkdtempSync(join(tmpdir(), 'mcs-home-'));
  const src = [...before, ...header, ...groups.slice(0, k).flat(), ...footer, ...after].join('\n');
  const file = join(dir, 'demo.mcs');
  writeFileSync(file, src);
  execFileSync('mcs', [file, '--mc', '26.4.1', '--runtime', 'off', '-o', join(dir, 'out'), '-n', 'demo'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const fnDir = join(dir, 'out/data/demo/function');
  const lines = [];
  (function walk(d) {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const rel = relative(fnDir, p);
      if (!/step/.test(rel)) continue;      // only what Step() became
      for (const l of readFileSync(p, 'utf8').split('\n').filter(Boolean)) lines.push({ file: rel, line: l });
    }
  })(fnDir);
  return lines;
}

const key = (c) => c.file + '\t' + c.line;
let seen = new Map(compile(0).map((c) => [key(c), 1]));
const out = { source: [...header, ...groups.flat(), ...footer], groups: [] };
let srcIndex = header.length;
for (let k = 1; k <= groups.length; k++) {
  const now = compile(k);
  const left = new Map(seen);
  const fresh = [];
  for (const c of now) {
    const n = left.get(key(c)) ?? 0;
    if (n > 0) left.set(key(c), n - 1); else fresh.push(c);
  }
  seen = new Map();
  fresh.sort((a, b) => (a.file !== 'body/step.mcfunction') - (b.file !== 'body/step.mcfunction'));
  for (const c of now) seen.set(key(c), (seen.get(key(c)) ?? 0) + 1);
  const g = groups[k - 1];
  out.groups.push({ src: g.map((_, i) => srcIndex + i), cmds: fresh });
  srcIndex += g.length;
}
writeFileSync(join(here, '..', 'data', 'home-demo.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
