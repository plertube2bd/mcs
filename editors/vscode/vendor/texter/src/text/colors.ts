import { sortStops, type Stop } from './gradient.ts';

/** Colors as the color picker reads and writes them, and those used last. */

export interface Hsv { /** 0 to 360. */ h: number; /** 0 to 1. */ s: number; v: number }

/** "#rrggbb" from what is typed: with or without #, in capitals, or with one digit for each part. */
export function readHex(text: string): string | undefined {
  const digits = /^\s*#?([\da-f]{6}|[\da-f]{3})\s*$/i.exec(text)?.[1].toLowerCase();
  if (!digits) return undefined;
  return '#' + (digits.length === 3 ? [...digits].map(d => d + d).join('') : digits);
}

export const toRgb = (hex: string): number[] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
export const fromRgb = (rgb: number[]): string => '#' + rgb.map(c => Math.min(255, Math.max(0, Math.round(c))).toString(16).padStart(2, '0')).join('');

export function toHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex).map(c => c / 255);
  const max = Math.max(r, g, b), range = max - Math.min(r, g, b);
  const h = !range ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: h * 60, s: max ? range / max : 0, v: max };
}

export function fromHsv({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return fromRgb([part(5), part(3), part(1)]);
}

export const RECENT_COLORS = 16;
/** Colors and gradients, newest first, and how many of them to show. */
export interface Recent { colors: string[]; count: number }

/** Kept, however many are shown, so that showing more brings older ones back. */
export const MAX_RECENT_COLORS = 256;

/** Newest first, each once. */
export function addRecent(colors: readonly string[], color: string): string[] {
  return [color, ...colors.filter(c => c !== color)].slice(0, MAX_RECENT_COLORS);
}

/** What was kept may be anything: "#rrggbb", or a gradient as `writeGradient` writes it. */
export const readRecent = (kept: unknown): string[] => (Array.isArray(kept) ? kept.filter((c): c is string => typeof c === 'string' && (/^#[\da-f]{6}$/.test(c) || !!readGradient(c))) : []);

/** "#rrggbb 0,#rrggbb 100": each color with its place in percent. */
export const writeGradient = (stops: Stop[]): string => sortStops(stops).map(s => `${s.color} ${Math.round(s.at * 100)}`).join(',');

/** Undefined for a single color. */
export function readGradient(text: string): Stop[] | undefined {
  const stops = text.split(',').map(part => /^(#[\da-f]{6}) (\d{1,3})$/.exec(part));
  if (stops.length < 2 || !stops.every(m => m && Number(m[2]) <= 100)) return undefined;
  return stops.map(m => ({ color: m![1], at: Number(m![2]) / 100 }));
}

/** settings.json is written by hand, so it may hold anything. */
export function recentCount(setting: unknown): number {
  return typeof setting === 'number' && Number.isInteger(setting) && setting >= 0 ? Math.min(setting, MAX_RECENT_COLORS) : RECENT_COLORS;
}
