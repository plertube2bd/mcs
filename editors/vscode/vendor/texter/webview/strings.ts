import type { TextStrings } from '../src/text/strings.ts';

/** Put on the page by the extension. */
export const S = (window as unknown as { STRINGS: TextStrings }).STRINGS;
