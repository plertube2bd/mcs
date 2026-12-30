/** World RenderER: the world of a seed in 3D, and as a map of its ground, its climate and its functions, with its structures and slime chunks on it. */
import { turns } from '../../item/webview/keys.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import { num, type Obj } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { title } from '../feature/fields.ts';
import { biomeColor } from '../realm/colors.ts';
import { Climates } from '../realm/climate.ts';
import { read, rings, spots } from '../structure/spread.ts';
import { layerOf } from '../tiles/build.ts';
import { Sheets, type Picture, type Told } from '../tiles/sheet.ts';
import { coordinate } from '../webview/coordinate.ts';
import { icon } from '../webview/icons.ts';
import { docked } from '../webview/dock.ts';
import { tall } from '../webview/tall.ts';
import { compareView } from './compare.ts';
import { exactly, type RealAsking } from './exact.ts';
import type { Shelf } from '../feature/view.ts';
import type { Skins } from '../chunks/skins.ts';
import { SignArt } from './signArt.ts';
import { signOf, type SignName } from './signs.ts';
import { Works } from './works.ts';
import { heightColor, LAYERS, ROUTED, scaleOf, TITLES, warmth, wetness, type Layer } from './layers.ts';
import type { WorldFiles } from './protocol.ts';
import { Biomes, isSlime, Search, type SeedWorld } from './search.ts';
import { allDimensions, biomeOf, biomesIn, lookOf, sceneOf, type Scene } from './world.ts';

/** Where the map has a place: so many pixels a block has, and where one is. */
export interface Frame { per: number; x(v: number): number; z(v: number): number; W: number; H: number; /** Which chunks are seen. */ x0: number; z0: number; x1: number; z1: number }
export interface Mark { x: number; z: number; id: string; color: string; small?: boolean }
export interface RenderHost {
  /** The textures for the structures on the map are wanted. */ askSigns?(): void;
  skins?: Skins; templates?(ids: string[]): void;
  world(): SeedWorld | undefined; worldAt(): number; files(): WorldFiles; dimension(): string;
  seed(): string; setSeed(text: string): void;
  /** Which of the seeds that were found it is, and how many there are. */
  many(): [number, number]; step(by: number): void;
  keep(name: string, value?: string): string | null; button(cls: string, name: string, onclick: () => void, ...content: (Node | string)[]): HTMLElement;
  /** Where one begins, and what the map shows then. */
  start(): { x: number; z: number }; area(): { x0: number; z0: number; x1: number; z1: number } | undefined;
  toDimension(id: string): boolean;
  /** For the chunks of the game itself. */ shelf?: Shelf; post?(m: RealAsking | { type: 'copy'; text: string } | { type: 'paste'; row: number }): void; version(): string; built(): boolean; /** Another number for other files. */ filesAt(): number;
  /** The world that is open, if there is one. */ saved(): string | undefined; openSave(): void; closeSave(): void;
  /** What else is drawn on the map; its marks can be pointed at. A click may be for it. */
  over(g: CanvasRenderingContext2D, f: Frame): Mark[]; click(x: number, z: number): boolean;
}
/** So many pixels the picture of a structure has. */
const SIGN = 28;
const SHOWN = 700;
export function renderView(host: RenderHost) {
  const { keep } = host, canvas = h('canvas', { class: 'noise-canvas', tabIndex: 0, 'aria-label': 'Map' }), over = h('canvas', { class: 'seed-over' }), tip = h('div', { class: 'map-tip', hidden: true }), tools = h('div', { class: 'noise-tools' }), head = h('div', { class: 'render-head' }), layers = h('div', { class: 'segments layer-bar', role: 'radiogroup' }), extra = h('div', { class: 'noise-tools layer-extra' }), legend = h('div', { class: 'map-legend' }), box = h('div', { class: 'seed-map' });
  const sheets = new Sheets(), sheet = sheets.sheet(canvas, (t) => { told = t; showLegend(); });
  const cut = { plane: 'xz' as const, x: 8, y: 64, z: 8, size: 1400 };
  let mode: 'space' | 'map' = keep('view') === 'map' ? 'map' : 'space', layer = (LAYERS as readonly string[]).includes(keep('layer') ?? '') ? keep('layer') as Layer : 'biome', placed = keep('structures') !== 'off', slimes = keep('slimes') === 'on', chosen = keep('density') ?? 'router final_density', told: Told | undefined, scene: { by: string; is?: Scene } | undefined;
  const hidden = new Set<string>(JSON.parse(keep('hidden') ?? '[]') as string[]), idNow = () => JSON.stringify([host.worldAt(), host.dimension(), host.seed()]);
  const sceneNow = (): Scene | undefined => { const w = host.world(), by = idNow(); if (scene?.by !== by) { let is: Scene | undefined; try { is = w && sceneOf(w, host.files(), host.dimension(), host.seed()); } catch { /* a file that cannot be used: there is nothing to see */ } scene = { by, is }; } return scene.is; };
  const works = host.skins && host.templates ? new Works({ skins: host.skins, templates: host.templates, world: host.world, files: host.files, scene: sceneNow, id: idNow, seed: host.seed, told: () => space.redraw() }) : undefined;
  // ---- the pictures of the structures
  const art = new SignArt(() => { sorts.dataset.by = ''; showLegend(); drawOver(); });
  let artOf = '';
  const askArt = () => { if (artOf !== host.version()) { artOf = host.version(); host.askSigns?.(); } }, signFor = (id: string) => signOf(id, host.files().structures[id]?.type);
  let look: { by: string; is: ReturnType<typeof lookOf> } | undefined;
  const lookNow = () => { const by = JSON.stringify([host.worldAt(), host.dimension(), host.version()]); if (look?.by !== by) look = { by, is: lookOf(host.files(), host.version(), host.dimension()) }; return look.is; };
  const exact = host.shelf && host.post ? exactly({ shelf: host.shelf, post: host.post, version: host.version, seed: host.seed, dimension: host.dimension, structures: host.built, look: lookNow, saved: () => host.saved() !== undefined, copy: host.post, id: () => JSON.stringify([host.version(), host.seed(), host.dimension(), host.built(), host.filesAt(), host.saved() ?? '']), keep, told: () => space.redraw() }) : undefined;
  const space = compareView({ exact, sky: () => lookNow()?.sky, ...(host.post ? { clipboard: () => host.post!({ type: 'paste', row: -2 }) } : {}), works, skins: host.skins, scene: sceneNow, id: idNow, start: () => host.start(), dimension: (d) => host.toDimension(d), keep });

  // ---- the map ---------------------------------------------------------------------------------------------

  const shapeNow = () => sceneNow()?.shape ?? { bottom: -64, top: 320, sea: 63, fluid: 'minecraft:water' };
  const functionNow = () => { const all = sceneNow()?.spec.layers ?? {}; return chosen in all ? chosen : 'router final_density'; };
  /** The function a layer shows, if it has one here: in the Nether most of the climate is always 0. */
  const sourceOf = (l: Layer) => (l === 'density' ? functionNow() : ROUTED[l] && 'router ' + ROUTED[l]);
  const possible = (l: Layer) => { const s = sourceOf(l), v = s === undefined || l === 'density' ? undefined : sceneNow()?.spec.layers?.[s]; return s === undefined || l === 'density' || (v !== undefined && typeof v !== 'number' && typeof (v as Obj).value !== 'number'); };
  const layerNow = (): Layer => (possible(layer) ? layer : 'biome');
  const valuesOf = (id: string) => { const v = biomeOf(id, host.files(), host.world()!.version); return { warm: num(v?.temperature) ?? 0.5, wet: num(v?.downfall) ?? 0.5 }; };
  const values = new Map<string, { warm: number; wet: number }>(), climate = (id: string) => { let v = values.get(id); if (!v) values.set(id, (v = valuesOf(id))); return v; };
  function pictureNow(): Picture {
    const l = layerNow(), s = shapeNow(), base = { cut: { ...cut }, axes: true }, roofed = !!sceneNow()?.roofed;
    if (l === 'terrain' || l === 'elevation') return { ...base, of: 'ground', roofed, sea: s.sea, fluid: s.fluid, style: l, ...(l === 'elevation' ? { heights: (y) => heightColor(y, s) } : {}) };
    if (l === 'biome' || l === 'temperature' || l === 'downfall') return { ...base, of: 'biomes', surface: true, style: l, ...(l === 'temperature' ? { paint: (id) => warmth(climate(id).warm) } : l === 'downfall' ? { paint: (id) => wetness(climate(id).wet) } : {}) };
    return { ...base, of: 'values', layer: layerOf(sourceOf(l)!, []), style: l, ...(l === 'density' ? {} : { most: () => 1 }) };
  }
  let mapped = '';
  function drawMap() {
    const s = sceneNow();
    if (mode !== 'map' || !s) return;
    // Nothing of another seed is to be seen beside this one.
    if (mapped !== idNow()) { if (mapped) sheets.clear(); mapped = idNow(); told = undefined; }
    sheets.world(idNow(), () => s.spec);
    sheet.draw(pictureNow());
    drawOver();
  }
  function frame(): Frame | undefined {
    const a = sheet.at(60, 20), b = sheet.at(160, 20), W = canvas.clientWidth, H = canvas.clientHeight;
    if (!a || !b || a.x === b.x) return undefined;
    // By the way between two places, which are known to a block; from near that is not close enough.
    const per = (H - 20) / cut.size, [u, v] = (canvas.dataset.at ?? '').split(' ').map(Number), mx = 42 + (W - 42) / 2, mz = (H - 20) / 2, cx = Number.isFinite(u) ? u : cut.x, cz = Number.isFinite(v) ? v : cut.z;
    return { per, x: (q) => mx + (q - cx) * per, z: (q) => mz + (q - cz) * per, W, H, x0: Math.floor((cx - mx / per) / 16) - 1, z0: Math.floor((cz - mz / per) / 16) - 1, x1: Math.ceil((cx + (W - mx) / per) / 16) + 1, z1: Math.ceil((cz + (H - mz) / per) / 16) + 1 };
  }
  let overing = false, marks: Mark[] = [], lastAt: string | undefined;
  function drawOver() {
    if (overing) return;
    overing = true;
    // After the map itself, which is drawn on its way to where one is.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      overing = false;
      const W = canvas.clientWidth, H = canvas.clientHeight, k = devicePixelRatio || 1, f = frame();
      if (mode !== 'map' || !W || !H || !host.world()) return;
      if (over.width !== Math.round(W * k) || over.height !== Math.round(H * k)) { over.width = Math.round(W * k); over.height = Math.round(H * k); }
      const g = over.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, W, H);
      if (!f) return;
      g.save(); g.beginPath(); g.rect(42, 0, W - 42, H - 20); g.clip();
      if (slimes && slimy()) drawSlimes(g, f);
      const all = placed ? structuresNow(f) : [];
      marks = [...all, ...host.over(g, f)];
      g.imageSmoothingQuality = 'high';
      const known = all.length;
      for (const [i, m] of marks.entries()) {
        const pic = m.small ? undefined : art.get(signFor(m.id)), x = f.x(m.x), z = f.z(m.z);
        if (pic) {
          // One that is asked for has the color of its condition around it.
          if (i >= known) { g.beginPath(); g.arc(x, z, SIGN * 0.72, 0, Math.PI * 2); g.fillStyle = 'rgb(20 22 26 / 0.55)'; g.fill(); g.lineWidth = 3; g.strokeStyle = m.color; g.stroke(); }
          g.drawImage(pic, x - SIGN / 2, z - SIGN / 2, SIGN, SIGN);
          continue;
        }
        g.beginPath(); g.arc(f.x(m.x), f.z(m.z), m.small ? 4.5 : 6, 0, Math.PI * 2); g.fillStyle = m.color; g.fill(); g.lineWidth = m.small ? 1.5 : 2; g.strokeStyle = '#fff'; g.stroke();
      }
      const x = f.x(0), z = f.z(0);
      g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 3; g.font = `13px ${getComputedStyle(document.body).fontFamily}`; g.beginPath(); g.arc(x, z, 4, 0, Math.PI * 2); g.stroke(); g.fill(); g.strokeText('0, 0', x + 9, z - 7); g.fillText('0, 0', x + 9, z - 7);
      g.restore();
      if (canvas.dataset.at !== lastAt || working) { lastAt = canvas.dataset.at; drawOver(); }
    }));
  }
  /** Slimes appear in such chunks only where the ground is that of the overworld. */
  const slimy = () => { const s = sceneNow(); return !!s && !s.roofed && !/the_end|the_nether/.test(host.dimension()); };
  function drawSlimes(g: CanvasRenderingContext2D, f: Frame) {
    if (16 * f.per < 2.5) return;
    const seed = BigInt(host.seed()), side = 16 * f.per;
    g.fillStyle = 'rgba(110, 230, 90, 0.42)'; g.strokeStyle = 'rgba(200, 255, 180, 0.75)'; g.lineWidth = 1;
    for (let x = f.x0; x <= f.x1; x++) for (let z = f.z0; z <= f.z1; z++) if (isSlime(seed, x, z)) { g.fillRect(f.x(x * 16), f.z(z * 16), side, side); if (side > 8) g.strokeRect(f.x(x * 16) + 0.5, f.z(z * 16) + 0.5, side - 1, side - 1); }
  }

  // ---- the structures --------------------------------------------------------------------------------------

  /** The structure sets of the dimension, each with a color of its own: the villages of all biomes are one of them. */
  const kinds = () => (host.world()?.sets ?? []).map((s) => s.id).sort(), toneOf = (i: number) => `hsl(${Math.round((i * 137.5 + 205) % 360)} ${i % 2 ? 62 : 88}% ${[58, 70, 46][i % 3]}%)`;
  let found: { by: string; have: Mark[]; work?: Generator<void> } | undefined, search: { by: string; is: Search; biomes: Biomes } | undefined, working = false, far = new Set<string>();
  /** Those that are on the map; looking for them takes some pictures. */
  function structuresNow(f: Frame): Mark[] {
    const w = host.world()!, id = idNow(), by = JSON.stringify([id, f.x0 >> 3, f.z0 >> 3, f.x1 >> 3, f.z1 >> 3, [...hidden]]);
    if (search?.by !== id) { search = { by: id, is: new Search(w, []), biomes: new Biomes(w, w.entries ? new Climates(w.entries) : undefined, host.seed()) }; found = undefined; }
    if (found?.by !== by) { const old = found?.have ?? []; found = { by, have: old }; found.work = lookFor(w, f, found); }
    const until = performance.now() + 8;
    while (found.work && performance.now() < until) if (found.work.next().done) { found.work = undefined; showLegend(); }
    working = !!found.work;
    return found.have;
  }
  function* lookFor(w: SeedWorld, { x0, z0, x1, z1 }: Frame, into: { have: Mark[] }): Generator<void> {
    const out: Mark[] = [], all = kinds(), seed = BigInt(host.seed()), away = new Set<string>(), a = (x0 >> 3) * 8, b = (z0 >> 3) * 8, c = (x1 >> 3) * 8 + 8, d = (z1 >> 3) * 8 + 8, { is, biomes } = search!;
    for (const set of w.sets) {
      if (hidden.has(set.id)) continue;
      const s = read(set.placement), other = s.zone && w.sets.find((x) => x.id === s.zone!.set), regions = ((c - a) * (d - b)) / s.spacing ** 2;
      // Too many to be told apart: they are there from nearer.
      if (s.kind === 'random_spread' && (regions > 40000 || regions * Math.min(1, s.frequency) > SHOWN)) { away.add(set.id); continue; }
      for (const q of s.kind === 'concentric_rings' ? rings(s, seed).filter((p) => p.x >= a && p.x <= c && p.z >= b && p.z <= d) : spots(s, [1], seed, [a, b], [c, d], other && read(other.placement))) {
        const id = is.structureAt(set, host.seed(), q.x, q.z, biomes);
        if (id) out.push({ x: q.x * 16 + 8, z: q.z * 16 + 8, id, color: toneOf(all.indexOf(set.id)) });
        yield;
      }
    }
    into.have = out;
    far = away;
  }

  // ---- what is around it -----------------------------------------------------------------------------------

  function showLegend() {
    if (mode !== 'map') return;
    const l = layerNow(), scale = scaleOf(l, shapeNow(), told?.most ?? 1), parts: HTMLElement[] = [], dot = (color: string) => Object.assign(h('i', { class: 'dot' }), { style: `background: ${color}` });
    if (scale) {
      const { low, high, color } = scale, stops = Array.from({ length: 17 }, (_, i) => `rgb(${color(low + ((high - low) * i) / 16).map(Math.round).join()})`), text = (v: number) => String(Number(v.toFixed(2)));
      parts.push(h('div', { class: 'scale-bar' }, h('small', {}, text(low)), Object.assign(h('i', {}), { style: `background: linear-gradient(90deg, ${stops.join()})` }), h('small', {}, text(high))));
    } else if (l === 'biome' && told) {
      const all = [...told.counts].sort((a, b) => b[1] - a[1]), sum = all.reduce((n, [, v]) => n + v, 0);
      parts.push(...all.slice(0, 10).map(([id, n]) => h('span', { title: id }, dot(`rgb(${biomeColor(id).join()})`), short(id), h('small', { class: 'hint' }, `${((n / sum) * 100).toFixed(0)}%`))), ...(all.length > 10 ? [h('small', { class: 'hint' }, `+${all.length - 10}`)] : []));
    }
    legend.replaceChildren(...parts);
    const w = host.world(), list = kinds();
    sorts.hidden = dock.place.hidden = !placed || !list.length;
    dock.look();
    if (!w || !placed) return;
    const by = JSON.stringify([list, [...hidden], [...far]]);
    if (sorts.dataset.by === by) return;
    sorts.dataset.by = by;
    const signsOf = (set: string, i: number): HTMLElement[] => { const names = [...new Set((w.sets.find((s) => s.id === set)?.entries ?? []).map((e) => signFor(e.id) ?? signOf(set)))].filter((n): n is SignName => !!n).slice(0, 3), all = names.flatMap((n) => { const src = art.url(n); return src ? [h('img', { src, alt: '', class: 'sign' })] : []; }); return all.length ? all : [dot(toneOf(i))]; };
    const change = (run: () => void) => { run(); keep('hidden', JSON.stringify([...hidden])); showLegend(); drawOver(); }, any = list.some((id) => !hidden.has(id));
    sorts.replaceChildren(h('button', { type: 'button', class: 'secondary', onclick: () => change(() => { for (const id of list) if (any) hidden.add(id); else hidden.delete(id); }) }, any ? tr('seed.hideAll') : tr('seed.showAll')),
      ...list.map((id, i) => h('button', { type: 'button', class: `sort${far.has(id) ? ' far' : ''}`, role: 'checkbox', 'aria-checked': String(!hidden.has(id)), 'data-structure': id, title: far.has(id) ? `${id}\n${tr('seed.nearer')}` : id, onclick: () => change(() => { if (!hidden.delete(id)) hidden.add(id); }) }, ...signsOf(id, i), short(id))));
  }
  /** The kinds of structures; far down on a tall map they are where the tabs are. */
  const sorts = h('div', { class: 'structure-sorts' }), dock = docked(box, sorts, () => document.querySelector<HTMLElement>('.er-tabs'));
  function showLayers() {
    askArt();
    const now = layerNow(), check = (name: string, is: boolean, tip: string, can: boolean, change: (v: boolean) => void) => { const c = h('input', { type: 'checkbox', checked: is && can, disabled: !can, 'aria-label': name, onchange: () => { change(c.checked); showLayers(); drawMap(); showLegend(); } }); return h('label', { class: 'round-check', title: tip }, c, name); };
    layers.replaceChildren(...LAYERS.map((l) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(l === now), 'data-layer': l, title: tr(`seed.layer.${l}`), disabled: !possible(l), onclick: () => { layer = l; keep('layer', l); showLayers(); showTools(); drawMap(); showLegend(); } }, TITLES[l])));
    extra.replaceChildren(check('Structure', placed, tr('seed.layer.structure'), kinds().length > 0, (v) => { placed = v; keep('structures', v ? 'on' : 'off'); }), check('Slime Chunk', slimes, tr('seed.layer.slime'), slimy(), (v) => { slimes = v; keep('slimes', v ? 'on' : 'off'); }),
      tallness.field(),
      ...(now === 'density' ? [h('div', { class: 'field-of density-field' }, combo(functionNow().replace(/^router /, ''), () => Object.keys(sceneNow()?.spec.layers ?? {}).map((k) => ({ value: k.replace(/^router /, '') })), { 'aria-label': 'Density Function', onvalue: (t, done) => { const all = sceneNow()?.spec.layers ?? {}, name = t.trim(), id = 'router ' + name in all ? 'router ' + name : full(name) in all ? full(name) : undefined; if (!done || !id || id === chosen) return; chosen = id; keep('density', id); drawMap(); } }))] : []));
  }
  const levelled = () => { const l = layerNow(); return l === 'density' || (!!sceneNow()?.roofed && (l === 'terrain' || l === 'elevation')); };
  function showTools() {
    if (tools.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return;
    const place = (n: 'x' | 'y' | 'z') => coordinate(n, n === 'y' ? tr('seed.height') : tr('seed.middle'), cut[n], () => (n === 'y' ? 200 : cut.size), (v) => { cut[n] = v; drawMap(); });
    tools.replaceChildren(h('button', { type: 'button', class: 'secondary', onclick: () => { fit(); drawMap(); showTools(); } }, tr('seed.fit')), place('x'), ...(levelled() ? [place('y')] : []), place('z'), h('span', { class: 'hint' }, `${Math.round(cut.size).toLocaleString('en-US')} m`));
  }
  function showHead() {
    if (head.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return;
    const field = h('input', { type: 'text', class: 'seed-text', spellcheck: false, value: host.seed(), 'aria-label': 'Seed', onchange: () => { field.blur(); host.setSeed(field.value); }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') field.blur(); } }), [i, all] = host.many(), dims = h('select', { class: 'render-dimension', 'aria-label': 'Dimension', onchange: () => { host.toDimension(dims.value); } }, ...allDimensions(host.files(), host.version()).map((d) => h('option', { value: d }, d)));
    dims.value = host.dimension();
    head.replaceChildren(h('div', { class: 'segments view-modes', role: 'tablist' }, ...(['space', 'map'] as const).map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === mode), 'aria-checked': String(m === mode), 'data-mode': m, onclick: () => to(m) }, m === 'space' ? '3D' : '2D'))),
      ...(host.saved() === undefined ? [host.button('secondary open-save', tr('seed.save.tip'), () => host.openSave(), tr('seed.save.open'))] : [h('span', { class: 'pill saved', title: tr('seed.save.live') }, h('span', {}, host.saved()!), host.button('icon', tr('seed.save.close'), () => host.closeSave(), '×'))]),
      h('label', { class: 'field-of' }, 'Dimension', dims),
      h('label', { class: 'field-of' }, 'Seed', field), host.button('icon shuffle', tr('seed.random'), () => host.setSeed(String(BigInt.asIntN(64, (BigInt(Math.floor(Math.random() * 2 ** 32)) << 32n) | BigInt(Math.floor(Math.random() * 2 ** 32))))), icon('shuffle')),
      ...(all ? [host.button('secondary', tr('seed.before'), () => host.step(-1), '‹'), h('span', { class: 'hint seed-count' }, `${i || '-'} / ${all}`), host.button('secondary', tr('seed.next'), () => host.step(1), '›')] : []));
  }
  /** From one view to the other one stays where one is. */
  function to(m: 'space' | 'map') { if (m === mode) return; if (m === 'map') { const p = space.where(); if (moved) { cut.x = p.x; cut.z = p.z; } } mode = m; keep('view', m); show(); }
  let moved = false, was = '';
  function fit() { const a = host.area(); if (!a) { const p = host.start(); Object.assign(cut, { x: p.x, z: p.z, size: 1400 }); return; } cut.x = Math.round((a.x0 + a.x1) / 2); cut.z = Math.round((a.z0 + a.z1) / 2); cut.size = Math.max(600, (a.z1 - a.z0) * 1.6, ((a.x1 - a.x0) * 1.6 * canvas.clientHeight) / Math.max(1, canvas.clientWidth)); }
  function show() {
    // The values of the biomes may be others in another version or after a change.
    if (was !== `${host.worldAt()}`) { was = `${host.worldAt()}`; values.clear(); sorts.dataset.by = ''; }
    showHead();
    box.hidden = mode !== 'map'; space.el.hidden = mode !== 'space';
    if (mode === 'map') { space.rest(); showLayers(); drawMap(); showTools(); showLegend(); } else { sheet.rest(); tip.hidden = true; space.show(); }
  }
  const stage = h('div', { class: 'noise-stage tall' }, canvas, over, tip), tallness = tall({ box, stage, usual: 1.5, keep, active: () => mode === 'map' });
  box.append(layers, extra, dock.place, stage, tallness.grip, legend, tools);
  new ResizeObserver(() => drawMap()).observe(canvas);
  tallness.watch();
  let hold: { x: number; y: number; at: [number, number]; far: boolean } | undefined;
  const at = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return sheet.at(e.clientX - r.left, e.clientY - r.top); };
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, at: [cut.x, cut.z], far: false }; };
  canvas.onpointermove = (e) => {
    const p = at(e), r = canvas.getBoundingClientRect(), w = host.world();
    if (hold) { if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 3) hold.far = true; if (hold.far) { const k = cut.size / Math.max(1, canvas.clientHeight - 20); cut.x = Math.round(hold.at[0] - (e.clientX - hold.x) * k); cut.z = Math.round(hold.at[1] - (e.clientY - hold.y) * k); showTools(); drawMap(); } }
    tip.hidden = !p || !!hold?.far;
    if (!p || !w) return;
    const f = frame(), l = layerNow(), m = f && [...marks].reverse().find((q) => Math.hypot(f.x(q.x) - (e.clientX - r.left), f.z(q.z) - (e.clientY - r.top)) < (!q.small && art.get(signFor(q.id)) ? SIGN / 2 : 9));
    if (search?.by !== idNow()) search = { by: idNow(), is: new Search(w, []), biomes: new Biomes(w, w.entries ? new Climates(w.entries) : undefined, host.seed()) };
    const biome = search.biomes.of(p.x, p.z), [cx, cz] = [Math.floor(p.x / 16), Math.floor(p.z / 16)], shape = shapeNow(), n = (v: number) => String(Number(v.toFixed(3)));
    const line = l === 'terrain' || l === 'elevation' ? (p.y >= shape.bottom && p.value !== undefined ? `Y ${p.y}${p.hit ? ` · ${short(p.hit.block)}` : ''}` : '') : l === 'temperature' ? `Temperature ${n(climate(biome).warm)}` : l === 'downfall' ? `Downfall ${n(climate(biome).wet)}` : l !== 'biome' && p.value !== undefined ? `${TITLES[l]} ${n(p.value)}` : '';
    tip.replaceChildren(h('strong', {}, m ? title(short(m.id)) : short(biome)), ...(line && !m ? [h('span', {}, line)] : []), h('small', {}, `X ${Math.floor(m ? m.x : p.x)}  Z ${Math.floor(m ? m.z : p.z)}`), h('small', {}, `Chunk ${cx}, ${cz}`), ...(slimy() && isSlime(BigInt(host.seed()), cx, cz) ? [h('small', { class: 'slime' }, 'Slime Chunk')] : []));
    tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - 180)}px`; tip.style.top = `${Math.min(e.clientY - r.top + 14, r.height - 100)}px`;
  };
  canvas.onpointerup = (e) => { const p = at(e); if (hold && !hold.far && p) host.click(p.x, p.z); hold = undefined; };
  // Twice: one goes there in 3D.
  canvas.ondblclick = (e) => { const p = at(e); if (!p) return; space.home(p.x, p.z); moved = true; to('space'); };
  canvas.onpointercancel = () => { hold = undefined; };
  canvas.onpointerleave = () => { tip.hidden = true; };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cut.size = Math.max(200, Math.min(60000, cut.size * 1.2 ** turns(e))); showTools(); drawMap(); }, { passive: false });
  return {
    el: h('section', { class: 'noise-view world-view' }, head, box, space.el),
    show, drawOver, fit,
    /** It is not looked at for now. */
    rest() { space.rest(); sheet.rest(); tip.hidden = true; },
    /** There are more seeds, or none. */
    count() { const [i, all] = host.many(), text = head.querySelector('.seed-count'); if (text && all) text.textContent = `${i || '-'} / ${all}`; else showHead(); },
    toMap() { if (mode !== 'map') to('map'); },
    /** Another dimension: one begins anew there. */
    home() { space.home(); moved = false; cut.y = sceneNow()?.roofed ? 90 : 64; },
    space: () => mode === 'space',
    go(right: number, ahead: number, up: number, whole: (way: number, axis: 0 | 1 | 2) => number) {
      if (mode === 'space') { moved = true; space.go(right, ahead, up); return; }
      cut.x += whole((right * cut.size * canvas.clientWidth) / Math.max(1, canvas.clientHeight), 0); cut.z -= whole(ahead * cut.size, 2); if (up && levelled()) cut.y += whole(up * 60, 1); showTools(); drawMap();
    },
    settings: (m: Obj) => space.settings(m),
    signs: (textures: Record<string, string>) => art.learn(textures),
    works,
    /** What the server of the game tells, and what its blocks look like. */
    exact, put: (text: string) => { if (mode !== 'space') to('space'); space.put(text); }, tools: () => { if (mode === 'space') space.tools(); },
    /** More of what the blocks look like is known. */
    redraw() { if (mode === 'space') space.redraw(); },
    biomes: () => { const w = host.world(); return w ? biomesIn(w) : []; },
  };
}
