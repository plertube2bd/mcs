// mcdoc -> compact JSON AST parser (https://spyglassmc.com/user/mcdoc/)
//
// Node shapes ("k" = kind). Every node may also carry: s (since), u (until), at (other attributes).
//   {k:'any'|'bool'} {k:'str',len} {k:'num',t,r} {k:'arr',t,r,len} {k:'lit',v}
//   {k:'list',i,len} {k:'tuple',i:[]} {k:'union',m:[]} {k:'enum',t,v:[{n,v,d,s,u}]}
//   {k:'struct',n,f:[{key|dyn|spread, t, o, d, s, u, at}]}
//   {k:'mem',i,p}: the field p of the struct i
//   {k:'ref',p,a:[]} {k:'param',n} {k:'disp',r,ix:[{st}|{dy:[]}],a}
const NUM = new Set(['byte', 'short', 'int', 'long', 'float', 'double']);

export function parseMcdoc(text, modulePath) {
	let i = 0;
	const uses = new Map();
	const pending = []; // nodes with unresolved paths
	const out = { defs: new Map(), dispatches: [] };
	let params = [];

	const fail = (m) => {
		const line = text.slice(0, i).split('\n').length;
		throw new Error(`${modulePath}:${line}: ${m} near ${JSON.stringify(text.slice(i, i + 30))}`);
	};
	/** Skips whitespace and comments; returns the collected doc comment. */
	function ws() {
		const doc = [];
		for (;;) {
			const c = text[i];
			if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '﻿') { i++; continue; }
			if (c === '/' && text[i + 1] === '/') {
				let e = text.indexOf('\n', i);
				if (e < 0) e = text.length;
				const l = text.slice(i, e);
				if (l.startsWith('///')) doc.push(l.slice(3).replace(/^ /, '').trimEnd());
				i = e;
				continue;
			}
			break;
		}
		return doc.length ? doc.join('\n').replace(/ ?\\$/gm, '').trim() : undefined;
	}
	const peek = (s) => { ws(); return text.startsWith(s, i); };
	const eat = (s) => (peek(s) ? ((i += s.length), true) : false);
	const expect = (s) => { if (!eat(s)) fail(`expected ${s}`); };
	function re(r) {
		ws();
		r.lastIndex = i;
		const m = r.exec(text);
		if (m) i += m[0].length;
		return m;
	}
	const word = (w) => {
		const save = i;
		const m = re(/[A-Za-z_][A-Za-z0-9_]*/y);
		if (m && m[0] === w) return true;
		i = save;
		return false;
	};
	const ident = () => { const m = re(/[\p{L}_][\p{L}\p{N}_]*/uy); if (!m) fail('expected identifier'); return m[0]; };
	function str() {
		const m = re(/"((?:[^"\\]|\\.)*)"/y);
		if (!m) fail('expected string');
		return JSON.parse(`"${m[1]}"`);
	}
	const path = () => {
		const m = re(/(?:::)?[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*/y);
		if (!m) fail('expected path');
		return m[0];
	};
	function absolute(p) {
		if (p.startsWith('::')) return p;
		const seg = p.split('::');
		let mod = modulePath;
		while (seg[0] === 'super') { mod = mod.slice(0, mod.lastIndexOf('::')); seg.shift(); }
		return `${mod}::${seg.join('::')}`;
	}
	const resolvePath = (p) => (!p.includes('::') && uses.has(p) ? uses.get(p) : absolute(p));

	/** [min, max, flags]; flags: 1 = min exclusive, 2 = max exclusive */
	function range() {
		const num = () => { const m = re(/-?(?:\d+(?:\.(?!\.)\d*)?|\.(?!\.)\d+)(?:[eE][+-]?\d+)?/y); return m ? Number(m[0]) : null; };
		const min = num();
		const exMin = min !== null && peek('<..') ? (i++, 1) : 0;
		if (!eat('..')) {
			if (min === null) fail('expected range');
			return [min, min, 0];
		}
		const exMax = text[i] === '<' ? (i++, 2) : 0;
		return [min, num(), exMin | exMax];
	}
	const optRange = () => (eat('@') ? range() : undefined);

	function attrTree(close) {
		const o = {};
		let n = 0;
		while (!peek(close)) {
			const m = re(/([A-Za-z_][A-Za-z0-9_]*)\s*=/y);
			if (m) o[m[1]] = attrValue();
			else o[n++] = attrValue();
			if (!eat(',')) break;
		}
		expect(close);
		return o;
	}
	function attrValue() {
		if (eat('(')) return attrTree(')');
		if (eat('[')) return Object.values(attrTree(']'));
		if (eat('{')) return attrTree('}');
		const t = type();
		return t.k === 'lit' ? t.v : t;
	}
	function attrs(target) {
		while (eat('#[')) {
			const n = ident();
			let v = true;
			if (eat('=')) v = attrValue();
			else if (eat('(')) v = attrTree(')');
			expect(']');
			if (n === 'since') target.s = v;
			else if (n === 'until') target.u = v;
			else {
				if (n === 'id' && typeof v === 'string') v = { registry: v };
				(target.at ??= {})[n] = v;
			}
		}
	}
	function type() {
		const a = {};
		attrs(a);
		let t = bare();
		// Member access: the value or the modifier of an environment attribute. That of block state predicates (`T[[key]]`) is not modelled.
		while (peek('[')) {
			const ix = indices();
			t = t.k === 'disp' && t.r === 'minecraft:environment_attribute' && ix.length === 1 && ix[0].st ? { k: 'mem', i: t, p: ix[0].st } : { k: 'any' };
		}
		return merge(t, a);
	}
	function merge(t, a) {
		if (a.s) t.s = a.s;
		if (a.u) t.u = a.u;
		if (a.at) t.at = { ...t.at, ...a.at };
		return t;
	}
	function bare() {
		ws();
		const c = text[i];
		if (c === '(') {
			i++;
			const m = [];
			while (!peek(')')) { m.push(type()); if (!eat('|')) break; }
			expect(')');
			return { k: 'union', m };
		}
		if (c === '[') {
			i++;
			const items = [];
			let tuple = false;
			while (!peek(']')) { items.push(type()); if (!eat(',')) break; tuple = true; }
			expect(']');
			if (items.length !== 1 || tuple) return { k: 'tuple', i: items };
			return clean({ k: 'list', i: items[0], len: optRange() });
		}
		if (c === '"') return { k: 'lit', v: str() };
		let m = re(/[a-z_0-9.-]+:(?!:)[a-z_0-9./-]+/y);
		if (m) {
			const node = { k: 'disp', r: m[0], ix: indices() };
			if (eat('<')) node.a = typeArgs();
			return node;
		}
		m = re(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[bBsSlLfFdD]?(?![\w.])/y);
		if (m) return { k: 'lit', v: Number(m[0].replace(/[bsldf]$/i, '')) };
		const p = path();
		if (p === 'any' || p === 'unsafe') return { k: 'any' };
		if (p === 'boolean') return { k: 'bool' };
		if (p === 'true' || p === 'false') return { k: 'lit', v: p === 'true' };
		if (p === 'string') return clean({ k: 'str', len: optRange() });
		if (NUM.has(p)) {
			const r = optRange();
			if (re(/\[\]/y)) return clean({ k: 'arr', t: p, r, len: optRange() });
			return clean({ k: 'num', t: p, r });
		}
		if (p === 'struct') return structDef();
		if (p === 'enum') return enumDef();
		if (params.includes(p)) return { k: 'param', n: p };
		const node = { k: 'ref', p };
		pending.push(node);
		if (eat('<')) node.a = typeArgs();
		return node;
	}
	function typeArgs() {
		const a = [];
		while (!peek('>')) { a.push(type()); if (!eat(',')) break; }
		expect('>');
		return a;
	}
	function indices() {
		expect('[');
		const ix = [];
		while (!peek(']')) {
			if (eat('[')) {
				const dy = [];
				do {
					const q = re(/"[^"]*"|%?[A-Za-z_][A-Za-z0-9_]*/y);
					if (!q) fail('expected accessor');
					dy.push(q[0].replace(/"/g, ''));
				} while (eat('.'));
				expect(']');
				ix.push({ dy });
			} else ix.push({ st: indexKey() });
			if (!eat(',')) break;
		}
		expect(']');
		return ix;
	}
	function indexKey() {
		ws();
		if (text[i] === '"') return str().replace(/^minecraft:/, '');
		const m = re(/%?[A-Za-z0-9_][A-Za-z0-9_./:-]*/y);
		if (!m) fail('expected index');
		return m[0].replace(/^minecraft:/, '');
	}
	function structDef() {
		const node = { k: 'struct', f: [] };
		if (!peek('{')) node.n = ident();
		structBody(node);
		if (node.n) define(node.n, node, params);
		return node;
	}
	function structBody(node) {
		expect('{');
		for (;;) {
			const d = ws();
			if (peek('}')) break;
			const f = {};
			if (d) f.d = d;
			attrs(f);
			if (eat('...')) f.spread = type();
			else {
				if (eat('[')) { f.dyn = type(); expect(']'); }
				else if (peek('"')) f.key = str();
				else f.key = ident();
				if (eat('?')) f.o = 1;
				expect(':');
				f.t = type();
			}
			node.f.push(f);
			if (!eat(',')) break;
		}
		expect('}');
	}
	function enumDef(doc) {
		expect('(');
		const t = ident();
		expect(')');
		const node = { k: 'enum', t, v: [] };
		if (!peek('{')) node.n = ident();
		expect('{');
		for (;;) {
			const d = ws();
			if (peek('}')) break;
			const v = {};
			if (d) v.d = d;
			attrs(v);
			v.n = ident();
			expect('=');
			v.v = bare().v;
			node.v.push(v);
			if (!eat(',')) break;
		}
		expect('}');
		if (node.n) define(node.n, node, params, doc);
		return node;
	}
	function define(name, node, ps, doc) {
		out.defs.set(`${modulePath}::${name}`, clean({ t: node, ps: ps.length ? ps : undefined, d: doc }));
	}
	function optParams() {
		const ps = [];
		if (eat('<')) {
			while (!peek('>')) { ps.push(ident()); if (!eat(',')) break; }
			expect('>');
		}
		return ps;
	}

	for (;;) {
		const d = ws();
		if (i >= text.length) break;
		const st = {};
		attrs(st);
		const kw = ident();
		if (kw === 'use') {
			const p = path();
			const name = word('as') ? ident() : p.slice(p.lastIndexOf('::') + 2);
			uses.set(name, absolute(p));
		} else if (kw === 'type') {
			const name = ident();
			params = optParams();
			expect('=');
			define(name, merge(type(), st), params, d);
			params = [];
		} else if (kw === 'struct') {
			const name = ident();
			params = optParams();
			const node = { k: 'struct', n: name, f: [] };
			structBody(node);
			define(name, merge(node, st), params, d);
			params = [];
		} else if (kw === 'enum') {
			merge(enumDef(d), st);
		} else if (kw === 'dispatch') {
			const r = re(/[a-z_0-9.-]+:[a-z_0-9./-]+/y)[0];
			const ix = indices();
			params = optParams();
			if (!word('to')) fail('expected to');
			const t = type();
			out.dispatches.push(clean({ r, ix: ix.map((x) => x.st), t, s: st.s, u: st.u, d, ps: params.length ? params : undefined }));
			params = [];
		} else fail(`unknown statement ${kw}`);
	}
	for (const n of pending) n.p = resolvePath(n.p);
	return out;
}

function clean(o) {
	for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
	return o;
}
