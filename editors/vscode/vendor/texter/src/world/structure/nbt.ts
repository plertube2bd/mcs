/** Structure files of the game (.nbt): their blocks, and the jigsaw blocks that join them. Nothing of VS Code or the page here. */
import { gunzipSync, inflateSync } from 'node:zlib';
import type { Block } from '../feature/space.ts';
import type { Jigsaw, Template } from './template.ts';

const MOST = 64_000_000;
type Tag = number | bigint | string | Tag[] | Int32Array | Buffer | { [k: string]: Tag };
/** The value of a file in the binary form of NBT, compressed or not. */
export function readNbt(file: Buffer): { [k: string]: Tag } {
  const b = file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file, { maxOutputLength: MOST }) : file[0] === 0x78 ? inflateSync(file, { maxOutputLength: MOST }) : file;
  let at = 0;
  const text = () => { const n = b.readUInt16BE(at); at += 2 + n; return b.toString('utf8', at - n, at); };
  const count = (size: number) => { const n = b.readInt32BE(at); at += 4; if (n < 0 || n * size > b.length - at) throw new Error('length'); return n; };
  const value = (kind: number, deep: number): Tag => {
    if (deep > 512) throw new Error('depth');
    switch (kind) {
      case 1: return b.readInt8(at++);
      case 2: at += 2; return b.readInt16BE(at - 2);
      case 3: at += 4; return b.readInt32BE(at - 4);
      case 4: at += 8; return b.readBigInt64BE(at - 8);
      case 5: at += 4; return b.readFloatBE(at - 4);
      case 6: at += 8; return b.readDoubleBE(at - 8);
      case 7: { const n = count(1); at += n; return b.subarray(at - n, at); }
      case 8: return text();
      case 9: { const of = b[at++], n = count(of ? 1 : 0); return Array.from({ length: n }, () => value(of, deep + 1)); }
      case 10: { const out: { [k: string]: Tag } = {}; for (;;) { const k = b[at++]; if (!k) return out; if (k === undefined) throw new Error('end'); const name = text(); out[name] = value(k, deep + 1); } }
      case 11: { const n = count(4), out = new Int32Array(n); for (let i = 0; i < n; i++, at += 4) out[i] = b.readInt32BE(at); return out; }
      case 12: { const n = count(8); at += n * 8; return []; }
      default: throw new Error('tag ' + kind);
    }
  };
  if (b[at++] !== 10) throw new Error('no compound');
  text();
  return value(10, 0) as { [k: string]: Tag };
}
const isMap = (v: Tag | undefined): v is { [k: string]: Tag } => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Int32Array) && !Buffer.isBuffer(v), list = (v: Tag | undefined): Tag[] => (Array.isArray(v) ? v : []), ints = (v: Tag | undefined): number[] => (v instanceof Int32Array ? [...v] : list(v).map(Number)), str = (v: Tag | undefined, or = '') => (typeof v === 'string' ? v : or);
/** A block as commands write it, such as minecraft:oak_log[axis=x]. */
export function blockOf(text: string): Block {
  const m = /^([^[{]+)(?:\[([^\]]*)\])?/.exec(text.trim()), id = m?.[1] ?? 'air', p = m?.[2] ? Object.fromEntries(m[2].split(',').map((x) => x.split('=').map((y) => y.trim()) as [string, string]).filter((x) => x.length === 2)) : undefined;
  return { id: id.includes(':') ? id : 'minecraft:' + id, ...(p ? { p } : {}) };
}
export function templateOf(file: Buffer): Template {
  const n = readNbt(file), size = ints(n.size), states = (v: Tag | undefined): Block[] => list(v).filter(isMap).map((s) => { const p = isMap(s.Properties) ? s.Properties : isMap(s.properties) ? s.properties : undefined, id = str(s.Name, str(s.id, 'minecraft:air')); return { id: id.includes(':') ? id : 'minecraft:' + id, ...(p && Object.keys(p).length ? { p: Object.fromEntries(Object.entries(p).map(([k, x]) => [k, String(x)])) } : {}) }; });
  const palettes = Array.isArray(n.palettes) && n.palettes.length ? n.palettes.map((p) => states(p)) : [states(n.palette)], blocks: number[] = [], jigsaws: Jigsaw[] = [];
  if (size.length !== 3) throw new Error('size');
  for (const b of list(n.blocks)) {
    if (!isMap(b)) continue;
    const state = Number(b.state), [x, y, z] = ints(b.pos), is = palettes[0][state], nbt = isMap(b.nbt) ? b.nbt : {};
    if (!is || z === undefined) continue;
    if (is.id === 'minecraft:jigsaw') jigsaws.push({ at: [x, y, z], orientation: is.p?.orientation ?? 'north_up', name: full(str(nbt.name, 'empty')), target: full(str(nbt.target, 'empty')), pool: full(str(nbt.pool, 'empty')), joint: str(nbt.joint) || (/^(up|down)_/.test(is.p?.orientation ?? '') ? 'rollable' : 'aligned'), final: blockOf(str(nbt.final_state, 'air')), select: Number(nbt.selection_priority ?? 0), place: Number(nbt.placement_priority ?? 0) });
    blocks.push(state, x, y, z);
  }
  return { size: [size[0], size[1], size[2]], palettes, blocks, jigsaws };
}
const full = (id: string) => (id.includes(':') ? id : 'minecraft:' + id);
