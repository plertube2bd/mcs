// Finds item component maps inside of JSON files and commands, and writes them back.
import { tr } from './i18n.ts';
import { short, written } from './data.ts';
import { equal, isObj, num, Parser, set, toJson, toSnbt, type Node, type Obj, type ParseError, type Path, type Val } from './value.ts';

export interface Entry { key: string; keyStart: number; keyEnd: number; /** position after = or : */ eq?: number; value?: Node; valueText?: string; start: number; end: number }
export type TargetKind = 'json' | 'command' | 'snbt';
export interface Target {
	kind: TargetKind;
	/** Where the item starts: stable while its components are edited */
	anchor: number;
	/** Range of the whole item, for picking the target at the cursor */
	start: number;
	end: number;
	itemId?: string;
	itemRange?: [number, number];
	count?: number;
	predicate: boolean;
	/** Human readable origin */
	label: string;
	/** Range of `{…}` / `[…]`, if the item already has components */
	range?: [number, number];
	/** Where to write new components */
	insertAt: number;
	entries: Entry[];
	/** The components map, keys as written */
	components: Obj;
	errors: ParseError[];
	closed: boolean;
}

export interface TextEdit { start: number; end: number; text: string }

function entriesOf(n: Node): Entry[] {
	return (n.props ?? []).map((p) => ({ key: p.key, keyStart: p.keyStart, keyEnd: p.keyEnd, eq: p.colon, value: p.value, start: p.keyStart, end: p.value?.end ?? p.keyEnd }));
}
function mapOf(entries: Entry[]): Obj {
	let o: Obj = {};
	for (const e of entries) o = set(o, [e.key], e.value ? e.value.val : {}) as Obj;
	return o;
}

// ---- JSON / SNBT trees --------------------------------------------------------------------------

const COMPONENTS_FUNCTIONS = new Set(['set_components']);

/** Recursively collects item stacks of a parsed tree. `offer`: also return stacks without components. */
export function targetsInTree(root: Node, kind: 'json' | 'snbt', known: (id: string) => boolean, offer: (path: Path, n: Node) => boolean): Target[] {
	const out: Target[] = [];
	const prop = (n: Node, k: string) => n.props?.find((p) => p.key === k);
	const strProp = (n: Node, k: string) => { const v = prop(n, k)?.value; return v?.kind === 'string' ? v : undefined; };
	const visit = (n: Node, path: Path, ancestors: Node[]) => {
		if (n.kind === 'list') n.items!.forEach((x, i) => visit(x, [...path, i], [...ancestors, n]));
		if (n.kind !== 'object') return;
		const comp = prop(n, 'components');
		const id = strProp(n, 'id');
		const fn = strProp(n, 'function') ?? (strProp(n, 'type') && COMPONENTS_FUNCTIONS.has(short(strProp(n, 'type')!.val as string)) ? strProp(n, 'type') : undefined);
		const isFn = !!fn && COMPONENTS_FUNCTIONS.has(short(fn.val as string));
		const cnode = comp?.value?.kind === 'object' ? comp.value : undefined;
		// Empty ones in JSON are those of an item predicate still to be filled.
		const looksLikeComponents = cnode && (cnode.props!.length ? cnode.props!.some((p) => known(p.key)) : !!id || isFn || kind === 'json');
		const missing = !comp && (isFn || (!!id && offer(path, n)));
		if (looksLikeComponents || missing) {
			let itemNode = id;
			if (isFn) {
				// loot entry owning this function
				itemNode = undefined;
				for (const a of [...ancestors].reverse()) {
					const t = strProp(a, 'type');
					if (t && short(t.val as string) === 'item' && strProp(a, 'name')) { itemNode = strProp(a, 'name'); break; }
				}
			}
			const entries = cnode ? entriesOf(cnode) : [];
			const after = isFn ? prop(n, 'function') ?? prop(n, 'type') : prop(n, 'id');
			out.push({
				kind, anchor: n.start, start: n.start, end: n.end, itemId: itemNode?.val as string | undefined, itemRange: itemNode && [itemNode.start, itemNode.end],
				count: num(prop(n, 'count')?.value?.val), predicate: !id && !isFn,
				label: isFn ? 'set_components' : id ? String(path.filter((p) => typeof p === 'string').pop() ?? 'item') : tr('component.itemPredicate'),
				range: cnode && [cnode.start, cnode.end], insertAt: after?.value?.end ?? n.start + 1, entries, components: mapOf(entries), errors: [], closed: cnode ? !!cnode.closed : true,
			});
		}
		for (const p of n.props!) if (p.value) visit(p.value, [...path, p.key], [...ancestors, n]);
	};
	visit(root, [], []);
	return out;
}

/** Result slots that take an item stack even if it has no components yet. */
function offersComponents(path: Path, n: Node): boolean {
	const last = path[path.length - 1];
	const prev = path[path.length - 2];
	if (['result', 'output', 'icon', 'gives', 'item', 'Item', 'SelectedItem', 'sulfur_cube_content', 'use_remainder', 'using_converts_to'].includes(String(last))) return true;
	const lists = ['items', 'Items', 'Inventory', 'ArmorItems', 'HandItems', 'equipment', 'bundle_contents', 'charged_projectiles'];
	if (prev !== undefined && lists.includes(short(String(prev)))) return true;
	return path.length === 0 && n.props!.some((p) => p.key === 'count');
}

export interface Located { targets: Target[]; errors: ParseError[]; root?: Node }

export function locateJson(text: string, known: (id: string) => boolean): Located {
	const p = new Parser(text, 0, false);
	if (p.peek() === '') return { targets: [], errors: [] };
	const root = p.value();
	return { targets: targetsInTree(root, 'json', known, offersComponents), errors: p.errors, root };
}

// ---- commands -----------------------------------------------------------------------------------

export interface Token { text: string; start: number; end: number }

/** Splits at spaces outside of quotes and brackets. */
export function tokenize(line: string, base: number): Token[] {
	const out: Token[] = [];
	let i = 0;
	while (i < line.length) {
		while (i < line.length && /\s/.test(line[i])) i++;
		if (i >= line.length) break;
		const s = i;
		let depth = 0;
		let q = '';
		for (; i < line.length; i++) {
			const c = line[i];
			if (q) {
				if (c === '\\') i++;
				else if (c === q) q = '';
				continue;
			}
			if ((c === '"' || c === "'") && depth > 0) q = c;
			else if (c === '[' || c === '{' || c === '(') depth++;
			else if (c === ']' || c === '}' || c === ')') depth = Math.max(0, depth - 1);
			else if (/\s/.test(c) && depth === 0) break;
		}
		i = Math.min(i, line.length);
		out.push({ text: line.slice(s, i), start: base + s, end: base + i });
	}
	return out;
}

const ITEM_RE = /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+/;

/** Item argument `stick[food={…},!damage]`; `pos` at its start. */
export function parseItemArgument(text: string, pos: number, end: number): Target | undefined {
	const m = text.startsWith('$(', pos) ? /^\$\([^)]*\)/.exec(text.slice(pos, end)) : ITEM_RE.exec(text.slice(pos, end));
	if (!m) return undefined;
	const idEnd = pos + m[0].length;
	const t: Target = {
		kind: 'command', anchor: pos, start: pos, end: idEnd, itemId: m[0].startsWith('$') ? undefined : m[0], itemRange: [pos, idEnd], predicate: false, label: m[0],
		insertAt: idEnd, entries: [], components: {}, errors: [], closed: true,
	};
	if (text[idEnd] !== '[' || idEnd >= end) return t;
	const p = new Parser(text, idEnd + 1, true, end);
	t.closed = false;
	for (;;) {
		const c = p.peek();
		if (c === ']') { p.pos++; t.closed = true; break; }
		if (c === '') { p.err(tr('component.missingClosingBracket')); break; }
		const start = p.pos;
		const key = p.match(/!?\s*(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+/y) ?? p.match(/!?\$\([^)]*\)/y);
		if (!key) {
			p.err(tr('component.expectedAComponentName'));
			p.pos++;
			continue;
		}
		const e: Entry = { key: key.replace(/\s/g, ''), keyStart: start, keyEnd: p.pos, start, end: p.pos };
		t.entries.push(e);
		const eq = p.peek();
		if (eq === '=') {
			p.pos++;
			e.eq = p.pos;
			const d = p.peek();
			if (d === '' || d === ',' || d === ']') p.err(tr('component.expectedAValue'));
			else {
				e.value = p.value();
				e.end = e.value.end;
				e.valueText = text.slice(e.value.start, e.value.end);
			}
		} else if (!key.startsWith('!')) p.err(tr('component.expectedValue'), e.keyStart, e.keyEnd);
		const n = p.peek();
		if (n === ',') {
			const cp = p.pos++;
			if (p.peek() === ']') p.err(tr('component.trailingCommasAreNotAllowed'), cp, cp + 1);
		} else if (n !== ']') {
			if (n === '') { p.err(tr('component.missingClosingBracket')); break; }
			p.err(tr('component.expectedComma'));
			p.pos++;
		}
	}
	t.range = [idEnd, p.pos];
	t.end = p.pos;
	t.errors = p.errors;
	t.components = mapOf(t.entries);
	return t;
}

/** Number of tokens a target selector / name takes is always one; positions take three. */
function itemTokens(tok: Token[]): Token[] {
	const out: Token[] = [];
	const w = (i: number) => tok[i]?.text;
	for (let i = 0; i < tok.length; i++) {
		const t = tok[i].text.replace(/^[/$]+/, '');
		const prev = i === 0 ? '' : w(i - 1);
		const commandStart = i === 0 || prev === 'run';
		if (t === 'give' && commandStart && tok[i + 2]) out.push(tok[i + 2]);
		if (t === 'item' && commandStart && w(i + 1) === 'replace') {
			for (let j = i + 2; j < tok.length; j++) if (w(j) === 'with' && tok[j + 1]) { out.push(tok[j + 1]); break; }
		}
		if (t === 'loot' && commandStart) {
			for (let j = i + 1; j < tok.length; j++) {
				if (w(j) === 'mine' && tok[j + 4]) { out.push(tok[j + 4]); break; }
				if (w(j) === 'fish' && tok[j + 5]) { out.push(tok[j + 5]); break; }
			}
		}
	}
	return out.filter((t) => !['mainhand', 'offhand'].includes(t.text));
}

/** Commands of a function file with `\` continuations blanked out (offsets are preserved). */
export function* commands(text: string): Generator<{ line: string; start: number }> {
	const joined = text.replace(/\\[ \t]*\r?\n/g, (m) => ' '.repeat(m.length));
	let start = 0;
	while (start <= joined.length) {
		let end = joined.indexOf('\n', start);
		if (end < 0) end = joined.length;
		const line = joined.slice(start, end);
		if (/^\s*[^#\s]/.test(line)) yield { line: line.replace(/\r$/, ' '), start };
		start = end + 1;
	}
}

export function locateFunction(text: string, known: (id: string) => boolean): Located {
	const targets: Target[] = [];
	const errors: ParseError[] = [];
	for (const { line, start } of commands(text)) {
		// Parsers run on the joined text so that continuations are treated as spaces
		const src = { text: line };
		const tok = tokenize(line, 0);
		const itemTok = new Set(itemTokens(tok));
		for (const t of itemTok) {
			const x = parseItemArgument(src.text, t.start, line.trimEnd().length);
			if (x) targets.push(shiftTarget(x, start));
		}
		for (const t of tok) {
			if (itemTok.has(t) || !t.text.startsWith('{')) continue;
			const p = new Parser(line, t.start, true, t.end);
			const root = p.value();
			const found = targetsInTree(root, 'snbt', known, offersComponents);
			for (const f of found) targets.push(shiftTarget(f, start));
			if (found.length) errors.push(...p.errors.map((e) => ({ ...e, start: e.start + start, end: e.end + start })));
		}
	}
	for (const t of targets) errors.push(...t.errors);
	return { targets, errors };
}

function shiftNode(n: Node, d: number): Node {
	return {
		...n, start: n.start + d, end: n.end + d, items: n.items?.map((x) => shiftNode(x, d)),
		props: n.props?.map((p) => ({ ...p, keyStart: p.keyStart + d, keyEnd: p.keyEnd + d, colon: p.colon === undefined ? undefined : p.colon + d, value: p.value && shiftNode(p.value, d) })),
	};
}
function shiftTarget(t: Target, d: number): Target {
	const r = (x?: [number, number]): [number, number] | undefined => x && [x[0] + d, x[1] + d];
	return {
		...t, anchor: t.anchor + d, start: t.start + d, end: t.end + d, itemRange: r(t.itemRange), range: r(t.range), insertAt: t.insertAt + d,
		entries: t.entries.map((e) => ({ ...e, keyStart: e.keyStart + d, keyEnd: e.keyEnd + d, eq: e.eq === undefined ? undefined : e.eq + d, start: e.start + d, end: e.end + d, value: e.value && shiftNode(e.value, d) })),
		errors: t.errors.map((e) => ({ ...e, start: e.start + d, end: e.end + d })),
	};
}

/** Innermost target containing an offset. */
export function targetAt(targets: Target[], offset: number): Target | undefined {
	return targets.filter((t) => offset >= t.start && offset <= t.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
}

// ---- writing ------------------------------------------------------------------------------------

/** `food={…},!damage` */
export function commandComponents(components: Obj, old?: Target): string {
	return Object.keys(components).map((k) => {
		const o = old?.entries.find((e) => e.key === k);
		if (k.startsWith('!')) return k;
		const same = o?.value && equal(o.value.val, components[k]) && o.valueText !== undefined;
		return `${k}=${same ? o!.valueText : toSnbt(components[k])}`;
	}).join(',');
}

function indentOf(text: string, offset: number): string {
	const ls = text.lastIndexOf('\n', offset - 1) + 1;
	return /^[ \t]*/.exec(text.slice(ls, offset))![0];
}
export function detectIndent(text: string): string {
	const m = /\n([ \t]+)\S/.exec(text);
	if (!m) return text.includes('\n') ? '\t' : '';
	return m[1].startsWith('\t') ? '\t' : m[1];
}

/** Edit that replaces a target's components. */
export function writeComponents(text: string, t: Target, components: Obj): TextEdit {
	const empty = !Object.keys(components).length;
	if (t.kind === 'command') {
		const body = empty ? '' : `[${commandComponents(components, t)}]`;
		return t.range ? { start: t.range[0], end: t.range[1], text: body } : { start: t.insertAt, end: t.insertAt, text: body };
	}
	const normal: Obj = Object.fromEntries(Object.keys(components).map((k) => [k, k.startsWith('!') ? (isObj(components[k]) ? components[k] : {}) : components[k]]));
	if (t.kind === 'snbt') {
		const body = toSnbt(normal);
		return t.range ? { start: t.range[0], end: t.range[1], text: body } : { start: t.insertAt, end: t.insertAt, text: `,components:${body}` };
	}
	const unit = detectIndent(text);
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const fix = (s: string) => (eol === '\n' ? s : s.replace(/\n/g, eol));
	if (t.range) {
		const lead = indentOf(text, t.range[0]);
		const body = toJson(normal, unit, 0).replace(/\n/g, '\n' + lead);
		return { start: t.range[0], end: t.range[1], text: fix(body) };
	}
	const lead = indentOf(text, t.insertAt);
	const inline = !unit || !text.slice(t.start, t.insertAt).includes('\n');
	const body = inline ? toJson(normal, unit && '', 0) : toJson(normal, unit, 0).replace(/\n/g, '\n' + lead);
	return { start: t.insertAt, end: t.insertAt, text: fix(inline ? `, "components": ${body}` : `,\n${lead}"components": ${body}`) };
}

/** Edit that changes the item id. */
export function writeItem(t: Target, id: string): TextEdit | undefined {
	if (!t.itemRange) return undefined;
	return { start: t.itemRange[0], end: t.itemRange[1], text: t.kind === 'command' ? id : JSON.stringify(written(id)) };
}

// ---- output formats -----------------------------------------------------------------------------

export interface Output { id: string; label: string; text: string; lang: 'mcfunction' | 'json' }
export function outputs(itemId: string, components: Obj, count = 1, legacyIngredients = false): Output[] {
	const has = Object.keys(components).length > 0;
	const arg = itemId + (has ? `[${commandComponents(components)}]` : '');
	const stack: Obj = { id: itemId, ...(count !== 1 ? { count } : {}), ...(has ? { components } : {}) };
	const plainComponents: Val = Object.fromEntries(Object.entries(components).filter(([k]) => !k.startsWith('!')));
	return [
		{ id: 'give', label: '/give', text: `give @s ${arg}${count !== 1 ? ` ${count}` : ''}`, lang: 'mcfunction' },
		{ id: 'replace', label: 'item replace', text: `item replace entity @s weapon.mainhand with ${arg}${count !== 1 ? ` ${count}` : ''}`, lang: 'mcfunction' },
		{ id: 'summon', label: 'summon', text: `summon item ~ ~ ~ {Item:${toSnbt({ id: itemId, count, ...(has ? { components } : {}) })}}`, lang: 'mcfunction' },
		{ id: 'stack', label: tr('component.itemJSON'), text: toJson(stack), lang: 'json' },
		{ id: 'recipe', label: tr('component.recipe'), text: toJson({ type: 'minecraft:crafting_shapeless', category: 'misc', ingredients: [legacyIngredients ? { item: 'minecraft:stick' } : 'minecraft:stick'], result: stack }), lang: 'json' },
		{ id: 'loot', label: tr('component.lootTable'), text: toJson({ pools: [{ rolls: 1, entries: [{ type: 'minecraft:item', name: itemId, ...(has ? { functions: [{ function: 'minecraft:set_components', components }] } : {}) }] }] }), lang: 'json' },
		{ id: 'modifier', label: tr('component.itemModifier'), text: toJson({ function: 'minecraft:set_components', components }), lang: 'json' },
		{ id: 'predicate', label: tr('component.itemPredicate'), text: toJson({ items: itemId, components: plainComponents }), lang: 'json' },
	];
}
