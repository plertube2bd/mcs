// Messages of the page of the dialog editor, beside those of every editor of forms.
import type { Issue } from '../item/core/engine.ts';
import type { Font, Look } from '../item/core/look.ts';
import type { TextureData } from '../item/webview/protocol.ts';
import type { ToExtension as Common, ToPage as CommonPage } from '../forms/protocol.ts';
import type { PreviewFont } from '../previewFont.ts';
import type { Scene } from './scene.ts';
export type { FileState } from '../forms/protocol.ts';

type Path = (string | number)[];
export type Open =
  /** The picture of a dialog. `have`: the textures the page has already. */
  | { type: 'draw'; turn: number; version: string; json: unknown; have: string[] }
  /** A text component in the text component editor. */
  | { type: 'editText'; path: Path }
  /** An item in the item component editor. */
  | { type: 'editItem'; path: Path }
  /** A dialog inside of this one, in a tab of its own. */
  | { type: 'editDialog'; path: Path }
  /** Takes the $ away in front of a command without a macro. */
  | { type: 'plainLine' }
  /** The file of another dialog. */;
export type ToExtension = Common | Open;

export interface Picture {
  type: 'picture';
  turn: number;
  scene: Scene;
  font: Font;
  /** Whether text is drawn with it or with the font of VS Code (mcsTexter.universal.font). */
  drawn: PreviewFont;
  /** What is wrong with the commands of its clicks. */
  issues: Issue[];
  /** Of the items of the body, by their place in it. */
  looks: Record<number, Look | null>;
  textures: Record<string, TextureData>;
  /** The game is on this computer, so its pictures are there. */
  installed: boolean;
  version: string;
}
export type ToPage = CommonPage | Picture;
