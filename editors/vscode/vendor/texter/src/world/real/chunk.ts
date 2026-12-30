/** The chunks that the game itself has made, as its region files have them. Nothing of the page here. */

/** `ids`: of each block its number among the states, by y, z and x; nothing where the section is all of one. */
export interface Section { ids?: Uint16Array; one: number; sky?: Uint8Array; lamp?: Uint8Array; biomes?: Uint8Array; biome: string[] }
export interface Decoded { x: number; z: number; /** By their height in sections. */ sections: Map<number, Section>; low: number; high: number; /** The highest section whose light of the sky is written: above it all is bright. */ lit: number }
/** The names of block states, each with a number. */
export class States {
  readonly names: string[] = ['minecraft:air'];
  private readonly by = new Map<string, number>([['minecraft:air', 0]]);
  of(name: string): number { let n = this.by.get(name); if (n === undefined) { n = this.names.length; this.names.push(name); this.by.set(name, n); } return n; }
}
type Tag = number | string | Uint8Array | Tag[] | { [k: string]: Tag } | undefined;
const TEXT = new TextDecoder(), WANTED = new Set(['sections', 'xPos', 'zPos', 'Status', 'status', 'Level']);
/** The binary form of NBT, where longs stay as they are; at its top only what is wanted. */
export function readTag(b: Uint8Array): { [k: string]: Tag } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 0;
  const text = () => { const n = v.getUint16(at); at += 2 + n; return TEXT.decode(b.subarray(at - n, at)); };
  const skip = (t: number) => {
    switch (t) {
      case 1: at++; break; case 2: at += 2; break; case 3: case 5: at += 4; break; case 4: case 6: at += 8; break;
      case 7: at += 4 + v.getInt32(at); break; case 8: at += 2 + v.getUint16(at); break;
      case 9: { const of = b[at], n = v.getInt32(at + 1); at += 5; for (let i = 0; i < n; i++) skip(of); break; }
      case 10: for (;;) { const k = b[at++]; if (!k) return; at += 2 + v.getUint16(at); skip(k); }
      case 11: at += 4 + v.getInt32(at) * 4; break; case 12: at += 4 + v.getInt32(at) * 8; break;
      default: throw new Error(`tag ${t}`);
    }
  };
  const value = (t: number): Tag => {
    switch (t) {
      case 1: return v.getInt8(at++); case 2: at += 2; return v.getInt16(at - 2); case 3: at += 4; return v.getInt32(at - 4); case 8: return text();
      case 7: { const n = v.getInt32(at); at += 4 + n; return b.subarray(at - n, at); }
      case 9: { const of = b[at], n = v.getInt32(at + 1), out: Tag[] = []; at += 5; for (let i = 0; i < n; i++) out.push(value(of)); return out; }
      case 10: { const out: { [k: string]: Tag } = {}; for (;;) { const k = b[at++]; if (!k) return out; const name = text(); out[name] = value(k); } }
      case 12: { const n = v.getInt32(at) * 8; at += 4 + n; return b.subarray(at - n, at); }
      default: skip(t); return undefined;
    }
  };
  if (b[at++] !== 10) throw new Error('no compound');
  text();
  const out: { [k: string]: Tag } = {};
  for (;;) { const k = b[at++]; if (!k) return out; const name = text(); if (WANTED.has(name)) out[name] = value(k); else skip(k); }
}
const isMap = (v: Tag): v is { [k: string]: Tag } => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array);
/** A state as it is written here: with its properties in the order of the alphabet. */
function nameOf(t: Tag): string {
  if (typeof t === 'string') return t;
  if (!isMap(t)) return 'minecraft:air';
  const id = String(t[''] ?? t.id ?? t.Name ?? 'minecraft:air'), p = isMap(t.properties) ? t.properties : isMap(t.Properties) ? t.Properties : undefined, keys = p ? Object.keys(p).sort() : [];
  return keys.length ? `${id}[${keys.map((k) => `${k}=${String(p![k])}`).join()}]` : id;
}
/** Numbers of so many bits, as many of them in each long as there is room for. */
export function unpack(data: Uint8Array, bits: number, count: number, to: Uint16Array | Uint8Array, map?: ArrayLike<number>) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), per = Math.floor(64 / bits), mask = 2 ** bits - 1;
  for (let i = 0, at = 0; i < count; at += 8) {
    const high = v.getUint32(at), low = v.getUint32(at + 4);
    for (let k = 0; k < per && i < count; k++, i++) {
      const s = k * bits, n = (s >= 32 ? high >>> (s - 32) : s + bits <= 32 ? low >>> s : (low >>> s) | (high << (32 - s))) & mask;
      to[i] = map ? map[n] : n;
    }
  }
}
export function decode(raw: Uint8Array, states: States): Decoded {
  const tag = readTag(raw), top = isMap(tag.Level) ? tag.Level : tag, sections = new Map<number, Section>();
  let low = Infinity, high = -Infinity, lit = -Infinity;
  for (const s of Array.isArray(top.sections) ? top.sections : []) {
    if (!isMap(s)) continue;
    const y = Number(s.Y), blocks = isMap(s.block_states) ? s.block_states : undefined, biomes = isMap(s.biomes) ? s.biomes : undefined, sky = s.SkyLight instanceof Uint8Array ? s.SkyLight : undefined, lamp = s.BlockLight instanceof Uint8Array ? s.BlockLight : undefined;
    if (sky) lit = Math.max(lit, y);
    if (!blocks) { if (sky || lamp) sections.set(y, { one: 0, biome: ['minecraft:plains'], sky, lamp }); continue; }
    const map = (Array.isArray(blocks.palette) ? blocks.palette : []).map((t) => states.of(nameOf(t)));
    const is: Section = { one: map[0] ?? 0, biome: (Array.isArray(biomes?.palette) ? biomes.palette : []).map((t) => nameOf(t)), sky, lamp };
    if (blocks.data instanceof Uint8Array && map.length > 1) unpack(blocks.data, Math.max(4, Math.ceil(Math.log2(map.length))), 4096, (is.ids = new Uint16Array(4096)), map);
    if (biomes?.data instanceof Uint8Array && is.biome.length > 1) unpack(biomes.data, Math.ceil(Math.log2(is.biome.length)), 64, (is.biomes = new Uint8Array(64)));
    sections.set(y, is);
    low = Math.min(low, y); high = Math.max(high, y);
  }
  return { x: Number(top.xPos), z: Number(top.zPos), sections, low, high, lit };
}
/** What a region file has of a chunk: how it is packed, and that. `file`: its bytes from the start. */
export async function inflate(packed: Uint8Array): Promise<Uint8Array> {
  const kind = packed[0], body = packed.subarray(1);
  if (kind === 3) return body;
  const out = new Response(new Blob([body as BlobPart]).stream().pipeThrough(new DecompressionStream(kind === 1 ? 'gzip' : 'deflate')));
  return new Uint8Array(await out.arrayBuffer());
}
