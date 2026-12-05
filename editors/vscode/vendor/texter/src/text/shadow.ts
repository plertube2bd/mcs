import { parseValue } from './snbt.ts';

/** Shadow colors: a whole number ARGB, or four fractions [red, green, blue, alpha]. */
export interface Rgba {
  /** "#rrggbb" */
  color: string;
  /** 0 to 255 */
  alpha: number;
}

/** Turns the shadow off. */
export const NO_SHADOW = '0';

const hex = (n: number) => n.toString(16).padStart(2, '0');

export function readShadow(source: string): Rgba | undefined {
  try {
    const { value } = parseValue(source);
    if (value.t === 'raw') {
      // A type suffix may follow in SNBT; hexadecimal digits never clash with the "i" and "L" used here.
      const n = Number(value.raw.replace(/_/g, '').replace(/[us]?[iL]$/i, ''));
      if (!Number.isInteger(n)) return undefined;
      const argb = n >>> 0;
      return { color: '#' + hex(argb & 0xffffff).padStart(6, '0'), alpha: argb >>> 24 };
    }
    if (value.t === 'list' && value.items.length === 4) {
      const parts = value.items.map(i => (i.t === 'raw' ? Math.round(parseFloat(i.raw) * 255) : NaN));
      if (parts.some(p => !(p >= 0 && p <= 255))) return undefined;
      return { color: '#' + parts.slice(0, 3).map(hex).join(''), alpha: parts[3] };
    }
  } catch { /* not a color */ }
  return undefined;
}

/** The game reads the number as a signed 32-bit integer. */
export function writeShadow({ color, alpha }: Rgba): string {
  return String(((alpha << 24) | parseInt(color.slice(1), 16)) | 0);
}
