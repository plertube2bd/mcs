// The editors' access to documents. For .mcs files this is the function-file view of mcsViewCore.ts;
// for every other document it is the document itself.
import * as vscode from 'vscode';
import fs from 'node:fs';
import path from 'node:path';
import { buildView, escapeAt, realOffset, viewOffset, type View } from './mcsViewCore.ts';

const cache = new WeakMap<vscode.TextDocument, { version: number; view: View }>();

export const isMcs = (uri: vscode.Uri) => uri.path.endsWith('.mcs');

function view(doc: vscode.TextDocument): View {
	let hit = cache.get(doc);
	if (!hit || hit.version !== doc.version) cache.set(doc, (hit = { version: doc.version, view: buildView(doc.getText()) }));
	return hit.view;
}

export const text = (doc: vscode.TextDocument): string => (isMcs(doc.uri) ? view(doc).text : doc.getText());
export const posAt = (doc: vscode.TextDocument, offset: number): vscode.Position => doc.positionAt(isMcs(doc.uri) ? realOffset(view(doc), offset) : offset);
export const offAt = (doc: vscode.TextDocument, pos: vscode.Position): number => (isMcs(doc.uri) ? viewOffset(view(doc), doc.offsetAt(pos)) : doc.offsetAt(pos));
export const escape = (doc: vscode.TextDocument, at: vscode.Position, s: string): string => (isMcs(doc.uri) ? escapeAt(view(doc), doc.offsetAt(at), s) : s);
export const toReal = (doc: vscode.TextDocument, offset: number): number => (isMcs(doc.uri) ? realOffset(view(doc), offset) : offset);

/** Where a remembered spot of a .mcs file is after changes (change offsets are those of the real file). */
export function follow(doc: vscode.TextDocument, real: number, changes: readonly vscode.TextDocumentContentChangeEvent[]): { real: number; offset: number } {
	let r = real;
	for (const c of changes) if (c.rangeOffset + c.rangeLength <= real && c.rangeOffset < real) r += c.text.length - c.rangeLength;
	return { real: r, offset: viewOffset(view(doc), r) };
}

/** The lowest Minecraft version the project of a .mcs file builds for (mcs.json "minecraft"), or undefined. */
export function projectVersion(uri: vscode.Uri): string | undefined {
	if (uri.scheme !== 'file' || !isMcs(uri)) return undefined;
	for (let dir = path.dirname(uri.fsPath); ; dir = path.dirname(dir)) {
		const file = path.join(dir, 'mcs.json');
		if (fs.existsSync(file)) {
			try {
				const mc: unknown = JSON.parse(fs.readFileSync(file, 'utf8')).minecraft;
				return typeof mc === 'string' ? mc.split('-')[0].trim() : undefined;
			} catch { return undefined; }
		}
		if (path.dirname(dir) === dir) return undefined;
	}
}
