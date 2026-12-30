// Messages of the page of the item modifier editor, beside those of every editor of forms.
import type { ToExtension as Common } from '../forms/protocol.ts';
import type { ConditionRoot } from '../forms/part.ts';
export type { FileState, ToPage } from '../forms/protocol.ts';

type Path = (string | number)[];
/** Each opens a part of the file in the editor made for it; saved first if need be. */
export type Open =
  | { type: 'openModifier'; id: string }
  /** A number provider in the calculator. */
  | { type: 'editProvider'; path: Path; kind: 'int' | 'float' }
  /** Conditions, or what an item has to be, in the predicate editor. */
  | { type: 'editPredicate'; path: Path; root: ConditionRoot }
  /** Components in the item component editor. */
  | { type: 'editComponents'; path: Path }
  /** A text component in the text component editor. */
  | { type: 'editText'; path: Path }
  /** The functions inside of a function in a tab of their own. */
  | { type: 'editModifier'; path: Path; root: 'modifier' | 'functions' };
export type ToExtension = Common | Open;
