import type { Run } from './component.ts';
import type { Completions, Question } from './completions.ts';
import type { VersionChoice } from './definitions.ts';
import type { Layout } from './format.ts';
import type { ShortcutSettings } from './shortcuts.ts';

/** Messages between the extension and the text component editor. */

/** Chosen heights of the output in lines, for commands and for JSON. */
export interface OutputLines { inline?: number; json?: number }
export const MAX_OUTPUT_LINES = 8;
/** How far it grows with its content while no height is chosen. */
export const AUTO_OUTPUT_LINES: Required<OutputLines> = { inline: 4, json: 6 };

export interface SpriteList {
  version: string;
  atlases: { atlas: string; sprites: string[] }[];
  /** Whether pictures can be had: they come from the installed game. */
  images: boolean;
  /** How many to show at once; -1 for all. */
  limit: number;
}
export interface SpriteImage { uri: string; animated: boolean }

/** What a tab is for; the page keeps it, and VS Code keeps it over a restart. */
export interface Place {
  uri: string;
  start: number;
  label: string;
  /** The component as it is in the file, to know it again after a restart. */
  text?: string;
  draft?: string | null;
}

export interface TextState {
  /** Changes whenever the extension replaces the content; stale writes are dropped. */
  revision: number;
  title: string;
  detail: string;
  runs: Run[];
  layout: Layout;
  /** Each line of the page is an element of a list, as in item lore. */
  lines: boolean;
  /** The Minecraft version. */
  version: string;
  choice: VersionChoice;
  keybinds: string[];
  /** For selectors that ask for a type. */
  entityTypes: string[];
  shortcuts: ShortcutSettings;
  /** The text is on a sign, where click events need allow_op_features. */
  onSign: boolean;
  /** On a macro line of a function. */
  macro?: { others: boolean };
  /** Whether forms show lists below their fields. */
  showLists: boolean;
  /** The component as it is in the file, not indented as a whole. */
  source: string;
  /** Where the component is, kept by the page so that a restarted VS Code can bring the tab back. */
  place: Place;
  /** Unsaved content to show instead, when the page is reloaded. */
  draft?: Run[];
  /** The file's component was changed elsewhere while there is a draft. */
  conflict: boolean;
  /** Unsaved content from before a restart whose component could not be found for sure; shown, but not linked to the file. */
  orphan?: boolean;
  outputLines: OutputLines;
  /** True when the user just opened this component. */
  opened: boolean;
}

export type ToTextWebview =
  /** The component moved to another line; nothing else changed. */
  | { type: 'moved'; detail: string; start: number; text: string }
  | { type: 'state'; state: TextState }
  /** The component was written to the file as this (on one line). */
  | { type: 'saved'; source: string; text: string }
  /** The way the component is laid out was changed in the settings. */
  | { type: 'layout'; layout: Layout }
  | { type: 'outputLines'; outputLines: OutputLines }
  | { type: 'shortcuts'; shortcuts: ShortcutSettings }
  | { type: 'showLists'; showLists: boolean }
  | { type: 'sprites'; list: SpriteList }
  /** By "atlas sprite". */
  | { type: 'spriteImages'; images: Record<string, SpriteImage | null> }
  | { type: 'version'; choice: VersionChoice }
  | { type: 'completions'; id: number; answer: Completions }
  | { type: 'copied' }
  | { type: 'conflict' }
  /** The component is gone from the file or no longer readable. */
  | { type: 'lost' };

export type FromTextWebview =
  | { type: 'ready' }
  /** The page's content, on one line; null when it is the same as in the file. */
  | { type: 'draft'; revision: number; source: string | null }
  | { type: 'save'; revision: number; source: string | null }
  | { type: 'version'; version: string }
  | { type: 'complete'; id: number; question: Question }
  | { type: 'sprites' }
  | { type: 'spriteImages'; sprites: string[] }
  | { type: 'copy'; text: string }
  | { type: 'outputLines'; outputLines: OutputLines }
  | { type: 'showSource' };
