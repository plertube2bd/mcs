/** The places of the previews: typed, or dragged to the left and to the right, as in Unity. */
import { h } from '../../item/webview/dom.ts';
import { keepStill } from './walk.ts';

const FAR = 3e7, clamp = (v: number) => Math.max(-FAR, Math.min(FAR, v));
/** So many pixels are gone before it is a drag and no click, and so many are as far as the picture is wide. */
const START = 3, ACROSS = 400;
/** `size`: how many blocks the picture shows, which is how fast it goes; Shift is four times as fast, Alt as slow. */
export function coordinate(name: 'x' | 'y' | 'z', tip: string, value: number, size: () => number, set: (v: number) => void): HTMLElement {
  const field = h('input', { type: 'text', inputMode: 'numeric', value: String(value), 'aria-label': name.toUpperCase(), oninput: () => { const v = Number(field.value); if (field.value.trim() && Number.isInteger(v) && Math.abs(v) <= FAR) set(v); } });
  const box = h('label', { class: 'field-of coordinate-field', title: tip }, h('span', {}, name.toUpperCase()), field);
  box.addEventListener('pointerdown', (down) => {
    // In a field that is written in, the mouse chooses its text.
    if (down.button || (down.target === field && document.activeElement === field)) return;
    const root = document.documentElement, from = Math.round(Number(field.value)) || 0, end = new AbortController(), on = { signal: end.signal, capture: true };
    let going = false, exact = from, last = down.clientX, now = from;
    keepStill(true);
    const put = (v: number) => { if (v === now) return; now = v; field.value = String(v); set(v); };
    const done = () => { end.abort(); keepStill(false); document.body.classList.remove('scrubbing'); if (root.hasPointerCapture(down.pointerId)) root.releasePointerCapture(down.pointerId); };
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== down.pointerId) return;
      if (!going) {
        if (Math.abs(e.clientX - down.clientX) < START) return;
        going = true;
        last = e.clientX;
        // The tools may be made anew on the way, so the page itself holds the mouse.
        root.setPointerCapture(down.pointerId);
        document.body.classList.add('scrubbing');
        if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        return;
      }
      exact = clamp(exact + (e.clientX - last) * Math.max(0.15, size() / ACROSS) * (e.shiftKey ? 4 : e.altKey ? 0.25 : 1));
      last = e.clientX;
      put(Math.round(exact));
    }, on);
    window.addEventListener('pointerup', (e) => { if (e.pointerId !== down.pointerId) return; done(); if (!going) { field.focus(); field.select(); } }, on);
    window.addEventListener('pointercancel', done, on);
    // Esc puts it back.
    window.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !going) return; e.preventDefault(); e.stopPropagation(); put(from); done(); }, on);
  });
  // Pressed, it is not written in yet, and nothing is chosen: it may be the beginning of a drag.
  box.addEventListener('mousedown', (e) => { if (!(e.target === field && document.activeElement === field)) e.preventDefault(); });
  box.addEventListener('click', (e) => { if (e.target !== field) e.preventDefault(); });
  return box;
}
