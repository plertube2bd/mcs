// npm run build: bundles the extension and the two editors' web views into dist/.
import fs from 'node:fs';
import * as esbuild from 'esbuild';

const common = { bundle: true, minify: true, logLevel: 'warning', charset: 'utf8', nodePaths: ['node_modules'] };
const T = 'vendor/texter/webview', C = 'vendor/componenter/src/webview';
for (const d of ['dist', 'definitions', 'l10n', 'media', 'data']) fs.rmSync(d, { recursive: true, force: true });
await Promise.all([
	{ entryPoints: ['src/main.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', target: 'node18', external: ['vscode'], mainFields: ['module', 'main'] },
	{ entryPoints: [`${T}/text.ts`], outfile: 'dist/text.js', platform: 'browser', format: 'iife', target: 'es2022' },
	{ entryPoints: [`${T}/text.css`], outfile: 'dist/text.css' },
	{ entryPoints: [`${T}/calcFind.ts`], outfile: 'dist/calcFind.js', platform: 'browser', format: 'iife', target: 'es2022' },
	{ entryPoints: [`${C}/main.ts`], outfile: 'dist/webview.js', platform: 'browser', format: 'iife', target: 'es2022' },
	{ entryPoints: [`${C}/style.css`], outfile: 'dist/webview.css' },
].map((b) => esbuild.build({ ...common, ...b })));
// The editors read these next to the extension
for (const [from, to] of [['vendor/texter/definitions', 'definitions'], ['vendor/texter/l10n', 'l10n'], ['vendor/texter/media', 'media'], ['vendor/componenter/media', 'media'], ['vendor/componenter/data', 'data']])
	fs.cpSync(from, to, { recursive: true });
