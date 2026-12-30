/** A dialog as the screen of the game shows it: every text read, every default filled in. */
import { full, short } from '../item/core/data.ts';
import { js, spans, type Span } from '../item/core/look.ts';
import type { Val } from '../item/core/value.ts';

type P = (string | number)[];
type Lang = Record<string, string>;
export interface Btn { path: P; label: Span[]; tooltip?: Span[]; width: number; /** What a click does; none closes the dialog alone. */ action?: any }
export type BodyPart =
  | { kind: 'message'; path: P; text: Span[]; width: number }
  | { kind: 'item'; path: P; item: { id: string; count: number; components: any }; width: number; height: number; decorations: boolean; tooltip: boolean; description?: { text: Span[]; width: number } };
export type InputPart = { path: P; key: string } & (
  | { kind: 'text'; label?: Span[]; width: number; initial: string; max: number; /** Of a field of several lines. */ height?: number; lines?: number }
  | { kind: 'boolean'; label: Span[]; initial: boolean; on: string; off: string }
  | { kind: 'single_option'; label: Span[]; labelled: boolean; width: number; options: { id: string; display: Span[] }[]; initial: number }
  | { kind: 'number_range'; label: Span[]; format: string; width: number; start: number; end: number; step?: number; initial?: number });
export interface Scene {
  title: Span[];
  body: BodyPart[];
  inputs: InputPart[];
  /** Buttons under the inputs, in columns. */
  grid?: { columns: number; buttons: Btn[] };
  /** Buttons at the bottom; without them the dialog reaches further down. */
  footer: Btn[];
  escape: boolean;
  after: 'close' | 'none' | 'wait_for_response';
  /** What ESC does beside closing it. */
  cancel?: any;
}

const int = (v: unknown, or: number, least = 1, most = 1024) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(most, Math.max(least, Math.trunc(v))) : or);
const flag = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : or);
const str = (v: unknown, or = '') => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : or);
const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const listOf = (v: unknown): any[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);

/** `dialogs`: those that an ID, a tag or a list of them names. */
export async function sceneOf(json: Val | undefined, lang: Lang, dialogs: (ref: unknown) => Promise<{ id: string; json?: any }[]>): Promise<Scene> {
  const d: any = isObject(js(json)) ? js(json) : {};
  const text = (v: unknown): Span[] => spans(v, lang, {}, 1);
  const button = (v: any, path: P): Btn => ({ path, label: text(v?.label), ...(v?.tooltip === undefined ? {} : { tooltip: text(v.tooltip) }), width: int(v?.width, 150), action: v?.action });
  const one = (key: string) => (isObject(d[key]) ? [button(d[key], [key])] : []);
  const inList = (key: string, i: number): P => (Array.isArray(d[key]) ? [key, i] : [key]);

  const body: BodyPart[] = [];
  listOf(d.body).forEach((b, i) => {
    const path = inList('body', i);
    if (!isObject(b)) return;
    if (short(str(b.type)) === 'item') {
      const it = typeof b.item === 'string' ? { id: b.item } : isObject(b.item) ? b.item : {};
      const de = b.description;
      const plain = isObject(de) && 'contents' in de;
      body.push({
        kind: 'item', path, item: { id: full(str(it.id, 'air')), count: int(it.count, 1, 1, 99), components: isObject(it.components) ? it.components : {} },
        width: int(b.width, 16, 1, 256), height: int(b.height, 16, 1, 256), decorations: flag(b.show_decorations, true), tooltip: flag(b.show_tooltip, true),
        ...(de === undefined ? {} : { description: { text: text(plain ? de.contents : de), width: plain ? int(de.width, 200) : 200 } }),
      });
    } else if (short(str(b.type)) === 'plain_message') body.push({ kind: 'message', path, text: text(b.contents), width: int(b.width, 200) });
  });

  const inputs: InputPart[] = [];
  listOf(d.inputs).forEach((x, i) => {
    if (!isObject(x)) return;
    const base = { path: inList('inputs', i), key: str(x.key) };
    const width = int(x.width, 200);
    switch (short(str(x.type))) {
      case 'text': {
        const m = isObject(x.multiline) ? x.multiline : undefined;
        inputs.push({
          ...base, kind: 'text', width, initial: str(x.initial), max: int(x.max_length, 32, 1, 2 ** 31 - 1), ...(flag(x.label_visible, true) ? { label: text(x.label) } : {}),
          // As high as its lines, or as four of them.
          ...(m ? { height: int(m.height, Math.min(512, int(m.max_lines, 4, 1, 10000) * 9 + 8), 1, 512), lines: typeof m.max_lines === 'number' ? m.max_lines : undefined } : {}),
        });
        break;
      }
      case 'boolean': inputs.push({ ...base, kind: 'boolean', label: text(x.label), initial: flag(x.initial, false), on: str(x.on_true, 'true'), off: str(x.on_false, 'false') }); break;
      case 'single_option': {
        const options = listOf(x.options).map((o) => (isObject(o) ? { id: str(o.id), display: o.display === undefined ? [{ text: str(o.id) }] : text(o.display), initial: flag(o.initial, false) } : { id: str(o), display: [{ text: str(o) }], initial: false }));
        inputs.push({ ...base, kind: 'single_option', width, label: text(x.label), labelled: flag(x.label_visible, true), options: options.map(({ id, display }) => ({ id, display })), initial: Math.max(0, options.findIndex((o) => o.initial)) });
        break;
      }
      case 'number_range':
        inputs.push({
          ...base, kind: 'number_range', width, label: text(x.label), format: lang[str(x.label_format, 'options.generic_value')] ?? str(x.label_format, '%s: %s'), start: Number(x.start) || 0, end: Number(x.end) || 0,
          ...(typeof x.step === 'number' && x.step > 0 ? { step: x.step } : {}), ...(typeof x.initial === 'number' ? { initial: x.initial } : {}),
        });
    }
  });

  const kind = short(str(d.type));
  const columns = int(d.columns, 2, 1, 1000);
  let grid: Scene['grid'], footer: Btn[] = [], cancel: any = d.exit_action?.action;
  if (kind === 'notice') { footer = d.action === undefined ? [{ path: ['action'], label: text({ translate: 'gui.ok' }), width: 150 }] : one('action'); cancel = d.action?.action; }
  else if (kind === 'confirmation') { footer = [...one('yes'), ...one('no')]; cancel = d.no?.action; }
  else {
    footer = one('exit_action');
    const width = int(d.button_width, 150);
    if (kind === 'multi_action') grid = { columns, buttons: listOf(d.actions).map((x, i) => button(x, inList('actions', i))) };
    else if (kind === 'dialog_list') {
      grid = { columns, buttons: (await dialogs(d.dialogs)).map((x) => ({ path: ['dialogs'], label: x.json ? text(x.json.external_title ?? x.json.title) : [{ text: x.id }], width, action: { type: 'show_dialog', dialog: x.id } })) };
    } else if (kind === 'server_links') {
      // The server says which ones: two that it may have.
      grid = { columns, buttons: ['website', 'support'].map((k, i) => ({ path: ['actions', i], label: [{ text: lang[`known_server_link.${k}`] ?? k }], width, action: { type: 'open_url', url: `https://…/${k}` } })) };
    }
  }
  return { title: text(d.title), body, inputs, grid, footer, escape: flag(d.can_close_with_escape, true), after: (['none', 'wait_for_response'] as const).find((a) => a === str(d.after_action)) ?? 'close', cancel };
}

/** All text of a scene, for the characters that have to be drawn. */
export function lettersOf(s: Scene): string {
  const out: string[] = [];
  const walk = (v: unknown, key = '') => {
    if (typeof v === 'string') { if (key === 'text' || key === 'format' || key === 'initial') out.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (isObject(v)) for (const [k, x] of Object.entries(v)) if (k !== 'components' && k !== 'action') walk(x, k);
  };
  walk(s);
  return out.join('');
}
