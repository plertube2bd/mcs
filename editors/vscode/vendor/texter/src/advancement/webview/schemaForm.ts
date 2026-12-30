/**
 * A form drawn from a schema (shared/schema.ts), so that conditions are set as they look, not typed as JSON.
 * Set fields show as rows (nested ones as indented blocks); fields not set yet are chips "+ name" under them.
 * Every control reads and writes the live value by its path, so that edits to siblings never undo each other.
 */
import { FILE, isId, LINKS } from '../../erLinks.ts';
import { L, raw, type Text } from '../core/texts.ts';
import { formatRange, isObject, type Json } from '../core/model.ts';
import { caseValue, defaultOf, inVersion, makeChoice, predicateRoot, resolve, type Choice, type F, type Path, type PredicateRoot, type S } from '../core/schema.ts';
import { datalist, h, t, tr } from './ui.ts';

export interface FormContext {
  version: string;
  registries: Record<string, string[]>;
  /** The live value at a path. */
  get(path: Path): Json | undefined;
  /** Writes a value; `structural` when the form must be drawn again (fields added or removed). */
  set(path: Path, value: Json | undefined, structural: boolean): void;
  /** Opens the conditions at a path in the predicate editor, or exact components in the item component editor. */
  editPredicate?(path: Path, root: PredicateRoot): void;
  /** Opens the tag that is named at a path in the tag editor. */
  editTag?(path: Path, registry: string, tag: string): void;
}

/** Fields of the sub-predicate map of 26.2 may be written with or without minecraft:. */
function actualKey(obj: Json | undefined, key: string): string {
  if (isObject(obj) && !(key in obj) && ('minecraft:' + key) in obj) return 'minecraft:' + key;
  return key;
}

const isBlock = (s: S, ctx: FormContext): boolean => {
  const r = resolve(s, ctx.version);
  return ['struct', 'map', 'list', 'choice', 'dispatch', 'json', 'free'].includes(r.k);
};

/** Choices drawn as JSON by the person, by path; kept while the page is open. */
const asJson = new Set<string>();

function removeButton(onclick: () => void) {
  return h('button', { type: 'button', class: 'sf-x', title: t('advancement.delete'), 'aria-label': t('advancement.delete'), onclick }, '×');
}

function label(key: string, docText?: Text) {
  return h('span', { class: 'sf-label', title: docText ? tr(docText) : key }, key, docText ? h('span', { class: 'sf-doc' }, tr(docText)) : null);
}

/** One field of a struct, or one entry of a map. */
function fieldRow(ctx: FormContext, path: Path, key: string, s: S, docText: Text | undefined, removable: boolean): HTMLElement {
  const x = removable ? removeButton(() => ctx.set(path, undefined, true)) : null;
  if (isBlock(s, ctx)) {
    return h('div', { class: 'sf-block' },
      h('div', { class: 'sf-head' }, label(key, docText), x),
      h('div', { class: 'sf-body' }, render(s, path, ctx)));
  }
  return h('div', { class: 'sf-row' }, label(key, docText), h('div', { class: 'sf-control' }, render(s, path, ctx)), x);
}

/** Chips for the fields that can be added. */
function addChips(entries: { key: string; add: () => void; doc?: Text }[]) {
  if (!entries.length) return null;
  return h('div', { class: 'sf-chips' }, entries.map(e => h('button', { type: 'button', class: 'sf-chip', title: e.doc ? tr(e.doc) : e.key, onclick: e.add }, '+ ' + e.key)));
}

function structFields(fields: F[], path: Path, ctx: FormContext, own: string[] = []): HTMLElement[] {
  const value = ctx.get(path);
  const shown = fields.filter(x => inVersion(ctx.version, x));
  const rows: HTMLElement[] = [];
  const absent: { key: string; add: () => void; doc?: Text }[] = [];
  for (const fd of shown) {
    const key = actualKey(value, fd.key);
    const present = isObject(value) && key in value;
    if (present || fd.required) rows.push(fieldRow(ctx, [...path, key], fd.key, fd.s, fd.doc, !fd.required));
    else absent.push({ key: fd.key, doc: fd.doc, add: () => ctx.set([...path, fd.key], defaultOf(fd.s, ctx.version), true) });
  }
  // Keys the schema does not know stay, shown as they are.
  if (isObject(value)) {
    const known = new Set([...own, ...shown.flatMap(x => [x.key, 'minecraft:' + x.key])]);
    for (const k of Object.keys(value)) if (!known.has(k)) rows.push(fieldRow(ctx, [...path, k], k, { k: 'json' }, undefined, true));
  }
  const chips = addChips(absent);
  return chips ? [...rows, chips] : rows;
}

/** The field of an ID with the way to the tag editor while there is a tag in it; `seen`: what is in it is another now. */
function withTag(input: HTMLInputElement, path: Path, registry: string, tags: 'marked' | 'bare' | undefined, ctx: FormContext): { box: HTMLElement; seen: () => void } {
  const link = LINKS[registry];
  if (!ctx.editTag || (!tags && !link)) return { box: input, seen: () => {} };
  const file = link && tags !== 'bare' && h('button', { type: 'button', class: 'secondary textER', title: t('advancement.editInTip'), onclick: () => { const v = input.value.trim(); if (isId(v)) ctx.editTag?.(path, FILE + registry, v.includes(':') ? v : 'minecraft:' + v); } }, t('advancement.editIn', link.name));
  if (!tags) { const seen = () => { if (file) file.hidden = !isId(input.value.trim()); }; seen(); return { box: h('div', { class: 'sf-tag' }, input, ...(file ? [file] : [])), seen }; }
  const tag = () => { const m = /^(#?)(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/.exec(input.value.trim()); return m && (m[1] || tags === 'bare') ? `${m[2] ?? 'minecraft'}:${m[3]}` : undefined; };
  const button = h('button', { type: 'button', class: 'secondary textER', title: t('advancement.editInTagERTip'), onclick: () => { const id = tag(); if (id) ctx.editTag?.(path, registry, id); } }, t('advancement.editInTagER')), seen = () => { button.hidden = !tag(); if (file) file.hidden = !isId(input.value.trim()); };
  seen();
  return { box: h('div', { class: 'sf-tag' }, input, button, ...(file ? [file] : [])), seen };
}

export function render(s: S, path: Path, ctx: FormContext): HTMLElement {
  const root = ctx.editPredicate && predicateRoot(s, ctx.get(path), ctx.version);
  // Conditions are edited in the predicate editor alone; their ID or JSON can be written here too.
  const exact = root === 'exact';
  const inEditor = root && h('button', { type: 'button', class: 'secondary textER', title: exact ? t('advancement.editInItemComponentERTip') : t('advancement.editInPredicatERTip'), onclick: () => ctx.editPredicate?.(path, root) },
    exact ? t('advancement.editInItemComponentER') : t('advancement.editInPredicatER'));
  const r = resolve(s, ctx.version);
  if (inEditor && r.k !== 'choice') return inEditor;
  const value = ctx.get(path);
  switch (r.k) {
    case 'struct':
      return h('div', { class: 'sf-struct' }, ...structFields(r.fields, path, ctx));

    case 'dispatch': {
      // Loot conditions said `condition` before 26.3 and `type` since: offer to move a value written the old way.
      const legacy = r.key === 'type' ? 'condition' : r.key === 'condition' ? 'type' : undefined;
      if (legacy && isObject(value) && !(r.key in value) && typeof value[legacy] === 'string') {
        const fix = h('button', { type: 'button', class: 'sf-fix', onclick: () => {
          const v = ctx.get(path);
          if (!isObject(v)) return;
          const next: { [k: string]: Json } = { [r.key]: v[legacy] };
          for (const [k, x] of Object.entries(v)) if (k !== legacy) next[k] = x;
          ctx.set(path, next, true);
        } }, t('advancement.changeKey', legacy, r.key));
        return h('div', { class: 'sf-struct' }, h('div', { class: 'problems' }, t('advancement.versionUsesKey', r.key)), fix, render({ k: 'json' }, path, ctx));
      }
      const type = isObject(value) && typeof value[r.key] === 'string' ? value[r.key] as string : '';
      const bare = (id: string) => id.replace(/^minecraft:/, '');
      const known = r.cases.find(c => bare(c.id) === bare(type));
      const select = h('select', { class: 'sf-select' },
        ...(known || !type ? [] : [h('option', { value: type }, type)]),
        ...r.cases.map(c => h('option', { value: c.id, selected: known === c }, bare(c.id))));
      select.value = known?.id ?? type;
      select.addEventListener('change', () => {
        const c = r.cases.find(x => x.id === select.value);
        ctx.set(path, c ? caseValue(r.key, c, ctx.version) : { [r.key]: select.value }, true);
      });
      return h('div', { class: 'sf-struct' },
        h('div', { class: 'sf-row' }, label(r.key), h('div', { class: 'sf-control' }, select)),
        ...(known ? structFields(known.fields, path, ctx, [r.key]) : [render({ k: 'json' }, path, ctx)]));
    }

    case 'map': {
      const obj = isObject(value) ? value : {};
      const keys = Object.keys(obj);
      const bare = (k: string) => k.replace(/^minecraft:/, '');
      const has = (k: string) => keys.some(x => bare(x) === bare(k));
      const valueFor = (k: string) => (r.valueFor ? r.valueFor(k, ctx.version) : r.value);
      const docOf = (k: string): Text | undefined => { const d = r.docOf?.(k); return d ? raw(d) : undefined; };
      const rows = keys.map(k => fieldRow(ctx, [...path, k], bare(k), valueFor(k), docOf(k), true));
      const add = (k: string) => { if (k && !has(k)) ctx.set([...path, k], defaultOf(valueFor(k), ctx.version), true); };
      // The usual keys as chips, as the fields of a struct are.
      // Names of the project (scoreboard objectives, …) are not IDs: no minecraft: before them. They are suggested in the field below.
      const names = r.keyRegistry?.startsWith('%') ?? false;
      const chips = addChips((r.chips ?? []).filter(k => !has(k)).map(k => ({ key: bare(k), add: () => add(k), doc: docOf(k) })));
      // Others by name; with chips for all of them, nothing else is needed.
      const all = r.keyOptions ?? (r.keyRegistry ? ctx.registries[r.keyRegistry] ?? [] : []);
      const more = r.chips && r.keyOptions?.length && r.keyOptions.every(k => r.chips!.includes(k)) ? null : (() => {
        const free = all.filter(k => !has(k));
        const input = h('input', { type: 'text', class: 'sf-input mono', placeholder: '+ ' + tr(r.keyLabel) + '…', spellcheck: 'false', list: datalist((r.keyRegistry ?? 'mapkeys') + '-free', free) });
        const go = () => {
          const k = input.value.trim();
          if (!k) return;
          add(r.keyRegistry && !names && !k.includes(':') ? 'minecraft:' + k : k);
        };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        // Picking from the list adds at once.
        input.addEventListener('change', () => { if (free.includes(input.value.trim())) go(); });
        // As misode adds them: the name, then ⊕.
        const plus = h('button', { type: 'button', class: 'sf-plus', title: t('advancement.addKey'), 'aria-label': t('advancement.addKey'), onclick: go }, '+');
        return h('div', { class: 'sf-addkey' }, input, plus);
      })();
      return h('div', { class: 'sf-struct' }, ...rows, chips, more);
    }

    case 'enum': {
      const select = h('select', { class: 'sf-select' });
      const known = r.values.some(x => x.value === value);
      if (!known && value !== undefined) select.append(h('option', { value: '__current' }, JSON.stringify(value)));
      r.values.forEach((x, i) => select.append(h('option', { value: String(i), title: x.doc ?? '' }, String(x.value))));
      select.value = known ? String(r.values.findIndex(x => x.value === value)) : '__current';
      select.addEventListener('change', () => { const x = r.values[Number(select.value)]; if (x) ctx.set(path, x.value, false); });
      return select;
    }

    case 'list': {
      const items = Array.isArray(value) ? value : [];
      const rows = items.map((_, i) => {
        const x = removeButton(() => {
          const next = [...((ctx.get(path) as Json[] | undefined) ?? [])];
          next.splice(i, 1);
          ctx.set(path, next, true);
        });
        if (isBlock(r.of, ctx)) return h('div', { class: 'sf-block' }, h('div', { class: 'sf-head' }, h('span', { class: 'sf-index' }, String(i)), x), h('div', { class: 'sf-body' }, render(r.of, [...path, i], ctx)));
        return h('div', { class: 'sf-row' }, h('span', { class: 'sf-index' }, String(i)), h('div', { class: 'sf-control' }, render(r.of, [...path, i], ctx)), x);
      });
      const add = h('button', { type: 'button', class: 'sf-add', onclick: () => ctx.set(path, [...items, defaultOf(r.of, ctx.version)], true) }, '+ ' + tr(L('advancement.addItem')));
      return h('div', { class: 'sf-list' }, ...rows, add);
    }

    case 'choice': {
      const where = JSON.stringify(path);
      const jsonOption = r.options.find(o => 'raw' in o.label && o.label.raw === 'JSON');
      // JSON, once chosen, stays: the value it holds ({} at first) may fit another tab as well.
      const active = (jsonOption && asJson.has(where) ? jsonOption : undefined) ?? r.options.find(o => o.test(value)) ?? r.options[r.options.length - 1];
      const tabs = h('div', { class: 'sf-seg' }, r.options.map((o: Choice) => h('button', {
        type: 'button', class: 'sf-segbtn', 'aria-pressed': String(o === active),
        onclick: () => {
          if (o === active) return;
          if (o === jsonOption) asJson.add(where); else asJson.delete(where);
          // What there is stays when it fits the tab (to JSON, or from JSON back to the tab of an object): nothing is lost.
          // As it is now: what was typed since the form was drawn too.
          const now = ctx.get(path);
          ctx.set(path, now !== undefined && (o === jsonOption || o.test(now)) ? now : makeChoice(o, ctx.version), true);
        },
      }, tr(o.label))));
      if (inEditor && active !== jsonOption) return h('div', { class: 'sf-choice' }, tabs, inEditor);
      const sub = (active.sub ?? []).map(p => (/^\d+$/.test(p) ? Number(p) : p));
      // Where one or a list may be given, one more makes a list of what is there and a new one.
      const listOption = r.options.find(o => !('raw' in o.label && o.label.raw === 'JSON') && resolve(o.s, ctx.version).k === 'list');
      const listOf = listOption ? resolve(listOption.s, ctx.version) : undefined;
      const more = listOption && active !== listOption && listOf?.k === 'list' && value !== undefined
        ? h('button', { type: 'button', class: 'sf-add', onclick: () => {
          const cur = ctx.get(path);
          ctx.set(path, [cur ?? defaultOf(listOf.of, ctx.version), defaultOf(listOf.of, ctx.version)], true);
        } }, '+ ' + tr(L('advancement.addItemAsA')))
        : null;
      return h('div', { class: 'sf-choice' }, tabs, render(active.s, [...path, ...sub], ctx), more);
    }

    case 'bool': {
      const seg = h('div', { class: 'sf-seg' });
      for (const b of [false, true]) seg.append(h('button', {
        type: 'button', class: 'sf-segbtn' + (value === b ? (b ? ' on' : ' off') : ''), 'aria-pressed': String(value === b),
        onclick: () => ctx.set(path, b, true),
      }, b ? 'True' : 'False'));
      return seg;
    }

    case 'string': {
      if (r.options) {
        const select = h('select', { class: 'sf-select' },
          ...(typeof value === 'string' && !r.options.includes(value) ? [h('option', { value }, value)] : []),
          ...r.options.map(o => h('option', { value: o }, o)));
        select.value = typeof value === 'string' ? value : r.options[0];
        select.addEventListener('change', () => ctx.set(path, select.value, false));
        return select;
      }
      const input = h('input', { type: 'text', class: 'sf-input mono', value: typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value), spellcheck: 'false',
        list: r.registry ? datalist(r.registry, ctx.registries[r.registry] ?? []) : undefined, placeholder: r.placeholder ?? (r.registry && !r.registry.startsWith('%') ? 'minecraft:…' : '') });
      const { box, seen } = withTag(input, path, r.registry ?? '', r.tags, ctx);
      input.addEventListener('input', () => { ctx.set(path, input.value.trim(), false); seen(); });
      return box;
    }

    case 'ids': {
      const text = Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '';
      const list = [...(ctx.registries[r.registry] ?? []), ...(r.tags ? ctx.registries['tag/' + r.registry] ?? [] : [])];
      const input = h('input', { type: 'text', class: 'sf-input mono', value: text, spellcheck: 'false', list: datalist(r.registry + (r.tags ? '+tags' : ''), list),
        placeholder: tr(L('advancement.iDTagOrSeveral')) });
      let again = () => {};
      input.addEventListener('input', () => {
        const parts = input.value.split(',').map(x => x.trim()).filter(Boolean);
        ctx.set(path, parts.length === 0 ? '' : parts.length === 1 ? parts[0] : parts, false);
        again();
      });
      const { box, seen } = withTag(input, path, r.registry, r.tags ? 'marked' : undefined, ctx);
      again = seen;
      return box;
    }

    case 'int':
    case 'float': {
      const input = h('input', { type: 'number', class: 'sf-input sf-num', value: typeof value === 'number' ? String(value) : '', step: r.k === 'int' ? '1' : 'any', min: r.k === 'int' && r.min !== undefined ? String(r.min) : undefined });
      input.addEventListener('input', () => {
        const n = Number(input.value);
        if (input.value.trim() === '' || !Number.isFinite(n) || (r.k === 'int' && !Number.isInteger(n))) { input.classList.add('invalid'); return; }
        input.classList.remove('invalid');
        ctx.set(path, n, false);
      });
      return input;
    }

    case 'range': {
      const min = typeof value === 'number' ? value : isObject(value) && typeof value.min === 'number' ? value.min : undefined;
      const max = typeof value === 'number' ? value : isObject(value) && typeof value.max === 'number' ? value.max : undefined;
      const a = h('input', { type: 'number', class: 'sf-input sf-num', placeholder: tr(L('advancement.min')), value: min === undefined ? '' : String(min), step: r.int ? '1' : 'any' });
      const b = h('input', { type: 'number', class: 'sf-input sf-num', placeholder: tr(L('advancement.max')), value: max === undefined ? '' : String(max), step: r.int ? '1' : 'any' });
      const read = (el: HTMLInputElement) => {
        if (el.value.trim() === '') return { ok: true, n: undefined };
        const n = Number(el.value);
        const ok = Number.isFinite(n) && (!r.int || Number.isInteger(n));
        el.classList.toggle('invalid', !ok);
        return { ok, n: ok ? n : undefined };
      };
      const update = () => {
        const x = read(a), y = read(b);
        if (!x.ok || !y.ok) return;
        // The same at both ends is written as one number, as files usually have it.
        if (x.n !== undefined && x.n === y.n) { ctx.set(path, x.n, false); return; }
        const out: { [k: string]: Json } = {};
        if (x.n !== undefined) out.min = x.n;
        if (y.n !== undefined) out.max = y.n;
        ctx.set(path, out, false);
      };
      a.addEventListener('input', update);
      b.addEventListener('input', update);
      return h('div', { class: 'sf-range', title: formatRange(value) }, a, h('span', { class: 'sf-tilde' }, '~'), b);
    }

    case 'free': {
      // The kind is what the value is; picking another makes a new value of that kind, as misode does.
      const kinds: { kind: string; label: Text; make: () => Json; is: (v: Json | undefined) => boolean }[] = [
        { kind: 'boolean', label: L('advancement.trueFalse'), make: () => true, is: v => typeof v === 'boolean' },
        { kind: 'number', label: L('advancement.number'), make: () => 0, is: v => typeof v === 'number' },
        { kind: 'string', label: L('advancement.text'), make: () => '', is: v => typeof v === 'string' },
        { kind: 'list', label: L('advancement.list'), make: () => [], is: v => Array.isArray(v) },
        { kind: 'object', label: L('advancement.object'), make: () => ({}), is: v => isObject(v) || v === undefined || v === null },
      ];
      const now = kinds.find(k => k.is(value)) ?? kinds[4];
      const seg = h('div', { class: 'sf-seg' }, kinds.map(k => h('button', {
        type: 'button', class: 'sf-segbtn', 'aria-pressed': String(k === now),
        onclick: () => { if (k !== now) ctx.set(path, k.make(), true); },
      }, tr(k.label))));
      let body: HTMLElement;
      if (now.kind === 'object') body = render({ k: 'map', keyLabel: L('advancement.key'), value: { k: 'free' } }, path, ctx);
      else if (now.kind === 'list') body = render({ k: 'list', of: { k: 'free' } }, path, ctx);
      else if (now.kind === 'boolean') body = render({ k: 'bool' }, path, ctx);
      else if (now.kind === 'number') {
        const input = h('input', { type: 'number', class: 'sf-input sf-num', value: String(value), step: 'any' });
        input.addEventListener('input', () => {
          const n = Number(input.value);
          const ok = input.value.trim() !== '' && Number.isFinite(n);
          input.classList.toggle('invalid', !ok);
          if (ok) ctx.set(path, n, false);
        });
        body = input;
      } else body = render({ k: 'string' }, path, ctx);
      return h('div', { class: 'sf-choice' }, seg, body);
    }

    case 'json':
    default: {
      const text = value === undefined ? '' : JSON.stringify(value, null, 2);
      const area = h('textarea', { class: 'sf-json mono', rows: Math.min(10, Math.max(2, text.split('\n').length)), spellcheck: 'false', placeholder: r.k === 'json' ? r.placeholder ?? '{ }' : '' });
      area.value = text;
      area.addEventListener('input', () => {
        const s2 = area.value.trim();
        if (!s2) { area.classList.remove('invalid'); return; }
        try { ctx.set(path, JSON.parse(s2), false); area.classList.remove('invalid'); } catch { area.classList.add('invalid'); }
      });
      return area;
    }
  }
}
