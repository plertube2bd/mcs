/** Tags of a data pack: which registry they are of, what is in them, and tags that contain each other. Nothing of the page or VS Code here. */
import { compareVersions, full, short } from '../item/core/data.ts';
import { isObj, type Obj, type Val } from '../item/core/value.ts';

/** The folders of tags before 1.21 (24w19a), by their registries. The others were named as their registry already. */
export const OLD_FOLDERS: Record<string, string> = { blocks: 'block', items: 'item', entity_types: 'entity_type', fluids: 'fluid', game_events: 'game_event', functions: 'function' };

/** Registries whose folders are in worldgen, by the names they have elsewhere. */
const WORLDGEN = ['biome', 'structure', 'configured_feature', 'placed_feature', 'feature', 'configured_carver', 'density_function', 'noise', 'noise_settings', 'structure_set', 'world_preset', 'flat_level_generator_preset', 'template_pool', 'processor_list', 'block_state_provider'];
/** In which folder of `tags` those of a registry are. */
export function folderOf(registry: string, version: string): string {
  const id = short(registry);
  if (compareVersions(version, '1.21') < 0) { const old = Object.entries(OLD_FOLDERS).find(([, x]) => x === id); if (old) return old[0]; }
  return WORLDGEN.includes(id) ? 'worldgen/' + id : id;
}
export interface Place { id: string; /** Without minecraft:, such as item or worldgen/biome. */ registry: string; /** That of the file, such as items. */ folder: string }
/** The tag a file is: data/<namespace>/tags/<registry>/<path>.json. */
export function placeOf(file: string): Place | undefined {
  const m = /\/data\/([^/]+)\/tags\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  if (!m) return undefined;
  const parts = m[2].split('/'), depth = parts[0] === 'worldgen' ? 2 : 1;
  if (parts.length <= depth) return undefined;
  const folder = parts.slice(0, depth).join('/');
  return { id: `${m[1]}:${parts.slice(depth).join('/')}`, registry: OLD_FOLDERS[folder] ?? folder, folder };
}

// ---- values ------------------------------------------------------------------------------------------------

export const ID = /^#?[a-z0-9_.-]+:[a-z0-9_./-]+$/;
/** #planks and minecraft:stone with their namespace. */
export const named = (id: string) => (id.startsWith('#') ? '#' + full(id.slice(1)) : full(id));
export const valuesOf = (tag: Val | undefined): Val[] => (isObj(tag) && Array.isArray(tag.values) ? tag.values : []);
export const idOf = (v: Val | undefined): string => (typeof v === 'string' ? v : isObj(v) && typeof v.id === 'string' ? v.id : '');
export const isTag = (id: string) => id.startsWith('#');
/** Without one that is required and not there, the game does not load the tag. */
export const isRequired = (v: Val | undefined) => !(isObj(v) && v.required === false);
/** The ID alone where nothing more has to be said. */
export const valueFor = (id: string, required: boolean, old?: Val): Val => {
  const { id: _, required: __, ...rest } = isObj(old) ? old : ({} as Obj);
  return required && !Object.keys(rest).length ? id : { id, ...(required ? {} : { required: false }), ...rest };
};
export const withValues = (tag: Val | undefined, values: Val[]): Val => ({ ...(isObj(tag) ? tag : {}), values });
/** Those that are not there yet, at the end. */
export function add(tag: Val | undefined, ids: string[]): Val {
  const old = valuesOf(tag), have = new Set(old.map((v) => named(idOf(v))));
  return withValues(tag, [...old, ...ids.filter((id) => !have.has(named(id)) && have.add(named(id)))]);
}
/** Moves some, which stay in their order, before the one at `before`; also tells where they are then. */
export function move(tag: Val, from: number[], before: number): { tag: Val; at: number[] } {
  const values = valuesOf(tag), moved = new Set(from), start = values.slice(0, before).filter((_, i) => !moved.has(i));
  const some = values.filter((_, i) => moved.has(i)), rest = values.slice(before).filter((_, i) => !moved.has(i + before));
  return { tag: withValues(tag, [...start, ...some, ...rest]), at: some.map((_, i) => start.length + i) };
}

// ---- selecting ---------------------------------------------------------------------------------------------

export interface Picked<K> { keys: Set<K>; /** Where a range starts. */ from?: K }
/** After a click, as in the lists of VS Code: one alone, with Ctrl one more or less, with Shift all from the last one to it. */
export function pick<K>(old: Picked<K>, order: K[], key: K, how: { ctrl: boolean; shift: boolean }): Picked<K> {
  if (how.shift && old.from !== undefined && order.includes(old.from)) {
    const a = order.indexOf(old.from), b = order.indexOf(key);
    return { keys: new Set([...(how.ctrl ? old.keys : []), ...order.slice(Math.min(a, b), Math.max(a, b) + 1)]), from: old.from };
  }
  if (!how.ctrl) return { keys: new Set([key]), from: key };
  const keys = new Set(old.keys);
  if (!keys.delete(key)) keys.add(key);
  return { keys, from: key };
}

// ---- tags that contain each other ----------------------------------------------------------------------------

/** The tags in each tag, by their IDs without #. */
export type Graph = Record<string, string[]>;
/** The tags a tag names, by their IDs without #. */
export const tagsIn = (tag: Val | undefined): string[] => valuesOf(tag).map(idOf).filter(isTag).map((x) => named(x).slice(1));

/** The way from one tag to another over the tags in them, both included; undefined when there is none. */
export function wayTo(graph: Graph, from: string, to: string): string[] | undefined {
  const came = new Map<string, string | undefined>([[from, undefined]]);
  for (const at of came.keys()) {
    if (at === to) {
      const way: string[] = [];
      for (let x: string | undefined = at; x !== undefined; x = came.get(x)) way.unshift(x);
      return way;
    }
    // It grows while it is gone through: the shortest way is found first.
    for (const next of graph[at] ?? []) if (!came.has(next)) came.set(next, at);
  }
  return undefined;
}
/** The circle that a tag in `self` closes, such as a → b → a; undefined when it closes none. */
export function circle(graph: Graph, self: string, inner: string): string[] | undefined {
  const back = wayTo(graph, inner, self);
  return back && [self, ...back];
}
/** A circle that a tag leads into without being in it itself. */
export function circleBelow(graph: Graph, self: string, inner: string): string[] | undefined {
  const seen = new Set<string>(), open: string[] = [];
  const visit = (at: string): string[] | undefined => {
    const i = open.indexOf(at);
    if (i >= 0) return [...open.slice(i), at];
    if (seen.has(at) || at === self) return undefined;
    seen.add(at);
    open.push(at);
    for (const next of graph[at] ?? []) { const found = visit(next); if (found) return found; }
    open.pop();
    return undefined;
  };
  return visit(inner);
}

// ---- problems ----------------------------------------------------------------------------------------------

export interface Problem { index: number; severity: 'error' | 'warning'; kind: 'id' | 'missing' | 'elsewhere' | 'twice' | 'circle' | 'below'; way?: string[] }
/**
 * `known`: the IDs there are, those of tags with #; undefined while they are not known. `complete`: whether those of
 * the game are all in it, so that another minecraft: ID is wrong.
 */
export function problemsOf(tag: Val | undefined, self: string, graph: Graph, known: Set<string> | undefined, complete: { ids: boolean; tags: boolean }): Problem[] {
  const out: Problem[] = [], seen = new Set<string>(), own: Graph = { ...graph, [self]: [...new Set([...(graph[self] ?? []), ...tagsIn(tag)])] };
  valuesOf(tag).forEach((v, index) => {
    const written = idOf(v), id = named(written);
    if (!ID.test(id)) { out.push({ index, severity: 'error', kind: 'id' }); return; }
    if (seen.has(id)) out.push({ index, severity: 'warning', kind: 'twice' });
    seen.add(id);
    if (isTag(id)) {
      const way = circle(own, self, id.slice(1)), below = way ? undefined : circleBelow(own, self, id.slice(1));
      if (way) out.push({ index, severity: 'error', kind: 'circle', way });
      if (below) out.push({ index, severity: 'warning', kind: 'below', way: below });
    }
    if (known && !known.has(id) && isRequired(v)) out.push(/^#?minecraft:/.test(id) && (isTag(id) ? complete.tags : complete.ids) ? { index, severity: 'error', kind: 'missing' } : { index, severity: 'warning', kind: 'elsewhere' });
  });
  return out;
}

// ---- search ------------------------------------------------------------------------------------------------

/** Those that have all the words, in their ID or their name in the game; the ones that start with them first. */
export function search(ids: string[], text: string, names: Record<string, string>): string[] {
  const words = text.trim().toLowerCase().split(/[\s_]+/).filter(Boolean);
  if (!words.length) return ids;
  const bare = (s: string) => s.replace(/^(#?)minecraft:/, '$1'), start = bare(text.trim().toLowerCase().replace(/\s+/g, '_'));
  const rank = (id: string) => {
    const all = `${id} ${bare(id)} ${names[id] ?? ''}`.toLowerCase();
    if (!words.every((w) => all.includes(bare(w)))) return 9;
    const short = bare(id), last = short.replace(/^.*[:/]/, '').replace(/^#/, '');
    return short === start || last === start ? 0 : short.startsWith(start) || last.startsWith(start) ? 1 : 2;
  };
  return ids.map((id) => [rank(id), id] as const).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
}

// ---- find --------------------------------------------------------------------------------------------------

export interface FindOptions { case: boolean; word: boolean; regex: boolean }
/** Tells whether an ID, as it is or without minecraft:, or its name in the game has the text; undefined for a regular expression that is none. */
export function matcher(text: string, o: FindOptions): ((id: string, name?: string) => boolean) | undefined {
  let re: RegExp;
  try { re = new RegExp(o.regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), o.case ? 'g' : 'gi'); } catch { return undefined; }
  const letter = /[\p{L}\p{N}_]/u;
  const has = (s: string) => {
    re.lastIndex = 0;
    if (!o.word) return re.test(s);
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const end = m.index + m[0].length;
      if (m[0] && !(letter.test(s[m.index - 1] ?? '') && letter.test(m[0][0])) && !(letter.test(s[end] ?? '') && letter.test(m[0].at(-1)!))) return true;
      re.lastIndex = m.index + 1;
    }
    return false;
  };
  return (id, name) => has(id) || has(id.replace(/^(#?)minecraft:/, '$1')) || (name !== undefined && has(name));
}
