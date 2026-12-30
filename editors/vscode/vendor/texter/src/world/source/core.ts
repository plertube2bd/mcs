/** What Biome SourcER does with the climates of biomes, without its page: where a new one has room, how one is dragged, and where the names go on the map. */
import { full, short } from '../../item/core/data.ts';
import type { Entry } from '../realm/climate.ts';

/** The parameters as they are listed: the depth comes before the weirdness. */
export const ORDER = [0, 1, 2, 3, 5, 4];
export const LEAST = -2, MOST = 2;
export const round = (v: number) => Math.round(v * 1000) / 1000 + 0;
const held = (v: number) => Math.max(LEAST, Math.min(MOST, v));
export const middleOf = (r: readonly [number, number]) => round((r[0] + r[1]) / 2);
/** A biome of the game by its name, another one by its ID: two packs may have the same name. */
export const nameOf = (id: string) => (full(id).startsWith('minecraft:') ? short(full(id)).replace(/^.*\//, '').split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : id);
export const isId = (v: string) => /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(v);

/** The parts of an area that can be dragged: all of it, or the sides at the least or the greatest value of the axes. */
export interface Grip { x: -1 | 0 | 1; y: -1 | 0 | 1 }
/** The area after it, or a side of it, was dragged by so much. */
export function dragged(ranges: Entry['ranges'], axes: readonly number[], grip: Grip, by: readonly [number, number]): Entry['ranges'] {
  const side = [grip.x, grip.y], all = !grip.x && !grip.y;
  return ranges.map((r, i): [number, number] => {
    const n = axes.indexOf(i), to = (v: number) => round(Math.round(v * 100) / 100);
    if (n < 0) return r;
    if (all) { const d = Math.max(LEAST - r[0], Math.min(MOST - r[1], to(r[0] + by[n]) - r[0])); return [round(r[0] + d), round(r[1] + d)]; }
    if (side[n] < 0) return [Math.min(r[1], held(to(r[0] + by[n]))), r[1]];
    if (side[n] > 0) return [r[0], Math.max(r[0], held(to(r[1] + by[n])))];
    return r;
  });
}

/** The climate for one more biome: of the places on the map that farthest from all others, so that it can be seen. */
export function roomFor(entries: readonly Entry[], axes: readonly number[], still: readonly number[]): number[] {
  const all = entries.map((e) => ({ e, fixed: e.ranges.reduce((s, r, i) => s + (axes.includes(i) ? 0 : gap(r, still[i]) ** 2), 0) + e.offset ** 2 }));
  let most = -1, best = [...still];
  for (const near of [0, 0.2, 0.4, 0.6, 0.8]) for (const u of near ? [-near, 0, near] : [0]) for (const v of near ? [-near, 0, near] : [0]) {
    const at = [...still];
    at[axes[0]] = u;
    at[axes[1]] = v;
    const least = Math.min(...all.map(({ e, fixed }) => fixed + gap(e.ranges[axes[0]], u) ** 2 + gap(e.ranges[axes[1]], v) ** 2), 9);
    if (least > most + 1e-9) { most = least; best = at; }
  }
  return best.map(round);
}
const gap = (r: readonly [number, number], v: number) => Math.max(0, r[0] - v, v - r[1]);

/** What a map shows: from where to where it goes to the right and up. */
export type View = [[number, number], [number, number]];
/** How far one can see beyond the least and the greatest value, and how near. */
const EDGE = 2.2, NEAR = 0.05;
const inside = ([a, b]: [number, number]): [number, number] => { const span = Math.max(NEAR, Math.min(2 * EDGE, b - a)), from = Math.max(-EDGE, Math.min(EDGE - span, (a + b - span) / 2)); return [from, from + span]; };
/** The view so many times as near, with the same place below the mouse. */
export const zoomed = (view: View, by: number, at: readonly [number, number]): View => view.map(([a, b], i) => { const span = Math.max(NEAR, Math.min(2 * EDGE, (b - a) / by)), part = (at[i] - a) / (b - a); return inside([at[i] - part * span, at[i] + (1 - part) * span]); }) as View;
export const panned = (view: View, by: readonly [number, number]): View => view.map(([a, b], i) => inside([a + by[i], b + by[i]])) as View;
/** The lines of a scale: not more than about eight. */
export const stepOf = (span: number) => [0.01, 0.02, 0.05, 0.1, 0.2, 0.5].find((s) => span / s <= 8.5) ?? 1;

/** Where the name of each kind of cell has the most room: the middle of the cell that is farthest from another kind, and how wide the row is there. */
export function namesOn(cells: ArrayLike<number>, n: number, m: number): { kind: number; x: number; y: number; wide: number; /** Where it ends below that. */ low: number }[] {
  const far = new Int32Array(n * m), best = new Map<number, { far: number; at: number }>(), at = (i: number, j: number, k: number) => (i < 0 || j < 0 || i >= n || j >= m || cells[j * n + i] !== k ? 0 : far[j * n + i]);
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const k = cells[j * n + i]; far[j * n + i] = 1 + Math.min(at(i - 1, j, k), at(i, j - 1, k), at(i - 1, j - 1, k), at(i + 1, j - 1, k)); }
  for (let j = m - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = cells[j * n + i], c = j * n + i; far[c] = Math.min(far[c], 1 + Math.min(at(i + 1, j, k), at(i, j + 1, k), at(i + 1, j + 1, k), at(i - 1, j + 1, k))); }
  for (let c = 0; c < n * m; c++) { const b = best.get(cells[c]); if (!b || far[c] > b.far) best.set(cells[c], { far: far[c], at: c }); }
  return [...best].filter(([k]) => k >= 0).map(([kind, b]) => {
    const j = Math.floor(b.at / n);
    let from = b.at % n, to = from;
    while (from > 0 && cells[j * n + from - 1] === kind) from--;
    while (to < n - 1 && cells[j * n + to + 1] === kind) to++;
    let low = j + 1;
    while (low < m && cells[low * n + Math.floor((from + to) / 2)] === kind) low++;
    return { kind, x: (from + to + 1) / 2, y: j + 0.5, wide: to - from + 1, low };
  });
}
