/** The textures of the game on the faces of chunks: which one each face has, and all of them for the graphics card. */
import type { Block } from '../feature/space.ts';
import { blockOf } from './names.ts';
import { lookKey } from '../feature/looks.ts';
import { TILE, tintOf, type Shelf } from '../feature/view.ts';
import { BARE, type Faces, TONED } from './build.ts';
import type { Tints } from './view.ts';

/** Of a side: its texture and the one that lies on it, and whether each takes the color of the biome. */
interface Skin { under: number; over: number; tinted: boolean; tintedOver: boolean }
/** Whose color is the same in all biomes. */
const FIXED = /(birch|spruce|mangrove|cherry|azalea|pale_oak|poplar)_leaves$|lily_pad$|leaf_litter$/;
export class Skins {
  private readonly known = new Map<string, (Skin | undefined)[] | null>();
  private rev = -1;
  constructor(readonly shelf: Shelf, /** Asks for blocks whose models are not known yet. */ private readonly ask: (blocks: Block[]) => void) {}
  /** The colors of grass, leaves and water where the world has one biome only. */
  private plain?: Tints;
  /** Goes up with these and with the textures. */
  changes = 0;
  private seen = -1;
  now(tints?: Tints): number { if (this.seen !== this.shelf.rev || JSON.stringify(tints) !== JSON.stringify(this.plain)) { this.seen = this.shelf.rev; this.plain = tints; this.changes++; } return this.changes; }
  private usual(id: string): readonly [number, number, number] { const p = this.plain; return !p || FIXED.test(id) ? tintOf(id) : /(^|:)water$/.test(id) ? p[2] : /_leaves$|vine/.test(id) ? p[1] : p[0]; }
  private readonly asked = new Set<string>();
  private wanted: Block[] = [];
  /** They come later, all of a while at once. */
  want(b: Block) {
    const key = lookKey(b);
    if (this.asked.has(key) || this.shelf.quads.has(key)) return;
    this.asked.add(key);
    if (!this.wanted.push(b) || this.wanted.length > 1) return;
    setTimeout(() => { const all = this.wanted; this.wanted = []; for (let i = 0; i < all.length; i += 300) this.ask(all.slice(i, i + 300)); }, 120);
  }
  /** The color of a block that has the same in all biomes. */
  tint(id: string) { return tintOf(id); }
  /** Another version of the game. */
  forget() { this.asked.clear(); this.known.clear(); }
  /** The sides of a block, and as the seventh the texture of a plant; null when nothing is known of it. */
  private of(name: string): (Skin | undefined)[] | null {
    if (this.rev !== this.shelf.rev) { this.known.clear(); this.rev = this.shelf.rev; }
    let is = this.known.get(name);
    if (is !== undefined) return is;
    const b = blockOf(name), quads = this.shelf.quads.get(lookKey(b));
    if (!quads) { this.want(b); this.known.set(name, null); return null; }
    is = [0, 1, 2, 3, 4, 5].map((side) => {
      const all = quads.filter((q) => q.cull === side), [a, o] = [all[0], all[1]];
      return a && { under: this.shelf.image(a.tex).n, over: o ? this.shelf.image(o.tex).n : -1, tinted: !!a.tint, tintedOver: !!o?.tint };
    });
    const first = quads.find((q) => q.cull === undefined) ?? quads[0];
    is.push(first && { under: this.shelf.image(first.tex).n, over: -1, tinted: !!first.tint, tintedOver: false });
    this.known.set(name, is);
    return is;
  }
  /** For each corner of the faces: where it is in its texture, that texture and the one on it, a half more for those with a color; and that color with the light. */
  dress(f: Faces, blocks: readonly string[]): { skins: Float32Array; tones: Uint8Array } {
    const skins = new Float32Array(f.count * 16), tones = new Uint8Array(f.count * 16), of = blocks.map((n) => this.of(n)), fixed = blocks.map((n) => (FIXED.test(n.replace(/\[.*/, '')) ? tintOf(n.replace(/\[.*/, '')) : undefined)), usual = blocks.map((n) => this.usual(n.replace(/\[.*/, '')));
    for (let n = 0; n < f.count; n++) {
      const id = f.skins[n * 2], side = f.skins[n * 2 + 1], skin = id === BARE ? undefined : of[id]?.[Math.min(side, 6)], p = f.places, i = n * 16;
      if (!skin) { for (let k = 0; k < 4; k++) skins[i + k * 4 + 2] = skins[i + k * 4 + 3] = -1; continue; }
      let x = Infinity, y = Infinity, z = Infinity;
      for (let k = 0; k < 4; k++) { x = Math.min(x, p[i + k * 4]); y = Math.min(y, p[i + k * 4 + 1]); z = Math.min(z, p[i + k * 4 + 2]); }
      const t = fixed[id] ?? (f.tints[n * 4] + f.tints[n * 4 + 1] + f.tints[n * 4 + 2] ? undefined : usual[id]), all = f.tints[n * 4 + 3] === TONED, under = skin.under + (skin.tinted || all ? 0.5 : 0), over = skin.over < 0 ? -1 : skin.over + (skin.tintedOver || all ? 0.5 : 0);
      for (let k = 0; k < 4; k++) {
        const o = i + k * 4, a = (p[o] - x) / 16, b = (p[o + 1] - y) / 16, c = (p[o + 2] - z) / 16;
        skins[o] = side === 0 || side === 1 || side === 8 ? a : side === 2 ? 1 - c : side === 3 ? c : side === 5 ? 1 - a : a;
        skins[o + 1] = side === 0 || side === 8 ? c : side === 1 ? 1 - c : 1 - b;
        skins[o + 2] = under; skins[o + 3] = over;
        for (let q = 0; q < 3; q++) tones[o + q] = t ? t[q] * 255 : f.tints[n * 4 + q];
        tones[o + 3] = f.lights[n * 4 + k];
      }
    }
    return { skins, tones };
  }
}

/** All textures of a shelf as layers of one, each with smaller ones of itself for what is far away. */
export function loadSheet(gl: WebGL2RenderingContext, shelf: Shelf, old: WebGLTexture | undefined): WebGLTexture {
  const texture = old ?? gl.createTexture()!, { sheet } = shelf, wide = sheet.width / TILE, count = Math.min(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number, Math.max(1, shelf.size)), all = sheet.getContext('2d')!.getImageData(0, 0, sheet.width, sheet.height).data, out = new Uint8Array(count * TILE * TILE * 4);
  for (let n = 0; n < count; n++) {
    const X = (n % wide) * TILE, Y = Math.floor(n / wide) * TILE, to = n * TILE * TILE * 4, sum = [0, 0, 0];
    let many = 0;
    for (let y = 0; y < TILE; y++) out.set(all.subarray(((Y + y) * sheet.width + X) * 4, ((Y + y) * sheet.width + X + TILE) * 4), to + y * TILE * 4);
    for (let i = to; i < to + TILE * TILE * 4; i += 4) if (out[i + 3] > 20) { many++; for (let c = 0; c < 3; c++) sum[c] += out[i + c]; }
    // What can be seen through has the color of the rest, so that no dark edge comes of it in the smaller ones.
    if (many && many < TILE * TILE) for (let i = to; i < to + TILE * TILE * 4; i += 4) if (out[i + 3] <= 20) for (let c = 0; c < 3; c++) out[i + c] = sum[c] / many;
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, TILE, TILE, count, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, v);
  return texture;
}
