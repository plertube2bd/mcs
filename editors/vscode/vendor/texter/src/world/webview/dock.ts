/** A row that would be scrolled away: it is shown at the top of the page then, in place of what is there. Nothing else moves by that. */
import { h } from '../../item/webview/dom.ts';

/** `box`: what scrolls; `row`: in it; `above`: what the row covers, from its upper edge down to the box. */
export function docked(box: HTMLElement, row: HTMLElement, above: () => HTMLElement | null) {
  const place = h('div', { class: 'dock-place' }, row), bar = h('div', { class: 'dock', hidden: true });
  let on = false;
  function back() { if (!on) return; on = false; bar.hidden = true; bar.remove(); place.append(row); place.style.height = ''; }
  function look() {
    const is = box.clientHeight > 0 && !row.hidden && place.getBoundingClientRect().top < box.getBoundingClientRect().top - 1;
    if (!is) { back(); return; }
    const from = above()?.getBoundingClientRect(), to = box.getBoundingClientRect();
    if (!on) { on = true; place.style.height = `${place.offsetHeight}px`; bar.append(row); bar.hidden = false; document.body.append(bar); }
    const top = Math.min(from?.top ?? to.top, to.top);
    bar.style.top = `${top}px`;
    bar.style.minHeight = `${to.top - top}px`;
    bar.style.paddingLeft = `${to.left}px`;
    bar.style.paddingRight = `${Math.max(0, document.documentElement.clientWidth - to.right)}px`;
  }
  box.addEventListener('scroll', look);
  // Where it is wider or narrower the row has another height.
  new ResizeObserver(() => { back(); look(); }).observe(box);
  // Over the row one scrolls as over what is below it.
  bar.addEventListener('wheel', (e) => { if (row.scrollHeight > row.clientHeight + 1 && row.contains(e.target as Node)) return; box.scrollTop += e.deltaY; }, { passive: true });
  return { place, look };
}
