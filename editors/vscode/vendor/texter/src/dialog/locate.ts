/** Finds the dialogs written out in the commands of a function (dialog show <targets> {…}), and writes them back. */
import { commands, tokenize } from '../item/core/locate.ts';
import { equal, isObj, isTyped, Parser, toSnbt, type Node, type Val } from '../item/core/value.ts';

export interface Spot {
  /** Where its command starts and ends in the text. */
  from: number; to: number;
  /** The dialog, or where one would stand. */
  start: number; end: number;
  /** The line starts with $, so that $(name) is filled when the function runs. */
  macro: boolean;
  /** Written out: what it is, and whether it can be read. */
  node?: Node;
  broken?: boolean;
  /** The ID of a dialog instead. */
  id?: string;
}

export function dialogsIn(text: string): Spot[] {
  const out: Spot[] = [];
  for (const { line, start } of commands(text)) {
    if (!line.includes('dialog')) continue;
    const tok = tokenize(line, 0);
    const macro = tok[0]?.text.startsWith('$') && !tok[0].text.startsWith('$(');
    const words = tok.map((x, i) => (i ? x.text : x.text.replace(/^\$/, '').replace(/^\//, '')));
    const i = words.findIndex((w, i) => /^(?:minecraft:)?dialog$/.test(w) && words[i + 1] === 'show' && (i === 0 || words[i - 1] === 'run'));
    if (i < 0 || !tok[i + 2]) continue;
    const end = line.trimEnd().length;
    const spot = { from: start + tok[0].start, to: start + end, macro: !!macro };
    const arg = tok[i + 3];
    if (!arg) { out.push({ ...spot, start: start + end, end: start + end }); continue; }
    if (arg.text.startsWith('{')) {
      const p = new Parser(line, arg.start, true, end);
      const node = shift(p.value(), start);
      const rest = line.slice(node.end - start, end).trim();
      out.push({ ...spot, start: node.start, end: node.end, node, broken: p.errors.length > 0 || !node.closed || rest !== '' });
    } else if (/^[a-z0-9_.-]+(?::[a-z0-9_./-]+)?$/.test(arg.text)) out.push({ ...spot, start: start + arg.start, end: start + arg.end, id: arg.text });
  }
  return out;
}

const shift = (n: Node, d: number): Node => ({
  ...n, start: n.start + d, end: n.end + d, items: n.items?.map((x) => shift(x, d)),
  props: n.props?.map((p) => ({ ...p, keyStart: p.keyStart + d, keyEnd: p.keyEnd + d, colon: p.colon === undefined ? undefined : p.colon + d, value: p.value && shift(p.value, d) })),
});

/** A changed value as text, in which everything that did not change stays as it was written. */
export function rewrite(text: string, node: Node | undefined, v: Val): string {
  if (!node) return toSnbt(v);
  if (equal(node.val, v)) return text.slice(node.start, node.end);
  /** The old text with other text in some places. */
  const splice = (parts: { at: Node; text: string }[]) => {
    let out = '', from = node.start;
    for (const p of parts) { out += text.slice(from, p.at.start) + p.text; from = p.at.end; }
    return out + text.slice(from, node.end);
  };
  if (node.kind === 'object' && isObj(v)) {
    const props = node.props ?? [], keys = Object.keys(v);
    if (props.every((p) => p.value) && props.length === keys.length && props.every((p, i) => p.key === keys[i])) return splice(props.map((p) => ({ at: p.value!, text: rewrite(text, p.value, v[p.key]) })));
    return `{${keys.map((k) => {
      const p = props.find((x) => x.key === k && x.value);
      return p ? `${text.slice(p.keyStart, p.keyEnd)}:${rewrite(text, p.value, v[k])}` : toSnbt({ [k]: v[k] }).slice(1, -1);
    }).join(',')}}`;
  }
  if (node.kind === 'list' && Array.isArray(v) && !isTyped(node.val)) {
    const old = node.items ?? [];
    if (old.length === v.length) return splice(old.map((n, i) => ({ at: n, text: rewrite(text, n, v[i]) })));
    // Something was put in or taken out: those that are the same are found by what they are.
    const free = new Set(old);
    return `[${v.map((x) => {
      const same = [...free].find((n) => equal(n.val, x));
      if (same) free.delete(same);
      return same ? text.slice(same.start, same.end) : toSnbt(x);
    }).join(',')}]`;
  }
  return toSnbt(v);
}
