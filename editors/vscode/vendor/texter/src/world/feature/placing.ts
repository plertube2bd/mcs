/** What a placement comes to: how many times it is tried in a chunk after each of its modifiers, and at which heights. Nothing of the page here. */
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { added, chancesOf, heightsOf, listOf, meanOf, mixed, typeOf, type Chances, type Span } from './numbers.ts';

/** `each`: on average; `sure`: whether something was left out that depends on the world, such as the blocks that are there. */
export interface Outcome { each: number; sure: boolean; steps: number[]; heights?: Chances; surface: boolean }
export function outcomeOf(list: Val | undefined, span: Span): Outcome {
  let each = 1, sure = true, heights: Chances | undefined, surface = false;
  const steps: number[] = [], go = (m: Obj) => {
    switch (typeOf(m)) {
      case 'count': case 'count_on_every_layer': each *= Math.max(0, meanOf(chancesOf(m.count)) ?? 1); if (typeOf(m) !== 'count') surface = true; break;
      case 'rarity_filter': each /= Math.max(1, num(m.chance) ?? 1); break;
      case 'random_chance': each *= num(m.chance) ?? 1; break;
      // The noise is rarely far from its middle.
      case 'noise_threshold_count': { const t = Math.max(-1, Math.min(1, num(m.noise_level) ?? 0)), below = 1 / (1 + Math.exp(-3.4 * t)); each *= below * (num(m.below_noise) ?? 0) + (1 - below) * (num(m.above_noise) ?? 0); sure = false; break; }
      case 'noise_based_count': { let sum = 0; const o = num(m.noise_offset) ?? 0, k = num(m.noise_to_count_ratio) ?? 0; for (let i = 0; i < 200; i++) sum += Math.max(0, Math.ceil((Math.sin(i * 1.7) * Math.cos(i * 0.9) * 0.7 + o) * k)); each *= sum / 200; sure = false; break; }
      case 'cuboid': each *= (meanOf(chancesOf(m.xz_size)) ?? 1) ** 2 * (meanOf(chancesOf(m.y_size)) ?? 1); break;
      case 'height_range': heights = heightsOf(m.height, span); break;
      case 'heightmap': heights = undefined; surface = true; break;
      case 'offset': case 'random_offset': { const y = chancesOf((typeOf(m) === 'offset' ? m.y : m.y_spread) as Val); if (heights && y && y.of.length < 64) heights = added(heights, y); break; }
      case 'fixed_placement': each *= listOf(m.positions).length; sure = false; break;
      case 'randomly_selected': { const all = listOf(m.placements).filter(isObj), start = { each, heights }, ends = all.map((x) => { each = start.each; heights = start.heights; go(x); return { each, heights }; }); each = ends.length ? ends.reduce((n, e) => n + e.each, 0) / ends.length : 0; heights = ends.length && ends.every((e) => e.heights) ? mixed(ends.map((e) => ({ of: e.heights!, share: 1 / ends.length }))) : undefined; break; }
      case 'block_predicate_filter': case 'environment_scan': case 'surface_relative_threshold_filter': case 'surface_water_depth_filter': case 'carving_mask': sure = false; break;
    }
  };
  for (const [i, m] of listOf(list).entries()) { if (isObj(m)) go(m); steps[i] = each; }
  return { each, sure, steps, heights, surface: surface && !heights };
}
