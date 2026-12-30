// The MC# extension: diagnostics (extension.js), the language server and the API search, plus the editors
// for text, items, recipes and the other data pack files from vendor/ (Datapack EditER, MIT; see vendor/README.md).
import type * as vscode from 'vscode';
import * as diagnostics from '../extension.js';
import * as texter from '../vendor/texter/src/extension.ts';
import * as apiView from './apiView.ts';
import * as asmConvert from './asmConvert.ts';
import * as language from './language.ts';
import * as testing from './testing.ts';

export function activate(context: vscode.ExtensionContext) {
	const parts = [['diagnostics', diagnostics], ['language server', language], ['API search', apiView], ['tests', testing], ['asm converter', asmConvert], ['editors', texter]] as const;
	for (const [name, part] of parts) {
		try {
			part.activate(context);
		} catch (e) {
			console.error(`MC#: ${name} did not start`, e); // the others still do
		}
	}
}

export function deactivate() {
	diagnostics.deactivate?.();
	return language.deactivate();
}
