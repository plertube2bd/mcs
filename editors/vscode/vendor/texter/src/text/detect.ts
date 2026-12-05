import * as jsonc from 'jsonc-parser';
import { findInCommand } from './commands.ts';
import { linesToRuns, toRuns, type Run } from './component.ts';
import type { Schema, Type } from './schema.ts';
import { macroProblem } from './macros.ts';
import { parseValue, withMacros, type Value } from './snbt.ts';

/** Finds the text components of a file. */

export interface Found {
  /** What it is for, e.g. "title subtitle" or "display.title". */
  label: string;
  /** Range of the component in the file. Empty when it has not been written yet. */
  start: number;
  end: number;
  /** Range of the whole command, or of the component itself in JSON. */
  lineStart: number;
  lineEnd: number;
  /** Commands are single lines; JSON files spread values over several. */
  inline: boolean;
  /** A list of components that are edited together, one per line. */
  lines: boolean;
  /** The component is in a string, or each line of it is. */
  quoted: boolean;
  /** On a macro line; `others` tells whether the rest of the line has a macro of its own. */
  macro?: { others: boolean };
  /** Undefined when the component cannot be read. */
  runs?: Run[];
}

export type FileKind = 'function' | { json: Type };

/** What kind of file a path is, or undefined when it cannot hold text components. */
export function fileKind(path: string, schema: Schema): FileKind | undefined {
  if (path.endsWith('.mcfunction') || path.endsWith('.mcs')) return 'function';
  if (path.endsWith('/pack.mcmeta')) return { json: schema.definitions.pack };
  if (!path.endsWith('.json')) return undefined;
  // data/<namespace>/<folder>/...; the innermost "data" that fits wins.
  const parts = path.split('/');
  for (let i = parts.length - 4; i >= 0; i--) {
    if (parts[i] !== 'data') continue;
    const inside = parts.slice(i + 2, -1);
    for (let n = inside.length; n > 0; n--) {
      const type = schema.folder(inside.slice(0, n).join('/'));
      if (type) return { json: type };
    }
  }
  return undefined;
}

export function detect(source: string, kind: FileKind, schema: Schema): Found[] {
  return kind === 'function' ? detectInFunction(source, schema) : detectInJson(source, kind.json, schema);
}

function detectInFunction(source: string, schema: Schema): Found[] {
  const found: Found[] = [];
  for (const line of logicalLines(source)) {
    const prefix = /^\s*\$?\s*\/?/.exec(line.text)![0].length;
    const first = line.text[prefix];
    if (first === undefined || first === '#') continue;
    const command = line.text.slice(prefix);
    const offset = (i: number) => line.map[prefix + i];
    const macro = line.text.slice(0, prefix).includes('$');
    const spots = withMacros(macro, () => findInCommand(command, schema));
    for (const spot of spots) {
      found.push({
        label: spot.label,
        start: offset(spot.start),
        end: spot.end > spot.start ? offset(spot.end - 1) + 1 : offset(spot.start),
        lineStart: line.map[0],
        lineEnd: line.map[line.text.length],
        inline: true,
        lines: !!spot.lines,
        quoted: !!spot.quoted,
        macro: macro ? { others: hasMacro(command.slice(0, spot.start) + command.slice(spot.end)) } : undefined,
        runs: spot.value === undefined ? undefined : spot.value === null ? [] : read(spot.value, spot, schema.definitions.version),
      });
    }
  }
  return found;
}

/** Undefined when a string does not hold a component. */
function read(value: Value, { lines, quoted }: { lines?: boolean; quoted?: boolean }, version: string): Run[] | undefined {
  try {
    const inside = quoted ? unquote(value, !!lines) : value;
    return lines ? linesToRuns(inside, version) : toRuns(inside, version);
  } catch {
    return undefined;
  }
}

function unquote(value: Value, lines: boolean): Value {
  if (lines && value.t === 'list') return { ...value, items: value.items.map(i => unquote(i, false)) };
  if (value.t !== 'string' || value.v.trim() === '') return value;
  const inside = parseValue(value.v);
  if (value.v.slice(inside.end).trim()) throw new Error('not a component');
  return inside.value;
}

const hasMacro = (text: string) => macroProblem(text) === undefined;

function detectInJson(source: string, type: Type, schema: Schema): Found[] {
  // Tolerates errors elsewhere in the file, so the rest stays editable.
  const errors: jsonc.ParseError[] = [];
  const root = jsonc.parseTree(source, errors);
  if (!root) return [];
  return schema.find(fromJson(root, source), type).map(spot => {
    const { path, value, lines } = spot;
    const [start, end] = value.at!;
    const broken = errors.some(e => e.offset + e.length > start && e.offset < end);
    return { label: path, start, end, lineStart: start, lineEnd: end, inline: false, lines: !!lines, quoted: !!spot.quoted, runs: broken ? undefined : read(value, spot, schema.definitions.version) };
  });
}

function fromJson(node: jsonc.Node, source: string): Value {
  const at: [number, number] = [node.offset, node.offset + node.length];
  switch (node.type) {
    case 'object':
      return {
        t: 'object', at,
        entries: (node.children ?? []).filter(p => p.children?.length === 2).map(p => [p.children![0].value, fromJson(p.children![1], source)]),
      };
    case 'array': return { t: 'list', at, items: (node.children ?? []).map(c => fromJson(c, source)) };
    case 'string': return { t: 'string', at, v: node.value };
    default: return { t: 'raw', at, raw: source.slice(...at) };
  }
}

interface Line { text: string; /** File offset of each character, plus one past the end. */ map: number[] }

/** Joins lines that end in a backslash, the way the game does. */
function* logicalLines(source: string): Generator<Line> {
  let text = '';
  let map: number[] = [];
  let offset = 0;
  let joining: boolean = false;
  for (const piece of source.split('\n')) {
    const body = piece.replace(/\r$/, '');
    const skip: number = joining ? body.length - body.trimStart().length : 0;
    const visible = body.trimEnd();
    joining = visible.endsWith('\\') && visible.length > skip;
    const stop = joining ? visible.length - 1 : body.length;
    for (let i = skip; i < stop; i++) {
      text += body[i];
      map.push(offset + i);
    }
    if (!joining) {
      map.push(offset + body.length);
      yield { text, map };
      text = '';
      map = [];
    }
    offset += piece.length + 1;
  }
}
