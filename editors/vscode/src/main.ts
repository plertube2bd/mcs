// The MC# extension: diagnostics (extension.js) plus the text component, calculator and item component editors
// from vendor/ (based on Datapack TextER and Item ComponentER, MIT; see vendor/README.md).
import type * as vscode from 'vscode';
import * as diagnostics from '../extension.js';
import * as texter from '../vendor/texter/src/extension.ts';
import * as items from '../vendor/componenter/src/ext/extension.ts';

export function activate(context: vscode.ExtensionContext) {
	const parts = [['diagnostics', diagnostics], ['text components', texter], ['item components', items]] as const;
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
}
