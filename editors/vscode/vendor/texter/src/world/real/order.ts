/** The faces of a chunk one can see through, the farthest first, as the game draws them: ice before the water behind it would hide it. Nothing of the page here. */
import { SIZE } from './mesh.ts';

export class Order {
  /** The middle of each face, and which side of a block it is, from 1; 0 for those that are seen from both sides. */
  private readonly at: Float32Array;
  private readonly side: Uint8Array;
  readonly count: number;
  constructor(data: Uint8Array) {
    const n = (this.count = data.length / SIZE / 4), u = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.at = new Float32Array(n * 3); this.side = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this.side[i] = data[i * SIZE * 4 + 18];
      for (let k = 0; k < 3; k++) { let sum = 0; for (let c = 0; c < 4; c++) sum += u.getUint16((i * 4 + c) * SIZE + k * 2, true); this.at[i * 3 + k] = sum / 4 / (k === 1 ? 32 : 1024) - 8; }
    }
  }
  /** The corners to draw, from a place in the chunk; those that turn their back are left out. */
  from(x: number, y: number, z: number): Uint32Array {
    const { at, side, count } = this, me = [x, y, z], far = new Float32Array(count), seen: number[] = [];
    for (let i = 0; i < count; i++) {
      const s = side[i], p = i * 3;
      // Up, down, east, west, south, north.
      if (s) { const f = s - 1, k = f >> 1 === 0 ? 1 : f >> 1 === 1 ? 0 : 2, d = me[k] - at[p + k]; if (f & 1 ? d > 0 : d < 0) continue; }
      far[i] = (at[p] - x) ** 2 + (at[p + 1] - y) ** 2 + (at[p + 2] - z) ** 2;
      seen.push(i);
    }
    seen.sort((a, b) => far[b] - far[a]);
    const out = new Uint32Array(seen.length * 6);
    seen.forEach((i, n) => { const a = i * 4, o = n * 6; out[o] = a; out[o + 1] = a + 1; out[o + 2] = a + 2; out[o + 3] = a; out[o + 4] = a + 2; out[o + 5] = a + 3; });
    return out;
  }
}
/** When one has moved so far they are sorted anew: near ones at each block, far ones less often. */
export const stepAt = (far: number) => Math.max(1, Math.min(16, far / 16));
