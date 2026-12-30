// Editor independent completion and hover.
import { tr } from './i18n.ts';
import { rangeText, TRANSIENT, type Engine, type Ref, type Resolved } from './engine.ts';
import { full, short, written } from './data.ts';
import { info } from './info.ts';
import { initialValue } from './presets.ts';
import { keyFor, suitsItem } from './rules.ts';
import type { Entry, Target } from './locate.ts';
import { get, isObj, toJson, toSnbt, type Node, type Obj, type Path, type Val } from './value.ts';

export interface Cursor {
	/** path inside of the components map */
	path: Path;
	/** 'key': typing a key of the object at `path`; 'value': the value at `path` */
	at: 'key' | 'value';
	/** text that would be replaced */
	start: number;
	end: number;
	/** key completion: the entry already has a value */
	hasValue: boolean;
	onNode?: Node;
}

export function cursorAt(t: Target, offset: number): Cursor | undefined {
	if (!t.range || offset <= t.range[0] || (offset >= t.range[1] && t.closed)) return undefined;
	for (const e of t.entries) {
		if (offset >= e.keyStart && offset <= e.keyEnd) return { path: [], at: 'key', start: e.keyStart, end: e.keyEnd, hasValue: !!e.value || e.eq !== undefined };
		if (e.value && e.value.kind !== 'error' && offset >= e.value.start && offset <= e.value.end) return inNode(e.value, [e.key], offset);
		if (e.eq !== undefined && offset >= e.eq && (!e.value || e.value.kind === 'error' || offset < e.value.start) && offset <= nextBoundary(t, e)) return { path: [e.key], at: 'value', start: offset, end: offset, hasValue: false };
	}
	return { path: [], at: 'key', start: offset, end: offset, hasValue: false };
}
function nextBoundary(t: Target, e: Entry): number {
	const i = t.entries.indexOf(e);
	return t.entries[i + 1]?.start ?? t.range![1];
}
function inNode(n: Node, path: Path, offset: number): Cursor {
	if (n.kind === 'object' && offset > n.start && (offset < n.end || !n.closed)) {
		for (const [i, p] of n.props!.entries()) {
			if (offset >= p.keyStart && offset <= p.keyEnd) return { path, at: 'key', start: p.keyStart, end: p.keyEnd, hasValue: !!p.value || p.colon !== undefined, onNode: p.value };
			if (p.value && p.value.kind !== 'error' && offset >= p.value.start && offset <= p.value.end) return inNode(p.value, [...path, p.key], offset);
			const next = n.props![i + 1]?.keyStart ?? n.end;
			if (p.colon !== undefined && offset >= p.colon && offset <= next && (!p.value || p.value.kind === 'error' || offset < p.value.start)) return { path: [...path, p.key], at: 'value', start: offset, end: offset, hasValue: false };
		}
		return { path, at: 'key', start: offset, end: offset, hasValue: false };
	}
	if (n.kind === 'list' && offset > n.start && (offset < n.end || !n.closed)) {
		for (const [i, x] of n.items!.entries()) if (offset >= x.start && offset <= x.end) return inNode(x, [...path, i], offset);
		return { path: [...path, n.items!.length], at: 'value', start: offset, end: offset, hasValue: false };
	}
	return { path, at: 'value', start: n.start, end: n.end, hasValue: true, onNode: n };
}

export interface Suggestion { label: string; insert: string; filter: string; detail?: string; doc?: string; kind: 'component' | 'field' | 'enum' | 'id' | 'value'; sort: string; required?: boolean; unsuitable?: boolean }

/** Type at a path of the components map. */
export function typeAt(engine: Engine, t: Target, path: Path): { ref: Ref; value: Val | undefined } | undefined {
	if (!path.length) return undefined;
	const key = String(path[0]);
	if (key.startsWith('!')) return undefined;
	const root = engine.component(short(key), t.components, t.itemId);
	if (!root) return undefined;
	const ref = engine.at(root, t.components[key], path.slice(1));
	return ref && { ref, value: get(t.components, path) };
}

export function complete(engine: Engine, t: Target, c: Cursor): Suggestion[] {
	const json = t.kind === 'json';
	const write = (v: Val) => (json ? toJson(v, '') : toSnbt(v));
	const out: Suggestion[] = [];
	if (c.at === 'key' && !c.path.length) {
		const used = new Set(Object.keys(t.components).map((k) => short(k.replace(/^!/, ''))));
		for (const id of engine.data.components()) {
			if (TRANSIENT.has(id)) continue;
			// Written as new IDs are (mcsTexter.namespacedIds); found by either.
			const key = written(id);
			const doc = componentDoc(engine, id);
			const unsuitable = !!t.itemId && !suitsItem(engine, id, t.itemId);
			if (!used.has(id)) {
				const v = write(initialValue(engine, id, t.components, t.itemId));
				const k = json ? JSON.stringify(key) : t.kind === 'snbt' ? JSON.stringify(key) : key;
				out.push({ label: id, insert: c.hasValue ? k : t.kind === 'command' ? `${k}=${v}` : `${k}:${json ? ' ' : ''}${v}`, filter: `${json ? '"' : ''}${id} ${full(id)}`, detail: info(id)?.name, doc, kind: 'component', sort: (unsuitable ? '2' : '0') + id, unsuitable });
				if (!t.predicate && t.itemId && engine.data.defaults(t.itemId)?.[id] !== undefined) {
					const rk = json || t.kind === 'snbt' ? JSON.stringify('!' + key) : '!' + key;
					out.push({ label: '!' + id, insert: c.hasValue || t.kind === 'command' ? rk : `${rk}:${json ? ' ' : ''}{}`, filter: `${json ? '"' : ''}!${id} !${full(id)}`, detail: tr('component.removeDefaultComponent'), doc, kind: 'component', sort: '3' + id });
				}
			}
		}
		return out;
	}
	const ty = typeAt(engine, t, c.path);
	if (!ty) return out;
	if (c.at === 'key') {
		const add = (r: Resolved) => {
			if (r.kind === 'union') {
				// Only offer members compatible with what is already there
				const v = ty.value;
				const m = isObj(v) && Object.keys(v).length ? [engine.pick(r.members, v)!] : r.members;
				m.filter(Boolean).forEach((x) => add(engine.resolve(x, v)));
			} else if (r.kind === 'struct') {
				const present = isObj(ty.value) ? Object.keys(ty.value) : [];
				for (const f of r.fields) {
					if (present.includes(f.key) && !c.hasValue || f.deprecated || out.some((o) => o.label === f.key)) continue;
					const k = json ? JSON.stringify(f.key) : /^[A-Za-z0-9._+-]+$/.test(f.key) ? f.key : JSON.stringify(f.key);
					out.push({ label: f.key, insert: c.hasValue ? k : `${k}:${json ? ' ' : ''}${write(engine.generate(f.type))}`, filter: json ? JSON.stringify(f.key) : f.key, detail: `${f.optional ? tr('component.optional') : tr('component.required')} · ${typeText(engine, f.type)}`, doc: f.desc, kind: 'field', sort: (f.optional ? '1' : '0') + f.key, required: !f.optional });
				}
				for (const d of r.dyn) {
					for (const s of values(engine, d.keyType, undefined)) {
						const key = String(s.value);
						if (present.includes(key)) continue;
						const k = json || !/^[A-Za-z0-9._+-]+$/.test(key) ? JSON.stringify(key) : key;
						out.push({ label: key, insert: c.hasValue ? k : `${k}:${json ? ' ' : ''}${write(engine.generate(engine.dynType(d, key)))}`, filter: `${json ? '"' : ''}${short(key)} ${key}`, doc: s.doc, kind: 'id', sort: '1' + key });
					}
				}
			}
		};
		add(engine.resolve(ty.ref, ty.value));
		return out;
	}
	for (const s of values(engine, ty.ref, undefined)) {
		const text = write(s.value);
		if (out.some((o) => o.insert === text)) continue;
		const label = typeof s.value === 'string' ? s.value : text;
		out.push({ label: label || '""', insert: text, filter: `${typeof s.value === 'string' && (json || c.hasValue) ? text[0] : ''}${typeof s.value === 'string' ? `${short(s.value)} ${s.value}` : text}`, detail: s.detail, doc: s.doc, kind: s.kind, sort: s.kind === 'id' ? '1' + label : '0' + out.length.toString().padStart(4, '0') });
	}
	return out;
}

interface ValueSuggestion { value: Val; doc?: string; detail?: string; kind: Suggestion['kind'] }
export function values(engine: Engine, ref: Ref, value: Val | undefined, depth = 0): ValueSuggestion[] {
	const r = engine.resolve(ref, value);
	switch (r.kind) {
		case 'enum': return r.values.map((v) => ({ value: v.value, doc: v.desc, kind: 'enum' }));
		case 'bool': return [{ value: true, kind: 'value' }, { value: false, kind: 'value' }];
		case 'literal': return [{ value: r.value, kind: 'value' }];
		case 'string': {
			const ids = engine.suggestIds(r.attrs);
			return ids.length ? ids.map((value) => ({ value, kind: 'id' as const })) : depth ? [] : [{ value: engine.generate(ref), kind: 'value' }];
		}
		case 'union': return r.members.flatMap((m) => values(engine, m, value, depth + 1));
		case 'number': return depth ? [] : [{ value: engine.generate(ref), kind: 'value', detail: r.range && rangeText(r.range) }];
		default: return [{ value: engine.generate(ref), kind: 'value', detail: engine.typeName(r) }];
	}
}

/** Short type description such as `integer (≥ 1)`. */
export function typeText(engine: Engine, ref: Ref, depth = 0): string {
	const r = engine.resolve(ref);
	switch (r.kind) {
		case 'number': return `${engine.typeName(r)}${r.range ? ` (${rangeText(r.range)})` : ''}`;
		case 'string': return r.attrs.id?.registry ? `${r.attrs.id.registry} ID${r.attrs.id.tags ? (r.attrs.id.tags === 'required' ? tr('component.tag') : tr('component.orTag')) : ''}` : r.attrs.text_component ? tr('component.jSONTextString') : r.len ? tr('component.stringLength', rangeText(r.len)) : tr('component.string');
		case 'enum': return depth ? tr('component.choice') : r.values.slice(0, 6).map((v) => v.value).join(' | ') + (r.values.length > 6 ? ' …' : '');
		case 'list': return tr('component.listOf', typeText(engine, r.item, depth + 1), r.len ? tr('component.countSuffix', rangeText(r.len)) : '');
		case 'array': return tr('component.arrayOf', r.num, r.len ? tr('component.countSuffix', rangeText(r.len)) : '');
		case 'union': return depth > 1 ? tr('component.severalTypes') : [...new Set(r.members.map((m) => typeText(engine, m, depth + 1)))].slice(0, 4).join(tr('component.orBetween'));
		case 'struct': return r.name ? tr('component.objectOf', r.name) : tr('component.objectWord');
		default: return engine.typeName(r);
	}
}

export function componentDoc(engine: Engine, id: string): string {
	const ko = info(id);
	const en = engine.componentDoc(id);
	const lines = [`**${ko ? `${ko.name} — ` : ''}\`${id}\`**`];
	if (ko) lines.push(ko.desc);
	if (en) lines.push(en);
	const ref = engine.component(id, {});
	if (ref) {
		const r = engine.resolve(ref);
		lines.push(tr('component.type', typeText(engine, ref)));
		const struct = r.kind === 'struct' ? r : undefined;
		if (struct) {
			const req = struct.fields.filter((f) => !f.optional).map((f) => `\`${f.key}\``);
			const opt = struct.fields.filter((f) => f.optional).map((f) => `\`${f.key}\``);
			if (req.length) lines.push(tr('component.requiredList', req.join(', ')));
			if (opt.length) lines.push(tr('component.optionalList', opt.join(', ')));
		}
	}
	return lines.join('\n\n');
}

export function hover(engine: Engine, t: Target, c: Cursor, offset: number): { text: string; start: number; end: number } | undefined {
	if (c.start === c.end) return undefined;
	if (c.at === 'key' && !c.path.length) {
		const e = t.entries.find((x) => offset >= x.keyStart && offset <= x.keyEnd);
		if (!e) return undefined;
		const id = short(e.key.replace(/^!/, ''));
		return engine.componentDispatch(id) ? { text: (e.key.startsWith('!') ? tr('component.removesTheDefaultComponent') : '') + componentDoc(engine, id), start: e.keyStart, end: e.keyEnd } : undefined;
	}
	const objPath = c.at === 'key' ? c.path : c.path.slice(0, -1);
	const key = c.at === 'key' ? keyText(t, c) : c.path[c.path.length - 1];
	if (c.at === 'value' && c.path.length === 1) return undefined;
	const ty = typeAt(engine, t, objPath);
	if (!ty || typeof key !== 'string') return undefined;
	let r = engine.resolve(ty.ref, ty.value);
	if (r.kind === 'union') {
		const m = engine.pick(r.members, ty.value);
		if (!m) return undefined;
		r = engine.resolve(m, ty.value);
	}
	if (r.kind !== 'struct') return undefined;
	const f = r.fields.find((x) => x.key === key);
	if (!f) return undefined;
	return { text: `\`${key}\` · **${f.optional ? tr('component.optional') : tr('component.required')}** · ${typeText(engine, f.type)}${f.desc ? `\n\n${f.desc}` : ''}`, start: c.start, end: c.end };
}
function keyText(t: Target, c: Cursor): string | undefined {
	let found: string | undefined;
	const visit = (n?: Node) => {
		n?.props?.forEach((p) => { if (p.keyStart === c.start) found = p.key; visit(p.value); });
		n?.items?.forEach(visit);
	};
	t.entries.forEach((e) => visit(e.value));
	return found;
}

export type { Obj };
export { keyFor };
