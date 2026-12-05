import path from 'node:path';
import { language } from '../l10n.ts';

// The calculator's texts are one table (media/computer/i18n.js) for the extension and its page, so both always agree.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let I18n: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Core: any;

/** Uses the language of Datapack TextER (`mcsTexter.language`). */
export function applyLanguage(extensionPath: string): string {
  I18n ??= require(path.join(extensionPath, 'media', 'computer', 'i18n.js'));
  Core ??= require(path.join(extensionPath, 'media', 'computer', 'core.js'));
  I18n.setLang(language());
  Core.applyLang();
  return I18n.getLang();
}

export function currentLanguage(): string { return I18n ? I18n.getLang() : 'en'; }

export function tr(key: string, ...args: unknown[]): string { return I18n ? I18n.t(key, ...args) : key; }
