// The dialog in a command of a function, for the dialog editor: found again through what changes in the file.
import * as vscode from 'vscode';
import type { CommandSource } from '../computer/commandSource.ts';
import { equal, isObj, type Val } from '../item/core/value.ts';
import { t } from '../lang.ts';
import { needsMacro, ownMacros } from './core.ts';
import { dialogsIn, rewrite, type Spot } from './locate.ts';

const lineOf = (doc: vscode.TextDocument, s: Spot) => doc.positionAt(s.from).line;
/** The dialog written out in the command that starts on a line, or goes on there. */
export function dialogOnLine(doc: vscode.TextDocument, line: number): Spot | undefined {
  return dialogsIn(doc.getText()).find((s) => line >= lineOf(doc, s) && line <= doc.positionAt(s.to).line);
}

/** What comes before the dialog in its command: `dialog show @s `. */
const headOf = (text: string, s: Spot) => text.slice(s.from, s.node?.start ?? s.start);
/** The $ in front of a command that has no macro: the game cannot load a function with such a line. */
export const needless = (text: string, s: Spot, json: Val | undefined) => s.macro && !headOf(text, s).includes('$(') && !ownMacros(json);

export function dialogSource(file: vscode.Uri, line: number, lineText?: string): CommandSource {
  let anchor: number | undefined;
  let last: Val | undefined;
  let macro = { line: false, head: false };
  let at = { line, lineText: lineText ?? '' };
  const watch = vscode.workspace.onDidChangeTextDocument((e) => {
    if (anchor === undefined || e.document.uri.toString() !== file.toString()) return;
    let delta = 0;
    for (const c of e.contentChanges) if (c.rangeOffset + c.rangeLength <= anchor) delta += c.text.length - c.rangeLength;
    anchor += delta;
  });
  const usable = (s: Spot | undefined): s is Spot => !!s?.node && !s.broken && isObj(s.node.val);
  const find = async (): Promise<{ doc: vscode.TextDocument; spot: Spot } | undefined> => {
    const doc = await vscode.workspace.openTextDocument(file);
    const spots = dialogsIn(doc.getText());
    let spot: Spot | undefined;
    if (anchor !== undefined) {
      spot = spots.find((s) => s.from === anchor);
      // The file was written anew, by git for example: found by what it is.
      if (!spot) { const same = spots.filter((s) => s.node && equal(s.node.val, last)); spot = same.length === 1 ? same[0] : undefined; }
    } else {
      // After a restart, the line may be another now.
      spot = spots.find((s) => lineOf(doc, s) === at.line && (lineText === undefined || doc.lineAt(at.line).text === lineText));
      if (!spot && lineText !== undefined) { const same = spots.filter((s) => doc.lineAt(lineOf(doc, s)).text === lineText); spot = same.length === 1 ? same[0] : undefined; }
    }
    if (!usable(spot)) return undefined;
    anchor = spot.from;
    last = spot.node!.val;
    macro = { line: spot.macro, head: headOf(doc.getText(), spot).includes('$(') };
    at = { line: lineOf(doc, spot), lineText: doc.lineAt(lineOf(doc, spot)).text };
    return { doc, spot };
  };
  return {
    read: async () => { const x = await find(); return x ? { json: x.spot.node!.val } : { error: t('dialog.partLost') }; },
    write: async (json) => {
      const x = await find();
      if (!x) throw new Error(t('dialog.partLost'));
      const { doc, spot } = x, text = doc.getText();
      const before = last;
      const edit = new vscode.WorkspaceEdit();
      const place = (start: number, end: number) => new vscode.Range(doc.positionAt(start), doc.positionAt(end));
      // $(name) is only filled in a line that starts with $.
      const dollar = !spot.macro && needsMacro(before, json as Val) ? '$' : '';
      edit.replace(file, place(spot.from, spot.node!.end), dollar + (needless(text, spot, json as Val) ? headOf(text, spot).slice(1) : headOf(text, spot).replace(/^\//, dollar ? '' : '/')) + rewrite(text, spot.node, json as Val));
      const from = anchor;
      last = json as Val;
      if (!(await vscode.workspace.applyEdit(edit))) { last = before; throw new Error(t('dialog.saveFailed')); }
      anchor = from;
      if (doc.isDirty && !(await doc.save())) throw new Error(t('dialog.saveFailed'));
    },
    where: () => at,
    macro: () => macro,
    dispose: () => watch.dispose(),
  };
}
