/** Which chunks are made next, and by whom: the nearest first, and each worker stays in one region, as chunks beside each other have much in common. Nothing of the page here. */
export const keyOf = (x: number, z: number) => `${x} ${z}`;
const REGION = 4;
/** The chunks within so many of a place, the nearest first. */
export function around(x: number, z: number, distance: number): { x: number; z: number; far: number }[] {
  const out: { x: number; z: number; far: number }[] = [], a = Math.floor(x / 16), b = Math.floor(z / 16), n = Math.ceil(distance) + 1;
  for (let i = a - n; i <= a + n; i++) for (let k = b - n; k <= b + n; k++) { const far = Math.hypot(i + 0.5 - x / 16, k + 0.5 - z / 16); if (far <= distance + 0.7) out.push({ x: i, z: k, far }); }
  return out.sort((p, q) => p.far - q.far);
}
export class Plan {
  private readonly owners = new Map<string, number>();
  /** The next chunk for a worker, of those that are missing, sorted by how near they are. */
  next<T extends { x: number; z: number }>(worker: number, missing: readonly T[]): T | undefined {
    const region = (c: { x: number; z: number }) => `${Math.floor(c.x / REGION)} ${Math.floor(c.z / REGION)}`, left = new Set(missing.map(region));
    for (const r of this.owners.keys()) if (!left.has(r)) this.owners.delete(r);
    const own = missing.find((c) => this.owners.get(region(c)) === worker) ?? missing.find((c) => !this.owners.has(region(c))) ?? missing[0];
    if (own && !this.owners.has(region(own))) this.owners.set(region(own), worker);
    return own;
  }
  clear() { this.owners.clear(); }
}
