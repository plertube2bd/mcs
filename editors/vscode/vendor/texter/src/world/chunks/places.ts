/** Heights in a world: where its ground is, whether it has a roof, and where there is room to stand. Nothing of the page here. */
import type { At } from '../density/evaluate.ts';

/** From where to where there is something in a world, and how high its sea is. */
export interface Reach { low: number; high: number; sea?: number; /** About where its ground is, if that is not at its sea. */ ground?: number }
/** About where the ground of a world is. */
export const surfaceAt = ({ low, high, sea, ground }: Reach) => ground ?? (sea !== undefined && sea > low && sea < high ? sea : (low + high) / 2);
/** How high the ground is at a place, about; below it there would be nothing to see. */
export function floorAt(at: At, x: number, z: number, { low, high }: Reach): number { let y = high - 1; while (y > low && !(at(x, y, z) > 0)) y -= 4; return Math.max(low, y + 4); }
/** How much further one goes from high up. */
export const liftOf = (y: number, reach: Reach) => Math.max(2, 1 + ((y - surfaceAt(reach)) / 8) * 0.55);
/** Whether there is ground at the top of most of a world, as in the Nether: from above there would be only that to see. */
export function roofedAt(at: At, { high }: Reach): boolean {
  let solid = 0;
  for (let i = 0; i < 25; i++) if (at((i % 5) * 97 - 194, high - 4, Math.floor(i / 5) * 97 - 194) > 0) solid++;
  return solid > 12;
}
/** The middle of the highest cave at a place, or near it when there is hardly room: the place is moved there. */
export function gapOf(at: At, place: { x: number; z: number }, { low, high }: Reach): number {
  let best = { size: 0, x: place.x, y: Math.round((low + high) / 2), z: place.z };
  for (let n = 0; n < 40 && best.size < 28; n++) {
    const x = place.x + Math.round(Math.cos(n * 2.4) * n * 6), z = place.z + Math.round(Math.sin(n * 2.4) * n * 6);
    let from: number | undefined;
    for (let y = low; y < high; y += 2) {
      if (at(x, y, z) > 0) { if (from !== undefined && y - from > best.size) best = { size: y - from, x, y: Math.round((from + y) / 2), z }; from = undefined; } else from ??= y;
    }
  }
  Object.assign(place, { x: best.x, z: best.z });
  return best.y;
}
