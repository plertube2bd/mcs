/** Noises (worldgen/noise): what the two forms of their files say, and the values the game gets from them. Nothing of the page or VS Code here. */
import { compareVersions } from '../../item/core/data.ts';
import { items, num, type Obj, type Val } from '../../item/core/value.ts';
import { LegacyRandom, Perlin, Random, seedOf } from './math.ts';

/** From 26.3 a noise has a number of octaves, whose amplitudes may be changed, in place of a list of amplitudes. */
export const NEW_FORM = '26.3';
export type Form = 'old' | 'new';
export interface Noise { form: Form; first: number; /** Of each octave, the least frequent first. */ amplitudes: number[]; base: number; normalize: 'on' | 'off' | 'legacy' }

export const formFor = (version: string): Form => (compareVersions(version, NEW_FORM) >= 0 ? 'new' : 'old');
/** The form a file is written in, whatever version it is for; undefined when it says nothing yet. */
export const formOf = (json: Obj): Form | undefined => ('base_octave' in json || 'octave_count' in json ? 'new' : 'firstOctave' in json || 'amplitudes' in json ? 'old' : undefined);
const numbers = (v: Val | undefined) => (v === undefined ? undefined : items(v))?.map((x) => num(x) ?? 0);

export function read(json: Obj, version: string): Noise {
  const form = formOf(json) ?? formFor(version);
  if (form === 'old') return { form, first: Math.round(num(json.firstOctave) ?? 0), amplitudes: numbers(json.amplitudes) ?? [], base: 1, normalize: 'legacy' };
  const given = numbers(json.amplitude_modifiers) ?? [], count = Math.max(1, Math.min(64, Math.round(num(json.octave_count) ?? 1)));
  return { form, first: Math.round(num(json.base_octave) ?? 0), amplitudes: Array.from({ length: count }, (_, i) => given[i] ?? 1), base: num(json.base_amplitude) ?? 1, normalize: json.normalize === false ? 'off' : json.normalize === 'legacy' ? 'legacy' : 'on' };
}
/** Writes changes into the JSON; what stays as the game takes it anyway is left out, and what is not known stays. */
export function write(json: Obj, noise: Noise): Obj {
  if (noise.form === 'old') return { ...json, firstOctave: noise.first, amplitudes: noise.amplitudes };
  const { octave_count: _, amplitude_modifiers: __, normalize: ___, base_amplitude: base, ...rest } = json;
  return {
    ...rest, base_octave: noise.first, ...(noise.base !== 1 || base !== undefined ? { base_amplitude: noise.base } : {}), ...(noise.amplitudes.length !== 1 ? { octave_count: noise.amplitudes.length } : {}),
    ...(noise.normalize === 'on' ? {} : { normalize: noise.normalize === 'off' ? false : 'legacy' }), ...(noise.amplitudes.some((x) => x !== 1) ? { amplitude_modifiers: noise.amplitudes } : {}),
  };
}

// ---- what the game makes of it -------------------------------------------------------------------------------

/** The deviation of one Perlin noise, and what the sum of all is brought to. */
const DEVIATION = 0.2702247831245211, TARGET = 1 / 3;
export interface Octave { index: number; frequency: number; amplitude: number }
export function octavesOf(noise: Noise): Octave[] {
  const n = noise.amplitudes.length;
  let frequency = 2 ** noise.first, amplitude = noise.base * (noise.normalize === 'off' ? 1 : 2 ** (n - 1) / (2 ** n - 1));
  return noise.amplitudes.map((x, i) => { const o = { index: noise.first + i, frequency, amplitude: amplitude * x }; frequency *= 2; amplitude /= 2; return o; });
}
/** What the octaves are multiplied with, so that a noise of many is not higher than one of a few. */
export function factorOf(noise: Noise): number {
  const all = octavesOf(noise), used = noise.amplitudes.flatMap((x, i) => (x ? [i] : []));
  if (!used.length) return 0;
  if (noise.normalize === 'legacy') return (noise.base * 0.5 * TARGET) / (0.1 * (1 + 1 / (used.at(-1)! - used[0] + 1)));
  const deviation = Math.sqrt(all.reduce((s, o) => s + (DEVIATION * o.amplitude) ** 2, 0));
  return deviation ? (all.reduce((s, o) => s + Math.abs(o.amplitude), 0) * TARGET) / (deviation * Math.SQRT2) : 0;
}
/** The same noise in the other form. */
export function convert(noise: Noise, to: Form): Noise {
  if (noise.form === to) return noise;
  const now = factorOf(noise), plain: Noise = to === 'new' ? { ...noise, form: 'new', normalize: 'on' } : { ...noise, form: 'old', base: 1, normalize: 'legacy' }, then = factorOf(plain);
  // Both factors are for these amplitudes: what differs goes into the base amplitude, which the old form has not.
  const inner = noise.normalize === 'off' ? (2 ** noise.amplitudes.length - 1) / 2 ** (noise.amplitudes.length - 1) : 1;
  const k = then ? (now / then) * inner * (to === 'old' ? noise.base : 1) : 1, round = (v: number) => Number(v.toPrecision(15));
  return to === 'new' ? { ...plain, base: round(k) } : { ...plain, amplitudes: noise.amplitudes.map((x) => round(x * k)) };
}

export type Sampler = (x: number, y: number, z: number) => number;
const layers = new Map<string, [Perlin, Perlin]>();
/**
 * The value at a place in a world, as the game has it for the noise of this ID. `step`: how far apart the places are
 * that are asked for. Waves that are too short to be seen in such steps would look like random dots: they fade to
 * their mean, 0, as they do when they are looked at from far away. `hidden`: places of octaves that are left out; the
 * others stay as they are in the whole noise.
 */
export function sampler(noise: Noise, id: string, seed: string, step = 0, hidden?: ReadonlySet<number>): Sampler {
  const seen = (frequency: number) => { const t = Math.max(0, Math.min(1, (1 / (frequency * step) - 1.5) / 2)); return step ? t * t * (3 - 2 * t) : 1; };
  const used = octavesOf(noise).map((o, i) => ({ ...o, amplitude: hidden?.has(i) ? 0 : o.amplitude * seen(o.frequency) })).filter((o) => o.amplitude), factor = factorOf(noise);
  let named: ((name: string) => Random)[] | undefined;
  if (layers.size > 400) layers.clear();
  const parts = used.map((o) => {
    const key = `${seed}\n${id}\n${o.index}`;
    let l = layers.get(key);
    if (!l) {
      if (!named) { const random = Random.of(seedOf(seed)).named()(id); named = [random.named(), random.named()]; }
      layers.set(key, (l = [new Perlin(named[0]('octave_' + o.index)), new Perlin(named[1]('octave_' + o.index))]));
    }
    return { a: l[0], b: l[1], f: o.frequency, g: o.frequency * 1.0181268882175227, k: o.amplitude * factor };
  });
  return (x, y, z) => { let sum = 0; for (const p of parts) sum += p.k * (p.a.at(x * p.f, y * p.f, z * p.f) + p.b.at(x * p.g, y * p.g, z * p.g)); return sum; };
}
/** The value at a place of a noise that has a seed of its own, such as those that choose blocks. */
export function seeded(noise: Noise, seed: number): Sampler {
  const random = new LegacyRandom(BigInt(Math.trunc(seed))), named = [random.named(), random.named()], factor = factorOf(noise);
  const parts = octavesOf(noise).filter((o) => o.amplitude).map((o) => ({ a: new Perlin(named[0]('octave_' + o.index)), b: new Perlin(named[1]('octave_' + o.index)), f: o.frequency, g: o.frequency * 1.0181268882175227, k: o.amplitude * factor }));
  return (x, y, z) => { let sum = 0; for (const p of parts) sum += p.k * (p.a.at(x * p.f, y * p.f, z * p.f) + p.b.at(x * p.g, y * p.g, z * p.g)); return sum; };
}
/** The lengths of the longest and the shortest waves, in blocks. */
export function lengths(noise: Noise, hidden?: ReadonlySet<number>): [number, number] {
  const used = octavesOf(noise).filter((o, i) => o.amplitude && !hidden?.has(i));
  return used.length ? [1 / used[0].frequency, 1 / used.at(-1)!.frequency] : [2 ** -noise.first, 2 ** -noise.first];
}
/** How much each octave has of the whole, from 0 to 1. */
export function shares(noise: Noise): number[] {
  const all = octavesOf(noise).map((o) => Math.abs(o.amplitude)), sum = all.reduce((a, b) => a + b, 0);
  return all.map((x) => (sum ? x / sum : 0));
}

// ---- the distribution ----------------------------------------------------------------------------------------

/** Values of `count` blocks all over a part of the world that has many of the longest waves; always the same blocks. */
export function sample(at: Sampler, longest: number, count: number): Float64Array {
  const wide = Math.min(2e7, longest * 256), part = (i: number, k: number) => Math.floor((((i + 1) * k) % 1 - 0.5) * wide);
  return Float64Array.from({ length: count }, (_, i) => at(part(i, 0.8191725133961645), part(i, 0.6710436067037893), part(i, 0.5497004779019703)));
}
export interface Stats { mean: number; deviation: number; min: number; max: number }
export function statsOf(values: Float64Array): Stats {
  let sum = 0, min = Infinity, max = -Infinity;
  for (const v of values) { sum += v; if (v < min) min = v; if (v > max) max = v; }
  const mean = sum / values.length;
  let squares = 0;
  for (const v of values) squares += (v - mean) ** 2;
  return { mean, deviation: Math.sqrt(squares / values.length), min, max };
}
/** How many of the values are in each of `bins` equal parts from -most to most. */
export function binsOf(values: Float64Array, most: number, bins: number): number[] {
  const out = new Array<number>(bins).fill(0);
  for (const v of values) out[Math.max(0, Math.min(bins - 1, Math.floor(((v / most + 1) / 2) * bins)))]++;
  return out;
}
/** Values from a limit on, or up to it. */
export interface Threshold { above: boolean; value: number }
export const passes = (t: Threshold, v: number) => (t.above ? v >= t.value : v <= t.value);
/** The part of the values that passes, from 0 to 1. */
export function shareOf(values: ArrayLike<number>, t: Threshold): number {
  let all = 0, some = 0;
  for (let i = 0; i < values.length; i++) if (!Number.isNaN(values[i])) { all++; if (passes(t, values[i])) some++; }
  return all ? some / all : 0;
}
