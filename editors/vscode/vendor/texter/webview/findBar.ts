import { closeHistory } from 'prosemirror-history';
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { findIn, NOT_TEXT, type FindOptions } from '../src/text/find.ts';
import { schema } from './document.ts';
import { findWidget, type FindEngine, type Match, type Range } from './findWidget.ts';

/** Finding and replacing in the text component editor. */

export interface FindBar {
  dom: HTMLElement;
  plugin: Plugin;
  isOpen(): boolean;
  open(replacing: boolean): void;
  close(): void;
  refresh(): void;
}

/** Undefined when the regular expression is not written correctly. */
function findMatches(doc: PMNode, options: FindOptions, scope: Range | null, all = false): Match[] | undefined {
  const lines: string[] = [];
  // A chip is one position long, and so is its stand-in.
  doc.forEach(p => { lines.push(p.textBetween(0, p.content.size, undefined, NOT_TEXT)); });
  // Between two lines there are two positions, but one line break.
  const starts: number[] = [];
  let offset = 0;
  for (const l of lines) {
    starts.push(offset);
    offset += l.length + 1;
  }
  const position = (at: number) => {
    let low = 0, high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= at) low = mid; else high = mid - 1;
    }
    return at + low + 1;
  };
  const keep = scope ? (start: number, end: number) => position(start) >= scope.from && position(end) <= scope.to : undefined;
  return findIn(lines, options, { keep, all })?.map(h => ({ ...h, from: position(h.start), to: position(h.end) }));
}

export function findBar(view: () => EditorView, locked: () => boolean): FindBar {
  let cache: { doc: PMNode; key: string; matches: Match[] | undefined } | undefined;

  /** Where to search; null for everywhere. It moves along with changes of the text. */
  const scopeKey = new PluginKey<Range | null>('find');
  const scopeOf = (state: EditorState): Range | null => scopeKey.getState(state) ?? null;

  function search(state: EditorState, options: FindOptions): Match[] | undefined {
    if (!widget.isOpen()) return [];
    const scope = scopeOf(state);
    const key = JSON.stringify([options, scope]);
    if (cache?.doc !== state.doc || cache.key !== key) cache = { doc: state.doc, key, matches: findMatches(state.doc, options, scope) };
    return cache.matches;
  }
  function selecting(tr: Transaction, match: Range | undefined): Transaction {
    return match ? tr.setSelection(TextSelection.create(tr.doc, match.from, match.to)).scrollIntoView() : tr;
  }
  /** Moves the text down when the widget lies over a match. */
  function uncover(match: Range) {
    const { top, right } = view().coordsAtPos(match.to);
    const box = widget.dom.getBoundingClientRect();
    if (top < box.bottom && right > box.left - 20) {
      view().dom.style.paddingTop = `${widget.dom.offsetHeight + 8}px`;
      view().dispatch(view().state.tr.scrollIntoView());
    }
  }
  /** The text takes on the formatting of the first letter it replaces. */
  function put(tr: Transaction, { from, to }: Range, text: string) {
    const marks = to > from ? tr.doc.nodeAt(from)?.marks ?? [] : tr.doc.resolve(from).marks();
    const lines = text.split('\n').map(l => (l ? schema.text(l, marks) : undefined));
    if (lines.length > 1) tr.replaceRange(from, to, new Slice(Fragment.from(lines.map(l => schema.node('paragraph', null, l))), 1, 1));
    else if (lines[0]) tr.replaceWith(from, to, lines[0]);
    else tr.delete(from, to);
  }

  const engine: FindEngine = {
    matches: (options, all) => (all ? (widget.isOpen() ? findMatches(view().state.doc, options, scopeOf(view().state), true) : []) : search(view().state, options)),
    selection: () => {
      const { from, to } = view().state.selection;
      return { from, to };
    },
    select(match) {
      view().dispatch(selecting(view().state.tr, match));
      if (match) uncover(match);
    },
    scope: () => scopeOf(view().state),
    setScope: range => view().dispatch(view().state.tr.setMeta(scopeKey, range)),
    replaceOne(match, text, options) {
      const { state } = view();
      const tr = closeHistory(state.tr);
      put(tr, match, text);
      // Not in what has just been put there.
      const after = tr.mapping.map(match.to, 1);
      const scope = scopeOf(state);
      const left = findMatches(tr.doc, options, scope && { from: tr.mapping.map(scope.from, -1), to: tr.mapping.map(scope.to, 1) }) ?? [];
      const following = left.find(m => m.from >= after) ?? left[0];
      view().dispatch(selecting(tr, following));
      if (following) uncover(following);
    },
    replaceAll(edits) {
      const tr = closeHistory(view().state.tr);
      // From the end, so that the places before stay right.
      for (const { match, text } of [...edits].reverse()) put(tr, match, text);
      view().dispatch(tr.scrollIntoView());
    },
    selectedText() {
      const { $from, $to, from, to, empty } = view().state.selection;
      const text = !empty && $from.sameParent($to) ? view().state.doc.textBetween(from, to, undefined, NOT_TEXT) : '';
      return text.includes(NOT_TEXT) ? '' : text;
    },
    hasFocus: () => view().hasFocus(),
    locked,
    closed() {
      if (view().isDestroyed) return;
      view().dom.style.paddingTop = '';
      view().dispatch(view().state.tr.setMeta(scopeKey, null));
      view().focus();
    },
  };
  const widget = findWidget(engine);

  const plugin = new Plugin<Range | null>({
    key: scopeKey,
    state: {
      init: () => null,
      apply: (tr, scope) => {
        const set = tr.getMeta(scopeKey) as Range | null | undefined;
        if (set !== undefined) return set;
        return scope && tr.docChanged ? { from: tr.mapping.map(scope.from, -1), to: tr.mapping.map(scope.to, 1) } : scope;
      },
    },
    props: {
      decorations: state => {
        if (!widget.isOpen()) return null;
        const scope = scopeOf(state);
        const found = search(state, widget.options()) ?? [];
        const { from, to } = state.selection;
        const at = found.findIndex(m => m.from === from && m.to === to);
        return DecorationSet.create(state.doc, [
          ...(scope ? [Decoration.inline(scope.from, scope.to, { class: 'findscope' })] : []),
          ...found.flatMap((m, i) => (m.to > m.from ? [Decoration.inline(m.from, m.to, { class: i === at ? 'match current' : 'match' })] : [])),
        ]);
      },
    },
  });

  return { dom: widget.dom, plugin, isOpen: widget.isOpen, open: widget.open, close: widget.close, refresh: widget.refresh };
}
