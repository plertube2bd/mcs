import * as vscode from 'vscode';

/**
 * The settings of the item component editor, `mcsTexter.items.*`. Before MC# 1.2 they were
 * mcsItems.*: a value set there is kept until the new one is set.
 */
export type ItemSetting = 'version' | 'openIn' | 'codeLens' | 'completion' | 'hover' | 'diagnostics' | 'hints';

/** Where each one was. */
const OLD: Record<ItemSetting, string> = {
	version: 'version', openIn: 'openLocation', codeLens: 'codeLens.enable', completion: 'completion.enable',
	hover: 'hover.enable', diagnostics: 'diagnostics.enable', hints: 'diagnostics.hints',
};

export const SECTION = 'mcsTexter.items';

export function itemSetting<T>(name: ItemSetting, fallback: T, uri?: vscode.Uri): T {
	const config = vscode.workspace.getConfiguration(SECTION, uri);
	const set = config.inspect<T>(name);
	if (set?.workspaceFolderValue !== undefined || set?.workspaceValue !== undefined || set?.globalValue !== undefined) return config.get<T>(name, fallback);
	const old = vscode.workspace.getConfiguration('mcsItems', uri).get<unknown>(OLD[name]);
	if (name === 'openIn' && (old === 'newWindow' || old === 'beside')) return (old === 'newWindow' ? 'window' : 'beside') as T;
	if (name !== 'openIn' && old !== undefined && typeof old === typeof fallback) return old as T;
	return config.get<T>(name, fallback);
}

export const affectsItems = (e: vscode.ConfigurationChangeEvent) => e.affectsConfiguration(SECTION) || e.affectsConfiguration('mcsItems');
