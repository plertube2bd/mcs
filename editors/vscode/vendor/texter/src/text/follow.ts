/** Following a piece of a file, such as a text component or a command line, through the edits made to the file. */

export interface Change { rangeOffset: number; rangeLength: number; text: string }
/** Where a deleted piece was, so that putting it back (by undo, for example) is recognised. */
export interface Deleted { at: number; inside: number }

/**
 * Where the piece that was `text` at `start` is after `changes`, which all count from the text before them,
 * as those of one change event of VS Code do. Text put in right where it starts goes before it; for a whole
 * line (`line`), only new lines do, since other text put there becomes part of the line.
 */
export function follow(start: number, text: string, changes: readonly Change[], deleted?: Deleted, line = false): { start: number; deleted?: Deleted } {
  let at = start;
  const end = start + text.length;
  for (const c of changes) {
    if (deleted) {
      if (c.rangeOffset === deleted.at && c.text.startsWith(text, deleted.inside)) {
        at = deleted.at + deleted.inside;
        deleted = undefined;
      }
      continue;
    }
    if (c.text === '' && end > start && c.rangeOffset <= start && c.rangeOffset + c.rangeLength >= end) {
      deleted = { at: c.rangeOffset, inside: start - c.rangeOffset };
      continue;
    }
    const before = c.rangeOffset + c.rangeLength <= start
      && (c.rangeOffset < start || (line ? /\n$/.test(c.text) : c.rangeLength === 0));
    if (before) at += c.text.length - c.rangeLength;
  }
  return { start: at, deleted };
}
