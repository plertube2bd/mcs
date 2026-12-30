/** Structure files as they are placed: turned, and joined by their jigsaw blocks. Nothing of the page here. */
import type { Block, Place } from '../feature/space.ts';

/** `orientation`: where its front and its top are, such as north_up. */
export interface Jigsaw { at: Place; orientation: string; name: string; target: string; pool: string; joint: string; final: Block; /** Which are joined first, and whose pieces go on first. */ select: number; place: number }
/** `blocks`: the number in the palette and the place of each, one after the other. */
export interface Template { size: Place; palettes: Block[][]; blocks: number[]; jigsaws: Jigsaw[] }
/** How often it is turned to the right. */
export type Turned = 0 | 1 | 2 | 3;
export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }

export const turnPlace = ([x, y, z]: Place, t: Turned): [number, number, number] => (t === 0 ? [x, y, z] : t === 1 ? [-z, y, x] : t === 2 ? [-x, y, -z] : [z, y, -x]).map((v) => v + 0) as [number, number, number];
const ROUND = ['north', 'east', 'south', 'west'];
export const turnSide = (s: string, t: Turned) => { const i = ROUND.indexOf(s); return i < 0 ? s : ROUND[(i + t) % 4]; };
export const SIDE: Record<string, Place> = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
export const OPPOSITE: Record<string, string> = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' };
export const turnOrientation = (o: string, t: Turned) => o.split('_').map((s) => turnSide(s, t)).join('_');
const kept = new WeakMap<Block, Block[]>();
/** A block with its state, turned. */
export function turnBlock(b: Block, t: Turned): Block {
  if (!t || !b.p) return b;
  let all = kept.get(b);
  if (!all) kept.set(b, (all = []));
  if (all[t]) return all[t];
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.p)) {
    if (ROUND.includes(k)) p[turnSide(k, t)] = v;
    else if (k === 'facing') p[k] = turnSide(v, t);
    else if (k === 'axis') p[k] = t % 2 && v !== 'y' ? (v === 'x' ? 'z' : 'x') : v;
    else if (k === 'rotation') p[k] = String((Number(v) + t * 4) % 16);
    else if (k === 'orientation') p[k] = turnOrientation(v, t);
    else if (k === 'shape' && /_/.test(v) && /(north|south|east|west)/.test(v)) { const m = v.split('_'), up = m[0] === 'ascending', of = (up ? m.slice(1) : m).map((s) => turnSide(s, t)); p[k] = up ? `ascending_${of[0]}` : of.some((s) => s === 'north' || s === 'south') && of.some((s) => s === 'east' || s === 'west') ? [...of].sort((a) => (a === 'north' || a === 'south' ? -1 : 1)).join('_') : of.includes('north') ? 'north_south' : 'east_west'; }
    else p[k] = v;
  }
  return (all[t] = { id: b.id, p });
}
/** The room of a template at a place. */
export function boxOf([w, h, d]: Place, [x, y, z]: Place, t: Turned): Box { const [a, b, c] = turnPlace([Math.max(0, w - 1), Math.max(0, h - 1), Math.max(0, d - 1)], t); return { x0: x + Math.min(0, a), y0: y + Math.min(0, b), z0: z + Math.min(0, c), x1: x + Math.max(0, a), y1: y + Math.max(0, b), z1: z + Math.max(0, c) }; }
export const inside = (b: Box, [x, y, z]: Place) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && z >= b.z0 && z <= b.z1;
export const moved = (b: Box, x: number, y: number, z: number): Box => ({ x0: b.x0 + x, y0: b.y0 + y, z0: b.z0 + z, x1: b.x1 + x, y1: b.y1 + y, z1: b.z1 + z });
export const around = (all: readonly Box[]): Box => all.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), z1: Math.max(a.z1, b.z1) }));
