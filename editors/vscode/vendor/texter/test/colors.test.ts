import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecent, fromHsv, MAX_RECENT_COLORS, readGradient, readHex, readRecent, recentCount, toHsv, writeGradient } from '../src/text/colors.ts';

test('hex codes as they are typed', () => {
  assert.deepEqual(['#FF8800', 'ff8800', ' #f80 ', 'F80'].map(readHex), Array(4).fill('#ff8800'));
  assert.deepEqual(['', '#', '#ff88', '#ff88000', 'red', '#gg0000', '##f80'].map(readHex), Array(7).fill(undefined));
});

test('hue, saturation and brightness give the same color back', () => {
  assert.deepEqual(toHsv('#ff0000'), { h: 0, s: 1, v: 1 });
  assert.deepEqual(toHsv('#0000ff'), { h: 240, s: 1, v: 1 });
  assert.deepEqual(toHsv('#000000'), { h: 0, s: 0, v: 0 });
  for (let n = 0; n < 0x1000000; n += 9973) {
    const hex = '#' + n.toString(16).padStart(6, '0');
    assert.equal(fromHsv(toHsv(hex)), hex);
  }
});

test('recent colors: newest first, each once', () => {
  assert.deepEqual(addRecent(['#111111', '#222222'], '#222222'), ['#222222', '#111111']);
  let colors: string[] = [];
  for (let i = 0; i < MAX_RECENT_COLORS + 5; i++) colors = addRecent(colors, '#' + i.toString(16).padStart(6, '0'));
  assert.equal(colors.length, MAX_RECENT_COLORS);
  assert.deepEqual(readRecent(['#112233', 'red', 5, '#FFFFFF']), ['#112233']);
  assert.deepEqual(readRecent('x'), []);
  assert.deepEqual([16, 40, 0, 9999, -1, 2.5, '20', undefined].map(recentCount), [16, 40, 0, 256, 16, 16, 16, 16]);
});

test('gradients are kept with the colors', () => {
  const stops = [{ color: '#5555ff', at: 1 }, { color: '#ff5555', at: 0 }, { color: '#00ff00', at: .29 }];
  const text = '#ff5555 0,#00ff00 29,#5555ff 100';
  assert.equal(writeGradient(stops), text);
  assert.deepEqual(readGradient(text), [stops[1], stops[2], stops[0]]);
  assert.deepEqual(['#ff5555', '#ff5555 0', '#ff5555 0,#zz0000 5', '#ff5555 0,#ffffff 101', ''].map(readGradient), Array(5).fill(undefined));
  assert.deepEqual(readRecent([text, '#112233', '#112233 0']), [text, '#112233']);
  assert.deepEqual(addRecent(['#112233', text], text), [text, '#112233']);
});
