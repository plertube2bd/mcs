/** The page of NoisER: the values of a noise at the left, and at the right what it looks like in a world. */
import { stepper } from '../../item/webview/keys.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { tr } from '../../item/core/i18n.ts';
import type { Issue } from '../../item/core/engine.ts';
import { items, num } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import NOISES from '../../../data/world/noises.json';
import { presetPicker } from '../webview/presetPick.ts';
import type { Presets } from '../presets.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { slider } from '../webview/slider.ts';
import type { WorldSpec } from '../chunks/build.ts';
import { strideOf } from '../chunks/camera.ts';
import { SKIES } from '../chunks/sky.ts';
import { Chunks } from '../chunks/view.ts';
import { Sheets, type Told } from '../tiles/sheet.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { coordinate as placeField } from '../webview/coordinate.ts';
import { Glide } from '../webview/glide.ts';
import { paces, walk } from '../webview/walk.ts';
import { worldPage, type Shell } from '../webview/shell.ts';
import { convert, formFor, formOf, lengths, passes, read, sample, sampler, shareOf, write, type Noise, type Threshold } from './core.ts';
import { color, drawWave, farthest, HIGH, marked, octaveList, reach, spread, type Drawn, type Mode, type Palette, type Place } from './views.ts';

const presets = NOISES as unknown as Presets;
/** What of the picture stays for the next noise. */
function keep(key: string, value?: string): string | null {
  try { if (value !== undefined) localStorage.setItem('noise.' + key, value); return localStorage.getItem('noise.' + key); } catch { return null; }
}
let mode = (['map', 'wave', 'octaves', 'relief', 'spread'].includes(keep('mode') ?? '') ? keep('mode') : 'map') as Mode;
let palette: Palette = keep('palette') === 'terrain' ? 'terrain' : 'gray';
let seed = keep('seed') ?? '0';
/** The middle of what is seen, and how much is seen: the landscape has its own. */
let place: Omit<Place, 'size'> = { x: 0, y: 0, z: 0 };
const size: { flat?: number; relief: number } = { relief: 1024 };
/** Octaves that the pictures leave out, by their places. The file does not know of them. */
let hidden = new Set<number>();
/** What the pictures bring out, while it is on. */
const limit: Threshold & { on: boolean } = { on: false, above: true, value: 0.3 };
const turn: Turn = { yaw: 0.62, pitch: 0.94 };

let page: Shell;
const picker = presetPicker({ files: () => presets, version: () => page.version, json: () => page.draft, choose(json) { hidden.clear(); page.change(json); fit(read(page.draft, page.version), 'flat'); view(page); } });
const left = h('section', { class: 'noise-values' }), right = h('section', { class: 'noise-view' });

// ---- values ----------------------------------------------------------------------------------------------

/** Between the values and the picture. */
const between = divider((part) => { const now = part === null ? '' : `${(part * 100).toFixed(2)}%`; keep('share', now); left.parentElement!.style.setProperty('--left', now || '380px'); });
function draw(shell: Shell, body: HTMLElement) {
  const noise = read(shell.draft, shell.version), scroll = left.scrollTop;
  if (!size.flat) fit(noise);
  hidden = new Set([...hidden].filter((i) => i < noise.amplitudes.length));
  page = shell;
  picker.show();
  left.replaceChildren(...values(shell, noise));
  if (!right.childElementCount) buildView(shell);
  body.className = 'noise';
  between.title = tr('world.divider');
  body.style.setProperty('--left', keep('share') || '380px');
  if (left.parentElement !== body) body.replaceChildren(picker.el, left, between, right);
  left.scrollTop = scroll;
  view(shell);
}

function values(shell: Shell, noise: Noise): HTMLElement[] {
  // The values as they are when something is clicked: `noise` is what was drawn, and sliders change it without drawing.
  const now = () => read(shell.draft, shell.version);
  const put = (change: Partial<Noise>, redraw: boolean, hold?: string) => shell.change(write(shell.draft, { ...now(), ...change }), redraw, hold);
  /** The eye beside an octave, and what shows it alone. */
  const eyes = (i: number): HTMLElement[] => {
    const again = () => draw(shell, left.parentElement!), all = noise.amplitudes.map((_, n) => n), off = hidden.has(i), alone = !off && all.length > 1 && hidden.size === all.length - 1;
    const button = (title: string, on: boolean, onclick: () => void, ...content: (Node | string)[]) => { const b = h('button', { type: 'button', class: 'icon', title, 'aria-label': title, 'aria-pressed': String(on), onclick }); b.append(...content); return b; };
    return [
      button(alone ? tr('noise.showAll') : tr('noise.solo'), alone, () => { hidden = new Set(alone ? [] : all.filter((n) => n !== i)); again(); }, 'S'),
      button(off ? tr('noise.show') : tr('noise.hide'), off, () => { if (off) hidden.delete(i); else hidden.add(i); again(); }, icon(off ? 'eye-off' : 'eye')),
    ];
  };
  const isNew = noise.form === 'new', list = isNew ? 'amplitude_modifiers' : 'amplitudes';
  const amplitude = (i: number, v: number) => put({ amplitudes: now().amplitudes.map((x, n) => (n === i ? v : x)) }, false, 'amplitude ' + i);
  const wanted = formFor(shell.version), other = formOf(shell.draft) !== undefined && noise.form !== wanted;
  const pick = h('select', { onchange: () => put({ normalize: pick.value as Noise['normalize'] }, true) }, h('option', { value: 'on' }, tr('noise.normalize.on')), h('option', { value: 'off' }, tr('noise.normalize.off')), h('option', { value: 'legacy' }, tr('noise.normalize.legacy')));
  pick.value = noise.normalize;
  const shape = (label: string, of: (i: number) => number) => h('button', { type: 'button', class: 'secondary', onclick: () => put({ amplitudes: Array.from({ length: label === tr('noise.shape.single') ? 1 : Math.max(now().amplitudes.length, 2) }, (_, i) => of(i)) }, true) }, label);
  return [
    ...(other ? [h('div', { class: 'convert' }, h('p', {}, wanted === 'new' ? tr('noise.oldForm', shell.version) : tr('noise.newForm', shell.version)), h('button', { type: 'button', class: 'primary', onclick: () => shell.change(write({}, convert(now(), wanted))) }, tr('noise.convert')))] : []),
    h('h2', {}, tr('noise.parameters')),
    slider(tr('noise.first'), noise.first, [-16, 4, 1], [isNew ? 'base_octave' : 'firstOctave'], (v) => put({ first: v }, false, 'first')),
    ...(isNew ? [slider(tr('noise.base'), noise.base, [0, 2, 0.01], ['base_amplitude'], (v) => put({ base: v }, false, 'base')),
      h('label', { class: 'line field-of', title: tr('noise.normalizeTip') }, h('span', { class: 'grow' }, tr('noise.normalize')), pick)] : []),
    h('hr'),
    h('div', { class: 'section-head' }, h('h2', { class: 'grow' }, tr('noise.amplitudes')), h('button', { type: 'button', class: 'secondary', onclick: () => put({ amplitudes: [...now().amplitudes, 1] }, true) }, '+ ' + tr('noise.add'))),
    h('div', { class: 'amplitudes', 'data-field': JSON.stringify([list]) }, ...noise.amplitudes.map((a, i) => slider(tr('noise.octave', noise.first + i), a, [0, 2, 0.01], [list, i], (v) => amplitude(i, v),
      h('button', { type: 'button', class: 'icon danger', title: tr('noise.remove'), 'aria-label': tr('noise.remove'), disabled: isNew && noise.amplitudes.length === 1, onclick: () => { hidden = new Set([...hidden].filter((n) => n !== i).map((n) => (n > i ? n - 1 : n))); put({ amplitudes: now().amplitudes.filter((_, n) => n !== i) }, true); } }, '✕'), eyes(i)))
      .map((el, i) => { el.classList.toggle('off', hidden.has(i)); return el; }),
      noise.amplitudes.length ? undefined : h('p', { class: 'hint' }, tr('noise.none'))),
    h('hr'),
    h('h2', {}, tr('noise.shapes')),
    h('div', { class: 'shapes' }, shape(tr('noise.shape.single'), () => 1), shape(tr('noise.shape.equal'), () => 1), shape(tr('noise.shape.fractal'), (i) => 0.5 ** i)),
  ];
}

// ---- the picture ------------------------------------------------------------------------------------------

/** Enough to see the longest waves four times, from the middle of the world on. */
function fit(noise: Noise, which: 'flat' | 'relief' = 'flat') {
  size[which] = Math.max(16, 4 * lengths(noise)[0]);
  place = { ...place, x: 0, z: 0 };
}
/** What is seen now: not so much that all waves would be too small to be seen. */
function seen(): Place {
  const relief = mode === 'relief', most = Math.max(16, lengths(read(current.draft, current.version))[0] * (relief ? 16 : 64));
  return { ...place, size: Math.min(relief ? size.relief : size.flat ?? 1024, most) };
}
const canvas = h('canvas', { class: 'noise-canvas', tabIndex: 0 });
const land = h('canvas', { class: 'noise-canvas relief', tabIndex: 0, hidden: true });
const waves = h('div', { class: 'octave-box' });
const modes = h('div', { class: 'noise-modes', role: 'tablist' });
const legend = h('div', { class: 'legend' });
const spot = h('span', { class: 'hint' });
const tools = h('div', { class: 'noise-tools' });
const limits = h('div', { class: 'noise-tools' });
const share = h('span', { class: 'hint' });
/** Where the mouse is, while a threshold is shown. */
const cross = h('div', { class: 'cross', hidden: true }, h('i'), h('i'));
let current: Shell;

function buildView(shell: Shell) {
  current = shell;
  // The settings may be changed while the window is away.
  shell.send({ type: 'settings' });
  window.addEventListener('focus', () => shell.send({ type: 'settings' }));
  right.append(modes, h('div', { class: 'noise-stage' }, canvas, land, cross, waves), legend, limits, tools);
  left.addEventListener('pointerdown', (e) => {
    const bar = e.target instanceof HTMLInputElement && e.target.type === 'range' ? e.target.closest('.slider')?.querySelector<HTMLElement>('input.number') : undefined, path = bar && JSON.parse(bar.dataset.path!);
    if (path && typeof path[1] === 'number') { held = path; soon(); }
  });
  for (const name of ['pointerup', 'pointercancel']) document.addEventListener(name, () => { if (held) { held = undefined; soon(); } });
  for (const c of [canvas, land]) new ResizeObserver(() => soon()).observe(c);
  // Dragging goes over the world, or looks around in the landscape; the wheel shows more or less of it, or changes how fast one goes there.
  // Along the picture, or over the landscape in 3D.
  walk(() => mode === 'relief', (right, ahead, up, whole) => {
    if (mode === 'octaves' || mode === 'spread') return;
    if (mode === 'relief') {
      // Space and Shift go up and down over the landscape: which height of the noise it shows is for the field alone.
      const step = seen().size / WIDE, [x, z] = strideOf(turn, right * WIDE, ahead * WIDE);
      place = { ...place, x: place.x + whole(x * step, 0), z: place.z + whole(z * step, 2) };
      aloft = Math.max(-HIGH * WIDE, Math.min(4 * WIDE, aloft + up * WIDE));
    } else { const { size } = seen(); place = { ...place, x: place.x + whole(right * size, 0), z: place.z + (mode === 'map' ? whole(-ahead * size, 2) : 0) }; }
    showTools();
    soon();
  }, () => WIDE);
  let from: { x: number; y: number; place: Place; turn: Turn } | undefined;
  for (const el of [canvas, land]) {
  // No scrolling of the browser with the wheel held down.
  el.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  el.onpointerdown = (e) => { if (e.button === 1 && mode === 'relief') return; el.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, place: seen(), turn: { ...turn } }; };
  el.onpointermove = (e) => {
    const box = el.getBoundingClientRect();
    if (!from) { point(e.clientX - box.left, e.clientY - box.top, box); return; }
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (mode === 'relief') Object.assign(turn, turned(from.turn, dx, dy, -1.5, 1.5)); else {
      place = { ...place, x: Math.round(from.place.x - (dx / (mode === 'map' ? box.height : box.width)) * from.place.size), z: mode === 'map' ? Math.round(from.place.z - (dy / box.height) * from.place.size) : from.place.z };
      showTools();
    }
    soon();
  };
  el.onpointerup = el.onpointercancel = () => { from = undefined; };
  el.onpointerleave = () => { spot.textContent = ''; cross.hidden = true; };
  if (el === land) { speedWheel(el); continue; }
  const step = stepper();
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const by = step(e);
    if (!by) return;
    const box = el.getBoundingClientRect();
    zoom(2 ** by, ((e.clientX - box.left) / box.width - 0.5) * (mode === 'map' ? box.width / box.height : 1), mode === 'map' ? (e.clientY - box.top) / box.height - 0.5 : 0);
  }, { passive: false });
  }
}
/** Shows more or less, around a part of the picture, in parts of its size: 0 is its middle. */
function zoom(by: number, u = 0, v = 0) {
  const p = seen(), next = Math.max(8, Math.min(2 ** 25, p.size * by));
  size[mode === 'relief' ? 'relief' : 'flat'] = next;
  const now = seen().size;
  place = { ...place, x: Math.round(p.x + u * (p.size - now)), z: Math.round(p.z + v * (p.size - now)) };
  showTools();
  soon();
}
// ---- the landscape ------------------------------------------------------------------------------------------

/** The value that is as high as the waveform goes, the one it is on its way to, and when it went on last. */
let tall = 0, reached = 1, went = 0;
/** The amplitude whose slider is held, by its path. */
let held: (string | number)[] | undefined;
/** The value at the end of a slider, or the value itself without one. */
function endOf(path: (string | number)[], value: number): number {
  const bar = left.querySelector(`input.number[data-path="${CSS.escape(JSON.stringify(path))}"]`)?.closest('.slider')?.querySelector<HTMLInputElement>('input[type=range]');
  return bar ? Math.max(Math.abs(value), Math.abs(Number(bar.min)), Math.abs(Number(bar.max))) : Math.abs(value);
}
let known = { key: '', most: 0 };
/**
 * How high the pictures go: enough for the noise with the base amplitude, and the one whose slider is held, at the ends
 * of their sliders. So it stays as it is while one is dragged, and more is always drawn higher. `line`: the places of
 * the waveform, which has to fit; a few hills of the landscape may be higher. `seen`: how far its values go from 0 now.
 */
function ceiling(noise: Noise, line?: Place, seen = 0): number {
  const base = endOf(['base_amplitude'], noise.base), amplitudes = noise.amplitudes.map((a, i) => (held?.[1] === i ? endOf(held, a) : a)), key = JSON.stringify([base, amplitudes, noise.normalize, [...hidden], line && [line, noise.first, seed]]);
  if (key !== known.key) {
    const full = { ...noise, base, amplitudes };
    // Of the same places for every landscape: only the amplitudes make a difference.
    if (line) { const at = sampler(full, current!.id, seed, line.size / 600, hidden); known = { key, most: farthest(Float64Array.from({ length: 600 }, (_, i) => at(line.x + (i / 599 - 0.5) * line.size, line.y, line.z))) }; }
    else { const all = sample(sampler({ ...full, first: -8 }, 'minecraft:scale', '0', 0, hidden), 256, 6000).map(Math.abs).sort(); known = { key, most: all[Math.floor(all.length * 0.995)] }; }
  }
  const most = Math.max(known.most, noise.base ? (seen * base) / Math.abs(noise.base) : 0), p = 10 ** Math.floor(Math.log10(Math.max(1, most)));
  return [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= most) ?? most;
}
/** Goes to another scale a bit at a time: at once, all hills would jump. Says whether it is still on its way. */
function settle(scale: number, moving: boolean): boolean {
  reached = scale;
  const now = performance.now(), time = Math.min(50, now - went);
  went = now;
  if (!tall || !moving) { tall = reached; return false; }
  tall *= (reached / tall) ** (1 - Math.exp(-time / 70));
  if (Math.abs(Math.log(reached / tall)) < 0.01) tall = reached;
  return tall !== reached;
}
const sheets = new Sheets(), sheet = sheets.sheet(canvas, (t) => { canvas.dataset.step = String(t.step); canvas.dataset.left = String(t.all - t.have); showTold(t); });
const marking = () => (limit.on ? { above: limit.above, value: limit.value } : undefined);
function showTold(t: Told) {
  const mark = marking();
  showLegend(t.most);
  share.textContent = mark ? tr('noise.passes', (t.share((v) => passes(mark, v)) * 100).toFixed(1)) : '';
}
/** What a noise is, for those who make its pictures. */
const specOf = (noise: Noise, p: Place, step = 1, tall = 1): WorldSpec => ({ form: formFor(current.version), version: current.version, seed, functions: {}, noises: {}, noise: { noise, id: current.id, hidden: [...hidden], y: p.y, step, tall, high: HIGH * WIDE, palette, mark: marking() } });
/** The landscape is so many steps wide, is seen so nearly, and goes on for so many chunks. */
const WIDE = 256, FAR = 16;
/** How high one is over the middle of the landscape, in its steps. */
let aloft = 90;
const chunks = new Chunks(land, () => { drawLand(); });
const glide = new Glide();
let drawing = false;
function drawLand() {
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(() => {
    drawing = false;
    if (mode !== 'relief' || !land.clientWidth) return;
    const p = seen(), step = p.size / WIDE;
    const { at: [x, z], going } = glide.step([p.x / step, p.z / step], String(p.size), WIDE);
    chunks.draw({ x, y: aloft, z }, turn, { distance: FAR, sky: SKIES.day });
    const { have, all } = chunks.state();
    land.dataset.left = String(all - have);
    if (going) drawLand();
  });
}
let shares = { key: '', is: 0 };
function landscape(noise: Noise) {
  const p = seen(), step = p.size / WIDE, tall = ceiling(noise), id = JSON.stringify([noise, current.id, seed, [...hidden], p.y, step, tall, palette, marking()]), mark = marking();
  chunks.world(id, () => specOf(noise, p, step, tall));
  drawLand();
  showLegend(tall);
  if (mark && shares.key !== id) shares = { key: id, is: shareOf(sample(sampler(noise, current.id, seed, step, hidden), lengths(noise)[0], 6000), mark) };
  share.textContent = mark ? tr('noise.passes', (shares.is * 100).toFixed(1)) : '';
}
let waiting = false;
function soon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; paint(true); });
}

function view(shell: Shell) {
  current = shell;
  const names: Record<Mode, string> = { map: tr('noise.view.map'), wave: tr('noise.view.wave'), octaves: tr('noise.view.octaves'), relief: tr('noise.view.relief'), spread: tr('noise.view.spread') };
  modes.replaceChildren(...(Object.keys(names) as Mode[]).map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === mode), onclick: () => { mode = m; keep('mode', m); view(shell); } }, names[m])),
    ...(hidden.size ? [h('span', { class: 'grow' }), h('span', { class: 'hint' }, tr('noise.someHidden')), h('button', { type: 'button', class: 'secondary small', onclick: () => { hidden.clear(); draw(shell, left.parentElement!); } }, tr('noise.showAll'))] : []));
  const flat = mode === 'octaves' || mode === 'spread';
  canvas.hidden = flat || mode === 'relief';
  land.hidden = mode !== 'relief';
  land.setAttribute('aria-label', names.relief);
  cross.hidden = true;
  canvas.className = 'noise-canvas ' + mode;
  canvas.setAttribute('aria-label', names[mode]);
  waves.hidden = !flat;
  tools.hidden = legend.hidden = flat;
  limits.hidden = mode === 'octaves';
  showLimits();
  showTools();
  paint();
}
/** `moving`: after something was moved, not for a picture of another kind. */
function paint(moving = false) {
  if (!current) return;
  spot.textContent = '';
  if (mode !== 'map') sheet.rest();
  if (mode !== 'relief') chunks.rest();
  const noise = read(current.draft, current.version), mark = marking();
  if (mode === 'octaves') { waves.replaceChildren(octaveList(noise, hidden)); return; }
  if (mode === 'spread') {
    const values = sample(sampler(noise, current.id, seed, 0, hidden), lengths(noise)[0], moving ? 10_000 : 40_000);
    waves.replaceChildren(spread(values, mark));
    share.textContent = mark ? tr('noise.passes', (shareOf(values, mark) * 100).toFixed(1)) : '';
    return;
  }
  const p = seen();
  if (mode === 'relief') { if (chunks.possible()) landscape(noise); else share.textContent = tr('density.no3d'); return; }
  if (!canvas.clientWidth) return;
  if (mode === 'map') {
    sheets.world(JSON.stringify([noise, current.id, seed, [...hidden]]), () => specOf(noise, p));
    sheet.draw({ cut: { plane: 'xz', ...p }, of: 'values', axes: false, style: JSON.stringify([palette, mark]), most: (far) => reach([far]), color: (v, most) => (mark ? marked(v, most, mark) : color(v / most, palette)) });
    return;
  }
  let again = false;
  const told = (d: Drawn) => { showLegend(d.most); share.textContent = d.share === undefined ? '' : tr('noise.passes', (d.share * 100).toFixed(1)); };
  told(drawWave(canvas, sampler(noise, current.id, seed, p.size / canvas.clientWidth, hidden), p, mark, (most) => { again = settle(ceiling(noise, p, most), moving); return tall; }));
  if (again) soon();
}
function showLegend(most: number) {
  const steps = 24, bar = h('div', { class: 'legend-bar' }, ...Array.from({ length: steps }, (_, i) => { const s = h('i'); s.style.background = `rgb(${color((i / (steps - 1)) * 2 - 1, palette).map(Math.round).join(',')})`; return s; }));
  legend.replaceChildren(...(mode === 'wave' || limit.on ? [] : [bar]), h('div', { class: 'legend-text' }, mode === 'wave' ? undefined : h('span', {}, `${tr('noise.low')} (${-most})`), spot, mode === 'wave' ? undefined : h('span', {}, `${tr('noise.high')} (${most})`)));
}
/** The place and the value under the mouse. */
function point(px: number, py: number, box: DOMRect) {
  if (mode === 'relief') return;
  cross.hidden = mode !== 'map' || !limit.on;
  cross.style.setProperty('--x', `${px}px`);
  cross.style.setProperty('--y', `${py}px`);
  const p = seen(), u = Math.max(0, Math.min(0.9999, px / box.width));
  const at = mode === 'map' ? sheet.at(px, py) : undefined, x = at?.x ?? Math.round(p.x + (u - 0.5) * p.size), z = at?.z ?? p.z;
  spot.textContent = `X ${x}  Z ${z}  ·  ${sampler(read(current.draft, current.version), current.id, seed, 0, hidden)(x, p.y, z).toFixed(4)}`;
}
/** The threshold: whether it is on, which side of it is brought out, and where it is. */
function showLimits() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.type !== 'checkbox' && limits.contains(active)) return;
  const on = h('input', { type: 'checkbox', checked: limit.on, onchange: () => { limit.on = on.checked; showLimits(); paint(); } });
  const which = h('select', { 'aria-label': tr('noise.threshold'), onchange: () => { limit.above = which.value === 'above'; soon(); } }, h('option', { value: 'above' }, tr('noise.above')), h('option', { value: 'below' }, tr('noise.below')));
  which.value = limit.above ? 'above' : 'below';
  const field = h('input', { type: 'text', inputMode: 'decimal', value: String(limit.value), 'aria-label': tr('noise.threshold') }), bar = h('input', { type: 'range', min: '-1', max: '1', step: '0.01', 'aria-label': tr('noise.threshold') });
  bar.value = String(limit.value);
  field.oninput = () => { const v = Number(field.value), ok = !!field.value.trim() && Number.isFinite(v); field.classList.toggle('bad', !ok); if (ok) { limit.value = v; bar.value = String(v); soon(); } };
  bar.oninput = () => { limit.value = Number(bar.value); field.value = bar.value; soon(); };
  limits.replaceChildren(h('label', { class: 'round-check', title: tr('noise.thresholdTip') }, on, tr('noise.threshold')), ...(limit.on ? [h('span', { class: 'field-of' }, field), h('span', { class: 'field-of' }, which), bar, share] : []));
}
function showTools() {
  const p = seen(), active = document.activeElement;
  // A field that is typed into stays as it is.
  if (active instanceof HTMLInputElement && tools.contains(active)) return;
  const coordinate = (key: 'x' | 'y' | 'z') => placeField(key, tr('noise.middle'), p[key], () => p.size, (v) => { place = { ...place, [key]: v }; soon(); });
  const seedField = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = seedField.value; keep('seed', seed); soon(); } });
  const pick = h('select', { onchange: () => { palette = pick.value as Palette; keep('palette', palette); paint(); } }, h('option', { value: 'gray' }, tr('noise.palette.gray')), h('option', { value: 'terrain' }, tr('noise.palette.terrain')));
  pick.value = palette;
  tools.replaceChildren(
    h('span', { class: 'size' }, h('button', { type: 'button', class: 'tool', title: tr('noise.closer'), 'aria-label': tr('noise.closer'), onclick: () => zoom(0.5) }, '+'), tr('world.blocks', p.size.toLocaleString('en-US')),
      h('button', { type: 'button', class: 'tool', title: tr('noise.further'), 'aria-label': tr('noise.further'), onclick: () => zoom(2) }, '−')),
    h('button', { type: 'button', class: 'secondary', title: tr('noise.fitTip'), onclick: () => { fit(read(current.draft, current.version), mode === 'relief' ? 'relief' : 'flat'); if (mode === 'relief') { aloft = 90; Object.assign(turn, { pitch: 0.5 }); } showTools(); paint(); } }, tr('noise.fit')),
    coordinate('x'), coordinate('y'), coordinate('z'), ...(mode === 'relief' ? [speedField()] : []),
    h('label', { class: 'field-of', title: tr('noise.seedTip') }, tr('noise.seed'), seedField),
    ...(mode === 'wave' ? [] : [h('label', { class: 'field-of' }, tr('noise.colors'), pick)]));
}

worldPage({
  resource: 'worldgen/noise',
  start: (shell) => write({}, { form: formFor(shell.version), first: -8, amplitudes: [1], base: 1, normalize: formFor(shell.version) === 'new' ? 'on' : 'legacy' }),
  draw,
  follow(shell) {
    page = shell;
    picker.show();
    const { first } = read(shell.draft, shell.version);
    left.querySelectorAll<HTMLElement>('.amplitudes .slider-head > .grow').forEach((el, i) => { el.textContent = tr('noise.octave', first + i); });
    current = shell;
    soon();
  },
  receive(m) { if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); } },
  problems({ draft }) {
    const given = draft.amplitude_modifiers === undefined ? undefined : items(draft.amplitude_modifiers), count = num(draft.octave_count) ?? 1;
    return given?.length && given.length !== count ? [{ path: ['amplitude_modifiers'], severity: 'error', code: 'count', message: tr('noise.countDiffers', count, given.length) } satisfies Issue] : [];
  },
});
