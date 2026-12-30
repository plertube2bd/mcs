/** Pictures of density functions: a cut through the world, as values or as ground and air. */

/** Which way the cut goes: seen from the south, from the west, or from above. */
export type Plane = 'xy' | 'zy' | 'xz';
/** What is in the middle, and how many blocks are seen from the top to the bottom. */
export interface Cut { plane: Plane; x: number; y: number; z: number; size: number }
export const AIR = [130, 170, 204], SOLID = [138, 116, 92];
/** What became ground, and what is ground no more. */
export const MORE = [104, 168, 88], LESS = [206, 108, 96];
const LOW: number[][] = [[42, 52, 66], [36, 142, 212]], HIGH: number[][] = [[74, 68, 64], [186, 144, 62]];
/** Blue below 0, golden above it, and the darker the nearer to it. */
export function shade(v: number): number[] {
  const [a, b] = v > 0 ? HIGH : LOW, t = Math.min(1, Math.abs(v));
  return a.map((x, i) => x + (b[i] - x) * t);
}
/** The place of a part of a cut: `u` to the right and `v` down, in blocks from its middle. */
export const placeAt = (c: Cut, u: number, v: number): [number, number, number] => (c.plane === 'xy' ? [c.x + u, c.y - v, c.z] : c.plane === 'zy' ? [c.x, c.y - v, c.z + u] : [c.x + u, c.y, c.z + v]);

/** A picture has room for the numbers at its left and below it. */
export const LEFT = 42, BELOW = 20;
/** The lines between the cells, and the numbers at the sides. */
export function rulers(g: CanvasRenderingContext2D, cut: Cut, { left, W, T, w, scale, step }: { left: number; W: number; T: number; w: number; scale: number; step: number }, axes: boolean) {
  const cell = step * scale, up = cut.plane !== 'xz', wide = W / scale, mx = cut.plane === 'zy' ? cut.z : cut.x, my = up ? cut.y : cut.z, u0 = mx - wide / 2, v0 = my - cut.size / 2;
  if (cell >= 6) {
    g.beginPath();
    for (let u = Math.ceil(u0 / step) * step; u < u0 + wide; u += step) { const x = left + (u - u0) * scale; g.moveTo(x, 0); g.lineTo(x, T); }
    for (let v = Math.ceil(v0 / step) * step; v < v0 + cut.size; v += step) { const y = up ? T - (v - v0) * scale : (v - v0) * scale; g.moveTo(left, y); g.lineTo(w, y); }
    g.strokeStyle = 'rgba(0,0,0,0.12)';
    g.lineWidth = 1;
    g.stroke();
  }
  g.restore();
  if (!axes) return;
  const css = getComputedStyle(document.body);
  g.font = `11px ${css.getPropertyValue('--vscode-font-family') || 'sans-serif'}`;
  g.fillStyle = css.getPropertyValue('--muted').trim() || '#9d9d9d';
  g.textBaseline = 'middle';
  g.textAlign = 'right';
  const each = (px: number) => { let s = 1; while (s * scale < px) s *= 2; return s; }, ys = each(44), xs = each(80);
  for (let v = Math.ceil(v0 / ys) * ys; v <= v0 + cut.size; v += ys) { const y = up ? (v0 + cut.size - v) * scale : (v - v0) * scale; g.fillText(String(v), left - 6, Math.max(7, Math.min(T - 7, y))); }
  g.textAlign = 'center';
  for (let v = Math.ceil(u0 / xs) * xs; v <= u0 + wide; v += xs) g.fillText(String(v), Math.max(left + 14, Math.min(w - 18, left + (v - u0) * scale)), T + 11);
}
