import { characters, colorAt, gradient, sortStops, spread, type Stop } from '../src/text/gradient.ts';
import { colorWell, recentRow, useGradient } from './colorPicker.ts';
import { openDialog } from './dialog.ts';
import { el } from './dom.ts';
import { S } from './strings.ts';

const MAX_STOPS = 8;
/** A click moves the mouse a little, too. */
const CLICK_SLACK = 3;
/** Milliseconds between the clicks of a double click. */
const DOUBLE_CLICK = 500;
/** Used again for the next gradient of the same kind. */
const last: Record<GradientOf, Stop[]> = {
  color: [{ color: '#ff5555', at: 0 }, { color: '#5555ff', at: 1 }],
  shadow: [{ color: '#3f0000', at: 0 }, { color: '#00003f', at: 1 }],
};

/** The color of the text, or that of its shadow. */
export type GradientOf = 'color' | 'shadow';

const limit = (at: number) => Math.min(1, Math.max(0, Math.round(at * 100) / 100));

export interface GradientRequest {
  text: string;
  of: GradientOf;
  /** For a shadow, how opaque it is, 0 to 255. */
  alpha?: number;
  onDone(stops: Stop[]): void;
  onClose(): void;
}

export function openGradientDialog({ text, of, alpha = 255, onDone, onClose }: GradientRequest) {
  let stops = last[of].map(s => ({ ...s }));
  let selected = stops[0];
  const handles = new Map<Stop, HTMLElement>();
  let drag: { stop: Stop; pointer: number; x: number; at: number; moved: boolean } | undefined;
  /** The last press on the bar, for telling a double click; the bar is drawn anew in between. */
  let lastPress: { stop: Stop; time: number } | undefined;

  const preview = el('div', { className: 'gradientpreview' + (of === 'shadow' ? ' shadows' : '') });
  const sample = characters(text.replace(/\s+/g, ' ').trim()).slice(0, 80);
  const track = el('div', { className: 'track', onpointerdown: start, onpointermove: move, onpointerup: end, onpointercancel: end });
  const color = colorWell({ label: S.color, value: selected.color, onInput: c => { selected.color = c; draw(); } });
  const place = el('input', { type: 'number', className: 'opacity', min: '0', max: '100', title: S.position, 'aria-label': S.position, oninput: () => {
    if (place.value === '') return;
    selected.at = limit(Number(place.value) / 100);
    draw();
  }, onchange: () => showSelected() });
  const small = (label: string, sign: string, onclick: () => void) => el('button', { type: 'button', className: 'secondary small', title: label, 'aria-label': label, onclick }, sign);
  const removeButton = small(S.remove, '×', () => remove(selected));
  const addButton = small(S.addColor, '+', () => {
    // In the middle of the widest gap.
    const places = [0, ...sortStops(stops).map(s => s.at), 1];
    const gaps = places.slice(1).map((p, i) => p - places[i]);
    const widest = gaps.indexOf(Math.max(...gaps));
    add(limit(places[widest] + gaps[widest] / 2));
  });
  const controls = el('div', { className: 'stops' }, color.dom, place, el('span', {}, '%'), removeButton, el('span', { className: 'space' }), addButton,
    small(S.spread, '⇹', () => {
      const even = spread(stops);
      sortStops(stops).forEach((stop, i) => { stop.at = even[i].at; });
      build();
    }),
    small(S.reverse, '⇄', () => {
      stops = sortStops(stops).reverse();
      for (const stop of stops) stop.at = 1 - stop.at;
      build();
    }));

  function add(at: number): Stop {
    selected = { color: colorAt(stops, at), at };
    stops.push(selected);
    build();
    return selected;
  }
  function remove(stop: Stop) {
    if (stops.length <= 2) return;
    const i = stops.indexOf(stop);
    stops.splice(i, 1);
    selected = stops.reduce((a, b) => (Math.abs(b.at - stop.at) < Math.abs(a.at - stop.at) ? b : a));
    build();
  }
  function select(stop: Stop) {
    selected = stop;
    draw();
  }

  // ---------- dragging ----------

  function start(e: PointerEvent) {
    if (e.button || drag) return;
    e.preventDefault();
    let stop = stops.find(s => handles.get(s)!.contains(e.target as Node));
    if (!stop) {
      if (stops.length >= MAX_STOPS) return;
      const box = track.getBoundingClientRect();
      stop = add(limit((e.clientX - box.left) / box.width));
    }
    select(stop);
    handles.get(stop)!.focus();
    const now = Date.now();
    const double = lastPress?.stop === stop && now - lastPress.time < DOUBLE_CLICK;
    lastPress = double ? undefined : { stop, time: now };
    if (double) {
      pick();
      return;
    }
    // The track keeps the pointer, so that leaving it or the window does not end the dragging.
    track.setPointerCapture(e.pointerId);
    drag = { stop, pointer: e.pointerId, x: e.clientX, at: stop.at, moved: false };
  }
  function move(e: PointerEvent) {
    if (drag?.pointer !== e.pointerId) return;
    const by = e.clientX - drag.x;
    if (!drag.moved && Math.abs(by) < CLICK_SLACK) return;
    drag.moved = true;
    drag.stop.at = limit(drag.at + by / track.getBoundingClientRect().width);
    draw();
  }
  function end(e: PointerEvent) {
    if (drag?.pointer !== e.pointerId) return;
    drag = undefined;
    build();
  }
  /** Opens the color picker of the selected color. */
  function pick() {
    color.open();
  }
  function onKey(e: KeyboardEvent, stop: Stop) {
    const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[e.key];
    if (by) {
      stop.at = limit(stop.at + by * (e.shiftKey ? .1 : .01));
      draw();
    } else if (e.key === 'Delete' || e.key === 'Backspace') remove(stop);
    else if (e.key === ' ' || e.key === 'Enter') pick();
    else return;
    e.preventDefault();
  }

  // ---------- drawing ----------

  function showSelected() {
    color.value = selected.color;
    place.value = String(Math.round(selected.at * 100));
  }
  function draw() {
    for (const [stop, handle] of handles) {
      const percent = Math.round(stop.at * 100);
      handle.style.left = `${percent}%`;
      handle.style.backgroundColor = stop.color;
      handle.classList.toggle('selected', stop === selected);
      handle.setAttribute('aria-valuenow', String(percent));
      handle.setAttribute('aria-valuetext', `${stop.color} ${percent}%`);
    }
    track.style.background = `linear-gradient(to right, ${sortStops(stops).map(s => `${s.color} ${s.at * 100}%`).join(', ')})`;
    if (document.activeElement !== place) showSelected();
    else color.value = selected.color;
    removeButton.disabled = stops.length <= 2;
    addButton.disabled = stops.length >= MAX_STOPS;
    const colors = gradient(stops, sample.length);
    preview.replaceChildren(...sample.map((c, i) => {
      const letter = el('span', {}, c);
      if (of === 'shadow') letter.style.textShadow = `.12em .12em 0 ${colors[i]}${alpha.toString(16).padStart(2, '0')}`;
      else letter.style.color = colors[i];
      return letter;
    }));
  }
  /** In the order of their places, which is also that of the Tab key. */
  function build() {
    const focused = track.contains(document.activeElement);
    handles.clear();
    for (const stop of sortStops(stops)) {
      handles.set(stop, el('span', {
        className: 'handle', role: 'slider', tabIndex: 0, 'aria-label': S.color, 'aria-valuemin': 0, 'aria-valuemax': 100,
        onfocus: () => { if (stop !== selected) select(stop); }, onkeydown: (e: KeyboardEvent) => onKey(e, stop),
      }));
    }
    track.replaceChildren(...handles.values());
    draw();
    if (focused) handles.get(selected)!.focus();
  }
  build();
  const used = recentRow({ gradients: chosen => {
    stops = chosen.map(s => ({ ...s }));
    selected = stops[0];
    build();
  } });
  openDialog({
    title: of === 'shadow' ? S.shadowGradient : S.gradient,
    body: [el('div', { className: 'trackbox' }, track), controls, ...(used.length ? [el('div', { className: 'recentgradients' }, ...used)] : []), el('p', { className: 'note' }, S.gradientHint), preview],
    submitLabel: S.apply,
    onClose,
    onSubmit: () => {
      last[of] = sortStops(stops).map(s => ({ ...s }));
      useGradient(last[of]);
      onDone(last[of]);
      return true;
    },
  });
}
