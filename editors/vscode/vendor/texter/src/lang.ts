import * as vscode from 'vscode';
import fs from 'node:fs';
import { ENGLISH, localeLanguage, type Language } from './langCodes.ts';

/**
 * The language of the extension. Each file in lang/ is one, named as the game names its own (en_us.json,
 * ko_kr.json, ja_jp.json, …): adding a file adds a language. Auto follows the language of VS Code, English
 * where there is no file for it. Settings and command names always follow VS Code.
 */

export type { Language } from './langCodes.ts';
export { ENGLISH, htmlLang } from './langCodes.ts';

const SETTING = 'mcsTexter.language';
/** What the setting held before it named the files. */
const OLD: Record<string, Language> = { en: 'en_us', ko: 'ko_kr' };

let folder: vscode.Uri | undefined;
const bundles = new Map<Language, Record<string, string>>();
let known: Language[] | undefined;

/** Where the translations are; called once when the extension starts. */
export function initLanguage(extensionUri: vscode.Uri) {
  folder = vscode.Uri.joinPath(extensionUri, 'lang');
}

/** The languages there are files for, English first. */
export function languages(): Language[] {
  if (!known) {
    let files: string[] = [];
    try { files = fs.readdirSync(folder!.fsPath); } catch (e) { console.error(e); }
    const codes = files.filter(f => /^[a-z]{2,3}_[a-z0-9]{2,4}\.json$/.test(f)).map(f => f.slice(0, -5));
    known = [ENGLISH, ...codes.filter(c => c !== ENGLISH).sort()];
  }
  return known;
}

/** The language that is used now. */
export function language(): Language {
  const set = vscode.workspace.getConfiguration().get<unknown>(SETTING);
  if (typeof set === 'string' && set !== 'auto') {
    const code = OLD[set] ?? set;
    if (languages().includes(code)) return code;
  }
  return localeLanguage(vscode.env.language, languages()) ?? ENGLISH;
}

export function onDidChangeLanguage(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration(SETTING)) listener(); });
}

/** The text of a key, as Minecraft names them (`text.save`), in the language that is set; English where it has none. */
export function t(key: string, ...args: (string | number)[]): string {
  const text = bundle(language())[key] ?? bundle(ENGLISH)[key] ?? key;
  return text.replace(/\{(\d+)\}/g, (all, n: string) => (args[Number(n)] !== undefined ? String(args[Number(n)]) : all));
}

/** The texts of a part (`component.`, `computer.`) for a page: those of the language, and English for the rest. */
export function textsFor(prefix: string, lang: Language = language()): { lang: Language; own: Record<string, string>; english: Record<string, string> } {
  const pick = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(prefix)));
  return { lang, own: lang === ENGLISH ? {} : pick(bundle(lang)), english: pick(bundle(ENGLISH)) };
}

/** The texts with the key of a Mac. Those of package.json are read by VS Code itself. */
export const withCmd = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.replace(/\bCtrl\b/g, 'Cmd')]));
function bundle(lang: Language): Record<string, string> {
  let found = bundles.get(lang);
  if (!found) {
    try {
      found = JSON.parse(fs.readFileSync(vscode.Uri.joinPath(folder!, `${lang}.json`).fsPath, 'utf8')) as Record<string, string>;
    } catch (e) {
      console.error(e);
      found = {};
    }
    // Its keys are those of the computer; Alt is written on a Mac too.
    if (process.platform === 'darwin') found = withCmd(found);
    bundles.set(lang, found);
  }
  return found;
}
