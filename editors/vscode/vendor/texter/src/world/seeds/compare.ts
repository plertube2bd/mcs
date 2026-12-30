/** The world of a seed in 3D as one sees it from within, and beside a screenshot of the game or over it when there is one. */
import { tr } from '../../item/core/i18n.ts';
import type { Obj } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { groundIn } from '../biome/world.ts';
import { gapOf } from '../chunks/places.ts';
import { NEAR_BY } from '../chunks/thrift.ts';
import { Chunks } from '../chunks/view.ts';
import type { Works } from './works.ts';
import type { Skins } from '../chunks/skins.ts';
import { coordinate } from '../webview/coordinate.ts';
import { icon } from '../webview/icons.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { sightOf, strideOf } from '../chunks/camera.ts';
import { short } from '../../item/core/data.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { gameOf, placeIn, turnOf } from './place.ts';
import type { Scene } from './world.ts';
import type { Exact } from './exact.ts';
import type { Sky } from '../chunks/sky.ts';

export interface CompareHost {
  /** What stands in the world. */ works?: Works;  /** The textures of the game. */ skins?: Skins;
  scene(): Scene | undefined; id(): string;
  /** Where one begins. */
  start(): { x: number; z: number };
  /** Another dimension, as the command that was pasted says. */
  dimension(id: string): boolean;
  /** The chunks of the game itself, and the sky over them where nothing else is known of a dimension. */ exact?: Exact; sky?(): Sky | undefined;
  /** Asks for what is on the clipboard, which comes by `put`. */ clipboard?(): void;
  keep(name: string, value?: string): string | null;
}
/** How high the eyes are. */
export const STRIDE = 16;
const EYES = 1.62, RAD = Math.PI / 180;
type Way = 'beside' | 'over' | 'split';
export function compareView(host: CompareHost) {
  const labels = h('div', { class: 'stand-names' }), canvas = h('canvas', { tabIndex: 0, 'aria-label': '3D' }), shot = h('div', { class: 'shot', hidden: true }), image = h('img', { alt: '' }), edge = h('div', { class: 'edge', hidden: true }), names = [h('span', { class: 'name' }), h('span', { class: 'name' })], stage = h('div', { class: 'compare-stage' }, canvas, shot, edge, labels, ...names, ...(host.exact ? [host.exact.cover, host.exact.told] : [])), tools = h('div', { class: 'noise-tools' }), more = h('div', { class: 'noise-tools' }), about = h('small', { class: 'hint' }), el = h('div', { class: 'seed-compare', hidden: true }, stage, tools, more, about), chunks = new Chunks(canvas, () => draw(), host.skins), file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  shot.append(image);
  if (host.works) for (const k of ['structures', 'features'] as const) host.works.show[k] = host.keep('space.' + k) !== 'off';
  el.append(file);
  const at = { x: 0, y: 80, z: 0 }, turn: Turn = turnOf(0, 10);
  /** `own`: one went there oneself, or has pasted it: with another seed one stays, to compare them. */
  let placed = false, own = false, fov = Number(host.keep('fov')) || 70, distance = 12, way = (host.keep('way') as Way) || 'beside', part = 0.5, pasted = '', ratio = 0, on = false, drawing = false, first = '';
  /** The highest ground of the place where one is, or that of a cave in a world with a roof. */
  const floor = () => {
    const s = host.scene();
    if (!s) return;
    try {
      const g = groundIn(s.spec), here = () => (s.roofed ? g.floorOf(Math.floor(at.x), Math.floor(at.z), at.y + 8) : g.surfaceOf(Math.floor(at.x), Math.floor(at.z))).y;
      let y = here();
      // Where there is nothing at all one goes to the land that is nearest.
      for (let n = 1; y < s.shape.bottom && n < 200; n++) { const a = n * 2.4, far = 12 * Math.sqrt(n) * 4, x = at.x, z = at.z; at.x = Math.floor(x + Math.cos(a) * far) + 0.5; at.z = Math.floor(z + Math.sin(a) * far) + 0.5; y = here(); if (y < s.shape.bottom) { at.x = x; at.z = z; } }
      at.y = Math.max(y, s.shape.sea > -1e8 ? s.shape.sea - 1 : -1e9, s.shape.bottom) + 1;
    } catch { /* it stays where it is */ }
  };
  /** Where one begins: some way above the ground, or in the middle of a cave. */
  const begin = () => {
    const s = host.scene(), p = host.start();
    at.x = p.x + 0.5; at.z = p.z + 0.5;
    if (s?.roofed) { const place = { x: Math.floor(at.x), z: Math.floor(at.z) }; try { at.y = gapOf(groundIn(s.spec, 4).solid, place, { low: s.shape.bottom, high: s.shape.top }); at.x = place.x + 0.5; at.z = place.z + 0.5; } catch { at.y = 70; } turn.pitch = 5 * RAD; } else { floor(); at.y += 24; turn.pitch = 22 * RAD; }
  };
  function layout() {
    const W = stage.clientWidth, H = stage.clientHeight, has = ratio > 0, side = has && way === 'beside';
    if (!W || !H) return;
    // The picture of the game and this one have the same shape, or nothing would be at the same place in both.
    const room = side ? (W - 6) / 2 : W, a = has ? ratio : room / H, w = Math.min(room, H * a), t = w / a, top = (H - t) / 2, x = side ? W / 2 + 3 + (room - w) / 2 : (W - w) / 2, put = (e: HTMLElement, l: number, y: number, wide: number, tall: number) => Object.assign(e.style, { left: `${l}px`, top: `${y}px`, width: `${wide}px`, height: `${tall}px` });
    put(canvas, x, top, w, t);
    const gx = side ? (room - w) / 2 : x;
    shot.hidden = !has; edge.hidden = !has || way !== 'split';
    put(shot, gx, top, !side && way === 'split' ? w * part : w, t);
    put(image, 0, 0, w, t);
    shot.style.opacity = way === 'over' ? String(part) : '1';
    Object.assign(edge.style, { left: `${x + w * part - 1}px`, top: `${top}px`, height: `${t}px` });
    names[0].textContent = tr('seed.game'); names[1].textContent = tr('seed.render');
    names[0].hidden = names[1].hidden = !has;
    Object.assign(names[0].style, { left: `${gx + 8}px`, top: `${top + 8}px` });
    Object.assign(names[1].style, { left: side ? `${x + 8}px` : '', right: side ? '' : `${W - x - w + 8}px`, top: `${top + 8}px` });
    draw();
  }
  function draw() {
    if (drawing || !on) return;
    drawing = true;
    requestAnimationFrame(() => {
      drawing = false;
      if (!on) return;
      const s = host.scene(), exact = host.exact, camera = { x: at.x, y: at.y + EYES, z: at.z };
      chunks.real = exact?.layer;
      chunks.alone = !!exact?.sole;
      chunks.light = !!exact?.light;
      if (!s) {
        // Only the game knows how it is made.
        chunks.alone = true;
        exact?.update(camera, distance);
        chunks.below = true;
        chunks.draw(camera, turn, { distance, lens: 1 / Math.tan((fov * RAD) / 2), sky: ((sky: Sky) => exact?.sky(sky) ?? sky)(host.sky?.() ?? { over: [0.44, 0.62, 0.98], mist: [0.74, 0.84, 0.98] }) });
        labels.replaceChildren();
        return;
      }
      // Below the ground its caves are there too, which takes longer.
      const whole = s.roofed || at.y < Math.min(45, s.shape.sea - 15);
      chunks.world(`${host.id()} ${whole}`, () => ({ ...s.spec, look: { style: 'voxel', level: 0, most: 1, range: [0, 256], whole } }));
      const works = host.works;
      exact?.update(camera, s.roofed ? Math.min(10, distance) : distance);
      chunks.below = whole || exact?.cut !== undefined || under(s);
      if (works) works.hidden = (k) => !!exact?.layer.has(k);
      if (works && exact?.sole) chunks.extra = undefined; else if (works) { chunks.extra = works; works.update({ x: at.x, y: at.y + EYES, z: at.z }, Math.min(chunks.light ? NEAR_BY : 99, s.roofed ? Math.min(10, distance) : distance), whole); }
      chunks.draw({ x: at.x, y: at.y + EYES, z: at.z }, turn, { distance: s.roofed ? Math.min(10, distance) : distance, lens: 1 / Math.tan((fov * RAD) / 2), sky: exact?.sky(s.sky) ?? s.sky });
      if (works) canvas.parentElement!.dataset.works = works.state();
      if (exact?.sole) labels.replaceChildren(); else label(s);
      const { have, all } = chunks.state();
      canvas.dataset.left = String(all - have);
    });
  }
  let column = '', ground = 0;
  /** Whether one is in the ground, where there are caves to be seen. */
  function under(s: Scene): boolean { const x = Math.floor(at.x), z = Math.floor(at.z), by = `${host.id()} ${x >> 2} ${z >> 2}`; if (by !== column) { column = by; try { ground = groundIn(s.spec).surfaceOf(x, z).y; } catch { ground = -1e9; } } return at.y + EYES < ground - 3; }
  /** The names of structures that only the game can make, where they are. */
  function label(s: Scene) {
    const W = canvas.clientWidth, H = canvas.clientHeight, view = sightOf(turn, W / Math.max(1, H), 4000, 0.1, 1 / Math.tan((fov * RAD) / 2)), deep = s.roofed || at.y < Math.min(45, s.shape.sea - 15), out: HTMLElement[] = [];
    for (const u of host.works?.show.structures ? host.works.unknown() : []) {
      if (!deep && /mineshaft|stronghold|buried_treasure/.test(u.id)) continue;
      const p = [u.x - at.x, u.y + 6 - at.y - EYES, u.z - at.z], on = [0, 1, 3].map((r) => view[r] * p[0] + view[4 + r] * p[1] + view[8 + r] * p[2] + view[12 + r]), far = Math.hypot(...p);
      if (on[2] <= 0.1 || far > distance * 16 + 100 || Math.abs(on[0]) > on[2] || Math.abs(on[1]) > on[2]) continue;
      out.push(Object.assign(h('span', { class: 'stand-name', title: tr('seed.byGame') }, short(u.id), h('small', {}, `${Math.round(far)} m`)), { style: `left: ${canvas.offsetLeft + ((on[0] / on[2] + 1) / 2) * W}px; top: ${canvas.offsetTop + ((1 - on[1] / on[2]) / 2) * H}px` }));
    }
    labels.replaceChildren(...out);
  }
  function load(f: File | null | undefined) { if (!f || !f.type.startsWith('image/')) return; const r = new FileReader(); r.onload = () => { image.onload = () => { ratio = image.naturalWidth / Math.max(1, image.naturalHeight); layout(); showTools(); }; image.src = String(r.result); }; r.readAsDataURL(f); }
  const angle = (name: string, value: number, low: number, high: number, set: (v: number) => void, digits = 1) => { const f = h('input', { type: 'text', inputMode: 'decimal', value: String(Number(value.toFixed(digits))), 'aria-label': name, oninput: () => { const v = Number(f.value), ok = !!f.value.trim() && v >= low && v <= high; f.classList.toggle('invalid', !ok); if (ok) { set(v); draw(); } } }); return h('label', { class: 'field-of' }, name, f); };
  /** Goes to what F3+C copied; nothing when that is not a place. */
  function goTo(text: string): boolean {
    const p = placeIn(text);
    if (!p) return false;
    // Another dimension begins somewhere else: the place comes after it.
    if (p.dimension && !host.dimension(p.dimension)) { note(tr('seed.exact.noDimension', p.dimension)); return true; }
    pasted = text.trim(); own = placed = true; Object.assign(at, { x: p.x, y: p.y, z: p.z });
    if (p.yaw !== undefined) Object.assign(turn, turnOf(p.yaw, p.pitch!));
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    note('');
    showTools(); draw();
    return true;
  }
  const noted = h('small', { class: 'warn' }), note = (t: string) => { noted.textContent = t; };
  function showTools() {
    if (el.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text') return;
    const [yaw, pitch] = gameOf(turn), place = (n: 'x' | 'y' | 'z') => coordinate(n, tr('seed.pasteTip'), Math.round(at[n]), () => 200, (v) => { own = true; at[n] = n === 'y' ? v : v + 0.5; draw(); });
    const paste = h('input', { type: 'text', class: 'pasted', placeholder: tr('seed.paste'), title: tr('seed.pasteTip'), 'aria-label': tr('seed.paste'), value: pasted, spellcheck: false, oninput: () => { paste.classList.toggle('invalid', !goTo(paste.value) && !!paste.value.trim()); } });
    tools.replaceChildren(...(host.clipboard ? [h('button', { type: 'button', class: 'secondary go-f3', title: tr('seed.exact.goTip'), onclick: () => host.clipboard!() }, tr('seed.exact.go'))] : []), h('span', { class: 'field-of' }, paste), place('x'), place('y'), place('z'), speedField(), h('button', { type: 'button', class: 'secondary', onclick: () => { floor(); showTools(); draw(); } }, tr('seed.floor')),
      angle('Yaw', yaw, -360, 360, (v) => { turn.yaw = turnOf(v, 0).yaw; }), angle('Pitch', pitch, -90, 90, (v) => { turn.pitch = v * RAD; }), angle('FOV', fov, 30, 110, (v) => { fov = v; host.keep('fov', String(v)); }));
    const ways = h('div', { class: 'segments', role: 'radiogroup' }, ...([['beside', tr('seed.beside')], ['over', tr('seed.over')], ['split', tr('seed.split')]] as [Way, string][]).map(([w, text]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(w === way), 'data-way': w, onclick: () => { way = w; host.keep('way', w); layout(); showTools(); } }, text))), bar = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(part), 'aria-label': way === 'over' ? tr('seed.over') : tr('seed.split'), oninput: () => { part = Number(bar.value); layout(); } });
    const works = host.works, check = (name: string, key: 'structures' | 'features', tip: string) => { const c = h('input', { type: 'checkbox', checked: works!.show[key], onchange: () => { works!.show[key] = c.checked; host.keep('space.' + key, c.checked ? 'on' : 'off'); draw(); } }); return h('label', { class: 'round-check', title: tip }, c, name); };
    more.replaceChildren(...(host.exact ? [host.exact.el, ...cutField(), host.exact.lights()] : []), ...(works && !host.exact?.sole ? [check('Structure', 'structures', tr('seed.standTip')), check('Feature', 'features', tr('seed.growTip'))] : []), h('button', { type: 'button', class: 'secondary', title: tr('seed.shotTip'), onclick: () => file.click() }, tr('seed.shot')), ...(ratio ? [Object.assign(h('button', { type: 'button', class: 'icon shot-none', title: tr('seed.shotNone'), 'aria-label': tr('seed.shotNone'), onclick: () => { ratio = 0; image.removeAttribute('src'); layout(); showTools(); } }), {}) as HTMLButtonElement] : []), ...(ratio ? [ways] : []), ...(way !== 'beside' && ratio ? [bar] : []));
    if (ratio) more.querySelector('.shot-none')!.append(icon('trash'));
    about.replaceChildren(host.exact?.on ? tr('seed.exact.about') : host.exact?.light ? '' : tr('seed.trees'), noted);
  }
  /** Above which height nothing is shown: so one sees into the ground. */
  function cutField(): HTMLElement[] {
    const e = host.exact!;
    if (!e.on) return [];
    const c = h('input', { type: 'checkbox', checked: e.cut !== undefined, onchange: () => { e.cut = c.checked ? Math.floor(at.y) : undefined; showTools(); draw(); } });
    return [h('label', { class: 'round-check', title: tr('seed.exact.cutTip') }, c, 'Cut'), ...(e.cut === undefined ? [] : [coordinate('y', tr('seed.exact.cutTip'), e.cut, () => 200, (v) => { e.cut = v; draw(); })])];
  }
  file.onchange = () => { load(file.files?.[0]); file.value = ''; };
  document.addEventListener('paste', (e) => { if (!on) return; const f = [...e.clipboardData?.files ?? []].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); load(f); return; } if (!(e.target instanceof HTMLInputElement) && goTo(e.clipboardData?.getData('text/plain') ?? '')) e.preventDefault(); });
  stage.ondragover = (e) => { e.preventDefault(); stage.classList.add('drop'); };
  stage.ondragleave = () => stage.classList.remove('drop');
  stage.ondrop = (e) => { e.preventDefault(); stage.classList.remove('drop'); load(e.dataTransfer?.files[0]); };
  let hold: { x: number; y: number; turn: Turn } | undefined;
  canvas.onpointerdown = (e) => { if (e.button === 1) return; canvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, turn: { ...turn } }; };
  canvas.onpointermove = (e) => { if (!hold) return; Object.assign(turn, turned(hold.turn, e.clientX - hold.x, e.clientY - hold.y, -Math.PI / 2, Math.PI / 2)); showTools(); draw(); };
  canvas.onpointerup = (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 4) void host.exact?.point(e, canvas, { x: at.x, y: at.y + EYES, z: at.z }, turn, Math.tan((fov * RAD) / 2)); hold = undefined; };
  canvas.onpointercancel = () => { hold = undefined; };
  speedWheel(canvas);
  new ResizeObserver(() => layout()).observe(stage);
  return {
    el,
    show() { on = true; if (!own && first && first !== host.id()) placed = false; if (!placed) { placed = true; begin(); } if (first !== host.id()) { if (first) chunks.clear(); first = host.id(); } showTools(); layout(); },
    /** Another world, or another place of it: one begins anew. */
    home(x?: number, z?: number) { placed = own = false; if (x !== undefined && z !== undefined) { placed = own = true; at.x = x + 0.5; at.z = z + 0.5; if (host.scene()?.roofed) at.y = 100; floor(); at.y += host.scene()?.roofed ? 2 : 24; turn.pitch = 22 * RAD; } },
    where: () => ({ x: Math.floor(at.x), z: Math.floor(at.z) }),
    rest() { on = false; chunks.rest(); host.exact?.rest(); },
    /** What was on the clipboard. */
    put(text: string) { if (!goTo(text)) note(tr('seed.f3None')); },
    /** Whether the chunks are those of the game has changed. */
    tools: () => showTools(),
    redraw: () => draw(),
    /** Goes to the right, ahead and up, as one looks. */
    go(right: number, ahead: number, up: number) { own = true; const [x, z] = strideOf(turn, right * STRIDE, ahead * STRIDE); at.x += x; at.z += z; at.y += up * STRIDE; showTools(); draw(); },
    settings(m: Obj) { invert3d(m.inverted3d); distance = Math.max(4, Math.min(24, Number(m.renderDistance) || 12)); draw(); },
  };
}
