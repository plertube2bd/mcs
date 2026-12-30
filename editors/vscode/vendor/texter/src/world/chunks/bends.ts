/** How the ground goes along with structures: it rises to what stands on it and makes room for what is in it, as the game does it. Nothing of the page here. */
export interface Bend { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; /** The height of its ground. */ ground: number; way: 'thin' | 'box' | 'bury' | 'capsule' }
/** `joints`: x, height and z of where pieces are joined; `id`: another one for others. */
export interface Bends { id: string; boxes: Bend[]; joints: [number, number, number][] }

const FAR = 12, KERNEL = (() => { const out = new Float32Array(24 * 24 * 24); for (let z = 0; z < 24; z++) for (let x = 0; x < 24; x++) for (let y = 0; y < 24; y++) out[(z * 24 + x) * 24 + y] = Math.exp(-((x - FAR) ** 2 + (y - FAR + 0.5) ** 2 + (z - FAR) ** 2) / 16); return out; })();
function rise(dx: number, dy: number, dz: number, over: number): number {
  const i = dx + FAR, j = dy + FAR, k = dz + FAR;
  if (i < 0 || i >= 24 || j < 0 || j >= 24 || k < 0 || k >= 24) return 0;
  const h = over + 0.5;
  return (-h / Math.sqrt((dx * dx + h * h + dz * dz) / 2) / 2) * KERNEL[(k * 24 + i) * 24 + j];
}
const bury = (x: number, y: number, z: number) => Math.max(0, 1 - Math.hypot(x, y, z) / 6);
/** How much denser the ground is at a place. */
export function bender(b: Bends): (x: number, y: number, z: number) => number {
  let at = NaN, bt = NaN, boxes: Bend[] = [], joints: Bends['joints'] = [];
  return (x, y, z) => {
    if (x !== at || z !== bt) { at = x; bt = z; boxes = b.boxes.filter((o) => x > o.x0 - FAR - 1 && x < o.x1 + FAR + 1 && z > o.z0 - FAR - 1 && z < o.z1 + FAR + 1); joints = b.joints.filter((j) => Math.abs(x - j[0]) <= FAR && Math.abs(z - j[2]) <= FAR); }
    let d = 0;
    for (const o of boxes) {
      const dx = Math.max(0, o.x0 - x, x - o.x1), dz = Math.max(0, o.z0 - z, z - o.z1), over = y - o.ground;
      if (o.way === 'thin') d += rise(dx, over, dz, over) * 0.8;
      else if (o.way === 'box') d += rise(dx, Math.max(0, o.ground - y, y - o.y1), dz, over) * 0.8;
      else if (o.way === 'bury') d += bury(dx, over / 2, dz);
      else d += bury(dx / 2, Math.max(0, o.y0 - y, y - o.y1) / 2, dz / 2) * 0.8;
    }
    for (const j of joints) d += rise(x - j[0], y - j[1], z - j[2], y - j[1]) * 0.4;
    return d;
  };
}
