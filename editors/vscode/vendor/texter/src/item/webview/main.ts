import { language, setTexts, tr } from '../core/i18n.ts';
import { htmlLang } from '../../langCodes.ts';
import { GameData, short, type RawData, type WorkspaceIds, setNamespacedIds, written } from '../core/data.ts';
import { Engine, TRANSIENT, type Fix, type FixOp, type Issue } from '../core/engine.ts';
import { categories, info, type Category } from '../core/info.ts';
import { outputs } from '../core/locate.ts';
import { additionOps, fixAll, suitsItem, validateComponents, type Context } from '../core/rules.ts';
import { clone, equal, get, set, type Obj, type Path, type Val } from '../core/value.ts';
import { combo, h, refocus, rich } from './dom.ts';
import { nameTag, form, isTextComponent, rawInput, type FormHost } from './form.ts';
import type { ItemState, ToExtension, ToWebview } from './protocol.ts';
import { preview } from './look.ts';
import { goesOn, undoKeys } from './undo.ts';
import { containerView } from './container.ts';
import type { Look } from '../core/look.ts';
import type { TextureData } from './protocol.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToExtension): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();
const post = (m: ToExtension) => vscode.postMessage(m);

let raw: RawData;
let workspace: WorkspaceIds = {};
let engine: Engine;
let state: ItemState;
const ui = { search: '', onlySuitable: true, output: 'give', showOutput: false, collapsed: new Set<string>(), /** Cards of text components opened; they start folded, as TextER edits them. */ expanded: new Set<string>(), rawCards: new Set<string>(), treeCards: new Set<string>() };

/** Answers of the extension about how items look, by the number of the question. */
const asked = new Map<number, (a: { looks: (Look | null)[]; textures: Record<string, TextureData> }) => void>();
let questions = 0;
const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

function applyLanguage() {
	document.documentElement.lang = htmlLang(language());
}
function makeEngine() {
	if (engine?.data.version !== state.version) engine = new Engine(new GameData(raw, state.version));
	engine.data.workspace = workspace;
}
const ctx = (): Context => ({ components: state.components, itemId: state.itemId, count: state.format === 'command' ? undefined : state.count, predicate: state.predicate });

// ---- state changes --------------------------------------------------------------------------------

let timer: number | undefined;
/** What can be undone. `known`: the item as it is after the last step. */
type Step = Pick<ItemState, 'components' | 'itemId' | 'count'>;
let undoStack: Step[] = [], redoStack: Step[] = [], known: Step;
const stepNow = (): Step => ({ components: state.components, itemId: state.itemId, count: state.count });
/** Notes that the item is another one now. */
function step() {
	const now = stepNow(), on = goesOn();
	if (JSON.stringify(now) === JSON.stringify(known)) return;
	if (!on) undoStack.push(known);
	if (undoStack.length > 200) undoStack.shift();
	redoStack = [];
	known = now;
}
function travel(from: Step[], to: Step[]) {
	if (!raw || state.broken || !from.length) return;
	to.push(stepNow());
	known = from.pop()!;
	state = { ...state, ...known };
	renderAll();
	changed();
}
undoKeys({ undo: () => travel(undoStack, redoStack), redo: () => travel(redoStack, undoStack), now: () => state?.components });
function changed() {
	step();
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
	const key = a.ops.filter((o) => o.value !== undefined).map((o) => String(o.path[0])).find((k) => short(k) === id) ?? written(id);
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
	editTag(path, registry, id) { if (timer !== undefined) send(); post({ type: 'editTag', path, registry, id }); },
	// Where the item is in a file, TextER edits it there.
	get editText() { return state.inFile ? (path: Path) => { if (timer !== undefined) send(); post({ type: 'editText', path }); } : undefined; },
	editItem(path) { if (timer !== undefined) send(); post({ type: 'openPart', path, kind: 'item' }); },
	editComponents(path) { if (timer !== undefined) send(); post({ type: 'openPart', path, kind: 'components' }); },
	// The predicate editor edits what is in a file.
	get editPredicate() { return state.inFile ? (path: Path, root: string) => { if (timer !== undefined) send(); post({ type: 'editPredicate', path, root }); } : undefined; },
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
		h('div', { id: 'look' }),
		h('header', { id: 'top' }),
		h('div', { id: 'banner' }),
		h('div', { id: 'body' },
			h('nav', { id: 'side', 'aria-label': tr('component.componentList') },
				h('div', { class: 'side-head' },
					h('input', { type: 'search', id: 'search', placeholder: tr('component.searchComponents'), 'aria-label': tr('component.searchComponents'), value: ui.search, oninput: (e: Event) => { ui.search = (e.target as HTMLInputElement).value; renderSide(); } }),
					h('label', { class: 'small-check' }, h('input', { type: 'checkbox', checked: ui.onlySuitable, onchange: (e: Event) => { ui.onlySuitable = (e.target as HTMLInputElement).checked; renderSide(); } }), tr('component.onlyThoseSuitedToThis'))),
				h('div', { id: 'side-list' })),
			h('main', { id: 'main' }, h('section', { id: 'cards' }))),
		h('footer', { id: 'output' }),
		h('div', { id: 'toasts' }),
	);
	renderTop();
	renderLook();
	renderSide();
	renderCards();
	refreshIssues();
	renderOutput();
	$('#cards').scrollTop = scroll;
}

/** How the item looks in the game, as the extension last worked it out. */
let look: Extract<ToWebview, { type: 'look' }> | undefined;
function renderLook() {
	const el = document.querySelector('#look');
	if (!el) return;
	el.replaceChildren(...(look ? [preview(look.look, look.textures, look.installed, look.version, look.font)] : []));
}

/** The state of the item in the header, as in the predicate and the item modifier editor. */
const issuesBox = h('span', { id: 'issues', 'aria-live': 'polite' });
function renderTop() {
	const versions = [...raw.registries.versions].reverse();
	const version = h('select', { title: tr('component.minecraftVersion', state.source), 'aria-label': tr('component.minecraftVersionLabel'), onchange: (e: Event) => post({ type: 'version', version: (e.target as HTMLSelectElement).value }) },
		h('option', { value: 'auto' }, tr('component.auto')), ...versions.map((v) => h('option', { value: v.id, selected: v.id === state.version }, v.release ? v.id : tr('component.preRelease', v.id))));
	version.value = state.version;
	const canItem = !state.bound || state.canChangeItem;
	const item = canItem
		? combo(state.itemId ?? '', () => engine.data.ids('item').map((value) => ({ value })), {
			placeholder: tr('component.minecraftItem'), 'aria-label': tr('component.item'), class: 'item-id',
			onvalue: (v: string, done: boolean) => {
				if (!done || !v || v === state.itemId) return;
				state = { ...state, itemId: v };
				renderSide(); renderCards(); changed();
			},
		})
		: h('span', { class: 'item-label' }, state.itemId ?? state.label ?? (state.predicate ? tr('component.itemPredicate') : tr('component.item')));
	const count = !state.bound || state.nested ? h('input', { type: 'number', min: 1, max: 99, value: String(state.count), title: tr('component.countLabel'), 'aria-label': tr('component.countLabel'), class: 'count', oninput: (e: Event) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 99) { state = { ...state, count: n }; changed(); } } }) : undefined;
	$('#top').replaceChildren(item, count ?? '', h('span', { class: 'grow' }), issuesBox, version,
		state.bound ? h('button', { type: 'button', id: 'dirty', class: 'icon', hidden: !dirty, title: tr('component.unsavedChangesCtrlSTo'), 'aria-label': tr('component.unsavedChangesCtrlSTo'), onclick: save }, '●') : '',
		state.file ? h('button', { type: 'button', class: 'link', title: tr('component.showInDocument'), onclick: () => post({ type: 'reveal' }) }, state.file) : h('span', { class: 'hint' }, tr('component.newItem')));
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
				type: 'button', class: 'comp-main', title: `${id}\n${i?.desc ?? ''}${isDefault ? tr('component.defaultComponentOf', short(state.itemId!)) : ''}`,
				onclick: () => {
					if (!key) return addComponent(id);
					const el = document.querySelector(`[data-card="${CSS.escape(key)}"]`);
					el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
				},
			}, h('span', { class: 'comp-name' }, i?.name ?? id), h('span', { class: 'comp-id' }, id)),
			isDefault && !key ? h('span', { class: 'dot', title: tr('component.hasADefaultValue') }) : undefined,
			key ? h('button', { type: 'button', class: 'icon', title: tr('component.removeFromTheList'), 'aria-label': tr('component.removeValue', id), onclick: () => applyOps([{ path: [key] }]) }, '✕')
				: isDefault && !state.predicate ? h('button', { type: 'button', class: 'icon', title: tr('component.removeThisDefaultComponentFrom'), 'aria-label': tr('component.removeDefault', id), onclick: () => applyOps([{ path: ['!' + written(id)], value: {} }], '!' + written(id)) }, '⊘') : undefined);
		const cat = i?.cat ?? 'misc';
		(groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(row);
	}
	const out: HTMLElement[] = [];
	for (const [cat, name] of Object.entries(categories()) as [Category, string][]) {
		const rows = groups.get(cat);
		if (rows) out.push(h('h3', {}, name), ...rows);
	}
	if (hidden) out.push(h('p', { class: 'hint' }, tr('component.hiddenBecauseTheyDoNot', hidden)));
	if (!out.length) out.push(h('p', { class: 'hint' }, tr('component.noResults')));
	list.replaceChildren(...out);
	list.scrollTop = scroll;
}

// ---- component cards ------------------------------------------------------------------------------

function renderCards() {
	const el = $('#cards');
	const scroll = el.scrollTop;
	const keys = Object.keys(state.components);
	el.replaceChildren(...(keys.length ? keys.map(card) : [h('div', { class: 'empty' }, h('p', {}, tr('component.thereAreNoComponentsYet')), h('p', { class: 'hint' }, tr('component.selectComponentsInTheList')))]));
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
			refocus(n);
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
	// A text component is edited in TextER: its card starts folded, with the button that opens it.
	const textER = !removal && !!ref && !!host.editText && isTextComponent(ref);
	const folded = textER ? ui.expanded : ui.collapsed;
	const collapsed = textER ? !ui.expanded.has(key) : ui.collapsed.has(key);
	// The items of a container are shown in the window of its block, as in the game.
	const asWindow = id === 'container' && !removal && !isRaw && !ui.treeCards.has(key);
	const body = removal
		? h('div', { class: 'hint' }, tr('component.removesThisComponentWhichThe'))
		: isRaw ? rawInput(host, [key], state.components[key])
		: asWindow ? containerView(state.components[key], {
			itemId: state.itemId,
			snbt: state.format !== 'json',
			title: look ? look.look.name.map((s) => s.text).join('') : short(state.itemId ?? ''),
			font: look?.font ?? 'editor',
			post,
			set: (list) => applyOps([{ path: [key], value: list }]),
			flush: () => send(),
			looks: (items, gui) => new Promise((resolve) => { const n = ++questions; asked.set(n, resolve); post({ type: 'looks', id: n, items, gui }); }),
		})
		: form(host, ref!, [key]);
	const tool = (text: string, title: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `tool ${cls}`, title, onclick }, text);
	return h('article', { class: `card${removal ? ' removal' : ''}${collapsed ? ' collapsed' : ''}`, 'data-card': key },
		h('div', { class: 'card-head' },
			h('button', { type: 'button', class: 'icon fold', title: collapsed ? tr('component.expand') : tr('component.collapse'), 'aria-expanded': String(!collapsed), onclick: () => { if (collapsed === (folded === ui.collapsed)) folded.delete(key); else folded.add(key); renderCard(key); } }, collapsed ? '▸' : '▾'),
			h('div', { class: 'card-title' }, h('strong', {}, (removal ? tr('component.removePrefix') : '') + (i?.name ?? id)), h('code', {}, key)),
			id === 'container' && !removal && ref && !isRaw ? tool(asWindow ? tr('component.tree') : tr('component.window'), asWindow ? tr('component.editAsATree') : tr('component.showInTheWindowOf'), () => { if (asWindow) ui.treeCards.add(key); else ui.treeCards.delete(key); renderCard(key); }) : undefined,
			!removal && ref ? tool(isRaw ? tr('component.form') : tr('component.raw'), isRaw ? tr('component.editAsAForm') : tr('component.editTheRawValue'), () => { if (isRaw) ui.rawCards.delete(key); else ui.rawCards.add(key); renderCard(key); }) : undefined,
			!removal && def !== undefined && def !== null && !equal(def, state.components[key]) ? tool(tr('component.default'), tr('component.resetToTheDefaultOf', short(state.itemId!)), () => applyOps([{ path: [key], value: clone(def) }])) : undefined,
			tool('✕', tr('component.removeComponent'), () => applyOps([{ path: [key] }]), 'danger')),
		collapsed ? undefined : h('div', { class: 'card-body' },
			i || doc ? h('div', { class: 'desc' }, ...(i ? [document.createTextNode(i.desc)] : []), ...(doc ? [h('details', { class: 'doc' }, h('summary', {}, tr('component.descriptionFromMcdoc')), h('div', {}, ...rich(doc)))] : [])) : undefined,
			h('div', { class: 'card-issues' }), body),
		// Once for the whole component, at the bottom, and there when the card is folded too.
		textER
			? h('div', { class: 'card-foot' }, h('button', { type: 'button', class: 'secondary textER', title: tr('component.editInTextERTip'), onclick: () => host.editText?.([key]) }, tr('component.editInTextER')))
			: undefined);
}

// ---- issues ---------------------------------------------------------------------------------------

let issues: Issue[] = [];
const ICON = { error: '✖', warning: '▲', info: 'ℹ' } as const;
function refreshIssues() {
	issues = validateComponents(engine, ctx());
	const n = (s: Issue['severity']) => issues.filter((i) => i.severity === s).length;
	if (!Object.keys(state.components).length) issuesBox.replaceChildren();
	else {
		const fixable = issues.filter((i) => i.severity !== 'info' && i.fixes?.some((f) => f.preferred)).length;
		issuesBox.replaceChildren(...[
			n('error') + n('warning') === 0 ? h('span', { class: 'state good' }, tr('component.noProblems')) : undefined,
			n('error') ? h('span', { class: 'state bad' }, tr('component.errors', n('error'))) : undefined,
			n('warning') ? h('span', { class: 'state warn' }, tr('component.warnings', n('warning'))) : undefined,
			n('info') ? h('span', { class: 'state info' }, tr('component.hints', n('info'))) : undefined,
			fixable ? h('button', { type: 'button', class: 'primary small', onclick: () => { state = { ...state, components: fixAll(engine, ctx()) }; renderSide(); renderCards(); changed(); } }, tr('component.fixAll', fixable)) : undefined].filter((x) => x !== undefined));
	}
	paintIssues();
}
function issueRow(i: Issue): HTMLElement {
	return h('div', { class: `issue sev-${i.severity}` }, h('span', { class: 'sev-icon', 'aria-label': { error: tr('component.error'), warning: tr('component.warning'), info: tr('component.hint') }[i.severity] }, ICON[i.severity]),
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
			h('button', { type: 'button', class: 'link', 'aria-expanded': String(ui.showOutput), onclick: () => { ui.showOutput = !ui.showOutput; renderOutput(); } }, tr('component.export', ui.showOutput ? '▾' : '▸')),
			...(ui.showOutput ? out.map((o) => h('button', { type: 'button', class: `tab${o === cur ? ' on' : ''}`, onclick: () => { ui.output = o.id; renderOutput(); } }, o.label)) : []),
			h('span', { class: 'grow' }),
			h('button', { type: 'button', class: 'secondary small', onclick: () => post({ type: 'copy', text: cur.text }) }, tr('component.copy', cur.label)),
			...(ui.showOutput ? [
				h('button', { type: 'button', class: 'secondary small', onclick: () => post({ type: 'insert', text: cur.text }) }, tr('component.insertAtCursor')),
				h('button', { type: 'button', class: 'secondary small', onclick: () => post({ type: 'newFile', text: cur.text, lang: cur.lang }) }, tr('component.newFile')),
			] : [])),
		ui.showOutput ? h('pre', {}, cur.text) : '');
}

// ---- saving ---------------------------------------------------------------------------------------

/** Sends what was typed last, then saves the document. */
function save() {
	if (!raw) return;
	if (timer !== undefined) send();
	if (state.bound) post({ type: 'save' });
	else toast([tr('component.aNewItemIsNot')]);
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
	if (m.type === 'tagNamed') { nameTag(host, m.path, m.id); return; }
	if (m.type === 'init') {
		setNamespacedIds(m.namespacedIds);
		setTexts(m.texts.lang, m.texts.own, m.texts.english);
		raw = m.raw;
		workspace = m.workspace;
		state = m.state;
		undoStack = []; redoStack = []; known = stepNow();
		ui.showOutput = !state.bound;
		applyLanguage();
		makeEngine();
		renderAll();
	} else if (m.type === 'state' && raw) {
		const pending = timer !== undefined && !m.reset;
		// Keep edits that have not been sent yet
		state = pending ? { ...m.state, components: state.components, itemId: state.itemId, count: state.count } : m.state;
		// What another editor changed in it can be undone here too.
		if (m.reset) { undoStack = []; redoStack = []; known = stepNow(); } else step();
		if (m.reset) { clearTimeout(timer); timer = undefined; ui.collapsed.clear(); ui.expanded.clear(); ui.rawCards.clear(); }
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
		toast([m.ok ? tr('component.saved') : tr('component.theDocumentCouldNotBeSaved')], 'saved');
	} else if (m.type === 'looks') {
		asked.get(m.id)?.(m);
		asked.delete(m.id);
	} else if (m.type === 'look') {
		// The same look again changes nothing; drawing it anew would hide the tooltip under the mouse.
		const same = look && JSON.stringify(look) === JSON.stringify(m);
		look = m;
		if (!same) renderLook();
		// The window of a container is named like the item.
		for (const t of document.querySelectorAll('.mc-window-title')) t.textContent = m.look.name.map((x) => x.text).join('');
	} else if (m.type === 'ids') {
		workspace = m.workspace;
		if (engine) engine.data.workspace = workspace;
	}
});
// Do not lose the last keystrokes when the panel is hidden or closed
document.addEventListener('visibilitychange', () => { if (timer !== undefined) send(); });
window.addEventListener('blur', () => { if (timer !== undefined) send(); });
post({ type: 'ready' });
