// Checks every relative link and #anchor in site/dist. Exit code 1 when something is broken.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const htmlFiles = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.html')) htmlFiles.push(p); } })(dist);

const ids = new Map();
const idsOf = (file) => {
  if (!ids.has(file)) ids.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  return ids.get(file);
};

let bad = 0, checked = 0;
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  for (const m of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    const url = m[1].replace(/&amp;/g, '&');
    if (/^(https?:|mailto:|tel:|data:)/.test(url)) continue;
    checked++;
    const [path, hash] = url.split('#');
    const target = path === '' ? file : resolve(dirname(file), path);
    let real = target;
    if (existsSync(real) && statSync(real).isDirectory()) real = join(real, 'index.html');
    if (!existsSync(real)) { console.log('missing file: ' + file.replace(dist, '') + ' -> ' + url); bad++; continue; }
    if (hash && real.endsWith('.html') && !idsOf(real).has(decodeURIComponent(hash))) { console.log('missing anchor: ' + file.replace(dist, '') + ' -> ' + url); bad++; }
  }
}
console.log(checked + ' links checked, ' + bad + ' broken');
process.exit(bad ? 1 : 0);
