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
const exampleOut = readFileSync(join(root, 'docs/tutorial/examples/t01_hello.out'), 'utf8').trim();

// the example: header lines are always present, each group is one statement (or loop) of Main
const header = ['public static void Main()', '{'];
const groups = [
  ['    int sum = 0;'],
  ['    for (int i = 1; i <= 10; i++)', '        sum += i;'],
  ['    m.Console.WriteLine($"Sum of 1 to 10: {sum}");'],
];
const footer = ['}'];

function compile(k) {
  const dir = mkdtempSync(join(tmpdir(), 'mcs-home-'));
  const src = [...header, ...groups.slice(0, k).flat(), ...footer].join('\n') + '\n';
  const file = join(dir, 'demo.mcs');
  writeFileSync(file, src);
  execFileSync('mcs', [file, '--mc', '26.4.1', '-o', join(dir, 'out'), '-n', 'demo'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const fnDir = join(dir, 'out/data/demo/function');
  const lines = [];
  (function walk(d) {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const rel = relative(fnDir, p);
      if (rel.startsWith('__')) continue;   // load / uninstall / runtime plumbing
      for (const l of readFileSync(p, 'utf8').split('\n').filter(Boolean)) lines.push({ file: rel, line: l });
    }
  })(fnDir);
  return lines;
}

const key = (c) => c.file + '\t' + c.line;
let seen = new Map();
const out = { source: [...header, ...groups.flat(), ...footer], groups: [], result: exampleOut };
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
  for (const c of now) seen.set(key(c), (seen.get(key(c)) ?? 0) + 1);
  const g = groups[k - 1];
  fresh.sort((a, b) => (a.file !== 'main.mcfunction') - (b.file !== 'main.mcfunction'));
  out.groups.push({ src: g.map((_, i) => srcIndex + i), cmds: fresh });
  srcIndex += g.length;
}
writeFileSync(join(here, '..', 'data', 'home-demo.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
