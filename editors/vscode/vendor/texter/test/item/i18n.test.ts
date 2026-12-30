import assert from 'node:assert';
import fs from 'node:fs';
import { test } from 'node:test';
import { GameData } from '../../src/item/core/data.ts';
import { Engine } from '../../src/item/core/engine.ts';
import { setTexts, tr } from '../../src/item/core/i18n.ts';
import { localeLanguage } from '../../src/langCodes.ts';
import { categories, info } from '../../src/item/core/info.ts';
import { validateComponents } from '../../src/item/core/rules.ts';
import { raw } from './raw.ts';

const KO = /[가-힣]/;
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
/** What the extension hands the editor: its texts of a language from lang/, and the English ones. */
const texts = (code: string) => Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(`lang/${code}.json`, 'utf8')) as Record<string, string>).filter(([k]) => k.startsWith('component.')));
const use = (code: string) => setTexts(code, code === 'en_us' ? {} : texts(code), texts('en_us'));
const sources = walk('src/item').filter((f) => f.endsWith('.ts'));

test('the code has no Korean: it is all in lang/ko_kr.json', () => {
	// package.json of Datapack EditER names 한국어 in its language setting.
	const bad = sources.filter((f) => KO.test(fs.readFileSync(f, 'utf8')));
	assert.deepStrictEqual(bad, []);
});

test('package.json texts of the item component editor exist in both languages', () => {
	const read = (f: string): Record<string, string> => JSON.parse(fs.readFileSync(f, 'utf8'));
	const used = [...new Set([...fs.readFileSync('package.json', 'utf8').matchAll(/"%((?:cmd|cfg).items.[^%]+)%"/g)].map((m) => m[1]))].sort();
	assert.ok(used.length > 10);
	// In lang/, as package.<key>; the build writes package.nls.json and package.nls.ko.json from them.
	const en = read('lang/en_us.json'), ko = read('lang/ko_kr.json');
	for (const key of used) {
		assert.ok(en['package.' + key], key);
		assert.ok(ko['package.' + key] && KO.test(ko['package.' + key]), key);
	}
});

test('components are described in both languages, English by default', () => {
	for (const l of ['en_us', 'ko_kr']) {
		use(l);
		for (const id of Object.keys(raw.schema.disp['minecraft:data_component'])) {
			if (['creative_slot_lock', 'map_post_processing', 'additional_trade_cost'].includes(id)) continue;
			const i = info(id);
			assert.ok(i?.name && i.desc, `${l} ${id}`);
			assert.strictEqual(KO.test(i.desc), l === 'ko_kr', `${l} ${id}`);
		}
		for (const c of Object.values(categories())) assert.strictEqual(KO.test(c), l === 'ko_kr');
	}
	use('en_us');
});

test('messages follow the language', () => {
	const e = new Engine(new GameData(raw, '1.21.11'));
	const messages = () => validateComponents(e, { components: { food: { nutrition: -1 } }, itemId: 'stick' }).flatMap((i) => [i.message, ...(i.fixes ?? []).map((f) => f.title)]);
	for (const m of messages()) assert.ok(!KO.test(m), m);
	use('ko_kr');
	assert.ok(messages().every((m) => KO.test(m)), messages().join('\n'));
	for (const [locale, want] of [['ko-KR', 'x 제거'], ['ko', 'x 제거'], ['en', 'Remove x'], ['ja', 'Remove x'], ['kok', 'Remove x'], ['xx', 'Remove x']]) {
		use(localeLanguage(locale, ['en_us', 'ko_kr']) ?? 'en_us');
		assert.strictEqual(tr('component.removeValue', 'x'), want, locale);
	}
	// A language file without the key falls back to English.
	setTexts('ja_jp', {}, texts('en_us'));
	assert.strictEqual(tr('component.removeValue', 'x'), 'Remove x');
	use('en_us');
});
