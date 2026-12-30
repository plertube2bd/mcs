/** World RenderER with the chunks of the game: what is asked for, how far that is, and with what they are drawn. */
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';
import { RealLayer } from '../real/layer.ts';
import type { RealSpec } from '../real/mesh.ts';
import type { RealAsk, RealMessage, RealState } from '../real/host.ts';
import type { Variants } from '../feature/looks.ts';
import type { Shelf } from '../feature/view.ts';
import { isOld } from './turns.ts';
import type { lookOf } from './world.ts';
import { copyButton } from './copy.ts';
import type { Turn } from '../webview/turn.ts';
import { clockOf, DAY, timed, type Sky } from '../chunks/sky.ts';

export type RealAsking = ({ type: 'realAsk' } & RealAsk) | { type: 'realLooks'; version: string; blocks: string[] } | { type: 'realAgree' | 'realRetry' | 'realRest' };
export interface ExactHost { shelf: Shelf; /** Whether a world that was played is open. */ saved(): boolean; post(m: RealAsking): void; version(): string; seed(): string; dimension(): string; structures(): boolean; look(): ReturnType<typeof lookOf>; id(): string; /** What an editor has of its own, as files of a pack. */ extra?(): Record<string, string>; /** The page has times of the day of its own; `dim`: it is one with little light now, which is to be seen. */ times?: { dim(): boolean }; /** So long it waits for the last change, in ms: each one makes another world. */ patience?: number; copy?(m: { type: 'copy'; text: string }): void; keep(name: string, value?: string): string | null; told(): void }
const EULA = 'https://aka.ms/MinecraftEULA';
export function exactly(host: ExactHost) {
  let key = '', zoom = '', state: RealState | undefined, cut: number | undefined, first = true, on = host.keep('exact') !== 'off', groups: [number, number][] = [], look: ReturnType<typeof lookOf>;
  const layer = new RealLayer({ shelf: host.shelf, told: host.told, looks: (blocks) => host.post({ type: 'realLooks', version: host.version(), blocks }), ask: (g) => { groups = g; ask(); } });
  const zooms = new Map<string, string>();
  const ask = () => { host.post({ type: 'realAsk', key, version: host.version(), seed: host.seed(), dimension: host.dimension(), structures: host.structures(), groups, ...(host.saved() ? { save: true } : {}), ...(host.extra ? { extra: host.extra() } : {}), ...(first ? { fresh: true } : {}) }); first = false; };
  const spec = (): RealSpec => ({ zoom, tints: look!.tints, bottom: look!.bottom, top: look!.top, old: isOld(host.version()), sky: look!.daylight, ...(cut === undefined ? {} : { cut }) });
  /** `Light`: nothing of the game runs, and it is drawn as well as the computer can. */
  const choose = (is: boolean) => { if (is === on) return; on = is; asking = false; host.keep('exact', on ? 'on' : 'off'); layer.on = on; layer.again(); if (!on) host.post({ type: 'realRest' }); show(); host.told(); }, ways = ([[true, 'Exact'], [false, 'Light']] as const).map(([is, text]) => h('button', { type: 'button', role: 'radio', onclick: () => choose(is) }, text)), about = h('span', { class: 'real-state' }), cover = h('div', { class: 'real-cover', hidden: true }), told = h('div', { class: 'block-told', hidden: true }), name = h('div', { class: 'segments', role: 'radiogroup' }, ...ways), el = h('span', { class: 'real' }, name, about);
  /** One is asked in the page itself: a window of VS Code may be behind the one of the editor. */
  let last = '', asking = false;
  function show() {
    const button = (text: string, onclick: () => void) => h('button', { type: 'button', class: 'secondary', onclick }, text), s = state;
    el.dataset.state = !on ? 'off' : s?.is ?? '';
    const { have, all } = layer.state(), left = all - have;
    // A button that is made anew while it is pressed is never clicked.
    const now = JSON.stringify([on, s, have, all, asking]);
    if (now === last) return;
    last = now;
    // The texts are there only after the page was made.
    ways[0].title = tr('seed.exact.tip'); ways[1].title = tr('seed.exact.lightTip');
    ways.forEach((b, i) => b.setAttribute('aria-checked', String(on === !i)));
    const ask = (is: boolean) => () => { asking = is; show(); }, agree = () => { asking = false; state = { is: 'starting' }; show(); host.post({ type: 'realAgree' }); host.told(); }, retry = () => button(tr('seed.exact.again'), () => host.post({ type: 'realRetry' })), warn = (text: string, why = '') => h('span', { class: 'warn', title: why }, text), word = (text: string) => h('span', {}, text);
    const parts = (): Node[] => (!on || !s ? [] : s.is === 'consent' ? [h('button', { type: 'button', class: 'primary', onclick: ask(true) }, tr('seed.exact.begin', Math.max(1, Math.round(s.size / 1e6))))] : s.is === 'loading' ? [h('progress', { max: 1, value: s.part }), word(tr('seed.exact.loading', Math.round(s.part * 100)))] : s.is === 'starting' ? [h('progress', {}), word(tr('seed.exact.starting'))] : s.is === 'java' ? [warn(tr('seed.exact.java', s.major)), retry()] : s.is === 'failed' ? [warn(tr('seed.exact.failed', s.why.split('\n')[0].slice(0, 160)), s.why), retry()] : left > 0 ? [h('progress', { max: all, value: have }), word(tr('seed.exact.making', have.toLocaleString('en-US'), all.toLocaleString('en-US')))] : [h('span', { class: 'pill real-same' }, tr('seed.exact.same'))]);
    about.replaceChildren(...(on ? (s?.is === 'consent' ? [] : parts()) : [h('small', { class: 'hint' }, tr('seed.exact.near'))]));
    // Over the picture: what there is to do for it to be that of the game, or how far that is while nothing is there yet.
    const near = s?.is === 'consent' || s?.is === 'failed' || s?.is === 'java';
    cover.classList.toggle('top', near);
    cover.hidden = !on || !s || changing || (s.is === 'making' || s.is === 'ready' ? have > 0 || !left : false);
    if (s?.is !== 'consent') asking = false;
    cover.classList.toggle('asks', asking);
    cover.replaceChildren(...(cover.hidden ? [] : asking ? [h('div', { role: 'dialog' }, h('strong', {}, tr('seed.exact.askTitle')), h('p', {}, tr('seed.exact.askText', '').trim(), ' ', h('a', { href: EULA }, EULA)), h('span', { class: 'answers' }, h('button', { type: 'button', class: 'primary', onclick: agree }, tr('seed.exact.agree')), button(tr('seed.exact.not'), ask(false))))] : [h('div', {}, ...(near ? [word(tr('seed.exact.near'))] : []), ...parts(), ...(near ? [button(tr('seed.exact.light'), () => choose(false))] : []))]));
  }
  // ---- the light: that of noon everywhere, or that of the game at a time of the day
  let full = host.keep('full') !== 'off', time = Number(host.keep('time') ?? 6000);
  if (!(time >= 0 && time < DAY)) time = 6000;
  const lights = h('span', { class: 'real-lights' });
  function showLights() {
    if (lights.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'checkbox') return;
    const c = h('input', { type: 'checkbox', checked: full, onchange: () => { full = c.checked; host.keep('full', full ? 'on' : 'off'); host.told(); } }), out: HTMLElement[] = [h('label', { class: 'round-check', title: tr('seed.exact.fullTip') }, c, 'Fullbright')];
    if (!host.times && host.look()?.cycle) {
      const clock = h('small', { class: 'hint clock' }, clockOf(time)), put = (v: number, by: HTMLInputElement) => { time = v; host.keep('time', String(v)); clock.textContent = clockOf(v); if (by !== bar) bar.value = String(v); if (by !== field) { field.value = String(v); field.classList.remove('invalid'); } host.told(); };
      const bar = h('input', { type: 'range', min: '0', max: String(DAY - 100), step: '100', value: String(time), 'aria-label': tr('seed.exact.time'), oninput: () => put(Number(bar.value), bar) }), field: HTMLInputElement = h('input', { type: 'text', inputMode: 'numeric', class: 'ticks', value: String(time), 'aria-label': tr('seed.exact.time'), oninput: () => { const v = Number(field.value), ok = !!field.value.trim() && Number.isInteger(v) && v >= 0 && v < DAY; field.classList.toggle('invalid', !ok); if (ok) put(v, field); } });
      out.push(h('label', { class: 'field-of', title: tr('seed.exact.timeTip') }, tr('seed.exact.time'), bar, field, clock));
    }
    lights.replaceChildren(...out);
  }
  let shown = 0, next = '', ripe = '', changing = false, late: ReturnType<typeof setTimeout> | undefined;
  // Another editor may have had the server meanwhile.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on) { layer.again(); host.told(); } });
  document.addEventListener('pointerdown', (e) => { if (!told.hidden && !told.contains(e.target as Node)) told.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') told.hidden = true; });
  return {
    el, layer, cover, told,
    /** What there is to choose of the light, as it is now. */
    lights() { showLights(); return lights; },
    /** The sky as it is at the time that is chosen; blocks have all light where that is wanted. */
    sky(of: Sky): Sky {
      const l = host.look(), bright = full && !host.times?.dim(), now = !host.times && l?.cycle ? timed(of, time) : of;
      layer.full = bright; layer.base = l && !l.daylight ? (l.sky.light ?? [1, 1, 1]).map((v) => v * 0.6) as unknown as [number, number, number] : [0, 0, 0];
      return bright ? { ...now, light: [1, 1, 1] } : now;
    },
    /** Nothing but the chunks of the game is shown: what is only computed is never mixed with them. */
    get sole() { return on && !changing && (host.saved() || !(state?.is === 'consent' || state?.is === 'java' || state?.is === 'failed')); },
    /** Whether what is seen is that of the game, or soon will be. */
    get on() { return on && !changing && (host.saved() || state?.is === 'making' || state?.is === 'ready'); },
    get cut() { return cut; },
    set cut(v: number | undefined) { cut = v; if (look) layer.world(key, spec(), !host.saved()); },
    /** Where one is; what is missing there is asked for. */
    update(camera: { x: number; y: number; z: number }, distance: number) {
      layer.on = on;
      if (!on) return;
      const id = host.id();
      if (id !== key) {
        // While something is still being changed what is computed is seen, at once.
        if (host.patience && key && id !== next) { next = id; clearTimeout(late); late = setTimeout(() => { next = ''; ripe = id; host.told(); }, host.patience); }
        if (host.patience && key && ripe !== id) { changing = true; layer.on = false; state = { is: 'starting' }; show(); return; }
        changing = false;
        look = host.look();
        if (!look) return;
        key = id; zoom = zooms.get(id) ?? '0'; state = undefined;
        layer.world(key, spec(), !host.saved()); show();
      }
      // Other colors of the biomes make no other world.
      const seen = host.look();
      if (seen && look && seen !== look) { look = seen; layer.world(key, spec(), !host.saved()); }
      if (look) layer.update(camera, distance);
      if (performance.now() - shown > 250) { shown = performance.now(); show(); } else setTimeout(show, 260);
    },
    take(m: Exclude<RealMessage, { type: 'save' }>) {
      if (m.key !== key || !look) return;
      if (m.type === 'real') { state = m.state; show(); host.told(); return; }
      if (zoom !== m.zoom) { zoom = m.zoom; zooms.set(key, zoom); layer.world(key, spec(), !host.saved()); }
      layer.take(m.group, m.chunks, m.whole);
    },
    learn(m: { version: string; blocks: Record<string, Variants>; textures: Record<string, string> }) { if (m.version === host.version()) void layer.learn(m.blocks, m.textures); },
    /** Which block a click is on; `half`: how far one sees up and down in front of one, as a part of how far that is. */
    async point(e: MouseEvent, canvas: HTMLCanvasElement, camera: { x: number; y: number; z: number }, turn: Turn, half: number) {
      const r = canvas.getBoundingClientRect(), a = (((e.clientX - r.left) / r.width) * 2 - 1) * half * (r.width / r.height), b = (1 - ((e.clientY - r.top) / r.height) * 2) * half, cp = Math.cos(turn.pitch), sp = Math.sin(turn.pitch), cy = Math.cos(turn.yaw), sy = Math.sin(turn.yaw), ahead = cp + b * sp, way = [a * cy + ahead * sy, b * cp - sp, a * sy - ahead * cy], long = Math.hypot(...way);
      const hit = on ? await layer.hit(camera, way.map((x) => x / long) as [number, number, number]) : undefined;
      told.hidden = !hit;
      if (!hit) return;
      const [id, state] = hit.block.split('['), place = `${hit.x} ${hit.y} ${hit.z}`;
      told.replaceChildren(h('strong', {}, id), ...(state ? [h('small', {}, state.slice(0, -1).replaceAll(',', ', '))] : []), h('span', {}, place, ...(host.copy ? [copyButton(host.copy, place)] : [])));
    },
    /** A world that was played is there in no other way. */
    turnOn() { choose(true); },
    /** It is seen as light as it can be. */
    get light() { return !on; },
    /** Nothing more is asked for while it is not looked at. */
    rest() { layer.again(); },
  };
}
export type Exact = ReturnType<typeof exactly>;
