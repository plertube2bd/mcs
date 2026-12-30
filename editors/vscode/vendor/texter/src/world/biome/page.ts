/** The page of BiomER: the tabs at the left, and beside them the values of one, below a picture of the biome where they change how it looks. */
import { isDelete, turns } from '../../item/webview/keys.ts';
import type { Looks } from '../feature/looks.ts';
import { Shelf } from '../feature/view.ts';
import { Skins } from '../chunks/skins.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { exactly } from '../seeds/exact.ts';
import { lookOf } from '../seeds/world.ts';
import type { WorldFiles } from '../seeds/protocol.ts';
import { worldSeed } from '../structure/random.ts';
import { fileOf, PREVIEW, previewOf, withFiles } from '../real/preview.ts';
import { LENS } from '../chunks/camera.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Field, Issue, Resolved } from '../../item/core/engine.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { form, tagButton } from '../../item/webview/form.ts';
import BIOMES from '../../../data/world/biomes.json';
import CARVERS from '../../../data/world/carvers.json';
import CLIMATES from '../../../data/world/climates.json';
import DENSITIES from '../../../data/world/densities.json';
import DIMENSIONS from '../../../data/world/dimensions.json';
import NOISES from '../../../data/world/noises.json';
import PLANTS from '../../../data/world/plants.json';
import RULES from '../../../data/world/rules.json';
import SETTINGS from '../../../data/world/settings.json';
import WARMTHS from '../../../data/world/warmths.json';
import type { WorldSpec } from '../chunks/build.ts';
import { skyOf, withBiome, type Sky } from '../chunks/sky.ts';
import { strideOf } from '../chunks/camera.ts';
import { stageOf } from '../chunks/stage.ts';
import { game as vanilla } from '../feature/game.ts';
import { typeOf } from '../feature/numbers.ts';
import { outcomeOf } from '../feature/placing.ts';
import { shapeOf, type Ground } from '../ground/ground.ts';
import { listOf, type Reports } from '../realm/climate.ts';
import { divider } from '../webview/divider.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { coordinate as placeField } from '../webview/coordinate.ts';
import { paces, walk } from '../webview/walk.ts';
import { attributeCards, fold, unfold } from '../webview/attributes.ts';
import { icon } from '../webview/icons.ts';
import { worldPage, type Shell } from '../webview/shell.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { css } from '../dimension/core.ts';
import { attribute, attributesNow, CATEGORIES, COLORS, colorPath, colorsOf, fallOf, mobOf, mobsOf, needed, newMob, Order, ownColor, sceneOf, shownColors, SOUNDS, spawnsPath, STEPS, stepsOf, unpacked, withColor, withMob, withMobs, withStep, type Part } from './core.ts';
import { SliceView } from '../chunks/slices.ts';
import { fallsAlone, type Time } from './picture.ts';
import { caveOf, groundIn, libraryOf, likeOf, namedIn, realmOf, settingsOf, skyAt, specOf, startOf, tintsOf, type Files, type Setting } from './world.ts';

type Struct = Extract<Resolved, { kind: 'struct' }>;
const presets = unpacked(BIOMES as never), dimensions = DIMENSIONS as unknown as Presets;
const TABS = { overview: 'Overview', climate: 'Climate', visual: 'Visual Effects', audio: 'Audio', mobs: 'Mob Spawning', features: 'Features', carvers: 'Carvers', attributes: 'Attributes' } as const;
type Tab = keyof typeof TABS;
/** The names of the values are those of the game, in every language. */
const title = (key: string) => key.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
let tab: Tab = 'overview', time: Time = 'day', weather: boolean | undefined, category: string = 'monster';
const open = new Set<number>();
// They have a tab of their own.
fold('gameplay/natural_mob_spawns');
let shell: Shell;

const key = (p: Path) => JSON.stringify(p), at = (p: Path) => get(shell.draft, p) as Val | undefined;
const put = (path: Path, value: Val | undefined, redraw = true, hold?: string) => shell.change(set(shell.draft, path, value) as Obj, redraw, hold);
const rootFields = () => (shell.engine.resolve(shell.root(), shell.draft) as Struct).fields;
const fieldOf = (...path: string[]): Field | undefined => { let fields = rootFields(), f: Field | undefined; for (const [i, k] of path.entries()) { f = fields.find((x) => x.key === k); if (!f) return undefined; if (i < path.length - 1) { const r = shell.engine.resolve(f.type, at(path.slice(0, i + 1))); fields = r.kind === 'struct' ? r.fields : []; } } return f; };
const button = (cls: string, name: string, onclick: (e: MouseEvent) => void, ...content: (Node | string)[]) => { const b = h('button', { type: 'button', class: cls, title: name, 'aria-label': name, onclick }); b.append(...content); return b; };
const ids = (registry: string) => shell.engine.data.ids(registry).map((value) => ({ value }));
/** What follows the values without being drawn anew. */
let follow: (() => void)[] = [];
const following = <T,>(el: T, what: (el: T) => void): T => { const run = () => what(el); run(); follow.push(run); return el; };
/** Those that have the focus stay as they are typed. */
const show = (el: HTMLInputElement, v: string) => { if (document.activeElement !== el) el.value = v; };

/** In a cave it is dark further away. */
const CAVE: Sky = { over: [0.03, 0.035, 0.045], mist: [0.03, 0.035, 0.045], light: [0.8, 0.8, 0.8], fog: [16, 110] };
// ---- the picture -------------------------------------------------------------------------------------------

/** The colors of the dimension that a biome is in, which it has where it says nothing else. */
function air(): Partial<Record<Part, string>> {
  const { world } = sceneOf(shell.draft, shell.id), d = preset(dimensions, world === 'nether' ? 'the_nether' : world === 'end' ? 'the_end' : 'overworld', shell.version);
  if (!d) return {};
  const of = (id: string) => css(attribute(d, 'visual/' + id));
  return { sky: of('sky_color') ?? (world === 'overworld' ? undefined : '#000000'), fog: of('fog_color') ?? (world === 'nether' ? '#330808' : undefined), water_fog: of('water_fog_color') };
}
const isWet = () => fallOf(shell.draft).fall !== 'none', falling = () => isWet() && (weather ?? fallOf(shell.draft).fall === 'snow');
/** What was chosen last stays for the next biome. */
function keep(name: string, value?: string): string | null { try { if (value !== undefined) localStorage.setItem('biome.' + name, value); return localStorage.getItem('biome.' + name); } catch { return null; } }
let mode: '3d' | '2d' = keep('mode') === '2d' ? '2d' : '3d', seed = keep('seed') ?? '0';
const game: Files = { functions: DENSITIES as unknown as Presets, noises: NOISES as unknown as Presets, settings: SETTINGS as unknown as Presets, rules: RULES as unknown as Presets, warmths: WARMTHS as Record<string, number>, plants: PLANTS as unknown as Files['plants'] };
const place = { x: 0, y: 0, z: 0 }, turn: Turn = { yaw: 0.62, pitch: 0.3 }, LEVEL = 0.36;
interface World { of: Setting; id: string; spec: Omit<WorldSpec, 'look'>; ground?: Ground; type: Obj }
let world: World | undefined, last: { draft: Obj; by: string } | undefined, filesAt = 0;
/** The world of the biome as it is now; another one only when something else than a color or a sound is changed. */
function worldNow(): World {
  const { draft: json, version, id } = shell, by = `${version} ${seed} ${filesAt}`;
  if (world && last?.draft === json && last.by === by) return world;
  last = { draft: json, by };
  const like = likeOf(json, id, presets, version), scene = sceneOf(json, id).world, realm = realmOf(like, scene === 'overworld' ? listOf(CLIMATES as unknown as Reports, 'overworld', version) : undefined), of: Setting = { json, id, version, seed, like, realm, world: scene, library: libraryOf(game, files) };
  const spec = specOf(game, of), { ground } = spec, now = JSON.stringify([like, scene, by, ground!.flora, ground!.warmths['minecraft:' + like]]);
  if (world?.id === now) { world.of = of; return world; }
  return (world = { of, id: now, spec, type: preset(dimensions, scene === 'nether' ? 'the_nether' : scene === 'end' ? 'the_end' : 'overworld', version) ?? {} });
}
const groundNow = () => { const w = worldNow(); return (w.ground ??= groundIn(w.spec)); };
const canvas = h('canvas', { class: 'noise-canvas space', tabIndex: 0, 'aria-label': 'Biome Preview' });
/** The blocks of the game. */
const shelf = new Shelf(), skins = new Skins(shelf, (blocks) => shell.send({ type: 'looks', version: shell.version, blocks }));
/** What the game needs to make a world of this biome alone. Its colors, sounds and mobs make no other world. */
let worldFiles: WorldFiles | undefined, filesAsked = false, filesRev = 0, exactBy: { by: string; is: { extra: Record<string, string>; files: WorldFiles } } | undefined, looked: { by: string; is: ReturnType<typeof lookOf> } | undefined;
function exactOf() {
  const { effects: _, attributes: __, spawners: ___, spawn_costs: ____, creature_spawn_probability: _____, ...rest } = shell.draft, { of } = worldNow(), by = JSON.stringify([shell.version, shell.id, of.world, rest, filesRev]);
  if (exactBy?.by === by || !worldFiles) return exactBy?.is;
  const json = settingsOf(game, { ...of, realm: { ...of.realm, below: false } }), plain = preset(presets, 'plains', shell.version)!, own = { ...rest, ...(plain.effects === undefined ? {} : { effects: plain.effects }), ...(plain.spawners === undefined ? {} : { spawners: {} }), ...(plain.spawn_costs === undefined ? {} : { spawn_costs: {} }) };
  const p = previewOf(preset(dimensions, of.world === 'nether' ? 'the_nether' : of.world === 'end' ? 'the_end' : 'overworld', shell.version)!, shapeOf(json, shell.version), `minecraft:${of.world}`, { type: 'minecraft:fixed', biome: full(shell.id) });
  return (exactBy = { by, is: { extra: { ...p.files, [fileOf('worldgen/biome', full(shell.id))]: JSON.stringify(own) }, files: withFiles(worldFiles, p) } }).is;
}
const exact = exactly({
  shelf, post: (m) => shell.send(m as never), version: () => shell.version, seed: () => String(worldSeed(seed)), dimension: () => PREVIEW, structures: () => false, saved: () => false, extra: () => exactOf()!.extra, patience: 1200, times: { dim: () => time !== 'day' || falling() },
  look: () => { const e = exactOf()!, by = JSON.stringify([exactBy!.by, shell.draft.effects, shell.draft.attributes]); if (looked?.by !== by) looked = { by, is: lookOf(withFiles(e.files, { biomes: { [full(shell.id)]: shell.draft } }), shell.version, PREVIEW) }; return looked.is; },
  id: () => { exactOf(); return `${exactBy!.by} ${worldSeed(seed)}`; }, keep: (n, v) => keep('real.' + n, v), told: () => stage.draw(),
});
function exactNow() { if (!filesAsked) { filesAsked = true; shell.send({ type: 'worldFiles' }); } return worldFiles ? exact : undefined; }
/** The ground of the game is higher or lower than what was computed: one begins above it. */
let risen = '', bent = '';
async function rise() {
  const by = `${exactBy?.by} ${seed} ${place.x} ${place.z}`;
  if ((risen === by && bent === by) || !exact.on || worldNow().of.world === 'nether') return;
  const y = await exact.layer.top(place.x, place.z);
  if (y === undefined) return;
  if (risen !== by) { risen = by; stage.height_ = y + 18; showTools(); stage.draw(); }
  // On a mountain there is only sky ahead: one looks down to where the ground goes on. That may come later.
  const [i, k] = strideOf(turn, 0, 36), on = await exact.layer.top(Math.floor(place.x + i), Math.floor(place.z + k));
  if (on === undefined || bent === by) return;
  bent = by;
  if (turn.pitch === LEVEL) { turn.pitch = Math.max(LEVEL, Math.min(0.95, Math.atan2(y + 18 - on, 36))); stage.draw(); }
}
const stage = stageOf({
  exact: exactNow, skins, canvas, turn, place, scene: { size: 128, seamless: true, style: 'voxel', level: 0 }, id: () => worldNow().id, at: () => groundNow().solid,
  reach: () => { const s = shapeOf(worldNow().spec.ground!.json, shell.version); return { low: s.bottom, high: s.top, sea: s.sea }; },
  spec: (look) => ({ ...worldNow().spec, look }), tints: () => tintsOf(shell.draft, shell.version),
  sky: () => skyNow(),
  told: () => stage.draw(),
});
const skyNow = (): Sky => { const { of, type } = worldNow(); return of.realm.below ? CAVE : of.world === 'overworld' ? skyAt(skyOf(withBiome(type, shell.draft)), time, falling()) : skyOf(withBiome(type, shell.draft)); };
/** The same world where it is cut through the place one is at, from the side. */
const flat = h('canvas', { class: 'noise-canvas biome-slice', tabIndex: 0, 'aria-label': 'Biome Preview' }), slices = new SliceView(flat), cut: { plane: 'xy' | 'zy'; y: number; size: number } = { plane: keep('plane') === 'zy' ? 'zy' : 'xy', y: 64, size: 72 };
/** The middle is where the ground is in the lower half of the picture. */
function level() { const w = worldNow(); cut.y = w.of.world === 'nether' || w.of.realm.below ? Math.round(stage.height()) : Math.round(groundNow().surfaceOf(place.x, place.z).y + cut.size * 0.16); }
function drawSlice() {
  const sky = skyNow(), css = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join()})`;
  // The sky, and what falls from it, is behind the blocks.
  fallen.style.background = `linear-gradient(${css(sky.over)}, ${css(sky.mist)})`;
  slices.draw({ plane: cut.plane, at: cut.plane === 'xy' ? place.z : place.x, u: (cut.plane === 'xy' ? place.x : place.z) + 0.5, y: cut.y, size: cut.size, light: sky.light ?? [1, 1, 1], tints: tintsOf(shell.draft, shell.version) });
}
const drawNow = () => (mode === '3d' ? stage.draw() : drawSlice());
/** A little above the plants, where one sees what kind of place it is. */
function home() {
  const w = worldNow();
  Object.assign(place, { x: 0, z: 0 });
  stage.home();
  // The chunks may be there already, and none come any more then.
  risen = bent = ''; setTimeout(() => void rise());
  if (w.of.world !== 'nether' && !w.of.realm.below) { const to = startOf(w.spec, groundNow(), w.of); Object.assign(place, { x: to.x, z: to.z }); stage.height_ = Math.round(to.y + 18); turn.pitch = LEVEL; return; }
  const to = caveOf(w.spec, groundNow());
  if (to) { Object.assign(place, { x: to.x, z: to.z }); stage.height_ = to.y; Object.assign(turn, { yaw: to.yaw, pitch: 0.14 }); }
}
/** Which biome of the game it is like, by which one begins somewhere else. */
let begun = '';
const view = h('section', { class: 'noise-view' }), modes = h('div', { class: 'noise-modes', role: 'tablist' }), times = h('div', { class: 'biome-times', role: 'tablist' }), fallen = h('div', { class: 'biome-over' }), tools = h('div', { class: 'noise-tools' });
const buttons = (['day', 'sunset', 'night'] as const).map((t) => h('button', { type: 'button', role: 'tab', 'data-time': t, onclick: () => { time = t; look(); } }, title(t))), weatherButton = h('button', { type: 'button', class: 'weather', onclick: () => { weather = !falling(); look(); } });
/** Shows the biome as it is now. */
function look() {
  const over = sceneOf(shell.draft, shell.id).world === 'overworld', solid = mode === '3d', below = worldNow().of.realm.below, { fall } = fallOf(shell.draft);
  modes.replaceChildren(...(['3d', '2d'] as const).map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === mode), 'data-mode': m, onclick: () => { mode = m; keep('mode', m); if (m === '2d') level(); look(); showTools(); } }, m.toUpperCase())));
  // The buttons stay: one that is clicked while a value is left would be gone else.
  times.hidden = !over || below;
  for (const b of buttons) b.setAttribute('aria-selected', String(b.dataset.time === time));
  weatherButton.hidden = !isWet();
  weatherButton.setAttribute('aria-pressed', String(falling()));
  weatherButton.replaceChildren(icon(fall === 'snow' ? 'snow' : 'rain'), 'Weather');
  canvas.hidden = !solid;
  exact.cover.style.display = solid ? '' : 'none';
  flat.hidden = solid;
  const drops = falling() && over && !below ? fall : '';
  if (fallen.dataset.fall !== drops) { fallen.dataset.fall = drops; fallen.innerHTML = drops && drops !== 'none' ? fallsAlone(drops) : ''; }
  const w = worldNow(), at = `${w.of.like} ${w.of.world} ${shell.version} ${seed}`;
  if (at !== begun) { begun = at; home(); slices.clear(); level(); showTools(); }
  if (solid) { fallen.style.background = ''; slices.rest(); stage.world(); return; }
  stage.chunks.rest();
  const now = stage.look();
  slices.world(w.id + now.whole, () => ({ ...worldNow().spec, look: now }));
  drawSlice();
}
let later: ReturnType<typeof setTimeout> | undefined;
/** Not more often than it can be made. */
const soon = () => { later ??= setTimeout(() => { later = undefined; look(); }, 30); };
function showTools() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && tools.contains(active)) return;
  const coordinate = (k: 'x' | 'y' | 'z') => placeField(k, tr('noise.middle'), k === 'y' ? Math.round(mode === '3d' ? stage.height() : cut.y) : place[k], () => (mode === '3d' ? Math.max(200, stage.stride()) : cut.size), (v) => { if (k !== 'y') place[k] = v; else if (mode === '3d') stage.height_ = v; else cut.y = v; drawNow(); });
  const plane = h('select', { 'aria-label': tr('density.plane'), onchange: () => { cut.plane = plane.value as 'xy' | 'zy'; keep('plane', cut.plane); drawNow(); } }, h('option', { value: 'xy' }, tr('density.plane.xy')), h('option', { value: 'zy' }, tr('density.plane.zy')));
  plane.value = cut.plane;
  const field = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = field.value; keep('seed', seed); soon(); } });
  tools.replaceChildren(h('button', { type: 'button', class: 'secondary', onclick: () => { home(); cut.size = 72; level(); showTools(); drawNow(); } }, tr('noise.fit')), ...(mode === '2d' ? [h('span', { class: 'field-of' }, plane)] : []), coordinate('x'), coordinate('y'), coordinate('z'), ...(mode === '3d' && worldFiles ? [exact.el, exact.lights()] : []), ...(mode === '3d' ? [speedField()] : []), h('label', { class: 'field-of' }, tr('noise.seed'), field));
}
function buildView() {
  shell.send({ type: 'settings' });
  window.addEventListener('focus', () => shell.send({ type: 'settings' }));
  times.append(...buttons, h('span', { class: 'grow' }), weatherButton);
  view.append(h('h2', {}, 'Biome Preview'), h('div', { class: 'view-head' }, modes, times), h('div', { class: 'noise-stage' }, canvas, flat, fallen, exact.cover, exact.told), tools);
  stage.active = () => mode === '3d';
  new ResizeObserver(() => stage.draw()).observe(canvas);
  new ResizeObserver(() => { if (mode === '2d') drawSlice(); }).observe(flat);
  walk(() => mode === '3d', (right, ahead, up, whole) => {
    if (mode !== '3d') {
      place[cut.plane === 'xy' ? 'x' : 'z'] += whole((right * cut.size * flat.clientWidth) / Math.max(1, flat.clientHeight), 0);
      cut.y += whole(ahead * cut.size, 1);
      showTools();
      drawSlice();
      return;
    }
    const far = stage.stride();
    stage.go(right * far, ahead * far, up * far);
    showTools();
  }, () => stage.stride());
  // Flat, it is dragged to the sides and up and down; the wheel shows more or less of it.
  let taken: { x: number; y: number; u: number; v: number } | undefined;
  flat.onpointerdown = (e) => { flat.setPointerCapture(e.pointerId); taken = { x: e.clientX, y: e.clientY, u: cut.plane === 'xy' ? place.x : place.z, v: cut.y }; };
  flat.onpointermove = (e) => { if (!taken) return; const k = cut.size / Math.max(1, flat.clientHeight); place[cut.plane === 'xy' ? 'x' : 'z'] = Math.round(taken.u - (e.clientX - taken.x) * k); cut.y = Math.round(taken.v + (e.clientY - taken.y) * k); showTools(); drawSlice(); };
  flat.onpointerup = flat.onpointercancel = () => { taken = undefined; };
  flat.addEventListener('wheel', (e) => { e.preventDefault(); cut.size = Math.max(16, Math.min(384, cut.size * 1.2 ** turns(e))); drawSlice(); }, { passive: false });
  let hold: { x: number; y: number; turn: Turn } | undefined;
  canvas.onpointerdown = (e) => { if (e.button === 1) return; canvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, turn: { ...turn } }; };
  canvas.onpointermove = (e) => {
    if (!hold) return;
    const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    Object.assign(turn, turned(hold.turn, dx, dy, stage.lowest(), 1.5));
    stage.draw();
  };
  canvas.onpointerup = (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 4 && exact.on) void exact.point(e, canvas, stage.camera(), turn, 1 / LENS); hold = undefined; };
  canvas.onpointercancel = () => { hold = undefined; };
  speedWheel(canvas);
}

// ---- the parts ---------------------------------------------------------------------------------------------

const card = (name: string, image: string | undefined, ...content: (HTMLElement | undefined)[]) => h('section', { class: 'biome-card' }, h('h2', {}, image ? icon(image) : undefined, name), ...content);

function overview(): HTMLElement[] {
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`;
  const row = (t: Tab, name: string, value: () => string) => h('button', { type: 'button', class: 'fact', onclick: () => { tab = t; redraw(); } }, h('span', {}, name), following(h('strong', {}), (el) => { el.textContent = value(); }), icon('chevron'));
  const mobs = () => { const v = get(shell.draft, spawnsPath(shell.draft, shell.version)); return isObj(v as Val) ? Object.values(v as Obj).reduce<number>((n, l) => n + (Array.isArray(l) ? l.length : 0), 0) : 0; };
  return [card('Overview', 'overview',
    h('div', { class: 'palette' }, ...colorsOf(shell.version).map((p) => following(h('span', { title: `${title(p)} Color` }), (el) => { const c = shownColors(shell.draft, shell.version, air())[p]; el.hidden = !c; el.style.background = c ?? ''; }))),
    row('climate', 'Temperature', () => (num(shell.draft.temperature) ?? 0).toFixed(2)), row('climate', 'Downfall', () => (num(shell.draft.downfall) ?? 0).toFixed(2)), row('climate', 'Precipitation', () => title(fallOf(shell.draft).fall)),
    row('mobs', 'Mob Spawning', () => count(mobs(), 'mob')), row('features', 'Features', () => count(stepsOf(shell.draft).flat().length, 'feature')), row('carvers', 'Carvers', () => count(carvers().length, 'carver')),
    attributesNow(shell.version) ? row('attributes', 'Attributes', () => count(isObj(shell.draft.attributes) ? Object.keys(shell.draft.attributes).length : 0, 'attribute')) : undefined)];
}

/** From freezing to hot, as the bar of the temperature has them from its left to its right. */
const HEAT: [number, string][] = [[0, '#4a7fd8'], [0.35, '#86c5d8'], [0.55, '#96c27a'], [0.75, '#c3b765'], [1, '#e5a04e']];
function heatAt(t: number): string {
  const i = Math.max(1, HEAT.findIndex(([x]) => x >= t)), [[a, from], [b, to]] = [HEAT[i - 1], HEAT[i]], k = (t - a) / (b - a);
  return `rgb(${[1, 3, 5].map((n) => { const [c, d] = [from, to].map((x) => parseInt(x.slice(n, n + 2), 16)); return Math.round(c + (d - c) * k); }).join(',')})`;
}
/** A value with a slider as wide as the card, as those of LootER are; the field takes also what is beyond it. */
function wideSlider(field: string, name: string, low: number, high: number, heat = false, ends?: string[]): HTMLElement {
  const path: Path = [field], input = h('input', { type: 'text', inputMode: 'decimal', class: 'big-number', 'aria-label': name, 'data-path': key(path) }), bar = h('input', { type: 'range', class: `wide-slider${heat ? ' heat' : ''}`, min: String(low), max: String(high), step: '0.01', 'aria-label': name });
  input.oninput = () => { const v = input.value.trim() === '' ? NaN : Number(input.value), ok = Number.isFinite(v); input.classList.toggle('invalid', !ok); if (ok) { bar.value = String(v); put(path, v, false, field); } };
  input.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); input.value = String(Number(((Number(input.value) || 0) + (e.key === 'ArrowUp' ? 0.05 : -0.05)).toFixed(4))); input.dispatchEvent(new Event('input')); };
  input.onblur = () => show(input, text());
  bar.oninput = () => put(path, Number(bar.value), false, field);
  const text = () => { const v = num(shell.draft[field]); return v === undefined ? '' : v.toFixed(2) === String(v) || Number(v.toFixed(2)) === v ? v.toFixed(2) : String(v); };
  follow.push(() => { show(input, text()); bar.value = String(num(shell.draft[field]) ?? 0); if (heat) bar.style.setProperty('--at', heatAt((Number(bar.value) - low) / (high - low))); });
  if (heat) bar.style.setProperty('--bar', `linear-gradient(90deg, ${HEAT.map(([x, c]) => `${c} ${x * 100}%`).join(', ')})`);
  follow.at(-1)!();
  return h('div', { class: 'wide-field field-of' }, h('div', { class: 'wide-head' }, h('span', { title: field }, name), input), bar, ends ? h('div', { class: 'ends' }, ...ends.map((x) => h('span', {}, x))) : undefined);
}
function climate(): HTMLElement[] {
  const rains = h('input', { type: 'checkbox', 'data-path': key(['has_precipitation']), onchange: () => put(['has_precipitation'], rains.checked, false) });
  follow.push(() => { rains.checked = shell.draft.has_precipitation === true; });
  follow.at(-1)!();
  const sky = following(h('div', { class: 'fall-box' }), (el) => {
    const { fall, snowFrom } = fallOf(shell.draft);
    el.replaceChildren(icon(fall === 'none' ? 'visuals' : fall), h('div', {}, h('strong', {}, title(fall === 'none' ? 'no_precipitation' : fall)), h('p', {}, tr('biome.fallAt')), fall === 'rain' && snowFrom! < 320 ? h('p', {}, tr('biome.snowFrom', snowFrom)) : undefined));
  });
  const modifier = h('input', { type: 'checkbox', 'data-path': key(['temperature_modifier']), checked: shell.draft.temperature_modifier === 'frozen', onchange: () => put(['temperature_modifier'], modifier.checked ? 'frozen' : undefined, false) });
  return [card('Climate', 'climate', wideSlider('temperature', 'Temperature', -1, 2, true, ['Freezing', 'Temperate', 'Hot']), h('hr'), wideSlider('downfall', 'Downfall', 0, 1),
    h('label', { class: 'round-check' }, rains, 'Has Precipitation'), h('label', { class: 'round-check', title: tr('biome.frozenTip') }, modifier, 'Frozen'), sky)];
}

function visual(): HTMLElement[] {
  const NOTE: Partial<Record<Part, string>> = { foliage: tr('biome.foliageTip'), dry_foliage: tr('biome.dryTip') };
  const rows = colorsOf(shell.version).map((p) => {
    const name = `${title(p)} Color`, pick = h('input', { type: 'color', 'aria-label': name }), hex = h('input', { type: 'text', class: 'hex', spellcheck: false, maxLength: 7, 'aria-label': name, 'data-path': key(colorPath(shell.draft, p, shell.version)) });
    const clear = button('icon danger', tr('biome.toDefault'), () => shell.change(withColor(shell.draft, p, shell.version, undefined)), '✕'), write = (v: string) => shell.change(withColor(shell.draft, p, shell.version, v.toLowerCase()), false, 'color ' + p);
    pick.oninput = () => write(pick.value);
    hex.oninput = () => { const v = hex.value.trim(), ok = /^#?[0-9a-f]{6}$/i.test(v); hex.classList.toggle('invalid', !ok && v !== ''); if (ok) write(v.startsWith('#') ? v : '#' + v); };
    hex.onblur = () => { hex.classList.remove('invalid'); for (const f of follow) f(); };
    const row = h('div', { class: 'color-row field-of', title: NOTE[p] ?? '' }, pick, h('span', { class: 'grow' }, name), clear, hex);
    return following(row, () => {
      const own = ownColor(shell.draft, p, shell.version), c = own ?? shownColors(shell.draft, shell.version, air())[p];
      row.classList.toggle('unset', !own);
      pick.value = c ?? '#a17448';
      show(hex, own?.toUpperCase() ?? '');
      hex.placeholder = c?.toUpperCase() ?? 'Auto';
      clear.hidden = !own || needed(p, shell.version);
    });
  });
  const modifier = fieldOf('effects', 'grass_color_modifier'), particle = fieldOf('effects', 'particle'), M: Path = ['effects', 'grass_color_modifier'];
  const pick = h('select', { 'data-path': key(M), 'aria-label': 'Grass Color Modifier', onchange: () => put(M, pick.value === 'none' ? undefined : pick.value, false) }, ...['none', 'dark_forest', 'swamp'].map((v) => h('option', { value: v }, title(v))));
  follow.push(() => { pick.value = typeof at(M) === 'string' ? String(at(M)) : 'none'; });
  follow.at(-1)!();
  return [card('Visual Effects', 'colors', ...rows, modifier ? h('label', { class: 'color-row field-of' }, h('span', { class: 'grow' }, 'Grass Color Modifier'), pick) : undefined), ...(particle ? [optional('Particle', particle, ['effects', 'particle'])] : []), ...(attributesNow(shell.version) ? cards(['visual']) : [])];
}
/** A value that may be there, as a card with its form. */
function optional(name: string, f: Field, path: Path): HTMLElement {
  const has = at(path) !== undefined;
  return h('section', { class: 'biome-card', 'data-field': key(path) }, h('h2', {}, name, h('span', { class: 'grow' }), has && f.optional ? button('icon danger', tr('component.removeValue', f.key), () => put(path, undefined), '✕') : undefined),
    has ? form(shell.host, f.type, path) : h('button', { type: 'button', class: 'add-wide', onclick: () => { const v = presetNames(presets, shell.version).map((n) => get(preset(presets, n, shell.version)!, path)).find((x) => x !== undefined) as Val | undefined; put(path, v === undefined ? shell.engine.generate(f.type) : clone(v)); } }, '+ ' + tr('dimension.add')));
}
function cards(groups?: string[]): HTMLElement[] {
  const f = fieldOf('attributes');
  return f ? attributeCards(shell, f, presetNames(presets, shell.version).map((n) => preset(presets, n, shell.version)).concat(['overworld', 'the_nether', 'the_end'].map((n) => preset(dimensions, n, shell.version))), () => redraw(), groups) : [];
}
function audio(): HTMLElement[] {
  if (attributesNow(shell.version)) return [h('h2', {}, 'Audio'), ...cards(['audio'])];
  return SOUNDS.flatMap((k) => { const f = fieldOf('effects', k); return f ? [optional(title(k), f, ['effects', k])] : []; });
}

// ---- mobs --------------------------------------------------------------------------------------------------

/** Next to each other these can be told apart, also by those who do not see all colors; more than these are gray. */
const BARS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const barOf = (i: number) => BARS[i] ?? (i % 2 ? '#7c7c7c' : '#a0a0a0');
/** Mobs in one line each, without their bars; it stays for the next biome. */
let compact = false;
try { compact = localStorage.getItem('biome.compact') === '1'; } catch { /* Without it, every page starts in full. */ }
function mobs(): HTMLElement[] {
  const { version } = shell, list = () => mobsOf(shell.draft, category, version), write = (next: Val[], redraw = true, hold?: string) => shell.change(withMobs(shell.draft, category, next, version), redraw, hold);
  const change = (i: number, c: Parameters<typeof withMob>[1], hold: string) => write(list().map((v, k) => (k === i ? withMob(v, c, version) : v)), false, hold);
  const now = list(), path = [...spawnsPath(shell.draft, version), category], total = () => list().reduce<number>((n, v) => n + Math.max(0, mobOf(v, version).weight), 0), share = (i: number) => { const v = list()[i]; return v === undefined ? 0 : Math.max(0, mobOf(v, version).weight) / (total() || 1); };
  const pick = h('select', { class: 'category', 'aria-label': 'Category', onchange: () => { category = pick.value; redraw(); } }, ...CATEGORIES.map((c) => h('option', { value: c }, `${title(c)} (${mobsOf(shell.draft, c, version).length})`)));
  pick.value = category;
  const whole = (v: string) => /^\d+$/.test(v.trim()), highest = () => { const top = Math.max(0, ...list().map((v) => mobOf(v, version).weight)); return top <= 100 ? 100 : 10 ** Math.ceil(Math.log10(top)); };
  let held = false;
  const rows = now.map((v, i) => {
    const m = mobOf(v, version), weight = h('input', { type: 'text', inputMode: 'numeric', value: String(m.weight), 'aria-label': 'Weight', 'data-path': key([...path, i, 'weight']) }), group = h('input', { type: 'text', value: m.count ? (m.count[0] === m.count[1] ? String(m.count[0]) : m.count.join('-')) : '…', disabled: !m.count, title: m.count ? tr('biome.groupTip') : tr('biome.groupOther'), 'aria-label': 'Group', 'data-path': key([...path, i, 'count']) });
    weight.oninput = () => { const ok = whole(weight.value); weight.classList.toggle('invalid', !ok); if (ok) change(i, { weight: Number(weight.value) }, 'weight ' + i); };
    weight.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); weight.value = String(Math.max(0, (Number(weight.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))); weight.dispatchEvent(new Event('input')); };
    group.oninput = () => { const q = /^\s*(\d+)\s*(?:[-~]\s*(\d+)\s*)?$/.exec(group.value), a = Number(q?.[1]), b = Number(q?.[2] ?? q?.[1]), ok = !!q && a >= 1 && b >= a; group.classList.toggle('invalid', !ok); if (ok) change(i, { count: [a, b] }, 'count ' + i); };
    const dot = h('i', { class: 'mob-dot' }), row = h('div', { class: 'mob-row field-of', tabIndex: 0, 'data-field': key([...path, i]) }, h('div', { class: 'mob-name' }, dot, combo(compact ? m.type.replace(/^minecraft:/, '') : m.type, () => ids('entity_type'), { 'aria-label': 'Entity', 'data-path': key([...path, i, 'type']), onvalue: (t, done) => { const to = compact && t.trim() ? full(t.trim()) : t.trim(); if (to && to !== mobOf(list()[i], version).type) change(i, { type: to }, 'type ' + i); if (done) setTimeout(redraw); } })),
      weight, following(h('span', { class: 'share' }), (el) => { el.textContent = `${(share(i) * 100).toFixed(1)}%`; }), group, button('icon danger', tr('biome.remove'), () => write(list().filter((_, k) => k !== i)), '✕'));
    dot.style.background = barOf(i);
    follow.push(() => { const v = list()[i]; if (v !== undefined) show(weight, String(mobOf(v, version).weight)); });
    if (!compact) {
      // Its weight can be dragged, as in LootER; how far it goes stays while one is held.
      const bar = h('input', { type: 'range', class: 'mob-bar', min: '0', step: '1', 'aria-label': `${short(m.type)}: Weight`, 'data-path': key([...path, i, '%bar']) });
      bar.style.accentColor = barOf(i);
      bar.addEventListener('pointerdown', () => { held = true; });
      for (const name of ['pointerup', 'pointercancel', 'change', 'blur']) bar.addEventListener(name, () => { if (!held) return; held = false; for (const f of follow) f(); });
      bar.oninput = () => change(i, { weight: Number(bar.value) }, 'weight ' + i);
      following(bar, () => { const v = list()[i]; if (v === undefined) return; if (!held) bar.max = String(highest()); bar.value = String(mobOf(v, version).weight); });
      row.append(bar);
    }
    deletes(row, () => write(list().filter((_, k) => k !== i)));
    return row;
  });
  const bar = h('div', { class: 'share-bar', role: 'img', 'aria-label': tr('biome.shares') }, ...now.map((v, i) => following(h('i', { title: short(mobOf(v, version).type) }), (el) => { el.style.flexGrow = String(share(i)); el.style.background = barOf(i); el.hidden = !share(i); })));
  const add = h('button', { type: 'button', class: 'add-wide', onclick: () => { write([...list(), newMob('minecraft:zombie', version)]); document.querySelector<HTMLInputElement>('.mob-row:last-of-type .combo-input')?.focus(); } }, '+ Add Entity');
  const compactButton = button('icon compact-mode', tr('biome.compact'), () => { compact = !compact; try { localStorage.setItem('biome.compact', compact ? '1' : '0'); } catch { /* Only for this page then. */ } redraw(); }, icon('compact'));
  compactButton.setAttribute('aria-pressed', String(compact));
  const costs = fieldOf('spawn_costs'), chance = fieldOf('creature_spawn_probability');
  return [h('section', { class: `biome-card${compact ? ' compact' : ''}`, 'data-field': key(path) }, h('h2', {}, 'Mob Spawning', h('span', { class: 'grow' }), compactButton, h('span', { class: 'field-of' }, pick)),
    now.length ? h('div', { class: 'mob-row head' }, h('span', {}, 'Entity'), h('span', {}, 'Weight'), h('span', {}, 'Share'), h('span', {}, 'Group'), h('span')) : undefined, ...rows, ...(now.length ? [bar, h('small', { class: 'hint' }, tr('biome.shares'))] : []), add),
    ...(chance ? [optional('Creature Spawn Probability', chance, ['creature_spawn_probability'])] : []), ...(costs ? [optional('Spawn Costs', costs, ['spawn_costs'])] : [])];
}
/** Del takes a row away, but not while something in it is typed. */
function deletes(row: HTMLElement, gone: () => void) { row.addEventListener('keydown', (e) => { if (isDelete(e) && e.target === row) { e.preventDefault(); gone(); } }); }

// ---- features and carvers ----------------------------------------------------------------------------------

/** The files of the workspace that the lists name, and its other biomes. */
const files = { features: new Map<string, unknown>(), shapes: new Map<string, unknown>(), newShapes: new Map<string, unknown>(), carvers: new Map<string, unknown>(), newCarvers: new Map<string, unknown>(), biomes: new Map<string, unknown>() };
type Kind = keyof typeof files;
const asked = new Set<string>();
function ask() {
  const want: Record<Kind, string[]> = { features: [], shapes: [], newShapes: [], carvers: [], newCarvers: [], biomes: [] }, need = (kind: Kind, id: string) => { if (asked.has(kind + id)) return; asked.add(kind + id); want[kind].push(id); };
  for (const id of stepsOf(shell.draft).flat()) if (id && !id.startsWith('#')) need('features', id);
  // What the features of the workspace are made of, for the picture.
  for (const v of [shell.draft.features, ...files.features.values(), ...files.shapes.values(), ...files.newShapes.values()]) for (const id of namedIn(v)) for (const kind of ['features', 'shapes', 'newShapes'] as const) need(kind, id);
  for (const v of carvers()) if (typeof v === 'string' && !v.startsWith('#')) need(carversOf(), full(v));
  for (const { value } of ids('worldgen/biome')) if (!value.startsWith('minecraft:') && full(value) !== shell.id) need('biomes', full(value));
  if (Object.values(want).some((l) => l.length)) shell.send({ type: 'files', ...want });
}
/** In which folder they are. */
const carversOf = () => (shell.engine.data.atLeast('26.3') ? 'newCarvers' as const : 'carvers' as const);
let order: { by: string; is: Order } | undefined;
/** In which order the biomes of the game and of the workspace have their features. */
function orderNow(): Order {
  const by = `${shell.version} ${shell.id} ${[...files.biomes].map(([k, v]) => k + JSON.stringify(v)).join()}`;
  if (order?.by === by) return order.is;
  const is = new Order();
  for (const n of presetNames(presets, shell.version)) if ('minecraft:' + n !== shell.id && files.biomes.get('minecraft:' + n) == null) is.add('minecraft:' + n, preset(presets, n, shell.version)!);
  for (const [id, v] of files.biomes) if (isObj(v as Val)) is.add(id, v as Obj);
  order = { by, is };
  return is;
}
let dragged: { from: string; i: number; take(): Val } | undefined;
const ofGame = (all: Presets, id: string) => (id.startsWith('minecraft:') ? preset(all, id.slice(10), shell.version) : undefined);
/** A placed feature: that of the workspace, or of the game. */
const placedOf = (id: string): Obj | undefined => { const own = files.features.get(id) as Val | undefined; return isObj(own) ? own : ofGame(vanilla.placed, id); };
/** What a feature is, and how many times it is tried in a chunk. */
function about(id: string): HTMLElement | undefined {
  const placed = placedOf(id);
  if (!placed) return undefined;
  const ref = placed.feature, name = typeof ref === 'string' ? full(ref) : '', shape = (isObj(ref) ? ref : files.newShapes.get(name) ?? files.shapes.get(name) ?? ofGame(vanilla.shapes, name)) as Val | undefined, { each, sure } = outcomeOf(placed.placement, { bottom: -64, top: 320 });
  return h('small', {}, [title(typeOf(shape)), `${tr('feature.tries')} ${sure ? '' : '≤ '}${each && each < 0.01 ? each.toPrecision(2) : Number(each.toFixed(2))}`].filter(Boolean).join(' · '));
}
/** Opens a feature in FeaturER; one of the game is copied into this pack first, and the copy is named here. */
function inFeaturER(id: string): HTMLElement | undefined {
  const own = files.features.get(id) != null, json = own ? undefined : ofGame(vanilla.placed, id);
  if (!own && !json) return undefined;
  const b = h('button', { type: 'button', class: 'secondary textER', title: own ? tr('feature.edit') : tr('feature.copyTip'), 'aria-label': tr('feature.edit'), onclick: () => shell.send(own ? { type: 'open', kind: 'features', id } : { type: 'copy', kind: 'features', id, json }) }, icon('open'), h('span', {}, tr('feature.edit')));
  return b;
}
/** Opens a carver in CarvER; one of the game is copied first too. */
function inCarvER(id: string): HTMLElement | undefined {
  const kind = carversOf(), own = files[kind].get(id) != null, json = own ? undefined : ofGame(CARVERS as unknown as Presets, id);
  return own || json ? h('button', { type: 'button', class: 'secondary textER', title: own ? tr('carver.edit') : tr('feature.copyTip'), 'aria-label': tr('carver.edit'), onclick: () => shell.send(own ? { type: 'open', kind, id } : { type: 'copy', kind, id, json }) }, icon('open'), h('span', {}, tr('carver.edit'))) : undefined;
}
/** The IDs of a list below each other: dragged to another place, opened or taken away. */
function idRows(kind: 'features' | 'carvers', path: Path, list: Val[], write: (next: Val[]) => void, move: (from: NonNullable<typeof dragged>, to: number) => void, bad = new Set<number>()): HTMLElement[] {
  const name = path.join('.'), mark = (el?: HTMLElement, below = false) => { for (const x of document.querySelectorAll('.id-row')) x.classList.remove('over', 'under'); el?.classList.add(below ? 'under' : 'over'); };
  return list.map((v, i) => {
    const id = typeof v === 'string' ? full(v) : undefined, grip = h('span', { class: 'grip', draggable: true, title: tr('ground.drag') }, '⠿');
    const row = h('div', { class: `id-row${bad.has(i) ? ' bad' : ''}`, tabIndex: 0, 'data-field': key([...path, i]) }, grip, h('span', { class: 'grow', title: id ?? '' }, h('span', {}, id ?? JSON.stringify(v).slice(0, 80)), id && kind === 'features' ? about(id) : undefined),
      id && (kind === 'features' ? inFeaturER(id) : inCarvER(id)), button('icon danger', tr('biome.remove'), () => write(list.filter((_, k) => k !== i)), '✕'));
    const under = (e: DragEvent) => { const r = row.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    grip.ondragstart = (e) => { dragged = { from: name, i, take: () => v }; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', id ?? ''); e.dataTransfer!.setDragImage(row, 8, 8); };
    grip.ondragend = () => { dragged = undefined; mark(); };
    row.ondragover = (e) => { if (!dragged) return; e.preventDefault(); mark(row, under(e)); };
    row.ondrop = (e) => { if (!dragged) return; e.preventDefault(); const from = dragged; dragged = undefined; mark(); move(from, under(e) ? i + 1 : i); };
    deletes(row, () => write(list.filter((_, k) => k !== i)));
    return row;
  });
}
const adder = (registry: string, list: Val[], add: (id: string) => void, text: string) => h('div', { class: 'field-of' }, combo('', () => ids(registry).filter((x) => !list.includes(x.value)), { placeholder: '+ ' + text, 'aria-label': text, onvalue: (v, done) => { if (done && v.trim()) setTimeout(() => add(v.trim())); } }));
const within = <T,>(list: T[], from: number, to: number): T[] => { const next = [...list], [x] = next.splice(from, 1); next.splice(to > from ? to - 1 : to, 0, x); return next; };

function features(): HTMLElement[] {
  const all = Array.isArray(shell.draft.features) ? shell.draft.features : [], wrong = orderNow().wrong(shell.draft), every = STEPS.every((_, i) => open.has(i));
  return [h('div', { class: 'pipeline-head' }, h('h2', { class: 'grow' }, 'Feature Generation Pipeline'), button('icon', every ? tr('component.collapse') : tr('component.expand'), () => { if (every) open.clear(); else STEPS.forEach((_, i) => open.add(i)); redraw(); }, icon('attributes'))),
    ...STEPS.map((s, step) => {
      const v = all[step] as Val | undefined, list = Array.isArray(v) ? v : [], is = open.has(step), own = wrong.filter((w) => w.step === step), write = (next: Val) => shell.change(withStep(shell.draft, step, next)), n = typeof v === 'string' ? 1 : list.length;
      return h('section', { class: `step-box${is ? ' open' : ''}`, 'data-field': key(['features', step]) },
        h('button', { type: 'button', class: 'step-head', 'aria-expanded': String(is), onclick: () => { if (is) open.delete(step); else open.add(step); redraw(); } }, icon('chevron'), h('small', {}, String(step).padStart(2, '0')), h('span', { class: 'grow' }, title(s)), own.length ? h('span', { class: 'warn-sign' }, '▲') : undefined, h('span', { class: 'count' }, `${n} features`)),
        ...(is ? [h('div', { class: 'step-body' },
          ...(own.length ? [h('div', { class: 'order-note' }, h('span', { class: 'grow' }, tr('biome.orderShort')), h('button', { type: 'button', class: 'secondary', onclick: () => write(orderNow().sorted(step, list)) }, tr('biome.sort')))] : []),
          ...(typeof v === 'string' ? [h('div', { class: 'id-row' }, h('span', { class: 'grow' }, v), v.startsWith('#') ? tagButton(shell.host, ['features', step], 'worldgen/placed_feature') : undefined, button('icon danger', tr('biome.remove'), () => write([]), '✕'))] : idRows('features', ['features', step], list, write, (from, to) => {
            const [, k] = from.from.split('.').map(Number);
            if (k === step) { write(within(list, from.i, to)); return; }
            const other = all[k] as Val[], next = [...list];
            next.splice(to, 0, from.take());
            shell.change(withStep(withStep(shell.draft, k, other.filter((_, i) => i !== from.i)), step, next));
          }, new Set(own.map((w) => w.at)))),
          ...(typeof v === 'string' ? [] : [adder('worldgen/placed_feature', list, (id) => write([...list, id]), 'Add Feature')]))] : []));
    })];
}
/** The steps with another ID in place of one. */
const stepsNamed = (from: string, to: string): Val => { const to1 = (v: Val): Val => (Array.isArray(v) ? v.map(to1) : typeof v === 'string' && full(v) === from ? to : v); return to1(shell.draft.features as Val); };
/** Where the carvers are: before 1.21.2 each step had some of its own. */
const carverPath = (): Path => (isObj(shell.draft.carvers) ? ['carvers', Object.keys(shell.draft.carvers)[0] ?? 'air'] : ['carvers']);
function carvers(): Val[] { const c = shell.draft.carvers, v = isObj(c) ? Object.values(c).flat() : c; return Array.isArray(v) ? v as Val[] : v === undefined ? [] : [v as Val]; }
const FOLDER_OF = { carvers: 'worldgen/configured_carver', newCarvers: 'worldgen/carver' } as const;
function carving(): HTMLElement[] {
  const steps = isObj(shell.draft.carvers), f = fieldOf('carvers'), old = f && shell.engine.resolve(f.type, {}).kind === 'struct', path: Path = steps ? carverPath() : old && shell.draft.carvers === undefined ? ['carvers', 'air'] : ['carvers'], v = at(path), list = Array.isArray(v) ? v : v === undefined ? [] : [v], write = (next: Val[]) => put(path, next);
  return [card('Carvers', 'carvers', ...idRows('carvers', path, list, write, (from, to) => write(within(list, from.i, to))), typeof v === 'string' && v.startsWith('#') ? h('div', { class: 'field-of' }, tagButton(shell.host, path, FOLDER_OF[carversOf()])) : undefined, adder(FOLDER_OF[carversOf()], list, (id) => write([...list, id]), 'Add Carver'))];
}

// ---- the page ----------------------------------------------------------------------------------------------

const picker = presetPicker({ files: () => presets, version: () => shell.version, json: () => shell.draft, choose(json) { weather = undefined; shell.change(json); } }), nav = h('nav', { class: 'tabs-side', role: 'tablist' }), values = h('section', { class: 'biome-values' }), left = h('div', { class: 'biome-left' }, nav, values);
/** Between the values and the picture: dragged, it gives one of them more room. */
const between: HTMLElement = divider((part) => share(part));
let wide = Number(keep('share'));
function share(to?: number | null) {
  if (to !== undefined) { wide = to ?? 0; keep('share', String(wide)); }
  left.parentElement!.style.setProperty('--left', `${((wide || 0.52) * 100).toFixed(2)}%`);
  between.title = tr('world.divider');
}
const tabOf = (path: Path): Tab => { const k = String(path[0]), id = short(full(String(path[1] ?? ''))); return ['temperature', 'downfall', 'has_precipitation', 'temperature_modifier'].includes(k) ? 'climate' : k === 'effects' ? ((SOUNDS as readonly string[]).includes(String(path[1])) ? 'audio' : 'visual') : ['spawners', 'spawn_costs', 'creature_spawn_probability'].includes(k) || id === 'gameplay/natural_mob_spawns' ? 'mobs' : k === 'features' || k === 'carvers' ? k : k === 'attributes' ? (COLORS.some((c) => id === `visual/${c}_color`) ? 'visual' : 'attributes') : 'overview'; };
const redraw = () => draw(shell, document.getElementById('body')!);
function draw(now: Shell, body: HTMLElement) {
  shell = now;
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => t !== 'attributes' || attributesNow(shell.version));
  if (!tabs.includes(tab)) tab = 'overview';
  const same = values.dataset.tab === tab, scroll = same ? values.scrollTop : 0, inner = same ? values.querySelector('.attribute-cards')?.scrollTop ?? 0 : 0, listed = same ? values.querySelector('#side-list')?.scrollTop ?? 0 : 0, active = document.activeElement as HTMLElement | null, focus = active && values.contains(active) ? active.dataset.path ?? active.dataset.field : undefined;
  const bad = new Set(shell.issues.filter((i) => i.severity === 'error').map((i) => tabOf(i.path)));
  follow = [];
  picker.show();
  nav.replaceChildren(...tabs.map((t) => { const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(t === tab), 'data-tab': t, class: bad.has(t) ? 'has-error' : '', onclick: () => { tab = t; redraw(); } }); b.append(icon(t === 'visual' ? 'colors' : t), h('span', {}, TABS[t])); return b; }));
  values.dataset.tab = tab;
  values.replaceChildren(...({ overview, climate, visual, audio, mobs, features, carvers: carving, attributes: () => [h('h2', {}, 'Attributes'), ...cards()] })[tab]());
  body.className = 'biome';
  if (!view.childElementCount) buildView();
  if (left.parentElement !== body) body.replaceChildren(picker.el, left, between, view);
  share();
  soon();
  values.scrollTop = scroll;
  const list = values.querySelector('.attribute-cards'), side = values.querySelector('#side-list');
  if (list) list.scrollTop = inner;
  if (side) side.scrollTop = listed;
  if (focus) { const el = values.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"], [data-field="${CSS.escape(focus)}"]`); if (el && el.getAttribute('role') !== 'combobox') el.focus({ preventScroll: true }); }
  ask();
}

worldPage({
  resource: 'worldgen/biome',
  start: (now) => clone(preset(presets, 'plains', now.version)!) as Obj,
  draw,
  follow(now) { shell = now; for (const f of follow) f(); picker.show(); soon(); },
  reveal(path) { tab = tabOf(path); if (tab === 'features') open.add(Number(path[1])); if (path[0] === 'attributes' && path[1] !== undefined) unfold(String(path[1])); if (tab === 'mobs') { const c = path.map(String).find((k) => (CATEGORIES as readonly string[]).includes(k)); if (c) category = c; } },
  receive(m, now) {
    shell = now;
    if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); stage.sight = Math.max(2, Math.min(32, Number(m.renderDistance) || 16)); }
    if (m.type === 'looks') { if (m.version === shell.version) void shelf.add(m as unknown as Looks).then(() => stage.draw()); return; }
    if (m.type === 'worldFiles') { const next = m.files as WorldFiles; delete next.biomes[full(shell.id)]; if (JSON.stringify(next) !== JSON.stringify(worldFiles)) { worldFiles = next; filesRev++; } showTools(); soon(); return; }
    if (m.type === 'realLooks') { exact.learn(m as never); return; }
    if (m.type === 'real' || m.type === 'realChunks') { exact.take(m as never); void rise(); return; }
    if (m.type === 'stale') { filesAsked = false; exactNow(); }
    if (m.type === 'stale' && m.kind in files) { asked.delete(m.kind + m.id); if (m.kind !== 'biomes' || m.id !== shell.id) ask(); }
    if (m.type === 'copied' && (m.kind === 'carvers' || m.kind === 'newCarvers')) { put(carverPath(), carvers().map((v) => (typeof v === 'string' && full(v) === m.from ? String(m.to) : v))); return; }
    if (m.type === 'copied' && m.kind === 'features') { shell.change({ ...shell.draft, features: stepsNamed(String(m.from), String(m.to)) }); return; }
    if (m.type !== 'files') return;
    let changed = false;
    for (const kind of Object.keys(files) as Kind[]) for (const [id, v] of Object.entries((m[kind] ?? {}) as Record<string, unknown>)) { if (v == null && !files[kind].has(id)) { files[kind].set(id, null); continue; } if (JSON.stringify(files[kind].get(id)) !== JSON.stringify(v)) { changed = true; files[kind].set(id, v); } }
    // As it is, with the problems that come of it.
    if (changed) { filesAt++; soon(); shell.recheck(); if (values.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return; redraw(); }
  },
  problems(now) {
    shell = now;
    return orderNow().wrong(now.draft).map((w): Issue => ({ path: ['features', w.step, w.at], severity: 'error', code: 'world', message: w.then ? tr('biome.order', short(w.first), short(w.then), short(w.biome!)) : tr('biome.twice', short(w.first)) }));
  },
});
