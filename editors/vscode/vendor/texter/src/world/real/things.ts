/** Blocks that the game draws by itself and not by a model: chests, pots, bells, skulls, banners and portals. As faces of boxes, with the textures of the game. */
import { short } from '../../item/core/data.ts';
import type { Quad } from '../feature/looks.ts';
import type { Block } from '../feature/space.ts';

/** A texture and its size, as its boxes tell it. */
interface Sheet { tex: string; w: number; h: number }
type V = [number, number, number];
/** The six sides of a box as the game unfolds it on a texture from (u, v) on, all in sixteenths of a block. */
function box(s: Sheet, u: number, v: number, [x0, y0, z0]: V, [w, h, d]: V, less = 0): Quad[] {
  const [a, b, c, e, f, g] = [x0 + less, y0 + less, z0 + less, x0 + w - less, y0 + h - less, z0 + d - less], P: V[] = [[e, b, c], [e, f, c], [a, f, c], [a, b, g], [e, b, g], [e, f, g], [a, f, g], [a, b, c]];
  const sides: [number[], number, number, number, number][] = [[[4, 3, 7, 0], u + d, v, u + d + w, v + d], [[1, 2, 6, 5], u + d + w, v + d, u + d + 2 * w, v], [[7, 3, 6, 2], u, v + d, u + d, v + d + h], [[0, 7, 2, 1], u + d, v + d, u + d + w, v + d + h], [[4, 0, 1, 5], u + d + w, v + d, u + 2 * d + w, v + d + h], [[3, 4, 5, 6], u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h]];
  return sides.map(([at, q, r, t, y]) => ({ p: at.flatMap((n) => P[n].map((k) => k / 16)), uv: [t, r, q, r, q, y, t, y].map((k, i) => k / (i % 2 ? s.h : s.w)), tex: s.tex }));
}
/** Turned around the middle, by degrees against the clock as one looks from above. */
function round(all: Quad[], by: number): Quad[] {
  const c = Math.cos((by * Math.PI) / 180), s = Math.sin((by * Math.PI) / 180);
  return all.map((q) => ({ ...q, p: q.p.map((v, i) => { const n = i - (i % 3), x = q.p[n] - 0.5, z = q.p[n + 2] - 0.5; return i % 3 === 1 ? v : i % 3 === 0 ? x * c + z * s + 0.5 : z * c - x * s + 0.5; }) }));
}
const moved = (all: Quad[], by: V) => all.map((q) => ({ ...q, p: q.p.map((v, i) => v + by[i % 3] / 16) }));
const FACING: Record<string, number> = { south: 0, east: 90, north: 180, west: 270 }, entity = (name: string) => `assets/minecraft/textures/entity/${name}.png`;
const SKULLS: Record<string, [string, number]> = { skeleton_skull: ['skeleton/skeleton', 32], skeleton_wall_skull: ['skeleton/skeleton', 32], wither_skeleton_skull: ['skeleton/wither_skeleton', 32], wither_skeleton_wall_skull: ['skeleton/wither_skeleton', 32], zombie_head: ['zombie/zombie', 64], zombie_wall_head: ['zombie/zombie', 64], creeper_head: ['creeper/creeper', 32], creeper_wall_head: ['creeper/creeper', 32], piglin_head: ['piglin/piglin', 64], piglin_wall_head: ['piglin/piglin', 64] };
export function thingOf(b: Block): Quad[] {
  const id = short(b.id), p = b.p ?? {}, turn = FACING[p.facing] ?? 0;
  if (/chest$/.test(id)) {
    const kind = id === 'chest' ? 'normal' : id === 'trapped_chest' ? 'trapped' : id === 'ender_chest' ? 'ender' : id.replace(/^waxed_/, '').replace(/^(?:(\w+)_)?copper_chest$/, (_, age?: string) => (age ? `copper_${age}` : 'copper')), side = p.type === 'left' || p.type === 'right' ? p.type : '', s = { tex: entity(`chest/${kind}${side ? '_' + side : ''}`), w: 64, h: 64 }, x = side === 'left' ? 0 : 1, w = side ? 15 : 14;
    return round([...box(s, 0, 19, [x, 0, 1], [w, 10, 14]), ...box(s, 0, 0, [x, 9, 1], [w, 5, 14], 0.01), ...(side ? box(s, 0, 0, [side === 'left' ? 0 : 15, 7, 15], [1, 4, 1]) : box(s, 0, 0, [7, 7, 15], [2, 4, 1]))], turn);
  }
  if (id === 'bell') { const s = { tex: entity('bell/bell_body'), w: 32, h: 32 }; return [...box(s, 0, 0, [5, 6, 5], [6, 7, 6]), ...box(s, 0, 13, [4, 4, 4], [8, 2, 8])]; }
  if (id === 'decorated_pot') {
    const base = { tex: entity('decorated_pot/decorated_pot_base'), w: 32, h: 32 }, side = { tex: entity('decorated_pot/decorated_pot_side'), w: 16, h: 16 }, sides = box({ ...side }, 0, 0, [1, 0, 1], [14, 16, 14]);
    return round([...sides.slice(2).map((q) => ({ ...q, uv: [15 / 16, 1, 1 / 16, 1, 1 / 16, 0, 15 / 16, 0] })), ...[1 / 16, 1].map((y): Quad => ({ p: [1, y * 16, 1, 1, y * 16, 15, 15, y * 16, 15, 15, y * 16, 1].map((k) => k / 16), uv: [0, 13 / 32, 0, 27 / 32, 14 / 32, 27 / 32, 14 / 32, 13 / 32], tex: base.tex })), ...box(base, 0, 0, [4, 17, 4], [8, 3, 8], 0.1), ...box(base, 0, 5, [5, 16, 5], [6, 1, 6])], turn);
  }
  if (id in SKULLS) { const [tex, h] = SKULLS[id], wall = !!p.facing, s = { tex: entity(tex), w: 64, h }, by = wall ? turn : 180 - (Number(p.rotation ?? 0) * 360) / 16, all = box(s, 0, 0, [4, 0, 4], [8, 8, 8]).map((q) => ({ ...q, p: q.p.map((v, i) => (i % 3 === 1 ? 0.5 - v : i % 3 === 0 ? 1 - v : v)) })); return round(wall ? moved(all, [0, 4, 4]) : all, wall ? turn + 180 : by); }
  if (/_banner$/.test(id)) {
    const wall = /_wall_banner$/.test(id), cloth = { tex: `assets/minecraft/textures/block/${id.replace(/(_wall)?_banner$/, '')}_wool.png`, w: 16, h: 16 }, wood = { tex: entity('banner/banner_base'), w: 64, h: 64 }, flat = (z: number, y: number): Quad[] => box(wood, 0, 0, [1.33, y, z], [13.33, 26.67, 0.67]).map((q, n) => ({ ...q, tex: cloth.tex, uv: n < 2 || n === 2 || n === 4 ? [0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0] : [0, 0, 0, 1, 1, 1, 1, 0] }));
    return wall ? round([...flat(1.3, -13.3), ...box(wood, 0, 42, [1.33, 13, 0.3], [13.33, 1.33, 1.33])], turn) : round([...flat(9, 1.3), ...box(wood, 44, 0, [7.33, 0, 7.33], [1.33, 28, 1.33]), ...box(wood, 0, 42, [1.33, 28, 7.33], [13.33, 1.33, 1.33])], 180 - (Number(p.rotation ?? 0) * 360) / 16 + 180);
  }
  if (id === 'end_portal' || id === 'end_gateway') { const tex = entity('end_portal/end_portal'), uv = [0, 0, 0, 1 / 16, 1 / 16, 1 / 16, 1 / 16, 0]; return id === 'end_portal' ? [{ p: [0, 0.75, 0, 0, 0.75, 1, 1, 0.75, 1, 1, 0.75, 0], uv, tex, flat: true }] : box({ tex, w: 256, h: 256 }, 0, 0, [0, 0, 0], [16, 16, 16]).map((q) => ({ ...q, uv, flat: true })); }
  if (id === 'conduit') return box({ tex: entity('conduit/base'), w: 32, h: 16 }, 0, 0, [5, 5, 5], [6, 6, 6]);
  return [];
}
