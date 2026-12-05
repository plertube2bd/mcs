/** A color of a gradient and its place, from 0 (start) to 1 (end). */
export interface Stop { color: string; at: number }

export const sortStops = (stops: Stop[]) => [...stops].sort((a, b) => a.at - b.at);

/** The same distance between all colors, in their order. */
export const spread = (stops: Stop[]): Stop[] => sortStops(stops).map((s, i) => ({ ...s, at: stops.length < 2 ? 0 : i / (stops.length - 1) }));

/** Before the first color and after the last, these go on. */
export function colorAt(stops: Stop[], at: number): string {
  const sorted = sortStops(stops);
  const next = sorted.findIndex(s => s.at > at);
  if (next === 0) return sorted[0].color;
  if (next < 0) return sorted[sorted.length - 1].color;
  const from = sorted[next - 1], to = sorted[next];
  const part = (at - from.at) / (to.at - from.at);
  const [a, b] = [from, to].map(s => [1, 3, 5].map(i => parseInt(s.color.slice(i, i + 2), 16)));
  return '#' + a.map((c, k) => Math.round(c + (b[k] - c) * part).toString(16).padStart(2, '0')).join('');
}

/** One color for each of a number of characters. */
export function gradient(stops: Stop[], count: number): string[] {
  return Array.from({ length: count }, (_, i) => colorAt(stops, count === 1 ? 0 : i / (count - 1)));
}

/** Splits text into what is seen as one character, so that emoji and composed Hangul stay whole. */
export function characters(text: string): string[] {
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), s => s.segment);
}
