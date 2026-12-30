/** Joins the pieces of a structure by their jigsaw blocks, in the order and with the random numbers of the game. */
import { full } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { listOf } from '../feature/numbers.ts';
import type { Place } from '../feature/space.ts';
import { Rng } from './random.ts';
import { around, boxOf, inside, moved, OPPOSITE, SIDE, turnOrientation, turnPlace, type Box, type Jigsaw, type Template, type Turned } from './template.ts';

const EMPTY = 'minecraft:empty';
/** One entry of a pool as it is written, and whether it lies on the ground, however that goes. */
export type Element = Obj;
export const kindOf = (e: Val | undefined) => (isObj(e) && typeof e.element_type === 'string' ? e.element_type.replace(/^minecraft:/, '').replace(/_pool_element$/, '') : '');
export const rigid = (e: Element) => e.projection !== 'terrain_matching';
/** What a pool and a template are; undefined for one that is not known, or not yet. */
export interface Sources { pool(id: string): Obj | undefined; template(id: string): Template | undefined }
export interface Piece {
  element: Element; at: Place; turned: Turned; box: Box;
  /** How far it is from the first one, and the piece and the place it is joined to that at. */
  depth: number; from?: number; joint?: Place; pool: string;
  /** How far its ground is above its bottom. */
  ground: number;
}
export interface Assembled { pieces: Piece[]; /** Why it does not go on. */ missing: Set<string>; /** The place it begins at. */ middle: Place; /** How many joints had a pool, and how many of these stayed open. */ joints: number; open: number; limits?: Box }
type Loose = Jigsaw;

/** The jigsaw blocks of each file, for each way it is turned. */
const turnedOf = new WeakMap<Template, Loose[][]>();
const sides = new Map<string, string[]>(), sidesOf = (o: string) => { let s = sides.get(o); if (!s) sides.set(o, (s = o.split('_'))); return s; };
export class Assembler {
  readonly missing = new Set<string>();
  constructor(private readonly from: Sources) {}
  private poolOf(id: string): { all: Element[]; fallback: string } | undefined {
    if (id === EMPTY) return { all: [], fallback: EMPTY };
    const p = this.from.pool(id);
    if (!p) { this.missing.add('pool ' + id); return undefined; }
    let k = this.pools.get(p);
    if (!k) this.pools.set(p, (k = { all: listOf(p.elements).filter(isObj).flatMap((e) => (isObj(e.element) ? Array<Element>(Math.max(1, Math.min(150, num(e.weight) ?? 1))).fill(e.element) : [])), fallback: typeof p.fallback === 'string' ? full(p.fallback) : EMPTY }));
    return k;
  }
  private readonly pools = new WeakMap<Obj, { all: Element[]; fallback: string }>();
  private templateOf(e: Element): Template | undefined {
    if (typeof e.location !== 'string') return undefined;
    const t = this.from.template(full(e.location));
    if (!t) this.missing.add('template ' + full(e.location));
    return t;
  }
  boxOf(e: Element, at: Place, t: Turned): Box {
    const kind = kindOf(e);
    if (kind === 'list') { const all = listOf(e.elements).filter(isObj).filter((x) => kindOf(x) !== 'empty').map((x) => this.boxOf(x, at, t)); return all.length ? around(all) : boxOf([1, 1, 1], at, t); }
    return boxOf(kind === 'feature' ? [1, 1, 1] : this.templateOf(e)?.size ?? [1, 1, 1], at, t);
  }
  /** The jigsaw blocks of an entry in the order they are tried in. */
  jigsaws(e: Element, at: Place, t: Turned, r: Rng): Loose[] {
    const kind = kindOf(e);
    if (kind === 'list') { const first = listOf(e.elements).find(isObj); return first ? this.jigsaws(first, at, t, r) : []; }
    if (kind === 'feature') return [{ at, orientation: 'down_south', name: 'minecraft:bottom', target: EMPTY, pool: EMPTY, joint: 'rollable', final: { id: 'minecraft:air' }, select: 0, place: 0 }];
    const own = this.templateOf(e);
    if (!own) return [];
    let all = turnedOf.get(own);
    if (!all) turnedOf.set(own, (all = []));
    const here = (all[t] ??= own.jigsaws.map((j) => ({ ...j, at: turnPlace(j.at, t) as Place, orientation: turnOrientation(j.orientation, t) }))), out = r.shuffled(here);
    if (out.some((j) => j.select)) out.sort((a, b) => b.select - a.select);
    return at[0] || at[1] || at[2] ? out.map((j) => ({ ...j, at: [j.at[0] + at[0], j.at[1] + at[1], j.at[2] + at[2]] as Place })) : out;
  }
  private readonly heights = new Map<string, number>();
  private highest(pool: string): number { const p = this.poolOf(pool); if (!p) return 0; let v = this.heights.get(pool); if (v === undefined) this.heights.set(pool, (v = this.highestOf(p))); return v; }
  private highestOf(p: { all: Element[] }): number { return Math.max(0, ...[...new Set(p.all)].filter((e) => kindOf(e) !== 'empty').map((e) => { const b = this.boxOf(e, [0, 0, 0], 0); return b.y1 - b.y0 + 1; })); }

  /**
   * `ground`: the first height with air, for what lies on it; `project`: the first piece does. `limits`: how far from the
   * middle they may be, to the sides and up and down. `alias`: which pool is meant by a name.
   */
  assemble(r: Rng, o: { start: string; size: number; at: Place; ground: number; project: boolean; hack: boolean; jigsaw?: string; limits: [number, number]; bounds?: [number, number]; alias?: (id: string) => string; /** The first height with air at a place, where the ground is not the same everywhere. */ heightAt?: (x: number, z: number) => number }): Assembled {
    const { missing } = this, alias = o.alias ?? ((x: string) => x), none = (): Assembled => ({ pieces: [], missing, middle: o.at, joints: 0, open: 0 }), front = (j: Loose) => sidesOf(j.orientation)[0];
    const turned = r.int(4) as Turned, begin = alias(o.start), pool = this.poolOf(begin), element = pool?.all.length ? pool.all[r.int(pool.all.length)] : undefined;
    if (!element || kindOf(element) === 'empty') return none();
    let at = o.at, by: Place = [0, 0, 0];
    if (o.jigsaw) { const j = this.jigsaws(element, o.at, turned, r).find((x) => x.name === o.jigsaw); if (!j && missing.size) return none(); if (!j) return none(); by = [j.at[0] - o.at[0], j.at[1] - o.at[1], j.at[2] - o.at[2]]; at = [at[0] - by[0], at[1] - by[1], at[2] - by[2]]; }
    let box = this.boxOf(element, at, turned);
    if (missing.size) return none();
    const mx = Math.floor((box.x0 + box.x1) / 2), mz = Math.floor((box.z0 + box.z1) / 2), y = o.project ? o.at[1] + (o.heightAt?.(mx, mz) ?? o.ground) : at[1], up = y - (box.y0 + 1);
    box = moved(box, 0, up, 0);
    const first: Piece = { element, at: [at[0], at[1] + up, at[2]], turned, box, depth: 0, pool: begin, ground: 1 }, pieces = [first], my = y + by[1], [far, high] = o.limits;
    const limits: Box = { x0: mx - far, y0: Math.max(my - high, o.bounds?.[0] ?? -1e9), z0: mz - far, x1: mx + far, y1: Math.min(my + high, o.bounds?.[1] ?? 1e9), z1: mz + far };
    let joints = 0, open = 0;
    if (o.size > 0) {
      /** Where there may be pieces: in a box, but not where there are some already. */
      interface Free { in: Box; not: Box[] }
      const waiting: { piece: number; free: Free; place: number }[] = [];
      const fits = (f: Free, b: Box) => b.x0 >= f.in.x0 && b.y0 >= f.in.y0 && b.z0 >= f.in.z0 && b.x1 <= f.in.x1 && b.y1 <= f.in.y1 && b.z1 <= f.in.z1 && !f.not.some((n) => n.x0 <= b.x1 && n.x1 >= b.x0 && n.y0 <= b.y1 && n.y1 >= b.y0 && n.z0 <= b.z1 && n.z1 >= b.z0);
      const go = (index: number, free: Free) => {
        const piece = pieces[index], stiff = rigid(piece.element), low = piece.box.y0;
        let within: Free | undefined;
        each: for (const j of this.jigsaws(piece.element, piece.at, piece.turned, r)) {
          const f = front(j), way = SIDE[f], next: Place = [j.at[0] + way[0], j.at[1] + way[1], j.at[2] + way[2]], high = j.at[1] - low, id = alias(j.pool), pool = this.poolOf(id);
          if (!pool) continue;
          if (!pool.all.length && id !== EMPTY) continue;
          const other = this.poolOf(pool.fallback);
          if (!other) continue;
          if (id !== EMPTY) joints++;
          const room = inside(piece.box, next) ? (within ??= { in: piece.box, not: [] }) : free;
          const all = [...(piece.depth !== o.size ? r.shuffled(pool.all) : []), ...r.shuffled(other.all)];
          for (const e of all) {
            if (kindOf(e) === 'empty') break;
            for (const t of r.shuffled([0, 1, 2, 3] as Turned[])) {
              const own = this.jigsaws(e, [0, 0, 0], t, r), b1 = this.boxOf(e, [0, 0, 0], t);
              const tall = !o.hack || !own.some((k) => j.target === k.name) || b1.y1 - b1.y0 + 1 > 16 ? 0 : Math.max(0, ...own.map((k) => { const s = SIDE[front(k)]; if (!inside(b1, [k.at[0] + s[0], k.at[1] + s[1], k.at[2] + s[2]])) return 0; const q = alias(k.pool), p = this.poolOf(q); return p ? Math.max(this.highest(q), this.highest(p.fallback)) : 0; }));
              for (const k of own) {
                if (f !== OPPOSITE[front(k)] || (j.joint !== 'rollable' && sidesOf(j.orientation)[1] !== sidesOf(k.orientation)[1]) || j.target !== k.name) continue;
                const p: Place = [next[0] - k.at[0], next[1] - k.at[1], next[2] - k.at[2]], b2 = this.boxOf(e, p, t), flat = rigid(e), step = high - k.at[1] + way[1];
                const to = stiff && flat ? low + step : (o.heightAt?.(j.at[0], j.at[2]) ?? o.ground) - k.at[1], lift = to - b2.y0;
                let b = moved(b2, 0, lift, 0);
                if (tall > 0) b = { ...b, y1: Math.max(b.y1, b.y0 + Math.max(tall + 1, b.y1 - b.y0)) };
                if (!fits(room, b)) continue;
                room.not.push(b);
                pieces.push({ element: e, at: [p[0], p[1] + lift, p[2]], turned: t, box: b, depth: piece.depth + 1, from: index, joint: j.at, pool: id, ground: flat ? piece.ground - step : 1 });
                if (piece.depth + 1 <= o.size) { const at = waiting.findIndex((w) => w.place < j.place), entry = { piece: pieces.length - 1, free: room, place: j.place }; if (at < 0) waiting.push(entry); else waiting.splice(at, 0, entry); }
                continue each;
              }
            }
          }
          if (id !== EMPTY) open++;
          if (pieces.length > 4000) return;
        }
      };
      go(0, { in: limits, not: [box] });
      while (waiting.length && !missing.size && pieces.length <= 4000) { const w = waiting.shift()!; go(w.piece, w.free); }
    }
    return { pieces, missing, middle: [mx, my, mz], joints, open, limits };
  }
}
/** Which pool each name means, chosen by chance where there are several. */
export function aliases(v: Val | undefined, r: Rng): (id: string) => string {
  const to = new Map<string, string>(), pick = (list: Val | undefined): Val | undefined => { const all = listOf(list).filter(isObj), sum = all.reduce((n, x) => n + (num(x.weight) ?? 1), 0); if (!sum) return undefined; let at = r.int(sum); for (const x of all) { at -= num(x.weight) ?? 1; if (at < 0) return x.data; } return undefined; };
  const add = (all: Val | undefined) => { for (const a of listOf(all)) { if (!isObj(a)) continue; const kind = String(a.type ?? '').replace(/^minecraft:/, ''), put = (x: Val | undefined) => { if (typeof a.alias === 'string' && typeof x === 'string') to.set(full(a.alias), full(x)); }; if (kind === 'direct') put(a.target); else if (kind === 'random') put(pick(a.targets)); else if (kind === 'random_group') add(pick(a.groups)); } };
  add(v);
  return (id) => to.get(id) ?? id;
}
