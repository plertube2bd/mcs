// Messages of the page of the filter editor, beside those of every editor of forms.
import type { RegistryFile } from '../extraRegistries.ts';
import type { ToExtension as Common, ToPage as CommonToPage } from '../forms/protocol.ts';
import type { Kind, Version } from './core.ts';
export type { FileState } from '../forms/protocol.ts';

export type Asked =
  /** Asks for the kind of the pack and the versions of the game. */
  | { type: 'about' }
  /** Asks for a list of files the extension does not have. */
  | { type: 'files'; version: string; list: string }
  | { type: 'autoFill' };
export type ToExtension = Common | Asked;
export type ToPage = CommonToPage
  /** `kind`: by the folders beside the file; undefined when they do not tell. `lists`: of files, beside those of the forms. */
  | { type: 'about'; kind?: Kind; versions: Version[]; lists: RegistryFile }
  | { type: 'files'; version: string; list: string; ids?: string[] };
