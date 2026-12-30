import { h } from '../../item/webview/dom.ts';

/** Between the values and the picture: dragged, or moved with the arrow keys, it gives one of them more room; a double click gives them what they had at first. `share`: takes the part of the values, from 0 to 1, or null. */
export function divider(share: (part: number | null) => void): HTMLElement {
  const el = h('div', { class: 'divider', role: 'separator', 'aria-orientation': 'vertical', tabIndex: 0 }), to = (x: number, more = 0) => { const r = el.parentElement!.getBoundingClientRect(); share(Math.max(0.1, Math.min(0.9, (x - r.left) / r.width + more))); };
  el.onpointerdown = (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('dragging'); };
  el.onpointermove = (e) => { if (el.hasPointerCapture(e.pointerId)) to(e.clientX); };
  el.onpointerup = el.onpointercancel = () => el.classList.remove('dragging');
  el.ondblclick = () => share(null);
  el.onkeydown = (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); to(el.getBoundingClientRect().left, e.key === 'ArrowLeft' ? -0.02 : 0.02); };
  return el;
}
