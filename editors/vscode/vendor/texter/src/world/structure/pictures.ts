/** What the flat pictures of StructurER show: a structure from above, and where those of a set are. */
import { colorOf } from '../ground/colors.ts';
import { lookOf } from '../chunks/flora.ts';
import { barOf } from '../feature/fields.ts';
import { isAir, placeOf, type Block } from '../feature/space.ts';
import type { View } from './board.ts';
import type { Piece } from './jigsaw.ts';
import { density, ringAt, type Spot, type Spread } from './spread.ts';
import type { Box } from './template.ts';

/** The blocks that are seen from above, as an image with a pixel for each. */
export interface Above { image: HTMLCanvasElement; x: number; z: number }
const PLANT = [104, 146, 62];
/** `color`: of a block from its texture, if that is known. */
export function aboveOf(blocks: ReadonlyMap<number, Block>, color: (b: Block) => readonly number[] | undefined): Above | undefined {
  const top = new Map<number, { x: number; y: number; z: number; b: Block }>();
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, low = 1e9, high = -1e9;
  for (const [k, b] of blocks) {
    if (isAir(b)) continue;
    const [x, y, z] = placeOf(k), n = (x + 1024) * 2048 + z + 1024, was = top.get(n);
    if (!was || was.y < y) top.set(n, { x, y, z, b });
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y < low) low = y; if (y > high) high = y;
  }
  if (!top.size) return undefined;
  const image = document.createElement('canvas'), w = (image.width = x1 - x0 + 1), h = (image.height = z1 - z0 + 1), g = image.getContext('2d')!, d = g.createImageData(w, h);
  for (const { x, y, z, b } of top.values()) {
    const leaf = /_leaves$|grass$|fern$/.test(b.id), c = color(b) ?? (leaf ? (b.id.endsWith('_leaves') ? lookOf(b.id).color.map((v, i) => (v * [0.6, 0.85, 0.35][i])) : PLANT) : colorOf(b.id)), north = top.get((x + 1024) * 2048 + z - 1 + 1024), light = 0.78 + 0.22 * ((y - low) / Math.max(1, high - low)) + (north ? Math.max(-0.12, Math.min(0.12, (y - north.y) * 0.05)) : 0), at = ((z - z0) * w + x - x0) * 4;
    for (let i = 0; i < 3; i++) d.data[at + i] = c[i] * light;
    d.data[at + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return { image, x: x0, z: z0 };
}
const dashed = (g: CanvasRenderingContext2D, color: string, dash: number[], run: () => void, width = 1.5) => { g.save(); g.strokeStyle = color; g.setLineDash(dash); g.lineWidth = width; run(); g.restore(); };
/** `boxes`: with the frames of the pieces. */
export function drawAbove({ g, per, x, z, x0, z0, x1, z1, w, h }: View, o: { above?: Above; pieces: readonly Piece[]; limits?: Box; boxes: boolean; chosen?: number; grass: boolean; color(p: Piece): string }) {
  g.fillStyle = o.grass ? '#4d6b3a' : '#1c2126';
  g.fillRect(0, 0, w, h);
  // The chunks.
  if (per > 0.4) { g.beginPath(); for (let v = Math.floor(x0 / 16) * 16; v < x1; v += 16) { g.moveTo(x(v), 0); g.lineTo(x(v), h); } for (let v = Math.floor(z0 / 16) * 16; v < z1; v += 16) { g.moveTo(0, z(v)); g.lineTo(w, z(v)); } g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; g.stroke(); }
  if (o.above) { g.imageSmoothingEnabled = per < 1; g.drawImage(o.above.image, x(o.above.x), z(o.above.z), o.above.image.width * per, o.above.image.height * per); }
  const rect = (b: Box) => g.strokeRect(x(b.x0), z(b.z0), (b.x1 - b.x0 + 1) * per, (b.z1 - b.z0 + 1) * per);
  if (o.limits) { const l = o.limits; dashed(g, 'rgba(95,184,214,0.9)', [7, 5], () => rect(l)); }
  if (o.boxes) for (const p of o.pieces) { g.strokeStyle = o.color(p); g.lineWidth = 1.2; rect(p.box); }
  if (o.chosen !== undefined && o.pieces[o.chosen]) { g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; rect(o.pieces[o.chosen].box); }
}

const GOLD = '#ebb95c', LILAC = '#bd8fe0';
export const spotColor = (s: Spread, which: number, many: number) => (many > 1 ? barOf(which) : s.kind === 'concentric_rings' ? LILAC : GOLD);
/** Where they are: the regions with the part in which there may be one, or the rings around the middle of the world. */
export function drawSpread({ g, per, x, z, x0, z0, x1, z1, w, h }: View, s: Spread, spots: readonly Spot[], many: number, near?: Spot) {
  g.fillStyle = '#262924';
  g.fillRect(0, 0, w, h);
  if (s.kind === 'random_spread') {
    const far = s.spacing * 16, part = Math.max(0, s.spacing - s.separation) * 16;
    if (far * per > 3) {
      g.fillStyle = '#2b3838';
      for (let i = Math.floor(x0 / far); i * far < x1; i++) for (let k = Math.floor(z0 / far); k * far < z1; k++) g.fillRect(x(i * far), z(k * far), part * per, part * per);
      g.beginPath();
      for (let v = Math.floor(x0 / far) * far; v <= x1; v += far) { g.moveTo(x(v), 0); g.lineTo(x(v), h); }
      for (let v = Math.floor(z0 / far) * far; v <= z1; v += far) { g.moveTo(0, z(v)); g.lineTo(w, z(v)); }
      g.strokeStyle = 'rgba(200,205,205,0.42)'; g.lineWidth = Math.min(2, far * per * 0.03); g.stroke();
    }
  } else if (s.kind === 'concentric_rings') {
    const last = spots.reduce((n, p) => Math.max(n, p.ring ?? 0), 0);
    for (let i = 0; i <= last; i++) {
      const [a, m, b] = ringAt(s, i), circle = (r: number) => { g.beginPath(); g.arc(x(8), z(8), Math.max(0, r * 16 * per), 0, Math.PI * 2); };
      g.beginPath(); g.arc(x(8), z(8), Math.max(0, b * 16 * per), 0, Math.PI * 2); g.arc(x(8), z(8), Math.max(0, a * 16 * per), 0, Math.PI * 2, true); g.fillStyle = '#2b3134'; g.fill();
      dashed(g, '#5480a6', [8, 6], () => { circle(m); g.stroke(); });
    }
  }
  const r = s.kind === 'concentric_rings' ? Math.max(3, Math.min(9, s.distance * 16 * per * 0.32)) : Math.max(1.6, Math.min(9, s.spacing * 16 * per * 0.056));
  for (const p of spots) {
    const px = x(p.x * 16 + 8), pz = z(p.z * 16 + 8);
    if (px < -20 || pz < -20 || px > w + 20 || pz > h + 20) continue;
    g.beginPath(); g.arc(px, pz, p === near ? r * 1.35 : r, 0, Math.PI * 2);
    g.fillStyle = spotColor(s, p.which, many); g.fill();
    if (r > 4) { g.strokeStyle = p === near ? '#ffffff' : 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(1.5, r * 0.22); g.stroke(); }
  }
  // The middle of the world.
  const cx = x(0), cz = z(0);
  if (cx > -60 && cx < w + 60 && cz > -20 && cz < h + 20) { g.beginPath(); g.arc(cx, cz, 5, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill(); g.font = `15px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'middle'; g.fillText('0, 0', cx + 13, cz - 12); }
}
export { density };
