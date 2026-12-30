// npm run build: bundles the extension and the web views of the editors into dist/.
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const common = { bundle: true, minify: true, logLevel: 'warning', charset: 'utf8', nodePaths: ['node_modules'], metafile: true };
const page = { platform: 'browser', format: 'iife', target: 'es2022' };
const T = 'vendor/texter';
const inputs = [];
/** `x.ts?worker`: the script of a worker as text, as a page of VS Code may not load one from a file. */
const workers = { name: 'workers', setup(b) {
	b.onResolve({ filter: /\?worker$/ }, (a) => ({ path: path.join(a.resolveDir, a.path.replace(/\?worker$/, '')), namespace: 'worker' }));
	b.onLoad({ filter: /.*/, namespace: 'worker' }, async (a) => {
		const r = await esbuild.build({ ...common, ...page, entryPoints: [a.path], write: false });
		inputs.push(...Object.keys(r.metafile.inputs));
		return { contents: r.outputFiles[0].text, loader: 'text' };
	});
} };
// dist/<name>.js and .css of each editor
const pages = {
	text: 'webview/text', calcFind: 'webview/calcFind', item: 'src/item/webview/main|style', recipe: 'src/recipe/webview/main|style',
	...Object.fromEntries(['advancement', 'enchantment', 'predicate', 'modifier', 'dialog', 'loot', 'tag'].map((n) => [n, `src/${n}/webview/main|page`])),
	filter: 'src/pack/webview/main|page',
	...Object.fromEntries(Object.entries({ noiseSettings: 'ground', density: 'density', noise: 'noise', dimensionType: 'dimension', biome: 'biome', feature: 'feature', carver: 'carver',
		timeline: 'timeline', structure: 'structure', seeds: 'seeds', biomeSource: 'source' }).map(([n, folder]) => [n, `src/world/${folder}/page`])),
};
const entry = (name, at) => {
	const [, folder, script, style = script] = /^(.*\/)([^/|]+)(?:\|(.+))?$/.exec(at);
	const css = `${T}/${folder}${style}.css`;
	return [{ ...page, entryPoints: [`${T}/${folder}${script}.ts`], outfile: `dist/${name}.js` }, ...(name !== 'calcFind' ? [{ entryPoints: [css], outfile: `dist/${name}.css` }] : [])];
};
for (const d of ['dist', 'definitions', 'l10n', 'lang', 'media', 'data']) fs.rmSync(d, { recursive: true, force: true });
const built = await Promise.all([
	{ entryPoints: ['src/main.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', target: 'node18', external: ['vscode'], mainFields: ['module', 'main'] },
	{ ...page, entryPoints: ['src/webview/api.ts'], outfile: 'dist/api.js' },
	{ entryPoints: ['src/webview/api.css'], outfile: 'dist/api.css' },
	...Object.entries(pages).flatMap(([name, at]) => entry(name, at)),
].map((b) => esbuild.build({ ...common, plugins: [workers], ...b })));
inputs.push(...built.flatMap((b) => Object.keys(b.metafile.inputs)));
// The licences of the packages that ended up in the bundles
const packages = new Set(inputs.map((f) => /^node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+/.exec(f)?.[0]).filter(Boolean));
const notices = [...packages].sort().map((dir) => {
	const { name, version, license } = JSON.parse(fs.readFileSync(`${dir}/package.json`, 'utf8'));
	const file = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
	if (!file) throw new Error(`${name} has no licence file`);
	return `${name} ${version} (${license})\n\n${fs.readFileSync(`${dir}/${file}`, 'utf8').trim()}\n`;
});
fs.writeFileSync('dist/THIRD_PARTY_NOTICES.txt', `This extension contains the following packages.\n\n${notices.join(`\n${'-'.repeat(80)}\n\n`)}`);
// The editors read these next to the extension
for (const d of ['definitions', 'lang', 'media', 'data']) fs.cpSync(`${T}/${d}`, d, { recursive: true });
