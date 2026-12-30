import { toggleMark } from 'prosemirror-commands';
import { Fragment, Mark, Node as PMNode, Schema, Slice, type MarkSpec, type StyleParseRule } from 'prosemirror-model';
import type { Command, EditorState } from 'prosemirror-state';
import type { EditorProps } from 'prosemirror-view';
import { COLORS, FLAGS, fromRuns, type Flag, type Run, type Style } from '../src/text/component.ts';
import { contentLabel } from '../src/text/contents.ts';
import { eventLabel } from '../src/text/events.ts';
import { characters, gradient, type Stop } from '../src/text/gradient.ts';
import { readShadow, writeShadow } from '../src/text/shadow.ts';
import { S } from './strings.ts';

/** The document model of a text component, shared by the page and the small editors in dialogs. */

const TAGS: Record<Flag, string[]> = {
  bold: ['strong', 'b'], italic: ['em', 'i'], underlined: ['u'], strikethrough: ['s', 'del'], obfuscated: ['span[data-obfuscated]'],
};
/** Inline CSS that means the same thing, for pasted text. */
const PASTED: Partial<Record<Flag, StyleParseRule>> = {
  bold: { style: 'font-weight', getAttrs: v => (/^(bold(er)?|[6-9]00)$/.test(v) ? null : false) },
  italic: { style: 'font-style=italic' },
  underlined: { style: 'text-decoration=underline' },
  strikethrough: { style: 'text-decoration=line-through' },
};
const marks: Record<string, MarkSpec> = {};
// Colors come first, so they are outermost: underlines and strikethroughs take the color around them.
// Only our own colors are pasted; other programs mark plain text as black.
marks.color = {
  attrs: { value: {} },
  parseDOM: [{ tag: 'span[data-color]', getAttrs: el => ({ value: (el as HTMLElement).dataset.color }) }],
  toDOM: mark => {
    const dom = document.createElement('span');
    dom.dataset.color = mark.attrs.value;
    dom.style.color = cssColor(mark.attrs.value);
    return { dom, contentDOM: dom };
  },
};
marks.shadow = {
  attrs: { value: {} },
  parseDOM: [{ tag: 'span[data-shadow]', getAttrs: el => ({ value: (el as HTMLElement).dataset.shadow }) }],
  toDOM: mark => {
    const dom = document.createElement('span');
    dom.dataset.shadow = mark.attrs.value;
    const rgba = readShadow(mark.attrs.value);
    if (rgba) dom.style.textShadow = rgba.alpha ? `.12em .12em 0 ${rgba.color}${rgba.alpha.toString(16).padStart(2, '0')}` : 'none';
    return { dom, contentDOM: dom };
  },
};
for (const flag of FLAGS) {
  marks[flag] = {
    parseDOM: [...TAGS[flag].map(tag => ({ tag })), ...(PASTED[flag] ? [PASTED[flag]] : [])],
    toDOM: () => (flag === 'obfuscated' ? ['span', { 'data-obfuscated': '', class: 'obfuscated' }, 0] : [TAGS[flag][0], 0]),
  };
}
for (const kind of ['click', 'hover'] as const) {
  marks[kind] = {
    attrs: { value: {} },
    inclusive: false,
    parseDOM: [{ tag: `span[data-${kind}]`, getAttrs: el => ({ value: (el as HTMLElement).dataset[kind] }) }],
    toDOM: mark => ['span', { [`data-${kind}`]: mark.attrs.value, class: 'event ' + kind, title: eventLabel(kind, mark.attrs.value) }, 0],
  };
}
marks.font = {
  attrs: { value: {} },
  parseDOM: [{ tag: 'span[data-font]', getAttrs: el => ({ value: (el as HTMLElement).dataset.font }) }],
  toDOM: mark => ['span', { 'data-font': mark.attrs.value, class: 'font', title: `${S.font}: ${mark.attrs.value}` }, 0],
};
marks.insertion = {
  attrs: { value: {} },
  inclusive: false,
  parseDOM: [{ tag: 'span[data-insertion]', getAttrs: el => ({ value: (el as HTMLElement).dataset.insertion }) }],
  toDOM: mark => ['span', { 'data-insertion': mark.attrs.value, class: 'insertion', title: `${S.insertion}: ${mark.attrs.value}` }, 0],
};
// Anything else: carried along unchanged.
marks.rest = {
  attrs: { json: {} },
  inclusive: false,
  parseDOM: [{ tag: 'span[data-rest]', getAttrs: el => ({ json: (el as HTMLElement).dataset.rest }) }],
  toDOM: mark => ['span', { 'data-rest': mark.attrs.json, class: 'rest', title: S.other.replace('{0}', members(mark.attrs.json)) }, 0],
};

export const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    text: { group: 'inline' },
    atom: {
      group: 'inline', inline: true, atom: true, attrs: { source: {} },
      parseDOM: [{ tag: 'span[data-atom]', getAttrs: el => ({ source: (el as HTMLElement).dataset.atom }) }],
      // For the clipboard; on the page it is a chip.
      toDOM: node => ['span', { 'data-atom': node.attrs.source, class: 'atom', title: node.attrs.source + '\n' + S.editHint }, contentLabel(node.attrs.source)],
    },
  },
  marks,
});

export const cssColor = (value: string) => COLORS[value] ?? value;

function members(json: string): string {
  return Object.entries(JSON.parse(json) as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join('\n');
}

/** Properties whose mark holds the value as it is in the style. */
const VALUES = ['font', 'insertion', 'click', 'hover'] as const;

function toMarks(style: Style): Mark[] {
  let set: readonly Mark[] = Mark.none;
  for (const flag of FLAGS) if (style[flag]) set = schema.mark(flag).addToSet(set);
  if (style.color) set = schema.mark('color', { value: style.color }).addToSet(set);
  if (style.shadow !== undefined) set = schema.mark('shadow', { value: style.shadow }).addToSet(set);
  for (const name of VALUES) if (style[name] !== undefined) set = schema.mark(name, { value: style[name] }).addToSet(set);
  if (Object.keys(style.rest ?? {}).length) set = schema.mark('rest', { json: JSON.stringify(style.rest) }).addToSet(set);
  return [...set];
}

function toStyle(set: readonly Mark[]): Style {
  const style: Style = {};
  for (const mark of set) {
    if (mark.type.name === 'color') style.color = mark.attrs.value;
    else if (mark.type.name === 'shadow') style.shadow = mark.attrs.value;
    else if ((VALUES as readonly string[]).includes(mark.type.name)) style[mark.type.name as typeof VALUES[number]] = mark.attrs.value;
    else if (mark.type.name === 'rest') style.rest = JSON.parse(mark.attrs.json);
    else style[mark.type.name as Flag] = true;
  }
  return style;
}

export function toDoc(runs: Run[]): PMNode {
  const lines: PMNode[][] = [[]];
  for (const run of runs) {
    const set = toMarks(run.style);
    if (run.atom !== undefined) {
      lines[lines.length - 1].push(schema.node('atom', { source: run.atom }, undefined, set));
      continue;
    }
    run.text!.split('\n').forEach((part, i) => {
      if (i) lines.push([]);
      if (part) lines[lines.length - 1].push(schema.text(part, set));
    });
  }
  return schema.node('doc', null, lines.map(l => schema.node('paragraph', null, l)));
}

export function lineRuns(doc: PMNode): Run[][] {
  const lines: Run[][] = [];
  doc.forEach(paragraph => {
    const runs: Run[] = [];
    paragraph.forEach(node => {
      const style = toStyle(node.marks);
      runs.push(node.isText ? { text: node.text!, style } : { atom: node.attrs.source, style });
    });
    lines.push(runs);
  });
  return lines;
}

/** The document as one text component. Those in events are in the newest format until the whole is written. */
export function writeText(doc: PMNode, version: string): string {
  // A line break is invisible, so give it the style that splits the output least.
  return fromRuns(lineRuns(doc).reduce<Run[]>((all, line, i) =>
    (i ? [...all, { text: '\n', style: all[all.length - 1]?.style ?? {} }, ...line] : line), []), version);
}

// ---------- commands ----------

/** Sets or removes a mark that has a value. */
export const setValue = (name: 'color' | 'shadow' | 'font', value: string | null): Command => (state, dispatch) => {
  const { empty, ranges, $cursor } = state.selection as typeof state.selection & { $cursor?: unknown };
  if (!dispatch) return true;
  const tr = state.tr;
  const type = schema.marks[name];
  if (empty && $cursor) {
    tr.removeStoredMark(type);
    if (value) tr.addStoredMark(type.create({ value }));
  } else {
    for (const { $from, $to } of ranges) {
      tr.removeMark($from.pos, $to.pos, type);
      if (value) tr.addMark($from.pos, $to.pos, type.create({ value }));
    }
  }
  dispatch(tr);
  return true;
};

/** Colors the selection character by character. */
/** For a shadow, `alpha` is how opaque it is, 0 to 255. */
export const applyGradient = (stops: Stop[], of: 'color' | 'shadow' = 'color', alpha = 255): Command => (state, dispatch) => {
  const pieces: { from: number; to: number; blank: boolean }[] = [];
  for (const { $from, $to } of state.selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isInline) return;
      if (!node.isText) {
        pieces.push({ from: pos, to: pos + node.nodeSize, blank: false });
        return;
      }
      const start = Math.max(pos, $from.pos);
      // Lines have a color and a shadow, too.
      const lined = node.marks.some(m => m.type.name === 'underlined' || m.type.name === 'strikethrough');
      let at = start;
      for (const c of characters(node.text!.slice(start - pos, $to.pos - pos))) {
        pieces.push({ from: at, to: at + c.length, blank: !lined && c.trim() === '' });
        at += c.length;
      }
    });
  }
  if (!pieces.length) return false;
  if (!dispatch) return true;
  const colors = gradient(stops, pieces.length);
  const tr = state.tr;
  const type = schema.marks[of];
  pieces.forEach(({ from, to, blank }, i) => {
    // Spaces show no color, so they need none of their own.
    if (blank && i > 0) colors[i] = colors[i - 1];
    const value = of === 'shadow' ? writeShadow({ color: colors[i], alpha }) : colors[i];
    tr.removeMark(from, to, type).addMark(from, to, type.create({ value }));
  });
  dispatch(tr);
  return true;
};

export const clearFormatting: Command = (state, dispatch) => {
  if (!dispatch) return true;
  const tr = state.tr;
  for (const name of [...FLAGS, 'color', 'shadow', 'font']) {
    const type = schema.marks[name];
    if (state.selection.empty) tr.removeStoredMark(type);
    else for (const { $from, $to } of state.selection.ranges) tr.removeMark($from.pos, $to.pos, type);
  }
  dispatch(tr);
  return true;
};

export const toggle = (flag: Flag) => toggleMark(schema.marks[flag]);

function only<T>(values: Set<T>): T | undefined {
  return values.size === 1 ? [...values][0] : undefined;
}

export function activeMarks(state: EditorState): { has(flag: Flag): boolean; color: string | null | undefined; shadow: string | null | undefined; font: string | null | undefined } {
  const { empty, $from, ranges } = state.selection;
  if (empty) {
    const set = state.storedMarks ?? $from.marks();
    return {
      has: flag => !!schema.marks[flag].isInSet(set),
      color: schema.marks.color.isInSet(set)?.attrs.value ?? null,
      shadow: schema.marks.shadow.isInSet(set)?.attrs.value ?? null,
      font: schema.marks.font.isInSet(set)?.attrs.value ?? null,
    };
  }
  const colors = new Set<string | null>();
  const shadows = new Set<string | null>();
  const fonts = new Set<string | null>();
  let all = new Set<string>(FLAGS);
  for (const r of ranges) {
    state.doc.nodesBetween(r.$from.pos, r.$to.pos, node => {
      if (!node.isInline) return;
      colors.add(schema.marks.color.isInSet(node.marks)?.attrs.value ?? null);
      shadows.add(schema.marks.shadow.isInSet(node.marks)?.attrs.value ?? null);
      fonts.add(schema.marks.font.isInSet(node.marks)?.attrs.value ?? null);
      all = new Set([...all].filter(f => schema.marks[f].isInSet(node.marks)));
    });
  }
  return { has: flag => all.has(flag), color: only(colors), shadow: only(shadows), font: only(fonts) };
}

export const pasteProps: Pick<EditorProps, 'clipboardTextParser' | 'clipboardTextSerializer' | 'transformPastedHTML'> = {
  // The Windows clipboard wraps what was copied in a page with line breaks around it, which would come in as
  // spaces of their own. Only the copied part is taken.
  transformPastedHTML: html => /<!--StartFragment-->([\s\S]*)<!--EndFragment-->/.exec(html)?.[1] ?? html,
  // Keeps leading spaces and turns each pasted line into one line here.
  clipboardTextParser: (text, $context) => new Slice(Fragment.from(
    text.split(/\r\n?|\n/).map(l => schema.node('paragraph', null, l ? [schema.text(l, $context.marks())] : []))), 1, 1),
  // A chip is copied as the component it stands for, not left out between the spaces around it.
  clipboardTextSerializer: slice => slice.content.textBetween(0, slice.content.size, '\n', n => (n.type.name === 'atom' ? `{${n.attrs.source}}` : n.textContent)),
};
