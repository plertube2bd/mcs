// npm test: MC#'s own tests, and those of the vendored editor.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const run = (args, cwd = '.') => { if (spawnSync(process.execPath, args, { stdio: 'inherit', cwd }).status !== 0) process.exitCode = 1; };
const bundle = (entries, outdir, more = { external: ['vscode'] }) => esbuild.build({ entryPoints: entries, bundle: true, platform: 'node', format: 'cjs', outdir, outExtension: { '.js': '.cjs' }, mainFields: ['module', 'main'], nodePaths: [path.resolve('node_modules')], logLevel: 'warning', ...more });
const tests = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.ts')).map((f) => `${dir}/${f}`);
const built = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.cjs')).map((f) => path.resolve(dir, f));

await import('./build.mjs');
await bundle(tests('test'), 'out-test/mcs');
run(['--test', ...built('out-test/mcs')]);
// the vendored tests expect to run from their own folder, with a stand-in for vscode
const dir = 'vendor/texter';
fs.rmSync(`${dir}/dist`, { recursive: true, force: true });
for (const [part, vscode] of [['', 'fakeVscode.ts'], ['/item', 'fakeVscode.ts'], ['/advancement', 'advancement/fakeVscode.ts']]) {
	await bundle(tests(`${dir}/test${part}`), `${dir}/dist/test${part}`, { alias: { vscode: path.resolve(dir, 'test', vscode) } });
	run(['--test', ...built(`${dir}/dist/test${part}`)], dir);
}
for (const t of ['core', 'expr', 'compute']) run([`test/computer/${t}.test.js`], dir);
