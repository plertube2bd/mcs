/**
 * What a command has, for an editor of something inside of it: the provider of a compute command (made by the
 * calculators), or the components of an item (made by the item component editor). They follow it through the file.
 */
import type { Uri } from 'vscode';

export interface CommandSource {
  read(): Promise<{ json: unknown } | { error: string }>;
  write(json: unknown): Promise<void>;
  /** Where the command is now. */
  where(): { line: number; lineText: string; item?: number };
  /** `line`: it starts with $, so that $(name) in it is filled when the function runs; `head`: there is one before what is edited. */
  macro?(): { line: boolean; head: boolean };
  dispose(): void;
}
export const commandSources: {
  make?: (file: Uri, line: number, lineText?: string) => CommandSource;
  /** `item`: which one of the items of the line. */
  item?: (file: Uri, line: number, item: number, lineText?: string) => CommandSource;
  /** The dialog written out in the command. */
  dialog?: (file: Uri, line: number, lineText?: string) => CommandSource;
} = {};
