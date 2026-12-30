/** The IDs of the registries of the game, from the lists that are in the extension. */
import { compareVersions, inRanges } from '../item/core/data.ts';

export interface Lists { versions?: { id: string }[]; reg: Record<string, { v: string; g: Record<string, string> }> }
/** Those of a registry (`tag/item` for its tags) in a version, without minecraft:; undefined when it is not listed. The first of `data` has the versions. */
export function idsOf(data: Lists[], version: string, registry: string): string[] | undefined {
  const known = data[0].versions!.map((v) => v.id), index = Math.max(0, known.filter((v) => compareVersions(v, version) <= 0).length - 1);
  const found = data.map((d) => d.reg[registry]).find((r) => r && inRanges(r.v, index));
  return found && Object.entries(found.g).flatMap(([k, ids]) => (inRanges(k, index) ? ids.split(' ') : [])).sort();
}
