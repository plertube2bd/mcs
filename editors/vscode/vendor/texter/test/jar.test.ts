import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { Jar } from '../src/text/jar.ts';

/** A zip with the given files, stored or deflated, as a jar is. */
function zip(files: Record<string, { data: Buffer; deflate?: boolean }>): Buffer {
  const parts: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const [name, { data, deflate }] of Object.entries(files)) {
    const body = deflate ? deflateRawSync(data) : data;
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, body);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const dir = Buffer.concat(directory);
  return Buffer.concat([...parts, dir, end(dir.length, offset)]);
}

function end(directorySize: number, directoryOffset: number): Buffer {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt32LE(directorySize, 12);
  record.writeUInt32LE(directoryOffset, 16);
  return record;
}

function withFile(bytes: Buffer, body: (file: string) => Promise<void>) {
  return async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jar-')), 'a.jar');
    fs.writeFileSync(file, bytes);
    try { await body(file); } finally { fs.rmSync(path.dirname(file), { recursive: true }); }
  };
}

test('jar: reads stored and deflated files', withFile(zip({
  'a.txt': { data: Buffer.from('stored') },
  'b.txt': { data: Buffer.from('deflated '.repeat(50)), deflate: true },
}), async file => {
  const jar = await Jar.open(file);
  try {
    assert.equal((await jar.read('a.txt'))?.toString(), 'stored');
    assert.equal((await jar.read('b.txt'))?.toString(), 'deflated '.repeat(50));
    assert.equal(jar.has('c.txt'), false);
  } finally { await jar.close(); }
}));

test('jar: a directory claimed bigger than the file is refused before reading it', withFile(end(0xfffffff0, 0), async file => {
  const before = process.memoryUsage().rss;
  await assert.rejects(Jar.open(file), /Damaged zip file/);
  assert.ok(process.memoryUsage().rss - before < 256 * 2 ** 20);
}));

test('jar: a directory past the end of the file is refused', withFile(Buffer.concat([Buffer.alloc(100), end(50, 90)]), async file => {
  await assert.rejects(Jar.open(file), /Damaged zip file/);
}));

test('jar: an entry past the end of the file is not read', async () => {
  const bytes = zip({ 'a.txt': { data: Buffer.from('x') } });
  // The entry's offset now points far away.
  const at = bytes.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  bytes.writeUInt32LE(0xfffffff0, at + 42);
  await withFile(bytes, async file => {
    const jar = await Jar.open(file);
    try { await assert.rejects(jar.read('a.txt'), /Damaged zip file/); } finally { await jar.close(); }
  })();
});
