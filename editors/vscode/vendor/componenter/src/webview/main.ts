import { language, setLanguage, tr } from '../core/i18n.ts';
import { GameData, full, short, type RawData, type WorkspaceIds } from '../core/data.ts';
import { Engine, TRANSIENT, type Fix, type FixOp, type Issue } from '../core/engine.ts';
import { categories, info, type Category } from '../core/info.ts';
import { outputs } from '../core/locate.ts';
import { additionOps, fixAll, suitsItem, validateComponents, type Context } from '../core/rules.ts';
import { clone, equal, get, set, type Obj, type Path, type Val } from '../core/value.ts';
import { combo, h, rich } from './dom.ts';
import { form, rawInput, type FormHost } from './form.ts';
import type { ItemState, ToExtension, ToWebview } from './protocol.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const post = (m: ToExtension) => vscode.postMessage(m);

let raw: RawData;
let workspace: WorkspaceIds = {};
let engine: Engine;
let state: ItemState;
const ui = { search: '', onlySuitable: true, output: 'give', showOutput: false, collapsed: new Set<string>(), rawCards: new Set<string>() };
const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

function applyLanguage() {
	setLanguage(state.lang);
	document.documentElement.lang = language();
}
function makeEngine() {
	if (engine?.data.version !== state.version) engine = new Engine(new GameData(raw, state.version));
	engine.data.workspace = workspace;
}
const ctx = (): Context => ({ components: state.components, itemId: state.itemId, count: state.format === 'command' ? undefined : state.count, predicate: state.predicate });

// ---- state changes --------------------------------------------------------------------------------

let timer: number | undefined;
function changed() {
	clearTimeout(timer);
	timer = window.setTimeout(send, 250);
	refreshIssues();
	renderOutput();
}
function send() {
	clearTimeout(timer);
	timer = undefined;
	post({ type: 'change', components: state.components, itemId: state.itemId, count: state.count });
}
/** Applies operations to the components and renders again. */
function applyOps(ops: FixOp[], focus?: string) {
	let c = state.components;
	for (const op of ops) c = set(c, op.path, op.value) as Obj;
	state = { ...state, components: c };
	renderSide();
	renderCards();
	changed();
	if (focus) {
		const el = document.querySelector(`[data-card="${CSS.escape(focus)}"]`);
		el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		el?.classList.add('flash');
	}
}
function toast(lines: string[], cls = '') {
	if (!lines.length) return;
	const t = h('div', { class: `toast ${cls}`, role: 'status' }, ...lines.map((l) => h('div', {}, l)));
	$('#toasts').append(t);
	setTimeout(() => t.remove(), cls === 'saved' ? 1500 : 6000);
}
function addComponent(id: string) {
	const a = additionOps(engine, ctx(), id);
	const key = a.ops.filter((o) => o.value !== undefined).map((o) => String(o.path[0])).find((k) => short(k) === id) ?? full(id);
	applyOps(a.ops, key);
	toast(a.notes);
}

const host: FormHost = {
	get engine() { return engine; },
	get snbt() { return state.format !== 'json'; },
	get: (path) => get(state.components, path),
	set(path, value, rerender) {
		const key = String(path[0]);
		const before = rerender ? shape(key) : '';
		state = { ...state, components: set(state.components, path, value) as Obj };
		changed();
		// Text typed into an id field only needs a new form when it changed which fields exist
		if (rerender && (shape(key) !== before || !(typeof value === 'string' && document.activeElement?.getAttribute('data-path') === JSON.stringify(path)))) setTimeout(() => renderCard(key));
	},
};
/** Keys of the form below a component: changes when fields appear or disappear. */
function shape(key: string): string {
	const walk = (v: Val | undefined, ref: ReturnType<Engine['component']>, d: number): string => {
		if (!ref || d > 8) return '';
		const r = engine.resolve(ref, v);
		if (r.kind === 'union') { const m = engine.pick(r.members, v); return m ? `u${r.members.indexOf(m)}(${walk(v, m, d + 1)})` : 'u?'; }
		if (r.kind === 'struct') return `{${r.fields.map((f) => f.key + (f.optional ? '?' : '') + ':' + (get(v, [f.key]) === undefined ? '-' : walk(get(v, [f.key]), f.type, d + 1))).join()}}`;
		if (r.kind === 'list' && Array.isArray(v)) return `[${v.map((x) => walk(x, r.item, d + 1)).join()}]`;
		return r.kind;
	};
	return walk(state.components[key], engine.component(short(key), state.components, state.itemId), 0);
}

// ---- layout ---------------------------------------------------------------------------------------

function renderAll() {
	const scroll = document.querySelector('#cards')?.scrollTop ?? 0;
	$('#app').replaceChildren(
		h('header', { id: 'top' }),
		h('div', { id: 'banner' }),
		h('div', { id: 'body' },
			h('nav', { id: 'side', 'aria-label': tr('Component list') },
				h('div', { class: 'side-head' },
					h('input', { type: 'search', id: 'search', placeholder: tr('Search components'), 'aria-label': tr('Search components'), value: ui.search, oninput: (e: Event) => { ui.search = (e.target as HTMLInputElement).value; renderSide(); } }),
					h('label', { class: 'small-check' }, h('input', { type: 'checkbox', checked: ui.onlySuitable, onchange: (e: Event) => { ui.onlySuitable = (e.target as HTMLInputElement).checked; renderSide(); } }), tr('Only those suited to this item'))),
				h('div', { id: 'side-list' })),
			h('main', { id: 'main' }, h('section', { id: 'issues', 'aria-live': 'polite' }), h('section', { id: 'cards' }))),
		h('footer', { id: 'output' }),
		h('div', { id: 'toasts' }),
	);
	renderTop();
	renderSide();
	renderCards();
	refreshIssues();
	renderOutput();
	$('#cards').scrollTop = scroll;
}

function renderTop() {
	const versions = [...raw.registries.versions].reverse();
	const version = h('select', { title: tr('Minecraft version ({0})', state.source), 'aria-label': tr('Minecraft version'), onchange: (e: Event) => post({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
		h('option', { value: 'auto' }, tr('Auto')), ...versions.map((v) => h('option', { value: v.id, selected: v.id === state.version }, v.release ? v.id : tr('{0} (pre-release)', v.id))));
	version.value = state.version;
	const canItem = !state.bound || state.canChangeItem;
	const item = canItem
		? combo(state.itemId ?? '', () => engine.data.ids('item').map((value) => ({ value })), {
			placeholder: tr('minecraft:item'), 'aria-label': tr('Item'), class: 'item-id',
			onvalue: (v: string, done: boolean) => {
				if (!done || !v || v === state.itemId) return;
				state = { ...state, itemId: v };
				renderSide(); renderCards(); changed();
			},
		})
		: h('span', { class: 'item-label' }, state.itemId ?? (state.predicate ? tr('item predicate') : state.label ?? tr('Item')));
	const count = !state.bound ? h('input', { type: 'number', min: 1, max: 99, value: String(state.count), title: tr('Count'), 'aria-label': tr('Count'), class: 'count', oninput: (e: Event) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 99) { state = { ...state, count: n }; changed(); } } }) : undefined;
	$('#top').replaceChildren(item, count ?? '', h('span', { class: 'grow' }), version,
		state.bound ? h('button', { type: 'button', id: 'dirty', class: 'icon', hidden: !dirty, title: tr('Unsaved changes (Ctrl+S to save)'), 'aria-label': tr('Unsaved changes (Ctrl+S to save)'), onclick: save }, '●') : '',
		state.file ? h('button', { type: 'button', class: 'link', title: tr('Show in document'), onclick: () => post({ type: 'reveal' }) }, state.file) : h('span', { class: 'hint' }, tr('New item')));
	$('#banner').replaceChildren(...(state.broken ? [h('div', { class: 'broken', role: 'alert' }, state.broken)] : []));
	document.body.classList.toggle('is-broken', !!state.broken);
}

// ---- sidebar --------------------------------------------------------------------------------------

function renderSide() {
	const list = $('#side-list');
	const scroll = list.scrollTop;
	const q = ui.search.trim().toLowerCase();
	const keys = new Map(Object.keys(state.components).map((k) => [short(k.replace(/^!/, '')), k]));
	const defaults = engine.data.defaults(state.itemId);
	const groups = new Map<Category, HTMLElement[]>();
	let hidden = 0;
	for (const id of engine.data.components()) {
		if (TRANSIENT.has(id)) continue;
		const i = info(id);
		if (q && ![id, i?.name ?? '', i?.desc ?? ''].some((s) => s.toLowerCase().includes(q))) continue;
		const key = keys.get(id);
		const suits = !state.itemId || suitsItem(engine, id, state.itemId);
		if (!suits && !key && ui.onlySuitable && !q) { hidden++; continue; }
		const isDefault = defaults && id in defaults;
		const removed = key?.startsWith('!');
		const row = h('div', { class: `comp${key ? ' on' : ''}${removed ? ' removed' : ''}${suits ? '' : ' unsuitable'}`, 'data-comp': id },
			h('button', {
				type: 'button', class: 'comp-main', title: `${id}\n${i?.desc ?? ''}${isDefault ? tr('\n\nDefault component of {0}', short(state.itemId!)) : ''}`,
				onclick: () => {
					if (!key) return addComponent(id);
					const el = document.querySelector(`[data-card="${CSS.escape(key)}"]`);
					el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
				},
			}, h('span', { class: 'comp-name' }, i?.name ?? id), h('span', { class: 'comp-id' }, id)),
			isDefault && !key ? h('span', { class: 'dot', title: tr('Has a default value') }) : undefined,
			key ? h('button', { type: 'button', class: 'icon', title: tr('Remove from the list'), 'aria-label': tr('Remove {0}', id), onclick: () => applyOps([{ path: [key] }]) }, '✕')
				: isDefault && !state.predicate ? h('button', { type: 'button', class: 'icon', title: tr('Remove this default component from the item'), 'aria-label': tr('Remove default {0}', id), onclick: () => applyOps([{ path: ['!' + full(id)], value: {} }], '!' + full(id)) }, '⊘') : undefined);
		const cat = i?.cat ?? 'misc';
		(groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(row);
	}
	const out: HTMLElement[] = [];
	for (const [cat, name] of Object.entries(categories()) as [Category, string][]) {
		const rows = groups.get(cat);
		if (rows) out.push(h('h3', {}, name), ...rows);
	}
	if (hidden) out.push(h('p', { class: 'hint' }, tr('{0} hidden because they do not suit this item', hidden)));
	if (!out.length) out.push(h('p', { class: 'hint' }, tr('No results.')));
	list.replaceChildren(...out);
	list.scrollTop = scroll;
}

// ---- component cards ------------------------------------------------------------------------------

function renderCards() {
	const el = $('#cards');
	const scroll = el.scrollTop;
	const keys = Object.keys(state.components);
	el.replaceChildren(...(keys.length ? keys.map(card) : [h('div', { class: 'empty' }, h('p', {}, tr('There are no components yet.')), h('p', { class: 'hint' }, tr('Select components in the list. Their required values and the components they need are filled in automatically.')))]));
	el.scrollTop = scroll;
	paintIssues();
}
function renderCard(key: string) {
	const old = document.querySelector(`[data-card="${CSS.escape(key)}"]`);
	if (!old || !(key in state.components)) return renderCards();
	const a = document.activeElement as HTMLInputElement | null;
	const focus = a?.getAttribute('data-path');
	const sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : undefined;
	const open = [...old.querySelectorAll('details')].map((d) => d.open);
	const next = card(key);
	next.querySelectorAll('details').forEach((d, i) => { d.open = open[i] ?? false; });
	old.replaceWith(next);
	if (focus) {
		const n = next.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(focus)}"]`);
		if (n) {
			n.focus();
			if (sel && sel[0] !== null) try { n.setSelectionRange(sel[0]!, sel[1]); } catch { /* not a text field */ }
		}
	}
	paintIssues();
}
function card(key: string): HTMLElement {
	const removal = key.startsWith('!');
	const id = short(removal ? key.slice(1) : key);
	const i = info(id);
	const ref = removal ? undefined : engine.component(id, state.components, state.itemId);
	const isRaw = ui.rawCards.has(key) || (!ref && !removal);
	const doc = engine.componentDoc(id);
	const def = engine.data.defaults(state.itemId)?.[id];
	const collapsed = ui.collapsed.has(key);
	const body = removal
		? h('div', { class: 'hint' }, tr('Removes this component, which the item has by default.'))
		: isRaw ? rawInput(host, [key], state.components[key]) : form(host, ref!, [key]);
	const tool = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `tool ${cls}`, title, onclick }, text);
	return h('article', { class: `card${removal ? ' removal' : ''}${collapsed ? ' collapsed' : ''}`, 'data-card': key },
		h('div', { class: 'card-head' },
			h('button', { type: 'button', class: 'icon fold', title: collapsed ? tr('Expand') : tr('Collapse'), 'aria-expanded': String(!collapsed), onclick: () => { if (collapsed) ui.collapsed.delete(key); else ui.collapsed.add(key); renderCard(key); } }, collapsed ? '▸' : '▾'),
			h('div', { class: 'card-title' }, h('strong', {}, (removal ? tr('Remove: ') : '') + (i?.name ?? id)), h('code', {}, key)),
			!removal && ref ? tool(isRaw ? tr('Form') : tr('Raw'), isRaw ? tr('Edit as a form') : tr('Edit the raw value'), () => { if (isRaw) ui.rawCards.delete(key); else ui.rawCards.add(key); renderCard(key); }) : undefined,
			!removal && def !== undefined && def !== null && !equal(def, state.components[key]) ? tool(tr('default'), tr('Reset to the default of {0}', short(state.itemId!)), () => applyOps([{ path: [key], value: clone(def) }])) : undefined,
			tool('✕', tr('Remove component'), () => applyOps([{ path: [key] }]), 'danger')),
		collapsed ? undefined : h('div', { class: 'card-body' },
			i || doc ? h('div', { class: 'desc' }, ...(i ? [document.createTextNode(i.desc)] : []), ...(doc ? [h('details', { class: 'doc' }, h('summary', {}, tr('Description from mcdoc')), h('div', {}, ...rich(doc)))] : [])) : undefined,
			h('div', { class: 'card-issues' }), body));
}

// ---- issues ---------------------------------------------------------------------------------------

let issues: Issue[] = [];
const ICON = { error: '✖', warning: '▲', info: 'ℹ' } as const;
function refreshIssues() {
	issues = validateComponents(engine, ctx());
	const n = (s: Issue['severity']) => issues.filter((i) => i.severity === s).length;
	const el = $('#issues');
	if (!Object.keys(state.components).length) el.replaceChildren();
	else {
		const fixable = issues.filter((i) => i.severity !== 'info' && i.fixes?.some((f) => f.preferred)).length;
		el.replaceChildren(h('div', { class: 'summary' },
			n('error') + n('warning') === 0 ? h('span', { class: 'ok' }, tr('✔ No problems')) : undefined,
			n('error') ? h('span', { class: 'sev-error' }, tr('✖ Errors {0}', n('error'))) : undefined,
			n('warning') ? h('span', { class: 'sev-warning' }, tr('▲ Warnings {0}', n('warning'))) : undefined,
			n('info') ? h('span', { class: 'sev-info' }, tr('ℹ Hints {0}', n('info'))) : undefined,
			h('span', { class: 'grow' }),
			fixable ? h('button', { type: 'button', class: 'primary small', onclick: () => { state = { ...state, components: fixAll(engine, ctx()) }; renderSide(); renderCards(); changed(); } }, tr('Fix all ({0})', fixable)) : undefined));
	}
	paintIssues();
}
function issueRow(i: Issue): HTMLElement {
	return h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon', 'aria-label': { error: tr('Error'), warning: tr('Warning'), info: tr('Hint') }[i.severity] }, ICON[i.severity]),
		h('span', { class: 'grow' }, i.message), ...(i.fixes ?? []).slice(0, 3).map((f: Fix) => h('button', { type: 'button', class: 'secondary small', onclick: () => applyOps(f.ops) }, f.title)));
}
/** Shows issues next to the closest rendered field. */
function paintIssues() {
	document.querySelectorAll('.card-issues, .field-issues').forEach((e) => e.replaceChildren());
	document.querySelectorAll('.has-error, .has-warning').forEach((e) => e.classList.remove('has-error', 'has-warning'));
	for (const i of issues) {
		const key = String(i.path[0]);
		const c = document.querySelector(`[data-card="${CSS.escape(key)}"]`);
		const side = document.querySelector(`[data-comp="${CSS.escape(short(key.replace(/^!/, '')))}"]`);
		if (i.severity !== 'info') { c?.classList.add(`has-${i.severity}`); side?.classList.add(`has-${i.severity}`); }
		const todo = i.code === 'missing' ? i.fixes?.[0]?.ops[0]?.path : undefined;
		// missing fields already render as a button
		if (todo && c?.querySelector(`.missing[data-field="${CSS.escape(JSON.stringify(todo))}"]`)) continue;
		let slot: Element | null | undefined;
		for (let p: Path = i.path; p.length > 1; p = p.slice(0, -1)) {
			slot = c?.querySelector(`[data-field="${CSS.escape(JSON.stringify(p))}"]`)?.querySelector(':scope > .field-issues');
			if (slot) break;
		}
		(slot ?? c?.querySelector('.card-issues'))?.append(issueRow(i));
	}
}

// ---- output ---------------------------------------------------------------------------------------

function renderOutput() {
	const el = $('#output');
	const out = outputs(state.itemId ?? 'minecraft:stick', state.components, state.count, !engine.data.atLeast('1.21.2'));
	const cur = out.find((o) => o.id === ui.output) ?? out[0];
	el.replaceChildren(
		h('div', { class: 'out-head' },
			h('button', { type: 'button', class: 'link', 'aria-expanded': String(ui.showOutput), onclick: () => { ui.showOutput = !ui.showOutput; renderOutput(); } }, tr('{0} Export', ui.showOutput ? '▾' : '▸')),
			...(ui.showOutput ? out.map((o) => h('button', { type: 'button', class: `tab${o === cur ? ' on' : ''}`, onclick: () => { ui.output = o.id; renderOutput(); } }, o.label)) : []),
			h('span', { class: 'grow' }),
			h('button', { type: 'button', class: 'secondary small', onclick: () => post({ type: 'copy', text: cur.text }) }, tr('Copy {0}', cur.label)),
			...(ui.showOutput ? [
				h('button', { type: 'button', class: 'secondary small', onclick: () => post({ type: 'insert', text: cur.text }) }, tr('Insert at cursor')),
				h('button', { type: 'button', class: 'secondary small', onclick: () => post({ type: 'newFile', text: cur.text, lang: cur.lang }) }, tr('New file')),
			] : [])),
		ui.showOutput ? h('pre', {}, cur.text) : '');
}

// ---- saving ---------------------------------------------------------------------------------------

/** Sends what was typed last, then saves the document. */
function save() {
	if (!raw) return;
	if (timer !== undefined) send();
	if (state.bound) post({ type: 'save' });
	else toast([tr('A new item is not part of a document. Use Export to copy or insert it.')]);
}
let dirty = false;
function showDirty() { document.querySelector('#dirty')?.toggleAttribute('hidden', !dirty); }
// Capture: text fields must not swallow the shortcut
window.addEventListener('keydown', (e) => {
	if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== 'KeyS') return;
	e.preventDefault();
	save();
}, true);

// ---- messages -------------------------------------------------------------------------------------

window.addEventListener('message', (e: MessageEvent<ToWebview>) => {
	const m = e.data;
	if (m.type === 'init') {
		raw = m.raw;
		workspace = m.workspace;
		state = m.state;
		ui.showOutput = !state.bound;
		applyLanguage();
		makeEngine();
		renderAll();
	} else if (m.type === 'state' && raw) {
		const pending = timer !== undefined && !m.reset;
		// Keep edits that have not been sent yet
		state = pending ? { ...m.state, components: state.components, itemId: state.itemId, count: state.count } : m.state;
		if (m.reset) { clearTimeout(timer); timer = undefined; ui.collapsed.clear(); ui.rawCards.clear(); }
		applyLanguage();
		makeEngine();
		renderAll();
	} else if (m.type === 'dirty') {
		dirty = m.dirty;
		showDirty();
	} else if (m.type === 'save') {
		save();
	} else if (m.type === 'saved') {
		document.querySelectorAll('.toast.saved').forEach((t) => t.remove());
		toast([m.ok ? tr('Saved') : tr('The document could not be saved.')], 'saved');
	} else if (m.type === 'ids') {
		workspace = m.workspace;
		if (engine) engine.data.workspace = workspace;
	}
});
// Do not lose the last keystrokes when the panel is hidden or closed
document.addEventListener('visibilitychange', () => { if (timer !== undefined) send(); });
window.addEventListener('blur', () => { if (timer !== undefined) send(); });
post({ type: 'ready' });
