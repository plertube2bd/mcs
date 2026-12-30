// The texts are in the files of lang/ (en_us.json, ko_kr.json, …) under keys such as `component.save`.
// The extension reads them and gives them here (setTexts), also to the page, which reads no files.
import { ENGLISH, type Language } from '../../langCodes.ts';

export type { Language } from '../../langCodes.ts';
let current: Language = ENGLISH;
let own: Record<string, string> = {};
let english: Record<string, string> = {};

/** The language and its texts, with English for what it does not have. */
export function setTexts(lang: Language, texts: Record<string, string>, englishTexts: Record<string, string>): void {
	current = lang;
	own = lang === ENGLISH ? {} : texts;
	english = englishTexts;
}
export const language = (): Language => current;

/** The text of a key in the language set, and `{0}`, `{1}` … filled in. Do not call it while a module is loading. */
export function tr(key: string, ...args: unknown[]): string {
	return (own[key] ?? english[key] ?? key).replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m));
}
