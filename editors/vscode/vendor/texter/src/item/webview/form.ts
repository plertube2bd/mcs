// Schema driven forms.
import { FILE, isId, LINKS } from '../../erLinks.ts';
import { tr } from '../core/i18n.ts';
import { typeText } from '../core/assist.ts';
import { full, short, writtenKey } from '../core/data.ts';
import { nameAttribute, rangeText, type Engine, type Ref, type Resolved } from '../core/engine.ts';
import { info } from '../core/info.ts';
import { isObj, isOpaque, items, num, parse, suffix, toJson, toSnbt, type Obj, type Path, type Val } from '../core/value.ts';
import { combo, h, rich } from './dom.ts';

export interface FormHost {
	engine: Engine;
	/** SNBT instead of JSON for raw editing */
	snbt: boolean;
	get(path: Path): Val | undefined;
	/**
	 * `rerender`: the structure of the form may have changed.
	 * `typing`: an ID is still being typed into its field (each key), not yet chosen, entered or left.
	 */
	set(path: Path, value: Val | undefined, rerender: boolean, typing?: boolean): void;
	/** Opens a tag in the tag editor, `id` without #. */
	editTag?(path: Path, registry: string, id: string): void;
	/** Opens a text component in the text component editor; only when the item is in a file. */
	editText?(path: Path): void;
	/** Opens a number provider (26.3 and later) in the calculator. */
	editProvider?(path: Path, kind: 'int' | 'float'): void;
	/** Opens a predicate in the predicate editor; `ref` where also the ID of one may stand. */
	editPredicate?(path: Path, root: 'predicate' | 'ref' | 'item' | 'components' | 'list' | 'block' | 'rule'): void;
	/** Which of them open there; all of them when it is not said. */
	predicateRoots?: string[];
	/** Opens the components an item, a block or an entity has to have in the item component editor. */
	editComponents?(path: Path): void;
	/** Opens an item inside of the item in an editor of its own. */
	editItem?(path: Path): void;
	/** Opens the components a function gives an item in the item component editor. */
	editPatch?(path: Path): void;
	/** Opens an item modifier, or a list of functions, in a tab of its own. */
	editModifier?(path: Path, root: 'modifier' | 'functions'): void;
	/** Opens a loot table written out in another one in a tab of its own. */
	editLoot?(path: Path): void;
	/** Text components are not drawn as forms, but as a button of the text component editor. */
	textButtons?: boolean;
	/** What a value starts as, where it is not the least there can be. */
	fresh?(ref: Ref): Val | undefined;
	/** A field that is not drawn, such as a type that is said elsewhere. */
	hidden?(path: Path, key: string): boolean;
}

const TEXT = '::java::util::text::Text';
/** A text component: the Text type, a string of JSON text (before 1.21.5), or a choice of those. */
function isText(n: { k: string; p?: string; at?: Record<string, any>; m?: { k: string; p?: string; at?: Record<string, any> }[] }): boolean {
	if (n.k === 'ref') return n.p === TEXT;
	if (n.k === 'str') return !!n.at?.text_component;
	return n.k === 'union' && !!n.m?.length && n.m.every((x) => (x.k === 'ref' && x.p === TEXT) || (x.k === 'str' && !!x.at?.text_component));
}

const id = (path: Path) => JSON.stringify(path);

/** The paths folded by the user; kept while the page is open, so a new drawing keeps them. */
const folded = new Set<string>();
/** Values with something inside to fold: objects and lists that are not empty. */
const foldable = (v: Val | undefined) => (Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0);
/** What a folded value shows: its type, or how many values it has. */
function foldSummary(v: Val | undefined): string {
	if (Array.isArray(v)) return `[${v.length}]`;
	if (isObj(v)) {
		const t = (v as Obj).type ?? (v as Obj).condition;
		const n = Object.keys(v as Obj).length;
		const keys = Object.keys(v as Obj);
		return typeof t === 'string' ? `${short(t)} · {${n}}` : `{ ${keys.slice(0, 4).join(', ')}${keys.length > 4 ? ', …' : ''} }`;
	}
	return '';
}
/** A ▾/▸ button that folds `el` (the class `folded` hides all but its head) without drawing again. */
function foldButton(path: Path, value: Val | undefined, el: () => HTMLElement | undefined) {
	const key = id(path);
	const b = h('button', { type: 'button', class: 'icon fold', 'aria-expanded': String(!folded.has(key)) }, folded.has(key) ? '▸' : '▾') as HTMLButtonElement;
	const label = () => tr(folded.has(key) ? 'component.expand' : 'component.collapse');
	b.title = label();
	b.setAttribute('aria-label', label());
	b.onclick = () => {
		if (folded.has(key)) folded.delete(key); else folded.add(key);
		const on = folded.has(key);
		el()?.classList.toggle('folded', on);
		b.textContent = on ? '▸' : '▾';
		b.title = label();
		b.setAttribute('aria-label', label());
		b.setAttribute('aria-expanded', String(!on));
	};
	return { button: b, cls: folded.has(key) ? ' folded' : '', summary: h('span', { class: 'fold-summary' }, foldSummary(value)) };
}
const btn = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `icon ${cls}`, title, 'aria-label': title, onclick }, text);

/** A component that is a text component, or a list of them (lore): TextER can edit it. */
export function isTextComponent(ref: Ref): boolean {
	return isText(ref.n) || (ref.n.k === 'list' && !!ref.n.i && isText(ref.n.i));
}

/** The pages of a written book are turned and edited in TextER; only when the item is in a file. */
export function isBookPages(path: Path): boolean {
	return path.length === 2 && short(String(path[0])) === 'written_book_content' && path[1] === 'pages';
}
function pagesButton(host: FormHost, path: Path, pages: Val[]): HTMLElement {
	const open = () => {
		// An empty book gets its first page. Before 1.21.5 a page is a string of JSON.
		if (!pages.length) host.set(path, [host.engine.data.atLeast('1.21.5') ? '' : '""'], true);
		// A page may be an object with the text and a filtered one.
		host.editText?.([...path, 0, ...(isObj(pages[0]) && 'raw' in pages[0] ? ['raw'] : [])]);
	};
	return h('div', { class: 'row-inline' },
		h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInTextERTip'), 'data-path': id([...path, '%textER']), onclick: open }, tr('component.editInTextER')),
		h('small', { class: 'hint' }, `(${pages.length})`));
}

const EXACT = '::java::world::component::DataComponentExactPredicate', PATCH = '::java::world::component::DataComponentPatch', MODIFIER = '::java::data::item_modifier::ItemModifier';
/** Lists that another editor edits, by what is in them. */
const LISTS: Record<string, 'conditions' | 'functions'> = {
	'::java::data::loot::LootCondition': 'conditions', '::java::data::loot::condition::LootCondition': 'conditions',
	'::java::data::loot::LootFunction': 'functions', '::java::data::loot::function::LootFunction': 'functions',
};
/** The words of a text component, for the button that edits it. */
function wordsOf(v: Val | undefined): string {
	if (typeof v === 'string') return v;
	if (Array.isArray(v)) return v.map(wordsOf).join(' ');
	return isObj(v) ? wordsOf(v.text ?? v.translate ?? '') + (v.extra === undefined ? '' : wordsOf(v.extra)) : '';
}
const ITEMS = new Set(['::java::world::item::ItemStackTemplate', '::java::world::item::ItemStack']);
const PREDICATES: Record<string, 'predicate' | 'ref' | 'item' | 'components' | 'block' | 'rule'> = { '::java::data::worldgen::feature::block_predicate::BlockPredicate': 'block', '::java::data::worldgen::processor_list::RuleTest': 'rule', '::java::world::component::DataComponentPredicate': 'components', '::java::data::advancement::predicate::ItemPredicate': 'item', '::java::data::predicate::Predicate': 'predicate', '::java::data::predicate::PredicateRef': 'ref' };

export function form(host: FormHost, ref: Ref, path: Path, depth = 0): HTMLElement {
	const type = host.engine.named(ref) ?? '';
	const only = host.engine.single(ref);
	const list = only?.k === 'list' ? LISTS[only.i?.p ?? ''] : undefined;
	const found = host.editPredicate ? PREDICATES[type] ?? (list === 'conditions' ? 'list' : undefined) : undefined;
	const root = found && host.predicateRoots?.includes(found) !== false ? found : undefined;
	const v = root && host.get(path);
	// Conditions are edited in the predicate editor alone.
	if (root && (isObj(v) || Array.isArray(v))) return h('div', { class: 'union-row' },
		h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInPredicatERTip'), onclick: () => host.editPredicate?.(path, root) }, tr('component.editInPredicatER')),
		root === 'components' ? h('small', { class: 'hint' }, `(${Object.keys(v as Obj).length})`) : undefined);
	const value = host.get(path);
	const opens = (text: string, title: string, onclick: () => void, about: string) => h('div', { class: 'union-row' }, h('button', { type: 'button', class: 'secondary textER', title, onclick }, text), h('small', { class: 'hint' }, about));
	if (host.textButtons && value !== undefined && isTextComponent(ref)) {
		const words = wordsOf(value).replace(/\s+/g, ' ').trim();
		return opens(tr('component.editInTextER'), tr('component.editInTextERTip'), () => host.editText?.(path), words.length > 60 ? words.slice(0, 59) + '…' : words);
	}
	if (host.editPatch && type === PATCH && isObj(value)) return opens(tr('component.editInItemComponentER'), tr('component.editInItemComponentERTip'), () => host.editPatch?.(path), `(${Object.keys(value).length})`);
	if (host.editModifier && ((type === MODIFIER && (isObj(value) || Array.isArray(value))) || (list === 'functions' && Array.isArray(value)))) {
		// One function, or several in a list or a sequence.
		const inner = isObj(value) && short(String(value.type ?? value.function ?? '')) === 'sequence' ? value.functions : value;
		return opens(tr('component.editInModifiER'), tr('component.editInModifiERTip'), () => host.editModifier?.(path, type === MODIFIER ? 'modifier' : 'functions'), `(${Array.isArray(inner) ? inner.length : 1})`);
	}
	if (host.editLoot && type === '::java::data::loot::LootTable' && isObj(value)) return opens(tr('component.editInLootER'), tr('component.editInLootERTip'), () => host.editLoot?.(path), `(${Array.isArray(value.pools) ? value.pools.length : 0})`);
	// The same components as those of an item: edited as those are.
	if (host.editComponents && type === EXACT && isObj(value)) return h('div', { class: 'union-row' },
		h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInItemComponentERTip'), onclick: () => host.editComponents?.(path) }, tr('component.editInItemComponentER')),
		h('small', { class: 'hint' }, `(${Object.keys(value).length})`));
	if (host.editItem && ITEMS.has(type) && (isObj(value) || typeof value === 'string')) {
		const stack: Obj = isObj(value) ? value : { id: value };
		const count = num(stack.count) ?? 1, more = isObj(stack.components) ? Object.keys(stack.components).length : 0;
		return h('div', { class: 'union-row' },
			h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInItemComponentERTip'), onclick: () => host.editItem?.(path) }, tr('component.editInItemComponentER')),
			h('small', { class: 'hint' }, short(typeof stack.id === 'string' ? stack.id : '?') + (count !== 1 ? ` ×${count}` : '') + (more ? ` (${more})` : '')));
	}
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
	return h('div', { class: 'row-inline' }, rawInput(host, path, value), h('button', { type: 'button', class: 'secondary', onclick: () => host.set(path, fix(), true) }, tr('component.replaceWithTheCorrectType')));
}

export function rawInput(host: FormHost, path: Path, value: Val): HTMLElement {
	const text = host.snbt ? toSnbt(value) : toJson(value, '  ');
	const ta = h('textarea', { class: 'raw', spellcheck: false, rows: Math.min(14, Math.max(1, text.split('\n').length)), 'data-path': id(path), 'aria-label': tr('component.rawValue') });
	ta.value = text;
	const err = h('div', { class: 'raw-error' });
	ta.addEventListener('input', () => {
		const { node, errors } = parse(ta.value, host.snbt);
		err.textContent = errors.length ? tr('component.character', errors[0].message, errors[0].start + 1) : '';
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
	const whole = typeof r.attrs.divisible_by === 'number' ? r.attrs.divisible_by : 1;
	const inp = h('input', { type: 'text', inputMode: 'decimal', class: 'number', value: n === undefined ? '' : String(n), placeholder: r.range ? rangeText(r.range) : int ? tr('component.integer') : tr('component.number'), 'data-path': id(path) });
	const step = (d: number) => {
		const cur = Number(inp.value) || 0;
		// To the next multiple, where only those are right.
		inp.value = String(whole > 1 ? (d > 0 ? Math.floor(cur / whole) + d / whole : Math.ceil(cur / whole) + d / whole) * whole : Number((cur + d).toFixed(6)));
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
		step((e.key === 'ArrowUp' ? 1 : -1) * (int ? whole * (e.shiftKey ? 10 : 1) : e.shiftKey ? 1 : 0.1));
	});
	let color: HTMLInputElement | undefined;
	const kind = r.attrs.color;
	if (kind === 'composite_rgb' || kind === 'composite_argb') {
		color = h('input', { type: 'color', 'aria-label': tr('component.chooseAColor'), value: '#' + ((n ?? 0) & 0xffffff).toString(16).padStart(6, '0') });
		color.addEventListener('input', () => {
			const rgb = parseInt(color!.value.slice(1), 16);
			inp.value = String(kind === 'composite_argb' ? ((Number(inp.value) & 0xff000000) | rgb) : rgb);
			host.set(path, Number(inp.value), false);
		});
	}
	return h('div', { class: 'row-inline' }, color, inp, btn('−', tr('component.decrease'), () => step(int ? -whole : -0.1)), btn('+', tr('component.increase'), () => step(int ? whole : 0.1)), r.range ? h('small', { class: 'hint' }, rangeText(r.range)) : undefined);
}

/** Another tag in place of the one that is named at a place, which keeps its # if it has one. */
export function nameTag(host: FormHost, path: Path, id: string) {
	// The key of a value: it stays where it is, with its value.
	if (path.at(-1) === '%key') { const p = path.slice(0, -1), key = String(p.at(-1)), all = host.get(p.slice(0, -1)); if (all && typeof all === 'object' && !Array.isArray(all)) host.set(p.slice(0, -1), Object.fromEntries(Object.entries(all).map(([k, v]) => [k === key ? id : k, v])) as Obj, true); return; }
	const now = host.get(path);
	if (typeof now === 'string') host.set(path, (now.startsWith('#') ? '#' : '') + id, true);
}
/** The way to a tag in TagER, beside its field while there is one in it. `bare`: tags are written without # there. */
export function tagButton(host: FormHost, path: Path, registry: string, bare = false): HTMLButtonElement {
	const tag = () => { const v = host.get(path); return typeof v !== 'string' ? '' : v.startsWith('#') ? v.slice(1) : bare ? v : ''; };
	const b = h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInTagERTip'), onclick: () => { const t = tag(); if (t) host.editTag?.(path, registry, full(t)); } }, tr('component.editInTagER'));
	b.hidden = !tag();
	return b;
}
/** The way to the file of the ID at a place, in the editor of its kind; nothing for what has none. `given`: the ID, where the page has it elsewhere; `small`: only a sign, as in a capsule. */
export function idButton(host: FormHost, path: Path, registry: string, given?: string, small = false): HTMLButtonElement | undefined {
	const link = LINKS[registry];
	if (!link || !host.editTag || path.at(-1) === 'type') return undefined;
	const now = () => { const v = given ?? host.get(path); return isId(v) ? v : undefined; }, text = tr('component.editIn', link.name);
	const b = h('button', { type: 'button', class: small ? 'icon goto' : 'secondary textER', title: small ? text : tr('component.editInTip'), 'aria-label': text, onclick: () => { const v = now(); if (v) host.editTag!(path, FILE + registry, full(v)); } }, small ? '↗' : text);
	b.hidden = !now();
	return b;
}
function stringInput(host: FormHost, ref: Ref, path: Path, value: Val | undefined, r: Extract<Resolved, { kind: 'string' }>): HTMLElement {
	if (value !== undefined && typeof value !== 'string') return mismatch(host, path, value, () => host.engine.generate(ref));
	const v = (value as string | undefined) ?? '';
	if (r.attrs.id) {
		const isComponent = r.attrs.id.registry === 'data_component_type';
		const button = r.attrs.id.tags && host.editTag ? tagButton(host, path, r.attrs.id.registry, r.attrs.id.tags === 'implicit') : undefined, file = r.attrs.id.tags === 'required' || r.attrs.id.tags === 'implicit' ? undefined : idButton(host, path, r.attrs.id.registry);
		const field = combo(v, () => host.engine.suggestIds(r.attrs).map((x) => ({ value: x, hint: isComponent ? info(short(x))?.name : undefined })), {
			'data-path': id(path), placeholder: r.attrs.id.tags === 'required' ? tr('component.namespaceTag') : tr('component.namespaceName'), onvalue: (x: string, done: boolean) => { host.set(path, x, true, !done); if (button) button.hidden = !(x.startsWith('#') ? x.length > 1 : r.attrs.id.tags === 'implicit' && !!x.trim()); if (file) file.hidden = !isId(x.trim()); },
		});
		return button || file ? h('div', { class: 'tag-field' }, field, button, file) : field;
	}
	// A name the project uses: what it has, to choose from or to type.
	if (nameAttribute(r.attrs)) {
		return combo(v, () => host.engine.suggestIds(r.attrs).map((x) => ({ value: x })), {
			'data-path': id(path), onvalue: (x: string) => host.set(path, x, false),
		});
	}
	const c = r.attrs.color;
	// #rrggbb, or #aarrggbb, of which the picker chooses the color and leaves the opacity.
	const hex = c === 'hex_argb' ? /^#[0-9a-f]{8}$/i : /^#[0-9a-f]{6}$/i;
	const multi = v.length > 60 || v.includes('\n') || r.attrs.text_component;
	const inp = multi ? h('textarea', { rows: Math.min(6, Math.ceil(v.length / 60) || 1), spellcheck: false, 'data-path': id(path) }) : h('input', { type: 'text', spellcheck: false, 'data-path': id(path) });
	inp.value = v;
	inp.addEventListener('input', () => { host.set(path, inp.value, false); if (color && hex.test(inp.value)) color.value = '#' + inp.value.slice(-6); });
	let color: HTMLInputElement | undefined;
	if (c === 'hex_rgb' || c === 'hex_argb') {
		color = h('input', { type: 'color', 'aria-label': tr('component.chooseAColor'), value: hex.test(v) ? '#' + v.slice(-6) : '#ffffff' });
		color.addEventListener('input', () => { inp.value = c === 'hex_argb' ? '#' + (hex.test(inp.value) ? inp.value.slice(1, 3) : 'ff') + color!.value.slice(1) : color!.value; host.set(path, inp.value, false); });
	}
	return h('div', { class: 'row-inline' }, color, inp, r.len ? h('small', { class: 'hint' }, tr('component.length', rangeText(r.len))) : undefined);
}

function enumInput(host: FormHost, path: Path, value: Val | undefined, r: Extract<Resolved, { kind: 'enum' }>): HTMLElement {
	const cur = r.base === 'string' ? value : num(value);
	const norm = (x: unknown) => (typeof x === 'string' && r.attrs.id ? full(x) : x);
	const sel = h('select', { 'data-path': id(path) });
	const found = r.values.find((v) => norm(v.value) === norm(cur));
	if (!found) sel.append(h('option', { value: '', selected: true }, cur === undefined ? tr('component.select') : tr('component.invalid', String(cur ?? '?'))));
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

/** The way to what the key of a value names, such as the enchantments of an item. */
function keyButton(host: FormHost, r: Extract<Resolved, { kind: 'struct' }>, key: string, path: Path): HTMLElement | undefined {
	const d = host.engine.dynFor(r, key), k = d && host.engine.resolve(d.keyType);
	return k?.kind === 'string' && k.attrs.id ? idButton(host, [...path, '%key'], k.attrs.id.registry, key) : undefined;
}

/** Name of a union member. */
function memberLabel(host: FormHost, m: Ref): string {
	// An environment attribute is its value, or changes the one there is.
	if (m.n.k === 'mem') return m.n.p === 'modifier' ? tr('component.attributeModifier') : tr('component.attributeValue');
	const r = host.engine.resolve(m);
	if (r.kind === 'struct') {
		const req = r.fields.filter((f) => !f.optional).map((f) => f.key);
		const keys = (req.length ? req : r.fields.map((f) => f.key)).slice(0, 3);
		return keys.length ? tr('component.objectFields', keys.join(', '), !req.length && r.fields.length > 3 ? ', …' : '') : r.dyn.length ? tr('component.objectKeyValue') : tr('component.emptyObject');
	}
	if (r.kind === 'list' && ['union', 'struct'].includes(host.engine.resolve(r.item).kind)) return tr('component.listEllipsis');
	if (r.kind === 'string' && r.attrs.nbt) return tr('component.sNBTString');
	if (r.kind === 'enum') return r.attrs.color ? tr('component.colorName') : typeText(host.engine, m);
	if (r.attrs.color) return { composite_rgb: tr('component.colorInteger'), composite_argb: tr('component.colorARGBInteger'), dec_rgb: tr('component.colorRGB'), dec_rgba: tr('component.colorRGBA'), hex_rgb: tr('component.colorRRGGBB'), hex_argb: tr('component.colorAARRGGBB') }[r.attrs.color as string] ?? typeText(host.engine, m);
	return typeText(host.engine, m);
}

function unionInput(host: FormHost, r: Extract<Resolved, { kind: 'union' }>, path: Path, value: Val | undefined, depth: number): HTMLElement {
	const cur = host.engine.pick(r.members, value);
	if (!cur) return mismatch(host, path, value ?? {}, () => host.engine.generate(host.engine.canonical(r.members)!));
	const sel = h('select', { class: 'union', title: tr('component.typeOfTheValue'), 'aria-label': tr('component.typeOfTheValue'), 'data-path': id([...path, '%type']) }, ...r.members.map((m, i) => h('option', { value: String(i), selected: m === cur }, memberLabel(host, m))));
	sel.addEventListener('change', () => host.set(path, convert(host, host.get(path), r.members[Number(sel.value)]), true));
	const kind = host.editProvider && providerKind(host, r.members, cur);
	const now = host.engine.resolve(cur);
	// The sounds of resource packs are offered too; one that is chosen is written in the form that the game takes them in.
	if (now.kind === 'string' && now.attrs.id?.registry === 'sound_event' && host.engine.soundMember(r.members)) {
		const own = () => (host.engine.data.workspace.weighed_sound_event ?? []).filter((x) => host.engine.isPackSound(x));
		return h('div', { class: 'union-wrap' }, sel, combo(typeof value === 'string' ? value : '', () => [...own().map((x) => ({ value: x, hint: tr('component.resourcePack') })), ...host.engine.suggestIds(now.attrs).map((x) => ({ value: x }))], {
			'data-path': id(path), placeholder: tr('component.namespaceName'), onvalue: (x: string, done: boolean) => host.set(path, done && host.engine.isPackSound(x) ? { sound_id: full(x) } : x, true, !done),
		}));
	}
	if (!kind) return h('div', { class: 'union-wrap' }, sel, form(host, cur, path, depth));
	const row = h('div', { class: 'union-row' }, sel,
		h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInComputERTip'), onclick: () => host.editProvider?.(path, kind) }, tr('component.editInComputER')));
	// A formula is edited in the calculator alone; an ID can be chosen here too.
	return h('div', { class: 'union-wrap' }, row, isObj(value) ? undefined : form(host, cur, path, depth));
}
/** Which providers a choice takes, when its value is an ID or a type: a number needs no calculator, and a range has two. */
function providerKind(host: FormHost, members: Ref[], cur: Ref): 'int' | 'float' | undefined {
	const kind = members.map((m) => /^context_(int|float)_provider$/.exec(m.n.k === 'str' ? m.n.at?.id?.registry ?? '' : '')?.[1]).find(Boolean) as 'int' | 'float' | undefined;
	if (!kind) return undefined;
	const c = host.engine.resolve(cur);
	return c.kind === 'string' || (c.kind === 'struct' && c.fields.some((f) => f.key === 'type')) ? kind : undefined;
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
		// A number stays the number of a constant.
		if (num(value) !== undefined) { const base = engine.generate(to); if (isObj(base) && 'value' in base) candidates.push({ ...base, value }); }
		// An environment attribute keeps its value when it gets or loses its modifier.
		if (to.n.k === 'mem') { const base = engine.generate(to); if (isObj(base) && 'argument' in base) candidates.push({ ...base, argument: value }); if (isObj(value) && value.argument !== undefined) candidates.push(value.argument); }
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
	// The list as it is when a button is clicked: values typed into it change it without drawing it again.
	const now = () => items(host.get(path)) ?? [];
	const itemRef = (i: number): Ref => (r.kind === 'list' ? r.item : r.kind === 'tuple' ? r.items[i] ?? { n: { k: 'any' }, e: {} } : { n: { k: 'num', t: r.num, r: r.range, at: r.attrs }, e: {} });
	const fixed = r.kind === 'tuple' || (!!r.len && r.len[0] !== null && r.len[0] === r.len[1] && list.length === r.len[0]);
	const max = r.kind === 'tuple' ? r.items.length : r.len?.[1] ?? Infinity;
	const write = (next: Val[]) => host.set(path, value !== undefined && !Array.isArray(value) && l ? ({ ...(host.get(path) as Obj), items: next } as Val) : next, true);
	const first = host.engine.resolve(itemRef(0), list[0]);
	const scalar = first.kind === 'number' || first.kind === 'bool';
	const rows = list.map((_, i) => {
		const f = !scalar && foldable(list[i]) ? foldButton([...path, i], list[i], () => row) : undefined;
		const row: HTMLElement = h('div', { class: (scalar ? 'item scalar' : 'item') + (f?.cls ?? '') },
		f ? h('span', { class: 'index foldable' }, f.button, String(i)) : h('span', { class: 'index' }, String(i)),
		f?.summary,
		h('div', { class: 'item-body', 'data-field': id([...path, i]) }, form(host, itemRef(i), [...path, i], depth + 1), h('div', { class: 'field-issues' })),
		h('div', { class: 'item-tools' },
			!fixed && list.length > 1 && btn('↑', tr('component.moveUp'), () => { if (i) { const n = [...now()]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; write(n); } }),
			!fixed && btn('⧉', tr('component.duplicate'), () => { const n = now(); if (n.length < max) write([...n.slice(0, i + 1), n[i], ...n.slice(i + 1)]); }),
			!fixed && btn('✕', tr('component.delete'), () => write(now().filter((_, j) => j !== i)), 'danger')));
		return row;
	});
	return h('div', { class: scalar && list.length <= 4 ? 'list inline' : 'list' }, ...rows,
		!fixed && list.length < max ? h('button', { type: 'button', class: 'add', 'data-path': id([...path, '%add']), onclick: () => write([...now(), host.engine.generate(itemRef(list.length))]) }, tr('component.addItem')) : undefined,
		r.kind !== 'tuple' && r.len ? h('small', { class: 'hint' }, tr('component.countValue', rangeText(r.len))) : undefined);
}

function structInput(host: FormHost, r: Extract<Resolved, { kind: 'struct' }>, path: Path, value: Val | undefined, depth: number): HTMLElement {
	if (value !== undefined && !isObj(value)) return mismatch(host, path, value, () => ({}));
	const obj: Obj = (value as Obj | undefined) ?? {};
	const box = h('div', { class: depth ? 'struct nested' : 'struct' });
	const has = (k: string) => Object.prototype.hasOwnProperty.call(obj, k);
	for (const f of r.fields) {
		if (host.hidden?.(path, f.key)) continue;
		if (!has(f.key) && f.optional) continue;
		const missing = !has(f.key);
		const p = [...path, f.key];
		const pages = host.editText && isBookPages(p) ? obj[f.key] : undefined;
		const fo = !missing && !Array.isArray(pages) && foldable(obj[f.key]) ? foldButton(p, obj[f.key], () => el) : undefined;
		const el: HTMLElement = h('div', { class: `field${missing ? ' missing' : ''}${fo?.cls ?? ''}`, 'data-field': id(p) },
			h('div', { class: 'field-head' },
				fo?.button,
				h('span', { class: 'key', title: typeText(host.engine, f.type) }, f.key),
				fo?.summary,
				f.optional ? undefined : h('span', { class: 'required', role: 'img', title: tr('component.required'), 'aria-label': tr('component.required') }, '*'),
				f.optional || f.deprecated ? btn('✕', tr('component.removeValue', f.key), () => host.set(p, undefined, true), 'danger') : undefined),
			f.desc ? h('div', { class: 'desc' }, ...rich(f.desc)) : undefined,
			missing
				? h('button', { type: 'button', class: 'primary small', onclick: () => host.set(p, (host.fresh?.(f.type) ?? host.engine.generate(f.type)), true) }, tr('component.fillInRequiredValue', f.key))
				: Array.isArray(pages) ? pagesButton(host, p, pages) : form(host, f.type, p, depth + 1),
			h('div', { class: 'field-issues' }));
		box.append(el);
	}
	for (const key of Object.keys(obj)) {
		if (r.fields.some((f) => f.key === key)) continue;
		const d = r.dyn.length ? host.engine.dynFor(r, key) ?? r.dyn[0] : undefined;
		const p = [...path, key];
		const rename = (k: string) => {
			if (!k || k === key || has(k)) return;
			host.set(path, Object.fromEntries(Object.entries((host.get(path) as Obj | undefined) ?? obj).map(([a, b]) => [a === key ? k : a, b])), true);
		};
		const fo = foldable(obj[key]) ? foldButton(p, obj[key], () => el) : undefined;
		const el: HTMLElement = h('div', { class: 'field dyn' + (fo?.cls ?? ''), 'data-field': id(p) },
			h('div', { class: 'field-head' },
				fo?.button,
				d ? combo(key, () => keyOptions(host, r, obj), { class: 'key-input', 'data-path': id([...p, '%key']), onvalue: (k: string, done: boolean) => { if (done) rename(k); } }) : h('span', { class: 'key' }, key),
				d ? keyButton(host, r, key, p) : undefined,
				d || r.open ? undefined : h('span', { class: 'badge unknown' }, tr('component.unknown')),
				fo?.summary,
				btn('✕', tr('component.removeValue', key), () => host.set(p, undefined, true), 'danger')),
			d ? form(host, host.engine.dynType(d, key), p, depth + 1) : rawInput(host, p, obj[key]),
			h('div', { class: 'field-issues' }));
		box.append(el);
	}
	const rest = r.fields.filter((f) => f.optional && !has(f.key) && !f.deprecated);
	if (rest.length) {
		const chips = rest.map((f) => h('button', { type: 'button', class: 'chip', title: `${typeText(host.engine, f.type)}${f.desc ? '\n\n' + f.desc : ''}`, onclick: () => host.set([...path, f.key], (host.fresh?.(f.type) ?? host.engine.generate(f.type)), true) }, `+ ${f.key}`));
		box.append(rest.length > 16 ? h('details', { class: 'chips-more' }, h('summary', {}, tr('component.optionalValues', rest.length)), h('div', { class: 'chips' }, ...chips)) : h('div', { class: 'chips' }, ...chips));
	}
	if (r.dyn.length) {
		// The keys the game has, when they are a few, as chips. Names of the project (scoreboard objectives) are only
		// suggested in the field below.
		const fixed = r.dyn.some((d) => host.engine.resolve(d.keyType).kind === 'enum');
		const options = keyOptions(host, r, obj).filter((o) => fixed || o.value.includes(':'));
		if (options.length && options.length <= 40) {
			box.append(h('div', { class: 'chips' }, ...options.map((o) => h('button', {
				type: 'button', class: 'chip', title: o.value,
				onclick: () => {
					const d = host.engine.dynFor(r, o.value);
					if (d) host.set([...path, writtenKey(o.value)], host.engine.generate(host.engine.dynType(d, o.value)), true);
				},
			}, '+ ' + short(o.value)))));
		}
		const adder = combo('', () => keyOptions(host, r, obj), {
			class: 'add-key', placeholder: tr('component.addKeyPressEnter'), 'data-path': id([...path, '%add']),
			onvalue: (k: string, done: boolean) => {
				if (!done || !k || has(k)) return;
				const d = host.engine.dynFor(r, k);
				if (d) host.set([...path, k], host.engine.generate(host.engine.dynType(d, k)), true);
			},
		});
		box.append(adder);
	}
	if (!r.fields.length && !r.dyn.length && !Object.keys(obj).length) box.append(h('div', { class: 'hint' }, r.attrs.presence ? tr('component.onlyPresence') : r.open ? tr('component.freeFormDataUseThe') : tr('component.thereIsNothingToSet')));
	return box;
}
export function keyOptions(host: FormHost, r: Extract<Resolved, { kind: 'struct' }>, obj: Obj) {
	return r.dyn.flatMap((d) => {
		const k = host.engine.resolve(d.keyType);
		if (k.kind === 'string') return host.engine.suggestIds(k.attrs);
		if (k.kind === 'enum') return k.values.map((v) => String(v.value));
		if (k.kind === 'union') return k.members.flatMap((m) => { const x = host.engine.resolve(m); return x.kind === 'string' ? host.engine.suggestIds(x.attrs) : []; });
		return [];
	}).filter((x) => !(x in obj) && !(short(x) in obj)).map((value) => ({ value }));
}
