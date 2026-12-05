import assert from 'node:assert';
import fs from 'node:fs';
import { test } from 'node:test';
import { GameData } from '../src/core/data.ts';
import { Engine } from '../src/core/engine.ts';
import { setLanguage, tr } from '../src/core/i18n.ts';
import { categories, info } from '../src/core/info.ts';
import ko from '../src/core/ko.json';
import { validateComponents } from '../src/core/rules.ts';
import { raw } from './raw.ts';

const KO = /[가-힣]/;
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const sources = walk('src').filter((f) => f.endsWith('.ts'));

test('English is the only language outside of the Korean bundle', () => {
	const bad = [...sources.filter((f) => !f.endsWith('/ko.ts')), 'package.json', 'package.nls.json', ...walk('media').filter((f) => f.endsWith('.ps1'))].filter((f) => KO.test(fs.readFileSync(f, 'utf8')));
	assert.deepStrictEqual(bad, []);
});

test('every message is translated, with the same placeholders', () => {
	const used = new Set<string>();
	const unescape = (s: string) => s.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
	for (const f of sources) {
		const text = fs.readFileSync(f, 'utf8');
		for (const m of text.matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)) used.add(unescape(m[1]));
		if (f.endsWith('rules.ts')) for (const m of text.matchAll(/why: '((?:[^'\\]|\\.)*)'/g)) used.add(unescape(m[1]));
	}
	const bundle: Record<string, string> = ko;
	const slots = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
	assert.ok(used.size > 200);
	assert.deepStrictEqual([...used].filter((k) => !bundle[k]), []);
	assert.deepStrictEqual(Object.keys(bundle).filter((k) => !used.has(k)), []);
	assert.deepStrictEqual(Object.entries(bundle).filter(([a, b]) => slots(a) !== slots(b)), []);
});

test('package.json texts exist in both languages', () => {
	const read = (f: string): Record<string, string> => JSON.parse(fs.readFileSync(f, 'utf8'));
	const used = [...fs.readFileSync('package.json', 'utf8').matchAll(/"%([^%]+)%"/g)].map((m) => m[1]).sort();
	assert.ok(used.length > 10);
	assert.deepStrictEqual(Object.keys(read('package.nls.json')).sort(), used);
	assert.deepStrictEqual(Object.keys(read('package.nls.ko.json')).sort(), used);
	assert.ok(Object.values(read('package.nls.ko.json')).every((v) => KO.test(v)));
});

test('components are described in both languages, English by default', () => {
	for (const l of [undefined, 'ko'] as const) {
		setLanguage(l);
		for (const id of Object.keys(raw.schema.disp['minecraft:data_component'])) {
			if (['creative_slot_lock', 'map_post_processing', 'additional_trade_cost'].includes(id)) continue;
			const i = info(id);
			assert.ok(i?.name && i.desc, `${l} ${id}`);
			assert.strictEqual(KO.test(i.desc), l === 'ko', `${l} ${id}`);
		}
		for (const c of Object.values(categories())) assert.strictEqual(KO.test(c), l === 'ko');
	}
	setLanguage(undefined);
});

test('messages follow the language', () => {
	const e = new Engine(new GameData(raw, '1.21.11'));
	const messages = () => validateComponents(e, { components: { food: { nutrition: -1 } }, itemId: 'stick' }).flatMap((i) => [i.message, ...(i.fixes ?? []).map((f) => f.title)]);
	for (const m of messages()) assert.ok(!KO.test(m), m);
	setLanguage('ko');
	assert.ok(messages().every((m) => KO.test(m)), messages().join('\n'));
	for (const [locale, want] of [['ko-KR', 'x 제거'], ['ko', 'x 제거'], ['en', 'Remove x'], ['ja', 'Remove x'], ['kok', 'Remove x'], ['xx', 'Remove x']]) {
		setLanguage(locale);
		assert.strictEqual(tr('Remove {0}', 'x'), want, locale);
	}
	assert.strictEqual(tr('Remove {0}', 'x'), 'Remove x');
	setLanguage(undefined);
});
