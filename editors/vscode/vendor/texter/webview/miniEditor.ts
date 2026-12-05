import { baseKeymap } from 'prosemirror-commands';
import { history } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { EditorState, Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { toRuns } from '../src/text/component.ts';
import { parseValue } from '../src/text/snbt.ts';
import { LATEST } from '../src/text/versions.ts';
import { followCaret } from './caret.ts';
import { nodeViews } from './chip.ts';
import { toDoc, writeText } from './document.ts';
import { el } from './dom.ts';
import { formatting, type Environment } from './formatting.ts';
import { S } from './strings.ts';

/** A small text component editor for use inside a dialog. */
export interface MiniEditor {
  dom: HTMLElement;
  /** The component's source; empty when nothing is written. */
  value(): string;
  focus(): void;
  destroy(): void;
}

export function miniEditor(source: string, label: string, environment: Environment, onChange: () => void): MiniEditor {
  const tools = formatting(() => view, environment);
  const page = el('div', { className: 'page mini' });

  let doc;
  try {
    doc = toDoc(source ? toRuns(parseValue(source).value) : []);
  } catch {
    doc = toDoc([]);
  }
  const view = new EditorView(page, {
    nodeViews,
    state: EditorState.create({
      doc,
      plugins: [
        history(),
        ...tools.plugins,
        keymap(baseKeymap),
        new Plugin({ props: { attributes: { 'aria-label': label, role: 'textbox', 'aria-multiline': 'true', spellcheck: 'false' } } }),
      ],
    }),
    dispatchTransaction: tr => {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) onChange();
      refresh();
    },
  });
  const updateCaret = followCaret(() => view, page);
  function refresh() {
    tools.refresh();
    updateCaret();
  }
  refresh();

  const isEmpty = () => view.state.doc.childCount === 1 && view.state.doc.firstChild!.childCount === 0;
  return {
    dom: el('div', { className: 'minieditor' }, el('div', { className: 'toolbar mini', role: 'toolbar', 'aria-label': S.formatting }, ...tools.groups), el('div', { className: 'pagebox' }, page, tools.find.dom)),
    value: () => {
      tools.commit();
      return isEmpty() ? '' : writeText(view.state.doc, LATEST);
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
