import * as jsonc from 'jsonc-parser';

/**
 * Writes `json` into the text of a JSON file by changing only what differs, so that comments, trailing
 * commas and the layout of the rest stay as they are. Undefined when the text cannot be read as JSON;
 * then the whole file has to be written.
 */
export function editJson(text: string, json: unknown, indent: string | number, eol: string): string | undefined {
  const errors: jsonc.ParseError[] = [];
  const old: unknown = text.trim() ? jsonc.parse(text, errors, { allowTrailingComma: true }) : undefined;
  if (errors.length || old === undefined) return undefined;
  // Each change of `jsonc.modify` reads the whole text anew, and lays out a large value in minutes: thousands of biomes are such.
  if (text.length > LONG || JSON.stringify(json).length > LONG) return editLong(text, old, json, indent, eol);
  const formattingOptions: jsonc.FormattingOptions = { insertSpaces: indent !== '\t', tabSize: typeof indent === 'number' ? indent : 4, eol };
  let out = text;
  const set = (path: jsonc.JSONPath, value: unknown) => {
    out = jsonc.applyEdits(out, jsonc.modify(out, path, value, { formattingOptions }));
  };
  const walk = (path: jsonc.JSONPath, before: unknown, after: unknown) => {
    if (same(before, after)) return;
    if (isObject(before) && isObject(after)) {
      for (const key of Object.keys(before)) if (!(key in after)) set([...path, key], undefined);
      for (const [key, value] of Object.entries(after)) {
        if (key in before) walk([...path, key], before[key], value);
        else set([...path, key], value);
      }
    } else if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
      after.forEach((value, i) => walk([...path, i], before[i], value));
    } else set(path, after);
  };
  walk([], old, json);
  return out;
}

const LONG = 60_000;
/** The same for long texts, in one go: all places are found in the text as it was, and written at once. */
function editLong(text: string, old: unknown, json: unknown, indent: string | number, eol: string): string | undefined {
  const root = jsonc.parseTree(text, [], { allowTrailingComma: true }), edits: { at: number; to: number; text: string }[] = [];
  if (!root) return undefined;
  const end = (n: jsonc.Node) => n.offset + n.length, put = (at: number, to: number, x: string) => { edits.push({ at, to, text: x }); };
  /** The space that the line of a place begins with. */
  const margin = (at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1, at))![0];
  const write = (value: unknown, before: string) => JSON.stringify(value, null, indent).replace(/\n/g, eol + before);
  /** Between two parts of a node: each on a line of its own, or beside each other. */
  const between = (n: jsonc.Node) => { const first = n.children![0].offset; return text.slice(n.offset, first).includes('\n') ? eol + margin(first) : ' '; };
  const replace = (n: jsonc.Node, value: unknown) => put(n.offset, end(n), write(value, margin(n.offset)));
  /** Without some of its parts, with the commas; not all of them. */
  const without = (parts: jsonc.Node[], gone: (i: number) => boolean) => {
    let kept = false;
    parts.forEach((p, i) => { if (!gone(i)) kept = true; else if (kept) put(end(parts[i - 1]), end(p), ''); else put(p.offset, parts[i + 1].offset, ''); });
  };
  const walk = (n: jsonc.Node, before: unknown, after: unknown): void => {
    if (same(before, after)) return;
    const parts = n.children ?? [];
    if (isObject(before) && isObject(after) && parts.length) {
      const has = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined, name = (p: jsonc.Node) => String(p.children![0].value), added = Object.entries(after).filter(([k, v]) => v !== undefined && !has(before, k));
      if (!parts.some((p) => has(after, name(p)))) { replace(n, after); return; }
      // Of a key that is there twice the last one counts.
      const last = new Map(parts.map((p, i) => [name(p), i]));
      without(parts, (i) => !has(after, name(parts[i])));
      for (const [k, i] of last) if (has(after, k)) walk(parts[i].children![1], before[k], after[k]);
      const space = between(n);
      if (added.length) put(end(parts.at(-1)!), end(parts.at(-1)!), added.map(([k, v]) => `,${space}${JSON.stringify(k)}: ${write(v, margin(parts[0].offset))}`).join(''));
    } else if (Array.isArray(before) && Array.isArray(after) && parts.length === before.length && before.length && after.length) {
      const most = Math.min(before.length, after.length);
      let from = 0, till = 0;
      while (from < most && same(before[from], after[from])) from++;
      while (till < most - from && same(before[before.length - 1 - till], after[after.length - 1 - till])) till++;
      // What is there before and after stays; between them one takes the place of the other as far as there are as many.
      const both = most - till, space = between(n), here = margin(parts[0].offset);
      for (let i = from; i < both; i++) walk(parts[i], before[i], after[i]);
      without(parts, (i) => i >= both && i < before.length - till);
      const added = after.slice(both, after.length - till).map((v) => write(v, here));
      if (!added.length) return;
      if (both) put(end(parts[both - 1]), end(parts[both - 1]), added.map((x) => `,${space}${x}`).join('')); else put(parts[0].offset, parts[0].offset, added.map((x) => `${x},${space}`).join(''));
    } else replace(n, after);
  };
  walk(root, old, json);
  let out = '', at = 0;
  for (const e of edits.sort((a, b) => a.at - b.at || a.to - b.to)) { out += text.slice(at, e.at) + e.text; at = e.to; }
  return out + text.slice(at);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => k in b && same(a[k], b[k]));
  }
  return false;
}
