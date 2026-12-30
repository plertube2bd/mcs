import { fromHsv, fromRgb, readGradient, readHex, toHsv, toRgb, writeGradient, type Hsv, type Recent } from '../src/text/colors.ts';
import type { Stop } from '../src/text/gradient.ts';
import { el } from './dom.ts';
import { vscode } from './host.ts';
import { pipetteIcon } from './icons.ts';
import { S } from './strings.ts';

/** A button that shows a color and opens a window to choose another: by eye, as a hex code, as RGB, or one used before. */

export interface ColorWell {
  dom: HTMLButtonElement;
  /** "#rrggbb". */
  value: string;
  open(): void;
}

export interface ColorWellOptions {
  label: string;
  value: string;
  /** While a color is being chosen, and with the one there was when that is given up. */
  onInput?(color: string): void;
  /** Once, when a color was chosen. */
  onChange?(color: string): void;
  /** A gradient used before was chosen; without this, only colors are offered. */
  onGradient?(stops: Stop[]): void;
  /** Whether there is text to put a gradient on. */
  canGradient?(): boolean;
  /** The window was closed. */
  onClose?(): void;
}

let recent: Recent = { colors: [], count: 0 };
export function setRecentColors(now: Recent) {
  recent = now;
}
export function useGradient(stops: Stop[]) {
  vscode.postMessage({ type: 'usedColor', color: writeGradient(stops) });
}

/** The parts of a window that offer what was used last; none when there is nothing. */
export function recentRow(kinds: { colors?: (color: string) => void; gradients?: (stops: Stop[]) => void }, canGradient = true): HTMLElement[] {
  const buttons = recent.colors.flatMap(entry => {
    const stops = readGradient(entry);
    const take = stops ? kinds.gradients && (() => kinds.gradients!(stops)) : kinds.colors && (() => kinds.colors!(entry));
    if (!take) return [];
    const label = stops ? `${S.gradient}: ${stops.map(s => `${s.color} ${Math.round(s.at * 100)}%`).join(', ')}` : entry;
    const b = el('button', { type: 'button', className: 'swatch', title: stops && !canGradient ? `${label} (${S.selectFirst})` : label, 'aria-label': label, disabled: !!stops && !canGradient, onclick: take });
    b.style.background = stops ? `linear-gradient(to right, ${stops.map(s => `${s.color} ${s.at * 100}%`).join(', ')})` : entry;
    return [b];
  }).slice(0, recent.count);
  return buttons.length ? [el('div', { className: 'recentlabel' }, S.recentColors), el('div', { className: 'recentcolors' }, ...buttons)] : [];
}

let opened: { close(take: boolean): void } | undefined;
/** `take` keeps the color that is chosen at the moment. */
export function closeColorPicker(take: boolean) {
  opened?.close(take);
}

interface EyeDropper { open(): Promise<{ sRGBHex: string }> }

export function colorWell({ label, value: first, onInput, onChange, onGradient, canGradient, onClose }: ColorWellOptions): ColorWell {
  let value = first;
  let mine: typeof opened;
  const dom = el('button', {
    type: 'button', className: 'well', title: label, 'aria-label': label, 'aria-haspopup': 'dialog',
    // The selection stays in the text.
    onmousedown: (e: Event) => e.preventDefault(),
    onclick: () => (mine ? mine.close(true) : open()),
  });
  const paint = () => { dom.style.backgroundColor = value; };
  paint();

  function open() {
    if (dom.disabled) return;
    closeColorPicker(true);
    const before = value;
    let hsv: Hsv = toHsv(value);
    let touched = false;

    // ---------- parts ----------

    const thumb = el('span', { className: 'thumb' });
    const field = el('div', { className: 'field2d', tabIndex: 0, role: 'slider', 'aria-label': S.shade }, thumb);
    const hueThumb = el('span', { className: 'thumb' });
    const hue = el('div', { className: 'hue', tabIndex: 0, role: 'slider', 'aria-label': S.hue, 'aria-valuemin': 0, 'aria-valuemax': 360 }, hueThumb);
    const shown = el('span', { className: 'shown' });
    const hex = el('input', { type: 'text', className: 'hex', maxLength: 9, spellcheck: false, autocomplete: 'off', 'aria-label': S.hex, placeholder: '#rrggbb' });
    const rgb = ['R', 'G', 'B'].map(name => el('input', { type: 'number', min: '0', max: '255', 'aria-label': name }));
    const labelled = (name: string, input: HTMLElement) => el('label', {}, input, el('span', {}, name));

    const dropper = (window as unknown as { EyeDropper?: new () => EyeDropper }).EyeDropper;
    const pipette = dropper && el('button', { type: 'button', className: 'tool pipette', title: S.pickFromScreen, 'aria-label': S.pickFromScreen, onclick: () => {
      new dropper().open().then(({ sRGBHex }) => {
        const picked = readHex(sRGBHex);
        if (picked && opened === mine) choose(picked);
      }, () => undefined);
    } }, pipetteIcon());

    const used = recentRow({
      colors: color => { choose(color); close(true); },
      gradients: onGradient && (stops => {
        // In place of the color that was being chosen.
        close(false);
        useGradient(stops);
        onGradient(stops);
      }),
    }, canGradient?.());
    const popup = el('div', { className: 'colorpicker', role: 'dialog', 'aria-label': label },
      field,
      el('div', { className: 'colorrow' }, ...(pipette ? [pipette] : []), shown, hue),
      el('div', { className: 'colorrow numbers' }, labelled(S.hex, hex), ...rgb.map((input, i) => labelled('RGB'[i], input))),
      ...used);

    // ---------- choosing ----------

    function draw() {
      field.style.backgroundColor = fromHsv({ h: hsv.h, s: 1, v: 1 });
      thumb.style.left = `${hsv.s * 100}%`;
      thumb.style.top = `${(1 - hsv.v) * 100}%`;
      thumb.style.backgroundColor = shown.style.backgroundColor = value;
      hueThumb.style.left = `${hsv.h / 3.6}%`;
      hueThumb.style.backgroundColor = fromHsv({ h: hsv.h, s: 1, v: 1 });
      field.setAttribute('aria-valuetext', value);
      hue.setAttribute('aria-valuenow', String(Math.round(hsv.h)));
      // What is being typed stays as it is typed.
      if (document.activeElement !== hex) { hex.value = value; hex.classList.remove('invalid'); }
      toRgb(value).forEach((c, i) => { if (document.activeElement !== rgb[i]) rgb[i].value = String(c); });
    }
    function use(color: string) {
      touched = true;
      if (color !== value) {
        value = color;
        paint();
        onInput?.(value);
      }
      draw();
    }
    function choose(color: string) {
      const next = toHsv(color);
      // Grays have no hue of their own, and black has no saturation either: the bars stay where they are.
      hsv = { h: next.s ? next.h : hsv.h, s: next.v ? next.s : hsv.s, v: next.v };
      use(color);
    }
    const mix = (next: Partial<Hsv>) => { hsv = { ...hsv, ...next }; use(fromHsv(hsv)); };

    const part = (at: number, from: number, size: number) => Math.min(1, Math.max(0, (at - from) / size));
    function draggable(bar: HTMLElement, to: (x: number, y: number) => void) {
      const move = (e: PointerEvent) => {
        const box = bar.getBoundingClientRect();
        to(part(e.clientX, box.left, box.width), part(e.clientY, box.top, box.height));
      };
      bar.addEventListener('pointerdown', e => {
        if (e.button) return;
        bar.setPointerCapture(e.pointerId);
        bar.focus();
        move(e);
      });
      bar.addEventListener('pointermove', e => { if (bar.hasPointerCapture(e.pointerId)) move(e); });
    }
    const limit = (n: number) => Math.min(1, Math.max(0, n));
    draggable(field, (x, y) => mix({ s: x, v: 1 - y }));
    // 360 is red again, and would send the thumb back to the start.
    draggable(hue, x => mix({ h: Math.min(359.9, x * 360) }));
    field.addEventListener('keydown', e => {
      const by = e.shiftKey ? .1 : .01;
      const [s, v] = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] } as Record<string, number[]>)[e.key] ?? [];
      if (s === undefined) return;
      e.preventDefault();
      mix({ s: limit(hsv.s + s), v: limit(hsv.v + v) });
    });
    hue.addEventListener('keydown', e => {
      const by = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 } as Record<string, number>)[e.key];
      if (!by) return;
      e.preventDefault();
      mix({ h: Math.min(359.9, Math.max(0, hsv.h + by * (e.shiftKey ? 10 : 1))) });
    });
    hex.addEventListener('input', () => {
      const color = readHex(hex.value);
      hex.classList.toggle('invalid', !color);
      if (color) choose(color);
    });
    for (const input of rgb) input.addEventListener('input', () => { if (rgb.every(i => i.value !== '')) choose(fromRgb(rgb.map(i => Number(i.value)))); });
    for (const input of [hex, ...rgb]) input.addEventListener('blur', () => { if (popup.isConnected) draw(); });

    // ---------- opening and closing ----------

    function close(take: boolean) {
      if (opened !== mine) return;
      opened = mine = undefined;
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', leave);
      popup.remove();
      dom.setAttribute('aria-expanded', 'false');
      if (!take && value !== before) {
        value = before;
        paint();
        onInput?.(value);
      }
      if (take && touched) {
        vscode.postMessage({ type: 'usedColor', color: value });
        onChange?.(value);
      }
      onClose?.();
    }
    const leave = () => close(true);
    // Before the click does anything, such as moving the selection the color is for.
    const outside = (e: Event) => { if (!popup.contains(e.target as Node) && !dom.contains(e.target as Node)) close(true); };
    popup.addEventListener('keydown', e => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'BUTTON') return;
      // Neither confirms nor closes the dialog this is in.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter' && e.target === hex && !readHex(hex.value)) return;
      close(e.key === 'Enter');
    });
    mine = opened = { close };
    // In a dialog, only what is in it can be used.
    (dom.closest('dialog') ?? document.body).append(popup);
    draw();
    const at = dom.getBoundingClientRect(), size = popup.getBoundingClientRect();
    popup.style.left = `${Math.max(4, Math.min(at.left, innerWidth - size.width - 4))}px`;
    popup.style.top = `${at.bottom + 4 + size.height <= innerHeight || at.top - 4 < size.height ? Math.max(4, Math.min(at.bottom + 4, innerHeight - size.height - 4)) : at.top - 4 - size.height}px`;
    dom.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', leave);
    hex.focus();
    hex.select();
  }

  return { dom, open, get value() { return value; }, set value(color) { value = color; paint(); } };
}
