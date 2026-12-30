// The texts of the advancement editor are in lang/<code>.json under `advancement.` keys. A text is kept as
// its key and the values that go in it, and written in the language set when it is shown; the extension
// reads the files and gives them here (setTexts), and to the page, which reads no files.
import { ENGLISH, type Language } from '../../langCodes.ts';

/** A text of lang/ with the values of its {0}, {1} …, or a text that is not translated (from mcdoc). */
export type Text = { key: string; args?: TextArg[] } | { raw: string };
export type TextArg = string | number | Text;

export const L = (key: string, ...args: TextArg[]): Text => (args.length ? { key, args } : { key });
export const raw = (text: string): Text => ({ raw: text });

let current: Language = ENGLISH;
let own: Record<string, string> = {};
let english: Record<string, string> = {};

export function setTexts(lang: Language, texts: Record<string, string>, englishTexts: Record<string, string>): void {
  current = lang;
  own = lang === ENGLISH ? {} : texts;
  english = englishTexts;
}
export const language = (): Language => current;

/** A text in the language set, with its values filled in. */
export function tr(text: Text): string {
  if ('raw' in text) return text.raw;
  const s = own[text.key] ?? english[text.key] ?? text.key;
  return s.replace(/\{(\d+)\}/g, (m, i) => {
    const a = text.args?.[Number(i)];
    return a === undefined ? m : typeof a === 'object' ? tr(a) : String(a);
  });
}
/** The text of a key, with values. */
export const t = (key: string, ...args: TextArg[]) => tr(L(key, ...args));
