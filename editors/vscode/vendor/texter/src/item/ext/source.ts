// The components of an item in a command, for the predicate editor to edit something inside of them. It follows the item
// through what changes in the file, whether the editor of the item is open or not.
import * as vscode from 'vscode';
import type { CommandSource } from '../../computer/commandSource.ts';
import { tr } from '../core/i18n.ts';
import { writeComponents, type Target } from '../core/locate.ts';
import { equal, type Obj } from '../core/value.ts';
import type { Workbench } from './context.ts';
import * as mcs from '../../../../../src/mcsView.ts';

/** The items that start on a line, in order. */
const onLine = (doc: vscode.TextDocument, targets: Target[], line: number) => targets.filter((t) => mcs.posAt(doc, t.start).line === line).sort((a, b) => a.start - b.start || b.end - a.end);

/** Where an item is, so that it is found again: its line, and which one of that line. */
export function placeOf(wb: Workbench, doc: vscode.TextDocument, t: Target): { line: number; item: number } {
	const line = mcs.posAt(doc, t.start).line;
	return { line, item: onLine(doc, wb.locate(doc).targets, line).findIndex((x) => x.anchor === t.anchor) };
}

export function itemSource(wb: Workbench, file: vscode.Uri, line: number, item: number, lineText?: string): CommandSource {
	let anchor: number | undefined;
	let anchorReal = 0; // in the real file, for .mcs files
	let last: { itemId?: string; components: Obj } | undefined;
	let at = { line, lineText: lineText ?? '', item };
	const watch = vscode.workspace.onDidChangeTextDocument((e) => {
		if (anchor === undefined || e.document.uri.toString() !== file.toString()) return;
		let delta = 0;
		for (const c of e.contentChanges) if (c.rangeOffset + c.rangeLength <= anchorReal) delta += c.text.length - c.rangeLength;
		anchorReal += delta;
		const now = mcs.fromReal(e.document, anchorReal);
		if (now >= 0) anchor = now;
	});
	const find = async (): Promise<{ doc: vscode.TextDocument; t: Target } | undefined> => {
		const doc = await vscode.workspace.openTextDocument(file);
		const { targets } = wb.locate(doc);
		let t: Target | undefined;
		if (last) {
			const was = last;
			t = targets.find((x) => x.anchor === anchor && x.itemId === was.itemId);
			if (!t) { const same = targets.filter((x) => x.itemId === was.itemId && equal(x.components, was.components)); t = same.length === 1 ? same[0] : undefined; }
		} else {
			// After a restart, the line may be another now.
			let l = at.line;
			if (lineText !== undefined && (l >= doc.lineCount || doc.lineAt(l).text !== lineText)) {
				const same = Array.from({ length: doc.lineCount }, (_, i) => i).filter((i) => doc.lineAt(i).text === lineText);
				if (same.length !== 1) return undefined;
				l = same[0];
			}
			t = onLine(doc, targets, l)[item];
		}
		if (!t || !t.closed || t.errors.length) return undefined;
		anchor = t.anchor;
		anchorReal = mcs.toReal(doc, anchor);
		last = { itemId: t.itemId, components: t.components };
		const p = placeOf(wb, doc, t);
		at = { ...p, lineText: doc.lineAt(p.line).text };
		return { doc, t };
	};
	return {
		read: async () => { const x = await find(); return x ? { json: x.t.components } : { error: tr('component.partGone') }; },
		write: async (json) => {
			const x = await find();
			if (!x) throw new Error(tr('component.partGone'));
			const e = writeComponents(mcs.text(x.doc), x.t, json as Obj);
			const edit = new vscode.WorkspaceEdit();
			edit.replace(file, new vscode.Range(mcs.posAt(x.doc, e.start), mcs.posAt(x.doc, e.end)), mcs.escape(x.doc, mcs.posAt(x.doc, e.start), e.text));
			// So that our own change is recognised.
			const before = last;
			last = { itemId: x.t.itemId, components: json as Obj };
			if (!(await vscode.workspace.applyEdit(edit))) { last = before; throw new Error(tr('component.theDocumentCouldNotBeChanged')); }
			if (x.doc.isDirty && !(await x.doc.save())) throw new Error(tr('component.theDocumentCouldNotBeChanged'));
		},
		where: () => at,
		dispose: () => watch.dispose(),
	};
}
