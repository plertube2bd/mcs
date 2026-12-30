/** PresetER edits a dimension of a preset as DimensionER does one in a file of its own: what the page takes for the file is the part of the preset. */
import { full } from '../../item/core/data.ts';
import { get, isObj, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import type { Shell } from '../webview/shell.ts';

/** `world`: a world type with its dimensions; `flat`: a preset of flat worlds. */
export type PresetKind = 'world' | 'flat';
export const presetKind = (file: string): PresetKind | undefined => (/[\\/]worldgen[\\/]world_preset[\\/]/.test(file) ? 'world' : /[\\/]worldgen[\\/]flat_level_generator_preset[\\/]/.test(file) ? 'flat' : undefined);
export const OVERWORLD = 'minecraft:overworld', VANILLA = [OVERWORLD, 'minecraft:the_nether', 'minecraft:the_end'];
/** The dimensions of a world type: those of the game first, in their order. */
export function dimensionsIn(preset: Obj): string[] {
  const all = isObj(preset.dimensions) ? Object.keys(preset.dimensions) : [], place = (k: string) => { const i = VANILLA.indexOf(full(k)); return i < 0 ? VANILLA.length : i; };
  return all.map((k, i) => ({ k, i })).sort((a, b) => place(a.k) - place(b.k) || a.i - b.i).map((x) => x.k);
}
/** Where something of the dimension is in the file, and the other way around; undefined for what is not of this dimension. */
export function outward(kind: PresetKind, dimension: string, path: Path): Path {
  if (kind === 'world') return ['dimensions', dimension, ...path];
  return path[0] === 'generator' && path[1] === 'settings' ? ['settings', ...path.slice(2)] : path;
}
export function inward(kind: PresetKind, dimension: string, path: Path): Path | undefined {
  if (kind === 'world') return path[0] === 'dimensions' && path[1] === dimension ? path.slice(2) : undefined;
  return path[0] === 'settings' ? ['generator', ...path] : undefined;
}
/** The dimension as if it were the file. `dimension`: the key of the one that is edited. */
export function partOf(file: Shell, kind: PresetKind, dimension: () => string | undefined): Shell {
  let made: { of: Val | undefined; is: Obj } | undefined;
  const empty: Obj = {}, to = (path: Path) => outward(kind, dimension() ?? OVERWORLD, path);
  const read = (from: Obj): Obj => {
    if (kind === 'world') { const k = dimension(), v = k === undefined ? undefined : get(from, ['dimensions', k]); return isObj(v as Val) ? v as Obj : empty; }
    return { type: OVERWORLD, generator: { type: 'minecraft:flat', settings: from.settings ?? {} } };
  };
  return {
    // The same object as long as nothing is changed: what is made from it is kept by that.
    get draft() { if (kind === 'world') return read(file.draft); if (made?.of !== file.draft) made = { of: file.draft, is: read(file.draft) }; return made.is; },
    get saved() { return read(file.saved); },
    get engine() { return file.engine; }, get version() { return file.version; }, get id() { return full(dimension() ?? OVERWORLD); }, get file() { return file.file; }, get issues() { return file.issues; }, set issues(x) { file.issues = x; },
    root() { return file.rootOf('dimension', this.draft); }, rootOf: file.rootOf, recheck: file.recheck, send: file.send,
    change(next, redraw, hold) {
      if (kind === 'world' && dimension() === undefined) return;
      file.change(set(file.draft, kind === 'world' ? to([]) : ['settings'], kind === 'world' ? next : get(next, ['generator', 'settings']) as Val) as Obj, redraw, hold);
    },
    set(path, value, redraw) { file.set(to(path), value, redraw); },
    host: {
      get engine() { return file.engine; }, snbt: false, textButtons: true,
      get: (path) => file.host.get(to(path)), set: (path, value, again, typing) => file.host.set(to(path), value, again, typing),
      editText: (path) => file.host.editText?.(to(path)), editTag: (path, registry, id) => file.host.editTag?.(to(path), registry, id),
    },
  };
}
/** The name of a preset is in a resource pack, by this key. */
export const nameKey = (kind: PresetKind, id: string) => `${kind === 'world' ? 'generator' : 'flat_world_preset'}.${full(id).replace(':', '.').replaceAll('/', '.')}`;
/** The tags whose presets the game shows where a world is created, and what is in them without a data pack. */
export const LISTS = {
  world: [{ tag: 'minecraft:normal', game: ['normal', 'flat', 'large_biomes', 'amplified', 'single_biome_surface'] }, { tag: 'minecraft:extended', game: ['debug_all_block_states'] }],
  flat: [{ tag: 'minecraft:visible', game: ['classic_flat', 'tunnelers_dream', 'water_world', 'overworld', 'snowy_kingdom', 'bottomless_pit', 'desert', 'redstone_ready', 'the_void'] }],
} as const;
