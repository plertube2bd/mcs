/** The filter of a pack.mcmeta, which hides files of the packs loaded before it. Nothing of VS Code here. */
import { inRanges } from '../item/core/data.ts';
import { FORMATS } from '../text/versions.ts';
import { formatOf, type Kind, type Version } from './core.ts';

export interface Rule { namespace?: string; path?: string }

/** Files of the game that can be chosen: the list of misode/mcmeta they are in, their folder, and how they end. */
export interface Files { list: string; folder: string; /** Before 1.21. */ old?: string; ending: string; /** The first format with them. */ since?: number; /** misode/mcmeta has no list of them for single versions. */ unlisted?: true }
export const FILES: Record<Kind, Files[]> = {
  data: [
    { list: 'recipe', folder: 'recipe', old: 'recipes', ending: '.json' },
    { list: 'advancement', folder: 'advancement', old: 'advancements', ending: '.json' },
    { list: 'loot_table', folder: 'loot_table', old: 'loot_tables', ending: '.json' },
    { list: 'enchantment', folder: 'enchantment', ending: '.json', since: 42 },
    { list: 'villager_trade', folder: 'villager_trade', ending: '.json', since: 95 },
    { list: 'damage_type', folder: 'damage_type', ending: '.json', since: 12 },
    { list: 'structure', folder: 'structure', old: 'structures', ending: '.nbt' },
    { list: 'tag/item', folder: 'tags/item', old: 'tags/items', ending: '.json' },
    { list: 'tag/block', folder: 'tags/block', old: 'tags/blocks', ending: '.json' },
    { list: 'tag/entity_type', folder: 'tags/entity_type', old: 'tags/entity_types', ending: '.json' },
  ],
  resource: [
    { list: 'texture', folder: 'textures', ending: '.png' },
    { list: 'model', folder: 'models', ending: '.json' },
    { list: 'item_definition', folder: 'items', ending: '.json', since: 44 },
    { list: 'block_definition', folder: 'blockstates', ending: '.json' },
    { list: 'sound', folder: 'sounds', ending: '.ogg', unlisted: true },
    { list: 'font', folder: 'font', ending: '.json' },
    { list: 'lang', folder: 'lang', ending: '.json', unlisted: true },
  ],
};
/** For 1.21, 24w21a named the folders in the singular, and 24w19a those of tags before. */
const singular = (f: Files) => (f.folder.startsWith('tags/') ? 43 : 45);
/** The first formats with a filter (1.19). */
const FIRST: Record<Kind, number> = { data: 10, resource: 9 };

const major = (v: unknown): number | undefined => { const n: unknown = Array.isArray(v) ? v[0] : v; return typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : undefined; };
/** The oldest and the newest format a pack says it is for. */
export function rangeOf(meta: unknown): [number, number] | undefined {
  const pack = (meta as { pack?: Record<string, unknown> } | undefined)?.pack;
  if (typeof pack !== 'object' || pack === null) return undefined;
  const s = pack.supported_formats as { min_inclusive?: unknown; max_inclusive?: unknown } | unknown[] | number | undefined;
  const [from, to] = Array.isArray(s) ? [s[0], s[1] ?? s[0]] : typeof s === 'object' && s !== null ? [s.min_inclusive, s.max_inclusive] : [s, s];
  const min = major(pack.min_format) ?? major(from) ?? major(pack.pack_format), max = major(pack.max_format) ?? major(to) ?? major(pack.pack_format) ?? min;
  return min === undefined || max === undefined ? undefined : [Math.min(min, max), max];
}
/** The kinds of files there are in these formats. */
export const filesOf = (kind: Kind, [, max]: [number, number]) => FILES[kind].filter((f) => max >= (f.since ?? 0));
export const hasFilter = (kind: Kind, [, max]: [number, number]) => max >= FIRST[kind];

/** The version whose files are listed for a pack: the newest it is for, a release where there is one. */
export function versionFor(versions: Version[], kind: Kind, [, max]: [number, number]): Version | undefined {
  const top = versions.find((v) => formatOf(v, kind)[0] <= max);
  return top && (versions.find((v) => !v[3] && formatOf(v, kind)[0] === formatOf(top, kind)[0]) ?? top);
}

const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The folder as a pack of these formats has it, as a pattern: with both names when it is for versions of both. */
export function folderPattern(f: Files, kind: Kind, [min, max]: [number, number]): string {
  if (!f.old || kind !== 'data' || min >= singular(f)) return f.folder;
  return max < singular(f) ? f.old : f.folder + 's?';
}
/** What was chosen of a folder: all of it, a folder in it (story/), or a file (story/root). */
export function rule(f: Files, kind: Kind, range: [number, number], chosen: string): Rule {
  const path = `^${folderPattern(f, kind, range)}/${quote(chosen)}` + (chosen && !chosen.endsWith('/') ? quote(f.ending) + '$' : '');
  return { namespace: '^minecraft$', path };
}
/**
 * The IDs of these files in the data of the extension (registries.json: for each list, its IDs by the versions that
 * have them): of the version, or for a snapshot of the release after it. Undefined when they are not there.
 */
export function bundledIds(data: { versions: { id: string }[]; reg: Record<string, { v: string; g: Record<string, string> }> }, version: Version, list: string): string[] | undefined {
  const format = version[1][0], at = data.versions.map((v) => FORMATS[v.id]);
  if (format < at[0]) return undefined;
  const next = at.findIndex((f) => f >= format), index = next < 0 ? at.length - 1 : next;
  const found = data.reg[list];
  if (!found || !inRanges(found.v, index)) return undefined;
  return Object.entries(found.g).flatMap(([k, ids]) => (inRanges(k, index) ? ids.split(' ') : [])).sort();
}
/** The folders right in a list of IDs, with how many files they have. */
export function foldersOf(ids: string[]): [string, number][] {
  const found = new Map<string, number>();
  for (const id of ids) { const i = id.indexOf('/'); if (i > 0) found.set(id.slice(0, i + 1), (found.get(id.slice(0, i + 1)) ?? 0) + 1); }
  return [...found];
}

const unquote = (s: string) => s.replace(/\\([.*+?^${}()|[\]\\])/g, '$1');
/** What a rule hides, as `rule` writes it: the kind of files, and what was chosen of them. Undefined for others. */
export function readRule(r: unknown, kind: Kind): { files: Files; chosen: string; folder: string } | undefined {
  const { namespace, path, ...rest } = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
  if (namespace !== '^minecraft$' || typeof path !== 'string' || Object.keys(rest).length) return undefined;
  for (const files of FILES[kind]) {
    for (const folder of [files.folder, ...(files.old ? [files.old, files.folder + 's?'] : [])]) {
      if (!path.startsWith(`^${folder}/`)) continue;
      const left = path.slice(folder.length + 2), end = quote(files.ending) + '$';
      const chosen = unquote(left.endsWith(end) ? left.slice(0, -end.length) : left);
      const whole = left === '' || left.endsWith('/');
      if (whole ? left === quote(chosen) : left === quote(chosen) + end && chosen && !chosen.endsWith('/')) return { files, chosen, folder };
    }
  }
  return undefined;
}

/** The rules of a pack.mcmeta. */
export function rulesOf(meta: unknown): unknown[] {
  const block = (meta as { filter?: { block?: unknown } } | undefined)?.filter?.block;
  return Array.isArray(block) ? block : [];
}
/** The pack.mcmeta with these rules; without any, it has no filter. */
export function withRules(meta: Record<string, unknown>, rules: unknown[]): Record<string, unknown> {
  const { filter, ...rest } = meta;
  const { block: _, ...more } = (typeof filter === 'object' && filter !== null && !Array.isArray(filter) ? filter : {}) as Record<string, unknown>;
  const next = { ...more, ...(rules.length ? { block: rules } : {}) };
  if (!Object.keys(next).length) return rest;
  return { ...meta, filter: next };
}

const matches = (pattern: unknown, s: string) => { if (typeof pattern !== 'string') return true; try { return new RegExp(pattern).test(s); } catch { return false; } };
/** Those of the IDs whose files these rules hide, in the newest version the pack is for. */
export function hidden(ids: string[], f: Files, kind: Kind, [, max]: [number, number], rules: unknown[]): string[] {
  const folder = folderPattern(f, kind, [max, max]);
  const of = rules.filter((r): r is Rule => typeof r === 'object' && r !== null && matches((r as Rule).namespace, 'minecraft'));
  return ids.filter((id) => of.some((r) => matches(r.path, `${folder}/${id}${f.ending}`)));
}
