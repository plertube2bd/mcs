/** The page of CarvER: at the left the values of a carver, at the right what it carves in the world of a seed: in 3D, cut from the side, from above, across one hole, and by the height. */
import { turns } from '../../item/webview/keys.ts';
import CARVERS from '../../../data/world/carvers.json';
import DIMENSIONS from '../../../data/world/dimensions.json';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import { clone, get, isObj, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { backOf, LENS } from '../chunks/camera.ts';
import { SKIES, type Sky } from '../chunks/sky.ts';
import { Skins } from '../chunks/skins.ts';
import { stageOf } from '../chunks/stage.ts';
import { BELOW, LEFT, placeAt, type Cut } from '../density/views.ts';
import { fieldsOf, title } from '../feature/fields.ts';
import type { Looks } from '../feature/looks.ts';
import { heightsOf, typeOf, type Span } from '../feature/numbers.ts';
import { Shelf } from '../feature/view.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { fileOf, PREVIEW, previewOf, withFiles } from '../real/preview.ts';
import { exactly } from '../seeds/exact.ts';
import type { WorldFiles } from '../seeds/protocol.ts';
import { biomeOf, biomesIn, dimensionsOf, lookOf, sceneOf, worldOf, type Scene } from '../seeds/world.ts';
import type { SeedWorld } from '../seeds/search.ts';
import { worldSeed } from '../structure/random.ts';
import { Sheets } from '../tiles/sheet.ts';
import { groundIn } from '../biome/world.ts';
import { coordinate } from '../webview/coordinate.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { worldPage, type Shell } from '../webview/shell.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { tall } from '../webview/tall.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { paces, walk } from '../webview/walk.ts';
import { Carver, isFlat, planOf, sizesOf, tunnelsOf, type Start } from './carve.ts';
import { drawHeights, drawSection, GONE, MADE, MARKED, SAME, tintMap, tintSection, type Frame, type Layers } from './pictures.ts';
import { systemsOf, type Cave, type Systems } from './systems.ts';

const GAME = CARVERS as unknown as Presets;
let shell: Shell;
const at = (p: Path) => get(shell.draft, p) as Val | undefined;
function keep(name: string, value?: string): string | null { try { if (value !== undefined) localStorage.setItem('carver.' + name, value); return localStorage.getItem('carver.' + name); } catch { return null; } }
const button = (cls: string, name: string, onclick: () => void, ...content: (Node | string)[]) => h('button', { type: 'button', class: cls, title: name, 'aria-label': name, onclick }, ...content);

// ---- the world it is in ------------------------------------------------------------------------------------

const none = (): WorldFiles => ({ pools: {}, processors: {}, functions: {}, noises: {}, settings: {}, dimensions: {}, structures: {}, sets: {}, tags: {}, biomes: {}, placed: {}, features: {}, rules: {}, conditions: {}, types: {} });
let files = none(), filesRev = 0, groundRev = 0, seed = keep('seed') ?? '0', dimension = '', world: { by: string; is?: SeedWorld; scene?: Scene; index: number; used: boolean } | undefined;
const dimensions = () => Object.keys(dimensionsOf(files, shell.version));
/** The one that the carver is for, until another is chosen. */
const dimensionNow = () => { const all = dimensions(); return all.includes(dimension) ? dimension : /nether/.test(typeOf(shell.draft) + shell.id) && all.includes('minecraft:the_nether') ? 'minecraft:the_nether' : 'minecraft:overworld'; };
/** Those of a biome, in their order; before 1.21.2 by their steps. */
const carversIn = (json: Obj | undefined): string[] => { const c = json?.carvers, v = isObj(c) ? Object.values(c).flat() : Array.isArray(c) ? c : c === undefined ? [] : [c]; return v.filter((x): x is string => typeof x === 'string').map(full); };
function worldNow() {
  const by = JSON.stringify([shell.version, dimensionNow(), filesRev, seed, shell.id]);
  if (world?.by === by) return world;
  world = { by, index: 0, used: false };
  try {
    const w = worldOf(files, shell.version, dimensionNow());
    if (w) {
      Object.assign(world, { is: w, scene: sceneOf(w, files, dimensionNow(), String(worldSeed(seed))) });
      for (const b of biomesIn(w)) { const i = carversIn(biomeOf(b, files, shell.version)).indexOf(full(shell.id)); if (i >= 0) { world.index = i; world.used = true; break; } }
    }
  } catch { /* a dimension that cannot be used yet */ }
  return world;
}
const spanNow = (): Span => { const s = worldNow().scene?.shape; return s ? { bottom: s.bottom, top: s.top, sea: s.sea } : { bottom: -64, top: 320, sea: 63 }; };
let made: { by: string; is: Carver } | undefined;
const idNow = () => JSON.stringify([worldNow().by, shell.draft]);
/** What a carver does depends on, and what is counted of it: not on all files there are. */
const carveKey = (json: Obj) => JSON.stringify([shell.version, dimensionNow(), seed, worldNow().index, spanNow(), groundRev, json]);
function carverNow(): Carver { const by = carveKey(shell.draft); if (made?.by !== by) made = { by, is: new Carver(shell.draft, shell.version, worldSeed(seed), worldNow().index, spanNow()) }; return made.is; }
let compare = keep('compare') !== 'off', was: { by: string; is: Carver } | undefined;
/** What the file has, while one compares with it and something is changed. */
const beforeNow = () => (compare && JSON.stringify(shell.saved) !== JSON.stringify(shell.draft) ? shell.saved : undefined);
function carverBefore(): Carver | undefined { const json = beforeNow(); if (!json) return undefined; const by = carveKey(json); if (was?.by !== by) was = { by, is: new Carver(json, shell.version, worldSeed(seed), worldNow().index, spanNow()) }; return was.is; }
const kindNow = () => planOf(shell.draft, shell.version, spanNow())?.kind;
/** Below which height there is lava in what is carved. */
const lavaNow = (): number | undefined => { const own = carverNow().plan?.lava, s = worldNow().scene; return own ?? (!s ? undefined : s.shape.fluid === 'minecraft:lava' ? s.shape.sea : /the_end/.test(dimensionNow()) ? undefined : Math.min(-54, s.shape.sea)); };

// ---- the values --------------------------------------------------------------------------------------------

let follow: (() => void)[] = [];
const shelf = new Shelf(), redraw = () => draw(shell, document.getElementById('body')!);
const F = fieldsOf({
  shell: () => shell, redraw, shelf, library: () => ({ placed: () => undefined, feature: () => undefined, state: () => undefined }), span: spanNow, follow: (run) => { follow.push(run); }, open: new Set(),
  example: () => undefined, rows: () => [], part() {}, condition() {}, noise() {}, feature: () => [], opener: () => undefined, states: () => [], opensState: () => undefined,
});
/** Where the values are: until 26.3 in `config`. */
const base = (): Path => (isFlat(shell.version) ? [] : ['config']);
const card = (name: string, ...content: (HTMLElement | undefined)[]) => h('section', { class: 'feature-card' }, h('h2', {}, name), ...content);
const CARDS: Record<'cave' | 'canyon', [string, string[], string?][]> = {
  cave: [['General', ['probability', 'count', 'y']], ['Tunnel', ['thickness', 'weird_thickness_bias', 'horizontal_radius_multiplier', 'vertical_radius_multiplier', 'yScale', 'start_vertical_radius_multiplier', 'floor_level']], ['Room', ['room_vertical_radius_multiplier']]],
  canyon: [['General', ['probability', 'y', 'vertical_rotation', 'yScale']], ['Shape', ['distance_factor', 'thickness', 'width_smoothness', 'horizontal_radius_factor', 'vertical_radius_default_factor', 'vertical_radius_center_factor', 'y_scale'], 'shape']],
};
function panel(): HTMLElement[] {
  const version = shell.version, type = typeOf(shell.draft), kinds = [...new Set(presetNames(GAME, version).map((n) => typeOf(preset(GAME, n, version))))].filter(Boolean), path = base(), ref = path.length ? F.refAt(path) : shell.root();
  // Another kind has other values: it begins as that of the game does, with what both have.
  const pick = F.choice(['type'], type, kinds, (k) => {
    const next = clone(preset(GAME, presetNames(GAME, version).find((n) => typeOf(preset(GAME, n, version)) === k)!, version)!) as Obj, inner = (o: Obj) => (path.length ? (isObj(o.config) ? o.config : {}) : o), from = inner(shell.draft), to = inner(next);
    for (const key of ['probability', 'y', 'lava_level', 'replaceable']) if (key in from && key in to) to[key] = from[key];
    fitted = ''; shell.change(next);
  }, 'Type');
  const head = h('div', { class: 'row-of field-of' }, h('span', { class: 'grow' }, 'Type'), pick);
  if (!ref || !type || (path.length && !isObj(at(path)))) return [card('General', head)];
  const cards = CARDS[type === 'canyon' ? 'canyon' : 'cave'], known = new Set(['type', ...cards.flatMap(([, keys, within]) => (within ? [within] : keys))]), all = F.structOf(ref, at(path))?.fields.map((f) => f.key) ?? [], rest = all.filter((k) => !known.has(k));
  return [...cards.map(([name, keys, within], i) => {
    const p = within ? [...path, within] : path, r = within ? F.refAt(p) : ref, has = r ? F.structOf(r, at(p))?.fields.map((f) => f.key) ?? [] : [], own = keys.filter((k) => has.includes(k));
    return !own.length && i ? undefined : card(name, ...(i ? [] : [head]), ...(r ? F.struct(r, p, own) : []), ...(i ? [] : [chance()]));
  }).filter((c): c is HTMLElement => !!c), ...(rest.length ? [card('More', ...F.struct(ref, path, rest))] : [])];
}
const chance = () => F.following(h('small', { class: 'hint' }), (el) => { const p = carverNow().plan?.probability ?? 0; el.textContent = p > 0 ? tr('carver.chance', Number((p * 100).toPrecision(3)), Number((1 / p).toPrecision(3))) : ''; });

// ---- what is seen ------------------------------------------------------------------------------------------

const MODES = ['space', 'side', 'top', 'section', 'heights', 'stats'] as const, NAMES = { space: '3D', side: 'Side View', top: 'Top View', section: 'Cross Section', heights: 'Height', stats: 'Statistics' } as const;
type Mode = (typeof MODES)[number];
const STYLES = ['cave', 'box', 'world'] as const, STYLE_NAMES = { cave: 'Cave', box: 'Box', world: 'World' } as const;
type Style = (typeof STYLES)[number];
const read = <T extends string>(all: readonly T[], v: string | null): T => (all.includes(v as T) ? v as T : all[0]);
let mode: Mode = read(MODES, keep('mode')), style: Style = read(STYLES, keep('style')), room = keep('room') === 'on', lines = keep('lines') !== 'off', fitted = '', skip = 0, shows: 'before' | 'after' | 'both' = 'both', marked = keep('marked') !== 'off', range = Number(keep('range')) || undefined, usual = 16;
const right = h('section', { class: 'noise-view' }), space = h('canvas', { class: 'noise-canvas space', tabIndex: 0, 'aria-label': 'Carver Preview' }), flat = h('canvas', { class: 'noise-canvas', tabIndex: 0, 'aria-label': 'Map' }), over = h('canvas', { class: 'over-canvas' }), chart = h('canvas', { class: 'noise-canvas chart' }), stats = h('div', { class: 'stats carve-stats' }), comparing = h('span', { class: 'comparing' }), modes = h('div', { class: 'noise-modes', role: 'tablist' }), facts = h('div', { class: 'facts' }), note = h('p', { class: 'hint warn' }), legend = h('div', { class: 'carve-legend' }), spot = h('span', { class: 'hint' }), tools = h('div', { class: 'noise-tools' });
const cut: Cut = { plane: 'xy', x: 8, y: 40, z: 8, size: 160 }, sizes = { side: 160, top: 384 }, scene: { size: number; seamless: boolean; style: 'voxel'; level: number; off?: readonly [number, number, number] } = { size: 128, seamless: false, style: 'voxel', level: 0 }, turn: Turn = { yaw: 0.62, pitch: 0.5 };
const sheets = new Sheets(), sheet = sheets.sheet(flat, () => drawOver());
/** How high the ground is: above it there is nothing to carve. */
const crustAt = (x: number, z: number) => (worldNow().scene ? groundNow().topOf(x, z) : 1e9);
const solidAt = (x: number, y: number, z: number) => !worldNow().scene || groundNow().solid(Math.floor(x), Math.floor(y), Math.floor(z)) > 0;
/** The `n`th one near a place that goes through the ground, and not only through the air above it. */
function seek(x: number, z: number, n: number): Start | undefined {
  const c = carverNow();
  let first: Start | undefined;
  for (let i = 0; i < 400; i++) { const s = c.find(Math.floor(x / 16), Math.floor(z / 16), i); if (!s) break; first ??= s; const all = [...tunnelsOf(s)].flatMap((t) => (t.holes.length ? [t.holes[Math.floor(t.holes.length / 2)]] : [])); if (all.some((o) => solidAt(o.x, o.y + o.high, o.z)) && n-- <= 0) return s; }
  return first;
}
/** Goes to one that begins near here, so that there is something to be seen. */
function fit(start = seek(cut.x, cut.z, skip)): Start | undefined {
  if (!start) return undefined;
  const all = [...tunnelsOf(start)].filter((t) => t.holes.length).sort((a, b) => b.holes.length - a.holes.length), holes = all.flatMap((t) => t.holes), under = all.find((t) => { const o = t.holes[Math.floor(t.holes.length / 2)]; return solidAt(o.x, o.y + o.high, o.z); }) ?? all[0], n = Math.floor(under.holes.length / 2), mid = under.holes[n], next = under.holes[Math.min(under.holes.length - 1, n + 4)], along = Math.abs(next.x - mid.x) > Math.abs(next.z - mid.z), ends = (k: 'x' | 'y' | 'z', by: 'wide' | 'high') => { const l = Math.min(...holes.map((o) => o[k] - o[by])), m = Math.max(...holes.map((o) => o[k] + o[by])); return [l, m] as const; };
  Object.assign(cut, { x: Math.round(mid.x), y: Math.round(mid.y), z: Math.round(mid.z) });
  const [a, b] = ends('x', 'wide'), [c, d] = ends('z', 'wide');
  scene.size = Math.max(64, Math.min(112, Math.ceil((Math.max(b - a, d - c) + 16) / 16) * 16));
  // The box is cut across it, at a side that one looks at.
  scene.off = along ? [-0.5, 0, -0.12] : [-0.12, 0, -0.5];
  // Else one is within it, and looks along.
  if (scene.seamless) Object.assign(turn, { yaw: Math.atan2(next.x - mid.x, mid.z - next.z), pitch: 0.05 });
  stage.height_ = scene.seamless ? Math.floor(mid.y) + 0.6 : cut.y;
  return start;
}
/** Another world, or another kind: one begins anew there. Files that are changed elsewhere leave one where one is. */
const placeKey = () => JSON.stringify([shell.version, dimensionNow(), seed, kindNow()]);
function settle() { const by = placeKey(); if (fitted === by) return; const back = !fitted && recall(by); fitted = by; if (back) { showTools(); return; } skip = 0; cut.x = cut.z = 8; fit(); showTools(); }
/** Where one was in each file, for when it is opened again. */
type Kept = Record<string, { by: string; x: number; y: number; z: number; up: number; plane: Cut['plane']; yaw: number; pitch: number; box: number; off?: readonly [number, number, number]; side: number; top: number; skip: number; dimension: string }>;
const places = (): Kept => { try { return JSON.parse(keep('places') ?? '{}') as Kept; } catch { return {}; } };
let keeping: ReturnType<typeof setTimeout> | undefined, asked = '';
function remember() {
  clearTimeout(keeping);
  keeping = setTimeout(() => {
    if (!fitted) return;
    const all = places();
    // The one that was used last goes to the end; the first are let go.
    delete all[shell.file];
    all[shell.file] = { by: fitted, x: cut.x, y: cut.y, z: cut.z, up: stage.height(), plane: cut.plane, yaw: turn.yaw, pitch: turn.pitch, box: scene.size, ...(scene.off ? { off: scene.off } : {}), side: sizes.side, top: sizes.top, skip, dimension };
    const text = JSON.stringify(Object.fromEntries(Object.entries(all).slice(-40)));
    if (text !== asked) keep('places', (asked = text));
  }, 250);
}
function recall(by: string): boolean {
  const p = places()[shell.file];
  if (p?.by !== by) return false;
  Object.assign(cut, { x: p.x, y: p.y, z: p.z, plane: p.plane }); Object.assign(turn, { yaw: p.yaw, pitch: p.pitch }); Object.assign(sizes, { side: p.side, top: p.top });
  scene.size = p.box; scene.off = p.off; skip = p.skip; stage.height_ = p.up;
  return true;
}

// ---- in 3D

const skins = new Skins(shelf, (blocks) => shell.send({ type: 'looks', version: shell.version, blocks }));
const grounds = new WeakMap<object, ReturnType<typeof groundIn>>();
const groundNow = () => { const s = worldNow().scene!.spec; let g = grounds.get(s); if (!g) grounds.set(s, (g = groundIn(s, 8))); return g; };
/** What is around the caves, when there is nothing else. */
const ROCK: Sky = { over: [0.075, 0.08, 0.095], mist: [0.075, 0.08, 0.095], light: [1, 1, 1] };
const stage = stageOf({
  skins, canvas: space, turn, place: cut, scene, free: () => style !== 'box', exact: () => (style === 'world' ? exactNow() : undefined), id: () => idNow() + JSON.stringify([style, style !== 'cave' && marked, beforeNow() && [shows, shell.saved], chosenNow()?.n]), at: () => groundNow().solid,
  reach: () => { const s = worldNow().scene!.shape; return { low: s.bottom, high: s.top, sea: s.sea }; }, sky: () => (style === 'cave' ? ROCK : worldNow().scene?.sky ?? SKIES.day),
  // All of it is made, also what is not seen from the sky; for the caves alone nothing of the world is.
  spec: (look) => { const s = worldNow().scene!.spec, { bottom, top, sea = 63 } = spanNow(), { flora, ...ground } = s.ground!; const alone = style === 'cave', lava = lavaNow(), old = beforeNow(), pick = chosenNow(); return { ...s, layers: undefined, look: { ...look, whole: true }, ground: { ...ground, ...(alone ? {} : { flora }), carve: { json: old && shows === 'before' && !pick ? old : shell.draft, ...(pick ? { chosen: pick.columns } : old && shows === 'both' ? { before: old } : !alone && marked ? { mark: true } : {}), index: worldNow().index, bottom, top, sea, ...(alone ? { alone, ...(lava === undefined ? {} : { lava }) } : {}) } } }; },
  told: () => { stage.draw(); telling ??= setTimeout(() => { telling = undefined; showLegend(); }, 120); },
});
let telling: ReturnType<typeof setTimeout> | undefined;
stage.active = () => mode === 'space';
/** What the game makes the world from: the file as it is here now, and a biome for it if none has it. */
let exactBy: { by: string; is: { dimension: string; extra: Record<string, string>; files: WorldFiles } } | undefined, looked: { by: string; is: ReturnType<typeof lookOf> } | undefined;
function exactOf() {
  const w = worldNow(), by = JSON.stringify([shell.version, shell.id, shell.draft, dimensionNow(), filesRev]);
  if (exactBy?.by === by) return exactBy.is;
  const folder = isFlat(shell.version) ? 'worldgen/carver' : 'worldgen/configured_carver', own = { [fileOf(folder, full(shell.id))]: JSON.stringify(shell.draft) };
  if (w.used) return (exactBy = { by, is: { dimension: dimensionNow(), extra: own, files } }).is;
  const d = dimensionsOf(files, shell.version)[dimensionNow()], g = d && isObj(d.generator) ? d.generator : {}, type = typeof d?.type === 'string' ? files.types[full(d.type)] ?? preset(DIMENSIONS as unknown as Presets, short(full(d.type)), shell.version) : isObj(d?.type) ? d.type : undefined, plain = w.is && biomesIn(w.is).find((b) => /plains$|nether_wastes$|the_end$/.test(b)), like = biomeOf(plain ?? 'minecraft:plains', files, shell.version)!, biome = { ...clone(like) as Obj, carvers: isObj(like.carvers) ? { air: [full(shell.id)] } : [full(shell.id)] };
  const p = previewOf(type ?? preset(DIMENSIONS as unknown as Presets, 'overworld', shell.version)!, spanNow(), (g.settings ?? 'minecraft:overworld') as Val, { type: 'minecraft:fixed', biome: PREVIEW });
  return (exactBy = { by, is: { dimension: PREVIEW, extra: { ...p.files, ...own, [fileOf('worldgen/biome', PREVIEW)]: JSON.stringify(biome) }, files: withFiles(files, { ...p, biomes: { [PREVIEW]: biome } }) } }).is;
}
const exact = exactly({
  shelf, post: (m) => shell.send(m as never), version: () => shell.version, seed: () => String(worldSeed(seed)), dimension: () => exactOf().dimension, structures: () => false, saved: () => false, extra: () => exactOf().extra, patience: 1200,
  look: () => { const e = exactOf(); if (looked?.by !== exactBy!.by) looked = { by: exactBy!.by, is: lookOf(e.files, shell.version, e.dimension) }; return looked.is; }, id: () => { exactOf(); return `${exactBy!.by} ${worldSeed(seed)}`; },
  // Each change takes the server some seconds: one asks for it here.
  keep: (n, v) => keep('real.' + n, v) ?? (n === 'exact' ? 'off' : null), told: () => stage.draw(),
});
const exactNow = () => (filesRev ? exact : undefined);

// ---- in 2D

const planeOf = (): Cut => ({ ...cut, size: mode === 'top' ? sizes.top : sizes.side, plane: mode === 'top' ? 'xz' : cut.plane === 'zy' ? 'zy' : 'xy' });
function frame(): Frame | undefined {
  const W = flat.clientWidth, H = flat.clientHeight, [u, v] = (flat.dataset.at ?? '').split(' ').map(Number), c = planeOf(), up = c.plane !== 'xz', per = (H - BELOW) / c.size, mx = LEFT + (W - LEFT) / 2, my = (H - BELOW) / 2;
  if (!W || !H) return undefined;
  const cu = Number.isFinite(u) ? u : c.plane === 'zy' ? c.z : c.x, cv = Number.isFinite(v) ? v : up ? c.y : c.z, hw = (W - LEFT) / 2 / per, hh = c.size / 2;
  return { per, x: (q) => mx + (q - cu) * per, y: (q) => my + (up ? cv - q : q - cv) * per, W, H, left: LEFT, below: BELOW, u0: cu - hw, u1: cu + hw, v0: cv - hh, v1: cv + hh };
}
let overing = false, lastAt: string | undefined;
function drawOver() {
  if (overing) return;
  overing = true;
  // After the picture itself, which is drawn on its way to where one is.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    overing = false;
    const f = (mode === 'side' || mode === 'top') && worldNow().scene ? frame() : undefined;
    if (!f) return;
    const k = devicePixelRatio || 1, g = over.getContext('2d')!;
    if (over.width !== Math.round(f.W * k) || over.height !== Math.round(f.H * k)) { over.width = Math.round(f.W * k); over.height = Math.round(f.H * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, f.W, f.H);
    g.save(); g.beginPath(); g.rect(LEFT, 0, f.W - LEFT, f.H - BELOW); g.clip();
    const until = performance.now() + 14, whole = mode === 'top' ? tintMap(g, f, carverNow(), until, lines && f.per > 0.9, crustAt, carverBefore()) : tintSection(g, f, carverNow(), cut.plane === 'zy' ? 'zy' : 'xy', cut.plane === 'zy' ? cut.x : cut.z, until, solidAt, carverBefore());
    g.restore();
    over.dataset.whole = String(whole);
    if (!whole || flat.dataset.at !== lastAt) { lastAt = flat.dataset.at; drawOver(); }
  }));
}

// ---- how much it is

const AREA = 16;
/** What was counted of a carver; that of before stays while the values change. */
interface Counted { layers: Layers; systems?: Systems; part: number }
const known = new Map<string, Counted>();
let jobs: { by: string; run: Generator<void> }[] = [], ticking: ReturnType<typeof setTimeout> | undefined;
/** Chunks around the middle of the world, one after the other beside all else. */
function* count(c: Carver, into: Counted): Generator<void> {
  const { layers: l } = into, H = l.of.length;
  for (let n = 0; n < AREA * AREA; n++) { const mask = c.chunk((n % AREA) * 9 - 70, Math.floor(n / AREA) * 9 - 70); if (mask) for (let u = 0; u < 256; u++) { const from = u * H, first = mask.indexOf(1, from); if (first < 0) break; if (first >= from + H) continue; const crust = Math.min(H - 1, crustAt(((n % AREA) * 9 - 70) * 16 + (u >> 4), (Math.floor(n / AREA) * 9 - 70) * 16 + (u & 15)) - c.world.bottom); for (let y = first - from; y <= crust; y++) if (mask[from + y]) l.of[y]++; if ((u & 63) === 63) yield; } l.chunks++; yield; }
}
/** Which caves hang together takes longer, and is only looked for where it is shown. */
function* join(c: Carver, into: Counted): Generator<void> {
  const g = groundNow(), work = systemsOf(c, { top: (x, z) => g.topOf(x, z), solid: (x, y, z) => g.solid(x, y, z) > 0, sea: spanNow().sea ?? 63 }, AREA);
  for (;;) { const r = work.next(); if (r.done) { into.systems = r.value; return; } into.part = r.value; yield; }
}
const counted = (c: Carver | undefined, by: string): Counted | undefined => { if (!c) return undefined; let is = known.get(by); if (!is) { if (known.size > 6) known.delete(known.keys().next().value!); known.set(by, (is = { layers: { chunks: 0, of: new Uint32Array(c.world.top - c.world.bottom) }, part: 0 })); } return is; };
const nowBy = () => carveKey(shell.draft), beforeBy = () => carveKey(shell.saved);
function countOn() {
  const all = [[carverNow(), nowBy()], [carverBefore(), beforeBy()]] as const, want: typeof jobs = [];
  for (const [c, by] of all) { const is = counted(c, by); if (is && is.layers.chunks < AREA * AREA) want.push({ by: 'count' + by, run: count(c!, is) }); }
  if (mode === 'stats') for (const [c, by] of all) { const is = counted(c, by); if (is && !is.systems) want.push({ by: 'join' + by, run: join(c!, is) }); }
  // What is on its way goes on; what nobody asks for any more is let go, and begun anew when it is wanted again.
  jobs = want.map((w) => jobs.find((j) => j.by === w.by) ?? (w.by.startsWith('count') && (known.get(w.by.slice(5))!.layers = { chunks: 0, of: new Uint32Array(known.get(w.by.slice(5))!.layers.of.length) }), w));
  clearTimeout(ticking);
  const go = () => {
    const until = performance.now() + 8;
    while (jobs.length && performance.now() < until) if (jobs[0].run.next().done) jobs.shift();
    showFacts();
    if (mode === 'heights') drawChart(); else if (mode === 'stats') showStats();
    if (jobs.length) ticking = setTimeout(go, 10);
  };
  ticking = setTimeout(go, 30);
}
const from = (old: string | undefined, now: string): (Node | string)[] => (old === undefined || old === now ? [now] : [h('span', { class: 'was' }, old), ' → ', now]);
const fact = (name: string, value: (Node | string)[], more = '') => h('div', {}, h('small', {}, name), h('strong', {}, ...value), h('small', {}, more));
function showFacts() {
  const { bottom, top, sea = 63 } = spanNow(), roofed = !!worldNow().scene?.roofed, high = roofed || sea <= bottom ? top : sea;
  const read = (l: Layers | undefined, p = 0) => { if (!l?.chunks) return undefined; const sum = l.of.reduce((n, v) => n + v, 0), below = l.of.subarray(0, high - bottom).reduce((n, v) => n + v, 0), rows = [...l.of.entries()].filter(([, v]) => v).map(([i]) => i + bottom); return { carved: `${((below / (256 * l.chunks * (high - bottom))) * 100).toFixed(2)}%`, blocks: `⌀ ${Math.round(sum / l.chunks).toLocaleString('en-US')}`, start: p ? `1 / ${Number((1 / p).toPrecision(3))}` : '0', y: rows.length ? `${rows[0]} ~ ${rows.at(-1)}` : '-' }; };
  const now = read(known.get(nowBy())?.layers, carverNow().plan?.probability), before = carverBefore(), old = before && read(known.get(beforeBy())?.layers, before.plan?.probability);
  if (now) facts.replaceChildren(fact('Carved', from(old?.carved, now.carved), tr('carver.under', high)), fact('Blocks', from(old?.blocks, now.blocks), tr('carver.per')), fact('Start', from(old?.start, now.start), 'Chunk'), fact('Y', from(old?.y, now.y), `${bottom} ~ ${top - 1}`));
}
/** The caves that hang together, the largest first; one of them is gone to. */
function showStats() {
  const now = known.get(nowBy()), before = carverBefore(), old = before && known.get(beforeBy());
  if (!now?.systems) { if (stats.querySelector('progress')) stats.querySelector('progress')!.value = now?.part ?? 0; else stats.replaceChildren(h('progress', { max: 1, value: now?.part ?? 0 })); return; }
  const by = `${nowBy()} ${old?.systems ? beforeBy() : ''}`;
  if (stats.dataset.by === by && stats.childElementCount > 1) return;
  stats.dataset.by = by;
  const read = (s: Systems | undefined) => { if (!s) return undefined; const n = s.caves.length || 1, large = s.caves[0]?.size ?? 0, meet = s.caves.filter((c) => c.joins).length, whole = (v: number) => Math.round(v).toLocaleString('en-US'); return { many: whole(s.caves.length), large: whole(large), share: `${((large / (s.blocks || 1)) * 100).toFixed(1)}%`, mean: whole(s.blocks / n), doors: whole(s.doors), meet: `${((meet / n) * 100).toFixed(0)}%`, alone: whole(s.caves.filter((c) => !c.doors && !c.joins).length) }; };
  const a = read(now.systems)!, b = read(old?.systems), box = (name: string, k: keyof typeof a, more: string) => h('div', { class: 'stat-box' }, h('small', {}, name), h('strong', {}, ...from(b?.[k], a[k])), h('small', { class: 'hint' }, more));
  const row = (c: Cave, i: number) => { const bar = h('i', { class: 'stat-bar' }); bar.style.width = `${(c.size / now.systems!.caves[0].size) * 100}%`; return h('button', { type: 'button', class: 'cave-row', title: tr('carver.visit'), onclick: () => visit(c) }, h('span', {}, String(i + 1)), h('span', { class: 'size' }, bar, h('span', {}, c.size.toLocaleString('en-US'))), h('span', {}, `${c.low} ~ ${c.high}`), h('span', {}, String(c.doors || '')), h('span', {}, c.joins ? '✓' : ''), h('span', { class: 'hint' }, `${c.x} ${c.y} ${c.z}`)); };
  stats.replaceChildren(h('div', { class: 'stat-boxes' }, box('Systems', 'many', tr('carver.systems', AREA)), box('Largest', 'share', tr('carver.largest', a.large)), box('Mean Size', 'mean', tr('carver.blocks')), box('Entrances', 'doors', tr('carver.doors')), box('Meets Cave Noise', 'meet', tr('carver.meets')), box('Closed', 'alone', tr('carver.closed'))),
    h('div', { class: 'cave-row head' }, ...['', 'Blocks', 'Y', 'Entrances', 'Cave Noise', 'X Y Z'].map((t) => h('span', {}, t))), ...now.systems.caves.slice(0, 40).map(row));
}
/** The cave that is brought out, until something else is carved or it is let go. */
let chosen: { by: string; cave: Cave; columns: number[]; n: number } | undefined;
const chosenNow = () => (chosen?.by === nowBy() && !(style === 'world' && exact.on && exactNow()) ? chosen : undefined);
/** One of the caves in 3D: all of it from outside, or from within. */
function visit(c: Cave, inside = false) {
  mode = 'space'; keep('mode', mode); style = 'cave'; keep('style', style); scene.seamless = true;
  if (!inside) { const s = known.get(nowBy())!.systems!; chosen = { by: nowBy(), cave: c, columns: s.columns(c), n: s.caves.indexOf(c) + 1 }; }
  const wide = Math.hypot(c.x1 - c.x0 + 1, c.high - c.low + 1, c.z1 - c.z0 + 1);
  if (inside) { Object.assign(cut, { x: c.x, y: c.y, z: c.z }); turn.pitch = 0; stage.height_ = c.y + 0.6; } else {
    Object.assign(turn, { yaw: 0.62, pitch: 0.55 });
    const eye = backOf({ x: (c.x0 + c.x1) / 2, y: (c.low + c.high) / 2, z: (c.z0 + c.z1) / 2 }, turn, Math.max(14, wide * 0.78));
    Object.assign(cut, { x: Math.round(eye.x), y: Math.round(eye.y), z: Math.round(eye.z) }); stage.height_ = eye.y;
  }
  view();
}
/** So far one has to see for all of it to be there. */
const farNow = () => { const c = chosenNow()?.cave; return c ? Math.min(32, Math.ceil((Math.hypot(c.x1 - c.x0 + 1, c.high - c.low + 1, c.z1 - c.z0 + 1) * 1.5) / 16) + 5) : 0; };
function drawChart() {
  const c = carverNow();
  if (!c.plan) return;
  if (mode === 'heights') { const old = carverBefore(); drawHeights(chart, heightsOf(c.plan.json.y, spanNow()), known.get(nowBy())?.layers, spanNow(), lavaNow(), [tr('carver.starts'), tr('carver.carved')], old?.plan && { chances: heightsOf(old.plan.json.y, spanNow()), layers: known.get(beforeBy())?.layers }); return; }
  const s = sizesOf(c.plan, spanNow());
  let widths: Float32Array | undefined;
  if (c.plan.kind === 'canyon') { const start = c.find(Math.floor(cut.x / 16), Math.floor(cut.z / 16)); widths = start?.widths ?? new Float32Array(16).fill(1); }
  const old = carverBefore()?.plan, then = old?.kind === c.plan.kind ? sizesOf(old, spanNow()) : undefined, which = room && c.plan.kind === 'cave' ? 'rooms' as const : 'tunnels' as const;
  drawSection(chart, s[which], widths, then?.[which]);
}

// ---- the picture

let waiting = false;
const soon = () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; show(); }); };
function show() {
  if (!shell) return;
  settle(); remember();
  const w = worldNow(), c = carverNow();
  note.textContent = !c.plan ? '' : c.torn ? tr('carver.torn') : !c.find(0, 0, 0, 40) ? tr('carver.none') : filesRev && !w.used ? tr('carver.unused', short(dimensionNow())) : '';
  if (!w.scene) return;
  countOn();
  if (mode === 'space') { sheet.rest(); if (stage.possible()) stage.world(); showLegend(); return; }
  stage.chunks.rest();
  showLegend();
  if (mode === 'section' || mode === 'heights') { sheet.rest(); drawChart(); return; }
  if (mode === 'stats') { sheet.rest(); showStats(); return; }
  const { sea, bottom, fluid } = w.scene.shape;
  sheets.world(w.by, () => w.scene!.spec);
  sheet.draw({ cut: planeOf(), of: mode === 'top' ? 'ground' : 'section', axes: true, roofed: w.scene.roofed, fluid, ...(sea > bottom ? { sea } : {}) });
  drawOver();
}
function showLegend() {
  const mark = (color: string, text: string) => { const i = h('i', { class: 'swatch' }); i.style.background = color; return h('span', {}, i, text); };
  if (mode === 'space') { const { have, all } = style === 'world' && exact.on && exactNow() ? { have: 0, all: 0 } : stage.chunks.state(); const old = beforeNow() && shows === 'both' && !(style === 'world' && exact.on && exactNow()); const pick = chosenNow(); legend.replaceChildren(...(pick ? [h('span', { class: 'pill chosen' }, mark('#ffcc66', `Cave ${pick.n} · ${pick.cave.size.toLocaleString('en-US')} · Y ${pick.cave.low} ~ ${pick.cave.high}`), h('button', { type: 'button', class: 'secondary', onclick: () => visit(pick.cave, true) }, tr('carver.enter')), button('icon', tr('carver.letGo'), () => { chosen = undefined; view(); }, '✕'))] : old ? [mark(MADE, 'New'), mark(GONE, 'Gone')] : style !== 'cave' && marked ? [mark(MARKED, 'Carver')] : []), ...(all && have < all ? [h('span', {}, `${have} / ${all} Chunk`)] : [])); } else legend.replaceChildren(...(beforeNow() && (mode === 'side' || mode === 'top') ? [mark(MADE, 'New'), mark(GONE, 'Gone'), mark(SAME, 'Same'), ...(mode === 'side' ? [mark('#2e3036', 'Cave Noise')] : [])] : beforeNow() && mode === 'heights' ? [mark(GONE, 'Before')] : mode === 'side' ? [mark(MARKED, 'Carved'), mark('#2e3036', 'Cave Noise')] : mode === 'top' ? [mark('linear-gradient(90deg, #3a5a9a, #7fb07a, #e8d9a0)', 'Highest carved block'), ...(lines ? [mark('#ffd35c', 'Start')] : [])] : mode === 'section' ? [h('span', {}, tr('carver.mean'))] : []));
}
function view() {
  modes.replaceChildren(...MODES.map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === mode), 'data-mode': m, onclick: () => { mode = m; keep('mode', m); view(); } }, NAMES[m])));
  const c = h('input', { type: 'checkbox', checked: compare, onchange: () => { compare = c.checked; keep('compare', compare ? 'on' : 'off'); view(); } });
  comparing.replaceChildren(h('label', { class: 'round-check', title: tr('carver.compareTip') }, c, tr('density.compare')));
  scene.seamless = style !== 'box'; stage.chunks.hollow = style === 'cave';
  space.hidden = mode !== 'space'; flat.hidden = over.hidden = mode !== 'side' && mode !== 'top'; chart.hidden = mode !== 'section' && mode !== 'heights'; stats.hidden = mode !== 'stats';
  stage.sight = Math.max(range ?? usual, farNow());
  exact.cover.style.display = mode === 'space' && style === 'world' ? '' : 'none';
  showTools(); soon();
}
/** The way to the caves that noise makes: to the noise settings of the dimension, or to a file that takes the place of those of the game. */
function noiseCaves(): HTMLElement[] {
  const g = dimensionsOf(files, shell.version)[dimensionNow()]?.generator, id = isObj(g) && typeof g.settings === 'string' ? full(g.settings) : undefined, json = worldNow().scene?.spec.ground?.json;
  if (!id || !json) return [];
  const own = files.settings[id] !== undefined;
  return [h('button', { type: 'button', class: 'secondary textER', title: own ? tr('carver.openNoise', short(id)) : tr('carver.copyNoise', short(id)), onclick: () => shell.send(own ? { type: 'open', kind: 'settings', id } : { type: 'copy', kind: 'settings', id, json, over: true }) }, tr('carver.editNoise'))];
}
function showTools() {
  if (tools.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text') return;
  const field: HTMLInputElement = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = field.value; keep('seed', seed); soon(); } }), worlds = h('select', { 'aria-label': 'Dimension', title: tr('carver.noise'), onchange: () => { dimension = worlds.value; redraw(); view(); } }, ...dimensions().map((d) => h('option', { value: d }, d.replace(/^minecraft:/, ''))));
  worlds.value = dimensionNow();
  const place = (n: 'x' | 'y' | 'z') => coordinate(n, tr('noise.middle'), Math.round(n === 'y' && mode === 'space' ? stage.height() : cut[n]), () => (mode === 'space' ? stage.stride() : planeOf().size), (v) => { if (n === 'y' && mode === 'space') stage.height_ = v; cut[n] = v; soon(); }), many = <T extends string>(all: readonly T[], now: T, names: Record<T, string>, change: (v: T) => void) => h('div', { class: 'segments', role: 'radiogroup' }, ...all.map((v) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === now), onclick: () => { change(v); view(); } }, names[v])));
  const solid = mode === 'space', map = mode === 'side' || mode === 'top', check = (text: string, is: boolean, change: (v: boolean) => void) => { const c = h('input', { type: 'checkbox', checked: is, onchange: () => { change(c.checked); view(); } }); return h('label', { class: 'round-check' }, c, text); };
  tools.replaceChildren(
    ...(solid ? [many(STYLES, style, STYLE_NAMES, (v) => { style = v; keep('style', v); scene.seamless = v !== 'box'; stage.chunks.clear(); if (v === 'box') Object.assign(turn, { yaw: 0.62, pitch: 0.5 }); fit(seek(cut.x, cut.z, 0)); })] : []),
    ...(mode === 'side' ? [many(['xy', 'zy'] as const, cut.plane === 'zy' ? 'zy' : 'xy', { xy: 'XY', zy: 'ZY' }, (v) => { cut.plane = v; })] : []),
    ...(mode === 'section' && kindNow() === 'cave' ? [many(['tunnel', 'room'] as const, room ? 'room' : 'tunnel', { tunnel: 'Tunnel', room: 'Room' }, (v) => { room = v === 'room'; keep('room', room ? 'on' : 'off'); })] : []),
    ...(solid || map ? [button('secondary', tr('noise.fit'), () => { if (style === 'box') Object.assign(turn, { yaw: 0.62, pitch: 0.5 }); Object.assign(sizes, { side: 160, top: 384 }); fit(seek(cut.x, cut.z, 0)); view(); }, tr('noise.fit')), button('secondary', tr('carver.nextTip'), () => { skip++; const x = cut.x, z = cut.z; cut.x = cut.z = 8; if (!fit()) Object.assign(cut, { x, z }); view(); }, tr('carver.next')), ...(['x', 'y', 'z'] as const).filter((n) => mode !== 'top' || n !== 'y').map(place)] : []),
    ...(solid && beforeNow() ? [many(['before', 'after', 'both'] as const, shows, { before: 'Before', after: 'After', both: 'Diff' }, (v) => { shows = v; })] : []),
    ...(solid && style !== 'box' ? [reach()] : []), ...(solid && style !== 'cave' ? [check('Carver', marked, (v) => { marked = v; keep('marked', v ? 'on' : 'off'); })] : []),
    ...(solid ? [speedField()] : []), ...(mode === 'top' ? [check('Tunnel', lines, (v) => { lines = v; keep('lines', v ? 'on' : 'off'); })] : []),
    ...(solid && style === 'world' && exactNow() ? [exact.el, exact.lights()] : []),
    h('span', { class: 'field-of' }, worlds), ...noiseCaves(), h('label', { class: 'field-of' }, 'Seed', field), button('icon shuffle', tr('feature.shuffle'), () => { seed = String(Math.floor(Math.random() * 2 ** 32)); keep('seed', seed); view(); }, icon('shuffle')), tallness.field(), spot);
}
/** How far one sees, in chunks: for this editor by itself. */
function reach(): HTMLElement {
  const text = h('small', { class: 'hint' }), bar = h('input', { type: 'range', min: '2', max: '32', step: '1', 'aria-label': 'Chunk', oninput: () => { range = Number(bar.value); keep('range', bar.value); stage.sight = Math.max(range, farNow()); tell(); } }), tell = () => { text.textContent = `${bar.value} Chunk`; };
  bar.value = String(range ?? usual); tell();
  return h('label', { class: 'field-of tall-field', title: tr('carver.range') }, tr('carver.rangeName'), bar, text);
}
const between: HTMLElement = divider((part) => share(part)), stageBox = h('div', { class: 'noise-stage tall' }, space, flat, over, chart, stats), tallness = tall({ box: right, stage: stageBox, usual: 1, keep, active: () => true });
let wide = Number(keep('share'));
function share(to?: number | null) { if (to !== undefined) { wide = to ?? 0; keep('share', String(wide)); } left.parentElement!.style.setProperty('--left', `${((wide || 0.42) * 100).toFixed(2)}%`); between.title = tr('world.divider'); }
function buildView() {
  shell.send({ type: 'settings' });
  shell.send({ type: 'worldFiles' });
  window.addEventListener('focus', () => { shell.send({ type: 'settings' }); shell.send({ type: 'worldFiles' }); });
  right.append(h('h2', {}, 'Carving Preview'), h('div', { class: 'view-head' }, modes, h('span', { class: 'grow' }), comparing), stageBox, tallness.grip, legend, facts, note, tools);
  tallness.watch();
  new ResizeObserver(() => stage.draw()).observe(space);
  for (const c of [flat, chart]) new ResizeObserver(() => { if (c.clientWidth) soon(); }).observe(c);
  space.after(exact.cover, exact.told);
  walk(() => mode === 'space', (r, a, up, whole) => {
    if (mode === 'space') {
      const far = stage.stride();
      stage.go(r * far, a * far, up * far); remember();
    } else if (mode === 'side' || mode === 'top') { const to = placeAt(planeOf(), r * planeOf().size, -a * planeOf().size); Object.assign(cut, { x: cut.x + whole(to[0] - cut.x, 0), y: cut.y + whole(to[1] - cut.y, 1), z: cut.z + whole(to[2] - cut.z, 2) }); soon(); }
    showTools();
  }, () => stage.stride());
  let hold: { x: number; y: number; turn: Turn; cut: Cut; far: boolean } | undefined;
  for (const c of [space, flat]) {
    c.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
    c.onpointerdown = (e) => { if (e.button === 1) return; c.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, turn: { ...turn }, cut: planeOf(), far: false }; };
    c.onpointercancel = () => { hold = undefined; };
  }
  space.onpointermove = (e) => { if (!hold) return; Object.assign(turn, turned(hold.turn, e.clientX - hold.x, e.clientY - hold.y, stage.lowest(), 1.5)); stage.draw(); remember(); };
  space.onpointerup = (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 4 && style === 'world' && exact.on && exactNow()) void exact.point(e, space, stage.camera(), turn, 1 / LENS); hold = undefined; };
  speedWheel(space);
  flat.onpointermove = (e) => {
    const r = flat.getBoundingClientRect(), k = (flat.clientHeight - BELOW) / planeOf().size;
    if (hold) { if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 3) hold.far = true; if (!hold.far) return; const [x, y, z] = placeAt(hold.cut, (hold.x - e.clientX) / k, (hold.y - e.clientY) / k); Object.assign(cut, { x: Math.round(x), y: Math.round(y), z: Math.round(z) }); showTools(); soon(); return; }
    const p = sheet.at(e.clientX - r.left, e.clientY - r.top);
    spot.textContent = p ? `X ${Math.floor(p.x)}  ${mode === 'top' ? '' : `Y ${Math.floor(p.y)}  `}Z ${Math.floor(p.z)}${mode === 'side' && carverNow().has(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) ? '  Carved' : ''}` : '';
  };
  flat.onpointerup = () => { hold = undefined; };
  flat.onpointerleave = () => { spot.textContent = ''; };
  flat.addEventListener('wheel', (e) => { e.preventDefault(); const m = mode === 'top' ? 'top' : 'side'; sizes[m] = Math.round(Math.max(24, Math.min(m === 'top' ? 4096 : 1024, sizes[m] * 1.25 ** turns(e)))); soon(); }, { passive: false });
}

// ---- the page ----------------------------------------------------------------------------------------------

const picker = presetPicker({ files: () => GAME, version: () => shell.version, json: () => shell.draft, label: title, choose(json) { fitted = ''; shell.change(json); } }), left = h('section', { class: 'feature-values' });
function draw(now: Shell, body: HTMLElement) {
  shell = now;
  if (!fitted) dimension ||= places()[shell.file]?.dimension ?? '';
  const scroll = left.scrollTop, active = document.activeElement as HTMLElement | null, focus = active && left.contains(active) ? active.dataset.path ?? active.dataset.field : undefined;
  follow = [];
  picker.show();
  left.replaceChildren(...panel());
  body.classList.add('feature', 'carver');
  if (!right.childElementCount) buildView();
  if (left.parentElement !== body) body.replaceChildren(picker.el, left, between, right);
  share();
  view();
  left.scrollTop = scroll;
  if (focus) { const el = left.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"], [data-field="${CSS.escape(focus)}"]`); if (el && el.getAttribute('role') !== 'combobox') el.focus({ preventScroll: true }); }
}
worldPage({
  resource: (now) => (/\/worldgen\/configured_carver\//.test(now.file.replace(/\\/g, '/')) ? 'worldgen/configured_carver' : 'worldgen/carver'),
  start: (now) => clone(preset(GAME, 'cave', now.version)!) as Obj,
  draw,
  follow(now) { shell = now; for (const f of follow) f(); picker.show(); soon(); },
  receive(m, now) {
    shell = now;
    if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); usual = Math.max(2, Math.min(32, Number(m.renderDistance) || 16)); stage.sight = Math.max(range ?? usual, farNow()); stage.draw(); showTools(); return; }
    if (m.type === 'looks') { void shelf.add(m as unknown as Looks).then(() => stage.draw()); return; }
    if (m.type === 'worldFiles') { const next = m.files as WorldFiles, of = (f: WorldFiles) => JSON.stringify([f.functions, f.noises, f.settings, f.dimensions, f.types]); if (JSON.stringify(next) !== JSON.stringify(files) || !filesRev) { if (of(next) !== of(files)) groundRev++; files = next; filesRev++; redraw(); showTools(); } return; }
    if (m.type === 'realLooks') { exact.learn(m as never); return; }
    if (m.type === 'real' || m.type === 'realChunks') exact.take(m as never);
  },
});
