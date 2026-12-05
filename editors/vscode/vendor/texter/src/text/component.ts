import { downgradeText, upgradeText } from './events.ts';
import { isMacro } from './macros.ts';
import { parseValue, writeValue, type Value } from './snbt.ts';
import { LATEST, supports } from './versions.ts';

/** Turns text components into a flat list of styled runs, and back. */

export const FLAGS = ['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated'] as const;
export type Flag = typeof FLAGS[number];

export const COLORS: Record<string, string> = {
  black: '#000000', dark_blue: '#0000aa', dark_green: '#00aa00', dark_aqua: '#00aaaa',
  dark_red: '#aa0000', dark_purple: '#aa00aa', gold: '#ffaa00', gray: '#aaaaaa',
  dark_gray: '#555555', blue: '#5555ff', green: '#55ff55', aqua: '#55ffff',
  red: '#ff5555', light_purple: '#ff55ff', yellow: '#ffff55', white: '#ffffff',
};

export interface Style extends Partial<Record<Flag, boolean>> {
  color?: string;
  /** Source of shadow_color, kept as written. */
  shadow?: string;
  font?: string;
  /** Text put into the chat box on Shift+click. */
  insertion?: string;
  /** Sources of click_event and hover_event. Those of older versions are rewritten to this while they are edited. */
  click?: string;
  hover?: string;
  /** Other inherited properties (old events, ...): name to value source. */
  rest?: Record<string, string>;
}

export interface Run {
  style: Style;
  /** Plain text runs. */
  text?: string;
  /** Anything else (selector, score, translate, ...): its members, as source without braces. */
  atom?: string;
}

const REST = new Set(['clickEvent', 'hoverEvent', 'insertion', 'font']);
const isFlag = (key: string): key is Flag => (FLAGS as readonly string[]).includes(key);

export function toRuns(value: Value, version = LATEST): Run[] {
  const runs: Run[] = [];
  const old = !supports(version, 'snbt');
  walk(old ? upgradeText(value) : value, {}, runs, old);
  return merge(runs);
}

/** Returns the style that later siblings in a list inherit when this is the first element. */
function walk(value: Value, inherited: Style, out: Run[], old: boolean): Style {
  switch (value.t) {
    case 'string':
      out.push({ text: value.v, style: inherited });
      return inherited;
    case 'raw':
      // A macro that holds a whole component cannot be edited as text.
      if (isMacro(value.raw)) throw new Error('macro component');
      out.push({ text: value.raw, style: inherited });
      return inherited;
    case 'list': {
      // The first element is the parent of the rest.
      let style = inherited;
      value.items.forEach((item, i) => {
        const own = walk(item, style, out, old);
        if (i === 0) style = own;
      });
      return style;
    }
    case 'object': {
      const get = (key: string) => value.entries.find(e => e[0] === key)?.[1];
      const given = get('text');
      // Text that a macro puts in is kept as written, with the content around it.
      const text = given?.t === 'raw' && isMacro(given.raw) ? undefined : given;
      const style: Style = { ...inherited, rest: { ...inherited.rest } };
      const body: [string, Value][] = [];
      for (const [key, v] of value.entries) {
        if (isFlag(key) && v.t === 'raw' && isMacro(v.raw)) {
          // Decided when the function runs: carried along as it is.
          delete style[key];
          style.rest![key] = v.raw;
        } else if (isFlag(key) && v.t === 'raw') {
          if (/^(true|1b?)$/i.test(v.raw)) style[key] = true; else delete style[key];
        } else if (key === 'color' && v.t === 'string') {
          style.color = v.v;
        } else if (key === 'shadow_color') {
          style.shadow = writeValue(v);
        } else if ((key === 'font' || key === 'insertion') && v.t === 'string') {
          style[key] = v.v;
        } else if (key === 'click_event') {
          style.click = writeValue(v);
          if (old) delete style.rest!.clickEvent;
        } else if (key === 'hover_event') {
          style.hover = writeValue(v);
          if (old) delete style.rest!.hoverEvent;
        } else if (key === 'extra' || (key === 'text' && text)) {
          continue;
        } else if (REST.has(key) || (text && key !== 'type')) {
          style.rest![key] = writeValue(v);
          // One that could not be rewritten, but takes the place of an inherited one.
          if (old && key === 'clickEvent') delete style.click;
          if (old && key === 'hoverEvent') delete style.hover;
        } else if (!text) {
          body.push([key, v]);
        }
      }
      if (text) out.push({ text: text.t === 'string' ? text.v : writeValue(text), style });
      else if (body.length) out.push({ atom: writeValue({ t: 'object', entries: body }).slice(1, -1), style });
      const extra = get('extra');
      // Unlike a bare list, every child here inherits from this object only.
      if (extra?.t === 'list') for (const child of extra.items) walk(child, style, out, old);
      else if (extra) walk(extra, style, out, old);
      return style;
    }
  }
}

/** Like toRuns, but each element of a list is a line of its own. */
export function linesToRuns(value: Value, version = LATEST): Run[] {
  if (value.t !== 'list') return toRuns(value, version);
  return value.items.flatMap((item, i) => [...(i ? [{ text: '\n', style: {} }] : []), ...toRuns(item, version)]);
}

/** The runs of each line. */
export function splitLines(runs: Run[]): Run[][] {
  const lines: Run[][] = [[]];
  for (const run of runs) {
    if (run.text === undefined) lines[lines.length - 1].push(run);
    else run.text.split('\n').forEach((text, i) => {
      if (i) lines.push([]);
      if (text) lines[lines.length - 1].push({ ...run, text });
    });
  }
  return lines;
}

export function fromLines(lines: Run[][], version = LATEST): string {
  if (lines.length === 1 && lines[0].length === 0) return '[]';
  return '[' + lines.map(l => fromRuns(l, version)).join(',') + ']';
}

/** The color of text that has none of its own. */
const BASE_COLOR = 'white';

/**
 * The first element of every list. It is what the runs inherit from: nothing from each other, and no
 * formatting from where the text is shown (item lore is italic and purple unless told otherwise).
 */
export const BASE = '{"text":"",' + FLAGS.map(f => `"${f}":false`).join(',') + `,"color":"${BASE_COLOR}"}`;

export function fromRuns(runs: Run[], version = LATEST): string {
  const source = '[' + [BASE, ...merge(runs).map(writeRun)].join(',') + ']';
  return supports(version, 'snbt') ? source : writeValue(downgradeText(parseValue(source).value));
}

function writeRun(run: Run): string {
  const members = [run.atom ?? '"text":' + JSON.stringify(run.text)];
  for (const flag of FLAGS) if (run.style[flag]) members.push(`"${flag}":true`);
  if (run.style.color) members.push('"color":' + JSON.stringify(run.style.color));
  if (run.style.shadow !== undefined) members.push('"shadow_color":' + run.style.shadow);
  if (run.style.font !== undefined) members.push('"font":' + JSON.stringify(run.style.font));
  if (run.style.insertion !== undefined) members.push('"insertion":' + JSON.stringify(run.style.insertion));
  if (run.style.click !== undefined) members.push('"click_event":' + run.style.click);
  if (run.style.hover !== undefined) members.push('"hover_event":' + run.style.hover);
  for (const [k, v] of Object.entries(run.style.rest ?? {})) members.push(JSON.stringify(k) + ':' + v);
  return '{' + members.join(',') + '}';
}

function merge(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const { style, ...content } of runs) {
    if (content.text === '') continue;
    const run: Run = { ...content, style: { ...style } };
    // Comes from the first element, so it is not a color of its own.
    if (run.style.color === BASE_COLOR) delete run.style.color;
    const last = out[out.length - 1];
    if (last?.text !== undefined && run.text !== undefined && styleKey(last.style) === styleKey(run.style)) last.text += run.text;
    else out.push(run);
  }
  return out;
}

function styleKey(s: Style): string {
  const rest = Object.entries(s.rest ?? {}).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return JSON.stringify([FLAGS.map(f => !!s[f]), s.color ?? '', s.shadow ?? '', s.font ?? null, s.insertion ?? null, s.click ?? '', s.hover ?? '', rest]);
}
