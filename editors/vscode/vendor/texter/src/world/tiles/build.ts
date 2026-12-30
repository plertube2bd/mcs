/** Flat pictures of a world, in tiles: the values of functions, the blocks of a section, the ground from above, and biomes. It runs beside the page. Nothing of the page here. */
import { get, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { compile, type At } from '../density/evaluate.ts';
import { AIR, Ground, LAVA, SOLID, type Hit, type Lookup } from '../ground/ground.ts';
import { sampler } from '../noise/core.ts';
import type { Places } from '../realm/climate.ts';
import { BESIDE_SKY as BESIDE, CAVE, groundOf, litOf, placesIn, SKY, type WorldSpec } from '../chunks/build.ts';
export { CAVE, SKY };

/** So many cells a tile is wide, and high but for sections; fewer where each takes long, so that there is soon something to be seen. */
export const TILE = 64;
export const sizeOf = (of: Tile['of']) => (of === 'ground' ? 16 : TILE);
export type Plane = 'xy' | 'zy' | 'xz';
/**
 * Which tile: `i` to the right and `j` up, or down from above; cells are `step` blocks wide. `at`: where the plane is; for biomes undefined
 * is the surface, and for the ground from above too, which is else that of the first cave below it. `layer`: the function of those in the world, or none for that of the noise. Sections are as high as the world.
 */
export interface Tile { of: 'values' | 'section' | 'ground' | 'biomes'; layer?: string; plane: Plane; at?: number; step: number; i: number; j: number }
/** `values`: from below, or from the north, column by column. `ids`: which of the `hits` is there, one more than its number; or 0 for the void, and for sections 65534 for a cave and 65535 for the sky. */
export interface Sheet { m: number; from: number; values?: Float32Array; ids?: Uint16Array; hits?: Hit[]; /** Whether the ground is higher than to its north: 1, 0 or -1. */ rise?: Int8Array }

/** A layer is the name of a function and the way into it. */
export const layerOf = (name: string, path: Path) => JSON.stringify([name, ...path]);
function partOf(spec: WorldSpec, layer: string): Val { const [name, ...path] = JSON.parse(layer) as [string, ...Path]; return (get(spec.layers?.[name], path) as Val | undefined) ?? 0; }
export class FlatWorld {
  private readonly functions = new Map<string, At>();
  private readonly grounds = new Map<number, Ground>();
  private places?: Places;
  constructor(private readonly spec: WorldSpec) {}
  /** What is smoothed over a few blocks cannot be seen from far away, and takes many times as long. */
  private world(step: number) { const { form, version, seed, functions, noises } = this.spec; return { form, version, seed, step: step >= 8 ? 8 : step >= 4 ? 4 : 1, functionOf: (id: string) => functions[id], noiseOf: (id: string) => noises[id] }; }
  private function(layer: string | undefined, step: number): At {
    const world = this.world(step), key = `${layer} ${layer === undefined ? step : world.step}`;
    let f = this.functions.get(key);
    if (!f) {
      const n = this.spec.noise;
      this.functions.set(key, (f = layer === undefined && n ? sampler(n.noise, n.id, this.spec.seed, step, new Set(n.hidden)) : compile(partOf(this.spec, layer!), world).at));
    }
    return f;
  }
  private ground(step: number): Ground {
    const world = this.world(step);
    let g = this.grounds.get(world.step);
    if (!g) this.grounds.set(world.step, (g = groundOf(this.spec, world as Lookup)));
    return g;
  }
  tile(t: Tile): Sheet {
    const { of, plane, step, i: a, j: b } = t, size = sizeOf(of), x0 = a * size, y0 = b * size, hits: Hit[] = [], known = new Map<string, number>(), idOf = (hit: Hit) => { const key = hit.block + JSON.stringify(hit.path ?? ''); let id = known.get(key); if (id === undefined) known.set(key, (id = hits.push(hit))); return id; };
    if (of === 'values') {
      const f = this.function(t.layer, step), at = t.at ?? 0, values = new Float32Array(TILE * TILE);
      for (let i = 0; i < TILE; i++) for (let j = 0; j < TILE; j++) { const u = (x0 + i) * step, v = (y0 + j) * step; values[i * TILE + j] = plane === 'xy' ? f(u, v, at) : plane === 'zy' ? f(at, v, u) : f(u, at, v); }
      return { m: TILE, from: y0, values };
    }
    if (of === 'biomes') {
      const { noise_router: router } = this.spec.ground!.json, world = this.world(8), places = (this.places ??= placesIn(this.spec, (name) => compile(((router ?? {}) as Obj)[name] as Val ?? 0, world).at)), ids = new Uint16Array(TILE * TILE), half = Math.floor(step / 2);
      for (let i = 0; i < TILE; i++) for (let j = 0; j < TILE; j++) ids[i * TILE + j] = idOf({ block: places.at((x0 + i) * step + half, t.at, (y0 + j) * step + half) });
      return { m: TILE, from: y0, ids, hits };
    }
    const ground = this.ground(step), { shape } = ground, liquid: Hit = { block: shape.fluid }, molten: Hit = { block: 'minecraft:lava' };
    if (of === 'ground') {
      const ids = new Uint16Array(size * size), values = new Float32Array(size * size), rise = new Int8Array(size * size), top = (x: number, z: number) => (t.at === undefined ? ground.surfaceOf(x, z) : ground.floorOf(x, z, t.at));
      for (let i = 0; i < size; i++) for (let j = 0, before = top((x0 + i) * step, (y0 - 1) * step).y; j < size; j++) { const { y, hit } = top((x0 + i) * step, (y0 + j) * step); values[i * size + j] = y; rise[i * size + j] = Math.sign(y - before); before = y; ids[i * size + j] = hit ? idOf(hit) : 0; }
      return { m: size, from: y0, values, ids, hits, rise };
    }
    // A section, all of its height at once: what is above tells whether there is the sky.
    const at = t.at ?? 0, wide = TILE + 2 * BESIDE, columns = Array.from({ length: wide }, (_, i) => { const u = (x0 + i - BESIDE) * step; return plane === 'xy' ? ground.whole(u, at, step) : ground.whole(at, u, step); }), m = columns[0].kinds.length, from = columns[0].from / step;
    const light = litOf(columns, m), ids = new Uint16Array(TILE * m);
    for (let i = 0; i < TILE; i++) for (let j = 0; j < m; j++) {
      const c = columns[i + BESIDE], is = c.kinds[j], y = (from + j) * step;
      ids[i * m + j] = is === SOLID ? idOf(c.block(j)) : is === LAVA ? idOf(molten) : is !== AIR ? idOf(liquid) : y >= shape.top || y < shape.bottom ? 0 : light[(i + BESIDE) * m + j] ? SKY : CAVE;
    }
    return { m, from, ids, hits };
  }
}
