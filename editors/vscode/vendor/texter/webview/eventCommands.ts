import type { Mark, Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { LEGACY, upgradeEvent, type EventKind as GameEvent } from '../src/text/events.ts';
import { schema } from './document.ts';

/** Finding and changing the events, the font and the insertion of the selected text. */

export type EventKind = GameEvent | 'font' | 'insertion';

const legacyName = (kind: EventKind): string | undefined => (kind === 'click' || kind === 'hover' ? LEGACY[kind] : undefined);

export interface Range { from: number; to: number }

function eventOf(kind: EventKind, marks: readonly Mark[]): string | null {
  const own = schema.marks[kind].isInSet(marks);
  if (own) return own.attrs.value;
  // The old format is shown as what it would be now.
  if (kind !== 'click' && kind !== 'hover') return null;
  const rest = schema.marks.rest.isInSet(marks);
  const legacy = rest && (JSON.parse(rest.attrs.json) as Record<string, string>)[LEGACY[kind]];
  return legacy === undefined || legacy === null ? null : upgradeEvent(kind, legacy) ?? null;
}

function hasEvent(kind: EventKind, marks: readonly Mark[]): boolean {
  const rest = schema.marks.rest.isInSet(marks);
  return !!schema.marks[kind].isInSet(marks) || (!!rest && (legacyName(kind) ?? '') in JSON.parse(rest.attrs.json));
}

/** What an event command applies to: the selection, or the whole stretch with one event around the cursor. */
export function eventRanges(state: EditorState, kind: EventKind): Range[] {
  const { selection } = state;
  if (!selection.empty) return selection.ranges.map(r => ({ from: r.$from.pos, to: r.$to.pos }));
  const { $from } = selection;
  const parent = $from.parent;
  const pieces: { node: PMNode; from: number; to: number }[] = [];
  parent.forEach((node, offset) => pieces.push({ node, from: $from.start() + offset, to: $from.start() + offset + node.nodeSize }));
  const at = pieces.findIndex(p => p.from <= $from.pos && $from.pos <= p.to && hasEvent(kind, p.node.marks));
  if (at < 0) return [];
  const same = (i: number) => i >= 0 && i < pieces.length && hasEvent(kind, pieces[i].node.marks) && eventOf(kind, pieces[i].node.marks) === eventOf(kind, pieces[at].node.marks);
  let first = at, last = at;
  while (same(first - 1)) first--;
  while (same(last + 1)) last++;
  return [{ from: pieces[first].from, to: pieces[last].to }];
}

/** The event that all of the ranges share; null for none, undefined when they differ. */
export function sharedEvent(state: EditorState, kind: EventKind, ranges: Range[]): { any: boolean; value: string | null | undefined } {
  const values = new Set<string | null>();
  let any = false;
  for (const { from, to } of ranges) {
    state.doc.nodesBetween(from, to, node => {
      if (!node.isInline) return;
      values.add(eventOf(kind, node.marks));
      any ||= hasEvent(kind, node.marks);
    });
  }
  return { any, value: values.size === 1 ? [...values][0] : values.size === 0 ? null : undefined };
}

export function setEvent(state: EditorState, kind: EventKind, ranges: Range[], value: string | null): Transaction {
  const tr = state.tr;
  const { [kind]: type, rest: restType } = schema.marks;
  for (const { from, to } of ranges) {
    // Takes the old format away as well, so there are never two.
    state.doc.nodesBetween(from, to, (node, pos) => {
      const rest = node.isInline && restType.isInSet(node.marks);
      if (!rest) return;
      const members = JSON.parse(rest.attrs.json) as Record<string, string>;
      const legacy = legacyName(kind);
      if (!legacy || !(legacy in members)) return;
      delete members[legacy];
      const start = Math.max(from, pos), end = Math.min(to, pos + node.nodeSize);
      tr.removeMark(start, end, restType);
      if (Object.keys(members).length) tr.addMark(start, end, restType.create({ json: JSON.stringify(members) }));
    });
    tr.removeMark(from, to, type);
    if (value !== null) tr.addMark(from, to, type.create({ value }));
  }
  return tr;
}
