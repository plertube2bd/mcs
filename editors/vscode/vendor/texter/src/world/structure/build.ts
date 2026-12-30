/** A structure as it stands in the world: its pieces, and their blocks. Nothing of the page here. */
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { listOf } from '../feature/numbers.ts';
import { AIR, isAir, keyOf, placeOf, type Block, type Place } from '../feature/space.ts';
import { aliases, Assembler, kindOf, rigid, type Assembled, type Element, type Piece, type Sources } from './jigsaw.ts';
import { listFrom, place, type Scene } from './processors.ts';
import { placeSeed, Rng, startOf } from './random.ts';
import { around, moved, type Box, type Template, type Turned } from './template.ts';

export interface Library extends Sources {
  processors(id: string): Val | undefined;
  tag(tag: string, b: Block): boolean;
  /** The blocks of a placed feature around where it is placed; undefined when it cannot be shown. */
  feature?(v: Val | undefined, seed: number): ReadonlyMap<number, Block> | undefined;
  /** All structure files there are. */
  names(): string[];
}
/** What `type` a structure has, and whether its pieces are joined by jigsaw blocks. */
export const typeOf = (v: Val | undefined) => (isObj(v) && typeof v.type === 'string' ? short(v.type) : '');
export const isJigsaw = (v: Obj) => ['jigsaw', 'village', 'bastion_remnant', 'pillager_outpost'].includes(typeOf(v));
/** Those that are made by the game alone: there is nothing to show. */
export const byGame = (v: Obj) => ['buried_treasure', 'desert_pyramid', 'end_city', 'fortress', 'jungle_temple', 'mineshaft', 'ocean_monument', 'stronghold', 'swamp_hut', 'woodland_mansion'].includes(typeOf(v));
export interface Made { pieces: Piece[]; missing: Set<string>; joints: number; open: number; middle: Place; limits?: Box; /** It stands on the ground, whose first height with air is 0. */ ground: boolean; /** The first height with air at a place of the real ground. */ heightAt?: (x: number, z: number) => number }
/** Where a structure really stands: the chunk it begins in, and its ground beside the corner of that. */
export interface Site { x: number; z: number; heightAt(x: number, z: number): number; /** The same, but of the ground below water. */ floorAt(x: number, z: number): number }
const heightIn = (v: Val | undefined): number => { if (!isObj(v)) return 0; const one = isObj(v.value) ? v.value : isObj(v.min_inclusive) ? v.min_inclusive : v; return num(one.absolute) ?? (one.above_bottom !== undefined ? -64 + (num(one.above_bottom) ?? 0) : one.below_top !== undefined ? 319 - (num(one.below_top) ?? 0) : 0); };
/** The height that a structure begins at, chosen as the game does. */
function startIn(v: Val | undefined, r: Rng): number { if (!isObj(v) || !/uniform$/.test(String(v.type ?? ''))) return heightIn(v); const low = heightIn(isObj(v.min_inclusive) ? v.min_inclusive : 0), high = heightIn(isObj(v.max_inclusive) ? v.max_inclusive : 0); return high > low ? low + r.int(high - low + 1) : low; }
export const reachOf = (v: Val | undefined): [number, number] => (isObj(v) ? [num(v.horizontal) ?? 80, num(v.vertical) ?? 4064] : [num(v) ?? 80, num(v) ?? 80]);
/** The pieces of a structure for a seed. `start`: another pool that it begins with, and how deep it goes, for a pool by itself. */
export function assemble(json: Obj, lib: Library, seed: bigint, site?: Site): Made {
  const r = startOf(seed, site?.x ?? 0, site?.z ?? 0);
  if (!isJigsaw(json)) return single(json, lib, r, site);
  const project = typeof json.project_start_to_heightmap === 'string', y = site ? startIn(json.start_height, r) : heightIn(json.start_height), pad = json.dimension_padding, under = typeof pad === 'number' ? pad : isObj(pad) ? num(pad.bottom) ?? 0 : 0, over = typeof pad === 'number' ? pad : isObj(pad) ? num(pad.top) ?? 0 : 0;
  // On the ground its first height with air is 0 here; below it the heights are those of the world.
  const a: Assembled = new Assembler(lib).assemble(r, { start: full(String(json.start_pool ?? 'empty')), size: Math.max(0, Math.min(20, num(json.size) ?? 1)), at: [0, project ? y : y, 0], ground: 0, project, hack: json.use_expansion_hack === true, jigsaw: typeof json.start_jigsaw_name === 'string' ? full(json.start_jigsaw_name) : undefined, limits: reachOf(json.max_distance_from_center), ...(project ? {} : { bounds: [-64 + under, 319 - over] as [number, number] }), alias: aliases(json.pool_aliases, new Rng(site ? placeSeed(site.x * 16, y, site.z * 16) ^ new Rng(seed).long() : seed ^ 0x5bd1e995n)), ...(site ? { heightAt: site.heightAt } : {}) });
  return { ...a, ground: project, ...(site ? { heightAt: site.heightAt } : {}) };
}
/** One entry of a pool, or a structure file, by itself. */
export function alone(element: Element, lib: Library, turned: Turned = 0, at: Place = [0, 0, 0]): Made {
  const a = new Assembler(lib), box = a.boxOf(element, at, turned);
  return { pieces: [{ element, at, turned, box, depth: 0, pool: '', ground: 1 }], missing: a.missing, joints: 0, open: 0, middle: at, ground: false };
}
const file = (location: string, processors: Obj[] = [], more: Obj = {}): Element => ({ element_type: 'minecraft:single_pool_element', location: full(location), processors: processors as Val, projection: 'rigid', ...more });
/** The structures of the game that are not of pools, but of files. */
function single(json: Obj, lib: Library, r: Rng, site?: Site): Made {
  const kind = typeOf(json), parts: { e: Element; at: Place; turned?: Turned }[] = [], names = (x: RegExp) => lib.names().filter((n) => x.test(n)), one = (l: string[]) => l[r.int(l.length)], turned = r.int(4) as Turned;
  let ground = true;
  if (kind === 'igloo') {
    parts.push({ e: file('igloo/top'), at: [0, -1, 0] });
    if (r.double() < 0.5) { const n = r.int(8) + 4; parts.push({ e: file('igloo/bottom'), at: [0, -3 - n * 3 + 2, -2] }); for (let i = 0; i < n - 1; i++) parts.push({ e: file('igloo/middle'), at: [2, -3 - i * 3 + 2, 4] }); }
  } else if (kind === 'shipwreck') { const l = names(json.is_beached === true ? /^minecraft:shipwreck\/(?!sideways|upsidedown)/ : /^minecraft:shipwreck\//); if (l.length) parts.push({ e: file(one(l)), at: [0, 0, 0], turned }); } else if (kind === 'nether_fossil') { const l = names(/^minecraft:nether_fossils\/fossil_/); ground = false; if (l.length) parts.push({ e: file(one(l)), at: [0, 0, 0], turned }); } else if (kind === 'ocean_ruin') {
    const big = r.float() <= (num(json.large_probability) ?? 0), rot = (integrity: number): Obj[] => [{ processor_type: 'minecraft:block_rot', integrity }];
    if (json.biome_temp === 'warm') { const l = names(big ? /underwater_ruin\/big_warm_/ : /underwater_ruin\/warm_/); if (l.length) parts.push({ e: file(one(l), rot(big ? 0.9 : 0.8)), at: [0, 0, 0], turned }); } else {
      const l = names(big ? /underwater_ruin\/big_brick_/ : /underwater_ruin\/brick_/), n = l.length ? one(l) : undefined;
      if (n) for (const [k, i] of [['brick', big ? 0.9 : 0.8], ['cracked', 0.7], ['mossy', 0.5]] as const) parts.push({ e: file(n.replace('brick_', k + '_'), rot(i)), at: [0, 0, 0], turned });
    }
  } else if (kind === 'ruined_portal') {
    const all = listOf(json.setups).filter(isObj), sum = all.reduce((n, x) => n + (num(x.weight) ?? 1), 0);
    let at = r.float() * sum, s: Obj = all[0] ?? {};
    for (const x of all) { at -= num(x.weight) ?? 1; if (at < 0) { s = x; break; } }
    const l = names(r.float() < 0.05 ? /ruined_portal\/giant_portal_/ : /ruined_portal\/portal_/), rule = (block: string, probability: number, to: string): Obj => ({ input_predicate: { predicate_type: 'minecraft:random_block_match', block, probability }, location_predicate: { predicate_type: 'minecraft:always_true' }, output_state: { Name: to } });
    if (l.length) parts.push({ e: file(one(l), [{ processor_type: 'minecraft:rule', rules: [rule('minecraft:gold_block', 0.3, 'minecraft:air'), rule('minecraft:lava', s.placement === 'on_ocean_floor' ? 1 : 0.2, 'minecraft:magma_block'), rule('minecraft:netherrack', 0.07, 'minecraft:magma_block')] }, { processor_type: 'minecraft:block_age', mossiness: num(s.mossiness) ?? 0.2 }, ...(s.replace_with_blackstone === true ? [{ processor_type: 'minecraft:blackstone_replace' }] : [])] as Obj[]), at: [0, s.placement === 'partly_buried' ? -3 : 0, 0], turned });
    ground = s.placement !== 'in_nether' && s.placement !== 'underground';
  }
  const a = new Assembler(lib), pieces = parts.map(({ e, at, turned = 0 }, i): Piece => ({ element: e, at, turned, box: a.boxOf(e, at, turned), depth: i ? 1 : 0, ...(i ? { from: 0 } : {}), pool: '', ground: 1 }));
  if (site && pieces.length) {
    // On the ground of its middle, or on that of the sea; what is within the ground has its own height.
    const b = around(pieces.map((p) => p.box)), mx = (b.x0 + b.x1) >> 1, mz = (b.z0 + b.z1) >> 1, wet = kind === 'shipwreck' ? json.is_beached !== true : kind === 'ocean_ruin' || (kind === 'ruined_portal' && listOf(json.setups).some((s) => isObj(s) && s.placement === 'on_ocean_floor')), up = ground ? (wet ? site.floorAt(mx, mz) : site.heightAt(mx, mz)) : kind === 'nether_fossil' ? site.floorAt(mx, mz) : Math.max(-50, site.floorAt(mx, mz) - 25);
    for (const p of pieces) { p.at = [p.at[0], p.at[1] + up, p.at[2]]; p.box = moved(p.box, 0, up, 0); }
  }
  return { pieces, missing: a.missing, joints: 0, open: 0, middle: [0, 0, 0], ground };
}
export interface Shown { blocks: Map<number, Block>; /** Of each piece, how many blocks it has. */ counts: number[] }
export interface Way { /** How deep, and no deeper. */ depth?: number; /** Without what processors do. */ raw?: boolean; /** Jigsaw blocks as they are. */ keep?: boolean; seed?: number; /** Another list of processors for all. */ processors?: Obj[] }
/** The blocks of all pieces, one after the other, as the game places them. */
export function blocksOf(m: Made, lib: Library, way: Way = {}): Shown {
  const blocks = new Map<number, Block>(), counts: number[] = [], stone: Block = { id: 'minecraft:stone' }, grass: Block = { id: 'minecraft:grass_block' };
  const high = m.heightAt, down = (p: Place) => p[1] - (high ? high(p[0], p[2]) : 0);
  const scene: Scene = { ground: 0, ...(high ? { groundAt: high } : {}), there: (p) => blocks.get(keyOf(...p)) ?? (m.ground ? (down(p) < 0 ? (down(p) === -1 ? grass : stone) : AIR) : AIR), tag: lib.tag };
  const lay = (e: Element, p: Piece): number => {
    const kind = kindOf(e);
    if (kind === 'list') return listOf(e.elements).filter(isObj).reduce((n, x) => n + lay({ ...x, projection: e.projection }, p), 0);
    if (kind === 'feature') { const f = lib.feature?.(e.feature, way.seed ?? 0); let n = 0; if (f) for (const [k, b] of f) { const [x, y, z] = placeOf(k); if (isAir(b)) continue; blocks.set(keyOf(x + p.at[0], y + (rigid(e) || !m.ground ? p.at[1] : high ? high(p.at[0], p.at[2]) : 0), z + p.at[2]), b); n++; } return n; }
    const t = typeof e.location === 'string' ? lib.template(full(e.location)) : undefined;
    if (!t) return 0;
    const list = way.raw ? [] : way.processors ?? listFrom(typeof e.processors === 'string' ? lib.processors(full(e.processors)) : e.processors), all = place(t, p.at, p.turned, list, scene, { legacy: kind === 'legacy_single', ground: m.ground && !rigid(e), keep: way.keep, palette: t.palettes.length > 1 ? Math.abs(way.seed ?? 0) % t.palettes.length : 0 });
    let n = 0;
    for (const b of all) { if (Math.max(...b.at.map(Math.abs)) >= 1000) continue; blocks.set(keyOf(...b.at), b.is); if (!isAir(b.is)) n++; }
    return n;
  };
  for (const p of m.pieces) counts.push(way.depth !== undefined && p.depth > way.depth ? 0 : lay(p.element, p));
  return { blocks, counts };
}
/** One layer of grass around what stands on the ground, and what is seen below where it goes deeper. */
export function groundOf(blocks: ReadonlyMap<number, Block>, pieces: readonly Piece[], more = 4): [Place, Block][] {
  if (!pieces.length) return [];
  const b = around(pieces.map((p) => p.box)), out: [Place, Block][] = [], grass: Block = { id: 'minecraft:grass_block' }, dirt: Block = { id: 'minecraft:dirt' };
  for (let x = Math.max(-200, b.x0 - more); x <= Math.min(200, b.x1 + more); x++) for (let z = Math.max(-200, b.z0 - more); z <= Math.min(200, b.z1 + more); z++) {
    const at = blocks.get(keyOf(x, -1, z));
    if (at === undefined) out.push([[x, -1, z], grass]); else if (isAir(at)) for (let y = -2; y > -40; y--) { const d = blocks.get(keyOf(x, y, z)); if (d === undefined) { out.push([[x, y, z], dirt]); break; } if (!isAir(d)) break; }
  }
  return out;
}
/** What a piece is called: its file, or its feature. */
export function nameOf(e: Element): string { const kind = kindOf(e); return kind === 'list' ? listOf(e.elements).filter(isObj).map((x) => nameOf(x)).join(' + ') : kind === 'feature' ? short(typeof e.feature === 'string' ? e.feature : typeOf(e.feature) || 'feature') : kind === 'empty' ? 'Empty' : typeof e.location === 'string' ? short(full(e.location)) : '?'; }
/** Many of them: how many pieces they have, and how often each is in one. */
export function statsOf(json: Obj, lib: Library, from: number, ms = 250): { runs: number; pieces: [number, number, number]; depth: number; size: [number, number, number]; each: { name: string; pool: string; mean: number; share: number }[]; open: number } | undefined {
  const by = new Map<string, { pool: string; n: number; runs: number }>(), until = performance.now() + ms, many: number[] = [], size = [0, 0, 0];
  let runs = 0, depth = 0, open = 0, missing = false;
  for (; runs < 200 && (runs < 3 || performance.now() < until); runs++) {
    const m = assemble(json, lib, BigInt(from + runs * 7919));
    // All that is missing is asked for at once.
    if (m.missing.size) { missing = true; continue; }
    if (missing) continue;
    many.push(m.pieces.length);
    open += m.open;
    if (!m.pieces.length) continue;
    const b = around(m.pieces.map((p) => p.box)), seen = new Set<string>();
    [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0].forEach((v, i) => { size[i] += v + 1; });
    for (const p of m.pieces) { depth = Math.max(depth, p.depth); const name = nameOf(p.element); let o = by.get(name); if (!o) by.set(name, (o = { pool: p.pool, n: 0, runs: 0 })); o.n++; if (!seen.has(name)) { seen.add(name); o.runs++; } }
  }
  if (missing || !many.length) return undefined;
  return { runs, pieces: [Math.min(...many), many.reduce((a, b) => a + b, 0) / runs, Math.max(...many)], depth, size: size.map((v) => v / runs) as [number, number, number], open: open / runs, each: [...by].map(([name, o]) => ({ name, pool: o.pool, mean: o.n / runs, share: o.runs / runs })).sort((a, b) => b.mean - a.mean) };
}
export type { Path, Template };
