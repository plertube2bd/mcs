/** What processors make of the blocks of a structure file, as the game does. Nothing of the page here. */
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { listOf } from '../feature/numbers.ts';
import { AIR, isAir, stateOf, tagged, type Block, type Place } from '../feature/space.ts';
import { placeSeed, Rng } from './random.ts';
import { turnBlock, turnPlace, type Template, type Turned } from './template.ts';

export interface Placed { at: Place; is: Block; /** Where it is in the file, not turned. */ own: Place }
export interface Scene {
  /** What is there before; for what lies on the ground, the first height with air. */
  there(p: Place): Block; ground: number; /** The same for each place, where it is not flat. */ groundAt?(x: number, z: number): number;
  /** Whether a block is in a tag. */
  tag(tag: string, b: Block): boolean;
}
export const listFrom = (v: Val | undefined): Obj[] => (Array.isArray(v) ? v : isObj(v) ? listOf(v.processors) : []).filter(isObj);
export const typeOf = (p: Val | undefined) => (isObj(p) && typeof p.processor_type === 'string' ? short(p.processor_type) : '');

const inSet = (v: Val | undefined, b: Block, s: Scene): boolean => (typeof v === 'string' ? (v.startsWith('#') ? s.tag(full(v.slice(1)), b) : full(v) === b.id) : listOf(v).some((x) => inSet(x, b, s)));
const same = (v: Val | undefined, b: Block) => { const s = stateOf(v); return !!s && s.id === b.id && Object.entries(s.p ?? {}).every(([k, x]) => (b.p?.[k] ?? x) === x); };
/** Whether a rule test is true for a block; it takes random numbers only where the game does. */
export function test(v: Val | undefined, b: Block, y: number, r: Rng, s: Scene): boolean {
  if (!isObj(v)) return true;
  switch (short(String(v.predicate_type ?? 'always_true'))) {
    case 'always_true': return true;
    case 'block_match': return full(String(v.block)) === b.id;
    case 'blockstate_match': return same(v.block_state, b);
    case 'tag_match': return s.tag(full(String(v.tag ?? '').replace(/^#/, '')), b);
    case 'random_block_match': return full(String(v.block)) === b.id && r.float() < (num(v.probability) ?? 0);
    case 'random_blockstate_match': return same(v.block_state, b) && r.float() < (num(v.probability) ?? 0);
    case 'all_of': return listOf(v.rules).every((x) => test(x, b, y, r, s));
    case 'any_of': return listOf(v.rules).some((x) => test(x, b, y, r, s));
    case 'not': return !test(v.rule, b, y, r, s);
    case 'height_match': return y >= (num(v.min_inclusive) ?? -1e9) && y <= (num(v.max_inclusive) ?? 1e9);
    default: return false;
  }
}
/** Whether the test of the place is true, which is about how far one is from the beginning of the piece. */
function far(v: Val | undefined, p: Place, pivot: Place, r: Rng): boolean {
  const kind = isObj(v) ? short(String(v.predicate_type ?? 'always_true')) : 'always_true';
  if (!isObj(v) || kind === 'always_true') return true;
  const d = p.map((x, i) => Math.abs(x - pivot[i])), long = kind === 'linear_pos' ? d[0] + d[1] + d[2] : d['xyz'.indexOf(String(v.axis ?? 'y'))], n = (k: string) => num(v[k]) ?? 0, [a, b] = [n('min_dist'), n('max_dist')], t = Math.max(0, Math.min(1, (long - a) / (b - a || 1)));
  return r.float() <= n('min_chance') + (n('max_chance') - n('min_chance')) * t;
}
const BLACKSTONE: Record<string, string> = { cobblestone: 'blackstone', mossy_cobblestone: 'blackstone', stone: 'polished_blackstone', stone_bricks: 'polished_blackstone_bricks', mossy_stone_bricks: 'polished_blackstone_bricks', cobblestone_stairs: 'blackstone_stairs', mossy_cobblestone_stairs: 'blackstone_stairs', stone_stairs: 'polished_blackstone_stairs', stone_brick_stairs: 'polished_blackstone_brick_stairs', mossy_stone_brick_stairs: 'polished_blackstone_brick_stairs', cobblestone_slab: 'blackstone_slab', mossy_cobblestone_slab: 'blackstone_slab', smooth_stone_slab: 'polished_blackstone_slab', stone_slab: 'polished_blackstone_slab', stone_brick_slab: 'polished_blackstone_brick_slab', mossy_stone_brick_slab: 'polished_blackstone_brick_slab', stone_brick_wall: 'polished_blackstone_brick_wall', mossy_stone_brick_wall: 'polished_blackstone_brick_wall', cobblestone_wall: 'blackstone_wall', mossy_cobblestone_wall: 'blackstone_wall', chiseled_stone_bricks: 'chiseled_polished_blackstone', cracked_stone_bricks: 'cracked_polished_blackstone_bricks', iron_bars: 'iron_chain' };
const WAYS = ['north', 'east', 'south', 'west'];
/** Older stones, with moss, cracks and holes. */
function aged(b: Block, moss: number, r: Rng): Block | undefined {
  const id = short(b.id), one = (l: Block[]) => l[r.int(l.length)], stairs = (id: string): Block => ({ id: 'minecraft:' + id, p: { facing: WAYS[r.int(4)], half: r.int(2) ? 'top' : 'bottom' } }), either = (a: Block[], c: Block[]) => (r.float() < moss ? one(c) : one(a)), is = (id: string): Block => ({ id: 'minecraft:' + id });
  if (id === 'stone_bricks' || id === 'stone' || id === 'chiseled_stone_bricks') return r.float() >= 0.5 ? undefined : either([is('cracked_stone_bricks'), stairs('stone_brick_stairs')], [is('mossy_stone_bricks'), stairs('mossy_stone_brick_stairs')]);
  if (/_stairs$/.test(id)) return r.float() >= 0.5 ? undefined : either([is('stone_slab'), is('stone_brick_slab')], [{ ...b, id: 'minecraft:mossy_stone_brick_stairs' }, is('mossy_stone_brick_slab')]);
  if (/_slab$/.test(id)) return r.float() < moss ? { ...b, id: 'minecraft:mossy_stone_brick_slab' } : undefined;
  if (/_wall$/.test(id)) return r.float() < moss ? { ...b, id: 'minecraft:mossy_stone_brick_wall' } : undefined;
  return id === 'obsidian' && r.float() < 0.15 ? is('crying_obsidian') : undefined;
}
/** What becomes of one block; nothing when it is left out. */
export function processed(p: Obj, b: Placed, pivot: Place, s: Scene): Placed | undefined {
  const r = () => new Rng(placeSeed(...b.at));
  switch (typeOf(p)) {
    case 'rule': { const dice = r(), there = s.there(b.at); for (const x of listOf(p.rules)) if (isObj(x) && test(x.input_predicate, b.is, b.at[1], dice, s) && test(x.location_predicate, there, b.at[1], dice, s) && far(x.position_predicate, b.at, pivot, dice)) { const to = stateOf(x.output_state); return to ? { ...b, is: to } : b; } return b; }
    case 'block_rot': return (p.rottable_blocks === undefined || inSet(p.rottable_blocks, b.is, s)) && !(r().float() <= (num(p.integrity) ?? 1)) ? undefined : b;
    case 'block_ignore': return listOf(p.blocks).some((x) => stateOf(x)?.id === b.is.id) ? undefined : b;
    case 'protected_blocks': return inSet(p.value, s.there(b.at), s) ? undefined : b;
    case 'gravity': return { ...b, at: [b.at[0], (s.groundAt?.(b.at[0], b.at[2]) ?? s.ground) + (num(p.offset) ?? 0) + b.own[1], b.at[2]] };
    case 'block_age': { const to = aged(b.is, num(p.mossiness) ?? 0, r()); return to ? { ...b, is: to } : b; }
    case 'blackstone_replace': { const to = BLACKSTONE[short(b.is.id)]; return to ? { ...b, is: { ...b.is, id: 'minecraft:' + to } } : b; }
    case 'lava_submerged_block': return s.there(b.at).id === 'minecraft:lava' && /stairs|slab|wall|bars|fence|chest/.test(b.is.id) ? { ...b, is: { id: 'minecraft:lava' } } : b;
    default: return b;
  }
}
/** All blocks of a template at a place, after its processors. `legacy`: air in the file is left out. */
export function place(t: Template, at: Place, turned: Turned, list: readonly Obj[], s: Scene, o: { legacy?: boolean; ground?: boolean; pivot?: Place; palette?: number; keep?: boolean } = {}): Placed[] {
  const palette = t.palettes[o.palette ?? 0] ?? t.palettes[0], pivot = o.pivot ?? at, joints = new Map(t.jigsaws.map((j) => [j.at.join(), j.final])), all: Placed[] = [], from: Placed[] = [], capped = list.filter((p) => typeOf(p) === 'capped');
  for (let i = 0; i < t.blocks.length; i += 4) {
    const own: Place = [t.blocks[i + 1], t.blocks[i + 2], t.blocks[i + 3]], [x, y, z] = turnPlace(own, turned);
    let is = palette[t.blocks[i]] ?? AIR;
    if (is.id === 'minecraft:structure_block' || is.id === 'minecraft:structure_void') continue;
    if (is.id === 'minecraft:jigsaw' && !o.keep) { is = joints.get(own.join()) ?? AIR; if (is.id === 'minecraft:structure_void') continue; }
    const first: Placed = { at: [x + at[0], y + at[1], z + at[2]], is, own };
    let b: Placed | undefined = first;
    for (const p of list) { if (!b) break; b = processed(p, b, pivot, s); }
    if (b && o.ground) b = { ...b, at: [b.at[0], (s.groundAt?.(b.at[0], b.at[2]) ?? s.ground) - 1 + own[1], b.at[2]] };
    if (!b || (o.legacy && isAir(b.is))) continue;
    all.push(b); from.push(first);
  }
  // These change only so many of all blocks, wherever they are.
  for (const c of capped) {
    const r = new Rng(placeSeed(...at)), limit = typeof c.limit === 'number' ? c.limit : isObj(c.limit) ? (num(c.limit.min_inclusive) ?? num(c.limit.value) ?? 1) + r.int(Math.max(1, (num(c.limit.max_inclusive) ?? num(c.limit.min_inclusive) ?? 1) - (num(c.limit.min_inclusive) ?? 1) + 1)) : 1;
    if (!isObj(c.delegate)) continue;
    let done = 0;
    for (const i of r.shuffled(all.map((_, n) => n))) { if (done >= limit) break; const to = processed(c.delegate, all[i], pivot, s); if (to && to.is !== all[i].is && (to.is.id !== all[i].is.id || JSON.stringify(to.is.p) !== JSON.stringify(all[i].is.p))) { all[i] = to; done++; } }
  }
  return turned ? all.map((b) => ({ ...b, is: turnBlock(b.is, turned) })) : all;
}
/** Whether a block is in a tag, by their names: for where the tags of the game are not known. Those of a kind have its name in the plural. */
export function likeTag(tag: string, b: Block): boolean { const t = short(tag), id = short(b.id), one = t.replace(/ies$/, 'y').replace(/s$/, ''); return /^(logs|leaves|dirt|sand|ice)$|_ore_replaceables$/.test(t) ? tagged(tag, b) : id === one || id.endsWith('_' + one); }
