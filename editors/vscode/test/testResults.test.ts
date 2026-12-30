import test from 'node:test';
import assert from 'node:assert/strict';
import { readResult, resultLines } from '../src/testResults.ts';

test('the results of mcs test --json', () => {
	const line = '{"test": "A", "file": "a.mcs", "line": 3, "ok": false, "layers": 2, "runs": [{"versions": ["1.20.1"], "output": ["[t0] hi"], "problems": [{"text": "a.mcs(4): x", "file": "a.mcs", "line": 4, "want": "1", "got": "2"}]}]}';
	assert.deepEqual(resultLines(readResult(line)!), ['FAIL A', '  Minecraft 1.20.1:', '  a.mcs(4): x', '    [t0] hi']);
	assert.equal(readResult('Build failed: 1 error(s)'), undefined);
	assert.equal(readResult('{"test'), undefined);
});
