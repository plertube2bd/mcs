/** The resource pack of Coordinate ResolvER as a file: pictures and an archive, written without anything else. */
import { deflateSync } from 'node:zlib';
import { fill, type Version } from '../../pack/core.ts';
import { ARROWS, pixelsOf, WIDE } from './arrows.ts';

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc(b: Uint8Array): number { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** A picture of these pixels, four numbers for each. */
export function pngOf(pixels: Uint8Array | Uint8ClampedArray, wide: number, high: number): Buffer {
  const chunk = (type: string, data: Buffer) => { const all = Buffer.alloc(12 + data.length); all.writeUInt32BE(data.length, 0); all.write(type, 4, 'latin1'); data.copy(all, 8); all.writeUInt32BE(crc(all.subarray(4, 8 + data.length)), 8 + data.length); return all; };
  const head = Buffer.alloc(13), rows = Buffer.alloc((wide * 4 + 1) * high);
  head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head.set([8, 6, 0, 0, 0], 8);
  for (let y = 0; y < high; y++) rows.set(pixels.subarray(y * wide * 4, (y + 1) * wide * 4), y * (wide * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
/** An archive of files, which are small and so are put in as they are. */
export function zipOf(files: Record<string, Buffer>): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name, 'utf8'), same = Buffer.alloc(26);
    // The version that is needed, no flags, stored, the first day there is, and the sizes.
    same.writeUInt16LE(20, 0); same.writeUInt16LE(0x21, 8); same.writeUInt32LE(crc(data), 10); same.writeUInt32LE(data.length, 14); same.writeUInt32LE(data.length, 18); same.writeUInt16LE(n.length, 22);
    const entry = Buffer.alloc(16);
    entry.writeUInt32LE(at, 12);
    list.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), same, entry.subarray(2), n);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), same, n, data);
    at += 30 + n.length + data.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(22), many = Object.keys(files).length;
  end.set([0x50, 0x4b, 5, 6]); end.writeUInt16LE(many, 8); end.writeUInt16LE(many, 10); end.writeUInt32LE(names.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, names, end]);
}
/** The pack for a version of the game; for one that is not known, that of the newest. */
export function arrowPack(version: string, versions: readonly Version[], more: Record<string, Buffer> = {}): Buffer {
  const { 2: format } = versions.find(([id]) => id === version) ?? versions[0], meta = JSON.parse(fill('', 'resource', format)!);
  meta.pack.description = 'Coordinate ResolvER';
  return zipOf({ 'pack.mcmeta': Buffer.from(JSON.stringify(meta, null, 2) + '\n'), 'pack.png': pngOf(pixelsOf('stone'), WIDE, WIDE), ...Object.fromEntries(Object.keys(ARROWS).map((t) => [`assets/minecraft/textures/block/${t}.png`, pngOf(pixelsOf(t), WIDE, WIDE)])), ...more });
}
/** What another AI is asked, so that it reads the directions out of a screenshot: with the textures of the game that is here, as PNG files in base64. */
export const promptOf = (text: string, textures: Record<string, string>): string => text.replace('{TEXTURES}', () => `{\n${Object.entries(textures).map(([k, v]) => `    '${k}': '${v}',\n`).join('')}}`);
