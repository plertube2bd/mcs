/** How the blocks of the ground look in all pictures of it. */
import type { Color } from '../density/mesh.ts';
import type { Path } from '../../item/core/value.ts';
import { colorOf } from './colors.ts';
import type { Hit } from './ground.ts';

const starts = (p: Path | undefined, by: Path) => !!p && by.length <= p.length && by.every((x, i) => x === p[i]);
/** All others stand back when the blocks of one rule are looked for. */
const faint = (c: Color): Color => { const g = (c[0] + c[1] + c[2]) / 3; return c.map((x) => (g * 0.75 + x * 0.25) * 0.45 + 22) as unknown as Color; };
export const colored = (hit: Hit, only?: Path): Color => (only && !starts(hit.path, only) ? faint(colorOf(hit.block)) : colorOf(hit.block));
export const TURF = ['grass_block', 'podzol', 'mycelium', 'crimson_nylium', 'warped_nylium'].map((x) => 'minecraft:' + x);
