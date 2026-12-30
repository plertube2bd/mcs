// Codes of languages, as the game names them (en_us, ko_kr, ja_jp, zh_cn, pt_br, …); used by the extension,
// the pages and the tools, so nothing of VS Code here.

/** A language: the name of its file in lang/, without .json. */
export type Language = string;
export const ENGLISH = 'en_us';

/** The language of a locale of VS Code (ko, ja, zh-cn, pt-br, …) among those there are files for. */
export function localeLanguage(locale: string | undefined, codes: Language[]): Language | undefined {
  const l = (locale ?? '').toLowerCase().replace('-', '_');
  return codes.find(c => c === l) ?? codes.find(c => c.split('_')[0] === l.split('_')[0]);
}

/** For the lang attribute of a page: ko_kr → ko-KR. */
export function htmlLang(code: Language): string {
  const [a, b] = code.split('_');
  return b ? `${a}-${b.toUpperCase()}` : a;
}
