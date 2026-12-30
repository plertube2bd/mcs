/** The picture of a place at a time: its sky with the sun, the moon, the stars and the clouds, over hills and trees in the light there is. One looks to the south: the sun goes from the left to the right. */
import { full } from '../../item/core/data.ts';
import { num, type Obj, type Val } from '../../item/core/value.ts';
import { attributeOf, colorOf, cssOf, type Color, type World } from './core.ts';

export interface Pictures { sun?: HTMLImageElement; moons: Record<string, HTMLImageElement> }
type RGB = readonly [number, number, number];
const GROUND: Record<World, { near: RGB; far: RGB; leaf: RGB; trunk: RGB }> = {
  overworld: { near: [0.28, 0.47, 0.22], far: [0.45, 0.64, 0.34], leaf: [0.21, 0.4, 0.17], trunk: [0.5, 0.36, 0.24] },
  the_nether: { near: [0.42, 0.14, 0.14], far: [0.5, 0.2, 0.18], leaf: [0.55, 0.06, 0.05], trunk: [0.4, 0.13, 0.2] },
  the_end: { near: [0.8, 0.81, 0.58], far: [0.86, 0.87, 0.64], leaf: [0.09, 0.07, 0.14], trunk: [0.09, 0.07, 0.14] },
};
/** The hills in steps of blocks: how high each is, as a part of the picture; and where the trees stand. */
const FAR = [0.31, 0.4, 0.36, 0.47, 0.42, 0.33, 0.27, 0.36, 0.43, 0.35, 0.41, 0.33], NEAR = [0.2, 0.25, 0.18, 0.28, 0.21, 0.15, 0.24, 0.18], TREES = [0.13, 0.33, 0.75, 0.9];
/** Always the same stars: how far from the middle, at which angle, how large and how bright. */
const STARS = Array.from({ length: 260 }, (_, i) => { const r = (n: number) => { const x = Math.sin((i + 1) * n) * 43758.5453; return x - Math.floor(x); }; return [Math.sqrt(r(12.9898)) * 1.25, r(78.233) * Math.PI * 2, 1 + Math.floor(r(39.425) * 2), 0.45 + r(94.673) * 0.55]; });

export function drawScene(x: CanvasRenderingContext2D, w: number, h: number, world: World, values: Record<string, Val>, type: Obj, pictures: Pictures, tick: number) {
  const at = (id: string) => values['minecraft:visual/' + id] ?? attributeOf('visual/' + id).or, colorAt = (id: string) => colorOf(at(id)) ?? colorOf(attributeOf('visual/' + id).or)!, numberAt = (id: string) => num(at(id)) ?? num(attributeOf('visual/' + id).or)!;
  const sky = colorAt('sky_color'), fog = colorAt('fog_color'), over = world === 'the_nether' ? fog : sky, ground = GROUND[world], px = Math.max(2, Math.round(h / 110));
  const line = h * 0.72, turn = (id: string, far = 1): [number, number] => { const a = (numberAt(id) * Math.PI) / 180; return [w / 2 + Math.sin(a) * w * 0.43 * far, line - Math.cos(a) * h * 0.6 * far]; };
  x.save();
  x.globalAlpha = 1;
  const air = x.createLinearGradient(0, 0, 0, line);
  air.addColorStop(0, cssOf([over[0], over[1], over[2], 1]));
  air.addColorStop(0.45, cssOf([over[0], over[1], over[2], 1]));
  air.addColorStop(1, cssOf([fog[0], fog[1], fog[2], 1]));
  x.fillStyle = air;
  x.fillRect(0, 0, w, h);
  if (world === 'overworld') {
    const bright = numberAt('star_brightness');
    if (bright > 0) { const a = (numberAt('star_angle') * Math.PI) / 180; for (const [far, angle, size, much] of STARS) { x.fillStyle = `rgb(255 255 255 / ${Math.min(1, bright * 2 * much).toFixed(3)})`; x.fillRect(Math.round(w / 2 + Math.sin(angle + a) * far * w * 0.55), Math.round(line - Math.cos(angle + a) * far * h * 0.8), size * px * 0.5, size * px * 0.5); } }
    // The glow of the sunrise and the sunset is on the side of the sun.
    const glow = colorAt('sunrise_sunset_color'), [sx, sy] = turn('sun_angle');
    if (glow[3] > 0) { const g = x.createRadialGradient(sx < w / 2 ? 0 : w, line, 0, sx < w / 2 ? 0 : w, line, w * 0.8); g.addColorStop(0, cssOf(glow)); g.addColorStop(0.5, cssOf([glow[0], glow[1], glow[2], glow[3] * 0.45])); g.addColorStop(1, cssOf([glow[0], glow[1], glow[2], 0])); x.fillStyle = g; x.fillRect(0, 0, w, h); }
    // Both are light that is added to that of the sky.
    x.globalCompositeOperation = 'lighter';
    x.imageSmoothingEnabled = false;
    const lamp = (image: HTMLImageElement | undefined, [cx, cy]: [number, number], size: number, or: string) => { if (cy > h + size) return; if (image) x.drawImage(image, cx - size, cy - size, size * 2, size * 2); else { x.globalCompositeOperation = 'source-over'; x.fillStyle = or; x.fillRect(cx - size / 3, cy - size / 3, (size * 2) / 3, (size * 2) / 3); x.globalCompositeOperation = 'lighter'; } };
    lamp(pictures.sun, [sx, sy], h * 0.17, '#fff3c0');
    lamp(pictures.moons[String(at('moon_phase')).replace(/^minecraft:/, '')], turn('moon_angle'), h * 0.12, '#dfe6f5');
    x.globalCompositeOperation = 'source-over';
    const cloud = colorAt('cloud_color'), high = numberAt('cloud_height'), y = line - h * Math.min(0.9, Math.max(0.02, ((high - 64) / 128) * 0.52));
    if (cloud[3] > 0 && high > 64) { x.fillStyle = cssOf(cloud); const drift = ((tick * 0.03 * w) / 1000) % (w * 1.3); for (const [cx, dy, cw] of [[0.02, 0, 0.17], [0.09, 0.035, 0.16], [0.42, -0.05, 0.13], [0.48, -0.015, 0.18], [0.83, 0.02, 0.2], [1.12, -0.03, 0.12]]) x.fillRect(Math.round((((cx * w + drift) % (w * 1.3)) + w * 1.3) % (w * 1.3) - w * 0.2), Math.round(y + dy * h), Math.round(cw * w), Math.round(h * 0.035)); }
  }
  // As bright as in the 3D worlds of WorldER: never as dark as in the game, where one would carry a torch.
  const ambient = colorAt('ambient_light_color'), much = numberAt('sky_light_factor'), tint = colorAt('sky_light_color'), light = [0, 1, 2].map((i) => Math.min(1, type.has_skylight === false ? 0.7 + ambient[i] : 0.14 + ambient[i] + 0.86 * much * tint[i]));
  const start = numberAt('fog_start_distance'), end = numberAt('fog_end_distance');
  /** A color of the ground in the light, at a distance in the haze. */
  const lit = (c: RGB, far: number) => { const haze = Math.max(0, Math.min(1, end > start ? (far - start) / (end - start) : 1)); return cssOf([0, 1, 2].map((i) => c[i] * light[i] * (1 - haze) + fog[i] * haze).concat(1) as unknown as Color); };
  const hills = (tops: number[], c: RGB, far: number) => { x.fillStyle = lit(c, far); tops.forEach((t, i) => { const from = Math.round((i / tops.length) * w), to = Math.round(((i + 1) / tops.length) * w); x.fillRect(from, Math.round(h - t * h), to - from + 1, Math.round(t * h) + 1); }); };
  hills(FAR, ground.far, 150);
  for (const [i, t] of TREES.entries()) {
    const cx = t * w, top = h - NEAR[Math.min(NEAR.length - 1, Math.floor(t * NEAR.length))] * h, u = h * 0.05;
    x.fillStyle = lit(ground.trunk, 50);
    if (world === 'the_end') { x.fillRect(cx - u, top - u * (4 + (i % 2) * 2), u * 2, u * (5 + (i % 2) * 2)); continue; }
    x.fillRect(cx - u * 0.35, top - u * 3.2, u * 0.7, u * 3.4);
    x.fillStyle = lit(ground.leaf, 50);
    x.fillRect(cx - u * 2, top - u * 4.8, u * 4, u * 2);
    x.fillRect(cx - u * 1.3, top - u * 5.9, u * 2.6, u * 1.2);
  }
  hills(NEAR, ground.near, 40);
  if (world === 'the_nether') { x.fillStyle = lit(ground.near, 60); x.fillRect(0, 0, w, h * 0.07); for (const [i, t] of FAR.entries()) x.fillRect((i / FAR.length) * w, 0, w / FAR.length + 1, h * (t - 0.22)); }
  x.restore();
}
/** Of what the dimension has itself. The fog of the Nether is that of its biomes: here that of the wastes. */
export const attributesOf = (type: Obj | undefined, world?: World): Obj => ({ ...(world === 'the_nether' ? { 'minecraft:visual/fog_color': '#330808' } : {}), ...Object.fromEntries(Object.entries((type?.attributes as Obj | undefined) ?? {}).map(([k, v]) => [full(k), v])) }) as Obj;
