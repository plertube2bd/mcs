/**
 * IDs of the game by version, from data/item/registries.json (generated for Datapack EditER from misode/mcmeta; see data/NOTICE.md).
 * Each registry lists groups of names by the range of versions (indices of `versions`) they exist in.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { compareVersions } from '../core/versions.ts';
import type { Registries } from '../core/protocol.ts';
import { withExtraRegistries } from '../../extraRegistries.ts';

interface File {
  versions: { id: string }[];
  reg: Record<string, { v: string; g: Record<string, string> }>;
}

let file: File | undefined;
const cache = new Map<string, Registries>();

export function registriesFor(extensionPath: string, version: string): Registries {
  const known = cache.get(version);
  if (known) return known;
  if (!file) {
    file = JSON.parse(fs.readFileSync(path.join(extensionPath, 'data', 'item', 'registries.json'), 'utf8')) as File;
    // Every registry the forms may ask for: biomes, structures, types of conditions, … as well.
    try { file.reg = withExtraRegistries(file.reg, JSON.parse(fs.readFileSync(path.join(extensionPath, 'data', 'enchantment', 'registries.json'), 'utf8')).reg); } catch { /* without them */ }
  }
  // The newest listed version that is not newer than the one asked for.
  let index = 0;
  file.versions.forEach((v, i) => { if (compareVersions(v.id, version) <= 0) index = i; });
  const out: Registries = {};
  for (const name of Object.keys(file.reg)) {
    const reg = file.reg[name];
    if (!reg) continue;
    const ids: string[] = [];
    for (const [range, names] of Object.entries(reg.g)) {
      const [from, to = from] = range.split('-').map(Number);
      if (index >= from && index <= to) for (const n of names.split(' ')) if (n) ids.push((name.startsWith('tag/') ? '#' : '') + 'minecraft:' + n);
    }
    out[name] = ids.sort();
  }
  cache.set(version, out);
  return out;
}
