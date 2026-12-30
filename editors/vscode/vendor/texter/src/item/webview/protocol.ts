import type { RawData, WorkspaceIds } from '../core/data.ts';
import type { Language } from '../core/i18n.ts';
import type { TargetKind } from '../core/locate.ts';
import type { Obj } from '../core/value.ts';
import type { Look } from '../core/look.ts';

/** A texture as the page draws it. */
export interface TextureData { uri: string; w: number; h: number; animated: boolean; scaling?: { type: string; width?: number; height?: number; border?: number | { left: number; top: number; right: number; bottom: number }; stretch_inner?: boolean } }

export interface ItemState {
	components: Obj;
	itemId?: string;
	count: number;
	version: string;
	lang: Language;
	/** where the version comes from */
	source: string;
	/** bound to a document, or to the item it is in */
	bound: boolean;
	/** It is in a file, itself or in another item, so that the other editors find it there. */
	inFile?: boolean;
	predicate: boolean;
	format: TargetKind;
	label?: string;
	file?: string;
	canChangeItem?: boolean;
	/** why the item cannot be edited right now */
	broken?: string;
	/** an item in a slot of the container of another editor's item */
	nested?: boolean;
}

export type ToWebview =
	/** The tag that was named at a place has another ID now. */
	| { type: 'tagNamed'; path: (string | number)[]; id: string }
	/** `texts`: those of the editor in its language, and English for the rest; the page reads no files. */
	| { type: 'init'; raw: RawData; workspace: WorkspaceIds; state: ItemState; texts: { lang: string; own: Record<string, string>; english: Record<string, string> }; namespacedIds: boolean }
	| { type: 'state'; state: ItemState; reset?: boolean }
	| { type: 'ids'; workspace: WorkspaceIds }
	/** the document has unsaved changes */
	| { type: 'dirty'; dirty: boolean }
	/** asks for changes that were not sent yet, followed by `save` */
	| { type: 'save' }
	| { type: 'saved'; ok: boolean }
	/** How the item looks in the game; `installed` is false when that version of the game is not installed. */
	| { type: 'look'; look: Look; textures: Record<string, TextureData>; installed: boolean; version: string; font: 'editor' | 'minecraft' }
	/** How the items of a container look, and the texture of its window in the game. */
	| { type: 'looks'; id: number; looks: (Look | null)[]; textures: Record<string, TextureData> };

export type ToExtension =
	| { type: 'ready' }
	| { type: 'change'; components: Obj; itemId?: string; count: number }
	| { type: 'version'; version: string }
	| { type: 'copy'; text: string }
	| { type: 'insert'; text: string }
	| { type: 'newFile'; text: string; lang: string }
	| { type: 'save' }
	| { type: 'reveal' }
	| { type: 'looks'; id: number; items: { itemId?: string; components: Obj }[]; gui?: string }
	/** Opens the item of a slot of the container in a tab of its own. */
	| { type: 'openSlot'; slot: number }
	/** Opens an item inside of this one, or the components something has to have, in a tab of its own. */
	| { type: 'openPart'; path: (string | number)[]; kind: 'item' | 'components' }
	/** Opens what an item (the key of a lock) or the components of a block have to be in the predicate editor. */
	| { type: 'editPredicate'; path: (string | number)[]; root: string }
	/** Opens a tag in the tag editor; one that has no file gets one. */
	| { type: 'editTag'; path: (string | number)[]; registry: string; id: string }
	/** Opens the text component at `path` of the components in the text component editor. */
	| { type: 'editText'; path: (string | number)[] };
