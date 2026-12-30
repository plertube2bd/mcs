// Messages between the recipe editor and its page.
import type { ShortcutSettings } from '../text/shortcuts.ts';
import type { Pictures } from './pictures.ts';
import type { Completions, Question } from '../text/completions.ts';

/** The file as it is now. */
export interface FileState {
  /** The JSON of the file; undefined when it is empty or cannot be read as a recipe. */
  saved?: unknown;
  /** The text of the file, shown below the crafting table. */
  text: string;
  empty: boolean;
  /** Why the recipe cannot be edited: the file is not a recipe of the crafting table, or it is gone. */
  error?: string;
  /** Where the file is, such as data/example/recipe/torch.json. */
  file: string;
  /** The version of the game the datapack is for, and where that came from. */
  version: string;
  versionNote: string;
  /** The Minecraft version as set (Auto or a version), and what Auto stands for, as the text component editor shows them. */
  choice: { setting: string; auto: { version: string; fromPack: boolean } };
  /** Whether new IDs are written with minecraft: (mcsTexter.namespacedIds), as the type of a recipe is. */
  namespacedIds: boolean;
}

export type ToPage =
  | ({ type: 'init'; uri: string; texts: { lang: string; own: Record<string, string>; english: Record<string, string> }; shortcuts: ShortcutSettings; pending?: unknown; conflict: boolean; outputLines?: number } & FileState)
  | ({ type: 'update'; conflict: boolean } & FileState)
  | ({ type: 'saved' } & FileState)
  | { type: 'saveFailed' }
  /** The tag in a place has another ID now. */
  | { type: 'tagNamed'; place: number; from: string; id: string }
  | { type: 'shortcuts'; shortcuts: ShortcutSettings }
  | ({ type: 'pictures' } & Pictures)
  /** Answers a question of the completion of TextER. */
  | { type: 'completions'; id: number; answer: Completions }
  | { type: 'copied' }
  /** The height of the JSON in lines, chosen in another recipe; undefined is the default. */
  | { type: 'outputLines'; lines?: number };

export type ToExtension =
  | { type: 'ready' }
  /** The recipe as the page has it, while it differs from the file. */
  | { type: 'dirty'; dirty: boolean; recipe?: unknown }
  | { type: 'save' }
  /** `gui`: textures of the windows of the game, under assets/minecraft/textures/gui/container/. */
  | { type: 'pictures'; values: string[]; gui?: string[] }
  | { type: 'complete'; id: number; question: Question }
  | { type: 'showSource' }
  /** Sets mcsTexter.minecraftVersion, as the text component editor does. */
  | { type: 'version'; version: string }
  /** Opens the item component editor on the result, at this path of the JSON; saved first if need be. */
  | { type: 'editResult'; path: string[] }
  /** Opens an item tag in the tag editor; one that has no file gets one. */
  | { type: 'editTag'; place: number; id: string }
  | { type: 'copy'; text: string }
  | { type: 'outputLines'; lines?: number };
