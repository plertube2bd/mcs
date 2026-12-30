/** Timelines: what the value of a track is at a time, computed as the game does. Nothing of the page or VS Code here. */
import { full, short } from '../../item/core/data.ts';
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';

export const DAY = 24000;

// ---- the attributes ------------------------------------------------------------------------------------------

export type Kind = 'color' | 'number' | 'discrete';
export interface Attribute { kind: Kind; /** What it is where nothing sets it. */ or?: Val; /** A color with its opacity. */ alpha?: boolean; min?: number; max?: number }
const color = (or: string, alpha?: boolean): Attribute => ({ kind: 'color', or, alpha }), number = (or: number, min?: number, max?: number): Attribute => ({ kind: 'number', or, min, max });
const ATTRIBUTES: Record<string, Attribute> = {
  'visual/fog_color': color('#000000'), 'visual/water_fog_color': color('#050533'), 'visual/sky_color': color('#000000'), 'visual/sky_light_color': color('#ffffff'), 'visual/ambient_light_color': color('#000000'),
  'visual/block_light_tint': color('#ffd88c'), 'visual/night_vision_color': color('#999999'), 'visual/cloud_color': color('#00000000', true), 'visual/sunrise_sunset_color': color('#00000000', true),
  'visual/fog_start_distance': number(0), 'visual/fog_end_distance': number(1024, 0), 'visual/sky_fog_end_distance': number(512, 0), 'visual/cloud_fog_end_distance': number(2048, 0), 'visual/water_fog_start_distance': number(-8), 'visual/water_fog_end_distance': number(96, 0),
  'visual/cloud_height': number(192.33), 'visual/sun_angle': number(0), 'visual/moon_angle': number(0), 'visual/star_angle': number(0), 'visual/star_brightness': number(0, 0, 1), 'visual/sky_light_factor': number(1, 0, 1),
  'audio/music_volume': number(1, 0, 1), 'gameplay/sky_light_level': number(15, 0, 15), 'gameplay/turtle_egg_hatch_chance': number(0.002, 0, 1), 'gameplay/surface_slime_spawn_chance': number(0, 0, 1), 'gameplay/cat_waking_up_gift_chance': number(0, 0, 1), 'gameplay/creature_world_gen_spawn_probability': number(0.1, 0, 0.9999999),
  'visual/moon_phase': { kind: 'discrete', or: 'full_moon' }, 'gameplay/eyeblossom_open': { kind: 'discrete', or: 'default' },
  ...Object.fromEntries(['gameplay/can_start_raid', 'gameplay/piglins_zombify', 'gameplay/can_pillager_patrol_spawn'].map((k) => [k, { kind: 'discrete', or: true }])),
  ...Object.fromEntries(['visual/has_sky_occluder', 'audio/firefly_bush_sounds', 'gameplay/water_evaporates', 'gameplay/respawn_anchor_works', 'gameplay/nether_portal_spawns_piglin', 'gameplay/fast_lava', 'gameplay/increased_fire_burnout', 'gameplay/snow_golem_melts', 'gameplay/creaking_active', 'gameplay/bees_stay_in_hive', 'gameplay/monsters_burn'].map((k) => [k, { kind: 'discrete', or: false }])),
};
export const KNOWN = Object.keys(ATTRIBUTES);
export const attributeOf = (id: string): Attribute => ATTRIBUTES[short(full(id))] ?? { kind: 'discrete' };
/** minecraft:visual/sky_color is Sky Color. */
export const titled = (id: string) => short(full(id)).replace(/^.*[/:]/, '').split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// ---- tracks --------------------------------------------------------------------------------------------------

export interface Key { ticks: number; value: Val }
export interface Track { modifier: string; ease: Val; keys: Key[] }
export const tracksOf = (json: Obj): [string, Obj][] => Object.entries(isObj(json.tracks) ? json.tracks : {}).filter((x): x is [string, Obj] => isObj(x[1]));
export const keysOf = (track: Obj): Key[] => (Array.isArray(track.keyframes) ? track.keyframes : []).map((k) => (isObj(k) ? { ticks: num(k.ticks) ?? 0, value: k.value as Val } : { ticks: 0, value: null as unknown as Val }));
export const trackOf = (json: Obj): Track => ({ modifier: typeof json.modifier === 'string' ? json.modifier.replace(/^minecraft:/, '') : 'override', ease: json.ease ?? 'linear', keys: keysOf(json) });
export const periodOf = (json: Obj): number | undefined => { const p = num(json.period_ticks); return p !== undefined && p >= 1 ? Math.floor(p) : undefined; };
/** How much of it is shown: a period, or all its keyframes and something after them. */
export function lengthOf(json: Obj): number {
  const period = periodOf(json);
  if (period) return period;
  const last = Math.max(0, ...tracksOf(json).flatMap(([, t]) => keysOf(t).map((k) => k.ticks)), ...markersOf(json).map((m) => m.ticks));
  return Math.max(DAY, Math.ceil((last * 1.1) / 1000) * 1000);
}
/** Where one of a time goes among the others: after those of the same time. */
export const placeOf = (keys: readonly Key[], ticks: number) => { const i = keys.findIndex((k) => k.ticks > ticks); return i < 0 ? keys.length : i; };

/** The keyframes when one of them goes to another time, also past others; at the same time as another one it stays on the side it came from. The place it has then. */
export function reordered(list: readonly Val[], i: number, next: Obj): [Val[], number] {
  const t = num(next.ticks) ?? 0, out: Val[] = [];
  let at = -1;
  list.forEach((v, n) => { if (n === i) return; const o = isObj(v) ? num(v.ticks) ?? 0 : 0; if (at < 0 && (o > t || (o === t && n > i))) at = out.push(next) - 1; out.push(v); });
  return [out, at < 0 ? out.push(next) - 1 : at];
}

export interface Marker { id: string; ticks: number; shown: boolean }
export const markersOf = (json: Obj): Marker[] => Object.entries(isObj(json.time_markers) ? json.time_markers : {}).map(([id, v]) => ({ id, ticks: (isObj(v) ? num(v.ticks) : num(v)) ?? 0, shown: isObj(v) && v.show_in_commands === true }));
/** The short form where it says no more. */
export const markerJson = (ticks: number, shown: boolean): Val => (shown ? { ticks, show_in_commands: true } : ticks);

// ---- how it goes from one keyframe to the next ---------------------------------------------------------------

const outBounce = (x: number) => { const n = 7.5625; return x < 1 / 2.75 ? n * x * x : x < 2 / 2.75 ? n * (x - 1.5 / 2.75) ** 2 + 0.75 : x < 2.5 / 2.75 ? n * (x - 2.25 / 2.75) ** 2 + 0.9375 : n * (x - 2.625 / 2.75) ** 2 + 0.984375; };
const B = 1.70158, C = B + 1, B2 = B * 1.525, T3 = (2 * Math.PI) / 3, T45 = (2 * Math.PI) / 4.5;
const power = (n: number): Record<'in' | 'out' | 'in_out', (x: number) => number> => ({ in: (x) => x ** n, out: (x) => 1 - (1 - x) ** n, in_out: (x) => (x < 0.5 ? 2 ** (n - 1) * x ** n : 1 - (2 - 2 * x) ** n / 2) });
const ends = (of: (x: number) => number) => (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : of(x));
const SHAPES: Record<string, Record<'in' | 'out' | 'in_out', (x: number) => number>> = {
  sine: { in: (x) => 1 - Math.cos((x * Math.PI) / 2), out: (x) => Math.sin((x * Math.PI) / 2), in_out: (x) => (1 - Math.cos(Math.PI * x)) / 2 },
  quad: power(2), cubic: power(3), quart: power(4), quint: power(5),
  expo: { in: ends((x) => 2 ** (10 * x - 10)), out: ends((x) => 1 - 2 ** (-10 * x)), in_out: ends((x) => (x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (10 - 20 * x)) / 2)) },
  circ: { in: (x) => 1 - Math.sqrt(1 - x * x), out: (x) => Math.sqrt(1 - (x - 1) ** 2), in_out: (x) => (x < 0.5 ? (1 - Math.sqrt(1 - (2 * x) ** 2)) / 2 : (Math.sqrt(1 - (2 - 2 * x) ** 2) + 1) / 2) },
  back: { in: (x) => x * x * (C * x - B), out: (x) => 1 + C * (x - 1) ** 3 + B * (x - 1) ** 2, in_out: (x) => (x < 0.5 ? (4 * x * x * ((B2 + 1) * 2 * x - B2)) / 2 : ((2 * x - 2) ** 2 * ((B2 + 1) * (2 * x - 2) + B2) + 2) / 2) },
  elastic: { in: ends((x) => -(2 ** (10 * x - 10)) * Math.sin((x * 10 - 10.75) * T3)), out: ends((x) => 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * T3) + 1), in_out: ends((x) => { const s = Math.sin((20 * x - 11.125) * T45); return x < 0.5 ? -(2 ** (20 * x - 10) * s) / 2 : (2 ** (10 - 20 * x) * s) / 2 + 1; }) },
  bounce: { in: (x) => 1 - outBounce(1 - x), out: outBounce, in_out: (x) => (x < 0.5 ? (1 - outBounce(1 - 2 * x)) / 2 : (1 + outBounce(2 * x - 1)) / 2) },
};
export const EASES = ['linear', 'constant', ...['in', 'out', 'in_out'].flatMap((w) => Object.keys(SHAPES).map((s) => `${w}_${s}`))];
export const CURVE = [0.25, 0.1, 0.25, 1];
/** The four numbers of a curve of one's own: x1, y1, x2, y2. */
export const curveOf = (ease: Val): number[] | undefined => (isObj(ease) && Array.isArray(ease.cubic_bezier) && ease.cubic_bezier.length === 4 ? ease.cubic_bezier.map((v) => num(v) ?? 0) : undefined);
function bezier([x1, y1, x2, y2]: number[]): (x: number) => number {
  const at = (p: number, q: number, t: number) => (((3 * p - 3 * q + 1) * t + (3 * q - 6 * p)) * t + 3 * p) * t;
  return (x) => { let a = 0, b = 1, t = x; for (let i = 0; i < 40; i++) { const d = at(x1, x2, t) - x; if (Math.abs(d) < 1e-6) break; if (d < 0) a = t; else b = t; t = (a + b) / 2; } return at(y1, y2, t); };
}
export function easing(ease: Val): (x: number) => number {
  const own = curveOf(ease);
  if (own) return bezier(own);
  const name = typeof ease === 'string' ? ease.replace(/^minecraft:/, '') : 'linear';
  if (name === 'constant') return () => 0;
  const m = /^(in_out|in|out)_(.+)$/.exec(name);
  return (m && SHAPES[m[2]]?.[m[1] as 'in']) || ((x) => x);
}

// ---- values --------------------------------------------------------------------------------------------------

/** Red, green, blue and how much of it there is, from 0 to 1. */
export type Color = readonly [number, number, number, number];
export function colorOf(v: Val | undefined): Color | undefined {
  if (typeof v === 'string') { const m = /^#([0-9a-f]{2})?([0-9a-f]{6})$/i.exec(v); return m ? [...[0, 2, 4].map((i) => parseInt(m[2].slice(i, i + 2), 16) / 255), m[1] ? parseInt(m[1], 16) / 255 : 1] as unknown as Color : undefined; }
  if (typeof v === 'number') return [16, 8, 0].map((s) => ((v >> s) & 255) / 255).concat(1) as unknown as Color;
  return Array.isArray(v) && v.length >= 3 ? [0, 1, 2, 3].map((i) => num(v[i]) ?? 1) as unknown as Color : undefined;
}
const two = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
export const hexOf = (c: Color, alpha = false) => '#' + (alpha ? two(c[3]) : '') + two(c[0]) + two(c[1]) + two(c[2]);
export const cssOf = (c: Color) => `rgb(${c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(' ')} / ${+Math.max(0, Math.min(1, c[3])).toFixed(3)})`;
const mix = (x: number, a: number, b: number) => a + (b - a) * x;
const mixed = (x: number, a: Color, b: Color) => a.map((v, i) => mix(x, v, b[i])) as unknown as Color;

/** What a keyframe has, as it is computed with: a color, a number, both with what the modifier needs, or the value itself. */
export type Argument = { color: Color } | { gray: [number, number] } | { number: number; alpha?: number } | { value: Val };
export function argumentOf(kind: Kind, modifier: string, v: Val): Argument {
  if (kind === 'color' && modifier === 'blend_to_gray') return { gray: isObj(v) ? [num(v.brightness) ?? 0, num(v.factor) ?? 0] : [0, 0] };
  if (kind === 'color') return { color: colorOf(v) ?? [0, 0, 0, 1] };
  if (kind === 'number') return modifier === 'alpha_blend' && isObj(v) ? { number: num(v.value) ?? 0, alpha: num(v.alpha) ?? 1 } : { number: num(v) ?? 0, ...(modifier === 'alpha_blend' ? { alpha: 1 } : {}) };
  return { value: v };
}
/** Between two keyframes; what can not be mixed is that of the first until the next one. */
function between(x: number, a: Argument, b: Argument): Argument {
  if ('color' in a && 'color' in b) return { color: mixed(x, a.color, b.color) };
  if ('gray' in a && 'gray' in b) return { gray: [mix(x, a.gray[0], b.gray[0]), mix(x, a.gray[1], b.gray[1])] };
  if ('number' in a && 'number' in b) return { number: mix(x, a.number, b.number), ...(a.alpha !== undefined ? { alpha: mix(x, a.alpha, b.alpha ?? 1) } : {}) };
  return x >= 1 ? b : a;
}
/** What a track has at a time. Before the first keyframe of a period it comes from the last one of the period before. */
export function sample(kind: Kind, track: Track, period: number | undefined, tick: number): Argument | undefined {
  const { keys, modifier } = track, n = keys.length;
  if (!n) return undefined;
  const of = (i: number) => argumentOf(kind, modifier, keys[i].value);
  if (n === 1) return of(0);
  const t = period ? ((tick % period) + period) % period : tick, segments: [number, number, number, number][] = [];
  if (period) segments.push([n - 1, keys[n - 1].ticks - period, 0, keys[0].ticks]);
  for (let i = 0; i + 1 < n; i++) segments.push([i, keys[i].ticks, i + 1, keys[i + 1].ticks]);
  if (period) segments.push([n - 1, keys[n - 1].ticks, 0, keys[0].ticks + period]);
  const [a, from, b, to] = segments.find((s) => t < s[3]) ?? segments.at(-1)!;
  return t <= from ? of(a) : t >= to ? of(b) : between(easing(track.ease)((t - from) / (to - from)), of(a), of(b));
}
const LOGIC: Record<string, (a: boolean, b: boolean) => boolean> = { and: (a, b) => a && b, nand: (a, b) => !(a && b), or: (a, b) => a || b, nor: (a, b) => !(a || b), xor: (a, b) => a !== b, xnor: (a, b) => a === b };
const SUMS: Record<string, (a: number, b: number) => number> = { add: (a, b) => a + b, subtract: (a, b) => a - b, multiply: (a, b) => a * b, minimum: Math.min, maximum: Math.max };
/** What a value becomes with that of a track. */
export function applied(id: string, base: Val | undefined, modifier: string, by: Argument): Val | undefined {
  const { kind, alpha, or } = attributeOf(id);
  if (kind === 'color') {
    const a = colorOf(base) ?? colorOf(or)!, held = (c: Color) => hexOf(c, alpha);
    if ('gray' in by) { const g = (a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11) * by.gray[0]; return held([...mixed(by.gray[1], a, [g, g, g, 1]).slice(0, 3), a[3]] as unknown as Color); }
    if (!('color' in by)) return base;
    const b = by.color, sum = SUMS[modifier];
    if (modifier === 'alpha_blend') { const all = alpha ? b[3] + a[3] * (1 - b[3]) : 1; return held([...[0, 1, 2].map((i) => (all ? (b[i] * b[3] + a[i] * (alpha ? a[3] : 1) * (1 - b[3])) / all : 0)), all] as unknown as Color); }
    return sum ? held([...[0, 1, 2].map((i) => sum(a[i], b[i])), modifier === 'multiply' ? a[3] * b[3] : a[3]] as unknown as Color) : held(b);
  }
  if (kind === 'number' && 'number' in by) { const a = num(base) ?? num(or) ?? 0; return modifier === 'alpha_blend' ? mix(by.alpha ?? 1, a, by.number) : (SUMS[modifier]?.(a, by.number) ?? by.number); }
  if (!('value' in by)) return base;
  if (LOGIC[modifier]) return LOGIC[modifier]((base ?? or) === true, by.value === true);
  return modifier === 'append' && Array.isArray(by.value) ? [...(Array.isArray(base) ? base : []), ...by.value] : by.value;
}
/** All attributes at a time: those of the dimension, and what one timeline after the other makes of them. */
export function valuesAt(base: Obj, timelines: readonly Obj[], tick: number): Record<string, Val> {
  const all: Record<string, Val> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined) all[full(k)] = isObj(v) && 'argument' in v && 'modifier' in v ? (applied(k, undefined, String(v.modifier).replace(/^minecraft:/, ''), argumentOf(attributeOf(k).kind, String(v.modifier).replace(/^minecraft:/, ''), v.argument as Val)) ?? v) : v;
  for (const json of timelines) {
    const period = periodOf(json);
    for (const [k, t] of tracksOf(json)) { const track = trackOf(t), by = sample(attributeOf(k).kind, track, period, tick), next = by && applied(k, all[full(k)], track.modifier, by); if (next !== undefined) all[full(k)] = next; }
  }
  return all;
}

// ---- changes -------------------------------------------------------------------------------------------------

/** Whether the color of a keyframe is written with its opacity. */
export const withAlpha = (id: string, modifier: string) => modifier === 'alpha_blend' || (!!attributeOf(id).alpha && !['add', 'subtract'].includes(modifier));
const round = (v: number) => Number(v.toPrecision(6));
/** What a keyframe is written as. */
export function written(id: string, modifier: string, a: Argument): Val {
  if ('color' in a) return hexOf(a.color, withAlpha(id, modifier));
  if ('gray' in a) return { brightness: round(a.gray[0]), factor: round(a.gray[1]) };
  if ('number' in a) return a.alpha === undefined ? round(a.number) : { value: round(a.number), alpha: round(a.alpha) };
  return a.value;
}
/** The keyframes of a track for another modifier: as much of each as there is in the new one. */
export function refit(id: string, was: string, to: string, v: Val): Val {
  const { kind } = attributeOf(id);
  if (kind === 'discrete') return v;
  const a = argumentOf(kind, was, v);
  if (to === 'blend_to_gray') return 'gray' in a ? v : { brightness: 1, factor: 0.5 };
  if ('gray' in a) return written(id, to, { color: [a.gray[0], a.gray[0], a.gray[0], 1] });
  if ('number' in a) return written(id, to, to === 'alpha_blend' ? { number: a.number, alpha: a.alpha ?? 1 } : { number: a.number });
  return written(id, to, a);
}

// ---- problems ------------------------------------------------------------------------------------------------

export interface Problem { path: (string | number)[]; kind: 'order' | 'crowd' | 'period' | 'marker'; more: (string | number)[] }
/** What the definitions do not say, but the game checks. `others`: the time markers that other timelines of the same clock have, with their IDs. */
export function problemsOf(json: Obj, others: Record<string, string> = {}): Problem[] {
  const out: Problem[] = [], period = periodOf(json);
  for (const [k, t] of tracksOf(json)) {
    const keys = keysOf(t), at = (i: number, kind: Problem['kind'], ...more: (string | number)[]) => out.push({ path: ['tracks', k, 'keyframes', i, 'ticks'], kind, more });
    const wrong = keys.findIndex((x, i) => i > 0 && x.ticks < keys[i - 1].ticks);
    if (wrong > 0) at(wrong, 'order');
    // The last one of a period stands before the first one: there are never more than two at a time, counted so.
    let last = keys.at(-1)?.ticks, n = 0;
    if (keys.length > 1) for (const [i, x] of keys.entries()) { if (x.ticks !== last) { n = 0; last = x.ticks; } else if (++n > 2) { at(i, 'crowd', x.ticks); break; } }
    if (period) keys.forEach((x, i) => { if (x.ticks > period) at(i, 'period', period); });
  }
  for (const m of markersOf(json)) { const by = others[full(m.id)]; if (by) out.push({ path: ['time_markers', m.id], kind: 'marker', more: [m.id, by] }); if (period && m.ticks >= period) out.push({ path: ['time_markers', m.id], kind: 'period', more: [period] }); }
  return out;
}

// ---- which timelines a dimension has -------------------------------------------------------------------------

export const TAGS = { overworld: 'minecraft:in_overworld', the_nether: 'minecraft:in_nether', the_end: 'minecraft:in_end' } as const;
export const UNIVERSAL = 'minecraft:universal';
export type World = keyof typeof TAGS;
/** The timelines of a tag in their order, through other tags. `tags`: what each of them has in the game and in the data packs, one after the other. */
export function membersOf(tags: Record<string, Obj[]>, tag: string, seen = new Set<string>()): string[] {
  if (seen.has(tag)) return [];
  seen.add(tag);
  const files = tags[tag] ?? [], from = files.map((f) => f.replace === true).lastIndexOf(true), out: string[] = [];
  for (const f of files.slice(Math.max(0, from))) for (const v of Array.isArray(f.values) ? f.values : []) { const id = isObj(v) ? String(v.id) : String(v); for (const x of id.startsWith('#') ? membersOf(tags, full(id.slice(1)), seen) : [full(id)]) if (!out.includes(x)) out.push(x); }
  return out;
}
