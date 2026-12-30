/**
 * A dialog as the parts it is made of (title, body, inputs, buttons), how they change, and what the game would not say
 * about it. Nothing of the page or VS Code here.
 */
import { short, written } from '../item/core/data.ts';
import type { Issue, Ref } from '../item/core/engine.ts';
import { tr } from '../item/core/i18n.ts';
import { isMacroName, macroProblem } from '../text/macros.ts';
import { clone, get, isObj, isRaw, items, num, RAW, set, type Obj, type Path, type Val } from '../item/core/value.ts';

export const SINCE = '1.21.6';
export const KINDS = ['notice', 'confirmation', 'multi_action', 'dialog_list', 'server_links'] as const;
export type Kind = (typeof KINDS)[number];
export const BODIES = ['plain_message', 'item'] as const;
export const INPUTS = ['text', 'boolean', 'single_option', 'number_range'] as const;

const at = (p: string): Ref => ({ n: { k: 'ref', p: '::java::data::dialog::' + p }, e: {} });
export const refs = { dialog: at('Dialog'), body: at('body::DialogBody'), input: at('input::InputControl'), button: at('Button'), action: at('action::ClickAction') };

export const typeOf = (v: Val | undefined): string | undefined => (isObj(v) && typeof v.type === 'string' ? short(v.type) : undefined);
export const kindOf = (d: Val | undefined): Kind | undefined => KINDS.find((k) => k === typeOf(d));

export type PartKind = 'dialog' | 'title' | 'body' | 'input' | 'button' | 'dialogs';
export interface Part { kind: PartKind; path: Path; /** One of a list, which can be moved and copied. */ listed?: boolean; /** The game needs it. */ needed?: boolean }

/** What the dialog has, in the order the game shows it. */
export function partsOf(d: Val | undefined): Part[] {
  if (!isObj(d)) return [];
  const out: Part[] = [{ kind: 'dialog', path: [], needed: true }, { kind: 'title', path: ['title'], needed: true }];
  const list = (kind: PartKind, key: string, needed = false) => {
    const l = items(d[key]);
    if (l) l.forEach((_, i) => out.push({ kind, path: [key, i], listed: true, needed: needed && l.length === 1 }));
    else if (d[key] !== undefined) out.push({ kind, path: [key] });
  };
  list('body', 'body');
  list('input', 'inputs');
  const one = (key: string, needed = false) => { if (d[key] !== undefined || needed) out.push({ kind: 'button', path: [key], needed }); };
  switch (kindOf(d)) {
    case 'notice': one('action'); break;
    case 'confirmation': one('yes', true); one('no', true); break;
    case 'multi_action': list('button', 'actions', true); one('exit_action'); break;
    case 'dialog_list': out.push({ kind: 'dialogs', path: ['dialogs'], needed: true }); one('exit_action'); break;
    // Its links are those of the server; the page shows examples in their place.
    case 'server_links': list('button', 'actions'); one('exit_action'); break;
  }
  return out;
}

// ---- new parts --------------------------------------------------------------------------------------------

const translated = (key: string): Val => ({ translate: key });
/** `n`: which one it is, for a key no other input has. */
export function newPart(type: string, label: string, d?: Val): Val {
  const keys = new Set((items(get(d, ['inputs'])) ?? []).map((x) => (isObj(x) ? x.key : undefined)));
  let n = 1;
  while (keys.has(`input_${n}`)) n++;
  const key = `input_${n}`;
  switch (type) {
    case 'plain_message': return { type: written(type), contents: label };
    case 'item': return { type: written(type), item: { id: written('stone') } };
    case 'text': return { type: written(type), key, label };
    case 'boolean': return { type: written(type), key, label };
    case 'single_option': return { type: written(type), key, label, options: [{ id: '1', display: '1', initial: true }, { id: '2', display: '2' }] };
    case 'number_range': return { type: written(type), key, label, start: 1, end: 10, step: 1 };
    default: return { label };
  }
}

export function newDialog(kind: Kind, title: string, button: string): Val {
  return changeKind({ type: written('notice'), title }, kind, button);
}

/** The dialog as another type: its title, body and inputs stay, and its buttons where the new type has a place for them. */
export function changeKind(d: Val, kind: Kind, button: string): Val {
  if (!isObj(d)) return d;
  const { type: _t, action, yes, no, actions, exit_action, columns, button_width, dialogs, ...base } = d;
  const main = [action, yes, ...(items(actions) ?? [])].filter((x): x is Val => x !== undefined);
  const exit = exit_action ?? no;
  const lists: Obj = { ...(columns === undefined ? {} : { columns }), ...(exit === undefined ? {} : { exit_action: exit }) };
  const own: Obj = kind === 'notice' ? (main.length ? { action: main[0] } : {})
    : kind === 'confirmation' ? { yes: main[0] ?? { label: translated('gui.yes') }, no: exit ?? main[1] ?? { label: translated('gui.no') } }
    : kind === 'multi_action' ? { actions: main.length ? main : [{ label: button }], ...lists }
    : { ...(kind === 'dialog_list' ? { dialogs: dialogs ?? [] } : {}), ...(button_width === undefined ? {} : { button_width }), ...lists };
  // The game asks for a title; it may be empty.
  return { type: written(kind), ...(base.title === undefined ? { title: '' } : {}), ...base, ...own };
}

/** Puts a part at the end of its list; a body written alone becomes a list with it. Answers where it is. */
export function add(d: Val, key: 'body' | 'inputs' | 'actions', v: Val): { json: Val; path: Path } {
  const old = get(d, [key]);
  const list = items(old) ?? (old === undefined ? [] : [old]);
  return { json: set(d, [key], [...list, v]), path: [key, list.length] };
}
/** Without a part. A list that is empty then goes too, unless the game needs it. */
export function remove(d: Val, path: Path): Val {
  const next = set(d, path, undefined);
  const list = path.length === 2 ? items(get(next, [path[0]])) : undefined;
  return list && !list.length && path[0] !== 'actions' ? set(next, [path[0]], undefined) : next;
}
export function move(d: Val, key: string, from: number, to: number): Val {
  const list = [...(items(get(d, [key])) ?? [])];
  if (from === to || !(from in list) || to < 0 || to >= list.length) return d;
  const [x] = list.splice(from, 1);
  list.splice(to, 0, x);
  return set(d, [key], list);
}
export function duplicate(d: Val, key: string, i: number): Val {
  const list = [...(items(get(d, [key])) ?? [])];
  let copy = clone(list[i]);
  // Two inputs of one key would be one.
  if (key === 'inputs' && isObj(copy) && typeof copy.key === 'string') {
    const keys = new Set(list.map((x) => (isObj(x) ? x.key : undefined)));
    const base = copy.key.replace(/_\d+$/, '');
    let n = 2;
    while (keys.has(`${base}_${n}`)) n++;
    copy = { ...copy, key: `${base}_${n}` };
  }
  list.splice(i + 1, 0, copy);
  return set(d, [key], list);
}

// ---- macros -----------------------------------------------------------------------------------------------

/** Letters and digits of any script, and _, as the game takes them. */
export const MACRO = /\$\(([\p{L}\p{N}_]*)\)/gu;
export const macrosOf = (s: string) => [...s.matchAll(MACRO)].map((m) => m[1]);
export interface Macro { name: string; path: Path; /** In a command template, where the inputs of the dialog fill it. */ template: boolean; /** Not in a string: it stands for a value. */ bare: boolean }
/** Where $(name) stands. */
export function macros(v: Val | undefined, path: Path = [], owner?: Obj): Macro[] {
  if (typeof v === 'string') {
    const template = path.at(-1) === 'template' && typeOf(owner) === 'dynamic/run_command';
    return macrosOf(v).map((name) => ({ name, path, template, bare: false }));
  }
  if (isRaw(v)) return macrosOf(v[RAW]).map((name) => ({ name, path, template: false, bare: true }));
  const list = items(v);
  if (list) return list.flatMap((x, i) => macros(x, [...path, i]));
  return isObj(v) ? Object.entries(v).flatMap(([k, x]) => macros(x, [...path, k], v)) : [];
}
/** Whether the function has something to fill in it; what is in a template is for the inputs. */
export const ownMacros = (v: Val | undefined) => macros(v).some((m) => !m.template);
/** Whether a line has to be a macro line (start with $) for what was written now. What was there before stays as it was. */
export function needsMacro(before: Val | undefined, now: Val): boolean {
  const own = (v: Val | undefined) => macros(v).filter((m) => !m.template);
  const had = new Set(own(before).map((m) => m.name));
  return own(now).some((m) => m.bare || !had.has(m.name));
}

// ---- what is wrong ----------------------------------------------------------------------------------------

/** What the definitions cannot say. `command`: it is in a function; `macro`: in a line of it that starts with $. */
export function problems(d: Val | undefined, where: { command: boolean; macro: boolean }): Issue[] {
  if (!isObj(d)) return [];
  const out: Issue[] = [];
  const say = (path: Path, severity: 'error' | 'warning', message: string, fixes?: Issue['fixes']) => out.push({ path, severity, code: 'dialog', message, fixes });
  const inputs = items(d.inputs) ?? [];
  const keys = new Map<string, number>();
  inputs.forEach((x, i) => {
    if (!isObj(x)) return;
    const p: Path = ['inputs', i];
    if (typeof x.key === 'string' && !macrosOf(x.key).length && (!x.key || !isMacroName(x.key))) say([...p, 'key'], 'error', tr('dialog.badKey'));
    if (typeof x.key === 'string' && x.key) {
      if (keys.has(x.key)) say([...p, 'key'], 'warning', tr('dialog.sameKey', x.key));
      keys.set(x.key, i);
    }
    if (typeOf(x) === 'text' && typeof x.initial === 'string' && !macrosOf(x.initial).length) {
      const most = x.max_length === undefined ? 32 : num(x.max_length);
      if (most !== undefined && x.initial.length > most) say([...p, 'initial'], 'error', tr('dialog.initialTooLong', x.initial.length, most), [{ title: tr('dialog.raiseTo', x.initial.length), ops: [{ path: [...p, 'max_length'], value: x.initial.length }] }]);
    }
    if (typeOf(x) === 'single_option' && (items(x.options) ?? []).filter((o) => isObj(o) && (o.initial === true || num(o.initial) === 1)).length > 1) say([...p, 'options'], 'error', tr('dialog.oneInitial'));
    if (typeOf(x) === 'number_range') {
      const [a, b, i0] = [num(x.start), num(x.end), num(x.initial)];
      if (a !== undefined && b !== undefined && i0 !== undefined && (i0 < Math.min(a, b) || i0 > Math.max(a, b))) say([...p, 'initial'], 'error', tr('dialog.initialOutside', a, b));
    }
  });
  const all = macros(d), filledByFunction = where.command && where.macro;
  const look = (v: Val | undefined, path: Path) => {
    items(v)?.forEach((x, i) => look(x, [...path, i]));
    if (!isObj(v)) return;
    const type = typeOf(v);
    if (type === 'dynamic/run_command' && typeof v.template === 'string') {
      // The game cannot load a dialog with such a template.
      const bad = macroProblem(v.template), at: Path = [...path, 'template'];
      if (bad?.kind === 'unterminated') say(at, 'error', tr('dialog.templateOpen'));
      else if (bad?.kind === 'name') say(at, 'error', tr('dialog.templateName', bad.name));
      else if (bad?.kind === 'none' && v.template) say(at, 'error', tr('dialog.templateNone'), [{ title: tr('dialog.usePlain'), ops: [{ path, value: { type: written('run_command'), command: v.template } }] }]);
    }
    if ((type === 'open_url' || v.action === 'open_url') && typeof v.url === 'string' && !macrosOf(v.url).length && !/^https?:\/\/[^\s/]/i.test(v.url)) say([...path, 'url'], 'error', tr('dialog.badUrl'));
    for (const [k, x] of Object.entries(v)) look(x, [...path, k]);
  };
  look(d, []);
  for (const m of all) {
    if (m.template) {
      // The macro of the function comes first, and leaves nothing for the inputs.
      if (filledByFunction) say(m.path, 'error', tr('dialog.templateInMacro', `$(${m.name})`));
      else if (!keys.has(m.name)) say(m.path, 'warning', tr('dialog.noSuchInput', m.name));
    } else if (typeOf(get(d, m.path.slice(0, -1))) === 'run_command' && keys.has(m.name) && !filledByFunction) {
      const p = m.path.slice(0, -1), old = get(d, p) as Obj;
      say(m.path, 'warning', tr('dialog.needsTemplate', `$(${m.name})`), [{ title: tr('dialog.useTemplate'), ops: [{ path: p, value: { type: written('dynamic/run_command'), template: old.command ?? '' } }] }]);
    } else if (!where.command) say(m.path, 'warning', tr('dialog.noMacroInJson', `$(${m.name})`));
  }
  return out;
}

// ---- trying it out ----------------------------------------------------------------------------------------

/** What an input sends: put into the command as text, and as a value of a payload. */
export interface Sent { text: string; value: string | number }
/** As the game puts text in a template: what would end a string is escaped. */
export const escaped = (s: string) => s.replace(/[\\'"]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
export const fillTemplate = (template: string, sent: Record<string, Sent>) => template.replace(MACRO, (_, name: string) => sent[name]?.text ?? '');
