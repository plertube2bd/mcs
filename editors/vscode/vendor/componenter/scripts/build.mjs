import fs from 'node:fs';
import * as esbuild from 'esbuild';

const minify = process.argv.includes('--minify');
const common = { bundle: true, minify, sourcemap: !minify, logLevel: 'info', charset: 'utf8' };
fs.rmSync('dist', { recursive: true, force: true });
const builds = [
	{ ...common, entryPoints: ['src/ext/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', target: 'node18', external: ['vscode'] },
	{ ...common, entryPoints: ['src/webview/main.ts'], outfile: 'dist/webview.js', platform: 'browser', format: 'iife', target: 'es2022' },
	{ ...common, entryPoints: ['src/webview/style.css'], outfile: 'dist/webview.css' },
];
if (process.argv.includes('--watch')) for (const b of builds) await (await esbuild.context(b)).watch();
else await Promise.all(builds.map((b) => esbuild.build(b)));
