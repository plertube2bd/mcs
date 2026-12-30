/** Density functions (worldgen/density_function): their kinds, what is in them, and the two forms of their files. Nothing of the page or VS Code here. */
import { compareVersions, full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Path, type Val } from '../../item/core/value.ts';

/** From 26.3 the values of a function have other names, and there are more kinds. */
export type Form = 'old' | 'new';
export const formFor = (version: string): Form => (compareVersions(version, '26.3') >= 0 ? 'new' : 'old');

export type Group = 'math' | 'noise' | 'place' | 'curve' | 'choice' | 'game';
/** The kinds, by what they are for, in the order they are offered. */
export const GROUPS: Record<Group, string[]> = {
  math: ['constant', 'add', 'sub', 'mul', 'div', 'min', 'max', 'clamp', 'pow', 'square', 'cube', 'sqrt', 'log', 'reciprocal', 'invert', 'negate', 'abs', 'sign', 'floor', 'ceil', 'round', 'truncate', 'lerp', 'squeeze', 'half_negative', 'quarter_negative'],
  noise: ['noise', 'shifted_noise', 'shift', 'shift_a', 'shift_b', 'old_blended_noise', 'weird_scaled_sampler', 'end_islands', 'end_outer_islands'],
  place: ['gradient', 'y_clamped_gradient', 'distance_to_point', 'slice', 'domain_warp', 'find_top_surface'],
  curve: ['spline'],
  choice: ['range_choice', 'interval_select'],
  game: ['cache', 'upscale', 'interpolated', 'flat_cache', 'cache_2d', 'cache_once', 'cache_all_in_cell', 'blend_density', 'blend_alpha', 'blend_offset', 'beardifier'],
};
const TWO = ['add', 'sub', 'mul', 'div', 'min', 'max'], ONE = ['abs', 'square', 'cube', 'sqrt', 'log', 'reciprocal', 'invert', 'negate', 'sign', 'squeeze', 'half_negative', 'quarter_negative', 'cache', 'flat_cache', 'cache_2d', 'cache_once', 'cache_all_in_cell', 'blend_density', 'interpolated'];
const ROUND = ['floor', 'ceil', 'round', 'truncate'];
const INPUTS: Record<string, string[]> = {
  ...Object.fromEntries(TWO.map((t) => [t, ['left', 'right']])), ...Object.fromEntries(ONE.map((t) => [t, ['input']])), ...Object.fromEntries(ROUND.map((t) => [t, ['input', 'multiple?']])),
  clamp: ['input'], pow: ['base', 'exponent'], lerp: ['alpha', 'first', 'second'], noise: ['shift_x?', 'shift_y?', 'shift_z?'], shifted_noise: ['shift_x', 'shift_y', 'shift_z'], weird_scaled_sampler: ['input'],
  slice: ['input'], domain_warp: ['input', 'offset_x?', 'offset_y?', 'offset_z?'], find_top_surface: ['density', 'upper_bound'], range_choice: ['input', 'when_in_range', 'when_out_of_range'], upscale: ['input'],
};
const OLD: Record<string, string> = { input: 'argument', left: 'argument1', right: 'argument2' };

/** What a function is: its kind, or that it is the ID of another file. A number is a constant. */
export const kindOf = (v: Val | undefined): string => (typeof v === 'string' ? 'ref' : isObj(v) && typeof v.type === 'string' ? short(v.type) : num(v) !== undefined ? 'constant' : '');
export const groupOf = (kind: string): Group | 'ref' => (kind === 'ref' ? 'ref' : (Object.keys(GROUPS) as Group[]).find((g) => GROUPS[g].includes(kind)) ?? 'game');
/** Names that say more than the ID does. */
const NAMES: Record<string, string> = { ref: 'Reference', sub: 'Subtract', mul: 'Multiply', div: 'Divide', min: 'Minimum', max: 'Maximum', pow: 'Power', sqrt: 'Square Root', log: 'Logarithm', abs: 'Absolute', ceil: 'Ceiling', cache_2d: 'Cache 2D' };
/** What a kind is called: in English in every language, near to its ID, so that it is found in the files and in what is written about them. */
export const nameOf = (kind: string) => NAMES[kind] ?? kind.split('_').map((w) => w.slice(0, 1).toUpperCase() + w.slice(1)).join(' ');
/** The name a value has in the form of a version. */
export function keyFor(kind: string, key: string, form: Form): string {
  if (form === 'new') return key;
  if (kind === 'constant' && key === 'value') return 'argument';
  if (kind.startsWith('shift') && kind !== 'shifted_noise' && key === 'noise') return 'argument';
  return TWO.includes(kind) || ONE.includes(kind) ? OLD[key] ?? key : key;
}
/** The name it has in this one: that of its own form, if it is there. */
const keyIn = (node: Obj, kind: string, key: string, form: Form) => [keyFor(kind, key, form), keyFor(kind, key, 'new'), keyFor(kind, key, 'old')].find((k) => k in node) ?? keyFor(kind, key, form);
export const read = (node: Obj, key: string, form: Form): Val | undefined => node[keyIn(node, kindOf(node), key, form)];

export interface Slot { /** From the function on. */ path: Path; /** Its name in the new form, with its place in a list. */ name: string; optional: boolean; value: Val | undefined }
/** The functions a function is made of; of splines the coordinates of all curves in it. */
export function slots(node: Val | undefined, form: Form): Slot[] {
  if (!isObj(node)) return [];
  const kind = kindOf(node);
  if (kind === 'spline') return coordinates(node.spline, ['spline']);
  if (kind === 'interval_select') return [{ path: ['input'], name: 'input', optional: false, value: node.input }, ...(Array.isArray(node.functions) ? node.functions : []).map((value, i) => ({ path: ['functions', i], name: `functions.${i}`, optional: false, value }))];
  return (INPUTS[kind] ?? []).map((x) => { const name = x.replace('?', ''), key = keyIn(node, kind, name, form); return { path: [key], name, optional: x !== name, value: node[key] }; });
}
function coordinates(spline: Val | undefined, path: Path): Slot[] {
  if (!isObj(spline)) return [];
  return [{ path: [...path, 'coordinate'], name: 'coordinate', optional: false, value: spline.coordinate }, ...(Array.isArray(spline.points) ? spline.points : []).flatMap((p, i) => (isObj(p) ? coordinates(p.value, [...path, 'points', i, 'value']) : []))];
}
/** All functions in one, itself first, by their paths. */
export function all(node: Val | undefined, form: Form, path: Path = []): { path: Path; value: Val }[] {
  if (node === undefined) return [];
  return [{ path, value: node }, ...slots(node, form).flatMap((s) => all(s.value, form, [...path, ...s.path]))];
}
/** The IDs of other functions and of noises that one names. */
export function refsOf(node: Val | undefined, form: Form): { functions: string[]; noises: string[] } {
  const functions = new Set<string>(), noises = new Set<string>();
  for (const { value } of all(node, form)) {
    if (typeof value === 'string') functions.add(full(value));
    else if (isObj(value)) { const n = read(value, 'noise', form); if (typeof n === 'string' && groupOf(kindOf(value)) === 'noise') noises.add(full(n)); }
  }
  return { functions: [...functions], noises: [...noises] };
}

// ---- making and changing ------------------------------------------------------------------------------------

const id = (kind: string) => full(kind);
/** A function of a kind; `parts` go into its places in their order. */
export function make(kind: string, form: Form, parts: Val[] = []): Val {
  const k = (key: string) => keyFor(kind, key, form), rest = [...parts], next = (or: Val) => rest.shift() ?? or, type = id(kind);
  if (kind === 'constant') return num(parts[0]) ?? 0;
  if (TWO.includes(kind)) return { type, [k('left')]: next(0), [k('right')]: next(kind === 'mul' || kind === 'div' ? 1 : 0) };
  if (ONE.includes(kind)) return { type, [k('input')]: next(0), ...(kind === 'interpolated' && form === 'new' ? { cell_size_xz: 4, cell_size_y: 8 } : {}) };
  if (ROUND.includes(kind)) return { type, input: next(0) };
  switch (kind) {
    case 'clamp': return { type, input: next(0), min: -1, max: 1 };
    case 'pow': return { type, base: next(0), exponent: next(2) };
    case 'lerp': return { type, alpha: next(0.5), first: next(0), second: next(1) };
    case 'noise': return { type, noise: 'minecraft:surface', xz_scale: 1, y_scale: 0 };
    case 'shifted_noise': return { type, noise: 'minecraft:surface', xz_scale: 0.25, y_scale: 0, shift_x: next('minecraft:shift_x'), shift_y: next(0), shift_z: next('minecraft:shift_z') };
    case 'shift': case 'shift_a': case 'shift_b': return { type, [k('noise')]: 'minecraft:offset' };
    case 'old_blended_noise': return { type, xz_scale: 0.25, y_scale: 0.125, xz_factor: 80, y_factor: 160, smear_scale_multiplier: 8 };
    case 'weird_scaled_sampler': return { type, input: next(0), noise: 'minecraft:spaghetti_3d_1', rarity_value_mapper: 'type_1' };
    case 'gradient': return { type, axis: 'y', from_coordinate: 0, to_coordinate: 128, from_value: 1, to_value: -1 };
    case 'y_clamped_gradient': return { type, from_y: 0, to_y: 128, from_value: 1, to_value: -1 };
    case 'distance_to_point': return { type, point: [0, 64, 0], metric: 'euclidean' };
    case 'slice': return { type, axis: 'y', coordinate: 0, input: next(0) };
    case 'domain_warp': return { type, input: next(0), offset_x: next(0) };
    case 'find_top_surface': return { type, density: next(0), upper_bound: next(256), lower_bound: -64, cell_height: 8 };
    case 'range_choice': return { type, input: next(0), min_inclusive: 0, max_exclusive: 1, when_in_range: next(1), when_out_of_range: next(0) };
    case 'interval_select': return { type, input: next(0), thresholds: [0], functions: [next(0), next(1)] };
    case 'upscale': return { type, input: next(0), x: { mode: 'interpolate_linear', cell_size: 4 }, z: { mode: 'interpolate_linear', cell_size: 4 }, y: { mode: 'interpolate_linear', cell_size: 8 } };
    case 'spline': return { type, spline: { coordinate: next('minecraft:overworld/continents'), points: [{ location: -1, value: -0.8, derivative: 0 }, { location: 0, value: 0.4, derivative: 0 }, { location: 1, value: 0.8, derivative: 0 }] } };
    default: return { type };
  }
}
/** Another kind in place of one, with the functions that were in it. */
export const change = (node: Val, kind: string, form: Form): Val => make(kind, form, kindOf(node) === 'constant' || kindOf(node) === 'ref' ? [node] : slots(node, form).flatMap((s) => (s.value === undefined ? [] : [s.value])));
/** Hills: a gradient that is 0 at a height, and a noise that moves it up and down. */
export const start = (form: Form): Obj => make('add', form, [make('mul', form, [make('noise', form), 0.8]), make(form === 'new' ? 'gradient' : 'y_clamped_gradient', form)]) as Obj;
/** What a file can begin with: a number or an ID needs a function around it. */
export const boxed = (v: Val, form: Form): Obj => (isObj(v) ? v : typeof v === 'string' ? make(form === 'new' ? 'cache' : 'cache_once', form, [v]) as Obj : { type: id('constant'), [keyFor('constant', 'value', form)]: num(v) ?? 0 });

/** The form a function is written in; undefined where both write it so. */
export function formOf(node: Val | undefined): Form | undefined {
  for (const { value } of all(node, 'new')) {
    if (!isObj(value)) continue;
    const kind = kindOf(value);
    if (['shifted_noise', 'y_clamped_gradient', 'flat_cache', 'cache_2d', 'cache_once', 'cache_all_in_cell', 'invert'].includes(kind) || 'argument' in value || 'argument1' in value || 'argument2' in value) return 'old';
    if (['sub', 'div', 'gradient', 'cache', 'upscale', 'slice', 'lerp', 'pow', 'domain_warp'].includes(kind) || (TWO.includes(kind) && 'left' in value) || (ONE.includes(kind) && 'input' in value)) return 'new';
  }
  return undefined;
}
/** The same function in the form of 26.3 and later. */
export function renew(node: Val, upscale = true): Val {
  if (Array.isArray(node)) return node.map((x) => renew(x, upscale));
  if (!isObj(node)) return node;
  if (typeof node.type !== 'string') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, renew(v, upscale)]));
  const kind = kindOf(node), done = Object.fromEntries(Object.entries(node).filter(([k]) => k !== 'type').map(([k, v]) => {
    const now = Object.entries(OLD).find(([, o]) => o === k)?.[0];
    return [now && (TWO.includes(kind) || ONE.includes(kind)) ? now : k === 'argument' ? (kind === 'constant' ? 'value' : 'noise') : k, renew(v, upscale)];
  })) as Obj;
  switch (kind) {
    case 'y_clamped_gradient': return { type: id('gradient'), axis: 'y', from_coordinate: done.from_y, to_coordinate: done.to_y, from_value: done.from_value, to_value: done.to_value };
    case 'shifted_noise': return { type: id('noise'), ...Object.fromEntries(Object.entries(done).filter(([k, v]) => !k.startsWith('shift_') || v !== 0)) };
    case 'flat_cache': case 'cache_2d': case 'cache_once': case 'cache_all_in_cell': return isObj(done.input) && kindOf(done.input) === 'cache' ? done.input : { type: id('cache'), ...done };
    case 'invert': return { type: id('reciprocal'), ...done };
    case 'end_islands': return { type: id('end_outer_islands') };
    case 'interpolated': return upscale ? make('upscale', 'new', [done.input ?? 0]) : { type: node.type, cell_size_xz: 4, cell_size_y: 8, ...done };
    default: return { type: node.type, ...done };
  }
}

// ---- curves -------------------------------------------------------------------------------------------------

export interface Point { location: number; value: Val; derivative: number }
export const pointsOf = (spline: Val | undefined): Point[] => (isObj(spline) && Array.isArray(spline.points) ? spline.points.filter(isObj).map((p) => ({ location: num(p.location) ?? 0, value: p.value ?? 0, derivative: num(p.derivative) ?? 0 })) : []);
/** The height of a curve; `value` tells those of curves within it. */
export function curveAt(points: Point[], t: number, value: (v: Val) => number): number {
  if (!points.length) return 0;
  const n = points.length - 1;
  let i = -1;
  while (i < n && t >= points[i + 1].location) i++;
  // Beyond its ends it goes on straight.
  if (i < 0 || i === n) { const p = points[Math.max(0, i)]; return value(p.value) + p.derivative * (t - p.location); }
  const a = points[i], b = points[i + 1], w = b.location - a.location, f = (t - a.location) / w, u = value(a.value), v = value(b.value);
  return u + f * (v - u) + f * (1 - f) * ((a.derivative * w - (v - u)) * (1 - f) + (-b.derivative * w + (v - u)) * f);
}
/** How steep a curve is at its points: as they say, going smoothly through them, or never beyond the two around it. */
export type Slopes = 'own' | 'smooth' | 'monotone';
export function sloped(points: Point[], how: Slopes): Point[] {
  if (how === 'own') return points;
  const at = (i: number, value: (v: Val) => number): number => {
    const a = points[i - 1], p = points[i], b = points[i + 1];
    // Beyond its ends the curve goes on straight: level, it stays at the value of its last point.
    if (!a || !b) return 0;
    const h = p.location - a.location, k = b.location - p.location, s = (value(p.value) - value(a.value)) / h, t = (value(b.value) - value(p.value)) / k;
    if (!(h > 0 && k > 0)) return 0;
    if (how === 'smooth') return (k * s + h * t) / (h + k);
    // As Fritsch and Butland have it: level where it turns around, and else nearer to the flatter side.
    return s * t <= 0 ? 0 : (3 * (h + k)) / ((2 * k + h) / s + (k + 2 * h) / t);
  };
  return points.map((p, i) => {
    const low = at(i, (v) => spanOf(v)[0]), high = at(i, (v) => spanOf(v)[1]);
    // Of points that are curves themselves, what suits the lowest and the highest of them.
    const slope = how === 'smooth' ? (low + high) / 2 : low * high <= 0 ? 0 : Math.sign(low) * Math.min(Math.abs(low), Math.abs(high));
    return { ...p, derivative: Number(slope.toFixed(4)) || 0 };
  });
}
/** The least and the most a value of a point can be, about: those of the points of a curve within it. */
export function spanOf(v: Val): [number, number] {
  if (!isObj(v)) { const n = num(v) ?? 0; return [n, n]; }
  const all = pointsOf(v).map((p) => spanOf(p.value));
  return all.length ? [Math.min(...all.map((x) => x[0])), Math.max(...all.map((x) => x[1]))] : [0, 0];
}
