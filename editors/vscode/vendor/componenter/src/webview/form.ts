// Schema driven forms.
import { tr } from '../core/i18n.ts';
import { typeText } from '../core/assist.ts';
import { full, short } from '../core/data.ts';
import { rangeText, type Engine, type Ref, type Resolved } from '../core/engine.ts';
import { info } from '../core/info.ts';
import { isObj, isOpaque, items, num, parse, suffix, toJson, toSnbt, type Obj, type Path, type Val } from '../core/value.ts';
import { combo, h, rich } from './dom.ts';

export interface FormHost {
	engine: Engine;
	/** SNBT instead of JSON for raw editing */
	snbt: boolean;
	get(path: Path): Val | undefined;
	/** `rerender`: the structure of the form may have changed */
	set(path: Path, value: Val | undefined, rerender: boolean): void;
}

const id = (path: Path) => JSON.stringify(path);
const btn = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `icon ${cls}`, title, 'aria-label': title, onclick }, text);

export function form(host: FormHost, ref: Ref, path: Path, depth = 0): HTMLElement {
	const value = host.get(path);
	const r = host.engine.resolve(ref, value);
	if (value !== undefined && isOpaque(value) && !isObj(value)) return rawInput(host, path, value);
	switch (r.kind) {
		case 'any': return rawInput(host, path, value ?? {});
		case 'bool': return boolInput(host, path, value);
		case 'literal': return h('code', { class: 'literal' }, JSON.stringify(r.value));
		case 'number': return numberInput(host, path, value, r);
		case 'string': return stringInput(host, ref, path, value, r);
		case 'enum': return enumInput(host, path, value, r);
		case 'union': return unionInput(host, r, path, value, depth);
		case 'list': case 'tuple': case 'array': return listInput(host, r, path, value, depth);
		case 'struct': return structInput(host, r, path, value, depth);
	}
}

function mismatch(host: FormHost, path: Path, value: Val, fix: () => Val): HTMLElement {
	return h('div', { class: 'row-inline' }, rawInput(host, path, value), h('button', { type: 'button', class: 'secondary', onclick: () => host.set(path, fix(), true) }, tr('Replace with the correct type')));
}

export function rawInput(host: FormHost, path: Path, value: Val): HTMLElement {
	const text = host.snbt ? toSnbt(value) : toJson(value, '  ');
	const ta = h('textarea', { class: 'raw', spellcheck: false, rows: Math.min(14, Math.max(1, text.split('\n').length)), 'data-path': id(path), 'aria-label': tr('Raw value') });
	ta.value = text;
	const err = h('div', { class: 'raw-error' });
	ta.addEventListener('input', () => {
		const { node, errors } = parse(ta.value, host.snbt);
		err.textContent = errors.length ? tr('{0} (character {1})', errors[0].message, errors[0].start + 1) : '';
		ta.classList.toggle('invalid', errors.length > 0);
		if (!errors.length) host.set(path, node.val, false);
	});
	return h('div', { class: 'raw-wrap' }, ta, err);
}

function boolInput(host: FormHost, path: Path, value: Val | undefined): HTMLElement {
	if (value !== undefined && typeof value !== 'boolean' && suffix(value) !== 'b') return mismatch(host, path, value, () => true);
	const on = value === true || num(value) === 1;
	const c = h('input', { type: 'checkbox', checked: on, 'data-path': id(path), onchange: () => { host.set(path, c.checked, false); label.textContent = String(c.checked); } });
	const label = h('span', {}, String(on));
	return h('label', { class: 'switch' }, c, label);
}

function numberInput(host: FormHost, path: Path, value: Val | undefined, r: Extract<Resolved, { kind: 'number' }>): HTMLElement {
	const n = num(value);
	if (value !== undefined && n === undefined) return mismatch(host, path, value, () => 0);
	const int = r.num !== 'float' && r.num !== 'double';
	const inp = h('input', { type: 'text', inputMode: 'decimal', class: 'number', value: n === undefined ? '' : String(n), placeholder: r.range ? rangeText(r.range) : int ? tr('integer') : tr('number'), 'data-path': id(path) });
	const step = (d: number) => {
		const cur = Number(inp.value) || 0;
		inp.value = String(Number((cur + d).toFixed(6)));
		commit();
	};
	const commit = () => {
		const x = inp.value.trim();
		const v = x === '' ? NaN : Number(x);
		inp.classList.toggle('invalid', Number.isNaN(v));
		if (!Number.isNaN(v)) host.set(path, v, false);
		if (color && !Number.isNaN(v)) color.value = '#' + (v & 0xffffff).toString(16).padStart(6, '0');
	};
	inp.addEventListener('input', commit);
	inp.addEventListener('keydown', (e) => {
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		step((e.key === 'ArrowUp' ? 1 : -1) * (int ? (e.shiftKey ? 10 : 1) : e.shiftKey ? 1 : 0.1));
	});
	let color: HTMLInputElement | undefined;
	const kind = r.attrs.color;
	if (kind === 'composite_rgb' || kind === 'composite_argb') {
		color = h('input', { type: 'color', 'aria-label': tr('Choose a color'), value: '#' + ((n ?? 0) & 0xffffff).toString(16).padStart(6, '0') });
		color.addEventListener('input', () => {
			const rgb = parseInt(color!.value.slice(1), 16);
			inp.value = String(kind === 'composite_argb' ? ((Number(inp.value) & 0xff000000) | rgb) : rgb);
			host.set(path, Number(inp.value), false);
		});
	}
	return h('div', { class: 'row-inline' }, color, inp, btn('−', tr('Decrease'), () => step(int ? -1 : -0.1)), btn('+', tr('Increase'), () => step(int ? 1 : 0.1)), r.range ? h('small', { class: 'hint' }, rangeText(r.range)) : undefined);
}

function stringInput(host: FormHost, ref: Ref, path: Path, value: Val | undefined, r: Extract<Resolved, { kind: 'string' }>): HTMLElement {
	if (value !== undefined && typeof value !== 'string') return mismatch(host, path, value, () => host.engine.generate(ref));
	const v = (value as string | undefined) ?? '';
	if (r.attrs.id) {
		const isComponent = r.attrs.id.registry === 'data_component_type';
		return combo(v, () => host.engine.suggestIds(r.attrs).map((x) => ({ value: x, hint: isComponent ? info(short(x))?.name : undefined })), {
			'data-path': id(path), placeholder: r.attrs.id.tags === 'required' ? tr('#namespace:tag') : tr('namespace:name'), onvalue: (x: string) => host.set(path, x, true),
		});
	}
	const c = r.attrs.color;
	const multi = v.length > 60 || v.includes('\n') || r.attrs.text_component;
	const inp = multi ? h('textarea', { rows: Math.min(6, Math.ceil(v.length / 60) || 1), spellcheck: false, 'data-path': id(path) }) : h('input', { type: 'text', spellcheck: false, 'data-path': id(path) });
	inp.value = v;
	inp.addEventListener('input', () => { host.set(path, inp.value, false); if (color && /^#[0-9a-f]{6}$/i.test(inp.value)) color.value = inp.value; });
	let color: HTMLInputElement | undefined;
	if (c === 'hex_rgb') {
		color = h('input', { type: 'color', 'aria-label': tr('Choose a color'), value: /^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff' });
		color.addEventListener('input', () => { inp.value = color!.value; host.set(path, inp.value, false); });
	}
	return h('div', { class: 'row-inline' }, color, inp, r.len ? h('small', { class: 'hint' }, tr('length {0}', rangeText(r.len))) : undefined);
}

function enumInput(host: FormHost, path: Path, value: Val | undefined, r: Extract<Resolved, { kind: 'enum' }>): HTMLElement {
	const cur = r.base === 'string' ? value : num(value);
	const norm = (x: unknown) => (typeof x === 'string' && r.attrs.id ? full(x) : x);
	const sel = h('select', { 'data-path': id(path) });
	const found = r.values.find((v) => norm(v.value) === norm(cur));
	if (!found) sel.append(h('option', { value: '', selected: true }, cur === undefined ? tr('Select') : tr('{0} (invalid)', String(cur ?? '?'))));
	for (const v of r.values) sel.append(h('option', { value: String(v.value), selected: v === found }, r.base === 'string' ? String(v.value) : `${v.value} · ${v.name}`));
	const desc = h('small', { class: 'hint' }, ...(found?.desc ? rich(found.desc) : []));
	sel.addEventListener('change', () => {
		const v = r.values.find((x) => String(x.value) === sel.value);
		if (!v) return;
		desc.replaceChildren(...(v.desc ? rich(v.desc) : []));
		host.set(path, v.value, true);
	});
	const swatch = typeof cur === 'string' && DYE[cur] ? h('span', { class: 'swatch' }) : undefined;
	if (swatch) swatch.style.background = DYE[cur as string];
	return h('div', { class: 'row-inline' }, swatch, sel, desc);
}
const DYE: Record<string, string> = { white: '#f9fffe', orange: '#f9801d', magenta: '#c74ebd', light_blue: '#3ab3da', yellow: '#fed83d', lime: '#80c71f', pink: '#f38baa', gray: '#474f52', light_gray: '#9d9d97', cyan: '#169c9c', purple: '#8932b8', blue: '#3c44aa', brown: '#835432', green: '#5e7c16', red: '#b02e26', black: '#1d1d21' };

/** Name of a union member. */
function memberLabel(host: FormHost, m: Ref): string {
	const r = host.engine.resolve(m);
	if (r.kind === 'struct') {
		const req = r.fields.filter((f) => !f.optional).map((f) => f.key);
		const keys = (req.length ? req : r.fields.map((f) => f.key)).slice(0, 3);
		return keys.length ? tr('object { {0}{1} }', keys.join(', '), !req.length && r.fields.length > 3 ? ', …' : '') : r.dyn.length ? tr('object { key: value }') : tr('empty object { }');
	}
	if (r.kind === 'list' && ['union', 'struct'].includes(host.engine.resolve(r.item).kind)) return tr('list [ … ]');
	if (r.kind === 'string' && r.attrs.nbt) return tr('SNBT string');
	if (r.kind === 'enum') return r.attrs.color ? tr('color name') : typeText(host.engine, m);
	if (r.attrs.color) return { composite_rgb: tr('color (integer)'), composite_argb: tr('color (ARGB integer)'), dec_rgb: tr('color [r, g, b]'), dec_rgba: tr('color [r, g, b, a]'), hex_rgb: tr('color #RRGGBB'), hex_argb: tr('color #AARRGGBB') }[r.attrs.color as string] ?? typeText(host.engine, m);
	return typeText(host.engine, m);
}

function unionInput(host: FormHost, r: Extract<Resolved, { kind: 'union' }>, path: Path, value: Val | undefined, depth: number): HTMLElement {
	const cur = host.engine.pick(r.members, value);
	if (!cur) return mismatch(host, path, value ?? {}, () => host.engine.generate(host.engine.canonical(r.members)!));
	const sel = h('select', { class: 'union', title: tr('Type of the value'), 'aria-label': tr('Type of the value'), 'data-path': id([...path, '%type']) }, ...r.members.map((m, i) => h('option', { value: String(i), selected: m === cur }, memberLabel(host, m))));
	sel.addEventListener('change', () => host.set(path, convert(host, value, r.members[Number(sel.value)]), true));
	return h('div', { class: 'union-wrap' }, sel, form(host, cur, path, depth));
}
/** Keeps what it can when switching between `x`, `[x]` and text forms. */
function convert(host: FormHost, value: Val | undefined, to: Ref): Val {
	const { engine } = host;
	const candidates: Val[] = [];
	if (value !== undefined) {
		const list = items(value);
		candidates.push(value, [value]);
		if (list?.length) candidates.push(list[0]);
		if (typeof value === 'string') candidates.push({ text: value });
		if (isObj(value)) {
			if (typeof value.text === 'string') candidates.push(value.text);
			const base = engine.generate(to);
			if (isObj(base)) {
				const keep = engine.resolve(to, base);
				if (keep.kind === 'struct') candidates.push({ ...base, ...Object.fromEntries(Object.entries(value).filter(([k]) => keep.fields.some((f) => f.key === k))) });
			}
		}
	}
	for (const c of candidates) if (!engine.validate(to, c).length) return c;
	return engine.generate(to);
}

function listInput(host: FormHost, r: Extract<Resolved, { kind: 'list' | 'tuple' | 'array' }>, path: Path, value: Val | undefined, depth: number): HTMLElement {
	const l = items(value);
	if (value !== undefined && !l) return mismatch(host, path, value, () => []);
	const list = l ?? [];
	const itemRef = (i: number): Ref => (r.kind === 'list' ? r.item : r.kind === 'tuple' ? r.items[i] ?? { n: { k: 'any' }, e: {} } : { n: { k: 'num', t: r.num, r: r.range, at: r.attrs }, e: {} });
	const fixed = r.kind === 'tuple' || (!!r.len && r.len[0] !== null && r.len[0] === r.len[1] && list.length === r.len[0]);
	const max = r.kind === 'tuple' ? r.items.length : r.len?.[1] ?? Infinity;
	const write = (next: Val[]) => host.set(path, value !== undefined && !Array.isArray(value) && l ? ({ ...(value as Obj), items: next } as Val) : next, true);
	const first = host.engine.resolve(itemRef(0), list[0]);
	const scalar = first.kind === 'number' || first.kind === 'bool';
	const rows = list.map((_, i) => h('div', { class: scalar ? 'item scalar' : 'item' },
		h('span', { class: 'index' }, String(i)), h('div', { class: 'item-body', 'data-field': id([...path, i]) }, form(host, itemRef(i), [...path, i], depth + 1), h('div', { class: 'field-issues' })),
		h('div', { class: 'item-tools' },
			!fixed && list.length > 1 && btn('↑', tr('Move up'), () => { if (i) { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; write(n); } }),
			!fixed && btn('⧉', tr('Duplicate'), () => { if (list.length < max) write([...list.slice(0, i + 1), list[i], ...list.slice(i + 1)]); }),
			!fixed && btn('✕', tr('Delete'), () => write(list.filter((_, j) => j !== i)), 'danger'))));
	return h('div', { class: scalar && list.length <= 4 ? 'list inline' : 'list' }, ...rows,
		!fixed && list.length < max ? h('button', { type: 'button', class: 'add', 'data-path': id([...path, '%add']), onclick: () => write([...list, host.engine.generate(itemRef(list.length))]) }, tr('+ Add item')) : undefined,
		r.kind !== 'tuple' && r.len ? h('small', { class: 'hint' }, tr('count {0}', rangeText(r.len))) : undefined);
}

function structInput(host: FormHost, r: Extract<Resolved, { kind: 'struct' }>, path: Path, value: Val | undefined, depth: number): HTMLElement {
	if (value !== undefined && !isObj(value)) return mismatch(host, path, value, () => ({}));
	const obj: Obj = (value as Obj | undefined) ?? {};
	const box = h('div', { class: depth ? 'struct nested' : 'struct' });
	const has = (k: string) => Object.prototype.hasOwnProperty.call(obj, k);
	for (const f of r.fields) {
		if (!has(f.key) && f.optional) continue;
		const missing = !has(f.key);
		const p = [...path, f.key];
		box.append(h('div', { class: `field${missing ? ' missing' : ''}`, 'data-field': id(p) },
			h('div', { class: 'field-head' },
				h('span', { class: 'key', title: typeText(host.engine, f.type) }, f.key),
				f.optional ? undefined : h('span', { class: 'required', role: 'img', title: tr('required'), 'aria-label': tr('required') }, '*'),
				f.optional || f.deprecated ? btn('✕', tr('Remove {0}', f.key), () => host.set(p, undefined, true), 'danger') : undefined),
			f.desc ? h('div', { class: 'desc' }, ...rich(f.desc)) : undefined,
			missing
				? h('button', { type: 'button', class: 'primary small', onclick: () => host.set(p, host.engine.generate(f.type), true) }, tr('Fill in required value {0}', f.key))
				: form(host, f.type, p, depth + 1),
			h('div', { class: 'field-issues' })));
	}
	for (const key of Object.keys(obj)) {
		if (r.fields.some((f) => f.key === key)) continue;
		const d = r.dyn.length ? host.engine.dynFor(r, key) ?? r.dyn[0] : undefined;
		const p = [...path, key];
		const rename = (k: string) => {
			if (!k || k === key || has(k)) return;
			host.set(path, Object.fromEntries(Object.entries(obj).map(([a, b]) => [a === key ? k : a, b])), true);
		};
		box.append(h('div', { class: 'field dyn', 'data-field': id(p) },
			h('div', { class: 'field-head' },
				d ? combo(key, () => keyOptions(host, r, obj), { class: 'key-input', 'data-path': id([...p, '%key']), onvalue: (k: string, done: boolean) => { if (done) rename(k); } }) : h('span', { class: 'key' }, key),
				d || r.open ? undefined : h('span', { class: 'badge unknown' }, tr('unknown')),
				btn('✕', tr('Remove {0}', key), () => host.set(p, undefined, true), 'danger')),
			d ? form(host, host.engine.dynType(d, key), p, depth + 1) : rawInput(host, p, obj[key]),
			h('div', { class: 'field-issues' })));
	}
	const rest = r.fields.filter((f) => f.optional && !has(f.key) && !f.deprecated);
	if (rest.length) {
		const chips = rest.map((f) => h('button', { type: 'button', class: 'chip', title: `${typeText(host.engine, f.type)}${f.desc ? '\n\n' + f.desc : ''}`, onclick: () => host.set([...path, f.key], host.engine.generate(f.type), true) }, `+ ${f.key}`));
		box.append(rest.length > 16 ? h('details', { class: 'chips-more' }, h('summary', {}, tr('{0} optional values', rest.length)), h('div', { class: 'chips' }, ...chips)) : h('div', { class: 'chips' }, ...chips));
	}
	if (r.dyn.length) {
		const adder = combo('', () => keyOptions(host, r, obj), {
			class: 'add-key', placeholder: tr('+ Add key (press Enter)'), 'data-path': id([...path, '%add']),
			onvalue: (k: string, done: boolean) => {
				if (!done || !k || has(k)) return;
				const d = host.engine.dynFor(r, k);
				if (d) host.set([...path, k], host.engine.generate(host.engine.dynType(d, k)), true);
			},
		});
		box.append(adder);
	}
	if (!r.fields.length && !r.dyn.length && !Object.keys(obj).length) box.append(h('div', { class: 'hint' }, r.open ? tr('Free-form data. Use the "Raw" button to edit it.') : tr('There is nothing to set. The component works by being present.')));
	return box;
}
function keyOptions(host: FormHost, r: Extract<Resolved, { kind: 'struct' }>, obj: Obj) {
	return r.dyn.flatMap((d) => {
		const k = host.engine.resolve(d.keyType);
		if (k.kind === 'string') return host.engine.suggestIds(k.attrs);
		if (k.kind === 'enum') return k.values.map((v) => String(v.value));
		if (k.kind === 'union') return k.members.flatMap((m) => { const x = host.engine.resolve(m); return x.kind === 'string' ? host.engine.suggestIds(x.attrs) : []; });
		return [];
	}).filter((x) => !(x in obj) && !(short(x) in obj)).map((value) => ({ value }));
}
