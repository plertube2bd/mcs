// npm test: the .mcs view, the type check and the vendored editors' own tests.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const run = (args, cwd = '.') => { if (spawnSync(process.execPath, args, { stdio: 'inherit', cwd }).status !== 0) process.exitCode = 1; };
const bundle = (entries, outdir) => esbuild.build({ entryPoints: entries, bundle: true, platform: 'node', format: 'cjs', outdir, outExtension: { '.js': '.cjs' }, external: ['vscode'], mainFields: ['module', 'main'], nodePaths: [path.resolve('node_modules')], logLevel: 'warning' });
const tests = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.ts')).map((f) => `${dir}/${f}`);
const built = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.test.cjs')).map((f) => path.resolve(dir, f));

await import('./build.mjs');
await bundle(tests('test'), 'out-test/mcs');
run(['--test', ...built('out-test/mcs')]);
// the vendored tests expect to run from their own folder
for (const name of ['texter', 'componenter']) {
	const dir = `vendor/${name}`;
	await bundle(tests(`${dir}/test`), `${dir}/dist/test`);
	run(['--test', ...built(`${dir}/dist/test`)], dir);
}
for (const t of ['core', 'expr', 'compute']) run([`test/computer/${t}.test.js`], 'vendor/texter');
