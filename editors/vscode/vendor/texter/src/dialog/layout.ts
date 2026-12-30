/**
 * Where the game puts everything of a dialog, in the pixels of its interface: the header and the footer of 33 pixels, the
 * content 30 under the header (or higher, when it needs the room) with 10 between its parts, and so on, read from
 * the screens of 26.4 (HeaderAndFooterLayout, DialogScreen, ScrollableLayout and the handlers of bodies and inputs).
 */
import type { Span } from '../item/core/look.ts';
import type { Btn, Scene } from './scene.ts';

export type Style = Omit<Span, 'text'>;
/** The width of a character, with the space after it. */
export type Measure = (ch: string, style: Style) => number;
export interface Line { spans: Span[]; width: number }
/** What the user did to an input: its text, whether it is checked, which option, where the slider is (0 to 1). */
export type Value = string | boolean | number;

type P = (string | number)[];
interface Rect { x: number; y: number; w: number; h: number }
export type Box = Rect & { path?: P; tip?: Span[]; /** Which input of the scene. */ input?: number; /** Moves with the content. */ inside?: boolean } & (
  | { kind: 'text'; lines: Line[]; center: boolean }
  | { kind: 'button'; label: Line; button?: Btn }
  | { kind: 'warning' }
  | { kind: 'checkbox'; on: boolean; label: Line }
  | { kind: 'slider'; at: number; label: Line }
  | { kind: 'field'; text: string; lines?: Line[]; count?: string }
  | { kind: 'item'; body: number });
export interface Screen { boxes: Box[]; /** The part of the screen that scrolls. */ view: Rect; content: number; scroll: number; most: number }

export const HEADER = 33;
export const FOOTER = 33;

export const widthOf = (spans: Span[], m: Measure) => spans.reduce((n, s) => n + [...s.text].reduce((w, ch) => w + m(ch, s), 0), 0);
const lineOf = (spans: Span[], m: Measure): Line => ({ spans, width: Math.ceil(widthOf(spans, m)) });

/** Breaks text at line ends and, where a line is full, at its last space. */
export function wrap(spans: Span[], most: number, m: Measure): Line[] {
  const letters = spans.flatMap((s) => { const { text, ...style } = s; return [...text].map((ch) => ({ ch, style })); });
  const out: Line[] = [];
  let row: typeof letters = [], width = 0, space = -1;
  const flush = (l: typeof letters) => {
    const joined: Span[] = [];
    let last: Style | undefined;
    for (const x of l) { if (x.style === last) joined[joined.length - 1].text += x.ch; else { joined.push({ ...x.style, text: x.ch }); last = x.style; } }
    out.push(lineOf(joined, m));
  };
  const size = (l: typeof letters) => l.reduce((n, x) => n + m(x.ch, x.style), 0);
  for (const x of letters) {
    if (x.ch === '\n') { flush(row); row = []; width = 0; space = -1; continue; }
    const w = m(x.ch, x.style);
    if (width + w > most && row.length) {
      if (x.ch === ' ') { flush(row); row = []; width = 0; space = -1; continue; }
      if (space >= 0) { flush(row.slice(0, space)); row = row.slice(space + 1); } else { flush(row); row = []; }
      width = size(row);
      space = -1;
    }
    if (x.ch === ' ') space = row.length;
    row.push(x);
    width += w;
  }
  if (row.length || !out.length || letters.at(-1)?.ch === '\n') flush(row);
  return out;
}

/** The value a slider has at a place from 0 to 1: the closest step from its first value. */
export function sliderValue(r: { start: number; end: number; step?: number; initial?: number }, at: number): number {
  const v = r.start + (r.end - r.start) * at;
  if (!r.step) return Math.fround(v);
  const first = r.initial ?? (r.start + r.end) / 2;
  const n = Math.round((v - first) / r.step), x = first + n * r.step;
  const outside = x < Math.min(r.start, r.end) || x > Math.max(r.start, r.end);
  return Math.fround(outside ? first + (n - Math.sign(n)) * r.step : x);
}
export const sliderStart = (r: { start: number; end: number; initial?: number }) => (r.initial === undefined ? 0.5 : r.end === r.start ? 0 : Math.min(1, Math.max(0, (r.initial - r.start) / (r.end - r.start))));
/** As the game writes a number of a slider: 1.0 without its point. */
export const sliderText = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(8))));
/** `%s: %s` with its label and value. */
export function labelled(format: string, label: Span[], value: Span[]): Span[] {
  let i = 0;
  return format.split(/(%(?:\d+\$)?s|%%)/).filter(Boolean).flatMap((p): Span[] => {
    if (p === '%%') return [{ text: '%' }];
    const n = /^%(?:(\d+)\$)?s$/.exec(p);
    return n ? [label, value][n[1] ? Number(n[1]) - 1 : i++] ?? [] : [{ text: p }];
  });
}

interface Block { w: number; h: number; boxes: Box[] }
const half = (room: number) => Math.trunc(room / 2);
const moved = (b: Block, x: number, y: number) => b.boxes.map((r) => ({ ...r, x: r.x + x, y: r.y + y }));

function buttonBlock(b: Btn, m: Measure): Block {
  return { w: b.width, h: 20, boxes: [{ kind: 'button', x: 0, y: 0, w: b.width, h: 20, path: b.path, label: lineOf(b.label, m), tip: b.tooltip, button: b }] };
}
/** Side by side, in the middle of the highest. */
function row(blocks: Block[], space: number): Block {
  const h = Math.max(0, ...blocks.map((b) => b.h));
  let x = 0;
  const boxes: Box[] = [];
  for (const b of blocks) { boxes.push(...moved(b, x, half(h - b.h))); x += b.w + space; }
  return { w: Math.max(0, x - space), h, boxes };
}
/** Full rows are a grid; those left over are in the middle of a row of their own. */
export function columns(blocks: Block[], n: number): Block {
  const rows = Math.floor(blocks.length / n), full = rows * n;
  const widths = Array.from({ length: rows ? n : 0 }, (_, c) => Math.max(0, ...blocks.slice(0, full).filter((_, i) => i % n === c).map((b) => b.w)));
  const rest = blocks.length > full ? row(blocks.slice(full), 2) : undefined;
  const w = Math.max(widths.reduce((a, b) => a + b, 0) + 2 * Math.max(0, widths.length - 1), rest?.w ?? 0);
  const boxes: Box[] = [];
  let y = 0;
  for (let r = 0; r < rows; r++) {
    let x = 0;
    const line = blocks.slice(r * n, r * n + n);
    line.forEach((b, c) => { boxes.push(...moved(b, x + half(widths[c] - b.w), y)); x += widths[c] + 2; });
    y += Math.max(...line.map((b) => b.h)) + 2;
  }
  if (rest) { boxes.push(...moved(rest, half(w - rest.w), y)); y += rest.h + 2; }
  return { w, h: Math.max(0, y - 2), boxes };
}

function message(text: Span[], width: number, m: Measure, path: P): Block {
  const lines = wrap(text, Math.max(1, width - 8), m);
  const h = lines.length * 9 + 8;
  return { w: width, h, boxes: [{ kind: 'text', x: 0, y: 0, w: width, h, lines, center: true, path }] };
}

export function layout(s: Scene, W: number, H: number, m: Measure, values: (Value | undefined)[] = [], scrolled = 0): Screen {
  const boxes: Box[] = [];
  // The title and the button of the warning, side by side.
  const title = lineOf(s.title, m);
  const head = row([
    { w: title.width, h: 9, boxes: [{ kind: 'text', x: 0, y: 0, w: title.width, h: 9, lines: [title], center: false, path: ['title'] }] },
    { w: 20, h: 20, boxes: [{ kind: 'warning', x: 0, y: 0, w: 20, h: 20 }] },
  ], 10);
  boxes.push(...moved(head, half(W - head.w), half(HEADER - head.h)));
  const warning = boxes.find((b) => b.kind === 'warning')!;
  if (warning.x < 0 || warning.x > W - 20) { warning.x = Math.max(0, W - 40); warning.y = Math.min(5, H); }

  const parts: Block[] = s.body.map((b, i) => {
    if (b.kind === 'message') return message(b.text, b.width, m, b.path);
    const item: Block = { w: b.width, h: b.height, boxes: [{ kind: 'item', x: 0, y: 0, w: b.width, h: b.height, path: b.path, body: i }] };
    return b.description ? row([item, message(b.description.text, b.description.width, m, b.path)], 2) : item;
  });
  s.inputs.forEach((x, i) => {
    const v = values[i], base = { path: x.path, input: i };
    if (x.kind === 'text') {
      const text = typeof v === 'string' ? v : x.initial;
      const h = x.height ?? 20;
      const box: Box = { kind: 'field', x: 0, y: 0, w: x.width, h, text, ...base,
        ...(x.height === undefined ? {} : { lines: wrap([{ text }], x.width - 8, m), count: `${text.length}/${x.max}` }) };
      if (!x.label) { parts.push({ w: x.width, h, boxes: [box] }); return; }
      const label = lineOf(x.label, m);
      parts.push({ w: Math.max(label.width, x.width), h: h + 13, boxes: [{ kind: 'text', x: 0, y: 0, w: label.width, h: 9, lines: [label], center: false, ...base }, { ...box, y: 13 }] });
    } else if (x.kind === 'boolean') {
      const label = lineOf(x.label, m), w = 17 + 4 + label.width;
      parts.push({ w, h: 17, boxes: [{ kind: 'checkbox', x: 0, y: 0, w, h: 17, on: typeof v === 'boolean' ? v : x.initial, label, ...base }] });
    } else if (x.kind === 'single_option') {
      const o = x.options[typeof v === 'number' ? v : x.initial]?.display ?? [];
      parts.push({ w: x.width, h: 20, boxes: [{ kind: 'button', x: 0, y: 0, w: x.width, h: 20, label: lineOf(x.labelled ? [...x.label, { text: ': ' }, ...o] : o, m), ...base }] });
    } else {
      const at = typeof v === 'number' ? v : sliderStart(x);
      parts.push({ w: x.width, h: 20, boxes: [{ kind: 'slider', x: 0, y: 0, w: x.width, h: 20, at, label: lineOf(labelled(x.format, x.label, [{ text: sliderText(sliderValue(x, at)) }]), m), ...base }] });
    }
  });
  if (s.grid) parts.push(columns(s.grid.buttons.map((b) => buttonBlock(b, m)), s.grid.columns));

  const footer = s.footer.length ? FOOTER : 5;
  const w = Math.max(0, ...parts.map((p) => p.w)), content = parts.reduce((n, p) => n + p.h + 10, 0) - (parts.length ? 10 : 0);
  const h = Math.min(content, H - HEADER - footer);
  // Room for the scroll bar on both sides.
  const view: Rect = { x: half(W - w - 20), y: Math.min(HEADER + 30, H - footer - h), w: w + 20, h };
  const most = Math.max(0, content - h), scroll = Math.min(most, Math.max(0, scrolled));
  let y = view.y - scroll;
  for (const p of parts) { boxes.push(...moved(p, view.x + 10 + half(w - p.w), y).map((b) => ({ ...b, inside: true }))); y += p.h + 10; }

  if (s.footer.length) {
    const f = row(s.footer.map((b) => buttonBlock(b, m)), 8);
    boxes.push(...moved(f, half(W - f.w), H - FOOTER + half(FOOTER - f.h)));
  }
  return { boxes, view, content, scroll, most };
}
/** What is under a point; what scrolls only where it shows. */
export function hit(s: Screen, x: number, y: number): Box | undefined {
  const within = (r: Rect) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  return [...s.boxes].reverse().find((b) => within(b) && (!b.inside || within(s.view)));
}
