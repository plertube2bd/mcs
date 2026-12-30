/** Flat pictures that one goes about in: dragged, with the wheel, with the keys, and from above, in blocks. What they show is drawn by others. */
import { turns } from '../../item/webview/keys.ts';
import { Glide } from '../webview/glide.ts';

export interface View { g: CanvasRenderingContext2D; w: number; h: number; /** How many pixels a block has. */ per: number; /** A place of the world in the picture. */ x(v: number): number; z(v: number): number; /** What of the world is seen. */ x0: number; z0: number; x1: number; z1: number }
export class Board {
  x = 0;
  z = 0;
  /** So many blocks are seen from above to below. */
  size = 200;
  private waiting = false;
  private readonly glide = new Glide();
  private last?: View;
  constructor(readonly canvas: HTMLCanvasElement, private readonly paint: (v: View) => void, private readonly moved: () => void, private readonly hover: (at: { x: number; z: number; px: number; py: number } | undefined, click: boolean) => void, private readonly limits: [number, number] = [16, 2e6]) {
    let hold: { x: number; y: number; at: [number, number]; far: boolean } | undefined;
    const at = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(), v = this.last; return v ? { x: v.x0 + (e.clientX - r.left) / v.per, z: v.z0 + (e.clientY - r.top) / v.per, px: e.clientX - r.left, py: e.clientY - r.top } : undefined; };
    canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, at: [this.x, this.z], far: false }; };
    canvas.onpointermove = (e) => { if (!hold) { this.hover(at(e), false); return; } const k = this.size / Math.max(1, canvas.clientHeight); if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 3) hold.far = true; if (!hold.far) return; this.x = Math.round(hold.at[0] - (e.clientX - hold.x) * k); this.z = Math.round(hold.at[1] - (e.clientY - hold.y) * k); this.moved(); this.draw(); };
    canvas.onpointerup = (e) => { if (hold && !hold.far) this.hover(at(e), true); hold = undefined; };
    canvas.onpointercancel = () => { hold = undefined; };
    canvas.onpointerleave = () => { if (!hold) this.hover(undefined, false); };
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // What is below the mouse stays there.
      const p = at(e), was = this.size;
      this.size = Math.max(this.limits[0], Math.min(this.limits[1], this.size * 1.2 ** turns(e)));
      if (p) { const k = 1 - this.size / was; this.x = Math.round(this.x + (p.x - this.x) * k); this.z = Math.round(this.z + (p.z - this.z) * k); }
      this.moved(); this.draw();
    }, { passive: false });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }
  go(right: number, ahead: number, whole: (way: number, axis: 0 | 1 | 2) => number) { const c = this.canvas; this.x += whole((right * this.size * c.clientWidth) / Math.max(1, c.clientHeight), 0); this.z -= whole(ahead * this.size, 2); this.moved(); this.draw(); }
  draw() {
    if (this.waiting) return;
    this.waiting = true;
    requestAnimationFrame(() => {
      this.waiting = false;
      const { canvas } = this, w = canvas.clientWidth, h = canvas.clientHeight, k = devicePixelRatio || 1;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
      const g = canvas.getContext('2d')!, per = h / this.size, { at: [x, z], going } = this.glide.step([this.x, this.z], '', this.size * 2), x0 = x - w / per / 2, z0 = z - this.size / 2;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, h);
      this.paint((this.last = { g, w, h, per, x: (v) => (v - x0) * per, z: (v) => (v - z0) * per, x0, z0, x1: x0 + w / per, z1: z0 + this.size }));
      if (going) this.draw();
    });
  }
}
