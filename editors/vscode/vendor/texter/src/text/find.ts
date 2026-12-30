/** Finding and replacing as in the text editor of VS Code. */

export interface FindOptions { query: string; matchCase: boolean; wholeWord: boolean; regex: boolean }

/** A place in the lines joined by line breaks, and what the groups of a regular expression matched there. */
export interface Hit { start: number; end: number; groups: (string | undefined)[] }

/** Stands for something that is not text: no text matches it, and "." does not either. */
export const NOT_TEXT = '\u2028';
const NOT_TEXT_INLINE = '\ufffc';
/** Far more than anyone looks through. */
const MAX_HITS = 20_000;
const SEPARATORS = '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?\n' + NOT_TEXT + NOT_TEXT_INLINE;

export const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, c => (c === '-' ? '-' : '\\' + c));

/** Which hits count: those in the selection searched in, for example. All of them, for replacing all. */
export interface FindLimits { keep?: (start: number, end: number) => boolean; all?: boolean }

/** Undefined when the regular expression is not written correctly. */
export function findIn(lines: string[], { query, matchCase, wholeWord, regex }: FindOptions, { keep, all }: FindLimits = {}): Hit[] | undefined {
  const most = all ? Infinity : MAX_HITS;
  const hits: Hit[] = [];
  if (!query) return hits;
  const across = regex && speaksOfLineBreaks(query);
  let pattern: RegExp;
  try {
    pattern = new RegExp(regex ? query : escapeRegex(query), 'gu' + (across ? 'm' : '') + (matchCase ? '' : 'i'));
  } catch {
    return undefined;
  }
  const search = (text: string, offset: number) => {
    for (const m of text.matchAll(pattern)) {
      const start = m.index, end = start + m[0].length;
      if (m[0].includes(NOT_TEXT) || m[0].includes(NOT_TEXT_INLINE) || (wholeWord && !isWord(text, start, end))) continue;
      // Left out before counting, so that the most there may be are all where they are looked for.
      if (keep && !keep(offset + start, offset + end)) continue;
      hits.push({ start: offset + start, end: offset + end, groups: [...m] });
      if (hits.length >= most) return;
    }
  };
  // With ^ and $ for every line, the usual stand-in would count as a line break.
  if (across) search(lines.join('\n').replaceAll(NOT_TEXT, NOT_TEXT_INLINE), 0);
  else {
    let offset = 0;
    for (const line of lines) {
      search(line, offset);
      offset += line.length + 1;
      if (hits.length >= most) break;
    }
  }
  return hits;
}

/**
 * Only an expression that may match a line break goes beyond a line: one with a line break, \n, \r,
 * \W or \s in it. VS Code looks for the first four; \s is added, since it matches line breaks too, and so are
 * line breaks written as \x0A, \u000A, \u{A} or \cJ (and the same for \r).
 */
export function speaksOfLineBreaks(query: string): boolean {
  const breaks = (hex: string | undefined) => hex !== undefined && [10, 13].includes(parseInt(hex, 16));
  for (let i = 0; i < query.length; i++) {
    if (query[i] === '\n' || query[i] === '\r') return true;
    if (query[i] !== '\\') continue;
    // An escaped backslash is skipped as a whole, so that \\n is a backslash and an n.
    const next = query[++i] ?? '';
    const after = query.slice(i + 1);
    if ('nrWs'.includes(next)) return true;
    if (next === 'x' && breaks(/^[0-9a-f]{2}/i.exec(after)?.[0])) return true;
    if (next === 'u' && breaks((/^\{([0-9a-f]+)\}/i.exec(after) ?? /^([0-9a-f]{4})/i.exec(after))?.[1])) return true;
    if (next === 'c' && /^[jm]/i.test(after)) return true;
  }
  return false;
}

function isWord(text: string, start: number, end: number): boolean {
  const separates = (c: string | undefined) => c === undefined || /\s/.test(c) || SEPARATORS.includes(c);
  if (start === end) return false;
  return (separates(text[start - 1]) || separates(text[start])) && (separates(text[end]) || separates(text[end - 1]));
}

/** The text that takes the place of a match. */
export function replacementFor(template: string, { groups }: Pick<Hit, 'groups'>, { regex, preserveCase }: { regex: boolean; preserveCase: boolean }): string {
  const text = regex ? fill(template, groups) : template;
  return preserveCase ? likeCase(groups[0] ?? '', text) : text;
}

/** $1, $&, \n, \t, and \u \l \U \L, which change the case of the group after them. */
function fill(template: string, groups: (string | undefined)[]): string {
  let out = '';
  let cases = '';
  const put = (group: string | undefined) => {
    out += changeCase(group ?? '', cases);
    cases = '';
  };
  for (let i = 0; i < template.length; i++) {
    const c = template[i], next = template[i + 1];
    if (c === '\\' && next !== undefined) {
      i++;
      if (next === 'n') out += '\n';
      else if (next === 't') out += '\t';
      else if (next === '\\') out += '\\';
      else if ('ulUL'.includes(next)) cases += next;
      else out += c + next;
    } else if (c === '$' && next === '$') {
      out += '$';
      i++;
    } else if (c === '$' && (next === '&' || next === '0')) {
      put(groups[0]);
      i++;
    } else if (c === '$' && /[1-9]/.test(next ?? '')) {
      const two = Number(template.slice(i + 1, i + 3));
      const long = /\d/.test(template[i + 2] ?? '') && two < groups.length;
      const n = long ? two : Number(next);
      if (n < groups.length) put(groups[n]);
      else out += c + next;
      i += long ? 2 : 1;
    } else out += c;
  }
  return out;
}

function changeCase(text: string, cases: string): string {
  if (!cases) return text;
  let out = '';
  let at = 0;
  for (const c of text) {
    const how = cases[Math.min(at, cases.length - 1)];
    const ended = at >= cases.length && (how === 'u' || how === 'l');
    out += ended ? c : how === 'u' || how === 'U' ? c.toUpperCase() : c.toLowerCase();
    if (how === 'u' || how === 'l') at++;
    else at = cases.indexOf(how, at); // for the rest
  }
  return out;
}

function likeCase(found: string, text: string): string {
  if (!found || !text) return text;
  for (const mark of ['-', '_']) {
    const parts = text.split(mark), like = found.split(mark);
    if (like.length > 1 && like.length === parts.length) return parts.map((p, i) => likeCase(like[i], p)).join(mark);
  }
  if (found.toUpperCase() === found) return text.toUpperCase();
  if (found.toLowerCase() === found) return text.toLowerCase();
  return (found[0].toUpperCase() === found[0] ? text[0].toUpperCase() : text[0].toLowerCase()) + text.slice(1);
}
