/** Water and lava below the ground, as the game's aquifers have them: each of the places spread over the world has a height its fluid goes up to, with walls between those that differ. Nothing of the page here. */
import type { At } from '../density/evaluate.ts';
import type { Random } from '../noise/math.ts';

export interface AquiferNoises { barrier: At; floodedness: At; spread: At; lava: At; /** Where there are none: above 0. */ exclusion: At; /** About how high the surface is. */ surface: At }
/** A fluid and the height it goes up to. */
interface Status { level: number; hot: boolean }
interface Centre { x: number; y: number; z: number; status?: Status }
export type Fluid = 'solid' | 'air' | 'fluid' | 'lava';

const DRY = -1e9, AROUND = [[0, 0], [-2, -1], [-1, -1], [0, -1], [1, -1], [-3, 0], [-2, 0], [-1, 0], [1, 0], [-2, 1], [-1, 1], [0, 1], [1, 1]];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), map = (v: number, a: number, b: number, c: number, d: number) => c + ((v - a) / (b - a)) * (d - c);
const similarity = (a: number, b: number) => 1 - Math.abs(b - a) / 25;

export class Aquifer {
  private readonly centres = new Map<number, Centre>();
  private readonly near = new Map<number, Centre[]>();
  private readonly surfaces = new Map<number, number>();
  private readonly tops = new Map<number, number>();
  /** `hot`: the fluid of the world is lava. */
  constructor(private readonly noises: AquiferNoises, private readonly at: (x: number, y: number, z: number) => Random, private readonly sea: number, private readonly hot: boolean) {}

  /** What fills the world without aquifers. */
  private world(y: number): Status { return y < Math.min(-54, this.sea) ? { level: -54, hot: true } : { level: this.sea, hot: this.hot }; }
  private surface(x: number, z: number): number {
    const a = Math.floor(x / 4), b = Math.floor(z / 4), key = (a + 2 ** 25) * 2 ** 26 + b + 2 ** 25;
    let v = this.surfaces.get(key);
    if (v === undefined) this.surfaces.set(key, (v = Math.floor(this.noises.surface(a * 4, 0, b * 4))));
    return v;
  }
  /** Above this height there is only what fills the world. */
  private top(gx: number, gz: number): number {
    const key = (gx + 2 ** 21) * 2 ** 22 + gz + 2 ** 21;
    let v = this.tops.get(key);
    if (v === undefined) { v = -Infinity; for (const a of [0, 9, 16, 25]) for (const b of [0, 9, 16, 25]) v = Math.max(v, this.surface(gx * 16 + a, gz * 16 + b)); this.tops.set(key, (v += 44)); }
    return v;
  }
  /** The same for a place. */
  over(x: number, z: number): number { return this.top(Math.floor((x - 5) / 16), Math.floor((z - 5) / 16)); }
  private centre(gx: number, gy: number, gz: number): Centre {
    const key = ((gx + 2 ** 21) * 2 ** 22 + gz + 2 ** 21) * 512 + gy + 256;
    let c = this.centres.get(key);
    if (!c) { const r = this.at(gx, gy, gz); this.centres.set(key, (c = { x: gx * 16 + r.int(10), y: gy * 12 + r.int(10), z: gz * 16 + r.int(10) })); }
    return c;
  }
  /** What is at a place that is not ground by itself; `density`: that of the ground there. */
  fluid(x: number, y: number, z: number, density: number): Fluid {
    const world = this.world(y), gx = Math.floor((x - 5) / 16), gy = Math.floor((y + 1) / 12), gz = Math.floor((z - 5) / 16), is = (s: Status): Fluid => (y < s.level ? (s.hot ? 'lava' : 'fluid') : 'air');
    if (y > this.top(gx, gz)) return is(world);
    if (y < world.level && world.hot) return 'lava';
    const key = ((gx + 2 ** 21) * 2 ** 22 + gz + 2 ** 21) * 512 + gy + 256;
    let all = this.near.get(key);
    if (!all) { all = []; for (let a = 0; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = 0; c <= 1; c++) all.push(this.centre(gx + a, gy + b, gz + c)); this.near.set(key, all); }
    let d1 = Infinity, d2 = Infinity, d3 = Infinity, c1 = all[0], c2 = c1, c3 = c1;
    for (const c of all) {
      const dx = c.x - x, dy = c.y - y, dz = c.z - z, d = dx * dx + dy * dy + dz * dz;
      if (d1 >= d) { c3 = c2; c2 = c1; c1 = c; d3 = d2; d2 = d1; d1 = d; } else if (d2 >= d) { c3 = c2; c2 = c; d3 = d2; d2 = d; } else if (d3 >= d) { c3 = c; d3 = d; }
    }
    const s1 = this.status(c1), here = is(s1), k12 = similarity(d1, d2);
    if (k12 <= 0 || (here === 'fluid' && this.world(y - 1).hot && y - 1 < this.world(y - 1).level)) return here;
    let barrier: number | undefined;
    /** How much there is a wall between two of them. */
    const pressure = (a: Status, b: Status): number => {
      const p = is(a), q = is(b);
      if ((p === 'lava' && q === 'fluid') || (p === 'fluid' && q === 'lava')) return 2;
      const apart = Math.abs(a.level - b.level);
      if (!apart) return 0;
      const off = y + 0.5 - (a.level + b.level) / 2, k = apart / 2 - Math.abs(off), g = off > 0 ? (k > 0 ? k / 1.5 : k / 2.5) : k + 3 > 0 ? (k + 3) / 3 : (k + 3) / 10;
      return 2 * (g < -2 || g > 2 ? g : g + (barrier ??= this.noises.barrier(x, y, z)));
    };
    const s2 = this.status(c2);
    if (density + k12 * pressure(s1, s2) > 0) return 'solid';
    const k13 = similarity(d1, d3), k23 = similarity(d2, d3);
    if (k13 > 0 && density + k12 * k13 * pressure(s1, this.status(c3)) > 0) return 'solid';
    if (k23 > 0 && density + k12 * k23 * pressure(s2, this.status(c3)) > 0) return 'solid';
    return here;
  }
  private status(c: Centre): Status { return (c.status ??= this.find(c.x, c.y, c.z)); }
  private find(x: number, y: number, z: number): Status {
    const world = this.world(y);
    let lowest = Infinity, under = false;
    for (const [a, b] of AROUND) {
      const surface = this.surface(x + a * 16, z + b * 16), above = surface + 8, start = !a && !b;
      if (start && y - 12 > above) return world;
      if (start || y + 12 > above) {
        // Near to open water it is that water.
        const there = this.world(above);
        if (above < there.level) { if (start) under = true; else return there; }
      }
      lowest = Math.min(lowest, surface);
    }
    const level = this.level(x, y, z, world, lowest, under);
    return { level, hot: world.hot || (level > DRY && level <= -10 && Math.abs(this.noises.lava(Math.floor(x / 64), Math.floor(y / 40), Math.floor(z / 64))) > 0.3) };
  }
  private level(x: number, y: number, z: number, world: Status, lowest: number, under: boolean): number {
    if (this.noises.exclusion(x, y, z) > 0) return DRY;
    const near = under ? clamp(map(lowest + 8 - y, 0, 64, 1, 0), 0, 1) : 0, flooded = clamp(this.noises.floodedness(x, y, z), -1, 1);
    if (flooded > map(near, 1, 0, -0.3, 0.8)) return world.level;
    if (flooded <= map(near, 1, 0, -0.8, 0.4)) return DRY;
    const cell = Math.floor(y / 40), spread = this.noises.spread(Math.floor(x / 16), cell, Math.floor(z / 16)) * 10;
    return Math.min(lowest, cell * 40 + 20 + Math.floor(spread / 3) * 3);
  }
}
