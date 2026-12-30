/** Draws the pictures of `signs.ts` once: pixels as they are, with a dark edge, so that they stand out from any ground. */
import { SIGNS, type SignName } from './signs.ts';

const SIDE = 96, EDGE = 5;
export class SignArt {
  private readonly made = new Map<SignName, HTMLCanvasElement>();
  private readonly urls = new Map<SignName, string>();
  private images: Record<string, HTMLImageElement> = {};
  /** Told when there are other textures. */
  constructor(private readonly told: () => void) {}
  /** The textures by name, as data. */
  async learn(textures: Record<string, string>): Promise<void> {
    const images: Record<string, HTMLImageElement> = {};
    await Promise.all(Object.entries(textures).map(async ([name, src]) => { const i = new Image(); i.src = src; try { await i.decode(); images[name] = i; } catch { /* one that cannot be read is not there */ } }));
    this.images = images; this.made.clear(); this.urls.clear(); this.told();
  }
  /** Nothing when a texture is missing. */
  get(name: SignName | undefined): HTMLCanvasElement | undefined {
    if (!name) return undefined;
    const have = this.made.get(name);
    if (have) return have;
    const { w, h, parts = [], rows, colors = {} } = SIGNS[name];
    if (parts.some((p) => !this.images[p.of])) return undefined;
    const small = document.createElement('canvas'), g = small.getContext('2d')!, out = document.createElement('canvas'), o = out.getContext('2d')!;
    small.width = w; small.height = h; out.width = out.height = SIDE;
    for (const { of, from: [x, y, pw, ph], to: [tx, ty] = [0, 0], over } of parts) {
      // A texture of a resource pack may have more pixels for the same part.
      const img = this.images[of], unit = img.naturalWidth / (of.startsWith('entity/') ? 64 : 16);
      g.save(); g.imageSmoothingEnabled = false; g.translate(tx, ty); if (over) { g.translate(0, ph); g.scale(1, -1); }
      g.drawImage(img, x * unit, y * unit, pw * unit, ph * unit, 0, 0, pw, ph); g.restore();
    }
    rows?.forEach((row, y) => [...row].forEach((c, x) => { if (colors[c]) { g.fillStyle = colors[c]; g.fillRect(x, y, 1, 1); } }));
    const k = (SIDE - EDGE * 2) / Math.max(w, h), W = w * k, H = h * k, x = (SIDE - W) / 2, y = (SIDE - H) / 2;
    o.imageSmoothingEnabled = false;
    for (let i = 0; i < 16; i++) o.drawImage(small, x + Math.cos(i / 8 * Math.PI) * EDGE, y + Math.sin(i / 8 * Math.PI) * EDGE, W, H);
    o.globalCompositeOperation = 'source-in'; o.fillStyle = 'rgb(16 18 22)'; o.fillRect(0, 0, SIDE, SIDE);
    o.globalCompositeOperation = 'source-over'; o.drawImage(small, x, y, W, H);
    this.made.set(name, out);
    return out;
  }
  url(name: SignName): string | undefined { let u = this.urls.get(name); if (!u) { u = this.get(name)?.toDataURL(); if (u) this.urls.set(name, u); } return u; }
}
