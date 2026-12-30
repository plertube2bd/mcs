// Value model + tolerant JSON / SNBT parser with source positions + serializers.
import { tr } from './i18n.ts';

export const RAW = '\u0000raw';
export const ARR = '\u0000arr';

/** A number (or SNBT expression) whose exact source text must be preserved, e.g. `1b`, `1.0`, `$(x)`. */
export interface RawValue { [RAW]: string }
/** `[B;..]`, `[I;..]`, `[L;..]` */
export interface TypedArray { [ARR]: 'B' | 'I' | 'L'; items: Val[] }
export type Obj = { [k: string]: Val };
export type Val = null | boolean | number | string | Val[] | Obj | RawValue | TypedArray;

export const isRaw = (v: unknown): v is RawValue => typeof v === 'object' && v !== null && RAW in v;
export const isTyped = (v: unknown): v is TypedArray => typeof v === 'object' && v !== null && ARR in v;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v) && !(RAW in v) && !(ARR in v);
export const items = (v: Val | undefined): Val[] | undefined => (Array.isArray(v) ? v : isTyped(v) ? v.items : undefined);

const NUM_RE = /^([+-]?(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)([uUsS]?[bBsSlLiIfFdD])?$/;
const HEX_RE = /^([+-]?)0([xXbB])([0-9a-fA-F_]+?)(?:[uUsS]?[sSlLiI])?$/;

/** Numeric value of a number or raw number; undefined when not numeric. */
export function num(v: Val | undefined): number | undefined {
	if (typeof v === 'number') return v;
	if (isRaw(v)) return rawNumber(v[RAW]);
	return undefined;
}
function rawNumber(s: string): number | undefined {
	const m = NUM_RE.exec(s);
	if (m) return Number(m[1].replace(/_/g, ''));
	const h = HEX_RE.exec(s);
	if (h) return (h[1] === '-' ? -1 : 1) * parseInt(h[3].replace(/_/g, ''), h[2].toLowerCase() === 'x' ? 16 : 2);
	return undefined;
}
/** SNBT suffix of a number in lower case, if any. */
export function suffix(v: Val | undefined): string | undefined {
	return isRaw(v) ? NUM_RE.exec(v[RAW])?.[2]?.slice(-1).toLowerCase() : undefined;
}
/** Whether a value is something we cannot analyse: macros, SNBT operations. */
export const isOpaque = (v: Val | undefined): boolean => (isRaw(v) && rawNumber(v[RAW]) === undefined) || (typeof v === 'string' && v.includes('$('));

export function equal(a: Val | undefined, b: Val | undefined): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}
export const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export interface Prop { key: string; keyStart: number; keyEnd: number; value?: Node; /** position after ':' */ colon?: number }
export interface Node {
	kind: 'object' | 'list' | 'string' | 'number' | 'literal' | 'error';
	start: number;
	end: number;
	val: Val;
	props?: Prop[];
	items?: Node[];
	closed?: boolean;
	quoted?: boolean;
}
export interface ParseError { start: number; end: number; message: string }

export class Parser {
	pos: number;
	errors: ParseError[] = [];
	constructor(readonly text: string, pos = 0, readonly snbt = false, readonly end = text.length) { this.pos = pos; }

	ws() {
		while (this.pos < this.end && ' \t\r\n﻿'.includes(this.text[this.pos])) this.pos++;
	}
	err(message: string, start = this.pos, end = Math.min(this.pos + 1, this.end)) { this.errors.push({ start, end, message }); }
	peek() { this.ws(); return this.pos < this.end ? this.text[this.pos] : ''; }

	value(): Node {
		const c = this.peek();
		if (c === '{') return this.object();
		if (c === '[') return this.list();
		if (c === '"' || (this.snbt && c === "'")) return this.string();
		if (this.snbt && this.text.startsWith('$(', this.pos)) return this.bare();
		if (/[A-Za-z0-9+\-._]/.test(c)) return this.bare();
		this.err(tr('component.expectedAValue'));
		return { kind: 'error', start: this.pos, end: this.pos, val: null };
	}

	object(): Node {
		const n: Node = { kind: 'object', start: this.pos, end: this.pos, val: {}, props: [] };
		const val = n.val as Obj;
		this.pos++;
		for (;;) {
			const c = this.peek();
			if (c === '}') { this.pos++; n.closed = true; break; }
			if (c === '') { this.err(tr('component.missingClosingBrace')); break; }
			const ks = this.pos;
			let key: string;
			if (c === '"' || (this.snbt && c === "'")) key = this.string().val as string;
			else {
				const m = this.match(/[A-Za-z0-9_+\-.$()]+/y);
				if (!m) {
					if (c === ',') { this.err(tr('component.expectedAKey')); this.pos++; continue; }
					this.err(tr('component.expectedAKey'));
					if (c === ']' || c === ')') break;
					this.pos++;
					continue;
				}
				if (!this.snbt) this.err(tr('component.keysMustBeEnclosedIn'), ks, this.pos);
				key = m;
			}
			const p: Prop = { key, keyStart: ks, keyEnd: this.pos };
			n.props!.push(p);
			if (this.peek() !== ':') {
				this.err(tr('component.expectedColon'), p.keyEnd, Math.min(p.keyEnd + 1, this.end));
			} else {
				this.pos++;
				p.colon = this.pos;
				const d = this.peek();
				if (d === '' || d === ',' || d === '}') this.err(tr('component.expectedAValue'));
				else {
					p.value = this.value();
					if (Object.prototype.hasOwnProperty.call(val, key)) this.err(tr('component.duplicateKey', key), p.keyStart, p.keyEnd);
					Object.defineProperty(val, key, { value: p.value.val, enumerable: true, configurable: true, writable: true });
					if (p.value.kind === 'error') { if (this.pos < this.end && !'},]'.includes(this.text[this.pos])) this.pos++; }
				}
			}
			const e = this.peek();
			if (e === ',') {
				const cp = this.pos++;
				if (!this.snbt && this.peek() === '}') this.err(tr('component.trailingCommasAreNotAllowed'), cp, cp + 1);
			} else if (e !== '}') {
				if (e === '' || e === ']') { this.err(tr('component.missingClosingBrace')); break; }
				this.err(tr('component.expectedComma'));
				if (!/["'A-Za-z0-9_]/.test(e)) this.pos++;
			}
		}
		n.end = this.pos;
		return n;
	}

	list(): Node {
		const n: Node = { kind: 'list', start: this.pos, end: this.pos, val: [], items: [] };
		this.pos++;
		let typed: 'B' | 'I' | 'L' | undefined;
		if (this.snbt) {
			const m = this.match(/\s*([BIL])\s*;/y);
			if (m) typed = m.trim()[0] as 'B';
		}
		for (;;) {
			const c = this.peek();
			if (c === ']') { this.pos++; n.closed = true; break; }
			if (c === '') { this.err(tr('component.missingClosingBracket')); break; }
			const before = this.pos;
			const v = this.value();
			if (v.kind !== 'error') n.items!.push(v);
			const e = this.peek();
			if (e === ',') {
				const cp = this.pos++;
				if (!this.snbt && this.peek() === ']') this.err(tr('component.trailingCommasAreNotAllowed'), cp, cp + 1);
			} else if (e !== ']') {
				if (e === '' || e === '}') { this.err(tr('component.missingClosingBracket')); break; }
				if (v.kind !== 'error') this.err(tr('component.expectedComma'));
				if (this.pos === before) this.pos++;
			}
		}
		const vals = n.items!.map((x) => x.val);
		n.val = typed ? { [ARR]: typed, items: vals } as TypedArray : vals;
		n.end = this.pos;
		return n;
	}

	string(): Node {
		const start = this.pos;
		const q = this.text[this.pos++];
		let s = '';
		let closed = false;
		while (this.pos < this.end) {
			const c = this.text[this.pos];
			if (c === q) { this.pos++; closed = true; break; }
			if (c === '\n' && !this.snbt) break;
			if (c === '\\') {
				const e = this.text[this.pos + 1];
				const simple: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', s: ' ', '"': '"', "'": "'", '\\': '\\', '/': '/' };
				const hex = /\\(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|U([0-9a-fA-F]{8}))/y;
				hex.lastIndex = this.pos;
				const m = hex.exec(this.text);
				if (m) {
					const cp = parseInt(m[1] ?? m[2] ?? m[3], 16);
					s += cp <= 0x10ffff ? String.fromCodePoint(cp) : '�';
					this.pos += m[0].length;
				} else if (e !== undefined && e in simple) { s += simple[e]; this.pos += 2; } else {
					this.err(tr('component.invalidEscapeSequence'), this.pos, this.pos + 2);
					s += e ?? '';
					this.pos += 2;
				}
				continue;
			}
			s += c;
			this.pos++;
		}
		if (this.pos > this.end) this.pos = this.end;
		if (!closed) this.err(tr('component.missingClosingQuote'), start, this.pos);
		return { kind: 'string', start, end: this.pos, val: s, quoted: true, closed };
	}

	bare(): Node {
		const start = this.pos;
		let t = '';
		for (;;) {
			const m = this.match(/[A-Za-z0-9_+\-.]+|\$\([^)]*\)/y);
			if (m) t += m; else break;
		}
		// SNBT operations: bool(..), uuid(..)
		if (this.snbt && this.text[this.pos] === '(' && /^[a-z]+$/.test(t)) {
			const m = this.match(/\([^)]*\)/y);
			if (m) t += m;
		}
		if (t === '') {
			this.err(tr('component.expectedAValue'));
			return { kind: 'error', start, end: this.pos, val: null };
		}
		const mk = (kind: Node['kind'], val: Val): Node => ({ kind, start, end: this.pos, val });
		if (t === 'true' || t === 'false') return mk('literal', t === 'true');
		if (!this.snbt) {
			if (t === 'null') return mk('literal', null);
			if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return mk('number', keepNumber(t));
			this.err(tr('component.invalidJSONValue', t), start, this.pos);
			return mk('error', t);
		}
		if (t.includes('$(') || t.includes('(')) return mk('number', { [RAW]: t });
		if (rawNumber(t) !== undefined) return mk('number', keepNumber(t));
		if (this.text[this.pos] === ':' && /^[a-z0-9_.-]+$/.test(t)) {
			const m = this.match(/:[a-z0-9_./-]*/y)!;
			this.err(tr('component.stringsContainingMustBeQuoted'), start, this.pos);
			return mk('string', t + m);
		}
		return mk('string', t);
	}

	match(re: RegExp): string | undefined {
		re.lastIndex = this.pos;
		const m = re.exec(this.text);
		if (!m || m.index + m[0].length > this.end) return undefined;
		this.pos += m[0].length;
		return m[0];
	}
}

function keepNumber(t: string): Val {
	const n = Number(t);
	return String(n) === t && !Object.is(n, -0) ? n : { [RAW]: t };
}

export function parse(text: string, snbt: boolean): { node: Node; errors: ParseError[] } {
	const p = new Parser(text, 0, snbt);
	const node = p.value();
	p.ws();
	if (p.pos < text.length) p.err(tr('component.unexpectedCharacters'), p.pos, text.length);
	return { node, errors: p.errors };
}

// ---- serialization ----------------------------------------------------------------------------

export function toJson(v: Val | undefined, indent = '\t', level = 0): string {
	const nl = indent ? '\n' + indent.repeat(level + 1) : '';
	const end = indent ? '\n' + indent.repeat(level) : '';
	if (v === undefined || v === null) return 'null';
	if (isRaw(v)) {
		const s = v[RAW];
		if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return s;
		const m = NUM_RE.exec(s);
		// keep big integers exact, otherwise normalise
		if (m && /^-?(0|[1-9]\d*)$/.test(m[1])) return m[1];
		const n = rawNumber(s);
		return n === undefined ? JSON.stringify(s) : String(n);
	}
	if (typeof v !== 'object') return JSON.stringify(v);
	const list = items(v);
	if (list) {
		if (!list.length) return '[]';
		const parts = list.map((x) => toJson(x, indent, level + 1));
		if (list.every((x) => typeof x !== 'object' || x === null || isRaw(x)) && parts.join(', ').length < 60) return `[${parts.join(indent ? ', ' : ',')}]`;
		return `[${nl}${parts.join(',' + nl)}${end}]`;
	}
	const keys = Object.keys(v as Obj);
	if (!keys.length) return '{}';
	return `{${nl}${keys.map((k) => `${JSON.stringify(k)}:${indent ? ' ' : ''}${toJson((v as Obj)[k], indent, level + 1)}`).join(',' + nl)}${end}}`;
}

export function toSnbt(v: Val | undefined): string {
	if (v === undefined || v === null) return '{}';
	if (isRaw(v)) return v[RAW];
	if (typeof v === 'string') return snbtString(v);
	if (typeof v === 'number') return snbtNumber(v);
	if (typeof v === 'boolean') return String(v);
	if (isTyped(v)) return `[${v[ARR]};${v.items.map(toSnbt).join(',')}]`;
	if (Array.isArray(v)) {
		// Lists must be homogeneous before 1.21.5: promote integers when mixed with decimals
		const nums = v.length > 0 && v.every((x) => typeof x === 'number');
		if (nums && v.some((x) => !Number.isInteger(x)) && v.some((x) => Number.isInteger(x)))
			return `[${v.map((x) => (Number.isInteger(x) ? `${x}.0` : snbtNumber(x as number))).join(',')}]`;
		return `[${v.map(toSnbt).join(',')}]`;
	}
	return `{${Object.keys(v as Obj).map((k) => `${/^[A-Za-z0-9._+-]+$/.test(k) ? k : snbtString(k)}:${toSnbt((v as Obj)[k])}`).join(',')}}`;
}
function snbtNumber(n: number): string {
	// Integers outside of the int range need an explicit long suffix
	return Number.isInteger(n) && Math.abs(n) > 2147483647 && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? `${n}L` : String(n);
}
function snbtString(s: string): string {
	const q = s.includes('"') && !s.includes("'") ? "'" : '"';
	let o = '';
	for (const c of s) o += c === '\\' ? '\\\\' : c === q ? '\\' + c : c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : c;
	return q + o + q;
}

/** Converts SNBT only constructs to plain JSON compatible values (used when switching formats). */
export function plain(v: Val): Val {
	return parse(toJson(v, ''), false).node.val;
}

export type Path = (string | number)[];

export function get(v: Val | undefined, path: Path): Val | undefined {
	for (const p of path) {
		if (typeof p === 'number') v = items(v)?.[p];
		else if (isObj(v)) v = Object.prototype.hasOwnProperty.call(v, p) ? v[p] : undefined;
		else return undefined;
	}
	return v;
}
/** Immutable set; `undefined` removes. */
export function set(v: Val | undefined, path: Path, x: Val | undefined): Val {
	if (!path.length) return x as Val;
	const [h, ...t] = path;
	if (typeof h === 'number') {
		const arr = [...(items(v) ?? [])];
		if (!t.length && x === undefined) arr.splice(h, 1);
		else arr[h] = set(arr[h], t, x);
		return isTyped(v) ? ({ ...v, items: arr } as TypedArray) : arr;
	}
	const o: Obj = isObj(v) ? { ...v } : {};
	if (!t.length && x === undefined) delete o[h];
	else o[h] = set(o[h], t, x);
	return o;
}

/** Finds the node for a path; falls back to the closest existing ancestor. */
export function nodeAt(node: Node, path: Path): { node: Node; prop?: Prop; exact: boolean } {
	let prop: Prop | undefined;
	for (const p of path) {
		if (typeof p === 'number') {
			const n = node.items?.[p];
			if (!n) return { node, prop, exact: false };
			node = n;
			prop = undefined;
		} else {
			const pr = node.props?.filter((x) => x.key === p && x.value).pop();
			if (!pr) return { node, prop, exact: false };
			prop = pr;
			node = pr.value!;
		}
	}
	return { node, prop, exact: true };
}
