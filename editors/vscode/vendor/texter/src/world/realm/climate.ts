/** Which biome is where: by the climate of a place, as the game finds it, and the other sources of biomes. Nothing of the page here. */
import { compareVersions, full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import type { At } from '../density/evaluate.ts';

/** The parameters of a climate, in the order in which they are compared here, and the functions of the router they come from. */
export const PARAMETERS = ['temperature', 'humidity', 'continentalness', 'erosion', 'weirdness', 'depth'] as const;
export type Parameter = (typeof PARAMETERS)[number];
export const FROM: Record<Parameter, string> = { temperature: 'temperature', humidity: 'vegetation', continentalness: 'continents', erosion: 'erosion', weirdness: 'ridges', depth: 'depth' };
/** A biome and where it is: from and to of each parameter, and how far it stands back everywhere. */
export interface Entry { biome: string; ranges: [number, number][]; offset: number }

/** The game compares whole numbers. */
const whole = (v: number) => Math.trunc(Math.fround(v) * 10000);
export const rangeOf = (v: Val | undefined): [number, number] => (Array.isArray(v) ? [num(v[0]) ?? 0, num(v[1]) ?? num(v[0]) ?? 0] : [num(v) ?? 0, num(v) ?? 0]);
export const entryOf = (v: Val): Entry => { const o = isObj(v) ? v : {}, p = isObj(o.parameters) ? o.parameters : {}; return { biome: full(typeof o.biome === 'string' ? o.biome : 'minecraft:plains'), ranges: PARAMETERS.map((k) => rangeOf(p[k])), offset: num(p.offset) ?? 0 }; };
export const jsonOf = (e: Entry): Obj => ({ biome: e.biome, parameters: { ...Object.fromEntries(PARAMETERS.map((k, i) => [k, e.ranges[i][0] === e.ranges[i][1] ? e.ranges[i][0] : [...e.ranges[i]]])), offset: e.offset } });

interface Node { low: Float64Array; high: Float64Array; parts?: Node[]; index: number }
const SPACE = 7;
/** The entries as the tree the game looks them up in: of those that are as near, it is the same one that is found. */
export class Climates {
  private readonly root?: Node;
  private last?: Node;
  constructor(readonly entries: readonly Entry[]) {
    const leaves = entries.map((e, index): Node => {
      // As in the game, the depth comes before the weirdness, and the offset is one more of them.
      const r = [0, 1, 2, 3, 5, 4].map((i) => e.ranges[i]);
      return { low: Float64Array.from([...r.map((x) => whole(x[0])), whole(e.offset)]), high: Float64Array.from([...r.map((x) => whole(x[1])), whole(e.offset)]), index };
    });
    if (leaves.length) this.root = build(leaves);
  }
  /** The number of the entry that is nearest to a climate, or -1. `values`: in the order of `PARAMETERS`. */
  find(values: ArrayLike<number>): number {
    if (!this.root) return -1;
    const at = [values[0], values[1], values[2], values[3], values[5], values[4], 0].map(whole);
    return (this.last = search(this.root, at, this.last)).index;
  }
}
function distance(n: Node, at: number[]): number {
  let sum = 0;
  for (let i = 0; i < SPACE; i++) { const over = at[i] - n.high[i], under = n.low[i] - at[i], d = over > 0 ? over : under > 0 ? under : 0; sum += d * d; }
  return sum;
}
function search(n: Node, at: number[], best: Node | undefined): Node {
  if (!n.parts) return n;
  let least = best ? distance(best, at) : Infinity, found = best;
  for (const p of n.parts) {
    const d = distance(p, at);
    if (least <= d) continue;
    const leaf = search(p, at, found), e = leaf === p ? d : distance(leaf, at);
    if (least <= e) continue;
    least = e;
    found = leaf;
  }
  return found!;
}
const around = (parts: Node[]): Node => {
  const low = new Float64Array(SPACE).fill(Infinity), high = new Float64Array(SPACE).fill(-Infinity);
  for (const p of parts) for (let i = 0; i < SPACE; i++) { low[i] = Math.min(low[i], p.low[i]); high[i] = Math.max(high[i], p.high[i]); }
  return { low, high, parts, index: -1 };
};
const middle = (n: Node, i: number) => Math.trunc((n.low[i] + n.high[i]) / 2);
function build(nodes: Node[]): Node {
  if (nodes.length === 1) return nodes[0];
  if (nodes.length <= 10) {
    const far = new Map(nodes.map((n) => [n, Array.from({ length: SPACE }, (_, i) => Math.abs(middle(n, i))).reduce((a, b) => a + b, 0)]));
    return around([...nodes].sort((a, b) => far.get(a)! - far.get(b)!));
  }
  let least = Infinity, by = -1, split: Node[] = [], list = nodes;
  for (let i = 0; i < SPACE; i++) {
    list = sorted(list, i, false);
    const parts = pieces(list), cost = parts.reduce((sum, p) => sum + p.low.reduce((a, l, k) => a + Math.abs(p.high[k] - l), 0), 0);
    if (least <= cost) continue;
    least = cost;
    by = i;
    split = parts;
  }
  return around(sorted(split, by, true).map((p) => build(p.parts!)));
}
/** By their middles along a parameter, and along those after it where they are the same. */
function sorted(nodes: Node[], first: number, plain: boolean): Node[] {
  const value = (n: Node, i: number) => { const v = middle(n, i); return plain ? Math.abs(v) : v; };
  return [...nodes].sort((a, b) => { for (let k = 0; k < SPACE; k++) { const i = (first + k) % SPACE, d = value(a, i) - value(b, i); if (d) return d; } return 0; });
}
function pieces(nodes: Node[]): Node[] {
  const size = Math.trunc(10 ** Math.floor(Math.log(nodes.length - 0.01) / Math.log(10))), out: Node[] = [];
  for (let i = 0; i < nodes.length; i += size) out.push(around(nodes.slice(i, i + size)));
  return out;
}

// ---- the lists of the game ----------------------------------------------------------------------------------

export interface Reports { biomes: string[]; ranges: (number | number[])[][]; lists: Record<string, { s: string; rows?: string | string[]; other?: (number | string)[][] }[]> }
const cache = new Map<string, Entry[]>();
/** One of the lists the game has built in, such as minecraft:overworld, as it is in a version. */
export function listOf(reports: Reports, name: string, version: string): Entry[] | undefined {
  const all = reports.lists[short(full(name))]?.filter((x) => compareVersions(x.s, version) <= 0), last = all?.at(-1);
  if (!all || !last) return undefined;
  const id = `${short(full(name))} ${last.s}`;
  let made = cache.get(id);
  if (made) return made;
  let rows: string[] = [];
  const split = (text: string) => text.match(/.{7}/gs) ?? [];
  for (const { rows: now, other } of all) {
    if (now) rows = typeof now === 'string' ? split(now) : [...now];
    // From behind, so that the numbers of those before stay right.
    for (const [from, gone, text] of [...(other ?? [])].reverse()) rows.splice(from as number, gone as number, ...split(text as string));
  }
  const at = (c: string) => { const n = c.charCodeAt(0); return n - 48 - (n > 92 ? 1 : 0); };
  made = rows.map((r) => ({ biome: 'minecraft:' + reports.biomes[at(r[0])], ranges: reports.ranges.map((list, i) => rangeOf(list[at(r[i + 1])] as Val)), offset: Number(r.slice(8, -1)) || 0 }));
  cache.set(id, made);
  return made;
}

// ---- where the biomes are ------------------------------------------------------------------------------------

export interface Places {
  /** The biome of a place, or of its surface when there is no height. */
  at(x: number, y: number | undefined, z: number): string;
  /** The climate of a place, in the order of `PARAMETERS`. */
  climate(x: number, y: number | undefined, z: number): number[];
  /** The number of the entry it comes from, of those with climates. */
  entry(x: number, y: number | undefined, z: number): number;
}
/** `climates`: those of a source of the kind multi_noise; `functions`: of the router, by their names there; `tagged`: the biomes of a tag. */
export function placesOf(source: Val | undefined, climates: Climates | undefined, functions: (name: string) => At, tagged: (tag: string) => string[]): Places {
  const o = isObj(source) ? source : {}, kind = typeof o.type === 'string' ? short(full(o.type)) : '', f = PARAMETERS.map((k) => functions(FROM[k]));
  // Biomes are places of four blocks.
  const q = (v: number) => Math.floor(v / 4) * 4, surface = PARAMETERS.indexOf('depth');
  const climate = (x: number, y: number | undefined, z: number) => f.map((at, i) => (y === undefined && i === surface ? 0 : at(q(x), y === undefined ? 0 : q(y), q(z))));
  const entry = (x: number, y: number | undefined, z: number) => climates?.find(climate(x, y, z)) ?? -1;
  const none = 'minecraft:the_void';
  let at: Places['at'] = () => none;
  if (kind === 'fixed') { const b = typeof o.biome === 'string' ? full(o.biome) : none; at = () => b; }
  if (kind === 'checkerboard') {
    const list = (Array.isArray(o.biomes) ? o.biomes.map(String) : typeof o.biomes === 'string' ? [o.biomes] : []).flatMap((x) => (x.startsWith('#') ? tagged(full(x.slice(1))) : [full(x)])), size = 2 ** Math.min(30, (num(o.scale) ?? 2) + 4), n = list.length;
    if (n) at = (x, _, z) => list[(((Math.floor(x / size) + Math.floor(z / size)) % n) + n) % n];
  }
  if (kind === 'the_end') {
    const erosion = f[PARAMETERS.indexOf('erosion')];
    at = (x, y, z) => {
      const a = Math.floor(x / 16), b = Math.floor(z / 16);
      if (a * a + b * b <= 4096) return 'minecraft:the_end';
      const v = erosion((a * 2 + 1) * 8, y === undefined ? 64 : q(y), (b * 2 + 1) * 8);
      return 'minecraft:' + (v > 0.25 ? 'end_highlands' : v >= -0.0625 ? 'end_midlands' : v < -0.21875 ? 'small_end_islands' : 'end_barrens');
    };
  }
  if (kind === 'multi_noise' && climates?.entries.length) at = (x, y, z) => climates.entries[entry(x, y, z)].biome;
  return { at, climate, entry };
}
/** The same, but asked for each place of four blocks only once. */
export function remembering(at: (x: number, y: number, z: number) => string): (x: number, y: number, z: number) => string {
  let all = new Map<number, string>();
  return (x, y, z) => {
    const a = Math.floor(x / 4), b = Math.floor(y / 4), c = Math.floor(z / 4), id = ((a + 2 ** 20) * 2 ** 21 + c + 2 ** 20) * 2 ** 11 + b + 2 ** 10;
    let v = all.get(id);
    if (v === undefined) { if (all.size > 400_000) all = new Map(); all.set(id, (v = at(x, y, z))); }
    return v;
  };
}
