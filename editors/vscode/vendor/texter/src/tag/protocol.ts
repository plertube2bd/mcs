// Messages of the page of the tag editor, beside those of every editor of forms.
import type { ToExtension as Common, ToPage as CommonPage } from '../forms/protocol.ts';
import type { Look } from '../item/core/look.ts';
import type { TextureData } from '../item/webview/protocol.ts';
import type { Graph } from './core.ts';
export type { FileState } from '../forms/protocol.ts';

export type Open =
  /** What there is of the registry of the tag. */
  | { type: 'resources'; version: string }
  | { type: 'pictures'; version: string; ids: string[] }
  /** The file of another tag of the registry; without #. */
  | { type: 'openTag'; id: string };
export type ToExtension = Common | Open;

export interface Resources {
  type: 'resources';
  version: string;
  registry: string;
  /** IDs of the game, and its tags without #. */
  ids: string[];
  tags: string[];
  /** Whether these are all the game has. */
  complete: { ids: boolean; tags: boolean };
  /** The tags in each tag of the game and of the datapacks of the workspace, without the file that is edited. */
  graph: Graph;
  /** Tags whose files are in the workspace. */
  files: string[];
  /** The names of the game in its language. */
  names: Record<string, string>;
}
/** A picture is a model as the inventory shows it, or a texture; null for one that has none. */
export interface Pictures { type: 'pictures'; version: string; pictures: Record<string, { look: Look } | { texture: string } | null>; textures: Record<string, TextureData> }
export type ToPage = CommonPage | Resources | Pictures;
