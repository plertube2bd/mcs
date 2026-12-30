// Messages of the page of the predicate editor, beside those of every editor of forms.
import type { ToExtension as Common } from '../forms/protocol.ts';
export type { FileState, ToPage } from '../forms/protocol.ts';

/** Opens a number provider of the file in the calculator; saved first if need be. */
export interface EditProvider { type: 'editProvider'; path: (string | number)[]; kind: 'int' | 'float' }
/** Opens the components at a path of the file in the item component editor; saved first if need be. */
export interface EditComponents { type: 'editComponents'; path: (string | number)[] }
/** Opens what the components at a path of the file have to be in a tab of its own; saved first if need be. */
export interface EditPart { type: 'editPart'; path: (string | number)[] }
export type ToExtension = Common | EditProvider | EditComponents | EditPart;
