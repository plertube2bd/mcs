import type { RawData, WorkspaceIds } from '../core/data.ts';
import type { Language } from '../core/i18n.ts';
import type { TargetKind } from '../core/locate.ts';
import type { Obj } from '../core/value.ts';

export interface ItemState {
	components: Obj;
	itemId?: string;
	count: number;
	version: string;
	lang: Language;
	/** where the version comes from */
	source: string;
	/** bound to a document */
	bound: boolean;
	predicate: boolean;
	format: TargetKind;
	label?: string;
	file?: string;
	canChangeItem?: boolean;
	/** why the item cannot be edited right now */
	broken?: string;
}

export type ToWebview =
	| { type: 'init'; raw: RawData; workspace: WorkspaceIds; state: ItemState }
	| { type: 'state'; state: ItemState; reset?: boolean }
	| { type: 'ids'; workspace: WorkspaceIds }
	/** the document has unsaved changes */
	| { type: 'dirty'; dirty: boolean }
	/** asks for changes that were not sent yet, followed by `save` */
	| { type: 'save' }
	| { type: 'saved'; ok: boolean };

export type ToExtension =
	| { type: 'ready' }
	| { type: 'change'; components: Obj; itemId?: string; count: number }
	| { type: 'version'; version: string }
	| { type: 'copy'; text: string }
	| { type: 'insert'; text: string }
	| { type: 'newFile'; text: string; lang: string }
	| { type: 'save' }
	| { type: 'reveal' };
