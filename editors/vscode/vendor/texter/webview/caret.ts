import type { EditorView } from 'prosemirror-view';
import { activeMarks, cssColor } from './document.ts';
import { el } from './dom.ts';

/**
 * Makes the text cursor look like what would be typed: in its color, and slanted when it would be
 * italic. Browsers only draw upright cursors, so the slanted one is an element of its own.
 *
 * Returns a function to call whenever the editor changes. `page` must scroll the editor and be positioned.
 */
export function followCaret(view: () => EditorView, page: HTMLElement): () => void {
  const slanted = el('div', { className: 'caret', hidden: true });
  page.append(slanted);
  const listening = new AbortController();
  const { signal } = listening;
  let frame = 0;

  const draw = () => {
    frame = 0;
    if (view().isDestroyed) return listening.abort();
    const { state, dom } = view();
    const marks = activeMarks(state);
    const color = cssColor(marks.color ?? 'white');
    const italic = state.selection.empty && marks.has('italic') && view().hasFocus() && document.hasFocus();
    const place = italic ? caretRect(view()) : undefined;
    dom.style.caretColor = place ? 'transparent' : color;
    slanted.hidden = !place;
    if (!place) return;
    const box = page.getBoundingClientRect();
    slanted.style.left = `${place.left - box.left - page.clientLeft + page.scrollLeft}px`;
    slanted.style.top = `${place.top - box.top - page.clientTop + page.scrollTop}px`;
    slanted.style.height = `${place.bottom - place.top}px`;
    slanted.style.backgroundColor = color;
    // Starts blinking anew, so that it is visible while typing.
    for (const animation of slanted.getAnimations()) animation.currentTime = 0;
  };
  const update = () => { frame ||= requestAnimationFrame(draw); };

  page.addEventListener('focusin', update, { signal });
  page.addEventListener('focusout', update, { signal });
  // Hangul being composed moves the cursor before the editor hears of it.
  page.addEventListener('compositionupdate', update, { signal });
  page.addEventListener('input', update, { signal });
  window.addEventListener('focus', update, { signal });
  window.addEventListener('blur', update, { signal });
  const resize = new ResizeObserver(update);
  resize.observe(page);
  signal.addEventListener('abort', () => resize.disconnect());
  return update;
}

function caretRect(view: EditorView): { left: number; top: number; bottom: number } {
  // What the browser itself uses, which also knows the line when a line wraps here.
  const selection = document.getSelection();
  if (selection?.rangeCount && view.dom.contains(selection.anchorNode)) {
    const rect = selection.getRangeAt(0).getClientRects()[0];
    if (rect?.height) return rect;
  }
  return view.coordsAtPos(view.state.selection.head);
}
