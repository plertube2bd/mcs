import { compareVersions, LATEST } from './versions.ts';

/** Target selectors, as far as the number of their targets goes. */

export const selectorsOf = (version: string) => ['@s', '@a', '@e', '@p', '@r', ...(compareVersions(version, '1.21') >= 0 ? ['@n'] : [])];

/** Whether a name or selector can only ever mean one target. */
export function isSingleTarget(target: string, version = LATEST): boolean {
  const text = target.trim();
  // Names, UUIDs, and what a macro puts in.
  if (text[0] !== '@' || text.includes('$(')) return true;
  const m = /^(@[a-z])(?:\[([^]*)\])?$/.exec(text);
  if (!m || !selectorsOf(version).includes(m[1])) return false;
  if (m[1] === '@s') return true;
  const limit = options(m[2] ?? '')?.filter(([key]) => key === 'limit').pop()?.[1];
  // The nearest and the random one are single by themselves.
  return limit === undefined ? m[1] !== '@a' && m[1] !== '@e' : /^\+?0*1$/.test(limit);
}

/** The options between the brackets; commas in quotes and further brackets belong to a value. */
function options(text: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0;
  let quote = '';
  let part = '';
  const end = () => {
    const at = part.indexOf('=');
    if (at >= 0) out.push([part.slice(0, at).trim().replace(/^(["'])(.*)\1$/, '$2'), part.slice(at + 1).trim()]);
    part = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') part += text[i++];
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      end();
      continue;
    }
    part += text[i] ?? '';
  }
  end();
  return out;
}
