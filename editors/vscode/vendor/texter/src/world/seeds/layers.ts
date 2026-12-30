/** What a map of a world can show, and in which colors. Nothing of the page here. */
import { shade } from '../density/views.ts';

export const LAYERS = ['terrain', 'elevation', 'biome', 'temperature', 'downfall', 'continentalness', 'erosion', 'weirdness', 'density'] as const;
export type Layer = (typeof LAYERS)[number];
export const TITLES: Record<Layer, string> = { terrain: 'Terrain', elevation: 'Elevation', biome: 'Biome', temperature: 'Temperature', downfall: 'Downfall', continentalness: 'Continentalness', erosion: 'Erosion', weirdness: 'Weirdness', density: 'Density' };
/** Those that are values of the noise router, by its names. */
export const ROUTED: Partial<Record<Layer, string>> = { continentalness: 'continents', erosion: 'erosion', weirdness: 'ridges' };
type Stop = readonly [number, readonly [number, number, number]];
/** A color between those that are given for some values. */
export function ramp(stops: readonly Stop[], v: number): number[] {
  if (v <= stops[0][0]) return [...stops[0][1]];
  for (let i = 1; i < stops.length; i++) { const [b, to] = stops[i]; if (v > b) continue; const [a, from] = stops[i - 1], t = (v - a) / (b - a); return from.map((x, n) => x + (to[n] - x) * t); }
  return [...stops.at(-1)![1]];
}
/** From -0.7 of frozen peaks to 2 of deserts and the Nether. */
const WARM: Stop[] = [[-0.7, [92, 60, 168]], [-0.2, [56, 98, 212]], [0.15, [92, 180, 228]], [0.5, [104, 186, 110]], [0.95, [232, 212, 88]], [1.5, [234, 134, 50]], [2, [204, 48, 40]]];
const WET: Stop[] = [[0, [196, 158, 98]], [0.3, [206, 200, 124]], [0.5, [120, 184, 116]], [0.8, [54, 142, 166]], [1, [38, 74, 178]]];
/** Above the sea by how far, and below it by how deep. */
const HIGH: Stop[] = [[-70, [18, 34, 92]], [-25, [38, 84, 170]], [-1, [118, 180, 226]], [0, [220, 210, 152]], [6, [112, 172, 88]], [40, [178, 182, 92]], [80, [170, 122, 74]], [130, [142, 126, 122]], [180, [250, 250, 252]]];
/** Without a sea: from the bottom of the world to its top. */
const TALL: Stop[] = [[0, [48, 40, 92]], [0.25, [40, 110, 140]], [0.5, [104, 172, 96]], [0.75, [224, 188, 90]], [1, [250, 246, 238]]];
export const warmth = (t: number) => ramp(WARM, t), wetness = (d: number) => ramp(WET, d);
export interface Shape { bottom: number; top: number; sea: number }
export const heightColor = (y: number, { bottom, top, sea }: Shape) => (sea > bottom && sea - bottom > 40 ? ramp(HIGH, y + 1 - sea) : ramp(TALL, (y - bottom) / Math.max(1, top - bottom)));
/** The bar that tells which color is which value: from, to, and the color of each. */
export function scaleOf(layer: Layer, shape: Shape, most: number): { low: number; high: number; color(v: number): number[] } | undefined {
  switch (layer) {
    case 'terrain': case 'biome': return undefined;
    case 'elevation': return shape.sea > shape.bottom && shape.sea - shape.bottom > 40 ? { low: shape.sea - 71, high: shape.sea + 179, color: (y) => heightColor(y, shape) } : { low: shape.bottom, high: shape.top, color: (y) => heightColor(y, shape) };
    case 'temperature': return { low: -0.7, high: 2, color: warmth };
    case 'downfall': return { low: 0, high: 1, color: wetness };
    default: return { low: -most, high: most, color: (v) => shade(v / (most || 1)) };
  }
}
