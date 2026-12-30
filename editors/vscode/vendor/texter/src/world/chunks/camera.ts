/** From where a world in 3D is seen. Nothing of the page here. */
import type { Turn } from '../webview/turn.ts';

export interface Camera { x: number; y: number; z: number }
/** How wide one sees, as in the game: 70 degrees from top to bottom. */
export const LENS = 1 / Math.tan((70 * Math.PI) / 360);
/** The way one looks: to the right, up, and against it. */
const axesOf = ({ yaw, pitch }: Turn) => { const cy = Math.cos(yaw), sy = -Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return [[cy, 0, -sy], [-sy * sp, cp, -cy * sp], [sy * cp, sp, cy * cp]] as const; };
/** Where one is who looks at a place from so far away. */
export function backOf(place: Camera, turn: Turn, away: number): Camera { const [, , Z] = axesOf(turn); return { x: place.x + Z[0] * away, y: place.y + Z[1] * away, z: place.z + Z[2] * away }; }
/** How far one goes along x and z who goes to the right and ahead, as one looks. */
export const strideOf = ({ yaw }: Turn, right: number, ahead: number): [number, number] => [right * Math.cos(yaw) + ahead * Math.sin(yaw), right * Math.sin(yaw) - ahead * Math.cos(yaw)];
export function sightOf(turn: Turn, aspect: number, end: number, near = 0.1, lens = LENS): Float32Array {
  const [X, Y, Z] = axesOf(turn), a = (end + near) / (near - end), b = (2 * end * near) / (near - end);
  return new Float32Array([0, 1, 2].flatMap((i) => [(lens / aspect) * X[i], lens * Y[i], a * Z[i], -Z[i]]).concat([0, 0, b, 0]));
}
/** Whether something of a box can be in the picture. */
export function seenBox(view: Float32Array, low: readonly number[], high: readonly number[]): boolean {
  const out = [0, 0, 0, 0, 0];
  for (let c = 0; c < 8; c++) {
    const p = [c & 1 ? high[0] : low[0], c & 2 ? high[1] : low[1], c & 4 ? high[2] : low[2]], at = (r: number) => view[r] * p[0] + view[4 + r] * p[1] + view[8 + r] * p[2] + view[12 + r], x = at(0), y = at(1), w = at(3);
    if (x < -w) out[0]++; if (x > w) out[1]++; if (y < -w) out[2]++; if (y > w) out[3]++; if (w < 0) out[4]++;
  }
  return !out.includes(8);
}
