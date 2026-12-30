/** How tall a picture is: so many times what is left for it beside what is above and below it. A slider says so, or its lower edge is dragged; with more than there is room for one scrolls. */
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';

export interface TallHost { /** What scrolls, and the picture in it. */ box: HTMLElement; stage: HTMLElement; /** What it is until one says otherwise. */ usual: number; keep(name: string, value?: string): string | null; active(): boolean }
export function tall({ box, stage, usual, keep, active }: TallHost) {
  const grip = h('div', { class: 'tall-grip', role: 'separator' }), bar = h('input', { type: 'range', min: '50', max: '300', step: '5' }), text = h('small', { class: 'hint' }), field = h('label', { class: 'field-of tall-field' });
  let now = Number(keep('tall') ?? usual);
  if (!(now >= 0.5 && now <= 3)) now = usual;
  box.classList.add('tall-box');
  const room = () => { let used = 0, n = 0; for (const c of box.children as Iterable<HTMLElement>) if (c !== stage && c.offsetHeight) { used += c.offsetHeight; n++; } const s = getComputedStyle(box); return Math.max(120, box.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - used - n * 8); };
  function fit() { if (!active() || !box.clientHeight) return; const px = `${Math.round(room() * now)}px`; if (stage.style.height !== px) stage.style.height = px; bar.value = String(Math.round(now * 100)); text.textContent = `${Math.round(now * 100)}%`; }
  const set = (v: number) => { now = Math.max(0.5, Math.min(3, v)); keep('tall', String(Number(now.toFixed(3)))); fit(); };
  bar.oninput = () => set(Number(bar.value) / 100);
  field.ondblclick = grip.ondblclick = () => set(usual);
  let pull: { y: number; from: number } | undefined;
  grip.onpointerdown = (e) => { grip.setPointerCapture(e.pointerId); pull = { y: e.clientY + box.scrollTop, from: now }; };
  grip.onpointermove = (e) => { if (!pull) return; const by = e.clientY + box.scrollTop - pull.y; set(pull.from + by / room()); const r = box.getBoundingClientRect(); if (e.clientY > r.bottom - 12) box.scrollTop += 12; };
  grip.onpointerup = grip.onpointercancel = () => { pull = undefined; };
  return {
    grip, fit,
    /** The slider; the texts are there only after the page was made. */
    field() { const name = tr('seed.tall'); if (!field.childElementCount) field.append(name, bar, text); bar.setAttribute('aria-label', name); grip.setAttribute('aria-label', name); grip.title = field.title = tr('seed.tallTip', Math.round(usual * 100)); return field; },
    watch() { const seen = new ResizeObserver(fit); seen.observe(box); for (const c of box.children) if (c !== stage) seen.observe(c); },
  };
}
