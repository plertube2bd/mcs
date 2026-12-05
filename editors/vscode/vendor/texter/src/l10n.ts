import * as vscode from 'vscode';
import fs from 'node:fs';

/**
 * The language of the extension: Auto follows VS Code (Korean where VS Code is Korean, English otherwise),
 * or English or Korean whatever VS Code uses. Settings and command names always follow VS Code.
 */

const SETTING = 'mcsTexter.language';
export type Language = 'en' | 'ko';

let folder: vscode.Uri | undefined;
const bundles = new Map<Language, Record<string, string>>();

/** Where the translations are; called once when the extension starts. */
export function initLanguage(extensionUri: vscode.Uri) {
  folder = vscode.Uri.joinPath(extensionUri, 'l10n');
}

/** The language that is used now. */
export function language(): Language {
  const set = vscode.workspace.getConfiguration().get<unknown>(SETTING);
  if (set === 'en' || set === 'ko') return set;
  return vscode.env.language.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

export function onDidChangeLanguage(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration(SETTING)) listener(); });
}

/** Like vscode.l10n.t, in the language that is set: `message` is the English text and the key. */
export function t(message: string, ...args: (string | number)[]): string {
  const lang = language();
  const text = lang === 'en' ? message : bundle(lang)[message] ?? message;
  return text.replace(/\{(\d+)\}/g, (all, n: string) => (args[Number(n)] !== undefined ? String(args[Number(n)]) : all));
}

function bundle(lang: Language): Record<string, string> {
  let found = bundles.get(lang);
  if (!found) {
    try {
      found = JSON.parse(fs.readFileSync(vscode.Uri.joinPath(folder!, `bundle.l10n.${lang}.json`).fsPath, 'utf8')) as Record<string, string>;
    } catch (e) {
      console.error(e);
      found = {};
    }
    bundles.set(lang, found);
  }
  return found;
}
