import test from 'node:test';
import assert from 'node:assert/strict';
import { inTime } from '../src/net.ts';

test('a request that neither answers nor fails comes to an end', async () => {
  let stopped = false;
  await assert.rejects(inTime((stop) => { stop.addEventListener('abort', () => { stopped = true; }); return new Promise(() => {}); }, 30), /no answer/);
  assert.ok(stopped);
  assert.equal(await inTime(async () => 5, 30), 5);
  await assert.rejects(inTime(async () => { throw new Error('refused'); }, 30), /refused/);
});
