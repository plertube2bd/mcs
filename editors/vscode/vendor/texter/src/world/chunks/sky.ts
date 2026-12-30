/** The sky over a world in 3D and its light, as a dimension type says. Nothing of the page here. */
import { isObj, num, type Obj, type Val } from '../../item/core/value.ts';
import { attribute, css, view } from '../dimension/core.ts';

type Color = readonly [number, number, number];
/** The sky above, that at the horizon, which is also the haze; the light on all blocks; and from where to where the haze gets thick, if not at the end of what is seen. */
export interface Sky { over: Color; mist: Color; light?: Color; fog?: readonly [number, number] }
export const SKIES = { day: { over: [0.44, 0.62, 0.98], mist: [0.74, 0.84, 0.98] }, nether: { over: [0.16, 0.03, 0.03], mist: [0.24, 0.06, 0.05] }, end: { over: [0.05, 0.04, 0.07], mist: [0.1, 0.085, 0.12] } } satisfies Record<string, Sky>;
/** How bright the sky is at night, in types from before there were attributes. */
const NIGHT = 0.24;

export function skyOf(type: Obj): Sky {
  const { kind, light: lamp } = view(type), base = kind === 'nether' ? SKIES.nether : kind === 'end' ? SKIES.end : SKIES.day, night = lamp === 'moon';
  const colorOf = (id: string): Color | undefined => { const c = css(attribute(type, 'visual/' + id)); return c ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as unknown as Color : undefined; }, valueOf = (id: string) => num(attribute(type, 'visual/' + id));
  const over = colorOf('sky_color'), mist = colorOf('fog_color'), dim = (c: Color) => (night ? c.map((x) => x * 0.15) as unknown as Color : c);
  const ambient = colorOf('ambient_light_color') ?? [0, 0, 0].map(() => num(type.ambient_light) ?? 0), factor = valueOf('sky_light_factor') ?? (night ? NIGHT : 1), tint = colorOf('sky_light_color') ?? [1, 1, 1];
  // It is never as dark as in the game, where one would carry a torch; without a light of the sky there is only that around.
  const light = ambient.map((a, i) => Math.min(1, type.has_skylight === false ? 0.75 + a * 2.5 : 0.3 + a + 0.7 * factor * tint[i])) as unknown as Color;
  const start = valueOf('fog_start_distance'), end = valueOf('fog_end_distance');
  return { over: kind === 'overworld' ? over ?? dim(base.over) : over && kind === 'end' ? over : mist ?? base.over, mist: mist ?? dim(base.mist), light, ...(start !== undefined || end !== undefined ? { fog: [start ?? 0, end ?? 1024] as const } : {}) };
}

/** How many ticks a day has: at 0 the sun rises, at 6000 it is noon. */
export const DAY = 24000;
/** The sky at a time of the day, as the game changes its colors and its light. */
export function timed(sky: Sky, tick: number): Sky {
  const part = ((((tick / DAY - 0.25) % 1) + 1) % 1), turn = part + (0.5 - Math.cos(part * Math.PI) / 2 - part) / 3, high = Math.cos(turn * Math.PI * 2), held = (v: number) => Math.max(0, Math.min(1, v)), day = held(high * 2 + 0.5), sun = held(high * 2 + 0.2) * 0.8 + 0.2;
  const by = (c: Color, m: Color) => c.map((v, i) => v * m[i]) as unknown as Color, mist = by(sky.mist, [day * 0.94 + 0.06, day * 0.94 + 0.06, day * 0.91 + 0.09]), low = high >= -0.4 && high <= 0.4 ? high / 0.4 * 0.5 + 0.5 : undefined, red = low === undefined ? 0 : (1 - (1 - Math.sin(low * Math.PI)) * 0.99) ** 2 * 0.6;
  const glow = low === undefined ? mist : [low * 0.3 + 0.7, low * low * 0.7 + 0.2, 0.2], moon = (1 - sun) * 0.35;
  return { ...sky, over: by(sky.over, [day, day, Math.max(day, 0.02)]), mist: mist.map((v, i) => v + (glow[i] - v) * red) as unknown as Color, light: by(sky.light ?? [1, 1, 1], [sun - moon * sun, sun - moon * sun, Math.min(1, sun + moon * 0.4)]) };
}
/** The time as a clock has it. */
export const clockOf = (tick: number) => { const m = Math.floor((((tick / 1000 + 6) % 24) + 24) % 24 * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

const AIR: Record<string, string> = { sky_color: 'visual/sky_color', fog_color: 'visual/fog_color' };
/** What an attribute of a biome makes of that of the dimension: something else in its place, or that with a modifier. */
function applied(v: Val, under: Val | undefined): Val | undefined {
  if (!isObj(v) || !('argument' in v && 'modifier' in v)) return v;
  const by = v.argument, how = String(v.modifier).replace(/^minecraft:/, ''), of = (a: number, b: number) => (how === 'add' ? a + b : how === 'subtract' ? a - b : how === 'multiply' ? a * b : how === 'minimum' ? Math.min(a, b) : how === 'maximum' ? Math.max(a, b) : b);
  if (typeof by === 'number' && typeof under === 'number') return of(under, by);
  const a = css(under), b = css(by as Val);
  return a && b && ['add', 'subtract', 'multiply'].includes(how) ? [1, 3, 5].map((i) => Math.max(0, Math.min(1, of(parseInt(a.slice(i, i + 2), 16) / 255, parseInt(b.slice(i, i + 2), 16) / 255)))) : by as Val;
}
/** A dimension type as it is within a biome, whose sky, fog and light go before its own; before 1.21.11 its colors are among the effects. */
export function withBiome(type: Obj, biome: Obj | undefined): Obj {
  if (!biome) return type;
  const own: Obj = {}, effects = isObj(biome.effects) ? biome.effects : {};
  for (const [k, id] of Object.entries(AIR)) if (effects[k] !== undefined) own['minecraft:' + id] = effects[k];
  for (const [k, v] of Object.entries(isObj(biome.attributes) ? biome.attributes : {})) { const id = k.replace(/^minecraft:/, ''), next = id.startsWith('visual/') ? applied(v as Val, attribute(type, id)) : undefined; if (next !== undefined) own['minecraft:' + id] = next; }
  const kept = Object.fromEntries(Object.entries(isObj(type.attributes) ? type.attributes : {}).filter(([k]) => !('minecraft:' + k in own)));
  return { ...type, attributes: { ...kept, ...own } as Obj };
}
/** Between biomes the sky is a mix of theirs, as many times each as it is there. */
export function mixed(skies: readonly Sky[]): Sky {
  if (skies.every((s) => s === skies[0])) return skies[0];
  const mean = (of: (s: Sky) => Color): Color => [0, 1, 2].map((i) => skies.reduce((n, s) => n + of(s)[i], 0) / skies.length) as unknown as Color, end = (i: 0 | 1, or: number) => skies.reduce((n, s) => n + (s.fog?.[i] ?? or), 0) / skies.length;
  return { over: mean((s) => s.over), mist: mean((s) => s.mist), light: mean((s) => s.light ?? [1, 1, 1]), ...(skies.some((s) => s.fog) ? { fog: [end(0, 256), end(1, 512)] as const } : {}) };
}
