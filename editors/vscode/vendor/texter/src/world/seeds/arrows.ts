/** The pictures of the resource pack of Coordinate ResolvER: each texture of a block that turns by its place has an arrow to its top. Nothing of the page or VS Code here. */
import { short } from '../../item/core/data.ts';
import type { Side } from './turns.ts';

type Color = readonly [number, number, number];
/** `flag`: beside the arrow, as mirror images of these are in the world too; `gray`: the game colors it itself. */
interface Look { color: Color; flag?: boolean; gray?: boolean }
const POWDERS: Record<string, Color> = { white: [225, 227, 227], orange: [227, 131, 31], magenta: [192, 83, 184], light_blue: [74, 180, 213], yellow: [232, 199, 54], lime: [125, 189, 41], pink: [228, 153, 181], gray: [76, 81, 84], light_gray: [154, 154, 148], cyan: [36, 147, 157], purple: [131, 55, 177], blue: [70, 73, 166], brown: [125, 84, 53], green: [97, 119, 44], red: [168, 54, 50], black: [25, 26, 31] };
export const ARROWS: Record<string, Look> = {
  grass_block_top: { color: [150, 150, 150], gray: true }, dirt: { color: [134, 96, 67] }, sand: { color: [203, 190, 142] }, red_sand: { color: [190, 102, 33] }, podzol_top: { color: [98, 68, 26] }, mycelium_top: { color: [111, 98, 101] }, rooted_dirt: { color: [152, 112, 86] }, dirt_path_top: { color: [148, 121, 65] },
  netherrack: { color: [110, 42, 42] }, stone: { color: [125, 125, 125], flag: true }, deepslate: { color: [80, 80, 83], flag: true }, deepslate_top: { color: [88, 88, 91], flag: true }, bedrock: { color: [70, 70, 70], flag: true }, sculk: { color: [12, 42, 52], flag: true },
  ...Object.fromEntries(Object.entries(POWDERS).map(([k, color]) => [`${k}_concrete_powder`, { color }])),
};
/** Which texture a block has on a side. */
export function textureOf(block: string, side: Side): string {
  const id = short(block);
  if (['grass_block', 'podzol', 'mycelium', 'dirt_path'].includes(id)) return side === 'down' ? 'dirt' : id + '_top';
  return id === 'deepslate' && (side === 'up' || side === 'down') ? 'deepslate_top' : id;
}
export const WIDE = 32;
/** The pixels of a texture, four numbers for each. */
export function pixelsOf(texture: string): Uint8ClampedArray<ArrayBuffer> {
  const { color, flag } = ARROWS[texture], out = new Uint8ClampedArray(WIDE * WIDE * 4);
  // How far a pixel is outside of the arrow, which points up, or of what is beside it.
  const inside = (x: number, y: number, more: number) => { const dx = Math.abs(x - 15.5); return (y >= 4 - more && y <= 15 + more && dx <= (y - 4) * 0.95 + 0.6 + more) || (y >= 15 - more && y <= 27 + more && dx <= 2.6 + more); }, beside = (x: number, y: number, more: number) => !!flag && x >= 23 - more && x <= 27 + more && y >= 20 - more && y <= 26 + more;
  for (let y = 0; y < WIDE; y++) for (let x = 0; x < WIDE; x++) {
    const edge = x === 0 || y === 0 || x === WIDE - 1 || y === WIDE - 1, c: readonly number[] = inside(x, y, 0) ? [255, 255, 255] : beside(x, y, 0) ? [255, 213, 74] : inside(x, y, 1.6) || beside(x, y, 1.6) ? [12, 12, 12] : color.map((v) => v * (edge ? 0.62 : 1));
    out.set([c[0], c[1], c[2], 255], (y * WIDE + x) * 4);
  }
  return out;
}
