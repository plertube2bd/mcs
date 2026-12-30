/** What the workers do: they keep the worlds they were told of, and make parts of them. The page does the same where there can be no workers. */
import { FlatWorld, type Tile } from '../tiles/build.ts';
import { ChunkWorld, type Box, type Chunk, type Edit, type Slice, type WorldSpec } from './build.ts';

/** A part of a world: a chunk, what is seen of one at the sides of a box, some columns where it is cut, or a tile of a flat picture. */
export type Work = { kind: 'chunk'; x: number; z: number; edit?: Edit } | { kind: 'cut'; x: number; z: number; box: Box } | { kind: 'slice'; plane: 'xy' | 'zy'; at: number; part: number } | ({ kind: 'tile' } & Tile);
export type Made = Chunk | Slice | ReturnType<FlatWorld['tile']>;
export class Maker {
  private readonly worlds = new Map<number, { rev: number; spec: WorldSpec; chunks?: ChunkWorld; flat?: FlatWorld }>();
  world(client: number, rev: number, spec: WorldSpec) { this.worlds.set(client, { rev, spec }); }
  /** Nothing when it is of a world that is no more. */
  make(client: number, rev: number, work: Work): Made | undefined {
    const w = this.worlds.get(client);
    if (w?.rev !== rev) return undefined;
    if (work.kind === 'tile') return (w.flat ??= new FlatWorld(w.spec)).tile(work);
    const world = (w.chunks ??= new ChunkWorld(w.spec));
    if (work.kind === 'slice') return world.slice(work.plane, work.at, work.part);
    return work.kind === 'cut' ? world.cut(work.x, work.z, work.box) : world.chunk(work.x, work.z, work.edit);
  }
}
/** The memory of what was made, which is given away and not copied. */
export function buffersOf(v: unknown, out: ArrayBufferLike[] = []): ArrayBufferLike[] {
  if (ArrayBuffer.isView(v)) out.push(v.buffer); else if (v && typeof v === 'object' && !Array.isArray(v)) for (const x of Object.values(v)) buffersOf(x, out);
  return out;
}
