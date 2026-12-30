import test from 'node:test';
import assert from 'node:assert/strict';
import { search, useAt, type ApiEntry } from '../src/apiSearch.ts';

const entry = (owner: string, name: string, more: Partial<ApiEntry> = {}): ApiEntry => ({ owner, name, library: '', kind: 'method', signatures: [], since: null, doc: '', en: '', ko: '', commands: '', insert: '', ...more });
const all = [
	entry('m', 'SetBlock', { commands: 'setblock', ko: '블록을 놓습니다' }),
	entry('Region', 'Replace', { library: 'BlockLib', commands: 'fill', en: 'replaces what setblock placed' }),
	entry('Timer', 'After', { library: 'TimeLib', ko: '시간이 지나면 실행' }),
	entry('', 'Tick', { kind: 'attribute' }),
	entry('Color', 'Red', { kind: 'value', ko: '실행' }),
];
const names = (q: string) => search(all, q).map((e) => e.name);

test('the API search finds names, commands and descriptions', () => {
	assert.deepEqual(names('setblock'), ['SetBlock', 'Replace']);
	assert.deepEqual(names('/fill'), ['Replace']);
	assert.deepEqual(names('timer.after'), ['After']);
	assert.deepEqual(names('[Tick]'), ['Tick']);
	assert.deepEqual(names('시간 실행'), ['After']);
	assert.deepEqual(names('timelib after'), ['After']);
	assert.deepEqual(names('m.SetBlock()'), ['SetBlock']);
	assert.deepEqual(names('nothing'), []);
	assert.deepEqual(names('  '), []);
});

test('a use line goes after the ones that are there', () => {
	assert.equal(useAt('use A;\nuse BLib; // x\n\nint a;', 'CLib'), 'use A;\nuse BLib; // x\n'.length);
	assert.equal(useAt('use A;\r\nuse  CLib ;', 'CLib'), -1);
	assert.equal(useAt('int a;', 'CLib'), 0);
	assert.equal(useAt('int a;', ''), -1);
});
