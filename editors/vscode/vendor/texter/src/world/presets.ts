/** Files of the game as presets: what they are in each version, and which of them a file is. */
import { compareVersions } from '../item/core/data.ts';
import type { Obj } from '../item/core/value.ts';

/** For each name in the game what it is from a version on; null when it is gone. */
export type Presets = Record<string, { s: string; json: Obj | null }[]>;
export const preset = (all: Presets, name: string, version: string): Obj | undefined => all[name]?.filter((x) => compareVersions(x.s, version) <= 0).at(-1)?.json ?? undefined;
/** Those there are in a version. */
export const presetNames = (all: Presets, version: string) => Object.keys(all).filter((name) => preset(all, name, version));
/** The same whatever the order of the keys is, and whether minecraft: is written or not. */
export const plain = (v: unknown): unknown => (Array.isArray(v) ? v.map(plain)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/^minecraft:/, ''), plain(x)]).sort(([a], [b]) => (a! < b! ? -1 : 1)))
    : typeof v === 'string' ? v.replace(/^(#?)minecraft:/, '$1') : v);
/** Of files of the game, which stay as they are: they are compared with every change. */
const texts = new WeakMap<Obj, string>();
const textOf = (json: Obj) => { let t = texts.get(json); if (t === undefined) texts.set(json, (t = JSON.stringify(plain(json)))); return t; };
/** Which of the game's it is, if any; `first` when it is that one and others too. */
export function presetOf(all: Presets, json: Obj, version: string, first?: string): string | undefined {
  const text = JSON.stringify(plain(json));
  return [...(first && preset(all, first, version) ? [first] : []), ...presetNames(all, version)].find((name) => textOf(preset(all, name, version)!) === text);
}
