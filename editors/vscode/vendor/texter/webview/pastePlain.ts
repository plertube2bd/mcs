import { Fragment, Mark, Slice, type Node as PMNode } from 'prosemirror-model';
import type { EditorProps, EditorView } from 'prosemirror-view';

/** Pasting without formatting: text takes on the formatting at the cursor, as if it were typed. */

let plain = false;

export function pastePlain(view: EditorView) {
  plain = true;
  try {
    // Lets the browser bring the clipboard, as a paste event.
    view.focus();
    document.execCommand('paste');
  } finally {
    plain = false;
  }
}

export const pastePlainProps: EditorProps = {
  handleDOMEvents: {
    paste: (view, event) => {
      const data = event.clipboardData;
      if (!plain || !data) return false;
      event.preventDefault();
      const html = data.getData('text/html');
      // What was copied here may hold chips, which plain text cannot.
      if (html.includes('data-pm-slice')) view.pasteHTML(html, event);
      else if (data.getData('text/plain')) view.pasteText(data.getData('text/plain'), event);
      return true;
    },
  },
  handlePaste: (view, _event, slice) => {
    if (!plain) return false;
    const { state } = view;
    const { $from, $to, empty } = state.selection;
    const marks = state.storedMarks ?? (empty ? $from.marks() : $from.marksAcross($to)) ?? Mark.none;
    const strip = (content: Fragment): Fragment => {
      const nodes: PMNode[] = [];
      content.forEach(n => nodes.push(n.isInline ? n.mark(marks) : n.copy(strip(n.content))));
      return Fragment.from(nodes);
    };
    view.dispatch(state.tr.replaceSelection(new Slice(strip(slice.content), slice.openStart, slice.openEnd))
      .setStoredMarks(marks).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
    return true;
  },
};
