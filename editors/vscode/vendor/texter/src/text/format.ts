import { parseValue, type Value } from './snbt.ts';

/** How a component is laid out where it is written. */
export type Layout = { quote?: Quote } & (
  | { inline: true }
  /** One member per line; `base` is the indentation of the line it starts on. */
  | { inline: false; indent: string; base: string; eol: string });

/** Before 1.21.5, data held components as strings of JSON. With `lines`, it is a list of those. */
export interface Quote { style: 'snbt' | 'json'; lines: boolean }

function quoted(source: string, { style, lines }: Quote): string {
  if (lines) {
    const { value } = parseValue(source);
    const items = value.t === 'list' ? value.items.map(i => quoted(source.slice(...i.at!), { style, lines: false })) : [];
    return '[' + items.join(',') + ']';
  }
  return style === 'json' ? JSON.stringify(source) : "'" + source.replace(/[\\']/g, '\\$&') + "'";
}

/** Lays out a component written on one line. */
export function layOut(source: string, layout: Layout): string {
  if (layout.quote) source = quoted(source, layout.quote);
  return layout.inline ? source : spread(parseValue(source).value, layout.base, layout);
}

function spread(value: Value, base: string, layout: Extract<Layout, { inline: false }>): string {
  const inner = base + layout.indent;
  const block = (open: string, close: string, parts: string[]) =>
    parts.length ? open + layout.eol + parts.map(p => inner + p).join(',' + layout.eol) + layout.eol + base + close : open + close;
  switch (value.t) {
    case 'string': return JSON.stringify(value.v);
    case 'raw': return value.raw;
    case 'list': return block('[', ']', value.items.map(i => spread(i, inner, layout)));
    case 'object': return block('{', '}', value.entries.map(([k, v]) => JSON.stringify(k) + ': ' + spread(v, inner, layout)));
  }
}
