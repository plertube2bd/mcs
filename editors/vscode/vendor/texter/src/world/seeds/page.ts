/** The page of World AnalyzER: World RenderER shows the world of a seed, and Seed ReversER finds the seeds that have what is asked for, each of which can be looked at there. */
import { isDelete } from '../../item/webview/keys.ts';
import { setTexts, tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Obj } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { barOf } from '../feature/fields.ts';
import { biomeColor } from '../realm/colors.ts';
import { Climates } from '../realm/climate.ts';
import { worldSeed } from '../structure/random.ts';
import { read, rings, roomFor, spots } from '../structure/spread.ts';
import { coordinate } from '../webview/coordinate.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { paces, walk } from '../webview/walk.ts';
import { CAGED, HEIGHTS, keysOf, PLACES } from './pillars.ts';
import { bitsOf, isPlan, isRandom, longest, seedBits, type Pace, planOf, type Plan } from './crack.ts';
import { Growth } from './features.ts';
import type { Ask, ToPage, WorldFiles } from './protocol.ts';
import { EMPTY, resolver, type Resolved } from './resolver.ts';
import { renderView, type Frame, type Mark } from './render.ts';
import { Biomes, Search, type Filter, type Found, type SeedWorld, fits } from './search.ts';
import { allDimensions, biomesIn, biomesOf, biomeTags, dimensionsOf, worldOf } from './world.ts';
import { Shelf } from '../feature/view.ts';
import { Skins } from '../chunks/skins.ts';
import { placeIn } from './place.ts';
import { readConditions, writeConditions } from './conditions.ts';
import { STRIDE } from './compare.ts';
import { converter } from './convert.ts';
import { copied, copyButton } from './copy.ts';
import { countOf, needOf, Nearly, type Near } from './nearly.ts';
import SOURCE from './worker.ts?worker';

declare function acquireVsCodeApi(): { postMessage(m: unknown): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
/** A filter as it is written here: biomes may be tags, and it may not be ready yet. */
type Row = { kind: 'structure' | 'biome' | 'feature' | 'slime' | 'pillars'; /** Of the pillars of the End. */ heights?: (number | null)[]; id: string; ids: string[]; x: number; z: number; radius: number; y?: number; not: boolean };
type Tab = 'render' | 'reverse' | 'resolve';
interface State { rows: Row[]; /** Which share of the conditions others have to have to be shown, in percent. */ least?: number; dimension: string; from: string; many: number; /** Whether the world was made with structures, as the game asks when one is made. */ built: boolean; /** Whether no seed was written for it, so that the game made one itself. */ random?: boolean; /** The one that is shown. */ seed: string; /** What Coordinate ResolvER has. */ turns?: Resolved; tab: Tab; /** What was found before, the last first: another search begins with these. */ pool: string[] }
const fresh = (kind: Row['kind']): Row => ({ kind, id: kind === 'feature' ? 'minecraft:patch_pumpkin' : 'minecraft:village_plains', ids: kind === 'biome' ? ['minecraft:plains'] : [], x: 0, z: 0, radius: kind === 'structure' ? 4 : kind === 'feature' ? 8 : 0, not: false, ...(kind === 'pillars' ? { heights: HEIGHTS.map(() => null) } : {}) });
let state: State = { rows: [fresh('structure')], dimension: 'minecraft:overworld', from: '0', many: 20, built: true, seed: '0', tab: 'render', pool: [] }, files: WorldFiles, version = '', versions: string[] = [], world: SeedWorld | undefined, worldAt = 0;
const kept = vscode.getState()?.state as State | undefined;
if (kept && Array.isArray(kept.rows)) state = { ...state, ...kept };
state.turns = { ...EMPTY, cells: [], ...state.turns };
let shown = state.seed, tab: Tab = state.tab;
/** The world that is open, and the files of the workspace, which come back after it. */
let saved: string | undefined, ownFiles: WorldFiles;
/** The files there were so far, each set with a number of its own: with the same ones a world is the same. */
const fileSets = new Map<string, boolean>(), filed: { of?: WorldFiles; by: string; n: number } = { by: '', n: 0 };
const save = () => vscode.setState({ state });
function keep(name: string, value?: string): string | null { try { if (value !== undefined) localStorage.setItem('seeds.' + name, value); return localStorage.getItem('seeds.' + name); } catch { return null; } }
const button = (cls: string, name: string, onclick: () => void, ...content: (Node | string)[]) => { const b = h('button', { type: 'button', class: cls, title: name, 'aria-label': name, onclick }); b.append(...content); return b; };

// ---- the search --------------------------------------------------------------------------------------------

let workers: Worker[] = [], run = 0, running = false, found: Found[] = [], /** What the others have of what is asked, and those of them that are shown. */ store: Nearly | undefined, nearly: Near[] = [], checked = 0, began = 0, trouble = '', first = false, lasted = 0;
/** The search among the seeds that were found before: how many there are, how many of them fit, and how many processors are still at it. */
let earlier = { of: 0, fit: new Set<string>(), left: 0 };
const POOL = 2000;
/** The search of before: what was asked for, how far each processor came, and which seeds do not fit. With more conditions these do not fit either, and are not looked at again. */
let past = { by: '', filters: [] as string[], next: [] as string[], not: new Set<string>() };
const filtersOf = (): Filter[] => state.rows.map((r): Filter => { const at = { x: r.x, z: r.z, radius: r.radius, not: r.not }; return r.kind === 'structure' ? { ...at, kind: 'structure', id: full(r.id) } : r.kind === 'biome' ? { ...at, kind: 'biome', ids: biomesOf(r.ids, files, version), ...(r.y === undefined ? {} : { y: r.y }) } : r.kind === 'feature' ? { ...at, kind: 'feature', id: full(r.id) } : r.kind === 'pillars' ? { ...at, not: false, kind: 'pillars', heights: r.heights ?? HEIGHTS.map(() => null) } : { ...at, kind: 'slime' }; });
/** Where a filter looks, in blocks: from where to where, and the middle with its radius. */
const areaOf = (r: Row) => (r.kind === 'feature' ? { x0: r.x - r.radius, x1: r.x + r.radius + 1, z0: r.z - r.radius, z1: r.z + r.radius + 1, x: r.x + 0.5, z: r.z + 0.5, far: r.radius } : { x0: (r.x - r.radius) * 16, x1: (r.x + r.radius + 1) * 16, z0: (r.z - r.radius) * 16, z1: (r.z + r.radius + 1) * 16, x: r.x * 16 + 8, z: r.z * 16 + 8, far: r.radius * 16 });
const KINDS = ['structure', 'biome', 'feature', 'slime', 'pillars'] as const, namesNow = (): Record<Row['kind'], string> => ({ structure: tr('seed.structure'), biome: tr('seed.biome'), feature: tr('seed.feature'), slime: tr('seed.slime'), pillars: tr('seed.pillars') });
/** Why nothing can be found, for each filter. */
function problemOf(r: Row): string {
  if (!world) return '';
  if (r.kind === 'pillars') return !r.heights?.some((v) => v !== null) ? tr('seed.pillarsNone') : keysOf(r.heights).length ? '' : tr('seed.pillarsNever');
  if (r.kind === 'structure' && !state.built) return r.not ? '' : tr('seed.noStructures');
  if (r.kind === 'structure' && !world.sets.some((s) => s.entries.some((e) => e.id === full(r.id)))) return tr('seed.noSet', short(full(r.id)));
  if (r.kind === 'structure' && !r.not && !world.sets.some((s) => s.entries.some((e) => e.id === full(r.id)) && roomFor(read(s.placement), r.x, r.z, Math.min(200, r.radius)))) return tr('seed.noRoom');
  if (r.kind === 'feature' && !world.rare[full(r.id)]) return tr('seed.notRare', short(full(r.id)));
  if (r.kind === 'biome') { const ids = biomesOf(r.ids, files, version), there = new Set(biomesIn(world)); if (!ids.length) return tr('seed.noBiome'); if (!r.not && !ids.some((x) => there.has(x))) return tr('seed.notHere', ids.map(short).slice(0, 3).join(', ')); }
  return '';
}
/** What part of the seeds that are looked at whole should be as asked, and how many of these there were. */
let odds = 0, tests = 0, spent = [0, 0, 0, 0], teller: Worker | undefined;
let source = '';
const hand = () => new Worker((source ||= URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }))));
/** One that counts, beside those that look. */
function counter(): Worker { if (!teller) { teller = hand(); teller.onmessage = ({ data }) => { if (data.key === undefined) take(data); else { shares.set(data.key, data.share); if (told?.asked.includes(data.key)) { told.by = ''; meterNow(true); } } }; } return teller; }
/** What part of the seeds has a biome at a place, for those that were asked for. */
const shares = new Map<string, number>();
function hands(): Worker[] {
  if (workers.length) return workers;
  const many = Math.max(1, Math.min(16, (navigator.hardwareConcurrency || 4) - 2));
  workers = Array.from({ length: many }, () => { const w = hand(); w.onmessage = ({ data }) => take(data); w.onerror = (e) => { trouble = e.message; stop(); }; return w; });
  return workers;
}
function take(m: { run: number; part?: number; next?: string; checked?: number; tried?: string[]; done?: boolean; found?: Found[]; others?: Found[]; cracked?: number; took?: [number, number]; seen?: number; lows?: string[]; lifted?: number; ends?: boolean; tests?: number; odds?: number; near?: { low: string; from: number; step: number; masks: Uint32Array }; some?: [string, number][]; looked?: number; nearDone?: boolean; error?: string }) {
  if (m.run !== run || !running) return;
  if (m.error) { trouble = m.error; stop(); return; }
  if (m.odds !== undefined) { odds = m.odds; return; }
  if (m.some?.length) { store ??= new Nearly(state.rows.length); for (const [seed, mask] of m.some) store.add(seed, mask); }
  if (m.looked !== undefined && nearing) {
    nearing.looked += m.looked;
    if (m.nearDone && !--nearing.left) nearOver();
    soonTell();
    return;
  }
  if (m.near) {
    (store ??= new Nearly(state.rows.length)).put(m.near.low, m.near.from, m.near.step, m.near.masks);
    nearing!.looked = store.seen;
    if (m.nearDone && !--nearing!.left) nearOver();
    soonTell();
    return;
  }
  checked += m.checked ?? 0;
  tests += m.tests ?? 0;
  timed(m);
  if (m.next !== undefined) past.next[m.part!] = m.next;
  if (m.tried) { for (const f of m.found ?? []) earlier.fit.add(f.seed); for (const s of m.tried) if (!earlier.fit.has(s)) past.not.add(s); }
  // What there is no room for is not lost: the next search begins with it.
  const all = [...(m.found ?? []), ...(m.others ?? [])], over = all.slice(Math.max(0, state.many - found.length)).map((f) => f.seed);
  if (over.length) state.pool = [...new Set([...over, ...state.pool])];
  for (const f of all) if (found.length < state.many && !found.some((x) => x.seed === f.seed)) { found.push(f); if (first) { first = false; choose(f.seed); } }
  if (cracking) cracking.seen += m.seen ?? 0;
  if (m.cracked !== undefined) followed(m.cracked, m.lows!, m.lifted!, m.ends!);
  if (found.length >= state.many) stop();
  else if (m.done && !--earlier.left) search();
  soonTell();
}
/** All were looked at that do not have everything: the best of them is shown when there is no other. */
function nearOver() { stop(); drawNear(); if (first && nearly.length) { first = false; choose(nearly[0].seed); } }
function start() {
  if (!world || !state.rows.length || state.rows.some(problemOf)) return;
  const all = hands(), filters = filtersOf();
  found = []; nearly = []; store = undefined; nearing = undefined; checked = 0; odds = 0; tests = 0; spent = [0, 0, 0, 0]; trouble = ''; cracking = undefined; whole = false; first = true; running = true; began = performance.now(); lasted = 0; run++;
  // First those of before, as with one more condition they are the most likely ones.
  const by = JSON.stringify([worldAt, state.from, all.length, !!state.random]), own = filters.map((f) => JSON.stringify(f)), more = past.by === by && past.filters.every((f) => own.includes(f));
  past = { by, filters: own, next: more ? past.next : [], not: more ? past.not : new Set() };
  const seeds = state.pool.filter((s) => !past.not.has(s) && (!state.random || isRandom(BigInt(s)))), some = all.slice(0, seeds.length);
  earlier = { of: seeds.length, fit: new Set(), left: some.length };
  counter().postMessage({ type: 'odds', run, world, filters, part: 0 });
  some.forEach((w, i) => w.postMessage({ type: 'check', run, world, filters, part: i, seeds: seeds.filter((_, n) => n % some.length === i) }));
  if (!some.length) search();
  tell();
}
/** Then all others, from the first seed on, or from where the search before came to. */
function search() {
  const all = hands(), filters = filtersOf(), from = worldSeed(state.from), plan = planOf(world!, filters);
  // When it is known well enough where structures are the seed is computed from that.
  if (isPlan(plan) && wasm) {
    // From other first seeds on others are found first.
    const low = Number(BigInt.asUintN(plan.bits, from)), n = plan.lows.findIndex((l) => l >= low);
    if (n > 0) plan.lows = [...plan.lows.slice(n), ...plan.lows.slice(0, n)];
    cracking = { plan, done: 0, seen: 0, ends: 0, lows: new Set(), lifts: 0, began: performance.now() }; all.forEach((w, i) => w.postMessage({ type: 'crack', run, world, filters, plan, part: i, parts: all.length, random: state.random, many: !!state.random || plan.left > MANY, keep: plan.left <= 1e6 && filters.length > 1 })); return; }
  all.forEach((w, i) => w.postMessage({ type: 'start', run, world, filters, random: state.random, from: past.next[i] ?? String(from + BigInt(i)), step: all.length, part: i, skip: state.pool }));
}
const wasm = (() => { try { return new WebAssembly.Module(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])) instanceof WebAssembly.Module; } catch { return false; } })();
/** With more of the lower bits left than this, not all seeds of each are looked at. */
const MANY = 2000, /** Up to a million seeds, which are so many of the lower bits, it is kept what each has; of more, only those that have nearly all. */ NEAR = Math.floor(1e6 / 65536), MISSES = 2;
/** `misses`: there are too many to keep what each has, so only those are looked for that have all but so many. */
let nearing: { all: number; left: number; looked: number; misses?: number } | undefined;
let cracking: { plan: Plan; done: number; /** So many of the lower bits were looked at when there are many. */ seen: number; ends: number; lows: Set<string>; lifts: number; began: number } | undefined, whole = false;
/** How far the computing is: each of the lower bits that fit goes to all processors, which look at its seeds; at the end there are no others. */
function followed(done: number, lows: string[], lifted: number, ends: boolean) {
  const c = cracking;
  if (!c) return;
  c.done += done; c.lifts -= lifted; if (ends) c.ends++;
  for (const low of lows) { if (c.lows.has(low)) continue; c.lows.add(low); c.lifts += workers.length; for (const w of workers) w.postMessage({ type: 'lift', run, low }); }
  if (c.ends >= workers.length && !c.lifts) {
    whole = true;
    // What was left out by a condition or two may be right all the same: so it is kept of all of them what they have.
    if (!c.lows.size || c.lows.size > MANY * 2 || state.rows.length < 2 || state.rows.length > 32 || state.random) { stop(); return; }
    const misses = c.lows.size > NEAR ? Math.min(MISSES, state.rows.length - 1) : undefined;
    if (misses) store ??= new Nearly(state.rows.length);
    nearing = { all: c.lows.size * 65536 * (misses ?? 1), left: workers.length, looked: 0, misses };
    workers.forEach((w, i) => w.postMessage({ type: 'near', run, world, filters: filtersOf(), lows: [...c.lows], part: i, parts: workers.length, misses }));
  }
}
function stop() { if (running) { try { localStorage.setItem('seeds.pace', JSON.stringify(pace)); } catch { /* Only for now then. */ } lasted = performance.now() - began; const now = found.map((f) => f.seed), is = new Set(now); state.pool = [...now, ...state.pool.filter((s) => !is.has(s))].slice(0, POOL); save(); } running = false; for (const w of [...workers, ...(teller ? [teller] : [])]) w.postMessage({ type: 'stop' }); tell(); }
let telling = false;
const soonTell = () => { if (telling) return; telling = true; setTimeout(() => { telling = false; tell(); }, 120); };

// ---- what is asked for -------------------------------------------------------------------------------------

const list = h('div', { class: 'seed-filters' }), go = h('button', { type: 'button', class: 'primary seed-go' }), progress = h('div', { class: 'seed-progress', 'aria-live': 'polite' }), results = h('section', { class: 'seed-results' }), left = h('section', { class: 'seed-left' }), tabs = h('div', { class: 'noise-modes er-tabs', role: 'tablist' });
/** Which filter waits for a click on the map. */
let picking: number | undefined;
const changed = (redraw = true) => { pastedNote.hidden = true; save(); if (running) stop(); if (redraw) drawRows(); else checkRows(); view.drawOver(); tell(); };
function number(name: string, tip: string, value: number | undefined, set: (v: number | undefined) => void, or = '', low = 0, high = 3000): HTMLElement {
  const f = h('input', { type: 'text', inputMode: 'numeric', value: value === undefined ? '' : String(value), placeholder: or, 'aria-label': name }), take = () => { const t = f.value.trim(), v = Number(t), ok = (!t && !!or) || (!!t && Number.isInteger(v) && v >= low && v <= high); f.classList.toggle('invalid', !ok); if (ok) set(t ? v : undefined); };
  f.oninput = take;
  f.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); f.value = String(Math.max(low, Math.min(high, (Number(f.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1)))); take(); };
  return h('label', { class: 'field-of', title: tip }, name, f);
}
const segments = (now: boolean, set: (v: boolean) => void) => h('div', { class: 'segments' }, ...([[false, tr('seed.is')], [true, tr('seed.not')]] as const).map(([v, text]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === now), onclick: () => set(v) }, text)));
/** How often a feature is tried in a chunk. */
const often = (n: number) => (n < 1 ? `1 / ${Number((1 / n).toFixed(1))}` : `${Number(n.toFixed(1))} ×`);
const rares = () => Object.keys(world?.rare ?? {}).sort();
/** All structures that may be in this dimension: those that a set places first, as only these can be found. */
const structures = () => { const w = world; if (!w) return []; const placed = new Set(w.sets.flatMap((s) => s.entries.filter((e) => w.structures[e.id]).map((e) => e.id))), there = new Set(biomesIn(w)); return [...[...placed].sort(), ...Object.keys(w.structures).filter((id) => !placed.has(id) && w.structures[id].biomes.some((b) => there.has(b))).sort()]; };
/** What players call it, in their language; those of the same kind share a name. */
function called(id: string): string { for (let n = short(id); n; n = n.includes('_') ? n.slice(0, n.lastIndexOf('_')) : '') { const key = `seed.at.${n}`, t = tr(key); if (t !== key) return t; } return ''; }
/** The pillars of the End as they stand, seen from above, north at the top; each height is there once. */
function pillars(r: Row): HTMLElement {
  const heights = (r.heights ??= HEIGHTS.map(() => null)), many = h('small', { class: 'hint' }), all: HTMLSelectElement[] = [], show = () => {
    all.forEach((s, i) => { s.value = heights[i] === null ? '' : String(heights[i]); s.classList.toggle('set', heights[i] !== null); for (const o of s.options) o.disabled = !!o.value && heights.includes(Number(o.value)) && heights[i] !== Number(o.value); });
    many.textContent = heights.some((v) => v !== null) ? tr('seed.pillarsLeft', keysOf(heights).length.toLocaleString('en-US')) : '';
  };
  const ring = h('div', { class: 'pillars' }, h('small', { class: 'north' }, 'N'), h('span', { class: 'middle' }, '0, 0'), ...PLACES.map(([x, z], i) => {
    const s = h('select', { 'aria-label': `${x}, ${z}`, title: `X ${x}  Z ${z}`, 'data-pillar': String(i), onchange: () => { heights[i] = s.value ? Number(s.value) : null; show(); changed(false); } }, h('option', { value: '' }, '?'), ...HEIGHTS.map((v) => h('option', { value: String(v) }, CAGED.includes(v) ? `${v} ⌗` : String(v))));
    all.push(s);
    return h('div', { class: 'pillar', style: `left: ${50 + (x / 42) * 40}%; top: ${50 + (z / 42) * 40}%` }, s, h('small', {}, `${x}, ${z}`));
  }));
  show();
  return h('div', { class: 'pillar-row' }, ring, h('small', { class: 'hint' }, tr('seed.pillarsTip')), many);
}
/** The place that F3+C of the game copies becomes that of a condition: a block for features, else its chunk. */
function putPlace(i: number, text: string): boolean {
  const r = state.rows[i], p = placeIn(text), tell = (t: string) => { const el = list.querySelector(`[data-row="${i}"] [data-problem]`); if (el) el.textContent = t; };
  if (!r) return false;
  if (!p) { tell(tr('seed.f3None')); return false; }
  if (p.dimension && p.dimension !== state.dimension) { tell(tr('seed.f3Other', short(p.dimension))); return true; }
  const scale = r.kind === 'feature' ? 1 : 16;
  r.x = Math.floor(p.x / scale); r.z = Math.floor(p.z / scale);
  if (r.kind === 'biome' && r.y !== undefined) r.y = Math.floor(p.y);
  changed();
  return true;
}
/** The biomes that a structure or a feature is in: kinds of the same one, such as ruined portals, are told apart by them. */
const whereIs = (r: { kind: Row['kind'] }, id: string): string[] => (r.kind === 'structure' ? world?.structures[id]?.biomes : r.kind === 'feature' ? world?.rare[id]?.biomes : undefined) ?? [];
const fewOf = (all: string[]) => all.slice(0, 2).map(short).join(', ') + (all.length > 2 ? ` +${all.length - 2}` : '');
function whereOf(r: Row): { el: HTMLElement; show(): void } {
  const el = h('div', { class: 'seed-where' });
  let whole = false;
  const show = () => {
    const all = whereIs(r, r.id), few = whole || all.length <= 30 ? all : all.slice(0, 24);
    el.hidden = !all.length;
    el.replaceChildren(h('small', { class: 'hint' }, tr('seed.where')), ...few.map((id) => h('span', { class: 'where', title: id }, Object.assign(h('i', { class: 'dot' }), { style: `background: rgb(${biomeColor(id).join()})` }), short(id))), ...(few.length < all.length ? [button('secondary small', tr('seed.where'), () => { whole = true; show(); }, `+${all.length - few.length}`)] : []));
  };
  show();
  return { el, show };
}
function row(r: Row, i: number): HTMLElement {
  const where = whereOf(r);
  const blocks = h('small', { class: 'hint' }), about = () => { const a = areaOf(r); blocks.textContent = r.kind === 'pillars' ? '' : r.kind === 'feature' ? `Chunk ${Math.floor(r.x / 16)}, ${Math.floor(r.z / 16)}` : tr('seed.blocks', a.x0, a.x1 - 1, a.z0, a.z1 - 1); }, moved = () => { about(); changed(false); };
  const kind = h('select', { 'aria-label': tr('seed.filters'), onchange: () => { const to = kind.value as Row['kind'], scale = to === 'feature' ? (r.kind === 'feature' ? 1 : 16) : r.kind === 'feature' ? 1 / 16 : 1; state.rows[i] = { ...fresh(to), x: Math.floor(r.x * scale), z: Math.floor(r.z * scale), not: r.not }; changed(); } }, ...KINDS.map((k) => h('option', { value: k }, namesNow()[k])));
  kind.value = r.kind;
  const known = () => (r.kind === 'feature' ? rares() : structures()), what = r.kind === 'structure' || r.kind === 'feature' ? combo(r.id, () => known().map((value) => ({ value, find: whereIs(r, value).map(short).join(' '), hint: [called(value), r.kind === 'feature' ? often(world!.rare[value].many) : '', fewOf(whereIs(r, value))].filter(Boolean).join(' · ') })), { 'aria-label': namesNow()[r.kind], onvalue: (t, done) => { const id = t.trim(); if (!id || full(id) === r.id) return; if (done || known().includes(full(id))) { r.id = full(id); where.show(); changed(done); } } })
    : r.kind === 'biome' ? h('div', { class: 'seed-biomes' }, ...r.ids.map((id, k) => h('span', { class: 'chip' }, Object.assign(h('i', { class: 'dot' }), { style: `background: rgb(${(id.startsWith('#') ? [150, 150, 150] : biomeColor(id)).join()})` }), id.startsWith('#') ? '#' + short(id.slice(1)) : short(id), button('icon', tr('seed.remove'), () => { r.ids = r.ids.filter((_, n) => n !== k); changed(); }, '✕'))),
      combo('', () => [...(world ? biomesIn(world) : []), ...biomeTags(files, version).map((x) => '#' + x)].filter((x) => !r.ids.includes(x)).map((value) => ({ value })), { placeholder: '+ ' + tr('seed.biome'), 'aria-label': tr('seed.biome'), onvalue: (t, done) => { const id = t.trim(), is = id.startsWith('#') ? '#' + full(id.slice(1)) : full(id); if (done && id && !r.ids.includes(is)) { r.ids = [...r.ids, is]; changed(); } } })) : undefined;
  about();
  const place = (n: 'x' | 'z') => coordinate(n, (r.kind === 'feature' ? 'Block ' : 'Chunk ') + n.toUpperCase(), r[n], () => (r.kind === 'feature' ? 400 : 60), (v) => { r[n] = v; moved(); }), pick = button(`icon${picking === i ? ' on' : ''}`, tr('seed.pick'), () => { picking = picking === i ? undefined : i; drawRows(); if (picking !== undefined) { toTab('render'); view.toMap(); view.fit(); view.show(); } }, icon('target'));
  const el = h('div', { class: 'list-row seed-row', tabIndex: 0, 'data-row': String(i) }, h('div', { class: 'list-head' }, Object.assign(h('i', { class: 'dot' }), { style: `background: ${barOf(i)}` }), h('div', { class: 'grow field-of' }, kind), r.kind === 'pillars' ? undefined : segments(r.not, (v) => { r.not = v; changed(); }), button('icon danger', tr('seed.remove'), () => { state.rows.splice(i, 1); picking = undefined; changed(); }, '✕')),
    what && h('div', { class: 'field-of' }, what),
    r.kind === 'structure' || r.kind === 'feature' ? where.el : undefined,
    r.kind === 'pillars' ? pillars(r) : h('div', { class: 'seed-place' }, h('span', { class: 'hint' }, r.kind === 'feature' ? 'Block' : 'Chunk'), place('x'), place('z'), pick, button('secondary f3', tr('seed.f3Tip'), () => vscode.postMessage({ type: 'paste', row: i }), 'F3+C'), number(tr('seed.radius'), r.kind === 'feature' ? tr('seed.radiusBlocks') : tr('seed.radiusTip'), r.radius, (v) => { r.radius = v ?? 0; moved(); }, '', 0, r.kind === 'feature' ? 300 : 1000), ...(r.kind === 'biome' ? [number(tr('seed.height'), tr('seed.heightTip'), r.y, (v) => { r.y = v; moved(); }, tr('seed.surface'), -2032, 2031)] : [])),
    h('div', { class: 'seed-about' }, blocks, h('small', { class: 'hint', 'data-bits': '', title: tr('seed.bitsTip') })), h('small', { class: 'hint warn', 'data-problem': '' }), ...(r.kind === 'structure' && world?.sets.some((s) => read(s.placement).kind === 'concentric_rings' && s.entries.some((e) => e.id === r.id)) ? [h('small', { class: 'hint' }, tr('seed.rings'))] : []), ...(r.kind === 'feature' ? [h('small', { class: 'hint' }, tr('seed.ground'))] : []));
  el.onkeydown = (e) => { if (isDelete(e) && e.target === el) { e.preventDefault(); state.rows.splice(i, 1); changed(); } };
  if (r.kind !== 'pillars') el.addEventListener('paste', (e) => { const text = e.clipboardData?.getData('text/plain') ?? ''; if (placeIn(text)) { e.preventDefault(); putPlace(i, text); } });
  return el;
}
function checkRows() { for (const el of list.querySelectorAll<HTMLElement>('[data-row]')) { const r = state.rows[Number(el.dataset.row)], p = el.querySelector('[data-problem]'); if (r && p) p.textContent = problemOf(r); } }
function drawRows() {
  list.replaceChildren(...state.rows.map(row), h('div', { class: 'seed-add' }, ...KINDS.filter((k) => k !== 'pillars' || !state.rows.some((r) => r.kind === k)).map((k) => h('button', { type: 'button', class: 'add-value', 'data-add': k, onclick: () => { state.rows.push({ ...fresh(k), ...(k === 'structure' && !structures().includes('minecraft:village_plains') ? { id: structures()[0] ?? '' } : {}), ...(k === 'feature' && !rares().includes('minecraft:patch_pumpkin') ? { id: rares()[0] ?? '' } : {}), ...(k === 'biome' && world && !biomesIn(world).includes('minecraft:plains') ? { ids: biomesIn(world).slice(0, 1) } : {}) }); changed(); } }, '+ ' + namesNow()[k]))));
  checkRows();
}
let counted = 0, listed = new Map<string, HTMLElement>();
const nearCount = h('h2', {}), nearShare = h('span', { class: 'hint' }), nearHint = h('small', { class: 'hint' }), nearSlide = h('input', { type: 'range', min: '10', max: '100', step: '5', value: String(state.least ?? 50), 'aria-label': tr('seed.near'), title: tr('seed.nearTip'), oninput: () => { state.least = Number(nearSlide.value); save(); tell(); } });
const nearHead = h('div', { class: 'seed-near' }, h('div', { class: 'seed-head' }, nearCount, h('label', { class: 'near-slide' }, nearSlide, nearShare)), nearHint), nearRows = h('div', { class: 'seed-rows' }), resultCount = h('h2', {}), resultRows = h('div', { class: 'seed-rows' }), resultNone = h('p', { class: 'hint' }), copyAll = h('button', { type: 'button', class: 'secondary', onclick: () => vscode.postMessage({ type: 'copy', text: found.map((f) => f.seed).join('\n') }) });
const meter = h('div', { class: 'seed-meter', title: '' }), meterBar = h('i', {}), meterMore = h('i', { class: 'more' }), meterText = h('small', {});
meter.append(h('span', { class: 'track' }, meterBar, meterMore), meterText);
/** How fast one processor was here, which is kept for the next time. */
const pace: Pace = { states: 6e7, tests: 3e4, seeds: 7e5, made: 4e4 };
try { const kept = JSON.parse(localStorage.getItem('seeds.pace') ?? '{}') as Partial<Pace>; for (const k of ['states', 'tests', 'seeds', 'made'] as const) if (kept[k]! > 0) pace[k] = kept[k]!; } catch { /* The usual one then. */ }
function timed(m: { cracked?: number; took?: [number, number]; tests?: number; checked?: number }) {
  if (m.took) { spent[0] += m.cracked!; spent[1] += m.took[0]; spent[2] += m.tests!; spent[3] += m.took[1]; }
  if (spent[1] > 2000 * workers.length) pace.states = (spent[0] / spent[1]) * 1000;
  if (spent[3] > 2000 * workers.length && spent[2] > 1000) pace[state.random ? 'made' : 'tests'] = (spent[2] / spent[3]) * 1000;
  const time = (performance.now() - began) / 1000;
  if (!cracking && !state.random && time > 2 && checked > 1000) pace.seeds = checked / time / workers.length;
}
/** How many bits the seeds have that are looked for: the game makes only 2^48 itself. */
const sizeNow = () => (state.random ? 48 : seedBits(version)), paceNow = (): Pace => (state.random ? { ...pace, tests: pace.made, seeds: Math.min(pace.seeds, 2e5) } : pace);
const threads = () => workers.length || Math.max(1, Math.min(16, (navigator.hardwareConcurrency || 4) - 2));
/** How long, in the unit that fits. */
function lasting(s: number): string {
  const [n, unit] = s < 1 ? [1, 'second'] : s < 60 ? [s, 'second'] : s < 3600 ? [s / 60, 'minute'] : s < 86400 ? [s / 3600, 'hour'] : s < 86400 * 365 ? [s / 86400, 'day'] : [s / 86400 / 365, 'year'];
  return `${s < 1 ? '< ' : ''}${new Intl.NumberFormat(document.documentElement.lang || 'en', { style: 'unit', unit: unit as string, unitDisplay: 'long', ...((n as number) >= 1e5 ? { notation: 'compact' as const, maximumSignificantDigits: 3 } : { maximumFractionDigits: (n as number) < 10 ? 1 : 0 }) }).format(n as number)}`;
}
/** How long it still takes, which goes down by the second: what is computed anew each time jumps a little, so it is only followed slowly. */
function countdown(): (left?: number) => string {
  const UNITS = [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]] as const;
  let end = 0, at = 0;
  return (left) => {
    if (left === undefined) { end = 0; return ''; }
    const now = performance.now() / 1000, to = now + left;
    end = end && Math.abs(to - end) < left / 2 + 5 ? end + (to - end) * Math.min(1, (now - at) / 5) : to; at = now;
    const s = Math.max(0, Math.round(end - now)), first = UNITS.findIndex(([, n]) => s >= n);
    if (s >= 86400 * 365 || first < 0) return lasting(s);
    return UNITS.slice(first, first + 2).map(([unit, n], i) => new Intl.NumberFormat(document.documentElement.lang || 'en', { style: 'unit', unit, unitDisplay: 'short' }).format(Math.floor((i ? s % UNITS[first][1] : s) / n))).join(' ');
  };
}
const remain = countdown();
setInterval(() => { if (running) loadNow(); }, 1000);
/** Large numbers with five digits and a power of ten. */
const science = (v: number) => { if (v < 1e5) return Math.round(v).toLocaleString('en-US'); const [m, e] = v.toExponential(4).split('e+'); return `${m} × 10${[...e].map((d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]).join('')}`; };
/** How far it is, as a download is shown: how many of how many, how fast, and how long at the most. */
const load = h('div', { class: 'seed-load' }), loadPart = h('strong', {}), loadNote = h('small', { class: 'hint' }), loadBar = h('i', {}), loadFacts = h('div', { class: 'load-facts' });
load.append(h('div', { class: 'load-head' }, loadPart, loadNote), h('div', { class: 'track' }, loadBar), loadFacts);
function loadNow() {
  const plan = told?.plan, size = sizeNow(), pace = paceNow(), c = cracking, n = threads(), format = (v: number) => new Intl.NumberFormat(document.documentElement.lang || 'en', v < 1e5 ? { maximumFractionDigits: 0 } : { notation: 'compact', maximumSignificantDigits: 4 }).format(v);
  load.hidden = !world || !state.rows.length;
  if (!plan) { loadFacts.replaceChildren(); return; }
  // Of all that are left by the conditions so many were passed, whether by going through them or by computing them.
  const { low, high, biomes } = told!.bits, all = 2 ** Math.max(0, size - Math.min(size, Math.min(48, low) + high + biomes)), time = longest(plan, size, pace, n), seeds = isPlan(plan) ? Math.max(1, plan.left) * 2 ** (size - 48) : 2 ** size;
  const part = whole ? 1 : isPlan(plan) ? Math.min(1, ((c?.done ?? 0) / pace.states + Math.min(seeds, tests) / pace.tests) / (time * n)) : checked / seeds, took = (running ? performance.now() - began : lasted) / 1000, percent = part * 100;
  // What is really looked at, also what the conditions leave out then.
  const slow = isPlan(plan) && plan.total / pace.states > seeds / pace.tests, count = isPlan(plan) ? (slow ? c?.done ?? 0 : tests) : checked, toCount = isPlan(plan) && slow ? plan.total : seeds, speed = count && took > 0.5 ? count / took : n * (isPlan(plan) ? (slow ? pace.states : pace.tests) : pace.seeds);
  loadPart.textContent = `${percent >= 99.95 ? 100 : percent && percent < 0.01 ? '< 0.01' : percent.toFixed(percent < 10 ? 2 : 1)}%`;
  loadNote.textContent = state.random ? tr('seed.sizeMade', version, science(2 ** 48)) : size === 64 ? tr('seed.size64', version, science(2 ** 64)) : tr('seed.size48', version, science(2 ** 48));
  loadBar.style.width = `${Math.min(100, percent)}%`;
  load.classList.toggle('running', running);
  const cell = (name: string, value: string, tip: string) => h('div', { title: tip }, h('small', {}, name), h('span', {}, value));
  loadFacts.replaceChildren(cell(tr('seed.counted'), `${format(whole ? toCount : Math.min(count, toCount))} / ${format(toCount)}`, tr('seed.countedTip')), cell(tr('seed.pace'), tr('seed.perSecond', format(speed)), tr('seed.paceTip')), running && !whole ? cell(tr('seed.remain'), remain(part > 0.002 && took > 3 ? (took * (1 - part)) / part : time * (1 - part)), tr('seed.longestTip')) : cell(tr('seed.longest'), whole ? tr('seed.finished') : lasting(time * (1 - part)), tr('seed.longestTip')), cell(tr('seed.due'), tr('seed.dueCount', science(Math.max(1, all))), tr('seed.dueTip')));
  if (!running) remain();
}
/** What the conditions tell, which takes a moment to compute and so is kept. */
let told: { by: string; asked: string[]; bits: ReturnType<typeof bitsOf>; plan?: Plan | { known: number } } | undefined, planning: ReturnType<typeof setTimeout> | undefined;
/** How much of a seed the conditions tell: structures of the lower 48 bits alone, features of all; how many seeds are left, and how long it takes to look at all of them. */
function meterNow(same = false) {
  const own = world ? filtersOf() : [], filters = state.built ? own : own.filter((f) => f.kind !== 'structure'), by = JSON.stringify([worldAt, state.built, !!state.random, own]), size = sizeNow();
  if (told?.by !== by) {
    // What was done was for other conditions.
    if (told && !same && !running) { cracking = undefined; whole = false; checked = tests = lasted = 0; }
    const keyOf = (f: Filter) => JSON.stringify([worldAt, f]), asked = own.filter((f) => f.kind === 'biome').map(keyOf);
    told = { by, asked, plan: same ? told?.plan : undefined, bits: world ? bitsOf(world, state.built ? own : own.map((f) => (f.kind === 'structure' ? { ...f, not: true } : f)), (f) => shares.get(keyOf(f))) : { each: [], low: 0, high: 0, biomes: 0 } };
    if (!told.plan) {
      clearTimeout(planning);
      planning = setTimeout(() => { if (told?.by !== by || !world) return; told.plan = wasm ? planOf(world, filters) : { known: 0 }; for (const f of own) if (f.kind === 'biome' && !state.rows.some(problemOf) && !shares.has(keyOf(f))) counter().postMessage({ type: 'biome', key: keyOf(f), world, filter: f }); loadNow(); }, 250);
    }
  }
  const { bits: { each, low, high, biomes } } = told, one = Math.min(48, low), all = Math.min(size, one + high + biomes);
  meter.hidden = !own.length;
  meterBar.style.width = `${(one / size) * 100}%`;
  meterMore.style.width = `${((all - one) / size) * 100}%`;
  meter.classList.toggle('full', all >= size || low >= 48);
  meterText.textContent = [tr('seed.known', Math.floor(all), size), ...(high || biomes ? [[low ? tr('seed.partStructures', Math.floor(one)) : '', high ? `${tr('seed.feature')} ${Math.floor(high)}` : '', biomes ? `${tr('seed.biome')} ${Math.floor(biomes)}` : ''].filter(Boolean).join(', ')] : [])].join(' · ');
  meter.title = tr('seed.knownTip');
  for (const el of list.querySelectorAll<HTMLElement>('[data-row]')) { const n = each[Number(el.dataset.row)], out = el.querySelector('[data-bits]'); if (out) out.textContent = n ? `${n.toFixed(1)} bit` : ''; }
  loadNow();
}
/** What was computed of the lower bits. */
function crackText(): string {
  const c = cracking, n = c ? c.lows.size || c.seen : 0;
  return !c ? '' : whole ? tr('seed.whole', c.lows.size || (state.random ? c.seen : found.length)) : n ? `Structure Seed ${n.toLocaleString('en-US')}` : '';
}
/** So many of the others are shown at once. */
const CLOSE = 50;
/** Where what a seed has is, which is computed only for those that are shown. */
const placed = new Map<string, Found['at']>();
function placesOf(f: Near): Found['at'] {
  let at = placed.get(f.seed);
  if (!at) { at = []; const seed = BigInt(f.seed); try { nearBy ??= new Search(world!, filtersOf()); nearBy.nearly(BigInt.asUintN(48, seed))?.(BigInt.asUintN(64, seed) >> 48n, at); } catch { at = []; } placed.set(f.seed, at); }
  return at;
}
const pastedNote = h('small', { class: 'hint', hidden: true });
/** The conditions of a text take the place of those that are there, which can be brought back. */
function putConditions(text: string) {
  const is = readConditions(text), tell = (t: string, ...more: Node[]) => { pastedNote.hidden = false; pastedNote.classList.toggle('warn', !is); pastedNote.replaceChildren(t + ' ', ...more); };
  if (!is) { tell(tr('seed.pasteRowsNone')); return; }
  const was = { rows: state.rows, dimension: state.dimension, built: state.built, random: state.random, version }, put = (s: typeof was) => { stop(); picking = undefined; found = []; nearly = []; store = undefined; cracking = undefined; whole = false; earlier = { of: 0, fit: new Set(), left: 0 }; checked = 0; version = s.version; Object.assign(state, { rows: s.rows, dimension: s.dimension, built: s.built, random: s.random }); save(); build(); };
  put({ rows: is.rows, dimension: is.dimension && dimensionsOf(files, version)[is.dimension] ? is.dimension : was.dimension, built: is.built ?? was.built, random: is.random ?? was.random, version: is.version && [version, ...versions].includes(is.version) ? is.version : version });
  tell(tr('seed.pasteRowsDone', is.rows.length) + (is.wrong.length ? ` · ${tr('seed.pasteRowsWrong', is.wrong.length, is.wrong[0])}` : ''), h('button', { type: 'button', class: 'secondary f3', onclick: () => { put(was); pastedNote.hidden = true; } }, tr('seed.pasteRowsBack')));
}
/** What is written there stays when all else is drawn anew. */
const convert = converter();
let nearBy: Search | undefined, nearAt = '';
/** Which of the others are shown: those that have the share of the conditions that is chosen. */
function drawNear() {
  const all = state.rows.length, need = needOf(state.least ?? 50, all), at = `${need} ${store?.seen ?? 0} ${running} ${run}`;
  if (nearAt === at) return;
  if (!nearAt.endsWith(` ${run}`)) { placed.clear(); nearBy = undefined; }
  nearAt = at;
  nearly = store ? store.best(need, CLOSE) : [];
  const many = store?.many(need) ?? 0;
  nearCount.textContent = `${tr('seed.near')} ${many.toLocaleString('en-US')}`;
  nearShare.textContent = tr('seed.nearShare', state.least ?? 50, need, all);
  nearHint.textContent = [nearing?.misses ? tr('seed.nearFew', nearing.misses) : '', !many ? (running ? '' : tr('seed.nearNone')) : many > CLOSE ? tr('seed.nearMost', CLOSE) : ''].filter(Boolean).join('. ');
}
function resultRow(f: Found & Partial<Near>, again: boolean): HTMLElement {
  const ok = f.mask === undefined ? undefined : state.rows.map((_, i) => !!((f.mask! >>> i) & 1)), off = ok ? state.rows.flatMap((r, i) => (ok[i] ? [] : [`${i + 1}. ${namesNow()[r.kind]} ${r.kind === 'biome' ? r.ids.map(short).join(', ') : short(r.id)}`.trim()])) : [];
  return h('div', { class: 'seed-result' }, h('button', { type: 'button', class: 'seed-number', 'data-seed': f.seed, onclick: () => lookAt(f.seed) }, h('strong', {}, f.seed, ...(again ? [h('span', { class: 'again' }, tr('seed.again'))] : []), ...(f.likely ? [h('span', { class: 'again likely', title: tr('seed.likelyTip') }, tr('seed.likely'))] : []), ...(ok ? [h('span', { class: 'again near', title: `${tr('seed.nearNot')}\n${off.join('\n')}` }, `${countOf(f.mask!)} / ${ok.length}`)] : [])), h('small', {}, ...f.at.flatMap((a, i) => (a ? [Object.assign(h('i', { class: 'dot' }), { style: `background: ${barOf(i)}` }), `${a[0]}, ${a[1]} `] : ok && !ok[i] ? [Object.assign(h('i', { class: 'dot off', title: off.find((t) => t.startsWith(`${i + 1}.`)) ?? '' }), { style: `border-color: ${barOf(i)}` })] : [])))),
    copyButton((m) => vscode.postMessage(m), f.seed), h('button', { type: 'button', class: 'secondary to-render', onclick: () => lookAt(f.seed) }, tr('seed.view')));
}
/** How it goes on, and what was found. */
function tell() {
  if (counted !== found.length + nearly.length && world) { counted = found.length + nearly.length; view.count(); }
  const big = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.round(v).toLocaleString('en-US'));
  go.textContent = running ? tr('seed.stop') : tr('seed.start');
  go.classList.toggle('running', running);
  go.disabled = !running && (!world || !state.rows.length || state.rows.some((r) => !!problemOf(r)));
  progress.textContent = trouble || ([earlier.of && (running || checked || earlier.fit.size) ? tr('seed.earlier', earlier.of, earlier.fit.size) : '', crackText(), nearing && running ? tr('seed.nearing', Math.floor((nearing.looked / nearing.all) * 100)) : ''].filter(Boolean).join(' · '));
  progress.classList.toggle('warn', !!trouble);
  // Each seed keeps its row, and new ones are put below: a button that is made anew while it is pressed is never clicked.
  const rowsOf = (all: Found[]) => all.map((f) => { const again = earlier.fit.has(f.seed), key = JSON.stringify([f, again]), row = listed.get(key) ?? resultRow(f, again); row.classList.toggle('chosen', f.seed === shown); return [key, row] as const; }), now = rowsOf(found), close = rowsOf((drawNear(), nearly).map((f) => ({ ...f, at: placesOf(f) })));
  listed = new Map([...now, ...close]);
  resultCount.textContent = `${tr('seed.results')} ${found.length} / ${state.many}`;
  copyAll.textContent = tr('seed.copyAll');
  copyAll.hidden = found.length < 2;
  // By chance alone there should be several by now.
  const due = found.length ? 0 : tests * odds;
  resultNone.classList.toggle('warn', whole || due >= 8);
  resultNone.textContent = found.length ? '' : due >= 8 && !whole ? tr('seed.doubt', big(due)) : running ? '' : whole ? tr('seed.noneAtAll') : checked ? tr('seed.none') : '';
  meterNow();
  if (!results.childElementCount) results.append(h('div', { class: 'seed-head' }, resultCount, copyAll), resultRows, resultNone, nearHead, nearRows);
  nearHead.hidden = !store;
  { const rows = close.map(([, row]) => row), there = [...nearRows.children]; if (there.length !== rows.length || rows.some((el, n) => el !== there[n])) nearRows.replaceChildren(...rows); }
  const there = [...resultRows.children], rows = now.map(([, row]) => row);
  if (there.length > rows.length || there.some((el, n) => el !== rows[n])) resultRows.replaceChildren(...rows); else resultRows.append(...rows.slice(there.length));
}

// ---- the world of a seed -----------------------------------------------------------------------------------

/** Another seed is shown in World RenderER. */
function choose(seed: string) {
  // A world that was played has its own seed alone.
  if (saved !== undefined && seed !== shown) vscode.postMessage({ type: 'closeSave' });
  shown = seed; state.seed = seed; save(); tell(); if (tab === 'render') view.show(); }
/** From the list to its world, where the map has all that was asked for. */
function lookAt(seed: string) { choose(seed); toTab('render'); view.fit(); view.show(); }
const shownOf = (): Found[] => [...found, ...nearly.map((f) => ({ seed: f.seed, at: placed.get(f.seed) ?? [] }))];
function step(by: number) { const all = shownOf(); if (!all.length) return; const i = all.findIndex((f) => f.seed === shown); choose(all[((i < 0 ? Math.min(0, by) : i + by) + all.length) % all.length].seed); }
let growth: { by: string; is: Growth } | undefined, rowMarks: { by: string; is: Mark[] } | undefined, biomes: { by: string; is: Biomes; search: Search } | undefined;
/** The blocks of the game for the 3D view. */
const shelf = new Shelf(), skins = new Skins(shelf, (blocks) => vscode.postMessage({ type: 'looks', version, blocks }));
const view = renderView({
  saved: () => saved, openSave: () => vscode.postMessage({ type: 'openSave' }), closeSave: () => vscode.postMessage({ type: 'closeSave' }),
  shelf, post: (m) => vscode.postMessage(m), version: () => version, built: () => state.built, filesAt: () => { if (filed.of !== files) { const by = JSON.stringify(files); if (by !== filed.by) { filed.by = by; filed.n = [...fileSets.keys()].indexOf(by); if (filed.n < 0) { fileSets.set(by, true); filed.n = fileSets.size - 1; } } filed.of = files; } return filed.n; },
  askSigns: () => vscode.postMessage({ type: 'signs', version }), skins, templates: (ids) => vscode.postMessage({ type: 'templates', version, ids }),
  world: () => world, worldAt: () => worldAt, files: () => files, dimension: () => state.dimension, seed: () => shown, setSeed: (t) => choose(String(worldSeed(t))), keep, button, step,
  many: () => { const all = shownOf(); return [all.findIndex((f) => f.seed === shown) + 1, all.length]; },
  start: () => { const f = shownOf().find((x) => x.seed === shown)?.at.find((a) => a); return f ? { x: f[0], z: f[1] } : { x: 0, z: 0 }; },
  area: () => { const all = state.rows.filter((r) => r.kind !== 'pillars').map(areaOf); if (!asked() || !all.length) return undefined; return { x0: Math.min(...all.map((a) => a.x0)), x1: Math.max(...all.map((a) => a.x1)), z0: Math.min(...all.map((a) => a.z0)), z1: Math.max(...all.map((a) => a.z1)) }; },
  toDimension(d) { if (d === state.dimension) return true; if (!allDimensions(files, version).includes(d)) return false; state.dimension = d; save(); stop(); found = []; nearly = []; store = undefined; checked = 0; build(); return true; },
  over(g, f) {
    // What was asked for, where it was found, or while a place is looked for.
    if (!asked()) return [];
    state.rows.forEach((r, i) => {
      if (r.kind === 'pillars') return;
      const color = barOf(i), a = areaOf(r);
      g.lineWidth = 2; g.strokeStyle = color; g.setLineDash(r.not ? [6, 5] : []);
      if (r.radius && a.far * f.per > 4) { g.beginPath(); g.arc(f.x(a.x), f.z(a.z), a.far * f.per, 0, Math.PI * 2); g.stroke(); g.fillStyle = color; g.globalAlpha = 0.08; g.fill(); g.globalAlpha = 1; } else { const side = Math.max(7, (a.x1 - a.x0) * f.per); g.strokeRect(f.x(a.x) - side / 2, f.z(a.z) - side / 2, side, side); }
      g.setLineDash([]);
    });
    return marksOf(f);
  },
  click(x, z) { const r = picking === undefined ? undefined : state.rows[picking]; if (!r) return false; const by = r.kind === 'feature' ? 1 : 16; Object.assign(r, { x: Math.floor(x / by), z: Math.floor(z / by) }); changed(); toTab('reverse'); return true; },
});
/** Whether the conditions belong to the seed that is shown. */
const asked = () => picking !== undefined || shownOf().some((f) => f.seed === shown);
/** What is asked for, wherever it is on the map: only where the biome is right. */
function marksOf({ x0, z0, x1, z1 }: Frame): Mark[] {
  const w = world!, id = JSON.stringify([worldAt, state.dimension, shown]), by = JSON.stringify([id, x0 >> 2, z0 >> 2, x1 >> 2, z1 >> 2, state.rows.map((r) => [r.kind, r.id])]);
  if (rowMarks?.by === by) return rowMarks.is;
  if (biomes?.by !== id) biomes = { by: id, search: new Search(w, []), is: new Biomes(w, w.entries ? new Climates(w.entries) : undefined, shown) };
  const s = BigInt(shown), out: Mark[] = [], { search, is } = biomes;
  state.rows.forEach((r, row) => {
    const color = barOf(row), rare = r.kind === 'feature' ? w.rare[full(r.id)] : undefined;
    if (rare && (x1 - x0) * (z1 - z0) * Math.max(1, rare.many) < 40000) { if (growth?.by !== id) growth = { by: id, is: new Growth(s) }; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (const p of growth.is.in(rare, x, z)) if (!p.maybe && fits(rare.biomes, p, is)) out.push({ x: p.x + (rare.shift ?? 0) + 0.5, z: p.z + (rare.shift ?? 0) + 0.5, id: r.id, color, small: true }); }
    if (r.kind !== 'structure') return;
    for (const set of w.sets) {
      if (!set.entries.some((e) => e.id === full(r.id))) continue;
      const spread = read(set.placement), other = spread.zone && w.sets.find((x) => x.id === spread.zone!.set);
      if (spread.kind === 'random_spread' && ((x1 - x0) * (z1 - z0)) / spread.spacing ** 2 > 1500) continue;
      for (const q of spread.kind === 'concentric_rings' ? rings(spread, s).filter((p) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1) : spots(spread, [1], s, [x0, z0], [x1, z1], other && read(other.placement))) if (search.structureAt(set, shown, q.x, q.z, is) === full(r.id)) out.push({ x: q.x * 16 + 8, z: q.z * 16 + 8, id: r.id, color });
    }
  });
  rowMarks = { by, is: out };
  return out;
}

// ---- the page ----------------------------------------------------------------------------------------------

let wide = Number(keep('share'));
const between: HTMLElement = divider((part) => share(part));
function share(to?: number | null) { if (to !== undefined) { wide = to ?? 0; keep('share', String(wide)); } left.parentElement?.style.setProperty('--left', `${((wide || 0.42) * 100).toFixed(2)}%`); }
function build() {
  places ??= resolver({ state: state.turns!, save, version: () => version, post: (m) => vscode.postMessage(m), worker: hand, button, science, lasting, countdown });
  const app = document.getElementById('app')!, dims = allDimensions(files, version);
  if (!dims.includes(state.dimension)) state.dimension = dims[0] ?? '';
  world = worldOf(files, version, state.dimension);
  // Without structures the features are at the same places: their random numbers are their own.
  if (world && !state.built) world = { ...world, sets: [] };
  worldAt++;
  const dimension = h('select', { 'aria-label': tr('seed.dimension'), onchange: () => { state.dimension = dimension.value; save(); stop(); found = []; nearly = []; store = undefined; checked = 0; build(); } }, ...dims.map((d) => h('option', { value: d }, d))), pick = h('select', { 'aria-label': 'Minecraft', onchange: () => { version = pick.value; skins.forget(); view.exact?.layer.forget(); stop(); build(); } }, ...[...new Set([version, ...versions])].map((v) => h('option', { value: v }, v))), from = h('input', { type: 'text', spellcheck: false, value: state.from, 'aria-label': tr('seed.from'), oninput: () => { state.from = from.value; save(); if (running) stop(); } });
  const made = h('input', { type: 'checkbox', checked: !!state.random, onchange: () => { state.random = made.checked; changed(false); } });
  const built = h('input', { type: 'checkbox', checked: state.built, onchange: () => { state.built = built.checked; save(); stop(); found = []; nearly = []; store = undefined; checked = 0; build(); } });
  dimension.value = state.dimension; pick.value = version;
  go.onclick = () => (running ? stop() : start());
  const head = h('header', { id: 'top' }, h('div', { class: 'title-block' }, h('h1', {}, 'World AnalyzER')), h('label', { class: 'versionpick field-of seed-dimension' }, tr('seed.dimension'), dimension), h('label', { class: 'versionpick field-of' }, 'Minecraft', pick), h('label', { class: 'round-check', title: tr('seed.builtTip') }, built, tr('seed.built')));
  left.replaceChildren(h('div', { class: 'seed-head' }, h('h2', {}, tr('seed.filters')), h('span', { class: 'seed-keep' }, copyButton((m) => vscode.postMessage(m), () => writeConditions({ rows: state.rows, version, dimension: state.dimension, built: state.built, random: state.random }), tr('seed.copyRows')), button('secondary', tr('seed.pasteRowsTip'), () => vscode.postMessage({ type: 'paste', row: -1 }), tr('seed.pasteRows')))), pastedNote, convert, list, meter, h('div', { class: 'seed-ask' }, h('label', { class: 'field-of' }, tr('seed.from'), from), button('icon shuffle', tr('seed.random'), () => { state.from = String(BigInt.asIntN(64, (BigInt(Math.floor(Math.random() * 2 ** 32)) << 32n) | BigInt(Math.floor(Math.random() * 2 ** 32)))); from.value = state.from; save(); if (running) stop(); }, icon('shuffle')), number(tr('seed.many'), '', state.many, (v) => { state.many = v ?? 20; save(); tell(); }, '', 1, 500), go), h('label', { class: 'round-check', title: tr('seed.madeTip') }, made, tr('seed.made')), load, progress);
  app.replaceChildren(head, tabs, h('div', { id: 'body', class: 'seeds' }, left, between, results, view.el, places.el));
  if (turnsAt !== version) { const first = !turnsAt; turnsAt = version; if (first) places.begin(); else places.renew(); }
  share();
  drawRows();
  tell();
  if (homeOf !== state.dimension) { homeOf = state.dimension; view.home(); }
  view.fit();
  toTab(tab);
}
let homeOf = '', turnsAt = '';
let places: ReturnType<typeof resolver>;
function toTab(to: Tab) {
  tab = state.tab = to;
  save();
  tabs.replaceChildren(...([['render', 'World RenderER'], ['reverse', 'Seed ReversER'], ['resolve', 'Coordinate ResolvER']] as const).map(([t, name]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(t === tab), 'data-tab': t, onclick: () => { if (t !== tab) toTab(t); } }, name)), ...(picking !== undefined && to === 'render' ? [h('span', { class: 'picking' }, tr('seed.picking')), h('button', { type: 'button', class: 'secondary', onclick: () => toTab('reverse') }, tr('seed.cancel'))] : []));
  document.getElementById('body')?.classList.toggle('rendering', tab !== 'reverse');
  left.hidden = between.hidden = results.hidden = tab !== 'reverse';
  places.el.hidden = tab !== 'resolve';
  view.el.hidden = tab !== 'render';
  if (tab === 'render') view.show(); else { view.rest(); if (picking !== undefined) { picking = undefined; drawRows(); } }
}
walk(() => view.space(), (x, y, up, whole) => { if (tab === 'render') view.go(x, y, up, whole); }, () => STRIDE);
function ask(m: Ask) { if (m.tab) tab = state.tab = m.tab; if (m.dimension && Object.keys(dimensionsOf(files, version)).includes(m.dimension)) state.dimension = m.dimension; if (m.structure) { stop(); tab = state.tab = 'reverse'; state.built = true; state.rows = [{ ...fresh('structure'), id: full(m.structure) }]; found = []; checked = 0; for (const d of Object.keys(dimensionsOf(files, version))) if (worldOf(files, version, d)?.sets.some((s) => s.entries.some((e) => e.id === full(m.structure!)))) { state.dimension = d; break; } } if (m.seed) { shown = state.seed = String(worldSeed(m.seed)); if (m.structure) state.from = m.seed; } save(); }
window.addEventListener('message', ({ data: m }: MessageEvent<ToPage>) => {
  if (m.type === 'init') { setTexts(m.texts.lang as never, m.texts.own, m.texts.english); files = m.files; version = m.version; versions = m.versions; paces(m.settings as Obj); view.settings(m.settings); if (m.ask) ask(m.ask); build(); }
  if (m.type === 'files' && saved !== undefined) { ownFiles = m.files; return; }
  if (m.type === 'save') {
    const s = m.save;
    if (!s) { saved = undefined; files = ownFiles; stop(); build(); return; }
    if (saved === undefined) ownFiles = files;
    saved = s.name; files = s.files; version = s.version; shown = state.seed = s.seed; state.built = s.structures;
    if (s.place && allDimensions(files, version).includes(s.place.dimension)) state.dimension = s.place.dimension;
    save(); stop(); found = []; nearly = []; store = undefined; checked = 0; build(); toTab('render'); view.exact?.turnOn();
    if (s.place) { const p = s.place; view.put(`/execute in ${p.dimension} run tp @s ${[p.x, p.y, p.z, p.yaw, p.pitch].map((v) => v.toFixed(2)).join(' ')}`); }
    return;
  }
  if (m.type === 'files') { const next = JSON.stringify(m.files); if (next === JSON.stringify(files)) return; files = m.files; stop(); build(); }
  if (m.type === 'ask') { ask(m); build(); }
  if (m.type === 'looks') { places?.looks(m); if (m.version === version) void shelf.add(m).then(() => view.redraw()); }
  if (m.type === 'templates') view.works?.take(m.version, m.is, m.names);
  if (m.type === 'realLooks') view.exact?.learn(m);
  if (m.type === 'real' || m.type === 'realChunks') { const was = `${view.exact?.on} ${view.exact?.sole}`; view.exact?.take(m); if (`${view.exact?.on} ${view.exact?.sole}` !== was) view.tools(); }
  if (m.type === 'signs') void view.signs(m.textures);
  if (m.type === 'copied') copied();
  if (m.type === 'pasted') { if (m.row === -2) view.put(m.text); else if (m.row < 0) putConditions(m.text); else putPlace(m.row, m.text); }
  if (m.type === 'settings') { paces(m as Obj); view.settings(m as Obj); }
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picking !== undefined) toTab('reverse'); });
vscode.postMessage({ type: 'ready' });
