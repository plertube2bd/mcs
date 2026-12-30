// A .mcs file seen as a function file, so the editors made for .mcfunction work on it unchanged:
//   asm say hi;  /  asm { … }                  → the commands, as written
//   Text.Raw("…")                              → tellraw @a …
//   new Item("…"), .Give("…"), .SetSlot(n,"…") → give @s …
// Everything else is left out. Every character of the view knows where it came from, so ranges found in the
// view can be edited in the real file (`escape` turns the new text back into the literal's own spelling).

export type LiteralKind = 'regular' | 'verbatim' | 'raw';

export interface View {
	text: string;
	/** Real offset of each character of `text`, plus one past the end. */
	map: number[];
	/** Content ranges of the string literals shown in the view (real offsets). */
	literals: { start: number; end: number; kind: LiteralKind }[];
	/** Ranges of `text` that come from the file. */
	spans: [number, number][];
}

const isIdent = (c: string | undefined) => c !== undefined && /[A-Za-z0-9_\u0080-￿]/.test(c);

export function buildView(source: string): View {
	const view: View = { text: '', map: [], literals: [], spans: [] };
	let end = 0;
	const synthetic = (s: string, at: number) => { for (const c of s) { view.text += c; view.map.push(at); } };
	const line = (prefix: string, chars: string, offsets: number[], after: number) => {
		if (view.text) synthetic('\n', end);
		synthetic(prefix, offsets[0] ?? after);
		const from = view.text.length;
		for (let i = 0; i < chars.length; i++) { view.text += chars[i]; view.map.push(offsets[i]); }
		view.spans.push([from, view.text.length]);
		end = after;
	};
	const asmLine = (from: number, to: number) => {
		while (from < to && /\s/.test(source[from])) from++;
		for (let k = from; k < to; k++) {
			if (source[k] === '"' || source[k] === "'") k = stringEnd(source, k);
			else if (commentAt(source, k, from)) { to = k; break; }
		}
		while (to > from && /\s/.test(source[to - 1])) to--;
		if (to > from) line('', source.slice(from, to), Array.from({ length: to - from }, (_, i) => from + i), to);
	};

	let code = ''; // the code before the current position, without comments, for "what is this literal for"
	let i = 0;
	while (i < source.length) {
		const c = source[i];
		if (c === '/' && source[i + 1] === '/') { const e = source.indexOf('\n', i); i = e < 0 ? source.length : e; continue; }
		if (c === '/' && source[i + 1] === '*') { const e = source.indexOf('*/', i + 2); i = e < 0 ? source.length : e + 2; continue; }
		const literal = readLiteral(source, i);
		if (literal) {
			const prefix = purpose(code);
			if (prefix && literal.decoded && !literal.interpolated) {
				const { chars, offsets, start, stop, kind } = literal.decoded;
				if (!chars.includes('\n')) {
					line(prefix, chars, offsets, stop);
					view.literals.push({ start, end: stop, kind });
				}
			}
			code += '""';
			i = literal.end;
			continue;
		}
		if (c === 'a' && source.startsWith('asm', i) && !isIdent(source[i - 1]) && !isIdent(source[i + 3])) {
			let j = i + 3;
			while (j < source.length && /\s/.test(source[j])) j++;
			if (source[j] === '{') {
				const close = matchBrace(source, j);
				let from = j + 1;
				while (from < close) {
					let to = source.indexOf('\n', from);
					if (to < 0 || to > close) to = close;
					asmLine(from, to);
					from = to + 1;
				}
				i = close + 1;
				code += ';';
				continue;
			}
			// asm $"…" is a C# interpolated string: not shown
			if (j < source.length && !'$(=;.'.includes(source[j])) {
				const stop = commandEnd(source, j);
				asmLine(j, stop);
				i = stop;
				code += ';';
				continue;
			}
		}
		code += c;
		if (code.length > 400) code = code.slice(-200);
		i++;
	}
	view.map.push(end);
	return view;
}

/** What a string literal after this code is, as the start of the command that would take it. */
function purpose(code: string): string | undefined {
	const tail = code.slice(-120);
	if (/\bText\s*\.\s*Raw\s*\(\s*$/.test(tail)) return 'tellraw @a ';
	if (/\bnew\s+Item\s*\(\s*$/.test(tail)) return 'give @s ';
	if (/\.\s*Give\s*\(\s*$/.test(tail)) return 'give @s ';
	if (/\.\s*SetSlot\s*\([^;{}"]*,\s*$/.test(tail)) return 'give @s ';
	return undefined;
}

interface Decoded { chars: string; offsets: number[]; start: number; stop: number; kind: LiteralKind }

function readLiteral(s: string, i: number): { end: number; interpolated: boolean; decoded?: Decoded } | undefined {
	let j = i, verbatim = false, interpolated = false;
	while (s[j] === '@' || s[j] === '$') { if (s[j] === '@') verbatim = true; else interpolated = true; j++; }
	const q = s[j];
	if (q !== '"' && q !== "'") return undefined;
	if (q === '"' && s.startsWith('"""', j)) {
		let n = 3;
		while (s[j + n] === '"') n++;
		const close = s.indexOf('"'.repeat(n), j + n);
		const end = close < 0 ? s.length : close + n;
		const start = j + n, stop = close < 0 ? s.length : close;
		const chars = s.slice(start, stop);
		return { end, interpolated, decoded: close < 0 || chars.includes('\n') ? undefined : { chars, offsets: [...Array(chars.length)].map((_, k) => start + k), start, stop, kind: 'raw' } };
	}
	let k = j + 1, chars = '', depth = 0, readable = true;
	const offsets: number[] = [];
	while (k < s.length) {
		const c = s[k];
		if (interpolated && c === '{') { if (s[k + 1] === '{') { k += 2; continue; } depth++; k++; continue; }
		if (interpolated && c === '}') { if (depth > 0) depth--; else if (s[k + 1] === '}') k++; k++; continue; }
		if (depth > 0) { const inner = readLiteral(s, k); k = inner ? inner.end : k + 1; continue; }
		if (!verbatim && c === '\\') {
			const d = s[k + 1];
			// only the escapes that `escape` writes back the same way
			if (d === '"' || d === '\\' || d === "'") { chars += d; offsets.push(k); } else readable = false;
			k += 2;
			continue;
		}
		if (c === q) {
			if (verbatim && s[k + 1] === q) { chars += q; offsets.push(k); k += 2; continue; }
			break;
		}
		if (!verbatim && c === '\n') break;
		chars += c;
		offsets.push(k);
		k++;
	}
	const closed = s[k] === q;
	return {
		end: closed ? k + 1 : k, interpolated,
		decoded: closed && readable && q === '"' ? { chars, offsets, start: j + 1, stop: k, kind: verbatim ? 'verbatim' : 'regular' } : undefined,
	};
}

// The next four are as in the compiler (Preprocessor.cs).

/** Does a // comment start here? Only at the start of the code or after a space: the // of a URL is part of the command. */
const commentAt = (s: string, i: number, start: number) => s[i] === '/' && s[i + 1] === '/' && (i === start || /\s/.test(s[i - 1]));

/** The closing quote of a string in a command. A quote inside a word, or not closed on its line, is an apostrophe (say don't). */
function stringEnd(s: string, open: number): number {
	if (s[open] === "'" && open > 0 && /[\p{L}\p{Nd}]/u.test(s[open - 1])) return open;
	for (let k = open + 1; k < s.length && s[k] !== '\n'; k++) {
		if (s[k] === '\\') k++;
		else if (s[k] === s[open]) return k;
	}
	return open;
}

/** The closing brace of an asm block (braces inside comments and command strings do not count). */
function matchBrace(s: string, open: number): number {
	let depth = 0;
	for (let k = open; k < s.length; k++) {
		const c = s[k];
		if (c === '"' || c === "'") { k = stringEnd(s, k); continue; }
		if (commentAt(s, k, open + 1)) { while (k + 1 < s.length && s[k + 1] !== '\n') k++; continue; }
		if (c === '{') depth++;
		else if (c === '}' && --depth === 0) return k;
	}
	return s.length;
}

/** The end of a one-line asm command: ';' or an unmatched ')' outside quotes and brackets, a comment, or the line end. */
function commandEnd(s: string, from: number): number {
	let depth = 0, e = from;
	for (; e < s.length && s[e] !== '\n'; e++) {
		const c = s[e];
		if (c === '"' || c === "'") e = stringEnd(s, e);
		else if (commentAt(s, e, from)) break;
		else if (c === '{' || c === '[' || c === '(') depth++;
		else if (c === '}' || c === ']') depth--;
		else if (c === ')') { if (depth === 0) break; depth--; }
		else if (c === ';' && depth === 0) break;
	}
	return e;
}

/** Real offset of a view offset. */
export const realOffset = (v: View, offset: number) => v.map[Math.max(0, Math.min(offset, v.map.length - 1))];

/** View offset of a real offset, or -1 when that part of the file is not in the view. */
export function viewOffset(v: View, real: number): number {
	for (const [from, to] of v.spans) {
		if (real < v.map[from] || real > v.map[to]) continue;
		let o = from;
		while (o < to && v.map[o] < real) o++;
		return o;
	}
	return -1;
}

/** New text for the file at `real`, spelled for the literal it goes into. */
export function escapeAt(v: View, real: number, text: string): string {
	const kind = v.literals.find((l) => real >= l.start && real <= l.end)?.kind;
	if (kind === 'regular') return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');
	if (kind === 'verbatim') return text.replace(/"/g, '""');
	return text;
}
