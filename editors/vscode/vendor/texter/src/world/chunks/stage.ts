/** Where one is in a world of DensitER, Noise SettER and DimensionER, and what of it is shown: within it, as in the game, or before a box that is cut out of it. */
import type { At } from '../density/evaluate.ts';
import { mostOf, type Style } from '../density/mesh.ts';
import { Glide } from '../webview/glide.ts';
import type { Turn } from '../webview/turn.ts';
import type { Box, Look, WorldSpec } from './build.ts';
import { gapOf, floorAt, liftOf, roofedAt, surfaceAt, type Reach } from './places.ts';
import { backOf, strideOf } from './camera.ts';
import type { Sky } from './sky.ts';
import type { Skins } from './skins.ts';
import { NEAR_BY } from './thrift.ts';
import type { Exact } from '../seeds/exact.ts';
import { Chunks, type Extra, type Tints } from './view.ts';

/** Structures and features, which are looked for where one is. */
export interface Standing extends Extra { update(camera: { x: number; y: number; z: number }, distance: number, deep: boolean): void }

export interface StageHost {
  canvas: HTMLCanvasElement; turn: Turn;
  /** The place that all pictures have in common. */
  place: { x: number; y: number; z: number };
  scene: { size: number; seamless: boolean; style: Style; level: number; /** How far the box is from the place, in its sizes: with half of one the place is at a side of it. */ off?: readonly [number, number, number] };
  /** What the world is, for it to be made anew when that is another. */
  id(): string; reach(): Reach; at(): At; spec(look: Look): WorldSpec; sky(): Sky; tints?(): Tints;
  /** The textures of the game, and what stands in the world. */
  skins?: Skins; works?(): Standing | undefined;
  /** The chunks of the game itself, in place of all that is computed here. */ exact?(): Exact | undefined;
  /** One goes through the ground too, and sees as far there. */ free?(): boolean;
  told(): void;
}
/** From how far a box is seen, in its sizes, and how near that is. */
const AWAY = 1.95, NEAR = 2.6;
export function stageOf(host: StageHost) {
  const { canvas, turn, place, scene } = host, chunks = new Chunks(canvas, () => host.told(), host.skins), glide = new Glide();
  let aloft: number | undefined, sight = 16, roof = { id: '', is: false }, most = { id: '', is: 1 }, drawing = false, active: () => boolean = () => true;
  // What one has gone beyond the whole block of the place: one walks evenly, and not from block to block.
  const beyond = { x: 0, y: 0, z: 0, of: '' }, spot = () => `${place.x} ${place.z}`, over = () => { if (beyond.of !== spot()) Object.assign(beyond, { x: 0, z: 0, of: spot() }); return beyond; };
  const roofed = () => {
    if (host.free?.()) return false;
    const id = host.id(); if (id !== roof.id) roof = { id, is: roofedAt(host.at(), host.reach()) }; return roof.is; };
  const height = () => {
    if (!scene.seamless) return place.y;
    // Below a roof one begins in the widest cave there is, and else some way above the ground.
    return (aloft ??= roofed() ? gapOf(host.at(), place, host.reach()) : Math.round(surfaceAt(host.reach()) + 48));
  };
  const look = (): Look => {
    const r = host.reach(), ground = surfaceAt(r), { style, level } = scene, id = host.id();
    if (style === 'slices' && most.id !== id) { const at = host.at(); most = { id, is: mostOf(Float32Array.from({ length: 3000 }, (_, i) => { const v = at((i * 7919) % 2048 - 1024, r.low + ((i * 104729) % (r.high - r.low)), (i * 1299709) % 2048 - 1024); return Number.isFinite(v) ? v : 0; })) }; }
    return { style, level: style === 'surface' || style === 'slices' ? level : 0, most: most.is, range: roofed() ? [r.low, r.high] : [ground - 32, ground + 112], whole: roofed() };
  };
  const box = (): Box | undefined => {
    if (scene.seamless) return undefined;
    const half = scene.size / 2, [x, y, z] = [place.x, place.y, place.z].map((v, i) => Math.round(v + (scene.off?.[i] ?? 0) * scene.size - half));
    return { x0: x, y0: y, z0: z, x1: x + scene.size, y1: y + scene.size, z1: z + scene.size };
  };
  const stride = () => (scene.seamless ? 16 * (roofed() ? 1.5 : Math.min(4, liftOf(height(), host.reach()))) : scene.size);
  return {
    /** Where one is, for a click on something there. */
    camera: () => ({ x: place.x + over().x + 0.5, y: height(), z: place.z + over().z + 0.5 }),
    chunks, look, height, stride,
    possible: () => chunks.possible(),
    /** Whether one sees how far it goes, and does not make it larger. */
    within: () => scene.seamless,
    lowest: () => (scene.seamless ? -1.4 : -1.5),
    set height_(v: number) { if (scene.seamless) aloft = v; else place.y = v; },
    set sight(far: number) { if (far !== sight) { sight = far; this.draw(); } },
    set active(is: () => boolean) { active = is; },
    rise(by: number) {
      if (!scene.seamless) { place.y += by; return; }
      const r = host.reach(), to = Math.min(r.high + 256, height() + by);
      // Not into the ground, but for a world with a roof, whose caves are apart from each other.
      // In the chunks of the game there is something to be seen within the ground.
      if (host.exact?.()?.on || host.free?.()) { aloft = Math.max(r.low - 16, to); return; }
      aloft = roofed() ? Math.max(r.low - 16, to) : Math.max(to, floorAt(host.at(), place.x, place.z, r) + 2);
    },
    /** Goes to the right, ahead and up, in blocks. */
    go(right: number, ahead: number, up: number) {
      const { x: a, z: b } = over(), [dx, dz] = strideOf(turn, right, ahead), x = place.x + a + dx, z = place.z + b + dz;
      place.x = Math.floor(x + 1e-9); place.z = Math.floor(z + 1e-9);
      Object.assign(beyond, { x: x - place.x, z: z - place.z, of: spot() });
      // A box goes up in whole blocks, as it is cut out of them.
      if (scene.seamless) { if (up) this.rise(up); } else { beyond.y += up; const n = Math.trunc(beyond.y); beyond.y -= n; if (n) this.rise(n); }
      this.draw();
    },
    /** The wheel goes up and down, or makes the box larger and smaller. */
    wheel(way: number) { if (scene.seamless) this.rise(way * Math.max(4, Math.round(stride() * 0.12))); else scene.size = Math.max(16, Math.min(512, scene.size * 2 ** way)); },
    /** How many blocks a pixel is where one looks. */
    pixel: () => (scene.seamless ? stride() / 60 : (scene.size * AWAY * 2) / NEAR / Math.max(1, canvas.clientHeight)),
    home() { aloft = undefined; chunks.clear(); Object.assign(turn, { yaw: 0.62, pitch: roofed() ? 0.1 : 0.5 }); },
    /** The world is as it is said now: what is another is made anew. */
    world() { const now = look(); chunks.world(host.id() + JSON.stringify(now), () => host.spec(now)); this.draw(); },
    draw() {
      if (drawing) return;
      drawing = true;
      requestAnimationFrame(() => {
        drawing = false;
        if (!active()) return;
        const b = box(), part = over(), { at: [x, y, z], going } = glide.step([place.x + part.x + 0.5 + (b ? scene.off?.[0] ?? 0 : 0) * scene.size, height() + (b ? scene.off?.[1] ?? 0 : 0) * scene.size, place.z + part.z + 0.5 + (b ? scene.off?.[2] ?? 0 : 0) * scene.size], b ? 'box' : 'within', b ? 0 : Math.max(64, stride() * 2)), at = { x, y, z }, sky = (b ? undefined : host.exact?.())?.sky(host.sky()) ?? host.sky(), tints = host.tints?.();
        const exact = b ? undefined : host.exact?.(), far = roofed() ? Math.min(10, sight) : sight;
        exact?.update(at, far);
        chunks.real = exact?.layer;
        chunks.alone = !!exact?.sole;
        chunks.light = !!host.exact?.()?.light;
        if (exact) { let ground = -1e9; try { ground = floorAt(host.at(), Math.floor(x), Math.floor(z), host.reach()); } catch { /* as high as it likes */ } chunks.below = roofed() || exact.cut !== undefined || y < ground - 2; }
        const works = b || exact?.sole ? undefined : host.works?.();
        chunks.extra = works;
        works?.update(at, chunks.light ? Math.min(NEAR_BY, sight) : sight, roofed());
        chunks.draw(b ? backOf(at, turn, scene.size * AWAY) : at, turn, b ? { distance: sight, box: b, lens: NEAR, sky, tints } : { distance: roofed() ? Math.min(10, sight) : sight, sky, tints });
        canvas.dataset.at = `${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`;
        if (going) this.draw();
      });
    },
  };
}
