import './calcFind.css';
import { findIn, NOT_TEXT } from '../src/text/find.ts';
import type { Action, ShortcutSettings } from '../src/text/shortcuts.ts';
import { findWidget, type FindEngine, type Match, type Range } from './findWidget.ts';
import { isPressed, setShortcuts, withShortcut } from './shortcuts.ts';

/**
 * What the calculator (media/computer/calculator.js, plain script) takes from the text component editor:
 * the find widget and the shortcuts of the settings. Its page holds text and capsules; a capsule is written
 * as JSON, but found as one thing that is not text, as a chip is in the text component editor.
 */

/** What the calculator lends; offsets count the text as it is written, capsules as their JSON. */
export interface CalcEditor {
  root(): HTMLElement;
  /** Where the widget is put. */
  box(): HTMLElement;
  selection(): [number, number];
  setSelection(from: number, to: number): void;
  /** Replaces parts (given in order), as one step to undo, without moving the focus. */
  replace(edits: { from: number; to: number; text: string }[]): void;
  locked(): boolean;
}

interface Piece { node: Node; capsule: boolean; shown: number; written: number; showLength: number; writeLength: number }

function pieces(root: HTMLElement): { text: string; list: Piece[] } {
  const list: Piece[] = [];
  let text = '', written = 0;
  const walk = (parent: Node) => {
    for (const node of parent.childNodes) {
      const json = node instanceof HTMLElement ? node.dataset.json : undefined;
      if (node.nodeType === Node.TEXT_NODE) {
        const value = (node.nodeValue ?? '').replace(/ /g, ' ');
        list.push({ node, capsule: false, shown: text.length, written, showLength: value.length, writeLength: value.length });
        text += value;
        written += value.length;
      } else if (json !== undefined) {
        list.push({ node, capsule: true, shown: text.length, written, showLength: 1, writeLength: json.length });
        text += NOT_TEXT;
        written += json.length;
      } else if (node instanceof HTMLBRElement) {
        list.push({ node, capsule: true, shown: text.length, written, showLength: 1, writeLength: 1 });
        text += '\n';
        written += 1;
      } else walk(node);
    }
  };
  walk(root);
  return { text, list };
}

function createFind(editor: CalcEditor) {
  let scope: Range | null = null;
  /** The match selected while typing in the widget, which keeps the focus; it is selected on the page when the widget closes. */
  let chosen: [number, number] | undefined;
  const focused = () => document.activeElement === editor.root();
  const written = (): [number, number] => (!focused() && chosen) || editor.selection();
  const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const Highlight = (globalThis as { Highlight?: new (...ranges: AbstractRange[]) => unknown }).Highlight;

  /** Shown offset → written offset; inside a capsule, its start or end. */
  const toWritten = (list: Piece[], at: number) => {
    for (const p of list) {
      if (at <= p.shown + p.showLength) return p.capsule ? (at <= p.shown ? p.written : p.written + p.writeLength) : p.written + (at - p.shown);
    }
    const last = list[list.length - 1];
    return last ? last.written + last.writeLength : 0;
  };
  const toShown = (list: Piece[], at: number) => {
    for (const p of list) {
      if (at <= p.written + p.writeLength) return p.capsule ? (at <= p.written ? p.shown : p.shown + p.showLength) : p.shown + (at - p.written);
    }
    const last = list[list.length - 1];
    return last ? last.shown + last.showLength : 0;
  };
  const domRange = (list: Piece[], from: number, to: number): globalThis.Range => {
    const range = document.createRange();
    const point = (at: number, end: boolean) => {
      for (const p of list) {
        if (!p.capsule && at >= p.shown && at <= p.shown + p.showLength && (end ? at > p.shown || p.showLength === 0 : true)) return [p.node, at - p.shown] as const;
        if (p.capsule && at === p.shown) return [p.node.parentNode!, [...p.node.parentNode!.childNodes].indexOf(p.node as ChildNode)] as const;
        if (p.capsule && at === p.shown + 1) return [p.node.parentNode!, [...p.node.parentNode!.childNodes].indexOf(p.node as ChildNode) + 1] as const;
      }
      return [editor.root(), editor.root().childNodes.length] as const;
    };
    range.setStart(...point(from, false));
    range.setEnd(...point(to, true));
    return range;
  };

  function paint() {
    if (!highlights || !Highlight) return;
    if (!widget.isOpen()) {
      for (const name of ['texter-find', 'texter-find-current', 'texter-find-scope']) highlights.delete(name);
      return;
    }
    const { list } = pieces(editor.root());
    const found = engine.matches(widget.options()) ?? [];
    const { from, to } = engine.selection();
    const ranges = found.filter(m => m.to > m.from).map(m => ({ m, r: domRange(list, m.from, m.to) }));
    highlights.set('texter-find', new Highlight(...ranges.filter(x => x.m.from !== from || x.m.to !== to).map(x => x.r)));
    highlights.set('texter-find-current', new Highlight(...ranges.filter(x => x.m.from === from && x.m.to === to).map(x => x.r)));
    highlights.set('texter-find-scope', new Highlight(...(scope ? [domRange(list, scope.from, scope.to)] : [])));
  }

  function matchesIn(text: string, options: Parameters<FindEngine['matches']>[0], all = false): Match[] | undefined {
    const within = scope;
    const keep = within ? (start: number, end: number) => start >= within.from && end <= within.to : undefined;
    // Lines joined by line breaks are the text itself.
    return findIn(text.split('\n'), options, { keep, all })?.map(h => ({ ...h, from: h.start, to: h.end }));
  }

  const engine: FindEngine = {
    matches: (options, all) => matchesIn(pieces(editor.root()).text, options, all),
    selection() {
      const { list } = pieces(editor.root());
      const [a, b] = written();
      return { from: toShown(list, a), to: toShown(list, b) };
    },
    select(match) {
      if (match) {
        const { list } = pieces(editor.root());
        chosen = [toWritten(list, match.from), toWritten(list, match.to)];
        if (focused()) editor.setSelection(...chosen);
        const box = match.to > match.from ? domRange(list, match.from, match.to).getBoundingClientRect() : undefined;
        const page = editor.root().parentElement;
        if (box && page) {
          const view = page.getBoundingClientRect();
          if (box.top < view.top + widget.dom.offsetHeight || box.bottom > view.bottom) page.scrollTop += box.top - view.top - widget.dom.offsetHeight - 8;
        }
      }
      paint();
      widget.refresh();
    },
    scope: () => scope,
    setScope(range) {
      scope = range;
      paint();
    },
    replaceOne(match, text, options) {
      const { list } = pieces(editor.root());
      const from = toWritten(list, match.from), to = toWritten(list, match.to);
      editor.replace([{ from, to, text }]);
      chosen = [from + text.length, from + text.length];
      if (scope) scope = { from: scope.from, to: Math.max(scope.from, scope.to + text.length - (match.to - match.from)) };
      // Not in what has just been put there.
      const now = pieces(editor.root());
      const after = toShown(now.list, from + text.length);
      const left = matchesIn(now.text, options) ?? [];
      engine.select(left.find(m => m.from >= after) ?? left[0]);
    },
    replaceAll(edits) {
      const { list } = pieces(editor.root());
      const parts = edits.map(({ match, text }) => ({ from: toWritten(list, match.from), to: toWritten(list, match.to), text }));
      const last = parts[parts.length - 1];
      const end = last.from + last.text.length + parts.slice(0, -1).reduce((n, e) => n + e.text.length - (e.to - e.from), 0);
      editor.replace(parts);
      chosen = [end, end];
      scope = null;
      engine.select(undefined);
    },
    selectedText() {
      const { from, to } = engine.selection();
      const text = pieces(editor.root()).text.slice(from, to);
      return text.includes(NOT_TEXT) || text.includes('\n') ? '' : text;
    },
    hasFocus: () => document.activeElement === editor.root(),
    locked: () => editor.locked(),
    closed() {
      scope = null;
      paint();
      editor.root().focus();
      if (chosen) editor.setSelection(...chosen);
      chosen = undefined;
    },
  };
  const widget = findWidget(engine);
  editor.box().append(widget.dom);
  // Clicking or typing on the page makes its own selection count again.
  document.addEventListener('selectionchange', () => {
    if (!focused()) return;
    chosen = undefined;
    if (widget.isOpen()) { paint(); widget.refresh(); }
  });
  return {
    isOpen: widget.isOpen,
    open: widget.open,
    close: widget.close,
    /** After the text or the selection changed. */
    refresh() {
      paint();
      widget.refresh();
    },
  };
}

const api = {
  createFind,
  setShortcuts: (settings: ShortcutSettings) => setShortcuts(settings),
  isPressed: (action: Action, e: KeyboardEvent) => isPressed(action, e),
  withShortcut: (label: string, action: Action) => withShortcut(label, action),
};
(window as unknown as { TexterCalc: typeof api }).TexterCalc = api;
