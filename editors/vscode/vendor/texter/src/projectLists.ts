import * as vscode from 'vscode';
import type { ProjectIndex } from './text/projectIndex.ts';

/**
 * What the datapacks of the workspace name, for the forms to suggest as TextER does: scoreboard objectives, teams,
 * tags, score holders, storages and their paths, functions; and the IDs of their files (predicates, loot tables, …).
 * Names without a registry are under `%` and the attribute of the game's definitions that asks for them.
 */
export const NAME_ATTRIBUTES = ['objective', 'team', 'tag', 'score_holder', 'nbt_path', 'translation_key', 'item_slots', 'entity'] as const;

const range = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name}.${i}`);
/** The slots of the game, as /item and the slot predicates name them; with * for all of a kind. */
const SLOTS = [
  'contents', 'weapon', 'weapon.mainhand', 'weapon.offhand', 'weapon.*', 'armor.head', 'armor.chest', 'armor.legs', 'armor.feet', 'armor.body', 'armor.*', 'saddle',
  'container.*', ...range('container', 54), 'hotbar.*', ...range('hotbar', 9), 'inventory.*', ...range('inventory', 27), 'enderchest.*', ...range('enderchest', 27),
  'horse.saddle', 'horse.chest', 'horse.*', ...range('horse', 15), 'villager.*', ...range('villager', 8), 'player.cursor', 'player.crafting.*', ...range('player.crafting', 4),
];
const SELECTORS = ['@s', '@p', '@a', '@e', '@r', '@n'];

/** Folders of the old names, as registries. */
const FOLDERS: Record<string, string> = {
  functions: 'function', predicates: 'predicate', loot_tables: 'loot_table', item_modifiers: 'item_modifier', advancements: 'advancement',
  recipes: 'recipe', structures: 'structure',
};
/** Those of tags alone. */
const TAG_FOLDERS: Record<string, string> = { blocks: 'block', items: 'item', entity_types: 'entity_type', fluids: 'fluid', game_events: 'game_event' };
/** Other names that the definitions have for the same. */
const SAME: Record<string, string> = { 'worldgen/biome': 'biome', 'tag/worldgen/biome': 'tag/biome' };

const sorted = (xs: Iterable<string>) => [...new Set(xs)].filter(Boolean).sort();

/** The names the project uses, by `%attribute` or registry. */
export async function projectNames(project: ProjectIndex): Promise<Record<string, string[]>> {
  const f = await project.facts();
  return {
    '%objective': sorted(f.objectives),
    '%team': sorted(f.teams),
    '%tag': sorted(f.tags),
    '%score_holder': sorted(f.holders),
    '%nbt_path': sorted(Object.values(f.storagePaths).flat()),
    '%translation_key': sorted(f.lang),
    '%item_slots': SLOTS,
    '%entity': [...SELECTORS, ...sorted(f.holders)],
    storage: sorted(f.storages),
    function: sorted(f.functions),
    weighed_sound_event: sorted(f.sounds),
  };
}

/** The IDs of the files of the datapacks of the workspace, by registry (`tag/…` for tags). */
export async function packFileIds(): Promise<Record<string, string[]>> {
  const ids: Record<string, Set<string>> = {};
  try {
    for (const uri of await vscode.workspace.findFiles('**/data/*/**/*.{json,mcfunction,nbt}', '**/{node_modules,.git}/**', 30000)) {
      const m = /\/data\/([a-z0-9_.-]+)\/([^/]+)\/(.+)\.(json|mcfunction|nbt)$/.exec(uri.path);
      if (!m) continue;
      let [, ns, folder, rest] = m;
      let prefix = '';
      if (folder === 'tags') {
        const i = rest.indexOf('/');
        if (i < 0) continue;
        prefix = 'tag/';
        folder = rest.slice(0, i);
        rest = rest.slice(i + 1);
      }
      // Registries in folders (worldgen/biome) keep the first folder of the rest.
      if (folder === 'worldgen') {
        const i = rest.indexOf('/');
        if (i < 0) continue;
        folder = 'worldgen/' + rest.slice(0, i);
        rest = rest.slice(i + 1);
      }
      (ids[prefix + (FOLDERS[folder] ?? (prefix ? TAG_FOLDERS[folder] : undefined) ?? folder)] ??= new Set()).add(`${ns}:${rest}`);
    }
  } catch { /* no workspace */ }
  for (const [k, other] of Object.entries(SAME)) if (ids[k]) ids[other] ??= ids[k];
  return Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, sorted(v)]));
}

/** Both, lists of the same key joined. */
export function joinNames(...all: Record<string, string[]>[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const one of all) for (const [k, v] of Object.entries(one)) out[k] = out[k] ? sorted([...out[k], ...v]) : v;
  return out;
}
