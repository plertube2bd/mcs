// Bundles the tests and runs them with node:test.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import * as esbuild from 'esbuild';
fs.rmSync('out-test', { recursive: true, force: true });
const entryPoints = fs.readdirSync('test').filter((f) => f.endsWith('.test.ts')).map((f) => `test/${f}`);
await esbuild.build({ entryPoints, bundle: true, platform: 'node', format: 'cjs', outdir: 'out-test', external: ['vscode'], sourcemap: 'inline', logLevel: 'warning' });
const r = spawnSync(process.execPath, ['--enable-source-maps', '--test', ...process.argv.slice(2), ...entryPoints.map((e) => e.replace(/^test/, 'out-test').replace(/ts$/, 'js'))], { stdio: 'inherit' });
process.exit(r.status ?? 1);
