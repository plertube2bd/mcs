import { h } from '../../item/webview/dom.ts';

export const number = (v: number) => String(Number(v.toPrecision(12)));

/** A number with a slider below it; the field takes also what the slider does not reach. */
export function slider(label: string, value: number, range: [number, number, number], path: (string | number)[], set: (v: number) => void, tool?: HTMLElement, lead: HTMLElement[] = []): HTMLElement {
  const field = h('input', { type: 'text', inputMode: 'decimal', class: 'number', value: number(value), 'aria-label': label, 'data-path': JSON.stringify(path) });
  const bar = h('input', { type: 'range', 'aria-label': label }), whole = range[2] === 1;
  // As in LootER, the slider ends at the least of these that the value fits in, and it is set anew when it is let go.
  const end = (v: number) => [2, 10, 20, 50, 100].find((x) => v <= x) ?? 10 ** Math.ceil(Math.log10(v) - 1e-9);
  const show = (v: number) => {
    const low = v < range[0] ? (whole ? v : -end(-v)) : range[0], high = v > range[1] ? (whole ? v : end(v)) : range[1];
    Object.assign(bar, { min: String(low), max: String(high), step: String(whole ? 1 : Math.max(-low, high) / 200), value: String(v) });
  };
  let held = false;
  bar.addEventListener('pointerdown', () => { held = true; });
  for (const name of ['change', 'pointerup', 'pointercancel', 'blur']) bar.addEventListener(name, () => { held = false; show(Number(field.value)); });
  show(value);
  const take = (text: string) => {
    const v = text.trim() === '' ? NaN : Number(text), ok = Number.isFinite(v) && (!whole || Number.isInteger(v));
    field.classList.toggle('invalid', !ok);
    if (ok) { if (!held) show(v); set(v); }
  };
  field.oninput = () => take(field.value);
  field.onkeydown = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    field.value = number((Number(field.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (whole ? 1 : e.shiftKey ? 1 : 0.1));
    take(field.value);
  };
  bar.oninput = () => { field.value = bar.value; take(bar.value); };
  return h('div', { class: 'slider field-of' }, h('div', { class: 'slider-head' }, h('span', { class: 'grow' }, label), ...lead, field, tool), bar);
}
