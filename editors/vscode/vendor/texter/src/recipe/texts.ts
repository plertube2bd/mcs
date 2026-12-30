// The texts of the recipe editor are in lang/<code>.json under `recipe.` keys. The extension reads them
// and gives them here (setTexts), and to the page, which reads no files.
import { ENGLISH, type Language } from '../langCodes.ts';

let current: Language = ENGLISH;
let own: Record<string, string> = {};
let english: Record<string, string> = {};

export function setTexts(lang: Language, texts: Record<string, string>, englishTexts: Record<string, string>): void {
  current = lang;
  own = lang === ENGLISH ? {} : texts;
  english = englishTexts;
}
export const language = (): Language => current;

/** The text of a key in the language set, with `{0}`, `{1}` … filled in. */
export function tr(key: string, ...args: unknown[]): string {
  return (own[key] ?? english[key] ?? key).replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m));
}
