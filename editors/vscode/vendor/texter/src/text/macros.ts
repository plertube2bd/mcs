/**
 * Function macros: a line that starts with $ has $(name) put in before the game reads it.
 * The rules are those of the game's StringTemplate (26.3).
 */

/** A $(name) as a whole value, without quotes around it. */
export const MACRO_VALUE = /^\$\(([^)]*)\)/;

/** Letters and digits of any script, and _; it may be empty. */
export const isMacroName = (name: string) => /^[\p{L}\p{N}_]*$/u.test(name);

export const isMacro = (raw: string) => MACRO_VALUE.test(raw) && MACRO_VALUE.exec(raw)![0] === raw;

export type MacroProblem = { kind: 'unterminated' } | { kind: 'name'; name: string } | { kind: 'none' };

/** What makes the game refuse a macro line, and with it the function; undefined when it is fine. */
export function macroProblem(line: string): MacroProblem | undefined {
  let found = false;
  for (let i = line.indexOf('$('); i >= 0; i = line.indexOf('$(', i + 2)) {
    const end = line.indexOf(')', i + 2);
    if (end < 0) return { kind: 'unterminated' };
    const name = line.slice(i + 2, end);
    // Closed only by a later variable: the first was left open.
    if (name.includes('$(')) return { kind: 'unterminated' };
    if (!isMacroName(name)) return { kind: 'name', name };
    found = true;
    i = end - 1;
  }
  return found ? undefined : { kind: 'none' };
}
