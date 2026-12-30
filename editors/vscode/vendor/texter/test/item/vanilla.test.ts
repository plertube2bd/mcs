// The schema engine must accept everything vanilla itself uses, in every supported version.
import assert from 'node:assert';
import { test } from 'node:test';
import { GameData } from '../../src/item/core/data.ts';
import { Engine, TRANSIENT } from '../../src/item/core/engine.ts';
import { initialValue } from '../../src/item/core/presets.ts';
import { additionOps, validateComponents } from '../../src/item/core/rules.ts';
import { set, type Obj } from '../../src/item/core/value.ts';
import { raw } from './raw.ts';

for (const { id: version } of GameData.versions(raw)) {
	const data = new GameData(raw, version);
	const engine = new Engine(data);

	test(`${version}: vanilla default components are valid`, () => {
		const bad = new Map<string, number>();
		for (const item of data.registry('item')!) {
			const c = data.defaults(item)!;
			for (const [id, v] of Object.entries(c)) {
				if (v === null) continue;
				const ref = engine.component(id, c, item);
				if (!ref) { bad.set(`${id}: no schema`, 1); continue; }
				for (const i of engine.validate(ref, v)) {
					const m = `${id}${JSON.stringify(i.path)}: ${i.message} <- ${JSON.stringify(v).slice(0, 80)}`;
					bad.set(m, (bad.get(m) ?? 0) + 1);
				}
			}
		}
		assert.deepStrictEqual([...bad].slice(0, 15), []);
	});

	test(`${version}: every component has a schema and valid initial / generated values`, () => {
		const bad: string[] = [];
		for (const id of data.registry('data_component_type')!) {
			const ref = engine.component(id, {}, 'minecraft:stone');
			if (!ref) { bad.push(`${id}: no schema`); continue; }
			for (const [n, v] of [['initial', initialValue(engine, id, {}, 'minecraft:stone')], ['generated', engine.generate(ref)]] as const)
				for (const i of engine.validate(ref, v)) bad.push(`${id} ${n}: ${JSON.stringify(i.path)} ${i.message}`);
		}
		assert.deepStrictEqual(bad, []);
	});

	test(`${version}: adding any component to a stick resolves its own problems`, () => {
		const bad: string[] = [];
		for (const id of data.components()) {
			if (TRANSIENT.has(id)) continue;
			let c: Obj = {};
			for (const op of additionOps(engine, { components: c, itemId: 'minecraft:stick' }, id).ops) c = set(c, op.path, op.value) as Obj;
			for (const i of validateComponents(engine, { components: c, itemId: 'minecraft:stick' })) if (i.severity !== 'info') bad.push(`${id}: ${i.message}`);
		}
		assert.deepStrictEqual(bad, []);
	});
}
