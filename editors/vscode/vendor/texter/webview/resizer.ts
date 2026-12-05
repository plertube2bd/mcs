import { el } from './dom.ts';

export interface Resizer {
  dom: HTMLElement;
  /** `lines` is the chosen height, up to `max`; without one the box grows with its content up to `auto`. */
  set(max: number, auto: number, lines: number | undefined): void;
}

/** The bar above a text box that changes its height in whole lines, by mouse or arrow keys. */
export function resizer(box: HTMLElement, label: string, onChange: (lines: number | undefined) => void): Resizer {
  let max = 1;
  let auto = 1;
  let chosen: number | undefined;
  const dom = el('div', { className: 'resizer', role: 'separator', tabIndex: 0, title: label, 'aria-label': label, 'aria-orientation': 'horizontal' });

  const lineHeight = () => parseFloat(getComputedStyle(box).lineHeight);
  const shown = () => Math.round(box.clientHeight / lineHeight());
  const clamp = (lines: number) => Math.min(max, Math.max(1, Math.round(lines)));

  function apply() {
    box.style.setProperty('--max', String(chosen === undefined ? auto : max));
    if (chosen === undefined) box.style.removeProperty('--lines');
    else box.style.setProperty('--lines', String(chosen));
    box.classList.toggle('sized', chosen !== undefined);
    dom.setAttribute('aria-valuemin', '1');
    dom.setAttribute('aria-valuemax', String(max));
    dom.setAttribute('aria-valuenow', String(chosen ?? shown()));
  }
  function choose(lines: number | undefined) {
    if (lines === chosen) return;
    chosen = lines;
    apply();
  }

  dom.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    // Leaves the text cursor where it is.
    e.preventDefault();
    const start = { y: e.clientY, lines: chosen ?? shown(), before: chosen };
    dom.setPointerCapture(e.pointerId);
    dom.classList.add('dragging');
    const move = (m: PointerEvent) => {
      const delta = (start.y - m.clientY) / lineHeight();
      // A click alone chooses nothing.
      if (Math.abs(delta) >= 0.5 || chosen !== start.before) choose(clamp(start.lines + delta));
    };
    const end = () => {
      dom.classList.remove('dragging');
      dom.removeEventListener('pointermove', move);
      dom.removeEventListener('pointerup', end);
      dom.removeEventListener('pointercancel', end);
      if (chosen !== start.before) onChange(chosen);
    };
    dom.addEventListener('pointermove', move);
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
  });
  dom.addEventListener('dblclick', () => {
    choose(undefined);
    onChange(undefined);
  });
  dom.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    choose(clamp((chosen ?? shown()) + (e.key === 'ArrowUp' ? 1 : -1)));
    onChange(chosen);
  });

  return {
    dom,
    set(newMax, newAuto, lines) {
      max = newMax;
      auto = newAuto;
      chosen = lines === undefined ? undefined : clamp(lines);
      apply();
    },
  };
}
