// Messages between an editor of forms and its page.
import type { RawData } from '../item/core/data.ts';

/** The file as it is now. */
export interface FileState {
  /** Its address, which the page keeps to be opened again after a restart. */
  uri: string;
  /** What may stand there, when it is a condition inside of another file. */
  root?: 'predicate' | 'ref' | 'list' | 'item' | 'components' | 'modifier' | 'functions' | 'dialog' | 'loot' | 'density' | 'noise' | 'block' | 'rule' | 'feature' | 'placed' | 'biomeSource';
  /** The condition is in a command, whose parts the other editors cannot open. */
  inCommand?: boolean;
  /** `line`: its line starts with $, so $(name) is filled when the function runs; `head`: there is one before the part. */
  macro?: { line: boolean; head: boolean };
  /** The JSON of the file; undefined when it is empty or cannot be read. */
  saved?: unknown;
  /** The text of the file, shown below the editor. */
  text: string;
  empty: boolean;
  /** It is a part of what another tab has: changes go there at once, and are saved there. */
  within?: boolean;
  /** Why the file cannot be edited: the file is not JSON, or it is gone. */
  error?: string;
  /** Where the file is, such as data/example/enchantment/lifesteal.json. */
  file: string;
  /** The ID of the file, such as example:lifesteal. */
  id: string;
  /** The Minecraft version the datapack is for, as the version picker shows it. */
  version: string;
  choice: { setting: string; auto: { version: string; fromPack: boolean } };
}

export type ToPage =
  | ({ type: 'init'; texts: { lang: string; own: Record<string, string>; english: Record<string, string> }; raw: RawData; namespacedIds: boolean; pending?: unknown; conflict: boolean } & FileState)
  | ({ type: 'update'; conflict: boolean } & FileState)
  | ({ type: 'saved' } & FileState)
  | { type: 'saveFailed' }
  /** The tag that was named at a place has another ID now. */
  | { type: 'tagNamed'; path: (string | number)[]; id: string }
  /** To a tab with a part of another one: what the part is there now; and whether that has unsaved changes. */
  | { type: 'within'; json: unknown }
  | { type: 'outer'; dirty: boolean; id: string }
  /** To the tab the part is in: its part is to be saved with it, was changed or closed, or has a part of a closed one now. */
  | { type: 'saveNow' }
  | { type: 'partJson'; id: string; json: unknown }
  | { type: 'partClosed'; id: string }
  | { type: 'uses'; uses: Record<string, number> }
  | { type: 'partAdopted'; id: string; from: string; path: (string | number)[]; name: string }
  /** What editors of parts of the file have not saved yet, for the pictures of the whole. */
  | { type: 'parts'; parts: { path: (string | number)[]; json: unknown }[] }
  /** What the datapacks of the workspace name (see projectLists.ts), for the forms to suggest. */
  | { type: 'names'; names: Record<string, string[]> };

export type ToExtension =
  | { type: 'ready' }
  /** The file as the page has it, while it differs from the file. */
  | { type: 'dirty'; dirty: boolean; json?: unknown }
  | { type: 'save' }
  /** It could not be saved for the tab of a part; `clean`: as there was nothing to save. */
  | { type: 'saveRefused'; clean: boolean }
  /** `editor`: another one that edits it. Opens a tab for a part of what this one has, shows it, tells it what the part is now, or closes it as the part is gone. */
  | { type: 'openPart'; id: string; path: (string | number)[]; name: string; json: unknown; editor?: 'noises' | 'worldPredicates' | 'features' | 'biomeSources'; root?: 'block' | 'rule' | 'feature' | 'placed' | 'biomeSource' }
  | { type: 'showPart'; id: string }
  | { type: 'partIs'; id: string; path: (string | number)[]; name: string; json?: unknown; same?: boolean }
  | { type: 'partGone'; id: string }
  /** Asks how often IDs are in the whole that this is a part of. */
  | { type: 'uses'; ids: string[] }
  | { type: 'showSource' }
  /** Opens a tag in TagER; one that has no file gets one, where the user says. `path`: where it is named. */
  | { type: 'editTag'; path: (string | number)[]; registry: string; id: string }
  /** Sets mcsTexter.minecraftVersion, as the other editors do. */
  | { type: 'version'; version: string };
