/** The page of DensitER: the functions within each other at the left, or as a formula, and at the right what they make of the world. */
import { stepper } from '../../item/webview/keys.ts';
import { speedField, speedWheel } from '../webview/speed.ts';
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Issue } from '../../item/core/engine.ts';
import { clone, get, isObj, items, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h, refocus } from '../../item/webview/dom.ts';
import DENSITIES from '../../../data/world/densities.json';
import NOISES from '../../../data/world/noises.json';
import { drawWave, spread } from '../noise/views.ts';
import { presetPicker } from '../webview/presetPick.ts';
import { preset, presetNames, type Presets } from '../presets.ts';
import { divider } from '../webview/divider.ts';
import { icon } from '../webview/icons.ts';
import { number, slider } from '../webview/slider.ts';
import { SKIES } from '../chunks/sky.ts';
import type { Look, WorldSpec } from '../chunks/build.ts';
import { invert3d, turned, type Turn } from '../webview/turn.ts';
import { coordinate as placeField } from '../webview/coordinate.ts';
import { paces, walk } from '../webview/walk.ts';
import { Parts } from '../webview/parts.ts';
import { named, worldPage, type Shell } from '../webview/shell.ts';
import { all, boxed, change, formFor, formOf, groupOf, GROUPS, keyFor, kindOf, make, nameOf, read, refsOf, renew, slots, start, type Group } from './core.ts';
import { curveEditor, thumbnail } from './curve.ts';
import { compile, type Compiled, type Problem } from './evaluate.ts';
import { formulaField, type FormulaField } from './field.ts';
import { CALLS, cbrtOf, isBlock, mirror, parse, print, shortName, type FormulaError } from './formula.ts';
import { heat, tint, type Style } from './mesh.ts';
import { stageOf } from '../chunks/stage.ts';
import { steady } from '../webview/steady.ts';
import { layerOf } from '../tiles/build.ts';
import { Sheets, type Sheet } from '../tiles/sheet.ts';
import { AIR, LEFT, LESS, BELOW, MORE, placeAt, shade, SOLID, type Cut, type Plane } from './views.ts';

const functions = DENSITIES as unknown as Presets, noises = NOISES as unknown as Presets;
type Mode = 'density' | 'solid' | 'space' | 'wave' | 'spread' | 'steps';
function keep(key: string, value?: string): string | null {
  try { if (value !== undefined) localStorage.setItem('density.' + key, value); return localStorage.getItem('density.' + key); } catch { return null; }
}
let mode: Mode = (['density', 'solid', 'space', 'wave', 'spread', 'steps'].find((m) => m === keep('mode')) ?? 'solid') as Mode;
let side: 'blocks' | 'formula' = keep('side') === 'blocks' ? 'blocks' : 'formula';
let seed = keep('seed') ?? '0';
const cut: Cut = { plane: 'xy', x: 0, y: 64, z: 0, size: 256 };
/** In 3D: how many blocks there are to a side, how the ground is drawn, whose surface, and from where it is seen. */
const scene = { size: 128, style: (['voxel', 'height', 'surface', 'slices'].find((s) => s === keep('style')) ?? 'voxel') as Style, level: 0, seamless: keep('seamless') !== 'off' }, turn: Turn = { yaw: 0.62, pitch: 0.5 };
/** The function that is shown, by its path in the file. */
let target: Path = [];
const folded = new Set<string>();
let shell: Shell;
const key = (p: Path) => JSON.stringify(p), form = () => formFor(shell.version), at = (p: Path) => (p.length ? get(shell.draft, p) : shell.draft) as Val | undefined;
const has = (kind: string) => shell.engine.data.registry('worldgen/density_function_type')?.has(kind) ?? true;

function put(path: Path, value: Val, redraw = true, hold?: string) {
  if (!path.length) { shell.change(boxed(value, form()), redraw, hold); return; }
  const next = set(shell.draft, path, value);
  // In the formula, a cube root shows its value once.
  shell.change((side === 'formula' ? mirror(shell.draft, next, path) : next) as Obj, redraw, hold);
}
/** What a function is called in lists and in the formula. */
function label(v: Val | undefined): string {
  if (v === undefined) return '';
  if (typeof v === 'string') return shortName(v);
  const kind = kindOf(v), n = isObj(v) ? read(v, 'noise', form()) : undefined;
  if (kind === 'constant') return number(num(isObj(v) ? read(v, 'value', form()) : v) ?? 0);
  return typeof n === 'string' ? `${nameOf(kind)}: ${shortName(n)}` : nameOf(kind);
}

// ---- other files ------------------------------------------------------------------------------------------

/** What functions name, as the packs of the workspace have it; null for what is not in them. */
const files: { functions: Map<string, Val | null>; noises: Map<string, Val | null> } = { functions: new Map(), noises: new Map() };
let asked = new Set<string>();
const vanilla = (all: Presets, id: string) => (id.startsWith('minecraft:') ? preset(all, short(id), shell.version) as Val | undefined : undefined);
const functionOf = (id: string): Val | undefined => (id === shell.id ? shell.draft : files.functions.get(id) ?? vanilla(functions, id));
const noiseOf = (id: string): Obj | undefined => { const v = files.noises.get(id) ?? vanilla(noises, id); return isObj(v) ? v : undefined; };
/** Files came while something was typed: the parts are drawn anew after it. */
let late = false;
/** Counts what came from other files. */
let revision = 0;
let asking: ReturnType<typeof setTimeout> | undefined;
/** Asks for the files that are named and not known yet, also by those that are; not for each letter of an ID. */
function ask() { clearTimeout(asking); asking = setTimeout(askNow, 120); }
function askNow() {
  const want = { functions: [] as string[], noises: [] as string[] }, seen = new Set<string>(), left: Val[] = [shell.draft];
  while (left.length) {
    const refs = refsOf(left.pop()!, form());
    for (const id of refs.noises) if (!asked.has('n' + id)) { asked.add('n' + id); want.noises.push(id); }
    for (const id of refs.functions) {
      if (seen.has(id) || id === shell.id) continue;
      seen.add(id);
      if (!asked.has('f' + id)) { asked.add('f' + id); want.functions.push(id); }
      const v = functionOf(id);
      if (v !== undefined) left.push(v);
    }
  }
  if (want.functions.length || want.noises.length) shell.send({ type: 'files', ...want });
}

// ---- the functions within each other ------------------------------------------------------------------------

const presetBox = presetPicker({ files: () => functions, version: () => shell.version, json: () => shell.draft, choose(v) { target = []; stage3d.chunks.clear(); if (all(v, form()).length > 40) for (const x of all(v, form())) if (x.path.length > 3) folded.add(key(x.path)); shell.change(boxed(v, form())); } });
const left = h('section', { class: 'density-parts' }), right = h('section', { class: 'noise-view' });
const button = (cls: string, title: string, onclick: (e: MouseEvent) => void, ...content: (Node | string)[]) => { const b = h('button', { type: 'button', class: cls, title, 'aria-label': title, onclick }); b.append(...content); return b; };

function numberField(name: string, path: Path, value: Val | undefined, whole = false, or = 0): HTMLElement {
  const input = h('input', { type: 'text', inputMode: 'decimal', value: number(num(value) ?? or), 'aria-label': name, 'data-path': key(path) });
  const take = (v: number) => { const ok = Number.isFinite(v) && (!whole || Number.isInteger(v)); input.classList.toggle('invalid', !ok); if (ok) put(path, v, false, 'field ' + key(path)); };
  input.oninput = () => take(input.value.trim() === '' ? NaN : Number(input.value));
  input.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); input.value = number((Number(input.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (whole || e.shiftKey ? 1 : 0.1)); take(Number(input.value)); };
  return h('label', { class: 'field-of small-field' }, h('span', {}, name), input);
}
function choice(name: string, path: Path, value: string, options: string[], prefix: string, or?: string): HTMLElement {
  const pick = h('select', { 'aria-label': name, 'data-path': key(path), onchange: () => put(path, pick.value) }, ...options.map((o) => h('option', { value: o }, named(prefix, o))));
  pick.value = value || or || options[0];
  return h('label', { class: 'field-of small-field' }, h('span', {}, name), pick);
}
/** Noises that are written out here and open in NoisER. */
const noiseParts = new Parts(() => shell, () => base(), true);
/** Where a noise stands in the file. */
const noisesOf = (id: string): Path[] => all(shell.draft, form()).flatMap(({ path, value }) => (isObj(value) ? (kindOf(value).startsWith('shift') ? ['noise', 'argument'] : ['noise']).filter((k) => typeof value[k] === 'string' && full(value[k] as string) === id).map((k) => [...path, k]) : []));
/** The way to a noise in NoisER: to its file, or, of one of the game, to a copy of it, which all places that name it have then. */
function noiseButton(id: string): HTMLElement | undefined {
  const own = files.noises.get(id) != null, json = own ? undefined : vanilla(noises, id), many = own ? 0 : countOf(id, noisesOf(id).length);
  if (!own && json == null) return undefined;
  return h('button', { type: 'button', class: 'secondary textER', title: own ? id : tr('density.copyNoiseTip', short(id)), onclick: () => shell.send(own ? { type: 'open', kind: 'noises', id } : { type: 'copy', kind: 'noises', id, json }) }, tr('density.openNoise'), many > 1 ? ` (${many})` : '');
}
/** An ID with suggestions, and the way to its editor when it is a file of the workspace. */
function idField(kind: 'functions' | 'noises', path: Path, value: string): HTMLElement {
  const registry = kind === 'noises' ? 'worldgen/noise' : 'worldgen/density_function', id = full(value);
  const open = kind === 'noises' ? noiseButton(id) : files[kind].get(id) != null && id !== shell.id ? button('icon', tr('density.openFunction'), () => shell.send({ type: 'open', kind, id }), icon('open')) : undefined;
  return h('div', { class: 'field-of id-field' }, combo(value, () => shell.engine.data.ids(registry).filter((x) => kind === 'noises' || x !== shell.id).map((v) => ({ value: v })), {
    'data-path': key(path), 'aria-label': kind === 'noises' ? tr('density.field.noise') : nameOf('ref'),
    onvalue: (v, done) => { if (v.trim() && v !== at(path)) put(path, v.trim(), false, 'id ' + key(path)); if (done) setTimeout(redraw); },
  }), open);
}
/** How often an ID is in the whole file: the tab of a part asks for it, as a copy takes its place everywhere. */
const everywhere = new Map<string, number>();
function countOf(id: string, here: number): number { if (!shell.within) return here; shell.send({ type: 'uses', ids: [id] }); return everywhere.get(id) ?? here; }
const redraw = () => draw(shell, left.parentElement!);
/** What a function of the game is, if there is no file for it in the workspace. */
function ofGame(value: Val): Val | undefined {
  if (typeof value !== 'string' || files.functions.get(full(value)) != null) return undefined;
  // One that is only the ID of another one is that one.
  let own = vanilla(functions, full(value));
  for (let i = 0; typeof own === 'string' && i < 20; i++) own = functionOf(full(own));
  return own === undefined || own === null || typeof own === 'string' ? undefined : own;
}
/** Where an ID stands in the file. */
const usesOf = (id: string) => all(shell.draft, form()).filter((x) => typeof x.value === 'string' && full(x.value) === id);
const importButton = (path: Path, id: string, own: Val) => h('button', { type: 'button', class: 'secondary', title: tr('density.importTip', short(id)), onclick: () => { if (key(target) === key(path)) target = []; put(path, clone(own)); } }, tr('density.import'));
/** The ways to edit a function of the game: what it is written here in place of its ID, or in a file of its own for all places that name it. */
function gameRow(path: Path, value: Val): HTMLElement | undefined {
  const own = ofGame(value);
  if (own === undefined) return undefined;
  const id = full(value as string), many = countOf(id, usesOf(id).length);
  return h('div', { class: 'game-row' }, importButton(path, id, own), h('button', { type: 'button', class: 'secondary', title: tr('density.copyTip', short(id)), onclick: () => shell.send({ type: 'copy', kind: 'functions', id, json: own }) }, tr('density.copy'), many > 1 ? ` (${many})` : ''),
    many > 1 ? h('small', { class: 'hint' }, tr('density.manyUses', many)) : undefined);
}

/** The fields of a kind, beside the functions it is made of. */
function fields(path: Path, v: Obj, kind: string): HTMLElement[] {
  const p = (k: string): Path => [...path, k], n = (k: string, whole = false, or = 0) => numberField(named('density.field.', k), p(k), v[k], whole, or), row = (...x: HTMLElement[]) => h('div', { class: 'field-row' }, ...x);
  const noise = () => {
    const k = 'noise' in v || form() === 'new' || !kind.startsWith('shift') || kind === 'shifted_noise' ? 'noise' : 'argument', value = v[k];
    return h('div', {}, h('span', { class: 'field-name' }, tr('density.field.noise')), typeof value === 'string' || value === undefined ? idField('noises', p(k), (value as string) ?? '') : h('button', { type: 'button', class: 'secondary textER', onclick: () => noiseParts.open(p(k), `${short(shell.id)} ${tr('density.field.noise')}`, 'noises') }, tr('density.openNoise')));
  };
  const axis = () => choice(tr('density.field.axis'), p('axis'), String(v.axis ?? ''), ['x', 'y', 'z'], 'density.axis.', 'y');
  /** Moves both ends of a gradient, so that its middle is somewhere else. */
  const center = (a: string, b: string) => {
    const from = num(v[a]), to = num(v[b]);
    if (from === undefined || to === undefined) return [];
    return [slider(tr('density.center'), Math.round((from + to) / 2), [-64, 320, 1], ['center'], (c) => {
      const now = at(path) as Obj, x = num(now[a])!, y = num(now[b])!, by = c - Math.round((x + y) / 2);
      if (by) put(path, { ...now, [a]: x + by, [b]: y + by }, false, 'center ' + key(path));
    })];
  };
  /** A height, or how far it is from the bottom, the top or the sea. */
  const height = (k: string) => {
    const now = v[k];
    if (!isObj(now)) return n(k, true);
    const kinds = ['absolute', 'above_bottom', 'below_top', 'relative_to_sea_level'], is = kinds.find((x) => x in now) ?? 'absolute';
    const pick = h('select', { 'aria-label': named('density.field.', k), onchange: () => put(p(k), pick.value === 'absolute' ? num(now[is]) ?? 0 : { [pick.value]: num(now[is]) ?? 0 }) }, ...kinds.map((x) => h('option', { value: x }, named('density.height.', x))));
    pick.value = is;
    return h('div', { class: 'field-row' }, h('label', { class: 'field-of small-field' }, h('span', {}, named('density.field.', k)), pick), numberField('\u00a0', [...path, k, is], now[is], true));
  };
  switch (kind) {
    case 'clamp': return [row(n('min'), n('max'))];
    case 'noise': case 'shifted_noise': return [noise(), row(n('xz_scale', false, 1), n('y_scale', false, 1))];
    case 'shift': case 'shift_a': case 'shift_b': return [noise()];
    case 'weird_scaled_sampler': return [noise(), choice(tr('density.field.rarity_value_mapper'), p('rarity_value_mapper'), String(v.rarity_value_mapper ?? ''), ['type_1', 'type_2'], 'density.rarity.')];
    case 'old_blended_noise': return [row(n('xz_scale', false, 1), n('y_scale', false, 1)), row(n('xz_factor', false, 80), n('y_factor', false, 160)), n('smear_scale_multiplier', false, 8)];
    case 'gradient': return [...(v.axis === 'y' ? center('from_coordinate', 'to_coordinate') : []), row(axis(), choice(tr('density.field.tiling'), p('tiling'), String(v.tiling ?? ''), ['clamp_to_edge', 'repeat', 'mirrored_repeat'], 'density.tiling.')),
      row(height('from_coordinate'), n('from_value')), row(height('to_coordinate'), n('to_value'))];
    case 'y_clamped_gradient': return [...center('from_y', 'to_y'), row(n('from_y', true), n('from_value')), row(n('to_y', true), n('to_value'))];
    case 'distance_to_point': return [row(...['X', 'Y', 'Z'].map((x, i) => numberField(x, [...path, 'point', i], items(v.point ?? [])?.[i], true))), choice(tr('density.field.metric'), p('metric'), String(v.metric ?? ''), ['euclidean', 'euclidean_squared', 'manhattan', 'chebyshev'], 'density.metric.')];
    case 'slice': return [row(axis(), n('coordinate', true))];
    case 'find_top_surface': return [row(n('lower_bound', true), n('cell_height', true, 1))];
    case 'range_choice': return [row(n('min_inclusive'), n('max_exclusive'))];
    case 'interpolated': return form() === 'new' ? [row(n('cell_size_xz', true, 4), n('cell_size_y', true, 8))] : [];
    case 'upscale': return ['x', 'y', 'z'].map((a) => { const o = isObj(v[a]) ? v[a] as Obj : {}; return row(choice(tr('density.upscale', a.toUpperCase()), [...path, a, 'mode'], String(o.mode ?? ''), ['nearest_neighbor', 'interpolate_linear', 'interpolate_cosine', 'interpolate_cubic', 'b_spline_cubic'], 'density.mode.'), numberField(tr('density.field.cell_size'), [...path, a, 'cell_size'], o.cell_size, true, 1)); });
    case 'spline': {
      const count = isObj(v.spline) && Array.isArray(v.spline.points) ? v.spline.points.length : 0, open = button('curve-open', tr('density.editCurve'), () => openTab(path));
      open.append(thumbnail(v.spline));
      return isObj(v.spline) ? [h('div', { class: 'curve-card', 'data-curve': key(path) }, open, h('button', { type: 'button', class: 'secondary', onclick: () => open.click() }, tr('density.editCurve'), ` (${count})`))] : [];
    }
    default: return [];
  }
}
const isNoise = (v: Val | undefined) => ['noise', 'shifted_noise', 'old_blended_noise'].includes(kindOf(v));
/** A noise times a number is one card: the number is how strong the noise is. */
function scaled(v: Val): { noise: string; factor: string; value: number } | undefined {
  if (kindOf(v) !== 'mul' || !isObj(v)) return undefined;
  const [a, b] = slots(v, form());
  for (const [x, y] of [[a, b], [b, a]]) if (isNoise(x.value) && typeof y.value === 'number') return { noise: String(x.path[0]), factor: String(y.path[0]), value: y.value };
  return undefined;
}

function eye(path: Path): HTMLElement {
  const now = () => key(target) === key(path), b = button('icon eye', tr('density.show'), () => { target = now() ? [] : path; markEyes(); view(); }, icon('eye'));
  b.setAttribute('aria-pressed', String(now()));
  b.dataset.eye = key(path);
  return b;
}
function markEyes() { for (const b of document.querySelectorAll<HTMLElement>('[data-eye]')) b.setAttribute('aria-pressed', String(b.dataset.eye === key(target))); }

/** `optional`: it can be taken away, as the function has something in place of it. `written`: the window that shows what it is made of as formulas. */
function card(path: Path, v: Val, optional = false, written?: Win): HTMLElement {
  const kind = kindOf(v), id = key(path), merged = scaled(v), group = groupOf(merged ? 'noise' : kind), shut = folded.has(id), simple = kind === 'constant' || kind === 'ref';
  const title = merged ? 'Noise × Constant' : nameOf(kind) || '?';
  const tools = [
    ...(path.length ? [button('icon danger', optional ? tr('density.remove') : tr('density.clear'), () => { if (key(target).startsWith(id.slice(0, -1))) target = []; put(path, (optional ? undefined : 0) as Val); }, '✕')] : []),
    ...(kind === 'constant' ? [] : [eye(path)]),
  ];
  const kindButton = h('button', { type: 'button', class: `kind g-${group}`, title: tr('density.changeKind'), 'aria-haspopup': 'dialog' }, title);
  kindButton.onclick = () => picker(kindButton, path, v);
  if (simple) {
    const valueAt = kind === 'constant' && isObj(v) ? [...path, keyFor('constant', 'value', form())] : path;
    return h('div', { class: 'part simple', 'data-field': id }, kindButton, kind === 'constant' ? numberField('', valueAt, isObj(v) ? read(v, 'value', form()) : v) : idField('functions', path, v as string), ...(kind === 'ref' && !(stage && key(stage.path) === id) ? [((own) => (own === undefined ? undefined : importButton(path, full(v as string), own)))(ofGame(v))] : []), ...tools);
  }
  const fold = button('icon fold', shut ? tr('density.unfold') : tr('density.fold'), () => { if (shut) folded.delete(id); else folded.add(id); redraw(); }, shut ? '▸' : '▾');
  const inside = isObj(v) ? (merged ? mergedFields(path, v, merged) : [...fields(path, v, kind), ...parts(path, v, kind, written)]) : [], body = !shut && inside.length ? h('div', { class: 'part-body' }, ...inside) : undefined;
  return h('div', { class: `part${shut ? ' shut' : ''}`, 'data-field': id }, h('div', { class: 'part-head' }, inside.length ? fold : undefined, kindButton, h('span', { class: 'grow hint' }, shut && inside.length ? summary(v) : ''), ...tools), body);
}
function mergedFields(path: Path, v: Obj, m: { noise: string; factor: string; value: number }): HTMLElement[] {
  const inner = v[m.noise] as Obj, at = [...path, m.noise], kind = kindOf(inner), own = fields(at, inner, kind);
  return [own[0], slider(tr('density.multiplier'), m.value, [0, 2, 0.01], [...path, m.factor], (x) => put([...path, m.factor], x, false, 'factor ' + key(path))), ...own.slice(1), ...parts(at, inner, kind)];
}
const summary = (v: Val) => { const text = print(v, form(), label).text; return text.length > 60 ? text.slice(0, 60) + '…' : text; };

/** The functions a function is made of, each below its name. */
function parts(path: Path, v: Obj, kind: string, written?: Win): HTMLElement[] {
  const list = kind === 'spline' ? slots(v, form()).slice(0, 1) : slots(v, form()), out: HTMLElement[] = [], limits = kind === 'interval_select' && Array.isArray(v.thresholds) ? v.thresholds : [];
  for (const s of list) {
    const own = [...path, ...s.path], i = s.path[0] === 'functions' ? s.path[1] as number : -1;
    if (s.value === undefined && s.optional) {
      const chip = h('button', { type: 'button', class: 'chip', onclick: () => put(own, s.name === 'multiple' ? 1 : 0) }, '+ ' + named('density.slot.', s.name));
      if (out.at(-1)?.className === 'chips') out.at(-1)!.append(chip); else out.push(h('div', { class: 'chips' }, chip));
      continue;
    }
    if (i > 0) out.push(h('div', { class: 'threshold' }, numberField(tr('density.threshold'), [...path, 'thresholds', i - 1], limits[i - 1])));
    const name = i < 0 ? named('density.slot.', s.name) : i === 0 ? tr('density.below') : i === list.length - 2 ? tr('density.above') : tr('density.between');
    out.push(h('div', { class: 'slot-name' }, h('span', { class: 'grow' }, name), i >= 0 && list.length > 3 ? button('icon danger', tr('density.removeInterval'), () => put(path, { ...(at(path) as Obj), thresholds: limits.filter((_, k) => k !== Math.max(0, i - 1)), functions: (v.functions as Val[]).filter((_, k) => k !== i) }), '✕') : undefined,
      ...(written ? [s.optional ? button('icon danger', tr('density.remove'), () => { if (key(target).startsWith(key(own).slice(0, -1))) target = []; put(own, undefined as unknown as Val); }, '✕') : undefined, eye(own)] : [])), ...(written ? lineAt(written, own, name) : [card(own, s.value ?? 0, s.optional)]));
  }
  if (kind === 'interval_select') out.push(h('button', { type: 'button', class: 'secondary', onclick: () => put(path, { ...(at(path) as Obj), thresholds: [...limits, (num(limits.at(-1)) ?? 0) + 0.5], functions: [...(Array.isArray(v.functions) ? v.functions : []), 0] }) }, '+ ' + tr('density.addInterval')));
  return out;
}

/** Another kind for a function, or one around it; or one to insert, of all groups or of one. */
function picker(anchor: HTMLElement, path: Path, v: Val, insert?: (made: Val) => void, only?: Group, line = main) {
  document.querySelector('.kind-picker')?.remove();
  let around = false;
  const search = h('input', { type: 'text', placeholder: tr('density.search'), 'aria-label': tr('density.search'), spellcheck: false }), list = h('div', { class: 'kind-list' });
  const box = h('div', { class: 'kind-picker', role: 'dialog' });
  const close = () => { box.remove(); document.removeEventListener('pointerdown', outside, true); };
  const outside = (e: Event) => { if (box.contains(e.target as Node)) return; close(); if (insert) line.leave(); };
  const choose = (kind: string) => {
    close();
    const made = kind === 'ref' ? 'minecraft:zero' : make(kind, form());
    if (insert) { insert(made); return; }
    target = [];
    // The function stays within the new one, where it has room for it.
    put(path, kind === 'ref' ? made : around ? make(kind, form(), [v]) : kind === 'constant' ? 0 : change(v, kind, form()));
  };
  const fill = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean), groups = (Object.entries(GROUPS) as [Group, string[]][]).filter(([g]) => !only || g === only);
    list.replaceChildren(...groups.flatMap(([g, kinds]) => {
      const found = [...(g === 'noise' && !around ? ['ref'] : []), ...kinds].filter((k) => (k === 'ref' || has(k)) && (!around || (slots(make(k, form()), form()).length > 0)) && words.every((w) => `${k} ${nameOf(k)} ${named('density.about.', k, '')}`.toLowerCase().includes(w)));
      return found.length ? [...(only ? [] : [h('h3', {}, named('density.group.', g))]), ...found.map((k) => h('button', { type: 'button', class: 'kind-option', 'data-kind': k, onclick: () => choose(k) }, h('span', { class: 'g-' + groupOf(k) }, nameOf(k)), h('small', {}, named('density.about.', k, ''))))] : [];
    }));
    list.querySelector('.kind-option')?.classList.add('active');
  };
  const move = (d: number) => { const o = [...list.querySelectorAll('.kind-option')], i = o.findIndex((x) => x.classList.contains('active')); o[i]?.classList.remove('active'); const n = o[(i + d + o.length) % o.length]; n?.classList.add('active'); n?.scrollIntoView({ block: 'nearest' }); };
  search.oninput = fill;
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); if (insert) line.text.el.focus(); else anchor.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
    if ((e.key === 'Enter' || e.key === 'Tab') && e.target === search) { e.preventDefault(); list.querySelector<HTMLElement>('.kind-option.active')?.click(); }
  };
  const inner = slots(v, form()).filter((s) => s.value !== undefined && typeof s.value !== 'number'), how = h('div', { class: 'noise-modes' });
  const tabs = () => how.replaceChildren(...[false, true].map((x) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(x === around), onclick: () => { around = x; tabs(); fill(); search.focus(); } }, x ? tr('density.wrap') : tr('density.change'))));
  if (!insert) {
    tabs();
    box.append(how);
    if (inner.length) box.append(h('div', { class: 'only' }, h('span', { class: 'hint' }, tr('density.only')), ...inner.slice(0, 4).map((s) => h('button', { type: 'button', class: 'secondary small', onclick: () => { close(); target = []; put(path, clone(s.value!)); } }, label(s.value)))));
  }
  box.append(h('div', { class: 'field-of' }, search), list);
  fill();
  document.body.append(box);
  const r = anchor.getBoundingClientRect(), high = Math.min(460, innerHeight - 20);
  if (only) box.style.maxHeight = `${high}px`; else box.style.height = `${high}px`;
  const tall = box.offsetHeight;
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
  // A short list does not cover the buttons it is of.
  box.style.top = `${Math.max(8, only && r.bottom + tall + 12 > innerHeight ? r.top - tall - 4 : Math.min(r.bottom + 4, innerHeight - tall - 8))}px`;
  document.addEventListener('pointerdown', outside, true);
  search.focus();
}

// ---- the formula --------------------------------------------------------------------------------------------

/** A formula that is written: the whole function, or a part of the block that is edited. */
interface Line {
  path: Path;
  text: FormulaField;
  wrong: HTMLElement;
  /** Shows what the file has, but not over what is being typed. */
  show(): void;
  /** What was typed is done. */
  leave(): void;
  /** The block it is in, if it is not the whole function. */
  win?: Win;
  /** For another function. */
  start(path: Path, win: Win): void;
  /** Writes at the cursor; a value beside another one is added to it. */
  insert(what: string, value?: boolean): void;
  insertBlock(v: Val): void;
}
/** The block of a tab that has only that, as its fields and formulas. */
interface Win {
  path: Path;
  box: HTMLElement;
  /** Its formulas, by where their functions are in the block, and the one that was written in last. */
  lines: Map<string, Line>;
  writing?: Line;
  /** The curve that is open in it, and the file as it was when the window was opened. */
  curve?: Path;
  before?: Obj;
  /** Draws it anew: the fields of the block, or the curve of a spline with a picture that follows it. */
  draw(): void;
  refresh(): void;
}
/** A capsule that is open in a tab of its own: where it is, what it is called, and the formula it is in. `was`: what the tab was told last. */
interface Tab { id: string; path: Path; name: string; line?: Line; was: string; /** What it was told to be by the tab itself, which need not hear that again. */ heard?: string }
let stage: Win | undefined;
const tabs: Tab[] = [];
/** Where what is edited is in the draft: what is no object is in one. */
const base = (): Path => ('$' in shell.draft ? slots(shell.draft, form())[0].path : []);

const told: Record<FormulaError['code'], (e: FormulaError) => string> = {
  end: () => tr('density.error.end'), unexpected: (e) => tr('density.error.unexpected', e.what), block: (e) => tr('density.error.block', e.what), function: (e) => tr('density.error.function', e.what),
  values: (e) => tr('density.error.values', ...e.what.split(' ')), missing: (e) => tr('density.error.missing', shell.version, nameOf(e.what)),
};
function lineOf(): Line {
  const wrong = h('p', { class: 'formula-error', role: 'alert' });
  /** What is in brackets in the formula as it stands there; and what the function was when it was last read or shown. */
  let bound = new Map<string, Val>(), typing = false, was = '';
  /** The blocks of the formula, in the order they are written. */
  let capsules: { name: string; path: Path }[] = [];
  /** The same as they were written when the formula could be read last. */
  let order: string[] = [];
  const written = () => [...text.value.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim());
  const collect = (from: Val): typeof capsules => {
    const found: typeof capsules = [], names = [...print(from, form(), label).blocks], go = (path: Path, v: Val) => {
      const root = cbrtOf(v);
      if (root) { go([...path, ...root.paths[0]], root.value); return; }
      if (!isBlock(kindOf(v))) { for (const s of slots(v, form())) if (s.value !== undefined) go([...path, ...s.path], s.value); return; }
      found.push({ path, name: typeof v === 'string' ? full(v) : names.find(([, x]) => x === v)?.[0] ?? '' });
    };
    go(line.path, from);
    return found;
  };
  /** The tabs of its blocks go with them to where they are now; that of one that was deleted is closed. */
  function follow(to: typeof capsules) {
    const now = written(), moves: [Path, Path][] = [];
    for (const w of [...tabs]) {
      if (w.line !== line) continue;
      const i = capsules.findIndex((c) => key(c.path) === key(w.path)), nth = order.slice(0, Math.max(0, i)).filter((x) => x === order[i]).length;
      const next = i < 0 ? undefined : to[now.flatMap((x, k) => (x === order[i] ? [k] : []))[nth]];
      if (!next) closeTab(w); else if (key(next.path) !== key(w.path)) moves.push([w.path, next.path]);
    }
    for (const w of tabs) { const m = moves.find(([a]) => key(w.path.slice(0, a.length)) === key(a)); if (m) w.path = [...m[1], ...w.path.slice(m[0].length)]; }
    capsules = to;
    order = now;
  }
  const text = formulaField((name) => {
    const ref = !bound.has(name), id = full(name);
    return { text: ref ? short(name) : name, title: (ref ? id + '\n' : '') + tr('density.openBlock'), bad: ref && !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id) };
  }, {
    input: () => read(),
    open(name, index) {
      // What was typed is taken first. While it cannot be read, the block is that of the last formula that could.
      text.el.blur();
      const path = invalid() ? capsules.find((c) => c.name === (bound.has(name) ? name : full(name)))?.path : capsules[index]?.path, pill = text.el.querySelectorAll<HTMLElement>('.atom')[index];
      if (path && pill) openTab(path, name, line);
    },
  });
  const invalid = () => text.el.classList.contains('invalid'), value = () => at(line.path) ?? 0;
  function read() {
    const got = parse(text.value, form(), bound, has);
    text.el.classList.toggle('invalid', 'error' in got);
    wrong.textContent = 'error' in got ? told[got.error.code](got.error) : '';
    if ('error' in got) return;
    typing = true;
    follow(collect(got.node));
    put(line.path, got.node, false, 'formula' + (line.path.length ? key(line.path) : ''));
    was = JSON.stringify(value());
  }
  const line: Line = {
    path: [], text, wrong,
    show() {
      const open = tabs.filter((w) => w.line === line), now = value();
      // What cannot be read stays while one of its blocks is edited: the block in it is the edited one then.
      if (open.length && invalid()) {
        for (const w of open) { const v = at(w.path); if (bound.has(w.name) && v !== undefined) bound.set(w.name, v); }
      } else if (line !== main && invalid() && was === JSON.stringify(now)) {
        // Something beside it was changed.
      } else if (document.activeElement !== text.el || !typing) {
        const p = print(now, form(), label);
        bound = p.blocks;
        text.value = p.text;
        text.el.classList.remove('invalid');
        wrong.textContent = '';
        for (const w of open) w.name = collect(now).find((c) => key(c.path) === key(w.path))?.name ?? w.name;
      }
      was = JSON.stringify(now);
      capsules = collect(now);
      if (invalid()) return;
      order = written();
      const pills = text.el.querySelectorAll('.atom');
      capsules.forEach((c, i) => pills[i]?.classList.toggle('editing', open.some((w) => key(w.path) === key(c.path))));
    },
    leave() { typing = false; if (!invalid()) line.show(); },
    start(path, win) { line.path = path; line.win = win; typing = false; was = ''; bound = new Map(); text.el.classList.remove('invalid'); wrong.textContent = ''; line.show(); },
    insert(what, value = true) {
      const [from, to] = text.selection(), before = text.value.slice(0, from), after = text.value.slice(to), whole = from !== to;
      const lead = value && !whole && /[\w\])]\s*$/.test(before) ? ' + ' : '', tail = value && !whole && /^\s*[\w[(]/.test(after) ? ' + ' : '';
      // What was selected goes into a function that is put around it.
      const empty = what === '||' || what.endsWith('()');
      if (empty) what = what.slice(0, -1) + text.value.slice(from, to) + what.at(-1);
      text.insert(lead + what + tail, tail.length + (empty && !whole ? 1 : 0));
    },
    insertBlock(v) {
      if (typeof v === 'string') { line.insert(`[${v}]`); return; }
      const p = print(v, form(), label);
      let made = p.text;
      for (const [name, b] of p.blocks) { let k = name; for (let i = 2; bound.has(k); i++) k = `${name} ${i}`; bound.set(k, b); made = made.replace(`[${name}]`, `[${k}]`); }
      line.insert(made);
    },
  };
  text.el.setAttribute('aria-label', 'formula');
  text.el.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); text.el.blur(); } };
  // While a function to insert is chosen, the formula stays as it was typed.
  text.el.onblur = () => { if (!document.querySelector('.kind-picker')) line.leave(); };
  text.el.addEventListener('focus', () => { if (line.win) line.win.writing = line; });
  return line;
}
const main: Line = lineOf(), text = main.text;
/** Formulas to use again. */
const spare: Line[] = [];
/** The formula of a part of the block. */
function lineAt(w: Win, path: Path, name: string): HTMLElement[] {
  const k = key(path.slice(w.path.length));
  let line = w.lines.get(k);
  if (!line) { line = spare.pop() ?? lineOf(); w.lines.set(k, line); line.start(path, w); } else line.show();
  line.text.el.setAttribute('aria-label', name);
  return [line.text.el, line.wrong];
}
const allLines = () => [main, ...(stage ? stage.lines.values() : [])].filter((line) => at(line.path) !== undefined);
function showLines() { for (const line of allLines()) line.show(); }

/** Of a tab with one block: this is edited with its fields; among the blocks only a curve is, as the others are cards there. */
const staged = () => { const v = at(base()); return !!shell.within && v !== undefined && (side === 'formula' ? isBlock(kindOf(v)) : kindOf(v) === 'spline'); };
function makeStage(): Win {
  const bar = h('div', { class: 'stage-bar' }), body = h('div', { class: 'capsule-body' }), box = h('div', { class: 'capsule-stage' }, bar, body);
  const w: Win = { path: base(), box, lines: new Map(), before: clone(shell.draft), draw, refresh() { if (w.curve) editor.refresh(); } };
  const editor = curveEditor({
    key: () => (w.curve ? key(w.curve) : ''),
    get: () => (w.curve ? at(w.curve) : undefined),
    put: (path, value, redraw, hold) => { if (w.curve) put([...w.curve, ...path], value, redraw, hold && hold + key(w.curve)); },
    enter: (path) => { w.curve = [...w.curve!, ...path]; draw(); },
    inputs: () => (w.curve ? inputsOf([...w.curve, 'coordinate']) : new Float64Array()),
    compared(on) { if (on !== undefined) { compare = on; keep('compare', on ? 'on' : 'off'); view(); } return compare; },
    rebase() { w.before = clone(shell.draft); view(); },
    keep,
  });
  box.addEventListener('focusout', drawLate);
  function draw() {
    const { path } = w, v = at(path);
    if (v === undefined) return;
    const written = side === 'formula' ? w : undefined, line = [...w.lines.values()].find((l) => l.text.el === document.activeElement), cursor = line?.text.selection();
    const active = document.activeElement as HTMLElement | null, focus = active && box.contains(active) ? active.dataset.path : undefined, c = card(path, v, false, written);
    const spline = kindOf(v) === 'spline' && isObj(v) && isObj(v.spline);
    if (spline) {
      if (!w.curve || !isObj(at(w.curve))) w.curve = [...path, 'spline'];
      c.querySelector('.part-body')?.replaceChildren(...curveParts(w, written), editor.el);
    } else w.curve = undefined;
    const formulas = [...w.lines.values()].filter((l) => c.contains(l.text.el));
    if (formulas.length) {
      if (!w.writing || !formulas.includes(w.writing)) w.writing = formulas[0];
      // For the one of them that was written in last.
      if (spline) c.querySelector('.curve-top')!.after(blocksPad(() => w.writing!)); else c.querySelector('.part-body')!.append(...pads(() => w.writing!));
    }
    // Its name and its eye are above it.
    bar.replaceChildren(c.querySelector('.kind')!, h('span', { class: 'grow' }), c.querySelector(':scope > .eye, :scope > .part-head > .eye')!);
    c.querySelector(':scope > .part-head')?.remove();
    c.querySelector(':scope > .danger')?.remove();
    body.replaceChildren(c);
    const game = gameRow(path, v);
    if (game) c.after(game);
    w.refresh();
    const again = focus && box.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"]`);
    if (again) refocus(again);
    if (line && cursor && box.contains(line.text.el)) { line.text.el.focus({ preventScroll: true }); line.text.select(...cursor); }
  }
  return w;
}
/** Its formulas are used again. */
function closeStage() {
  if (!stage) return;
  for (const t of tabs) if (t.line?.win === stage) t.line = undefined;
  spare.push(...stage.lines.values());
  stage = undefined;
}
const within = (el: Element | null) => left.contains(el);
/** What was found in other files is drawn when nothing is edited any more. */
const drawLate = () => setTimeout(() => { if (late && !within(document.activeElement)) { late = false; redraw(); } });

// ---- the tabs of capsules -----------------------------------------------------------------------------------

/** What a tab is called: as the capsule in its formula, which has a number where there are several. */
const tabName = (t: Tab) => { const v = at(t.path); return t.name && typeof v !== 'string' ? t.name : label(v); };
const saidOf = (t: Tab) => JSON.stringify([t.path, tabName(t), at(t.path)]);
function openTab(path: Path, name = '', line?: Line) {
  const there = tabs.find((t) => key(t.path) === key(path)), json = at(path);
  if (there) { shell.send({ type: 'showPart', id: there.id }); return; }
  if (json === undefined) return;
  const t: Tab = { id: Math.random().toString(36).slice(2), path, name, line, was: '' };
  tabs.push(t);
  t.was = saidOf(t);
  shell.send({ type: 'openPart', id: t.id, path: path.slice(base().length), name: tabName(t), json });
  showLines();
}
function closeTab(t: Tab) {
  tabs.splice(tabs.indexOf(t), 1);
  shell.send({ type: 'partGone', id: t.id });
}
/** The tabs have what is changed here, and those of what is gone are closed. */
function tellTabs() {
  noiseParts.tell();
  for (const t of [...tabs]) {
    if (at(t.path) === undefined) { closeTab(t); continue; }
    const now = saidOf(t);
    if (now === t.was) continue;
    t.was = now;
    shell.send({ type: 'partIs', id: t.id, path: t.path.slice(base().length), name: tabName(t), ...(t.heard === JSON.stringify(at(t.path)) ? { same: true } : { json: at(t.path) }) });
    t.heard = undefined;
  }
}
/** What can be written, for a formula. */
function pads(line: () => Line): HTMLElement[] {
  const pad = (what: string, value: boolean, shown = what) => h('button', { type: 'button', class: 'secondary', onmousedown: (e: Event) => e.preventDefault(), onclick: () => line().insert(what, value) }, shown);
  return [
    h('div', { class: 'pad' }, ...[' + ', ' - ', ' * ', ' / ', '^'].map((x) => pad(x, false, x.trim().replace('*', '×').replace('/', '÷').replace('-', '−'))), pad('(', false), pad(')', false), pad(', ', false, ','),
      ...CALLS.filter((k) => (k === 'cbrt' ? has('pow') && has('sign') : has(k))).map((k) => pad(k === 'clamp' ? 'clamp(0, -1, 1)' : k === 'lerp' ? 'lerp(0.5, 0, 1)' : k === 'min' || k === 'max' ? `${k}(0, 0)` : k === 'abs' ? '||' : `${k}()`, true, k === 'abs' ? '|a|' : k))),
    blocksPad(line)];
}
function blocksPad(line: () => Line): HTMLElement {
  /** Opens the list of a group, or of all; what is chosen goes to where the cursor was. */
  const add = (shown: string, title: string, group?: Group) => {
    const b = button(`secondary add-block${group ? ' g-' + group : ''}`, title, () => {
      const to = line(), place = to.text.selection(), kinds = group ? GROUPS[group].filter(has) : [], put = (made: Val) => { to.text.el.focus(); to.text.select(...place); to.insertBlock(made); };
      if (group !== 'noise' && kinds.length === 1) put(make(kinds[0], form())); else picker(b, [], 0, put, group, to);
    }, '+ ' + shown);
    b.onmousedown = (e) => e.preventDefault();
    return b;
  };
  return h('div', { class: 'pad' }, ...(['noise', 'place', 'curve', 'choice'] as const).map((g) => add(named('density.group.', g), '', g)), add('…', tr('density.moreBlocks')));
}
const formula = (): HTMLElement[] => [text.el, main.wrong, ...pads(() => main)];

// ---- drawing ------------------------------------------------------------------------------------------------

function draw(now: Shell, body: HTMLElement) {
  shell = now;
  const scroll = left.scrollTop, active = document.activeElement as HTMLElement | null, focus = active && left.contains(active) ? active.dataset.path : undefined, writing = active === text.el ? text.selection()[0] : undefined;
  if (target.length && at(target) === undefined) target = [];
  presetBox.show();
  const other = formOf(shell.draft), wanted = form(), fresh = !left.childElementCount;
  if (!staged()) closeStage(); else if (!stage || key(stage.path) !== key(base())) { closeStage(); stage = makeStage(); }
  const tab = (x: typeof side, name: string) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(side === x), onclick: () => { side = x; keep('side', x); redraw(); } }, name);
  const parts: HTMLElement[] = [
    ...(other && other !== wanted ? [h('div', { class: 'convert' }, h('p', {}, wanted === 'new' ? tr('density.oldForm', shell.version) : tr('density.newForm', shell.version)), wanted === 'new' ? h('button', { type: 'button', class: 'primary', onclick: () => shell.change(boxed(renew(shell.draft, has('upscale')), 'new')) }, tr('noise.convert')) : undefined)] : []),
    h('div', { class: 'noise-modes parts-tabs', role: 'tablist' }, tab('formula', tr('density.formula')), tab('blocks', tr('density.blocks'))),
    ...(stage ? [] : side === 'blocks' ? [card(base(), at(base())!)] : formula())];
  // It stays where it is, so that what is written in keeps the focus.
  if (stage && stage.box.parentElement === left) { for (const x of [...left.children]) if (x !== stage.box) x.remove(); left.prepend(...parts); } else left.replaceChildren(...parts, ...(stage ? [stage.box] : []));
  stage?.draw();
  if (side === 'formula') for (const line of allLines()) line === main || line.text.el.isConnected ? line.leave() : line.show();
  if (!right.childElementCount) buildView();
  body.className = `noise density${side === 'formula' ? ' formula-side' : ''}`;
  if (left.parentElement !== body) body.replaceChildren(presetBox.el, left, between, right);
  (left.previousElementSibling as HTMLElement).hidden = !!shell.within;
  body.classList.toggle('alone', !!shell.within);
  share();
  left.scrollTop = scroll;
  if (focus && !stage) left.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  if (writing !== undefined && side === 'formula') { text.el.focus({ preventScroll: true }); text.select(Math.min(writing, text.value.length)); }
  // The list of IDs stays closed until it is asked for.
  const first = fresh && stage?.box.querySelector<HTMLElement>('.part-body input, .part.simple input, .part-body select, .part-body .formula');
  if (first) refocus(first);
  tellTabs();
  ask();
  view();
}
/** Between the parts and the picture: dragged, it gives one of them more room. Each of the two tabs has its own share. */
const between: HTMLElement = divider((part) => share(part));
const shares = { blocks: Number(keep('share.blocks')), formula: Number(keep('share.formula')) };
function share(part?: number | null) {
  if (part !== undefined) { shares[side] = part === null ? 0 : Math.max(0.1, Math.min(0.9, part)); keep('share.' + side, String(shares[side])); }
  const now = shares[side] || (side === 'formula' ? 0.7 : 0), body = left.parentElement!;
  body.style.setProperty('--left', now ? `${(now * 100).toFixed(2)}%` : '440px');
  between.title = tr('world.divider');
  if (part !== undefined) soon();
}
/** The fields show what the file has now, but for the one that is typed into. */
function sync() {
  for (const f of document.querySelectorAll<HTMLInputElement>('#body input[data-path]')) {
    if (f === document.activeElement) continue;
    const v = num(at(JSON.parse(f.dataset.path!)));
    if (v !== undefined && f.type === 'text') f.value = number(v);
  }
  for (const c of document.querySelectorAll<HTMLElement>('[data-curve]')) { const v = at(JSON.parse(c.dataset.curve!)); if (isObj(v)) c.querySelector('svg.curve-small')?.replaceWith(thumbnail(v.spline)); }
}

// ---- the picture --------------------------------------------------------------------------------------------

const canvas = h('canvas', { class: 'noise-canvas', tabIndex: 0 }), box = h('div', { class: 'octave-box' }), modes = h('div', { class: 'noise-modes', role: 'tablist' });
const which = h('select', { id: 'target' }), legend = h('div', { class: 'legend' }), spot = h('span', { class: 'hint' }), tools = h('div', { class: 'noise-tools' }), trouble = h('p', { class: 'hint warn' });
/** Whether the world is shown too as it was when the window of a curve was opened. */
let compare = keep('compare') === 'on';
const before = () => (stage?.curve ? stage.before : undefined);
const comparing = () => compare && !!before() && (mode === 'solid' || mode === 'density') && (target.length ? get(before()!, target) : before()) !== undefined;
const canvasBefore = h('canvas', { class: 'noise-canvas cut before' }), saidBefore = h('span', { class: 'when' }), saidAfter = h('span', { class: 'when after' });
/** What functions are at places all over the world, until something of them changes. */
const inputs = new Map<string, Float64Array>();
function inputsOf(path: Path): Float64Array {
  const id = JSON.stringify([at(path) ?? 0, seed]), known = inputs.get(id);
  if (known) return known;
  const f = ready(path, 8), out: number[] = [], random = dice(), until = performance.now() + 80;
  while (out.length < 8000 && (out.length % 50 || performance.now() < until)) { const v = f.at(Math.floor(random() * 400000 - 200000), Math.floor(random() * 384 - 64), Math.floor(random() * 400000 - 200000)); out.push(Number.isFinite(v) ? v : 0); }
  if (inputs.size > 30) inputs.clear();
  const sorted = Float64Array.from(out).sort();
  inputs.set(id, sorted);
  return sorted;
}
/** The same places every time. */
function dice(): () => number { let r = 12345; return () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648; }
const spaceCanvas = h('canvas', { class: 'noise-canvas space', tabIndex: 0 });
const stage3d = stageOf({
  canvas: spaceCanvas, turn, place: cut, scene, id: () => JSON.stringify([at(target), seed, revision, shell.version]), at: () => ready(target, 8).at, spec: (look) => specNow(look), sky: () => SKIES.day,
  // As high and low as the world of the game is.
  reach: () => ({ low: -64, high: 320, ground: 64 }),
  told: () => { stage3d.draw(); telling ??= setTimeout(() => { telling = undefined; showLegend(1, 0); }, 100); },
});
let telling: ReturnType<typeof setTimeout> | undefined;
/** What the world is made from, for those who make its chunks. */
function specNow(look?: Look): WorldSpec {
  const own = <T,>(all: Presets, mine: Map<string, Val | null>) => Object.fromEntries([...presetNames(all, shell.version).map((n) => ['minecraft:' + n, preset(all, n, shell.version)]), ...[...mine].filter(([, v]) => v !== null)]) as Record<string, T>;
  return { look, form: form(), version: shell.version, seed, functions: { ...own<Val>(functions, files.functions), ...(shell.within ? {} : { [shell.id]: shell.draft }) }, noises: own<Obj>(noises, files.noises), density: { json: at(target) ?? 0, low: -64, high: 320 } };
}
let waiting = false;

function buildView() {
  shell.send({ type: 'settings' });
  // Other files may have been changed while the window was away.
  window.addEventListener('focus', () => { shell.send({ type: 'settings' }); asked = new Set(); ask(); });
  left.addEventListener('focusout', drawLate);
  right.append(h('div', { class: 'view-head' }, modes, h('span', { class: 'grow' }), h('span', { class: 'field-of' }, which)), h('div', { class: 'noise-stage' }, canvasBefore, canvas, spaceCanvas, box, saidBefore, saidAfter), trouble, legend, tools);
  new ResizeObserver(() => soon()).observe(canvas);
  stage3d.active = () => mode === 'space';
  new ResizeObserver(() => stage3d.draw()).observe(spaceCanvas);
  // As in NoisER: dragging turns it as the mouse goes, and with the wheel held down the ground is pulled along.
  // Along the picture, or over the ground in 3D.
  walk(() => mode === 'space', (right, ahead, up, whole) => {
    if (mode === 'space') {
      const far = stage3d.stride();
      stage3d.go(right * far, ahead * far, up * far);
    } else {
      if (!['density', 'solid', 'wave'].includes(mode)) return;
      const to = placeAt(cut, right * cut.size, mode === 'wave' ? 0 : -ahead * cut.size);
      Object.assign(cut, { x: cut.x + whole(to[0] - cut.x, 0), y: cut.y + whole(to[1] - cut.y, 1), z: cut.z + whole(to[2] - cut.z, 2) });
    }
    showTools();
    soon();
  }, () => stage3d.stride());
  let hold: { x: number; y: number; cut: Cut; turn: Turn } | undefined;
  spaceCanvas.onpointerdown = (e) => { if (e.button === 1) return; spaceCanvas.setPointerCapture(e.pointerId); hold = { x: e.clientX, y: e.clientY, cut: { ...cut }, turn: { ...turn } }; };
  spaceCanvas.onpointermove = (e) => {
    if (!hold) return;
    const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    Object.assign(turn, turned(hold.turn, dx, dy, stage3d.lowest(), 1.5));
    stage3d.draw();
  };
  spaceCanvas.onpointerup = spaceCanvas.onpointercancel = () => { hold = undefined; };
  speedWheel(spaceCanvas);
  let from: { x: number; y: number; cut: Cut } | undefined;
  canvas.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, cut: { ...cut } }; };
  canvas.onpointermove = (e) => {
    const r = canvas.getBoundingClientRect();
    if (!from) { point(e.clientX - r.left, e.clientY - r.top); return; }
    const k = scale(), [x, y, z] = placeAt(from.cut, (from.x - e.clientX) / k, mode === 'wave' ? 0 : (from.y - e.clientY) / k);
    Object.assign(cut, { x: Math.round(x), y: Math.round(y), z: Math.round(z) });
    showTools();
    soon();
  };
  canvas.onpointerup = canvas.onpointercancel = () => { from = undefined; };
  canvas.onpointerleave = () => { spot.textContent = ''; };
  const step = stepper();
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const by = step(e);
    if (!by) return;
    const r = canvas.getBoundingClientRect(), k = scale(), [u, v] = [(e.clientX - r.left - LEFT - (r.width - LEFT) / 2) / k, (e.clientY - r.top - (r.height - BELOW) / 2) / k];
    zoom(2 ** by, u, mode === 'wave' ? 0 : v);
  }, { passive: false });
}
/** Pixels of a block. */
const scale = () => (canvas.clientHeight - BELOW) / cut.size;
/** Shows more or less; the place `u`, `v` blocks from the middle stays where it is. */
function zoom(by: number, u = 0, v = 0) {
  if (mode === 'space') { stage3d.wheel(Math.log2(by)); showTools(); stage3d.draw(); soon(); return; }
  const next = Math.max(16, Math.min(65536, cut.size * by)), k = 1 - next / cut.size, [x, y, z] = placeAt(cut, u * k, v * k);
  Object.assign(cut, { x: Math.round(x), y: Math.round(y), z: Math.round(z), size: next });
  showTools();
  soon();
}
function soon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; paint(); });
}

const made = new Map<string, Compiled & { problems: Problem[] }>();
/** The function at a path, ready to be asked. Several pictures of the same ask the same one. */
function ready(path: Path, step = 1): Compiled & { problems: Problem[] } {
  const id = key(path) + (step >= 4 ? step >= 8 ? 8 : 4 : 1);
  let c = made.get(id);
  if (!c) made.set(id, (c = compile(at(path) ?? 0, { form: form(), version: shell.version, seed, functionOf, noiseOf, step: step >= 8 ? 8 : step >= 4 ? 4 : 1 })));
  return c;
}
/** As a function is called at the picture: a noise with how strong it is. */
function nameAt(path: Path): string {
  const v = at(path) ?? 0, m = scaled(v);
  return m ? `${label(at([...path, m.noise]))} × ${number(m.value)}` : label(v);
}
/** The functions that can be shown on their own, with how deep they are. */
function choices(): { path: Path; name: string }[] {
  const out: { path: Path; name: string }[] = [], go = (path: Path, v: Val, deep: number) => {
    if (kindOf(v) === 'constant' && path.length) return;
    out.push({ path, name: path.length ? '\u2003'.repeat(deep) + nameAt(path) : tr('density.root') });
    for (const s of kindOf(v) === 'spline' ? slots(v, form()).slice(0, 1) : slots(v, form())) if (s.value !== undefined) go([...path, ...s.path], s.value, deep + 1);
  };
  go([], shell.draft, 0);
  return out;
}

function view() {
  counting.stop();
  made.clear();
  const names: Partial<Record<Mode, string>> = { density: tr('density.view.density'), solid: tr('density.view.solid'), space: tr('density.view.space'), wave: tr('noise.view.wave'), spread: tr('noise.view.spread'), steps: tr('density.view.steps') };
  modes.replaceChildren(...(Object.keys(names) as Mode[]).map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(m === mode), 'data-mode': m, onclick: () => { mode = m; keep('mode', m); view(); } }, names[m]!)));
  const list = choices();
  // One within a noise and its factor has no entry of its own: it is that one.
  which.replaceChildren(...list.map((c) => h('option', { value: key(c.path) }, c.name)));
  which.value = key(target);
  which.setAttribute('aria-label', tr('density.shown'));
  which.onchange = () => { target = JSON.parse(which.value); view(); };
  markEyes();
  const flat = mode === 'spread' || mode === 'steps', two = comparing();
  canvas.parentElement!.classList.toggle('compare', two);
  canvasBefore.hidden = saidBefore.hidden = saidAfter.hidden = !two;
  saidBefore.textContent = tr('density.before');
  saidAfter.textContent = tr('density.after');
  canvas.hidden = flat || mode === 'space';
  spaceCanvas.hidden = mode !== 'space';
  spaceCanvas.setAttribute('aria-label', tr('density.view.space'));
  canvas.className = 'noise-canvas cut';
  canvas.setAttribute('aria-label', names[mode] ?? '');
  box.hidden = !flat;
  legend.hidden = mode === 'spread';
  showTools();
  paint();
}
/** The way to the open curve, and what it goes along. */
function curveParts(w: Win, written?: Win): HTMLElement[] {
  const curve = w.curve!;
  // From the curve of the function to the one that is open, with the points between them.
  const crumbs: Path[] = [curve];
  while (crumbs[0].at(-1) === 'value' && crumbs[0].at(-3) === 'points') crumbs.unshift(crumbs[0].slice(0, -3));
  const v = at(curve) as Obj;
  return [h('div', { class: 'curve-top' },
    h('div', { class: 'crumbs' }, ...crumbs.flatMap((c, i) => [i ? '›' : undefined, h('button', { type: 'button', class: i === crumbs.length - 1 ? 'here' : 'link', onclick: () => { w.curve = c; w.draw(); } }, i ? tr('density.point', (c.at(-2) as number) + 1) : tr('density.curve'))])),
    h('div', { class: 'coordinate' }, h('span', {}, tr('density.slot.coordinate')), ...(written ? lineAt(written, [...curve, 'coordinate'], tr('density.slot.coordinate')).flatMap((el, i) => (i ? [eye([...curve, 'coordinate']), el] : [el])) : [card([...curve, 'coordinate'], v.coordinate ?? 0)])))];
}
/** The pictures in 2D, in tiles that are made once. */
const sheets = new Sheets();
const sheet = sheets.sheet(canvas, (t) => { canvas.dataset.step = String(t.step); canvas.dataset.left = String(t.all - t.have); showLegend(t.most, t.solid, comparing() ? t : undefined); }), sheetBefore = sheets.sheet(canvasBefore, () => {});
const rows = new Map<string, Sheet>();
/** How the values are spread all over the world, at the heights that are seen. */
const counting = steady(function* () {
  const f = ready(target, 8), n = 20000, values: number[] = [], random = dice(), { y, plane, size } = cut;
  for (let i = 0; i < n; i++) { if (i % 200 === 199) yield; const v = f.at(Math.floor(random() * 400000 - 200000), Math.floor(y + (random() - 0.5) * (plane === 'xz' ? 0 : Math.min(384, size))), Math.floor(random() * 400000 - 200000)); if (Number.isFinite(v)) values.push(v); }
  return () => box.replaceChildren(values.length ? spread(Float64Array.from(values), { above: true, value: 1e-9 }) : h('p', { class: 'hint' }, '–'));
}, () => {});
function paint() {
  if (!shell) return;
  spot.textContent = '';
  const problems = ready(target).problems, flat = mode === 'density' || mode === 'solid';
  trouble.textContent = problems.map((p) => (p.kind === 'cycle' ? tr('density.cycle', p.id) : p.kind === 'noise' ? tr('density.noNoise', p.id) : p.kind === 'function' ? tr('density.noFunction', p.id) : tr('density.noKind', p.id))).slice(0, 3).join('  ');
  if (!flat) sheet.rest();
  if (!flat || !comparing()) sheetBefore.rest();
  if (mode !== 'steps') for (const s of rows.values()) s.rest();
  if (mode === 'space') { paintSpace(); return; }
  stage3d.chunks.rest();
  if (mode === 'spread') { counting.next(); return; }
  if (flat || mode === 'steps') {
    const old = before();
    sheets.world(JSON.stringify([shell.draft, old, seed, revision, shell.version]), () => ({ ...specNow(), layers: { now: shell.draft, ...(old === undefined || old === null ? {} : { before: old }) } }));
  }
  if (mode === 'steps') { steps(); return; }
  if (flat) {
    const layer = layerOf('now', target), old = comparing() ? layerOf('before', target) : undefined, color = mode === 'solid' ? 'solid' as const : undefined;
    sheet.draw({ cut: { ...cut }, of: 'values', layer, before: mode === 'solid' ? old : undefined, color, axes: true });
    if (old) sheetBefore.draw({ cut: { ...cut }, of: 'values', layer: old, color, axes: true });
    return;
  }
  if (!canvas.clientWidth) return;
  const f = ready(target, Math.max(1, Math.floor(2.5 / Math.max(1e-6, scale())))), wide = canvas.clientWidth / scale();
  drawWave(canvas, cut.plane === 'zy' ? (u, y, x) => f.at(x, y, u) : f.at, cut.plane === 'zy' ? { x: cut.z, y: cut.y, z: cut.x, size: wide } : { x: cut.x, y: cut.y, z: cut.z, size: wide }, { above: true, value: 0 });
  legend.replaceChildren(h('div', { class: 'legend-text' }, h('span', {}, tr('density.alongHeight', cut.y)), spot));
}
function paintSpace() {
  if (!stage3d.possible()) { trouble.textContent = tr('density.no3d'); return; }
  stage3d.world();
  showLegend(1, 0);
}
const css = (c: readonly number[]) => `rgb(${c.map(Math.round).join(',')})`;
function showLegend(most: number, solid: number, change?: { more: number; less: number }) {
  if (mode === 'space') {
    const { have, all } = stage3d.chunks.state(), { most: far, range } = stage3d.look(), cells = tr('density.chunks', have, all), bar = (color: (v: number) => readonly number[]) => h('div', { class: 'legend-bar' }, ...Array.from({ length: 32 }, (_, i) => { const s = h('i'); s.style.background = css(color(i / 31)); return s; })), text = (...x: string[]) => h('div', { class: 'legend-text' }, ...x.map((y) => h('span', {}, y)));
    legend.replaceChildren(...(scene.style === 'height' ? [bar(tint), text(`Y ${range[0]}`, cells, `Y ${range[1]}`)] : scene.style === 'slices' ? [bar((v) => heat(v * 2 - 1)), text(`${-far}`, cells, `${far}`)] : [text(scene.style === 'voxel' ? 'Voxel terrain' : '', cells)]));
    return;
  }
  if (mode === 'solid') {
    const part = (c: number[], share: number) => { const s = h('i'); s.style.cssText = `background:${css(c)};flex:${share}`; s.hidden = !share; return s; };
    legend.replaceChildren(h('div', { class: 'legend-bar parts' }, part(AIR, 1 - solid), part(SOLID, solid)), h('div', { class: 'legend-text' }, h('span', {}, `${tr('density.air')} ${((1 - solid) * 100).toFixed(1)}%`), spot, h('span', {}, `${tr('density.solid')} ${(solid * 100).toFixed(1)}%`)),
      ...(change ? [h('div', { class: 'legend-text changes' }, ...([[MORE, tr('density.more'), change.more], [LESS, tr('density.less'), change.less]] as const).map(([c, name, v]) => { const dot = h('i'); dot.style.background = css(c); return h('span', {}, dot, `${name} ${(v * 100).toFixed(1)}%`); }))] : []));
    return;
  }
  legend.replaceChildren(h('div', { class: 'legend-bar' }, ...Array.from({ length: 32 }, (_, i) => { const s = h('i'); s.style.background = css(shade((i / 31) * 2 - 1)); return s; })), h('div', { class: 'legend-text' }, h('span', {}, `${-most}`), spot, h('span', {}, `${most}`)));
}
/** The functions the shown one is made of, below each other, at the same places. */
function steps() {
  const v = at(target) ?? 0, own = (kindOf(v) === 'spline' ? slots(v, form()).slice(0, 1) : slots(v, form())).filter((s) => s.value !== undefined && kindOf(s.value) !== 'constant');
  const list = [{ path: target, name: tr('density.result'), hint: nameAt(target) }, ...own.map((s) => ({ path: [...target, ...s.path], name: nameAt([...target, ...s.path]), hint: named('density.slot.', s.name.replace(/\.\d+$/, '')) }))];
  if ([...box.children].map((e) => (e as HTMLElement).dataset?.step).join('|') !== list.map((r) => key(r.path)).join('|')) {
    for (const s of rows.values()) sheets.drop(s);
    rows.clear();
    box.replaceChildren(...list.map((r, i) => {
      const c = h('canvas', {});
      rows.set(key(r.path), sheets.sheet(c, (t) => { c.title = `${-t.most} ~ ${t.most}`; if (!i) showLegend(t.most, t.solid); }));
      return h('div', { class: 'step', 'data-step': key(r.path), title: r.path === target ? '' : tr('density.show'), onclick: () => { if (r.path !== target) { target = r.path; view(); } } }, h('div', {}, h('strong', {}, r.name), h('span', { class: 'hint' }, r.hint)), c);
    }));
  }
  for (const r of list) rows.get(key(r.path))!.draw({ cut: { ...cut }, of: 'values', layer: layerOf('now', r.path), axes: false });
}
/** The place and the value under the mouse. */
function point(px: number, py: number) {
  if (mode !== 'density' && mode !== 'solid' && mode !== 'wave') return;
  const wave = mode === 'wave', k = scale(), w = canvas.clientWidth, middle = wave ? w / 2 : LEFT + (w - LEFT) / 2;
  if (!wave && (px < LEFT || py > canvas.clientHeight - BELOW)) { spot.textContent = ''; return; }
  const [x, y, z] = placeAt(cut, (px - middle) / k, wave ? 0 : (py - (canvas.clientHeight - BELOW) / 2) / k).map(Math.floor), v = ready(target).at(x, y, z);
  spot.textContent = `X ${x}  Y ${y}  Z ${z}  ·  ${Number.isFinite(v) ? v.toFixed(4) : String(v)}  ${v > 0 ? tr('density.solid') : tr('density.air')}`;
}
function showTools() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.type !== 'checkbox' && tools.contains(active)) return;
  const coordinate = (k: 'x' | 'y' | 'z') => placeField(k, tr('noise.middle'), Math.round(k === 'y' && mode === 'space' ? stage3d.height() : cut[k]), () => (mode === 'space' ? Math.max(200, stage3d.stride()) : cut.size), (v) => { if (k === 'y' && mode === 'space') stage3d.height_ = v; else cut[k] = v; soon(); });
  const seedField = h('input', { type: 'text', class: 'seed', spellcheck: false, value: seed, oninput: () => { seed = seedField.value; keep('seed', seed); made.clear(); soon(); } });
  const plane = h('select', { 'aria-label': tr('density.plane'), onchange: () => { cut.plane = plane.value as Plane; soon(); } }, h('option', { value: 'xy' }, tr('density.plane.xy')), h('option', { value: 'zy' }, tr('density.plane.zy')), h('option', { value: 'xz' }, tr('density.plane.xz')));
  plane.value = cut.plane;
  const style = h('select', { 'aria-label': tr('density.style'), onchange: () => { scene.style = style.value as Style; keep('style', scene.style); showTools(); soon(); } }, h('option', { value: 'voxel' }, tr('density.style.voxel')), h('option', { value: 'height' }, tr('density.style.height')), h('option', { value: 'surface' }, tr('density.style.surface')), h('option', { value: 'slices' }, tr('density.style.slices')));
  style.value = scene.style;
  const level = h('input', { type: 'text', inputMode: 'decimal', value: String(scene.level), oninput: () => { const v = Number(level.value), ok = !!level.value.trim() && Number.isFinite(v); level.classList.toggle('bad', !ok); if (ok) { scene.level = v; soon(); } } });
  const seamless = h('input', { type: 'checkbox', checked: scene.seamless, onchange: () => { scene.seamless = seamless.checked; keep('seamless', scene.seamless ? 'on' : 'off'); turn.pitch = Math.max(stage3d.lowest(), turn.pitch); showTools(); soon(); } });
  const solid = mode === 'space', size = solid ? scene.size : cut.size;
  tools.replaceChildren(
    ...(solid && stage3d.within() ? [] : [h('span', { class: 'size' }, button('tool', tr('noise.closer'), () => zoom(0.5), '+'), tr('world.blocks', size.toLocaleString('en-US')), button('tool', tr('noise.further'), () => zoom(2), '−'))]),
    h('button', { type: 'button', class: 'secondary', title: tr('density.homeTip'), onclick: () => { Object.assign(cut, { x: 0, y: 64, z: 0, size: 256 }); if (mode === 'space') { scene.size = 128; stage3d.home(); } showTools(); soon(); } }, tr('noise.fit')),
    h('span', { class: 'field-of' }, solid ? style : plane), ...(solid && (scene.style === 'surface' || scene.style === 'slices') ? [h('label', { class: 'field-of', title: tr('density.levelTip') }, tr('density.level'), level)] : []), coordinate('x'), coordinate('y'), coordinate('z'), ...(solid ? [speedField()] : []), ...(solid ? [h('label', { class: 'round-check', title: tr('density.seamlessTip') }, seamless, tr('density.seamless'))] : []), h('label', { class: 'field-of', title: tr('noise.seedTip') }, tr('noise.seed'), seedField));
}

worldPage({
  resource: 'worldgen/density_function',
  start: (now) => start(formFor(now.version)),
  box: (json, now) => boxed(json, formFor(now.version)),
  inner: (v, now) => get(v, slots(v, formFor(now.version))[0].path) as Val | undefined,
  draw,
  reveal(path) { side = 'blocks'; for (let n = 0; n <= path.length; n++) folded.delete(key(path.slice(0, n))); },
  follow(now) {
    shell = now;
    made.clear();
    sync();
    presetBox.show();
    if (side === 'formula') showLines();
    stage?.refresh();
    tellTabs();
    if (mode === 'steps') { if (at(target) === undefined) target = []; }
    if (target.length && at(target) === undefined) { target = []; view(); }
    ask();
    soon();
  },
  receive(m, now) {
    shell = now;
    if (m.type === 'settings') { invert3d(m.inverted3d); paces(m); stage3d.sight = Math.max(2, Math.min(32, Number(m.renderDistance) || 16)); }
    if (m.type === 'stale' && (m.kind === 'functions' || m.kind === 'noises')) { asked.delete((m.kind === 'functions' ? 'f' : 'n') + m.id); askNow(); }
    if (noiseParts.receive(m)) return;
    if (m.type === 'partJson') {
      const t = tabs.find((x) => x.id === m.id);
      if (!t) return;
      if (JSON.stringify(at(t.path)) === JSON.stringify(m.json)) return;
      t.heard = JSON.stringify(m.json);
      put(t.path, m.json as Val, true, 'tab ' + t.id);
      return;
    }
    if (m.type === 'uses') { const uses = Object.entries(m.uses as Record<string, number>).filter(([id, n]) => n !== (everywhere.get(id) ?? -1)); for (const [id, n] of uses) everywhere.set(id, n); if (uses.length) stage?.draw(); return; }
    if (m.type === 'partClosed') { const i = tabs.findIndex((x) => x.id === m.id); if (i >= 0) { tabs.splice(i, 1); showLines(); } return; }
    if (m.type === 'partAdopted') { const from = tabs.find((x) => x.id === m.from); if (from) { const t: Tab = { id: m.id, path: [...from.path, ...m.path], name: '', was: '' }; tabs.push(t); tellTabs(); } return; }
    if (m.type === 'copied') {
      let next: Val = shell.draft;
      for (const path of m.kind === 'noises' ? noisesOf(m.from) : usesOf(m.from).map((x) => x.path)) next = path.length ? set(next, path, m.to) : m.to;
      shell.change(boxed(next, form()));
      return;
    }
    if (m.type !== 'files') return;
    let changed = false;
    for (const kind of ['functions', 'noises'] as const) for (const [id, v] of Object.entries(m[kind] as Record<string, Val | null>)) if (!files[kind].has(id) || JSON.stringify(files[kind].get(id)) !== JSON.stringify(v)) { changed ||= v !== null || !!files[kind].get(id); files[kind].set(id, v); }
    // The buttons to other files come with them.
    if (changed) { revision++; made.clear(); inputs.clear(); if (!within(document.activeElement)) redraw(); else { late = true; ask(); paint(); } }
  },
  // Asked for before the page is drawn first.
  problems(now) {
    shell = now;
    const { draft } = now, out: Issue[] = [], add = (path: Path, message: string) => out.push({ path, severity: 'error', code: 'world', message });
    for (const { path, value } of all(draft, form())) {
      if (!isObj(value)) continue;
      const kind = kindOf(value);
      if (kind === 'interval_select' && Array.isArray(value.functions) && Array.isArray(value.thresholds) && value.functions.length !== value.thresholds.length + 1) add([...path, 'thresholds'], tr('density.countDiffers', value.functions.length, value.thresholds.length));
      if (kind === 'spline') curves(value.spline, [...path, 'spline'], (p) => add(p, tr('density.order')));
    }
    return out;
  },
});
/** Finds the points that are before the one in front of them. */
function curves(v: Val | undefined, path: Path, bad: (p: Path) => void) {
  if (!isObj(v) || !Array.isArray(v.points)) return;
  const points = v.points.filter(isObj);
  points.forEach((p, i) => { if (i && (num(p.location) ?? 0) < (num(points[i - 1].location) ?? 0)) bad([...path, 'points', i, 'location']); curves(p.value, [...path, 'points', i, 'value'], bad); });
}
