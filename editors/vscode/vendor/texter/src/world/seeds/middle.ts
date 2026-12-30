/** Where the game looks at the biome of a structure: at the middle of its first piece, which lies as the random numbers of its chunk have it, and not at the middle of the chunk. Nothing of the page here. */
import { compareVersions, full } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { startOf } from '../structure/random.ts';
import { boxOf, turnPlace, type Turned } from '../structure/template.ts';

/** How often a first piece is chosen, and how wide and deep it is. */
type Start = readonly [weight: number, wide: number, deep: number];
export type Middle = { kind: 'at'; x: number; z: number } | { kind: 'anywhere' } | { kind: 'piece'; starts: readonly Start[]; /** From how many heights one is chosen first. */ heights: number; /** The block of the piece that is put at the corner of the chunk. */ anchor?: readonly [number, number] };
/** The first pieces of the game's own structures, in the order of their pools. */
const STARTS: Record<string, readonly Start[]> = {
  'village/plains/town_centers': [[50, 9, 9], [50, 10, 10], [50, 8, 15], [50, 11, 11], [1, 9, 9], [1, 10, 10], [1, 8, 15], [1, 11, 11]],
  'village/desert/town_centers': [[98, 17, 9], [98, 12, 12], [49, 15, 15], [2, 17, 9], [2, 12, 12], [1, 15, 15]],
  'village/savanna/town_centers': [[100, 14, 12], [50, 11, 11], [150, 9, 11], [150, 9, 9], [2, 14, 12], [1, 11, 11], [3, 9, 11], [3, 9, 9]],
  'village/snowy/town_centers': [[100, 12, 8], [50, 11, 9], [150, 7, 7], [2, 12, 8], [1, 11, 9], [3, 7, 7]],
  'village/taiga/town_centers': [[49, 22, 18], [49, 9, 9], [1, 22, 18], [1, 9, 9]],
  'pillager_outpost/base_plates': [[1, 16, 16]],
  'trail_ruins/tower': [[1, 5, 5], [1, 5, 5], [1, 7, 7], [1, 7, 7], [1, 7, 7]],
  'trial_chambers/chamber/end': [[1, 19, 19], [1, 19, 19]],
  'ancient_city/city_center': [[1, 18, 41], [1, 18, 41], [1, 18, 41]],
  'bastion/starts': [[1, 46, 46], [1, 30, 48], [1, 38, 38], [1, 16, 32]],
};
const TENTS: readonly Start[] = [0, 0, 1, 0, 0, 0, 0, 1, 0, 0].map((small) => [1, small ? 6 : 8, 8]), CORNER: Middle = { kind: 'at', x: 0, z: 0 }, CENTER: Middle = { kind: 'at', x: 8, z: 8 };

/** From how many heights a provider chooses with one random number; none when it takes others. */
function heightsIn(v: Val | undefined): number | undefined {
  if (!isObj(v) || !v.type) return 1;
  const at = (x: Val | undefined) => (isObj(x) ? num(x.absolute) : undefined), low = at(v.min_inclusive as Val), high = at(v.max_inclusive as Val), kind = full(String(v.type));
  return kind === 'minecraft:constant' ? 1 : kind === 'minecraft:uniform' && low !== undefined && high !== undefined ? high - low + 1 : undefined;
}
export function middleOf(s: Obj, version: string): Middle {
  if (compareVersions(version, '1.18') < 0) return CENTER;
  switch (full(String(s.type ?? '')).replace('minecraft:', '')) {
    case 'jigsaw': {
      const pool = full(String(s.start_pool ?? '')).replace('minecraft:', ''), starts = STARTS[pool] ?? (pool.startsWith('abandoned_camp/tent/') ? TENTS : undefined), heights = heightsIn(s.start_height as Val), anchor = s.start_jigsaw_name === undefined ? undefined : pool === 'ancient_city/city_center' ? [13, 20] as const : null;
      // Of one that is not known the middle is mostly near the corner, around which it is turned.
      return starts && heights && anchor !== null ? { kind: 'piece', starts, heights, ...(anchor ? { anchor } : {}) } : CORNER;
    }
    case 'mineshaft': return { kind: 'at', x: 8, z: 0 };
    case 'woodland_mansion': case 'end_city': return { kind: 'at', x: 7, z: 7 };
    case 'fortress': case 'stronghold': case 'ruined_portal': return CORNER;
    case 'nether_fossil': return { kind: 'anywhere' };
    default: return CENTER;
  }
}
/** The block at which the biome is looked at, for a structure in a chunk. */
export function placeOf(m: Middle, seed: bigint, x: number, z: number): [number, number] {
  if (m.kind === 'at') return [x * 16 + m.x, z * 16 + m.z];
  const r = startOf(seed, x, z);
  if (m.kind === 'anywhere') { const a = r.int(16); return [x * 16 + a, z * 16 + r.int(16)]; }
  if (m.heights > 1) r.int(m.heights);
  const turn = r.int(4) as Turned;
  let at = r.int(m.starts.reduce((n, [w]) => n + w, 0)), i = 0;
  for (; i < m.starts.length - 1; i++) { at -= m.starts[i][0]; if (at < 0) break; }
  const [ax, , az] = m.anchor ? turnPlace([m.anchor[0], 0, m.anchor[1]], turn) : [0, 0, 0], b = boxOf([m.starts[i][1], 1, m.starts[i][2]], [x * 16 - ax, 0, z * 16 - az], turn);
  return [Math.trunc((b.x0 + b.x1) / 2), Math.trunc((b.z0 + b.z1) / 2)];
}
