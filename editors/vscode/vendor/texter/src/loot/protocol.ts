// Messages of the page of the loot table editor, beside those of every editor of forms.
import type { ToExtension as Common, ToPage as CommonPage } from '../forms/protocol.ts';
import type { ConditionRoot } from '../forms/part.ts';
import type { Look } from '../item/core/look.ts';
import type { Obj, Val } from '../item/core/value.ts';
import type { TextureData } from '../item/webview/protocol.ts';
export type { FileState } from '../forms/protocol.ts';

type Path = (string | number)[];
/** Those with a path open that part of the file in the editor made for it; saved first if need be. */
export type Open =
  /** A table written out in an entry, in a tab of its own. */
  | { type: 'editLoot'; path: Path }
  | { type: 'editProvider'; path: Path; kind: 'int' | 'float' }
  | { type: 'editPredicate'; path: Path; root: ConditionRoot }
  | { type: 'editModifier'; path: Path; root: 'modifier' | 'functions' }
  /** The components of a function. */
  | { type: 'editComponents'; path: Path }
  | { type: 'editText'; path: Path }
  /** Pictures of items, the items of tags and other tables. `items`: by keys of the page. */
  | { type: 'read'; version: string; items: Record<string, { id: string; components: Obj }>; tags: string[]; tables: string[] };
export type ToExtension = Common | Open;

export interface Read {
  type: 'read';
  version: string;
  /** Null for an item without a picture. */
  looks: Record<string, Look | null>;
  textures: Record<string, TextureData>;
  tags: Record<string, string[]>;
  /** Null for a table that is not there. */
  tables: Record<string, Val | null>;
}
export type ToPage = CommonPage | Read;
