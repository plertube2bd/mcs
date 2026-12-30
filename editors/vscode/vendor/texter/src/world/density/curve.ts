/** The editor of the curve of a spline: points to drag, with a handle for how steep it is there, and the same as numbers. */
import { tr } from '../../item/core/i18n.ts';
import { isObj, num, type Path, type Val } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { number } from '../webview/slider.ts';
import { curveAt, pointsOf, sloped, spanOf, type Point, type Slopes } from './core.ts';

export interface CurveHost {
  /** Another one for another curve, which is then seen as a whole at first. */
  key(): string;
  /** The curve now; undefined when it is gone. */
  get(): Val | undefined;
  /** Takes another value for a part of it. */
  put(path: Path, value: Val, redraw: boolean, hold?: string): void;
  /** Goes into the curve that a point has for its value. */
  enter(path: Path): void;
  /** What the coordinate is at places all over the world, from the lowest on. */
  inputs(): Float64Array;
  /** Whether the world before the change is shown too. */
  compared(on?: boolean): boolean;
  /** From now on, before is as it is now. */
  rebase(): void;
  /** Remembers a choice for the next time. */
  keep(key: string, value?: string): string | null;
}
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>, text?: string) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (text !== undefined) el.textContent = text; return el; };
const middle = (v: Val) => { const [a, b] = spanOf(v); return (a + b) / 2; };
const least = (v: Val) => spanOf(v)[0], greatest = (v: Val) => spanOf(v)[1];

interface Frame { x0: number; x1: number; y0: number; y1: number }
/** What is seen of the curve: all points, and what it does between them. */
function frameOf(points: Point[]): Frame {
  let x0 = Math.min(...points.map((p) => p.location)), x1 = Math.max(...points.map((p) => p.location));
  if (!points.length) { x0 = -1; x1 = 1; }
  if (x1 - x0 < 1e-6) { x0 -= 1; x1 += 1; }
  const ys = points.flatMap((p) => spanOf(p.value));
  for (let i = 0; i <= 200; i++) { const x = x0 + ((x1 - x0) * i) / 200; ys.push(curveAt(points, x, least), curveAt(points, x, greatest)); }
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y1 - y0 < 1e-6) { y0 -= 1; y1 += 1; }
  const px = (x1 - x0) * 0.06, py = (y1 - y0) * 0.14;
  return { x0: x0 - px, x1: x1 + px, y0: y0 - py, y1: y1 + py };
}
/** Steps of a scale: 1, 2 or 5 of a power of ten, about `count` of them. */
export function ticks(from: number, to: number, count: number): number[] {
  const raw = (to - from) / count, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((x) => x * p).find((x) => x >= raw)!;
  return Array.from({ length: Math.floor(to / step + 1e-9) - Math.ceil(from / step - 1e-9) + 1 }, (_, i) => Number(((Math.ceil(from / step - 1e-9) + i) * step).toPrecision(10)) || 0);
}
/** The finer steps between those of a scale. */
function between(steps: number[], from: number, to: number): number[] {
  if (steps.length < 2) return [];
  const step = steps[1] - steps[0], fine = step / (Math.round(step / 10 ** Math.floor(Math.log10(step) + 1e-9)) === 2 ? 4 : 5), first = Math.ceil(from / fine);
  return Array.from({ length: Math.min(400, Math.floor(to / fine) - first + 1) }, (_, i) => (first + i) * fine);
}
/** As many digits as a pixel needs. */
const rounded = (v: number, pixel: number) => { const d = Math.max(0, Math.min(6, Math.ceil(-Math.log10(pixel)))); return Number(v.toFixed(d)) || 0; };

/** How often there are inputs along the picture, as bars from its bottom on. */
function bars(sorted: Float64Array, X: (px: number) => number, W: number, T: number): string {
  if (!sorted.length) return '';
  /** How many are below a value. */
  const below = (v: number) => { let a = 0, b = sorted.length; while (a < b) { const m = (a + b) >> 1; if (sorted[m] < v) a = m + 1; else b = m; } return a; };
  const n = Math.max(20, Math.round(W / 8)), edges = Array.from({ length: n + 1 }, (_, i) => below(X((i * W) / n))), counts = edges.slice(1).map((v, i) => v - edges[i]), most = Math.max(...counts);
  return most ? counts.map((c, i) => (c ? `M${((i * W) / n + 0.5).toFixed(1)} ${T}V${(T - (c / most) * T * 0.4).toFixed(1)}h${(W / n - 1).toFixed(1)}V${T}Z` : '')).join('') : '';
}
/** A small picture of a curve, for its card. */
export function thumbnail(spline: Val | undefined): SVGElement {
  const points = pointsOf(spline), f = frameOf(points), el = svg('svg', { viewBox: '0 0 240 64', preserveAspectRatio: 'none', class: 'curve-small', 'aria-hidden': 'true' });
  el.append(svg('path', { class: 'line', d: Array.from({ length: 121 }, (_, i) => `${i ? 'L' : 'M'}${i * 2} ${(64 - ((curveAt(points, f.x0 + ((f.x1 - f.x0) * i) / 120, middle) - f.y0) / (f.y1 - f.y0)) * 64).toFixed(1)}`).join('') }));
  return el;
}

/** How the slopes are made, for each curve that was open. */
const slopes = new Map<string, Slopes>();
/** `refresh` draws it again after a change from elsewhere. */
export function curveEditor(host: CurveHost): { el: HTMLElement; refresh(): void } {
  /** What is seen: at first the whole curve, and then what one goes to. */
  let selected = 0, view: Frame | undefined, shown = '', pressed = { i: -1, at: 0 };
  const stage = svg('svg', { class: 'curve', tabindex: 0, role: 'application' }) as SVGSVGElement, table = h('div', { class: 'curve-table' }), tip = h('p', { class: 'hint' });
  const el = h('div', { class: 'curve-editor' }, h('div', { class: 'curve-stage' }), tip, table);
  const how = (): Slopes => slopes.get(host.key()) ?? 'own';
  let beyond = host.keep('beyond') !== 'off', spread = host.keep('inputs') !== 'off', mouse: { x: number; y: number } | undefined;
  const pick = h('select', { onchange: () => { slopes.set(host.key(), pick.value as Slopes); write(points(), true); } }), tools = h('div', { class: 'curve-tools' });
  const check = (name: string, on: boolean, set: (on: boolean) => void, title: string) => { const c = h('input', { type: 'checkbox', checked: on, onchange: () => set(c.checked) }); return h('label', { class: 'round-check', title }, c, name); };
  function showTools() {
    pick.replaceChildren(h('option', { value: 'own' }, tr('density.slopes.own')), h('option', { value: 'smooth' }, tr('density.slopes.smooth')), h('option', { value: 'monotone' }, tr('density.slopes.monotone')));
    pick.value = how();
    tools.replaceChildren(h('label', { class: 'field-of', title: tr('density.slopesTip') }, tr('density.derivative'), pick),
      check(tr('density.beyond'), beyond, (on) => { beyond = on; host.keep('beyond', on ? 'on' : 'off'); draw(); }, tr('density.beyondTip')),
      check(tr('density.inputs'), spread, (on) => { spread = on; host.keep('inputs', on ? 'on' : 'off'); draw(); }, tr('density.inputsTip')),
      check(tr('density.compare'), host.compared(), (on) => { host.compared(on); showTools(); }, tr('density.compareTip')),
      ...(host.compared() ? [h('button', { type: 'button', class: 'secondary small', title: tr('density.rebaseTip'), onclick: () => host.rebase() }, tr('density.rebase'))] : []));
  }
  const info = h('div', { class: 'curve-info', hidden: true });
  const glass = (text: string, by: number) => h('button', { type: 'button', class: 'secondary', onclick: () => { if (by) zoom(by, by); else { view = undefined; draw(); } } }, text);
  const buttons = [glass('+', 0.7), glass('−', 1 / 0.7), glass('⌂', 0)];
  el.firstElementChild!.append(stage, h('div', { class: 'curve-zoom' }, ...buttons), info);
  el.prepend(tools);
  const points = () => pointsOf(host.get());
  /** `own`: a slope was changed by hand, so that none is computed any more. */
  const write = (list: Point[], redraw: boolean, hold?: string, own = false) => {
    if (own && how() !== 'own') { slopes.set(host.key(), 'own'); pick.value = 'own'; }
    host.put(['points'], sloped(list, how()) as unknown as Val, redraw, hold);
  };
  const size = () => ({ W: Math.max(100, stage.clientWidth), T: Math.max(80, stage.clientHeight) });
  const scales = () => {
    const f = (view ??= frameOf(points())), { W, T } = size(), sx = W / (f.x1 - f.x0), sy = T / (f.y1 - f.y0);
    return { f, W, T, sx, sy, x: (v: number) => (v - f.x0) * sx, y: (v: number) => T - (v - f.y0) * sy, X: (px: number) => f.x0 + px / sx, Y: (py: number) => f.y0 + (T - py) / sy };
  };
  /** Shows more or less of it along each axis; what is at a place of the picture stays there. */
  function zoom(kx: number, ky: number, px = size().W / 2, py = size().T / 2, from = scales()) {
    const { f } = from, X = from.X(px), Y = from.Y(py), fits = (k: number, wide: number) => Math.max(1e-4 / wide, Math.min(1e6 / wide, k)), a = fits(kx, f.x1 - f.x0), b = fits(ky, f.y1 - f.y0);
    view = { x0: X - (X - f.x0) * a, x1: X + (f.x1 - X) * a, y0: Y - (Y - f.y0) * b, y1: Y + (f.y1 - Y) * b };
    draw();
  }
  /** A point that was typed to a place that is not seen: the whole curve is shown again. */
  function reach(p: Point | undefined) {
    if (!p || !view) return;
    const y = middle(p.value);
    if (p.location < view.x0 || p.location > view.x1 || y < view.y0 || y > view.y1) view = undefined;
  }

  function add(location: number) {
    const list = points(), e = 1e-4, at = (x: number) => curveAt(list, x, middle), point = { location, value: Number(at(location).toFixed(4)), derivative: Number(((at(location + e) - at(location - e)) / (2 * e)).toFixed(3)) || 0 };
    const i = list.findIndex((p) => p.location > location);
    list.splice(i < 0 ? list.length : i, 0, point);
    selected = i < 0 ? list.length - 1 : i;
    reach(point);
    write(list, true);
    // Drawn anew: the keys go on working.
    stage.focus({ preventScroll: true });
  }
  function remove(i: number) {
    const list = points();
    if (list.length < 2) return;
    list.splice(i, 1);
    selected = Math.min(selected, list.length - 1);
    write(list, true);
    stage.focus({ preventScroll: true });
  }
  /** Follows the mouse until it is let go. */
  function drag(e: PointerEvent, move: (x: number, y: number) => void) {
    e.preventDefault();
    e.stopPropagation();
    stage.focus({ preventScroll: true });
    stage.setPointerCapture(e.pointerId);
    const go = (m: PointerEvent) => { const box = stage.getBoundingClientRect(); move(m.clientX - box.left, m.clientY - box.top); };
    const end = () => { stage.removeEventListener('pointermove', go); stage.removeEventListener('pointerup', end); stage.removeEventListener('pointercancel', end); stage.classList.remove('moving'); refresh(); };
    stage.addEventListener('pointermove', go);
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }
  function draw() {
    const list = points(), s = scales(), { f, W, T } = s;
    selected = Math.max(0, Math.min(selected, list.length - 1));
    stage.setAttribute('viewBox', `0 0 ${W} ${T}`);
    const out: SVGElement[] = [];
    const xs = ticks(f.x0, f.x1, Math.max(3, W / 110)), ys = ticks(f.y0, f.y1, Math.max(3, T / 60)), numbers: SVGElement[] = [];
    // The numbers are at the axes, or at the edge that is nearest to them.
    const below = Math.max(16, Math.min(T - 7, s.y(0) + 17)), beside = Math.max(40, Math.min(W - 6, s.x(0) - 7));
    out.push(svg('path', { class: 'grid fine', d: [...between(xs, f.x0, f.x1).map((v) => `M${s.x(v).toFixed(1)} 0V${T}`), ...between(ys, f.y0, f.y1).map((v) => `M0 ${s.y(v).toFixed(1)}H${W}`)].join('') }));
    for (const v of xs) { out.push(svg('path', { class: v ? 'grid' : 'grid zero', d: `M${s.x(v)} 0V${T}` })); numbers.push(svg('text', { x: v ? s.x(v) : beside, y: below, 'text-anchor': v ? 'middle' : 'end' }, String(v))); }
    for (const v of ys) { out.push(svg('path', { class: v ? 'grid' : 'grid zero', d: `M0 ${s.y(v)}H${W}` })); if (v || !xs.includes(0)) numbers.push(svg('text', { x: beside, y: s.y(v) + 4, 'text-anchor': 'end' }, String(v))); }
    if (spread) out.push(svg('path', { class: 'inputs', d: bars(host.inputs(), s.X, W, T) }));
    out.push(...numbers);
    // Every other pixel, and the points themselves: between two that are near each other much can happen.
    const at = [...Array.from({ length: Math.ceil(W / 2) + 1 }, (_, n) => s.X(n * 2)), ...list.map((p) => p.location).filter((x) => x > f.x0 && x < f.x1)].sort((a, b) => a - b), far = (y: number) => Math.max(-1e5, Math.min(1e5, y)).toFixed(1);
    const line = (value: (v: Val) => number, back = false) => (back ? [...at].reverse() : at).map((x, n) => `${n || back ? 'L' : 'M'}${s.x(x).toFixed(1)} ${far(s.y(curveAt(list, x, value)))}`).join('');
    if (list.some((p) => isObj(p.value))) out.push(svg('path', { class: 'band', d: line(least) + line(greatest, true) + 'Z' }));
    out.push(svg('path', { class: 'line', d: line(middle) }));
    if (beyond && list.length > 1) {
      // Where the curve is lower or higher than all of its points.
      const all = list.map((p) => middle(p.value)), low = Math.min(...all), high = Math.max(...all), e = 1e-6 * Math.max(1, high - low);
      let d = '', on = false, least = low, most = high;
      for (const x of at) {
        const v = curveAt(list, x, middle);
        on = v < low - e || v > high + e ? (d += `${on ? 'L' : 'M'}${s.x(x).toFixed(1)} ${far(s.y(v))}`, true) : false;
        least = Math.min(least, v); most = Math.max(most, v);
      }
      if (d) for (const [v, past] of [[low, least < low - e], [high, most > high + e]] as const) if (past) out.push(svg('path', { class: 'limit', d: `M0 ${far(s.y(v))}H${W}` }));
      if (d) out.push(svg('path', { class: 'line beyond', d }));
    }
    const now = list[selected];
    if (now) {
      // The handles are always as far from the point, whichever way the curve goes.
      const dx = s.sx, dy = -now.derivative * s.sy, k = 74 / Math.hypot(dx, dy), x = s.x(now.location), y = s.y(middle(now.value));
      out.push(svg('path', { class: 'handle-line', d: `M${x - dx * k} ${y - dy * k}L${x + dx * k} ${y + dy * k}` }));
      for (const side of [-1, 1]) {
        const c = svg('circle', { class: 'handle', cx: x + dx * k * side, cy: y + dy * k * side, r: 7, 'data-side': side });
        c.append(svg('title', {}, tr('density.derivative')));
        c.addEventListener('pointerdown', (e) => drag(e as PointerEvent, (px, py) => {
          const all = points(), p = all[selected], q = scales(), across = Math.max(4, (px - q.x(p.location)) * side), slope = (-(py - q.y(middle(p.value))) * side) / across;
          p.derivative = rounded((slope * q.sx) / q.sy, 0.005 * Math.max(1, q.sx / q.sy));
          write(all, false, 'slope ' + selected, true);
        }));
        out.push(c);
      }
    }
    list.forEach((p, i) => {
      const [a, b] = spanOf(p.value), x = s.x(p.location), within = isObj(p.value);
      if (within) out.push(svg('path', { class: 'span', d: `M${x} ${s.y(a)}V${s.y(b)}` }));
      const c = svg('circle', { class: `point${i === selected ? ' selected' : ''}${within ? ' within' : ''}`, cx: x, cy: s.y(middle(p.value)), r: i === selected ? 10 : 8, 'data-point': i });
      c.append(svg('title', {}, within ? tr('density.subcurve') : `${number(p.location)} → ${number(num(p.value) ?? 0)}`));
      c.addEventListener('pointerdown', (e) => {
        if ((e as PointerEvent).button) return;
        // The points are drawn anew when one is pressed, so that the browser does not tell of a double click on it.
        const twice = within && pressed.i === i && Date.now() - pressed.at < 400;
        pressed = { i, at: Date.now() };
        if (twice) { e.preventDefault(); e.stopPropagation(); host.enter(['points', i, 'value']); return; }
        selected = i;
        drag(e as PointerEvent, (px, py) => {
          const all = points(), q = scales(), at = all[i], low = all[i - 1]?.location ?? -Infinity, high = all[i + 1]?.location ?? Infinity, x = rounded(q.X(px), 1 / q.sx);
          // A point does not go past the ones beside it.
          if (x > low && x < high) at.location = x;
          if (!isObj(at.value)) at.value = rounded(q.Y(py), 1 / q.sy);
          write(all, false, 'point ' + i);
        });
        draw();
        rows();
      });
      out.push(c);
    });
    stage.replaceChildren(...out);
    inspect();
  }
  /** What the curve does at the place of the mouse. */
  function inspect() {
    stage.querySelector('.inspect')?.remove();
    const list = points();
    info.hidden = !mouse || !list.length;
    if (!mouse || !list.length) return;
    const s = scales(), x = s.X(mouse.x), v = curveAt(list, x, middle), e = (s.f.x1 - s.f.x0) * 1e-6, steep = (curveAt(list, x + e, middle) - curveAt(list, x - e, middle)) / (2 * e), px = s.x(x), py = s.y(v), group = svg('g', { class: 'inspect' });
    group.append(svg('path', { d: `M${px} 0V${s.T}` }), svg('circle', { cx: px, cy: Math.max(-9, Math.min(s.T + 9, py)), r: 4 }));
    stage.append(group);
    const digits = (n: number, pixel: number) => String(rounded(n, pixel / 10)), row = (name: string, text: string) => h('span', {}, h('small', {}, name), text);
    info.replaceChildren(row(tr('density.in'), digits(x, 1 / s.sx)), row(tr('density.out'), digits(v, 1 / s.sy)), row(tr('density.derivative'), String(Number(steep.toPrecision(3)))));
    // At the side of the line where there is room, and not below the mouse.
    info.style.left = px > s.W / 2 ? '' : `${Math.min(px + 14, s.W - info.offsetWidth - 44)}px`;
    info.style.right = px > s.W / 2 ? `${s.W - px + 14}px` : '';
    info.style.top = mouse.y > s.T / 2 ? '8px' : `${s.T - info.offsetHeight - 8}px`;
  }
  stage.addEventListener('pointermove', (e) => { const box = stage.getBoundingClientRect(); mouse = { x: e.clientX - box.left, y: e.clientY - box.top }; inspect(); });
  stage.addEventListener('pointerleave', () => { mouse = undefined; inspect(); });
  // An empty place is taken hold of, as a sheet of paper; with Shift, it is stretched along both axes.
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 1 || (e.target as Element).closest('.point, .handle')) return;
    const box = stage.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top, from = scales(), { f } = from, stretch = e.shiftKey;
    stage.classList.add('moving');
    drag(e, (px, py) => {
      if (stretch) { zoom(Math.exp((x - px) / 160), Math.exp((py - y) / 160), x, y, from); return; }
      const dx = (x - px) / from.sx, dy = (py - y) / from.sy;
      view = { x0: f.x0 + dx, x1: f.x1 + dx, y0: f.y0 + dy, y1: f.y1 + dy };
      draw();
    });
  });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const box = stage.getBoundingClientRect(), k = Math.exp(Math.max(-60, Math.min(60, e.deltaMode ? e.deltaY * 20 : e.deltaY)) * 0.003);
    zoom(k, k, e.clientX - box.left, e.clientY - box.top);
  }, { passive: false });
  // The mouse is held by the picture, so what is below it is found by its place.
  stage.addEventListener('dblclick', (e) => {
    const box = stage.getBoundingClientRect(), s = scales(), x = e.clientX - box.left, y = e.clientY - box.top, near = points().some((p) => Math.hypot(s.x(p.location) - x, s.y(middle(p.value)) - y) < 13);
    if (!near) add(rounded(s.X(x), 1 / s.sx));
  });
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); selected = Math.max(0, Math.min(points().length - 1, selected + (e.key === 'ArrowLeft' ? -1 : 1))); draw(); rows(); }
  });

  function rows() {
    const list = points(), active = document.activeElement as HTMLElement | null;
    const cells = [...table.querySelectorAll<HTMLInputElement>('input')];
    // While something is typed or dragged, the fields stay, and the others follow.
    if (cells.length && table.dataset.shape === shapeOf(list)) {
      for (const c of cells) if (c !== active) { c.value = number(num(list[Number(c.dataset.point)][c.dataset.key as 'location'] as Val) ?? 0); c.classList.remove('invalid'); }
      table.querySelectorAll('.curve-row').forEach((r, i) => r.classList.toggle('selected', i === selected));
      return;
    }
    table.dataset.shape = shapeOf(list);
    const field = (i: number, key: 'location' | 'value' | 'derivative') => {
      const input = h('input', { type: 'text', inputMode: 'decimal', 'data-point': i, 'data-key': key, 'aria-label': tr('density.' + key), value: number(num(list[i][key]) ?? 0) });
      input.addEventListener('focus', () => { if (selected !== i) { selected = i; draw(); rows(); } });
      input.addEventListener('input', () => {
        const v = input.value.trim() === '' ? NaN : Number(input.value), ok = Number.isFinite(v);
        input.classList.toggle('invalid', !ok);
        if (!ok) return;
        const all = points();
        all[i][key] = v;
        reach(all[i]);
        write(all, false, `${key} ${i}`, key === 'derivative');
      });
      // The points are in the order of their locations.
      if (key === 'location') input.addEventListener('change', () => { const all = points(), now = all[i]; if (!now || all.every((p, n) => !n || all[n - 1].location <= p.location)) return; all.sort((a, b) => a.location - b.location); selected = all.indexOf(now); delete table.dataset.shape; write(all, true); });
      return input;
    };
    table.replaceChildren(
      h('div', { class: 'curve-head' }, h('span', {}, tr('density.location')), h('span', {}, tr('density.value')), h('span', {}, tr('density.derivative')), h('span')),
      ...list.map((p, i) => h('div', { class: `curve-row field-of${i === selected ? ' selected' : ''}` }, field(i, 'location'),
        isObj(p.value) ? h('button', { type: 'button', class: 'secondary', onclick: () => host.enter(['points', i, 'value']) }, tr('density.subcurve'), ` (${pointsOf(p.value).length})`) : field(i, 'value'),
        field(i, 'derivative'),
        h('span', { class: 'row-tools' },
          isObj(p.value)
            ? h('button', { type: 'button', class: 'secondary small', title: tr('density.toNumberTip'), onclick: () => { const all = points(); all[i].value = Number(middle(all[i].value).toFixed(4)); write(all, true); } }, tr('density.toNumber'))
            : h('button', { type: 'button', class: 'secondary small', title: tr('density.toCurveTip'), onclick: () => { const all = points(), v = num(all[i].value) ?? 0, own = host.get(); all[i].value = { coordinate: (isObj(own) ? own.coordinate : undefined) ?? 0, points: [{ location: -1, value: v, derivative: 0 }, { location: 1, value: v, derivative: 0 }] }; write(all, true); host.enter(['points', i, 'value']); } }, tr('density.toCurve')),
          h('button', { type: 'button', class: 'icon danger', title: tr('density.removePoint'), 'aria-label': tr('density.removePoint'), disabled: list.length < 2, onclick: () => remove(i) }, '✕')))),
      h('button', { type: 'button', class: 'secondary', onclick: () => {
        const all = points();
        // Where there is most room, or beyond the last one.
        let at = all.length ? all.at(-1)!.location + 0.5 : 0, room = 0;
        for (let i = 1; i < all.length; i++) if (all[i].location - all[i - 1].location > room) { room = all[i].location - all[i - 1].location; at = Number(((all[i].location + all[i - 1].location) / 2).toFixed(4)); }
        add(at);
      } }, '+ ' + tr('density.addPoint')));
  }
  const shapeOf = (list: Point[]) => list.map((p) => (isObj(p.value) ? 'c' + pointsOf(p.value).length : 'n')).join();
  function refresh() {
    // The texts come after the page.
    tip.textContent = tr('density.curveTip');
    stage.setAttribute('aria-label', tr('density.curve'));
    [tr('noise.closer'), tr('noise.further'), tr('density.wholeCurve')].forEach((t, i) => { buttons[i].title = t; buttons[i].setAttribute('aria-label', t); });
    if (shown !== host.key()) { shown = host.key(); view = undefined; selected = 0; }
    showTools();
    if (stage.clientWidth) draw();
    rows();
  }
  new ResizeObserver(() => { if (stage.clientWidth) draw(); }).observe(stage);
  return { el, refresh };
}
