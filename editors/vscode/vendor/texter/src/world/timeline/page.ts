/** The page of TimelinER: the tracks over the time at the left, what is chosen of them beside it, and the place they make at the right, which plays. */
import { turns } from '../../item/webview/keys.ts';
import { tr } from '../../item/core/i18n.ts';
import { compareVersions, full, short, writtenKey } from '../../item/core/data.ts';
import type { Issue, Resolved } from '../../item/core/engine.ts';
import { clone, isObj, num, type Obj, type Path, type Val } from '../../item/core/value.ts';
import type { TextureData } from '../../item/ext/assets.ts';
import { combo, h, rich } from '../../item/webview/dom.ts';
import { form } from '../../item/webview/form.ts';
import { image } from '../../item/webview/look.ts';
import TYPES from '../../../data/world/dimensions.json';
import TIMELINES from '../../../data/world/timelines.json';
import { clockOf } from '../chunks/sky.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { divider } from '../webview/divider.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { attributeOf, CURVE, curveOf, DAY, easing, EASES, hexOf, cssOf, KNOWN, keysOf, lengthOf, markerJson, markersOf, membersOf, periodOf, placeOf, problemsOf, refit, reordered, sample, TAGS, titled, trackOf, tracksOf, UNIVERSAL, valuesAt, written, type Argument, type Track, type World } from './core.ts';
import { attributesOf, drawScene, type Pictures } from './scene.ts';

const ALL = TIMELINES as unknown as Presets, types = TYPES as unknown as Presets;
const game: Presets = Object.fromEntries(Object.entries(ALL).filter(([k]) => k[0] !== '#'));
const PAD = 22, ROW = 46, TALL = 168, ATTRIBUTE = 'minecraft:environment_attribute', ID = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const WORLDS: [World, string][] = [['overworld', 'Overworld'], ['the_nether', 'Nether'], ['the_end', 'The End']];
const same = (a: Path, b: Path) => JSON.stringify(a) === JSON.stringify(b);

let page: Shell;
type Chosen = { track: string; key: number } | { marker: string };
let chosen: Chosen | undefined, tick = 0, playing = false, speed: number | undefined, world: World | undefined;
/** What is seen of the time; all of it, if this is not there. */
let seen: [number, number] | undefined, dragging = false;
/** From where to where the values of the graph of a track go: at first what it has, then as one moves and zooms it. */
const views = new Map<string, [number, number]>();
/** Which graphs are open: one opens when its track is chosen for the first time, and then as one folds it. */
const open = new Map<string, boolean>();
let packs: { timelines: Record<string, Obj>; tags: Record<string, Obj[]> } | undefined, asked = false, picturesFor = '', pictures: Pictures = { moons: {} };

const isClock = (shell: Shell) => /[\\/]data[\\/][^\\/]+[\\/]world_clock[\\/]/.test(shell.file);
const length = () => lengthOf(page.draft), range = (): [number, number] => seen ?? [0, length()];
const change = (next: Obj, hold?: string) => page.change(next, false, hold);
const trackJson = (key: string) => (page.draft.tracks as Obj)[key] as Obj;
const setTrack = (key: string, next: Obj | undefined, hold?: string) => { const all = { ...(isObj(page.draft.tracks) ? page.draft.tracks : {}) }; if (next) all[key] = next; else delete all[key]; change({ ...page.draft, tracks: all }, hold); };
const refAt = (path: Path) => page.engine.at(page.root(), page.draft, path);
const now = () => Math.round(tick);

// ---- what the timelines of a dimension make --------------------------------------------------------------------

const tagsNow = () => { const out: Record<string, Obj[]> = {}; for (const k of Object.keys(ALL)) if (k[0] === '#') { const v = preset(ALL, k, page.version); if (v) out['minecraft:' + k.slice(1)] = [v]; } for (const [k, v] of Object.entries(packs?.tags ?? {})) out[k] = [...(out[k] ?? []), ...v]; return out; };
const jsonOf = (id: string): Obj | undefined => (id === full(page.id) ? page.draft : packs?.timelines[id] ?? (id.startsWith('minecraft:') ? preset(game, id.slice(10), page.version) : undefined));
/** The dimension it is in, if one did not choose: the first that has it. */
const worldNow = (): World => world ?? WORLDS.find(([w]) => membersOf(tagsNow(), TAGS[w]).includes(full(page.id)))?.[0] ?? 'overworld';
const typeNow = () => preset(types, worldNow(), page.version) ?? {};
const layers = (): Obj[] => { if (!along) return [page.draft]; const ids = membersOf(tagsNow(), TAGS[worldNow()]), id = full(page.id); return [...ids, ...(ids.includes(id) ? [] : [id])].map(jsonOf).filter((x): x is Obj => isObj(x)); };
const valuesNow = (all = layers()) => valuesAt(attributesOf(typeNow(), worldNow()), all, now());
/** The time markers of other timelines of the same clock. */
function othersMarkers(): Record<string, string> {
  const out: Record<string, string> = {}, clock = (j: Obj) => full(String(j.clock ?? 'minecraft:overworld')), own = clock(page.draft);
  for (const id of new Set([...presetNames(game, page.version).map((n) => 'minecraft:' + n), ...Object.keys(packs?.timelines ?? {})])) { const json = id === full(page.id) ? undefined : jsonOf(id); if (json && clock(json) === own) for (const m of markersOf(json)) out[full(m.id)] = id; }
  return out;
}

// ---- values as they are shown ----------------------------------------------------------------------------------

const digits = (v: number) => String(Number(v.toPrecision(4)));
function said(id: string, a: Argument | undefined): string {
  if (!a) return '';
  if ('color' in a) return hexOf(a.color, a.color[3] < 1).toUpperCase();
  if ('gray' in a) return `${digits(a.gray[0])} · ${digits(a.gray[1])}`;
  if ('number' in a) return digits(a.number) + (a.alpha === undefined || a.alpha === 1 ? '' : ` · ${digits(a.alpha)}`);
  return plainly(a.value);
}
const plainly = (v: Val): string => (typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'string' ? titled(v) : Array.isArray(v) ? `[${v.length}]` : isObj(v) ? titled(String(v.type ?? v.can_sleep ?? '')) || '{…}' : String(v));
const colorAt = (a: Argument | undefined): string => (!a ? 'transparent' : 'color' in a ? cssOf(a.color) : 'gray' in a ? cssOf([a.gray[0], a.gray[0], a.gray[0], a.gray[1]]) : 'transparent');
const HUES = ['#5fa8f5', '#b98af0', '#4fc98a', '#e3a34f', '#e07a9a', '#4fbfc4'];
/** Each number has its own color, always the same one. */
const hue = (id: string) => HUES[Math.max(0, KNOWN.filter((k) => attributeOf(k).kind === 'number').indexOf(short(full(id)))) % HUES.length];
const BLOCKS = ['#4a6a8f', '#6a5a94', '#4f7f73', '#8a6a48', '#7d5570', '#5b7a4a', '#7a7348', '#54657a'];

// ---- the time over the lanes -----------------------------------------------------------------------------------

const area = h('div', { class: 'tl-area' }), inspector = h('aside', { class: 'tl-chosen' }), head = h('div', { class: 'tl-head' }), scroller = h('div', { class: 'tl-scroll' }, area), foot = h('div', { class: 'tl-foot' });
let lane = 600;
const xOf = (t: number) => { const [a, b] = range(); return PAD + ((t - a) / (b - a)) * (lane - 2 * PAD); }, tOf = (x: number) => { const [a, b] = range(); return a + ((x - PAD) / (lane - 2 * PAD)) * (b - a); };
/** Tens as long as nobody looks closely; all of them with Alt. */
const snapped = (t: number, fine: boolean) => { const [a, b] = range(), step = fine || (b - a) / lane < 1 ? 1 : (b - a) / lane < 100 ? 10 : 100; return Math.max(0, Math.min(periodOf(page.draft) ?? Infinity, Math.round(t / step) * step)); };
const STEPS = [1, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 3000, 6000, 12000, 24000, 48000, 96000, 192000, 480000, 960000];
const marks = () => { const [a, b] = range(), step = STEPS.find((s) => (s / (b - a)) * lane >= 64) ?? STEPS.at(-1)!, out: number[] = []; for (let t = Math.ceil(a / step) * step; t <= b + 1e-6; t += step) out.push(t); return out; };

function look(next: [number, number] | undefined) {
  const all = length();
  if (next) { const wide = Math.max(20, Math.min(all, next[1] - next[0])), from = Math.max(0, Math.min(all - wide, next[0])); seen = wide >= all ? undefined : [from, from + wide]; } else seen = undefined;
  drawLanes();
}
scroller.addEventListener('wheel', (e) => {
  const graph = (e.target as HTMLElement).closest<HTMLElement>('.tl-graph');
  // Cmd on a Mac, whose touchpad says Ctrl where two fingers go apart.
  const ctrl = e.ctrlKey || e.metaKey;
  if (!ctrl && !e.shiftKey && !graph) return;
  e.preventDefault();
  const [a, b] = range(), by = turns({ deltaY: e.deltaY || e.deltaX, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey }), r = area.querySelector('.tl-ruler')!.getBoundingClientRect(), t = tOf(e.clientX - r.left);
  // Over the graph both ways at once, over its numbers only the values, around where the mouse is.
  if (graph && !ctrl && !e.shiftKey) {
    const f = Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0018), id = graph.dataset.lane!, box = graph.getBoundingClientRect();
    zoomValues(id, f, vOf(e.clientY - box.top, views.get(id)!, TALL));
    if ((e.target as HTMLElement).closest('.tl-axis')) drawLanes(); else look([t - (t - a) * f, t + (b - t) * f]);
  } else if (ctrl) { const f = 1.25 ** by; look([t - (t - a) * f, t + (b - t) * f]); } else { const d = (b - a) * 0.1 * by; look([a + d, b + d]); }
}, { passive: false });

/** Follows the mouse until the button is let go; the lanes may be drawn anew meanwhile. */
function drag(e: PointerEvent, move: (e: PointerEvent) => void, done?: () => void) {
  if (e.button) return;
  dragging = true;
  let went = false;
  const moved = (n: PointerEvent) => { went = true; move(n); }, end = () => { dragging = false; removeEventListener('pointermove', moved); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); done?.(); if (went) drawLanes(); };
  addEventListener('pointermove', moved); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
const laneX = (e: MouseEvent) => e.clientX - area.querySelector('.tl-ruler')!.getBoundingClientRect().left;
function seek(t: number) { tick = Math.max(0, Math.min(length(), t)); showTime(); }
const seekFrom = (e: PointerEvent) => { pause(); const to = (n: PointerEvent) => seek(snapped(tOf(laneX(n)), n.altKey)); to(e); drag(e, to); };

function choose(next: Chosen | undefined, focus = false) {
  const was = chosen;
  chosen = next;
  if (next && 'track' in next && !open.has(next.track)) open.set(next.track, true);
  if (focus && next && 'track' in next) { const k = keysOf(trackJson(next.track))[next.key]; if (k) { pause(); tick = k.ticks; } }
  if (!was || !next || !('track' in was && 'track' in next && was.track === next.track && was.key === next.key)) drawLanes();
  drawChosen();
  showTime();
}

// ---- changes of keyframes ---------------------------------------------------------------------------------------

let holds = 0;
/** Changes a keyframe, as it is in `list`; the place it has then, as it may go past others. */
function setKey(track: string, i: number, to: { ticks?: number; value?: Val }, hold?: string, list = trackJson(track).keyframes as Val[]): number {
  const [next, at] = reordered(list, i, { ...(list[i] as Obj), ...(to.ticks !== undefined ? { ticks: to.ticks } : {}), ...(to.value !== undefined ? { value: to.value } : {}) });
  if (chosen && 'track' in chosen && chosen.track === track) chosen = { track, key: at };
  setTrack(track, { ...trackJson(track), keyframes: next }, hold);
  return at;
}
function addKey(track: string, at: number) {
  const json = trackJson(track), t = trackOf(json), a = sample(attributeOf(track).kind, t, periodOf(page.draft), at), i = placeOf(t.keys, at), list = [...(Array.isArray(json.keyframes) ? json.keyframes : [])];
  if (!a) return;
  list.splice(i, 0, { ticks: at, value: written(track, t.modifier, a) });
  setTrack(track, { ...json, keyframes: list });
  choose({ track, key: i }, true);
}
/** The last one of a track takes the track with it: there is none without a keyframe. */
function removeKey(track: string, i: number) {
  const json = trackJson(track), list = (json.keyframes as Val[]).filter((_, n) => n !== i);
  chosen = list.length ? { track, key: Math.min(i, list.length - 1) } : undefined;
  setTrack(track, list.length ? { ...json, keyframes: list } : undefined);
  drawLanes(); drawChosen(); focusKey();
}
function removeTrack(track: string) { views.delete(track); open.delete(track); if (chosen && 'track' in chosen && chosen.track === track) chosen = undefined; setTrack(track, undefined); drawLanes(); drawChosen(); }
const focusKey = () => area.querySelector<HTMLElement>('.tl-key.chosen, .tl-mark.chosen')?.focus({ preventScroll: true });
/** One the game has too begins as it is there; another one with what the dimension has. */
function addTrack(id: string) {
  const key = writtenKey(full(id)), period = periodOf(page.draft), there = tracksOf(page.draft).find(([k]) => full(k) === full(id));
  if (there) { choose({ track: there[0], key: 0 }); return; }
  const like = presetNames(game, page.version).map((n) => preset(game, n, page.version)!).find((j) => periodOf(j) === period && isObj(j.tracks) && full(id) in j.tracks);
  let json = like && clone((like.tracks as Obj)[full(id)]) as Obj | undefined;
  if (!json) {
    const { kind, or } = attributeOf(id), base = attributesOf(typeNow(), worldNow())[full(id)] ?? or, ref = refAt(['tracks', key]);
    const made = ref && page.engine.generate(ref);
    json = base !== undefined && !(isObj(base) && 'modifier' in base) ? { keyframes: [{ ticks: 0, value: kind === 'color' ? base : clone(base) }] } : isObj(made) ? { ...made, keyframes: Array.isArray(made.keyframes) && made.keyframes.length ? made.keyframes : [{ ticks: 0, value: null as unknown as Val }] } : { keyframes: [] };
  }
  setTrack(key, json);
  choose({ track: key, key: 0 });
  area.querySelector('.tl-row.chosen')?.scrollIntoView({ block: 'nearest' });
}
function setMarker(id: string, next: { id: string; ticks: number; shown: boolean } | undefined, hold?: string) {
  const all = Object.entries(isObj(page.draft.time_markers) ? page.draft.time_markers : {}).flatMap(([k, v]) => (k !== id ? [[k, v] as const] : next ? [[next.id, markerJson(next.ticks, next.shown)] as const] : []));
  if (next && !all.some(([k]) => k === next.id)) all.push([next.id, markerJson(next.ticks, next.shown)]);
  const { time_markers: _, ...rest } = page.draft;
  change(all.length ? { ...page.draft, time_markers: Object.fromEntries(all) as Obj } : rest, hold);
}
function addMarker(at: number) {
  const ns = full(page.id).split(':')[0], has = new Set(markersOf(page.draft).map((m) => m.id));
  let id = `${ns}:marker`;
  for (let i = 2; has.has(id); i++) id = `${ns}:marker_${i}`;
  setMarker(id, { id, ticks: Math.min(at, (periodOf(page.draft) ?? Infinity) - 1), shown: true });
  choose({ marker: id });
  inspector.querySelector<HTMLInputElement>('input')?.select();
}

// ---- the lanes --------------------------------------------------------------------------------------------------

const hasMarkers = () => compareVersions(page.version, '26.1') >= 0;
/** From where to where the values of a track go: what it may have if that is known, or what it has. */
function scaleOf(id: string, t: Track): [number, number] {
  const { min, max } = attributeOf(id), all = t.keys.map((k) => { const a = sample('number', { ...t, keys: [k] }, undefined, 0)!; return 'number' in a ? a.number : 0; }), period = periodOf(page.draft), to = length();
  for (let i = 0; i <= 200; i++) { const a = sample('number', t, period, (to * i) / 200); if (a && 'number' in a) all.push(a.number); }
  let lo = Math.min(...all), hi = Math.max(...all);
  if (min !== undefined && max !== undefined && t.modifier !== 'add' && t.modifier !== 'subtract' && hi - lo > (max - min) * 0.25) { lo = Math.min(lo, min); hi = Math.max(hi, max); }
  if (hi - lo < 1e-9) { const d = Math.abs(hi) * 0.5 || 1; lo -= d; hi += d; }
  return [lo, hi];
}
/** That of the graph, which stays as one left it. */
function viewOf(id: string, t: Track): [number, number] {
  let v = views.get(id);
  if (!v) { const [lo, hi] = scaleOf(id, t), more = (hi - lo) * 0.12; views.set(id, (v = [lo - more, hi + more])); }
  return v;
}
function zoomValues(id: string, f: number, around: number) {
  const [lo, hi] = views.get(id)!, by = Math.max(1e-4, Math.min(1e7, (hi - lo) * f)) / (hi - lo);
  views.set(id, [around - (around - lo) * by, around + (hi - around) * by]);
}
/** The graph has all of its height, a row something free above and below. */
const yOf = (v: number, [lo, hi]: [number, number], high: number) => { const p = high > 100 ? 0 : 9; return high - p - ((v - lo) / (hi - lo)) * (high - 2 * p); }, vOf = (y: number, [lo, hi]: [number, number], high: number) => lo + ((high - y) / high) * (hi - lo);

function paint(canvas: HTMLCanvasElement, id: string, t: Track, high: number) {
  const dpr = devicePixelRatio || 1, x = canvas.getContext('2d')!, { kind } = attributeOf(id), period = periodOf(page.draft), from = xOf(0), to = xOf(length());
  canvas.width = Math.round(lane * dpr); canvas.height = Math.round(high * dpr);
  x.scale(dpr, dpr);
  const left = Math.max(0, from), right = Math.min(lane, to);
  if (!t.keys.length) return;
  if (kind === 'color') {
    // What is behind a color with an opacity is seen through it.
    x.beginPath(); x.roundRect(left, 8, right - left, high - 16, 4); x.clip();
    for (let i = left; i < right; i += 6) for (let j = 8; j < high - 8; j += 6) { x.fillStyle = (Math.round((i - left) / 6) + Math.round((j - 8) / 6)) % 2 ? '#8a8a8a' : '#b5b5b5'; x.fillRect(i, j, 6, 6); }
    for (let i = left; i < right; i++) { x.fillStyle = colorAt(sample(kind, t, period, tOf(i))); x.fillRect(i, 8, 1.5, high - 16); }
  } else if (kind === 'number') {
    const tall = high > 100, scale = tall ? viewOf(id, t) : scaleOf(id, t);
    if (tall) {
      // Lines at round numbers, as many as there is room for.
      const [lo, hi] = scale, rough = ((hi - lo) / high) * 34, ten = 10 ** Math.floor(Math.log10(rough)), gap = ten * ([1, 2, 5, 10].find((n) => n * ten >= rough) ?? 10), after = Math.max(0, -Math.floor(Math.log10(gap) + 1e-9)), ink = getComputedStyle(document.body).getPropertyValue('--muted') || '#999';
      x.font = '10px sans-serif';
      for (let n = Math.ceil(lo / gap); n * gap <= hi; n++) { const y = yOf(n * gap, scale, high); x.fillStyle = n === 0 ? 'rgb(128 128 128 / 0.8)' : 'rgb(128 128 128 / 0.3)'; x.fillRect(0, Math.round(y) - 0.5, lane, 1); x.fillStyle = ink; if (y > 14) x.fillText((n * gap).toFixed(after), 4, y - 4); }
    }
    x.beginPath();
    let before: number | undefined;
    for (let i = left; i <= right; i += 0.5) { const a = sample(kind, t, period, tOf(i)); if (!a || !('number' in a)) continue; const y = yOf(a.number, scale, high); if (before === undefined) x.moveTo(i, y); else x.lineTo(i, y); before = y; }
    x.strokeStyle = hue(id); x.lineWidth = high > 100 ? 3 : 2; x.lineJoin = 'round'; x.stroke();
  } else {
    const spans = [...t.keys.map((k, i) => [k.ticks, t.keys[i + 1]?.ticks ?? length(), k.value] as const)], first = t.keys[0];
    if (first.ticks > 0) spans.unshift([0, first.ticks, (period ? t.keys.at(-1)! : first).value]);
    const kinds = [...new Set(t.keys.map((k) => JSON.stringify(k.value)))];
    x.font = '12px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const [a, b, v] of spans) {
      const l = Math.max(left, xOf(a)), r = Math.min(right, xOf(b));
      if (r - l < 0.5) continue;
      x.fillStyle = v === true ? '#3b8060' : v === false ? '#64748b' : v === 'default' ? '#4b5563' : BLOCKS[kinds.indexOf(JSON.stringify(v)) % BLOCKS.length];
      x.beginPath(); x.roundRect(l + 1, 8, Math.max(1, r - l - 2), high - 16, 4); x.fill();
      const text = plainly(v);
      if (x.measureText(text).width < r - l - 20) { x.fillStyle = '#fff'; x.fillText(text, (l + r) / 2, high / 2 + 0.5); }
    }
  }
}
function handles(id: string, t: Track, high: number): HTMLElement[] {
  const { kind, min, max } = attributeOf(id), tall = high > 100, scale = kind === 'number' ? (tall ? viewOf(id, t) : scaleOf(id, t)) : undefined, [a, b] = range();
  return t.keys.flatMap((k, i) => {
    if (k.ticks < a || k.ticks > b) return [];
    const arg = sample(kind, { ...t, keys: [k] }, undefined, 0)!, is = !!chosen && 'track' in chosen && chosen.track === id && chosen.key === i;
    if (tall && scale && 'number' in arg && (arg.number < scale[0] || arg.number > scale[1])) return [];
    const el = h('button', { type: 'button', class: `tl-key ${kind}${is ? ' chosen' : ''}`, title: `${k.ticks} · ${said(id, arg)}`, 'aria-label': `${titled(id)} ${k.ticks}`, 'data-key': `${id} ${i}` });
    el.style.left = `${xOf(k.ticks)}px`;
    el.style.top = `${scale && 'number' in arg ? yOf(arg.number, scale, high) : high / 2}px`;
    if (kind === 'number') el.style.setProperty('--hue', hue(id));
    el.onpointerdown = (e) => {
      if (e.button) return;
      e.preventDefault(); e.stopPropagation();
      const lift = scale && tall && 'number' in arg, from = laneX(e) - xOf(k.ticks), start = [e.clientX, e.clientY], hold = `key ${++holds}`, list = trackJson(id).keyframes as Val[];
      let moving = false;
      choose({ track: id, key: i }, true); focusKey();
      drag(e, (n) => {
        if (!moving && Math.hypot(n.clientX - start[0], n.clientY - start[1]) < 3) return;
        moving = true;
        const sure = n.shiftKey, ticks = sure ? k.ticks : snapped(tOf(laneX(n) - from), n.altKey);
        let value: Val | undefined;
        if (lift && 'number' in arg) { const top = area.querySelector<HTMLElement>(`[data-lane="${CSS.escape(id)}"]`)!.getBoundingClientRect().top, held = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, vOf(Math.max(0, Math.min(high, n.clientY - top)), scale!, high))), by = 10 ** Math.floor(Math.log10((scale![1] - scale![0]) / 100)); value = written(id, t.modifier, { ...arg, number: Math.round(held / by) * by }); }
        tick = ticks;
        setKey(id, i, { ticks, value }, hold, list);
        drawChosen(); showTime();
      }, () => { drawChosen(); setTimeout(focusKey); });
    };
    el.onkeydown = (e) => {
      const by = e.altKey ? 1 : e.shiftKey ? 100 : 10;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeKey(id, i); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const ticks = Math.max(0, Math.min(periodOf(page.draft) ?? Infinity, k.ticks + (e.key === 'ArrowLeft' ? -by : by))); tick = ticks; setKey(id, i, { ticks }, 'keys'); drawChosen(); showTime(); focusKey(); } else if (scale && 'number' in arg && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); const step = ((scale[1] - scale[0]) / 100) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1); setKey(id, i, { value: written(id, t.modifier, { ...arg, number: Math.max(min ?? -Infinity, Math.min(max ?? Infinity, Number((arg.number + step).toPrecision(4)))) }) }, 'keys'); drawChosen(); showTime(); focusKey(); }
    };
    return [el];
  });
}
/** What an attribute is called in the language of the page. */
const aboutOf = (id: string) => named('dimension.attribute.', short(full(id)), '');
/** What can be put into a timeline in this version and is not there yet. */
const known = () => { const e = page.engine, has = new Set(tracksOf(page.draft).map(([k]) => full(k))); return Object.entries(e.data.raw.schema.disp[ATTRIBUTE]).filter(([k, ds]) => !k.startsWith('%') && !has.has('minecraft:' + k) && ds.some((d) => e.data.active(d)) && (e.data.registry('environment_attribute')?.has(k) ?? true)).map(([k]) => k).sort((a, b) => Number(b.startsWith('visual/')) - Number(a.startsWith('visual/')) || a.localeCompare(b)); };
let adding = false;
function drawLanes() {
  if (!area.isConnected || isClock(page)) return;
  lane = Math.max(160, area.clientWidth - 190);
  const all = tracksOf(page.draft), bad = new Set(page.issues.filter((i) => i.severity === 'error' && i.path[0] === 'tracks').map((i) => String(i.path[1])));
  const ruler = h('div', { class: 'tl-ruler', title: tr('timeline.rulerTip') }, ...marks().map((t) => { const el = h('span', {}, String(t)); el.style.left = `${xOf(t)}px`; return el; }));
  ruler.onpointerdown = seekFrom;
  ruler.ondblclick = () => look(undefined);
  const lines = h('div', { class: 'tl-lines' }, ...marks().map((t) => { const el = h('i', {}); el.style.left = `${xOf(t)}px`; return el; }));
  const rows: HTMLElement[] = [h('div', { class: 'tl-name tl-corner' }, 'Tracks'), ruler];
  if (hasMarkers()) {
    // Those that would lie on each other are below each other.
    const ends: number[] = [], level = new Map([...markersOf(page.draft)].sort((a, b) => a.ticks - b.ticks).map((m) => { const x = xOf(m.ticks), free = ends.findIndex((e) => e <= x), i = free < 0 ? ends.length : free; ends[i] = x + 20 + titled(m.id).length * 6.4; return [m.id, i] as const; }));
    const flags = h('div', { class: 'tl-lane tl-marks', title: tr('timeline.addMarkerTip') }, ...markersOf(page.draft).filter((m) => m.ticks >= range()[0] && m.ticks <= range()[1]).map((m) => {
      const is = !!chosen && 'marker' in chosen && chosen.marker === m.id, el = h('button', { type: 'button', class: `tl-mark${is ? ' chosen' : ''}`, title: `${m.id} · ${m.ticks}` }, h('span', {}, titled(m.id)));
      el.style.left = `${xOf(m.ticks)}px`; el.style.top = `${5 + 23 * level.get(m.id)!}px`;
      el.onpointerdown = (e) => {
        if (e.button) return;
        e.preventDefault(); e.stopPropagation();
        const from = laneX(e) - xOf(m.ticks), start = e.clientX, hold = `mark ${++holds}`;
        let moving = false;
        choose({ marker: m.id }); pause(); seek(m.ticks); focusKey();
        drag(e, (n) => { if (!moving && Math.abs(n.clientX - start) < 3) return; moving = true; const ticks = Math.min((periodOf(page.draft) ?? Infinity) - 1, snapped(tOf(laneX(n) - from), n.altKey)); tick = ticks; setMarker(m.id, { ...m, ticks }, hold); drawChosen(); showTime(); }, () => setTimeout(focusKey));
      };
      el.onkeydown = (e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); chosen = undefined; setMarker(m.id, undefined); drawChosen(); } };
      return el;
    }));
    flags.style.height = `${30 + 23 * Math.max(0, ends.length - 1)}px`;
    flags.ondblclick = (e) => { if (!(e.target as HTMLElement).closest('.tl-mark')) addMarker(snapped(tOf(laneX(e)), e.altKey)); };
    rows.push(h('div', { class: 'tl-name tl-marks-name', title: tr('timeline.markersTip') }, h('span', { class: 'grow' }, 'Time Markers'), h('button', { type: 'button', class: 'icon', title: tr('timeline.addMarker'), 'aria-label': tr('timeline.addMarker'), onclick: () => addMarker(now()) }, '+')), flags);
  }
  for (const [id, json] of all) {
    const t = trackOf(json), { kind } = attributeOf(id), is = !!chosen && 'track' in chosen && chosen.track === id, graph = kind === 'number', high = graph && open.get(id) ? TALL : ROW, canvas = h('canvas', {});
    const line = h('div', { class: `tl-lane${is ? ' chosen' : ''}`, 'data-lane': id, title: tr('timeline.laneTip') }, canvas, ...handles(id, t, high));
    line.style.height = canvas.style.height = `${high}px`;
    line.onpointerdown = (e) => { if (!is) choose({ track: id, key: nearest(t, tOf(laneX(e))) }); if (high === TALL) move(e, id); };
    if (high === TALL) {
      viewOf(id, t);
      line.classList.add('tl-graph');
      line.title = tr('timeline.graphTip');
      const fit = h('button', { type: 'button', class: 'tl-fit', title: tr('timeline.fit'), 'aria-label': tr('timeline.fit'), onclick: () => { views.delete(id); look(undefined); } }, '⤢');
      fit.onpointerdown = fit.ondblclick = (e: Event) => e.stopPropagation();
      line.append(h('div', { class: 'tl-axis' }), fit);
    }
    line.ondblclick = (e) => { if (!(e.target as HTMLElement).closest('.tl-key')) addKey(id, snapped(tOf(laneX(e)), e.altKey)); };
    const name = h('div', { class: `tl-name tl-row${is ? ' chosen' : ''}${bad.has(id) ? ' has-error' : ''}`, title: [aboutOf(id), id].filter(Boolean).join('\n') },
      graph ? h('button', { type: 'button', class: 'tl-fold', 'aria-expanded': String(high === TALL), title: high === TALL ? tr('component.collapse') : tr('component.expand'), 'aria-label': high === TALL ? tr('component.collapse') : tr('component.expand'), onclick: () => { open.set(id, high !== TALL); drawLanes(); } }, high === TALL ? '▾' : '▸') : h('span', { class: 'tl-fold' }),
      h('button', { type: 'button', class: 'tl-pick', onclick: () => choose({ track: id, key: nearest(t, tick) }) }, h('i', { class: `tl-sign ${kind}` }), h('span', {}, h('strong', {}, titled(id)), h('small', { 'data-value': id }))),
      h('button', { type: 'button', class: 'icon danger', title: tr('timeline.removeTrack'), 'aria-label': tr('timeline.removeTrack'), onclick: () => removeTrack(id) }, '✕'));
    name.style.setProperty('--hue', kind === 'number' ? hue(id) : 'var(--fg)');
    rows.push(name, line);
    paint(canvas, id, t, high);
  }
  const field = adding ? h('div', { class: 'field-of tl-new' }, combo('', () => known().map((v) => { return { value: v.replace(/^.*\//, ''), hint: [v.split('/')[0], aboutOf(v)].filter(Boolean).join(' · ') }; }), { placeholder: tr('dimension.searchAttributes'), 'aria-label': tr('timeline.addTrack'), onvalue: (v: string, done: boolean) => { if (!done) return; adding = false; const name = v.trim().replace(/^minecraft:/, ''), id = known().find((k) => k === name || k.endsWith('/' + name)); if (id) addTrack(id); setTimeout(drawLanes); } })) : undefined;
  if (field) field.addEventListener('focusout', () => setTimeout(() => { if (adding && !area.querySelector('.tl-new')?.contains(document.activeElement)) { adding = false; drawLanes(); } }));
  if (field) field.addEventListener('keydown', (e) => { if (e.key === 'Escape') { adding = false; setTimeout(drawLanes); } });
  rows.push(h('div', { class: 'tl-name tl-add' }, field ?? h('button', { type: 'button', onclick: () => { adding = true; drawLanes(); setTimeout(() => area.querySelector<HTMLInputElement>('.tl-new input')?.focus()); } }, '+ ' + tr('timeline.addTrack'))), h('div', { class: 'tl-lane tl-none' }));
  const focus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.key : undefined;
  area.replaceChildren(lines, ...rows, head);
  if (focus) [...area.querySelectorAll<HTMLElement>('.tl-key')].find((x) => x.dataset.key === focus)?.focus({ preventScroll: true });
  showTime();
}
/** The graph goes with the mouse; its numbers, taken hold of, are pulled apart or pushed together. */
function move(e: PointerEvent, id: string) {
  const start = [e.clientX, e.clientY], [lo, hi] = views.get(id)!, [a, b] = range(), axis = !!(e.target as HTMLElement).closest('.tl-axis');
  let moving = false;
  drag(e, (n) => {
    const dx = n.clientX - start[0], dy = n.clientY - start[1];
    if (!moving && Math.hypot(dx, dy) < 3) return;
    moving = true;
    if (axis) { views.set(id, [lo, hi]); zoomValues(id, Math.exp(dy * 0.01), (lo + hi) / 2); drawLanes(); return; }
    const up = (dy / TALL) * (hi - lo), on = (dx / (lane - 2 * PAD)) * (b - a);
    views.set(id, [lo + up, hi + up]);
    look([a - on, b - on]);
  });
}
const nearest = (t: Track, at: number) => t.keys.reduce((best, k, i) => (Math.abs(k.ticks - at) < Math.abs(t.keys[best].ticks - at) ? i : best), 0);

// ---- what is chosen ---------------------------------------------------------------------------------------------

const line = (name: string, about: string | undefined, ...content: (HTMLElement | undefined)[]) => h('div', { class: 'dim-field field-of' }, h('div', { class: 'dim-label', title: about }, h('span', {}, name)), ...content);
function ticksField(value: number, max: number, path: Path, set: (t: number) => void): HTMLElement {
  const f = h('input', { type: 'text', inputMode: 'numeric', class: 'number', value: String(value), 'aria-label': 'Time', 'data-path': JSON.stringify(path) }), about = h('small', { class: 'hint' }, clockOf(value));
  f.oninput = () => { const v = Number(f.value), ok = /^\d+$/.test(f.value.trim()) && v <= max; f.classList.toggle('invalid', !ok); if (ok) { about.textContent = clockOf(v); set(v); } };
  return h('div', { class: 'row-inline' }, f, about);
}
/** The way from one keyframe to the next, as a picture; the two points of one's own curve can be dragged. */
function curvePicture(ease: Val, set: (points: number[], hold: string) => void): HTMLElement {
  const NS = 'http://www.w3.org/2000/svg', el = (tag: string, a: Record<string, string | number>) => { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) x.setAttribute(k, String(v)); return x; };
  const own = curveOf(ease), of = easing(ease), X = (v: number) => 20 + v * 160, Y = (v: number) => 110 - v * 80, svg = el('svg', { viewBox: '0 0 200 140', class: 'tl-curve' }) as SVGSVGElement;
  const step = ease === 'constant', d = step ? `M${X(0)} ${Y(0)}H${X(1)}V${Y(1)}` : Array.from({ length: 101 }, (_, i) => `${i ? 'L' : 'M'}${X(i / 100).toFixed(1)} ${Y(of(i / 100)).toFixed(1)}`).join('');
  svg.append(el('path', { d: `M${X(0)} ${Y(0)}H${X(1)}M${X(0)} ${Y(1)}H${X(1)}`, class: 'axis' }), el('path', { d, class: 'way' }));
  if (own) for (const i of [0, 2]) {
    const dot = el('circle', { cx: X(own[i]), cy: Y(own[i + 1]), r: 6 }), hold = `curve ${++holds}`;
    svg.append(el('path', { d: `M${X(i ? 1 : 0)} ${Y(i ? 1 : 0)}L${X(own[i])} ${Y(own[i + 1])}`, class: 'arm' }), dot);
    (dot as SVGElement).addEventListener('pointerdown', (e) => { const p = e as PointerEvent, box = svg.getBoundingClientRect(); p.preventDefault(); drag(p, (n) => { const next = [...own], r = (v: number) => Math.round(v * 1000) / 1000; next[i] = r(Math.max(0, Math.min(1, (((n.clientX - box.left) / box.width) * 200 - 20) / 160))); next[i + 1] = r(Math.max(-1, Math.min(2, (110 - ((n.clientY - box.top) / box.height) * 140) / 80))); own.splice(0, 4, ...next); set(next, hold); }); });
  }
  const box = h('div', { class: 'tl-curve-box' });
  box.append(svg);
  return box;
}
function drawChosen() {
  if (isClock(page)) return;
  const c = chosen, issues = (path: Path) => { const own = page.issues.filter((i) => same(i.path.slice(0, path.length), path)); return own.slice(0, 3).map((i) => h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon' }, i.severity === 'error' ? '✖' : '▲'), h('span', { class: 'grow' }, ...rich(i.message)))); };
  if (c && 'marker' in c) {
    const m = markersOf(page.draft).find((x) => x.id === c.marker);
    if (m) {
      const id = h('input', { type: 'text', spellcheck: false, value: m.id, 'aria-label': 'ID' }), fresh = () => { const v = full(id.value.trim()); return ID.test(v) && (v === full(m.id) || !markersOf(page.draft).some((x) => full(x.id) === v)); };
      id.oninput = () => id.classList.toggle('invalid', !fresh());
      id.onchange = () => { if (!fresh()) { id.value = m.id; id.classList.remove('invalid'); return; } const to = full(id.value.trim()); if (to === m.id) return; chosen = { marker: to }; setMarker(m.id, { ...m, id: to }); drawChosen(); };
      const shown = h('input', { type: 'checkbox', checked: m.shown, onchange: () => setMarker(m.id, { ...m, shown: shown.checked }) });
      inspector.replaceChildren(h('h3', {}, 'Time Marker'), line('ID', undefined, id), line('Time (ticks)', undefined, ticksField(m.ticks, (periodOf(page.draft) ?? Infinity) - 1, ['time_markers', m.id], (t) => { tick = t; setMarker(m.id, { ...m, ticks: t }, 'mark time'); showTime(); })),
        h('label', { class: 'round-check', title: tr('timeline.showTip') }, shown, 'Show in Commands'), h('p', { class: 'hint tl-command' }, h('code', {}, `/time ${full(String(page.draft.clock ?? 'minecraft:overworld')) === 'minecraft:overworld' ? '' : `of ${short(String(page.draft.clock))} `}set ${short(m.id)}`)), ...issues(['time_markers', m.id]),
        h('button', { type: 'button', class: 'tl-delete', onclick: () => { chosen = undefined; setMarker(m.id, undefined); drawChosen(); } }, tr('timeline.removeMarker')));
      return;
    }
  }
  const at = c && 'track' in c && isObj(page.draft.tracks) && isObj(page.draft.tracks[c.track]) ? c : undefined;
  if (!at) { inspector.replaceChildren(h('h3', {}, 'Keyframe'), h('p', { class: 'hint' }, tr('timeline.nothing'))); return; }
  const id = at.track, json = trackJson(id), t = trackOf(json), i = Math.min(at.key, t.keys.length - 1), k = t.keys[i], { kind } = attributeOf(id), base: Path = ['tracks', id, 'keyframes', i];
  const parts: (HTMLElement | undefined)[] = [h('h3', {}, 'Keyframe'), line('Track', id, h('output', {}, titled(id)))];
  if (k) {
    const ref = refAt([...base, 'value']);
    parts.push(line('Time (ticks)', undefined, ticksField(k.ticks, periodOf(page.draft) ?? Infinity, [...base, 'ticks'], (v) => {
      tick = v;
      const at = setKey(id, i, { ticks: v }, 'time');
      showTime();
      // It is another one of the list now: its fields are for that place, and one types on.
      if (at !== i) { const caret = (document.activeElement as HTMLInputElement).selectionStart; drawChosen(); const f = inspector.querySelector<HTMLInputElement>('input.number')!; f.focus(); f.setSelectionRange(caret, caret); }
    })),
      line('Value', undefined, h('div', { class: `tl-value${kind === 'color' && typeof k.value === 'string' ? ' plain' : ''}`, 'data-field': JSON.stringify([...base, 'value']) }, ref ? form(page.host, ref, [...base, 'value']) : undefined)));
  }
  // Both are of the whole track: the game has them once for all its keyframes.
  if (kind !== 'discrete') {
    const own = curveOf(json.ease as Val), pick = h('select', { 'aria-label': 'Interpolation' }, ...EASES.map((e) => h('option', { value: e }, titled(e))), h('option', { value: 'cubic_bezier' }, 'Cubic Bezier')), put = (ease: Val, hold?: string) => { const { ease: _, ...rest } = trackJson(id); setTrack(id, ease === 'linear' ? rest : { ...rest, ease }, hold); drawChosen(); };
    pick.value = own ? 'cubic_bezier' : typeof t.ease === 'string' ? t.ease.replace(/^minecraft:/, '') : 'linear';
    pick.onchange = () => put(pick.value === 'cubic_bezier' ? { cubic_bezier: CURVE } : pick.value);
    parts.push(line('Interpolation', tr('timeline.easeTip'), pick, curvePicture(t.ease, (p, hold) => put({ cubic_bezier: p }, hold)),
      own ? h('div', { class: 'tl-points' }, ...own.map((v, n) => { const f = h('input', { type: 'text', inputMode: 'decimal', value: String(v), 'aria-label': ['x1', 'y1', 'x2', 'y2'][n], title: ['x1', 'y1', 'x2', 'y2'][n] }); f.onchange = () => { const x = Number(f.value); if (!f.value.trim() || !Number.isFinite(x) || (n % 2 === 0 && (x < 0 || x > 1))) { f.value = String(v); return; } put({ cubic_bezier: own.map((o, m) => (m === n ? x : o)) }); }; return f; })) : undefined));
  }
  const mods = modifiersOf(id);
  if (mods.length > 1) {
    const pick = h('select', { 'aria-label': 'Modifier', 'data-path': JSON.stringify(['tracks', id, 'modifier']) }, ...mods.map((m) => h('option', { value: m }, titled(m))));
    pick.value = t.modifier;
    pick.onchange = () => { views.delete(id); const { modifier: _, ...rest } = trackJson(id); setTrack(id, { ...rest, ...(pick.value === 'override' ? {} : { modifier: pick.value }), keyframes: ((rest.keyframes ?? []) as Obj[]).map((x) => ({ ...x, value: refit(id, t.modifier, pick.value, x.value as Val) })) }); drawChosen(); };
    parts.push(line('Modifier', tr('timeline.modifierTip'), pick));
  }
  parts.push(...issues(['tracks', id]), k ? h('button', { type: 'button', class: 'tl-delete', onclick: () => removeKey(id, i) }, tr('timeline.removeKey')) : undefined);
  inspector.replaceChildren(...parts.filter((x): x is HTMLElement => !!x));
}
function modifiersOf(id: string): string[] {
  const ref = refAt(['tracks', id]), r = ref && page.engine.resolve(ref, trackJson(id)), f = r?.kind === 'struct' ? (r as Extract<Resolved, { kind: 'struct' }>).fields.find((x) => x.key === 'modifier') : undefined, m = f && page.engine.resolve(f.type, trackJson(id).modifier);
  return m?.kind === 'enum' ? ['override', ...m.values.map((v) => String(v.value)).filter((v) => v !== 'override')] : [];
}

// ---- below the lanes: how long it is, and where it is ----------------------------------------------------------

function drawFoot() {
  const period = periodOf(page.draft), loops = h('input', { type: 'checkbox', checked: period !== undefined }), many = h('input', { type: 'text', inputMode: 'numeric', class: 'number', value: String(period ?? ''), disabled: period === undefined, 'aria-label': 'Period', 'data-path': '["period_ticks"]' });
  const put = (v: number | undefined) => { const { period_ticks: _, ...rest } = page.draft; seen = undefined; change(v === undefined ? rest : { ...page.draft, period_ticks: v }, 'period'); };
  loops.onchange = () => { put(loops.checked ? lengthOf(page.draft) : undefined); drawFoot(); };
  many.oninput = () => { const v = Number(many.value), ok = /^\d+$/.test(many.value.trim()) && v >= 1; many.classList.toggle('invalid', !ok); if (ok) put(v); };
  const clock = refAt(['clock']), tags = tagsNow(), id = full(page.id);
  const lists = [...WORLDS.map(([w, n]) => [TAGS[w] as string, n] as const), [UNIVERSAL, 'All'] as const].map(([tag, name]) => {
    const is = membersOf(tags, tag).includes(id), byGame = is && membersOf(Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, v.slice(0, 1)])), tag).includes(id) && id.startsWith('minecraft:') && !packs?.tags[tag]?.some((f) => f.replace === true);
    // One that is in the tag through another one is taken out there.
    const through = is && !(tags[tag] ?? []).some((f) => Array.isArray(f.values) && f.values.some((v) => full(String(isObj(v) ? v.id : v)) === id));
    const box = h('input', { type: 'checkbox', checked: is, disabled: byGame || through || !packs, onchange: () => { box.disabled = true; page.send({ type: 'listTimeline', tag, id, on: box.checked }); } });
    return h('span', { class: 'tl-list' }, h('label', { class: 'round-check', title: '#' + tag }, box, name), packs?.tags[tag] ? h('button', { type: 'button', class: 'icon goto', title: tr('component.editInTagER'), 'aria-label': tr('component.editInTagER'), onclick: () => page.send({ type: 'openTag', tag }) }, '↗') : undefined);
  });
  foot.replaceChildren(h('div', { class: 'tl-line' }, h('label', { class: 'round-check', title: tr('timeline.loopTip') }, loops, 'Loop'), h('label', { class: 'field-of', title: tr('timeline.periodTip') }, 'Period', many, h('small', { class: 'hint' }, 'ticks'))),
    ...(clock ? [h('div', { class: 'tl-line field-of tl-clock', 'data-field': '["clock"]' }, h('span', { title: tr('timeline.clockTip') }, 'Clock'), form(page.host, clock, ['clock']))] : []),
    h('div', { class: 'tl-line' }, h('span', { title: tr('timeline.listTip') }, 'Dimensions'), ...lists));
}

// ---- the preview -------------------------------------------------------------------------------------------------

const canvas = h('canvas', { class: 'tl-scene' }), badge = h('div', { class: 'tl-badge' }), slider = h('input', { type: 'range', min: '0', step: '1', class: 'tl-time', 'aria-label': 'Time' }), told = h('strong', {}), playButton = h('button', { type: 'button', class: 'tl-play' }), labels = h('div', { class: 'tl-labels' }), times = h('div', { class: 'tl-times' }), worlds = h('div', { class: 'segments', role: 'radiogroup' }), speedOf = h('input', { type: 'text', inputMode: 'numeric', class: 'number', 'aria-label': 'Speed' }), about = h('p', { class: 'hint' });
/** Whether the other timelines of the dimension are in the picture too, as in the game. */
let along = true;
const others = h('input', { type: 'checkbox', checked: true, onchange: () => { along = others.checked; showTime(); } }), speedLine = h('label', { class: 'field-of tl-speed' }, 'Speed', speedOf, h('small', { class: 'hint' }, 'ticks/s')), othersLine = h('label', { class: 'round-check' }, others, 'Other Timelines');
const side = h('section', { class: 'tl-preview' }, h('div', { class: 'tl-title' }, h('h2', {}, 'Environment Preview'), worlds), h('div', { class: 'tl-stage' }, canvas, badge), h('div', { class: 'tl-line' }, playButton, h('span', { class: 'grow' }, 'Time'), told), slider, labels, times, h('div', { class: 'tl-line' }, speedLine, othersLine), about);
const TIMES: [string, number][] = [['Sunrise', 0], ['Noon', 6000], ['Sunset', 12000], ['Midnight', 18000]];
/** A whole period takes twenty seconds, if one says nothing else. */
const speedNow = () => speed ?? Math.max(20, Math.round(length() / 20));
slider.oninput = () => { pause(); seek(Number(slider.value)); };
speedOf.oninput = () => { const v = Number(speedOf.value), ok = /^\d+$/.test(speedOf.value.trim()) && v >= 1; speedOf.classList.toggle('invalid', !ok); if (ok) speed = v; };
playButton.onclick = () => (playing ? pause() : play());
let at = 0;
function pause() { if (!playing) return; playing = false; showPlay(); }
function play() { playing = true; at = 0; if (tick >= length() && periodOf(page.draft) === undefined) tick = 0; showPlay(); requestAnimationFrame(step); }
function step(time: number) {
  if (!playing) return;
  // Not more than a tenth of a second at once: a tab in the background goes on where it was.
  const by = at ? Math.min(0.1, (time - at) / 1000) * speedNow() : 0, end = length();
  at = time;
  tick += by;
  if (tick >= end) { if (periodOf(page.draft) !== undefined) tick %= end; else { tick = end; pause(); } }
  showTime();
  requestAnimationFrame(step);
}
function showPlay() { playButton.textContent = playing ? '❚❚' : '▶'; playButton.title = playing ? tr('timeline.pause') : tr('timeline.play'); playButton.setAttribute('aria-label', playButton.title); }
document.addEventListener('keydown', (e) => { if (e.key !== ' ' || e.ctrlKey || e.metaKey || !page || isClock(page) || (e.target as HTMLElement).closest('input, select, textarea, button:not(.tl-key, .tl-mark), summary, [contenteditable]')) return; e.preventDefault(); if (playing) pause(); else play(); });

let drawn = 0;
function showScene() {
  if (drawn) return;
  drawn = requestAnimationFrame(() => {
    drawn = 0;
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * dpr), high = Math.round(r.height * dpr);
    if (!w || !high) return;
    if (canvas.width !== w || canvas.height !== high) { canvas.width = w; canvas.height = high; }
    drawScene(canvas.getContext('2d')!, w, high, worldNow(), valuesNow(), typeNow(), pictures, tick);
  });
}
/** All that follows the time. */
function showTime() {
  const end = length(), t = now(), day = Math.floor(t / DAY), period = periodOf(page.draft);
  if (tick > end) tick = end;
  const [a, b] = range(), x = xOf(tick);
  head.style.left = `${190 + x}px`;
  head.hidden = tick < a || tick > b;
  slider.max = String(end); slider.value = String(t);
  slider.style.setProperty('--part', `${(t / end) * 100}%`);
  badge.textContent = `${t} ticks · ${clockOf(t)}${end > DAY ? ` · Day ${day + 1}` : ''}`;
  told.textContent = `${t} ticks`;
  for (const el of times.children) (el as HTMLElement).setAttribute('aria-pressed', String(t % DAY === Number((el as HTMLElement).dataset.time)));
  for (const el of area.querySelectorAll<HTMLElement>('[data-value]')) { const id = el.dataset.value!, json = (page.draft.tracks as Obj | undefined)?.[id]; if (isObj(json)) { const { kind } = attributeOf(id), v = sample(kind, trackOf(json), period, t); el.textContent = said(id, v); el.closest<HTMLElement>('.tl-name')!.querySelector<HTMLElement>('.tl-sign.color')?.style.setProperty('--now', colorAt(v)); } }
  showScene();
}
function drawPreview() {
  const end = length();
  about.textContent = tr('timeline.illustrative'); speedLine.title = tr('timeline.speedTip'); othersLine.title = tr('timeline.othersTip');
  worlds.replaceChildren(...WORLDS.map(([w, n]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(worldNow() === w), onclick: () => { world = w; drawPreview(); } }, n)));
  labels.replaceChildren(...(end === DAY ? [...TIMES.map(([n]) => n), 'Sunrise'] : [0, 1, 2, 3, 4].map((i) => String(Math.round((end * i) / 4)))).map((n) => h('span', {}, n)));
  times.replaceChildren(...TIMES.map(([n, t]) => h('button', { type: 'button', 'data-time': String(t), disabled: t > end, onclick: () => { pause(); const to = Math.floor(now() / DAY) * DAY + t; seek(to > end ? t : to); } }, n)));
  if (speedOf !== document.activeElement) speedOf.value = String(speedNow());
  showPlay();
  showTime();
}

// ---- a world clock -----------------------------------------------------------------------------------------------

/** It has nothing to set: what goes by it is shown. */
function drawClock(body: HTMLElement) {
  const id = full(page.id), all = [...new Set([...presetNames(game, page.version).map((n) => 'minecraft:' + n), ...Object.keys(packs?.timelines ?? {})])].map((x) => [x, jsonOf(x)] as const).filter(([, j]) => isObj(j) && full(String(j.clock ?? '')) === id);
  body.className = 'clock';
  body.replaceChildren(h('h2', {}, 'World Clock'), h('p', { class: 'hint' }, tr('timeline.clockAbout')), h('p', {}, h('code', {}, `/time of ${short(id)} set 0`)), h('h3', {}, 'Timelines'),
    ...(all.length ? all.map(([x, j]) => h('div', { class: 'copy-line' }, h('code', {}, x), h('span', { class: 'hint' }, `${periodOf(j!) ?? '∞'} ticks`), h('button', { type: 'button', class: 'secondary textER', onclick: () => page.send({ type: 'openTimeline', id: x }) }, tr('component.editIn', 'TimelinER')))) : [h('p', { class: 'hint' }, tr('timeline.noTimelines'))]));
}

// ---- the page ------------------------------------------------------------------------------------------------------

/** One of the game without the time markers that it has itself already: the game takes each of them once for a clock. */
function ownMarkers(json: Obj): Obj {
  const others = othersMarkers(), { time_markers: all, ...rest } = json, kept = Object.entries(isObj(all) ? all : {}).filter(([k]) => !others[full(k)]);
  return kept.length ? { ...json, time_markers: Object.fromEntries(kept) as Obj } : rest;
}
const picker = presetPicker({ files: () => game, version: () => page.version, json: () => page.draft, choose: (json) => { chosen = undefined; seen = undefined; views.clear(); open.clear(); page.change(ownMarkers(json)); }, label: titled });
const left = h('section', { class: 'tl-left' }, h('div', { class: 'tl-editor' }, scroller, inspector), foot);
const keep = (v: string) => { try { localStorage.setItem('timeline.share', v); } catch { /* Only for now then. */ } }, kept = () => { try { return localStorage.getItem('timeline.share') ?? ''; } catch { return ''; } };
const share = (part: string) => document.getElementById('body')!.style.setProperty('--left', part || '64%');
const bar = divider((part) => { const v = part === null ? '' : `${(part * 100).toFixed(2)}%`; keep(v); share(v); });
new ResizeObserver(() => { if (page && !dragging) drawLanes(); }).observe(scroller);
new ResizeObserver(() => { if (page) showScene(); }).observe(canvas);

function draw(shell: Shell, body: HTMLElement) {
  page = shell;
  if (!asked) { asked = true; shell.send({ type: 'timelineFiles' }); }
  if (isClock(shell)) { drawClock(body); return; }
  if (picturesFor !== shell.version) { picturesFor = shell.version; shell.send({ type: 'skyPictures', version: shell.version }); }
  picker.show();
  // After an undo what was chosen may be gone.
  if (chosen && 'track' in chosen) { const json = isObj(shell.draft.tracks) ? shell.draft.tracks[chosen.track] : undefined; if (!isObj(json)) chosen = undefined; else chosen = { track: chosen.track, key: Math.max(0, Math.min(chosen.key, keysOf(json).length - 1)) }; }
  if (!chosen && tracksOf(shell.draft).length) chosen = { track: (tracksOf(shell.draft).find(([k]) => short(full(k)) === 'visual/sky_color') ?? tracksOf(shell.draft).find(([k]) => attributeOf(k).kind === 'color') ?? tracksOf(shell.draft)[0])[0], key: 0 };
  if (chosen && 'track' in chosen && !open.has(chosen.track)) open.set(chosen.track, true);
  body.className = 'timeline';
  if (!left.isConnected) { body.replaceChildren(picker.el, left, bar, side); share(kept()); }
  const top = scroller.scrollTop, focus = document.activeElement instanceof HTMLElement && inspector.contains(document.activeElement) ? document.activeElement.dataset.path : undefined;
  drawLanes(); drawChosen(); drawFoot(); drawPreview();
  scroller.scrollTop = top;
  if (focus) [...inspector.querySelectorAll<HTMLElement>('[data-path]')].find((x) => x.dataset.path === focus)?.focus({ preventScroll: true });
}
worldPage({
  resource: (shell) => (isClock(shell) ? 'world_clock' : 'timeline'),
  start: (shell) => (isClock(shell) ? {} : { ...(compareVersions(shell.version, '26.1') >= 0 ? { clock: 'minecraft:overworld' } : {}), period_ticks: DAY, tracks: {} }),
  draw,
  // The fields stay as they are while something is typed: the lanes and the picture follow.
  follow(shell) { page = shell; if (isClock(shell)) return; picker.show(); drawLanes(); drawPreview(); },
  problems: (shell) => {
    page = shell;
    if (isClock(shell)) return [];
    return problemsOf(shell.draft, othersMarkers()).map((p): Issue => ({ path: p.path, severity: 'error', code: p.kind, message: p.kind === 'order' ? tr('timeline.order') : p.kind === 'crowd' ? tr('timeline.crowd', p.more[0]) : p.kind === 'period' ? tr('timeline.late', p.more[0]) : tr('timeline.markerTwice', ...p.more) }));
  },
  reveal: (path) => { if (path[0] === 'tracks' && path[1] !== undefined) chosen = { track: String(path[1]), key: path[2] === 'keyframes' ? num(path[3] as Val) ?? 0 : 0 }; if (path[0] === 'time_markers' && path[1] !== undefined) chosen = { marker: String(path[1]) }; },
  receive(m, shell) {
    if (m.type === 'timelineFiles') { packs = { timelines: m.timelines, tags: m.tags }; shell.recheck(); if (isClock(shell)) drawClock(document.getElementById('body')!); else { drawFoot(); drawPreview(); } }
    if (m.type === 'stale' && (m.kind === 'timelines' || m.kind === 'timelineTags') && !(m.kind === 'timelines' && m.id === full(shell.id))) shell.send({ type: 'timelineFiles' });
    if (m.type === 'skyPictures') void Promise.all([image(m.sun), ...Object.entries(m.moons as Record<string, TextureData>).map(async ([k, v]) => [k, await image(v)] as const)]).then(([sun, ...moons]) => { pictures = { sun: sun as HTMLImageElement | undefined, moons: Object.fromEntries((moons as (readonly [string, HTMLImageElement | undefined])[]).filter((x): x is readonly [string, HTMLImageElement] => !!x[1])) }; showScene(); });
  },
});
