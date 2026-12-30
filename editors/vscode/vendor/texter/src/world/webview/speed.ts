/** How fast one goes in 3D, in blocks a second: the wheel changes it, and it can be written. The same for all pictures. */
import { stepper } from '../../item/webview/keys.ts';
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';

export const SLOWEST = 1, FASTEST = 64;
const NAME = 'world.speed', held = (v: number) => Math.max(SLOWEST, Math.min(FASTEST, v));
let speed = 16;
try { const v = Number(localStorage.getItem(NAME)); if (v >= SLOWEST && v <= FASTEST) speed = v; } catch { /* The usual one then. */ }
export const speedNow = () => speed;
const fields = new Set<WeakRef<HTMLInputElement>>();
function change(to: number, by?: HTMLInputElement) {
  speed = held(to);
  try { localStorage.setItem(NAME, String(speed)); } catch { /* Only for now then. */ }
  for (const w of fields) { const f = w.deref(); if (!f) fields.delete(w); else if (f !== by) { f.value = String(speed); f.classList.remove('invalid'); } }
}
/** The next one: by one where it is slow, and in larger steps where it is fast. */
export const nextSpeed = (now: number, way: number) => held(way > 0 ? Math.max(Math.floor(now) + 1, Math.round(now * 1.25)) : Math.min(Math.ceil(now) - 1, Math.round(now / 1.25)));
export function speedField(): HTMLElement {
  const f = h('input', { type: 'text', inputMode: 'numeric', class: 'speed', value: String(speed), 'aria-label': tr('noise.speed'), oninput: () => { const v = Number(f.value), ok = !!f.value.trim() && v >= SLOWEST && v <= FASTEST; f.classList.toggle('invalid', !ok); if (ok) change(v, f); }, onchange: () => { const v = Number(f.value); if (f.value.trim() && Number.isFinite(v)) change(v); f.value = String(speed); f.classList.remove('invalid'); }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') f.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); change(nextSpeed(speed, e.key === 'ArrowUp' ? 1 : -1)); } } });
  fields.add(new WeakRef(f));
  return h('label', { class: 'field-of', title: tr('noise.speedTip') }, tr('noise.speed'), f, h('small', { class: 'hint' }, 'block/s'));
}
/** The wheel over a picture in 3D changes how fast one goes, and does nothing when it is pressed. */
export function speedWheel(el: HTMLElement) {
  const step = stepper();
  el.addEventListener('wheel', (e) => { e.preventDefault(); const by = step(e); if (by) change(nextSpeed(speed, -by)); }, { passive: false });
  el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
}
