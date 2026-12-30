// Resolves mcdoc types for a game version and validates / generates values.
import { tr } from './i18n.ts';
import { full, GameData, short, type Dispatch, type MNode, type Range } from './data.ts';
import { ARR, get, isObj, isOpaque, isRaw, isTyped, items, num, parse, RAW, suffix, type Obj, type Path, type Val } from './value.ts';

/** Enclosing struct while resolving `[[type]]`, `%parent` … */
export interface Frame { value: Val | undefined; key?: string; parent?: Frame }
export interface Env { params?: Map<string, Ref>; frame?: Frame; key?: string; depth?: number }
/** A type that has not been resolved yet. */
export interface Ref { n: MNode; e: Env }

export interface Field { key: string; type: Ref; optional: boolean; desc?: string; deprecated?: boolean }
export interface DynField { keyType: Ref; type: Ref; desc?: string }
export interface EnumValue { name: string; value: string | number; desc?: string }
export type Resolved = { attrs: Record<string, any>; name?: string } & (
	| { kind: 'any' }
	| { kind: 'bool' }
	| { kind: 'string'; len?: Range }
	| { kind: 'number'; num: string; range?: Range }
	| { kind: 'array'; num: string; range?: Range; len?: Range }
	| { kind: 'literal'; value: string | number | boolean }
	| { kind: 'list'; item: Ref; len?: Range }
	| { kind: 'tuple'; items: Ref[] }
	| { kind: 'enum'; base: string; values: EnumValue[] }
	| { kind: 'union'; members: Ref[] }
	| { kind: 'struct'; fields: Field[]; dyn: DynField[]; open: boolean; frame: Frame }
);

export type Severity = 'error' | 'warning' | 'info';
export interface Fix { title: string; ops: FixOp[]; preferred?: boolean }
export type FixOp = { path: Path; value?: Val } /* value undefined = remove */;
export interface Issue { path: Path; severity: Severity; code: string; message: string; fixes?: Fix[]; /** report on the key instead of the value */ onKey?: boolean }

export const COMPONENT = 'minecraft:data_component';
export const TRANSIENT = new Set(['creative_slot_lock', 'map_post_processing', 'additional_trade_cost']);

/** Whether an item has a component, whatever is in it: `{}`. The other way to ask for one is by its contents. */
const PRESENCE = 'minecraft:data_component_existence_predicate', CONTENTS = 'minecraft:data_component_predicate';

const INT_LIMITS: Record<string, [number, number]> = { byte: [-128, 127], short: [-32768, 32767], int: [-2147483648, 2147483647] };
const isIntType = (t: string) => t !== 'float' && t !== 'double';

/** Language neutral: `1 ~ 99`, `≥ 0`, `> 0, < 1` */
export function rangeText(r: Range): string {
	const [a, b, f] = r;
	if (a !== null && a === b) return `${a}`;
	if (a !== null && b !== null && !f) return `${a} ~ ${b}`;
	const min = a === null ? '' : `${f & 1 ? '>' : '≥'} ${a}`, max = b === null ? '' : `${f & 2 ? '<' : '≤'} ${b}`;
	return [min, max].filter(Boolean).join(', ');
}
export function inRange(n: number, r?: Range): boolean {
	if (!r) return true;
	const [a, b, f] = r;
	return (a === null || (f & 1 ? n > a : n >= a)) && (b === null || (f & 2 ? n < b : n <= b));
}

export class Engine {
	/** Overrides for generated defaults; set by presets.ts */
	constructor(readonly data: GameData) {}

	// ---- resolution ---------------------------------------------------------------------------

	componentDispatch(id: string): Dispatch | undefined {
		return this.data.raw.schema.disp[COMPONENT][short(id)]?.find((d) => this.data.active(d));
	}
	/** Type of a component inside of `components` of an item with the given id. */
	component(id: string, components: Obj, itemId?: string): Ref | undefined {
		const d = this.componentDispatch(id);
		if (!d) return undefined;
		const parent: Frame = { value: itemId ? { id: itemId, components } : { components } };
		return { n: d.t, e: { frame: { value: components, parent }, key: short(id) } };
	}
	componentDoc(id: string): string | undefined {
		const d = this.componentDispatch(id);
		return d?.d ?? (d?.t.k === 'ref' ? this.data.raw.schema.defs[d.t.p!]?.d : undefined);
	}

	private lookup(registry: string, key: string | undefined, env: Env, args?: MNode[]): Ref[] {
		const reg = this.data.raw.schema.disp[registry];
		if (registry.startsWith('mcdoc:block') && key !== undefined) {
			const b = this.blockDispatch(registry, key);
			if (b) return [{ n: b, e: {} }];
		}
		if (!reg) return [];
		const find = (k: string) => reg[k]?.filter((d) => this.data.active(d)).map((d): Ref => ({ n: d.t, e: { ...env, params: d.ps && args ? new Map(d.ps.map((p, i) => [p, { n: args[i] ?? { k: 'any' }, e: env }])) : undefined } })) ?? [];
		if (key === undefined) return find('%none');
		const r = find(short(key));
		return r.length ? r : find('%unknown');
	}
	private blockDispatch(registry: string, key: string): MNode | undefined {
		const states = this.data.blockStates(key);
		if (!states) return undefined;
		if (registry === 'mcdoc:block_state_keys') return { k: 'enum', t: 'string', v: Object.keys(states).map((n) => ({ n, v: n })) };
		if (registry === 'mcdoc:block_item_states' || registry === 'mcdoc:block_states')
			return { k: 'struct', f: Object.entries(states).map(([key, vals]) => ({ key, o: 1 as const, t: { k: 'enum', t: 'string', v: vals.map((v) => ({ n: v, v })) } })) };
		return undefined;
	}
	private access(env: Env, dy: string[]): string | undefined {
		let frame = env.frame;
		let i = 0;
		while (dy[i] === '%parent') { frame = frame?.parent; i++; }
		if (dy[i] === '%key') return i === 0 ? env.key : frame?.key;
		const v = get(frame?.value, dy.slice(i));
		return typeof v === 'string' ? v : undefined;
	}

	/** A type as it is written in the definitions, or the only choice there is in this version. */
	single(ref: Ref): MNode | undefined {
		let n: MNode | undefined = ref.n;
		while (n?.k === 'union') { const m: MNode[] = n.m!.filter((x) => this.data.active(x)); n = m.length === 1 ? m[0] : undefined; }
		return n;
	}
	/** Its name, when it has one. */
	named(ref: Ref): string | undefined {
		const n = this.single(ref);
		return n?.k === 'ref' ? n.p : undefined;
	}
	/** Resolves a type; `value` is the current value (needed for dispatched struct fields). */
	resolve(ref: Ref, value?: Val): Resolved {
		return this.res(ref.n, ref.e, value, {}, 0);
	}
	private res(n: MNode, e: Env, value: Val | undefined, outer: Record<string, any>, depth: number): Resolved {
		const attrs = n.at ? { ...n.at, ...outer } : outer;
		if (depth > 40) return { kind: 'any', attrs };
		switch (n.k) {
			case 'bool': return { kind: 'bool', attrs };
			case 'str': return { kind: 'string', len: n.len, attrs };
			case 'num': return { kind: 'number', num: n.t, range: n.r, attrs };
			case 'arr': return { kind: 'array', num: n.t, range: n.r, len: n.len, attrs };
			case 'lit': return { kind: 'literal', value: n.v, attrs };
			case 'list': return { kind: 'list', item: { n: n.i, e }, len: n.len, attrs };
			case 'tuple': return { kind: 'tuple', items: n.i.map((x: MNode) => ({ n: x, e })), attrs };
			case 'enum': return {
				kind: 'enum', base: n.t, name: n.n, attrs,
				values: n.v.filter((x: any) => this.data.active(x)).map((x: any) => ({ name: x.n, value: x.v, desc: x.d })),
			};
			case 'param': {
				const p = e.params?.get(n.n!);
				return p ? this.res(p.n, argEnv(p, e), value, attrs, depth + 1) : { kind: 'any', attrs };
			}
			case 'ref': {
				const d = this.data.raw.schema.defs[n.p!];
				if (!d) return { kind: 'any', attrs };
				const r = this.res(d.t, this.refEnv(n, e, d.ps), value, attrs, depth + 1);
				return r.name ? r : { ...r, name: n.p!.slice(n.p!.lastIndexOf('::') + 2) };
			}
			case 'disp': {
				const refs = this.dispRefs(n, e);
				if (!refs.length) return { kind: 'any', attrs };
				if (refs.length === 1) return this.res(refs[0].n, refs[0].e, value, n.r === PRESENCE ? { ...attrs, presence: true } : attrs, depth + 1);
				return { kind: 'union', members: refs, attrs };
			}
			case 'mem': {
				const of = this.res(n.i, e, undefined, {}, depth + 1);
				const f = of.kind === 'struct' ? of.fields.find((x) => x.key === n.p) : undefined;
				return f ? this.res(f.type.n, f.type.e, value, attrs, depth + 1) : { kind: 'any', attrs };
			}
			case 'union': {
				const members = this.meant(this.flatUnion({ n, e }));
				if (members.length === 1) return this.res(members[0].n, members[0].e, value, attrs, depth + 1);
				if (!members.length) return { kind: 'any', attrs };
				return { kind: 'union', members, attrs };
			}
			case 'struct': {
				const frame: Frame = { value, key: e.key, parent: e.frame };
				const out = { kind: 'struct' as const, fields: [] as Field[], dyn: [] as DynField[], open: false, frame, name: n.n, attrs };
				this.fields(n, { params: e.params, frame }, value, out, depth);
				return out;
			}
			default: return { kind: 'any', attrs };
		}
	}
	private refEnv(n: MNode, e: Env, ps?: string[]): Env {
		if (!ps) return { frame: e.frame, key: e.key };
		return { frame: e.frame, key: e.key, params: new Map(ps.map((p, i) => [p, { n: n.a?.[i] ?? { k: 'any' }, e }])) };
	}
	private dispRefs(n: MNode, e: Env): Ref[] {
		return n.ix!.flatMap((x) => (x.st !== undefined ? (x.st === '%fallback' ? [] : this.lookup(n.r, x.st, e, n.a)) : this.lookup(n.r, this.access(e, x.dy!), e, n.a)));
	}
	/**
	 * Of the two ways to ask for a component, the one it has. A component with a predicate for its contents reads
	 * `{}` as that too, so its presence is no choice of its own; for the others there is nothing but that.
	 */
	private meant(members: Ref[]): Ref[] {
		if (!members.some((m) => m.n.k === 'disp' && m.n.r === PRESENCE)) return members;
		// `()` in mcdoc: no value at all.
		const some = members.filter((m) => m.n.k !== 'disp' || !this.dispRefs(m.n, m.e).every((r) => r.n.k === 'union' && !r.n.m?.length));
		return some.some((m) => m.n.r === CONTENTS) ? some.filter((m) => m.n.r !== PRESENCE) : some;
	}
	/** Expands nested unions and aliases to unions, dropping members unavailable in this version. */
	private flatUnion(ref: Ref, depth = 0): Ref[] {
		const { n, e } = ref;
		if (!this.data.active(n)) return [];
		if (depth > 20) return [ref];
		if (n.k === 'union' && (depth === 0 || !n.at)) return n.m!.flatMap((m) => this.flatUnion({ n: m, e }, depth + 1));
		if (n.k === 'union') return n.m!.flatMap((m) => this.flatUnion({ n: { ...m, at: { ...n.at, ...m.at } }, e }, depth + 1));
		if (n.k === 'ref') {
			const d = this.data.raw.schema.defs[n.p!];
			if (d?.t.k === 'union') return this.flatUnion({ n: d.t, e: this.refEnv(n, e, d.ps) }, depth + 1);
		}
		if (n.k === 'param') {
			const p = e.params?.get(n.n!);
			if (p) return this.flatUnion({ n: p.n, e: argEnv(p, e) }, depth + 1);
		}
		return [ref];
	}
	private fields(n: MNode, e: Env, value: Val | undefined, out: { fields: Field[]; dyn: DynField[]; open: boolean; frame: Frame }, depth: number) {
		for (const f of n.f!) {
			if (!this.data.active(f)) continue;
			if (f.spread) {
				if (this.data.active(f.spread)) this.spread({ n: f.spread, e }, value, out, depth + 1);
			} else if (f.dyn) {
				const kt = f.dyn;
				const k = kt.k === 'disp' ? this.res(kt, e, undefined, {}, 0) : undefined;
				if (k?.kind === 'enum') for (const v of k.values) this.push(out, { key: String(v.value), type: { n: f.t!, e: { ...e, key: String(v.value) } }, optional: true });
				else out.dyn.push({ keyType: { n: kt, e }, type: { n: f.t!, e }, desc: f.d });
			} else {
				this.push(out, { key: f.key!, type: { n: f.t!, e: { ...e, key: f.key } }, optional: !!f.o, desc: f.d, deprecated: typeof f.at?.deprecated === 'string' ? this.data.atLeast(f.at.deprecated) : !!f.at?.deprecated });
			}
		}
	}
	private push(out: { fields: Field[] }, f: Field) {
		const i = out.fields.findIndex((x) => x.key === f.key);
		if (i >= 0) out.fields[i] = f; // later declarations override spread ones
		else out.fields.push(f);
	}
	private spread(ref: Ref, value: Val | undefined, out: { fields: Field[]; dyn: DynField[]; open: boolean; frame: Frame }, depth: number): void {
		if (depth > 40) return;
		const { n, e } = ref;
		// The spread shares the enclosing struct's frame
		if (n.k === 'struct') return this.fields(n, e, value, out, depth);
		if (n.k === 'ref') {
			const d = this.data.raw.schema.defs[n.p!];
			if (d) return this.spread({ n: d.t, e: this.refEnv(n, e, d.ps) }, value, out, depth + 1);
		}
		if (n.k === 'param') {
			const p = e.params?.get(n.n!);
			if (p) return this.spread({ n: p.n, e: argEnv(p, { ...e, frame: out.frame }) }, value, out, depth + 1);
		}
		if (n.k === 'disp') {
			const refs = this.dispRefs(n, e);
			if (refs.length === 1) return this.spread({ n: refs[0].n, e: { frame: out.frame, key: e.key } }, value, out, depth + 1);
			out.open = true;
			return;
		}
		if (n.k === 'union') {
			const m = this.flatUnion(ref);
			if (m.length === 1) return this.spread(m[0], value, out, depth + 1);
			if (m.length) { // pick the best matching member for the current value
				const scored = m.map((x) => ({ x, s: score(this.validate(x, value ?? {})) })).sort((a, b) => a.s - b.s);
				return this.spread(scored[0].x, value, out, depth + 1);
			}
			return;
		}
		out.open = true;
	}

	/** Environment for an object entry that goes through a dynamic key. */
	dynType(d: DynField, key: string): Ref { return { n: d.type.n, e: { ...d.type.e, key: key.replace(/^!/, '') } }; }
	dynFor(r: Extract<Resolved, { kind: 'struct' }>, key: string): DynField | undefined {
		return r.dyn.find((d) => !this.validate(d.keyType, key).some((i) => i.severity === 'error')) ?? undefined;
	}
	/** Type of a child, if known. */
	child(ref: Ref, value: Val | undefined, seg: string | number): Ref | undefined {
		let r = this.resolve(ref, value);
		if (r.kind === 'union') {
			const m = this.pick(r.members, value);
			if (!m) return undefined;
			r = this.resolve(m, value);
		}
		if (typeof seg === 'number') {
			if (r.kind === 'list') return r.item;
			if (r.kind === 'tuple') return r.items[seg];
			if (r.kind === 'array') return { n: { k: 'num', t: r.num, r: r.range }, e: {} };
			return undefined;
		}
		if (r.kind !== 'struct') return undefined;
		const f = r.fields.find((x) => x.key === seg);
		if (f) return f.type;
		const d = this.dynFor(r, seg);
		return d && this.dynType(d, seg);
	}
	at(ref: Ref, value: Val | undefined, path: Path): Ref | undefined {
		let cur: Ref | undefined = ref;
		for (const p of path) {
			cur = this.child(cur, value, p);
			if (!cur) return undefined;
			value = get(value, [p]);
		}
		return cur;
	}
	/** The union member that fits a value best. */
	pick(members: Ref[], value: Val | undefined): Ref | undefined {
		if (value === undefined) return this.canonical(members);
		let best: Ref | undefined, bs = Infinity;
		for (const m of members) {
			const s = this.shapeMatches(m, value) ? score(this.validate(m, value)) + this.untold(m, value) : 1e9;
			if (s < bs) { bs = s; best = m; }
		}
		return best;
	}
	canonical(members: Ref[]): Ref | undefined {
		const first = members.find((m) => m.n.at?.canonical) ?? members[0];
		// A number is a better start than the ID of whichever provider of the game comes first.
		const provider = first?.n.k === 'str' && /^context_(?:int|float)_provider$/.test(first.n.at?.id?.registry ?? '');
		// #rrggbb is easier to read than the number of a color.
		const color = first?.n.at?.color ? members.find((m) => m.n.k === 'str' && String(m.n.at?.color).startsWith('hex_')) : undefined;
		return color ?? (provider ? members.find((m) => m.n.k === 'num') : undefined) ?? first;
	}
	/**
	 * More than any number of problems, for an object that says what it is to a type that does not ask: right after
	 * another `type` is chosen, what that needs is still missing, and a type of optional values only (a range of
	 * min and max) would fit better, though it is not meant.
	 */
	private untold(ref: Ref, v: Val): number {
		if (!isObj(v)) return 0;
		const told = ['type', 'condition', 'function'].filter((k) => typeof v[k] === 'string');
		if (!told.length) return 0;
		const r = this.resolve(ref, v);
		return r.kind === 'struct' && !r.open && !r.dyn.length && !r.fields.some((f) => told.includes(f.key)) ? 1e6 : 0;
	}
	private shapeMatches(ref: Ref, v: Val): boolean {
		const r = this.resolve(ref, v);
		if (isOpaque(v) && !isObj(v)) return true;
		switch (r.kind) {
			case 'any': return true;
			case 'struct': return isObj(v);
			case 'list': case 'tuple': case 'array': return items(v) !== undefined;
			case 'bool': return typeof v === 'boolean' || suffix(v) === 'b';
			case 'number': return num(v) !== undefined;
			case 'string': return typeof v === 'string';
			case 'literal': return r.value === v;
			case 'enum': return r.base === 'string' ? typeof v === 'string' : num(v) !== undefined;
			case 'union': return r.members.some((m) => this.shapeMatches(m, v));
		}
	}

	// ---- validation ---------------------------------------------------------------------------

	validate(ref: Ref, v: Val, path: Path = [], depth = 0): Issue[] {
		if (depth > 48 || isOpaque(v)) return [];
		const r = this.resolve(ref, v);
		const out: Issue[] = [];
		const bad = (code: string, message: string, fixes?: Fix[], severity: Severity = 'error') => out.push({ path, severity, code, message, fixes });
		const wrong = () => {
			bad('type', tr('component.expectedFound', this.typeName(r), valueName(v)), [{ title: tr('component.replaceWithADefaultValue'), ops: [{ path, value: this.generate(ref) }] }]);
			return out;
		};
		switch (r.kind) {
			case 'any': return out;
			case 'bool':
				if (typeof v === 'boolean') return out;
				if (suffix(v) === 'b' && [0, 1].includes(num(v)!)) return out;
				return wrong();
			case 'literal':
				if (v !== r.value && num(v) !== r.value) bad('literal', tr('component.mustBe', JSON.stringify(r.value)), [{ title: tr('component.changeToValue', JSON.stringify(r.value)), ops: [{ path, value: r.value }] }]);
				return out;
			case 'number': {
				const n = num(v);
				if (n === undefined) return wrong();
				this.checkNumber(r.num, r.range, n, bad, path);
				const div = r.attrs.divisible_by;
				if (typeof div === 'number' && n % div) bad('divisible', tr('component.mustBeAMultipleOf', div));
				return out;
			}
			case 'enum': {
				const x = r.base === 'string' ? v : num(v);
				if (r.base === 'string' ? typeof v !== 'string' : x === undefined) return wrong();
				const norm = (s: any) => (typeof s === 'string' && r.attrs.id ? short(s) : s);
				if (!r.values.some((e) => norm(e.value) === norm(x)))
					bad('enum', tr('component.isNotAllowedPossibleValues', JSON.stringify(x), r.values.slice(0, 12).map((e) => e.value).join(', '), r.values.length > 12 ? ' …' : ''),
						closest(String(x), r.values.map((e) => String(e.value))).map((c) => ({ title: tr('component.changeToQuoted', c), ops: [{ path, value: r.base === 'string' ? c : Number(c) }] })));
				return out;
			}
			case 'string':
				if (typeof v !== 'string') return wrong();
				if (r.len && !inRange([...v].length, r.len)) bad('length', tr('component.theLengthOfTheString', rangeText(r.len), [...v].length));
				this.checkString(r.attrs, v, path, bad);
				return out;
			case 'array': {
				const l = items(v);
				if (!l) return wrong();
				if (r.len && !inRange(l.length, r.len)) bad('length', tr('component.theNumberOfItemsMust', rangeText(r.len), l.length));
				l.forEach((x, i) => {
					const n = num(x);
					if (n === undefined) { if (!isOpaque(x)) out.push({ path: [...path, i], severity: 'error', code: 'type', message: tr('component.mustBeANumber') }); }
					else this.checkNumber(r.num, r.range, n, (code, message) => out.push({ path: [...path, i], severity: 'error', code, message }), [...path, i]);
				});
				return out;
			}
			case 'list': {
				const l = items(v);
				if (!l) return wrong();
				if (r.len && !inRange(l.length, r.len)) {
					const need = (r.len[0] ?? 0) - l.length;
					bad('length', tr('component.theNumberOfItemsMust', rangeText(r.len), l.length),
						need > 0 ? [{ title: tr('component.addItems', need), ops: [{ path, value: [...l, ...Array.from({ length: need }, () => this.generate(r.item))] }] }] : undefined);
				}
				l.forEach((x, i) => out.push(...this.validate(r.item, x, [...path, i], depth + 1)));
				return out;
			}
			case 'tuple': {
				const l = items(v);
				if (!l) return wrong();
				if (l.length !== r.items.length) bad('length', tr('component.thereMustBeExactlyItems', r.items.length));
				l.slice(0, r.items.length).forEach((x, i) => out.push(...this.validate(r.items[i], x, [...path, i], depth + 1)));
				return out;
			}
			case 'union': {
				let best: Issue[] | undefined, bs = Infinity;
				for (const m of r.members) {
					if (!this.shapeMatches(m, v)) continue;
					const is = this.validate(m, v, path, depth + 1);
					if (typeof v === 'string' && this.isPackSound(v) && this.soundMember(r.members)) return [{ path, severity: 'error', code: 'sound', message: tr('component.packSound', full(v)), fixes: [{ title: tr('component.packSoundFix'), ops: [{ path, value: { sound_id: full(v) } }] }] }];
					const s = score(is) + (is.length ? this.untold(m, v) : 0);
					if (s === 0) return [];
					if (s < bs) { bs = s; best = is; }
				}
				return best ?? wrong();
			}
			case 'struct': {
				if (!isObj(v)) return wrong();
				for (const f of r.fields) {
					const has = Object.prototype.hasOwnProperty.call(v, f.key);
					if (!has && !f.optional) {
						const value = this.generate(f.type);
						out.push({
							path, severity: 'error', code: 'missing', message: tr('component.missingRequiredValue', f.key),
							fixes: [{ title: tr('component.addRequiredValue', f.key), preferred: true, ops: [{ path: [...path, f.key], value }] }],
						});
					} else if (has) {
						if (f.deprecated) out.push({ path: [...path, f.key], severity: 'warning', code: 'deprecated', message: tr('component.isDeprecated', f.key), onKey: true });
						out.push(...this.validate(f.type, v[f.key], [...path, f.key], depth + 1));
					}
				}
				for (const key of Object.keys(v)) {
					if (r.fields.some((f) => f.key === key)) continue;
					if (r.dyn.length) {
						const d = this.dynFor(r, key);
						if (d) {
							out.push(...this.validate(d.keyType, key, [...path, key], depth + 1).map((i) => ({ ...i, onKey: true, fixes: undefined })));
							out.push(...this.validate(this.dynType(d, key), v[key], [...path, key], depth + 1));
						} else {
							const e = this.validate(r.dyn[0].keyType, key, [...path, key], depth + 1)[0];
							out.push({ path: [...path, key], severity: 'error', code: 'key', message: e?.message ?? tr('component.invalidKey', key), onKey: true, fixes: [{ title: tr('component.removeQuoted', key), ops: [{ path: [...path, key] }] }] });
						}
					} else if (!r.open) {
						out.push({
							path: [...path, key], severity: 'warning', code: 'unknown', onKey: true, message: tr('component.doesNotExistInIt', this.data.version, key),
							fixes: [
								...closest(key, r.fields.map((f) => f.key).filter((k) => !(k in v))).map((c): Fix => ({ title: tr('component.renameTo', c), ops: [{ path: [...path, key] }, { path: [...path, c], value: v[key] }] })),
								{ title: tr('component.removeQuoted', key), ops: [{ path: [...path, key] }] },
							],
						});
					}
				}
				return out;
			}
		}
	}
	private checkNumber(t: string, range: Range | undefined, n: number, bad: (code: string, m: string, f?: Fix[]) => void, path: Path) {
		if (isIntType(t) && !Number.isInteger(n)) return bad('integer', tr('component.mustBeAnInteger'), [{ title: tr('component.changeToValue', Math.round(n)), ops: [{ path, value: Math.round(n) }] }]);
		const lim = INT_LIMITS[t];
		if (lim && (n < lim[0] || n > lim[1])) bad('range', tr('component.outsideOfTheRangeTo', t, lim[0], lim[1]));
		else if (!inRange(n, range)) bad('range', tr('component.allowedRangeCurrently', rangeText(range!), n), [{ title: tr('component.changeToValue', clampTo(n, range!, isIntType(t))), ops: [{ path, value: clampTo(n, range!, isIntType(t)) }] }]);
	}
	private checkString(at: Record<string, any>, s: string, path: Path, bad: (code: string, m: string, f?: Fix[], sev?: Severity) => void) {
		// An ID or a name the game looks up, left empty.
		if (s === '' && ((at.id && (at.id === true || at.id.empty !== 'allowed')) || nameAttribute(at) || at.entity)) return bad('empty', tr('component.emptyValue'), undefined, 'warning');
		if (at.id) {
			const o = at.id === true ? {} : at.id;
			if (s === '' && o.empty === 'allowed') return;
			let id = s;
			if (o.prefix) {
				if (!id.startsWith(o.prefix)) return bad('id', tr('component.mustStartWith', o.prefix));
				id = id.slice(o.prefix.length);
			}
			// Where only a tag can be, some are written without the #.
			const bare = o.tags === 'implicit', tag = bare ? !id.startsWith('#') : id.startsWith('#');
			if (bare ? !tag : tag && !o.tags) return bad('id', tr('component.tagsAreNotAllowedHere'), [{ title: tr('component.removeHash'), ops: [{ path, value: s.replace('#', '') }] }]);
			if (!tag && o.tags === 'required') return bad('id', tr('component.onlyTagsAreAllowed'), [{ title: tr('component.addHash'), ops: [{ path, value: '#' + s }] }]);
			if (tag && !bare) id = id.slice(1);
			if (!/^(?:[a-z0-9_.-]*:)?[a-z0-9_./-]+$/.test(id)) return bad('id', tr('component.invalidResourceLocationOnlyLowercase', s));
			if (o.exclude && Object.values(o.exclude).some((x: any) => short(String(x)) === short(id))) return bad('id', tr('component.cannotBeUsedHere', id));
			if (!o.registry || o.definition) return;
			const regName = (tag ? 'tag/' : '') + o.registry;
			const reg = this.data.registry(regName);
			if (!reg || !(id.startsWith('minecraft:') || !id.includes(':'))) return;
			if (!reg.has(short(id)) && !this.data.workspace[regName]?.includes(full(id))) {
				const p = (tag && !bare ? '#' : '') + 'minecraft:';
				bad('registry', tr('component.thereIsNoIn', this.data.version, full(id), o.registry, tag ? tr('component.tag') : ''),
					closest(short(id), [...reg]).map((c) => ({ title: tr('component.changeToQuotedPair', p, c), ops: [{ path, value: p + c }] })), 'warning');
			}
		} else if (at.color) {
			const c = at.color;
			if (c === 'hex_rgb' && !/^#[0-9a-fA-F]{6}$/.test(s)) bad('color', tr('component.mustHaveTheFormRRGGBB'));
			if (c === 'hex_argb' && !/^#[0-9a-fA-F]{8}$/.test(s)) bad('color', tr('component.mustHaveTheFormAARRGGBB'));
		} else if (at.uuid) {
			if (!/^[0-9a-f]{1,8}-([0-9a-f]{1,4}-){3}[0-9a-f]{1,12}$/i.test(s)) bad('uuid', tr('component.mustBeAUUID'), undefined, 'warning');
		} else if (at.text_component) {
			const { errors } = parse(s, false);
			if (errors.length) bad('text', tr('component.mustBeAJSONText'), [{ title: tr('component.convertToJSONText'), preferred: true, ops: [{ path, value: JSON.stringify({ text: s }) }] }]);
		} else if (at.nbt) {
			const { errors } = parse(s, true);
			if (errors.length) bad('nbt', tr('component.sNBTError', errors[0].message));
		}
	}

	typeName(r: Resolved): string {
		switch (r.kind) {
			case 'any': return tr('component.anyValue');
			case 'bool': return 'true/false';
			case 'number': return isIntType(r.num) ? tr('component.integer') : tr('component.number');
			case 'string': return r.attrs.id ? tr('component.iDString') : tr('component.string');
			case 'literal': return JSON.stringify(r.value);
			case 'enum': return r.base === 'string' ? tr('component.stringChoice') : tr('component.numberChoice');
			case 'list': case 'tuple': case 'array': return tr('component.listWord');
			case 'struct': return tr('component.objectWord');
			case 'union': return [...new Set(r.members.map((m) => this.typeName(this.resolve(m))))].slice(0, 4).join(tr('component.orBetween'));
		}
	}

	// ---- value generation ---------------------------------------------------------------------

	/** Minimal valid value: every required field is filled in, optional ones are left out. */
	generate(ref: Ref, depth = 0): Val {
		const r = this.resolve(ref);
		if (depth > 12) return {};
		switch (r.kind) {
			case 'any': return {};
			case 'bool': return true;
			case 'literal': return r.value;
			case 'number': return clampTo(r.attrs.color ? 16777215 : 0, r.range ?? [null, null, 0], isIntType(r.num));
			case 'enum': return r.values[0]?.value ?? '';
			case 'string': return this.genString(r.attrs, r.len);
			case 'array': return Array.from({ length: r.len?.[0] ?? 0 }, () => clampTo(0, r.range ?? [null, null, 0], true));
			case 'list': return Array.from({ length: Math.min(r.len?.[0] ?? 0, 16) }, () => this.generate(r.item, depth + 1));
			case 'tuple': return r.items.map((x) => this.generate(x, depth + 1));
			case 'union': { const m = this.canonical(r.members); return m ? this.generate(m, depth + 1) : {}; }
			case 'struct': {
				let o: Obj = {};
				// Filling a discriminator can reveal further required fields
				for (let pass = 0; pass < 3; pass++) {
					const s = this.resolve(ref, o) as Extract<Resolved, { kind: 'struct' }>;
					const todo = s.fields.filter((f) => !f.optional && !(f.key in o));
					if (!todo.length) break;
					for (const f of todo) o = { ...o, [f.key]: this.generate(f.type, depth + 1) };
				}
				return o;
			}
		}
	}
	private genString(at: Record<string, any>, len?: Range): string {
		if (at.id) {
			const o = at.id === true ? {} : at.id;
			const pref = PREFERRED[o.registry];
			const tagsOnly = o.tags === 'required';
			const reg = this.data.registry((tagsOnly ? 'tag/' : '') + o.registry);
			const ok = (x?: string) => x && (!reg || reg.has(x));
			const v = tagsOnly ? PREFERRED_TAG[o.registry] : pref;
			const pick = ok(v) ? v : reg ? [...reg].filter((x) => !(o.exclude ?? []).includes(x)).sort()[0] : undefined;
			return (tagsOnly ? '#' : '') + (pick ? full(pick) : 'minecraft:example');
		}
		if (at.text_component) return '{"text":""}';
		if (at.color === 'hex_rgb') return '#ffffff';
		if (at.color === 'hex_argb') return '#ffffffff';
		if (at.uuid) return '00000000-0000-0000-0000-000000000001';
		if (at.nbt) return '{}';
		if (at.url) return 'https://example.com';
		return len?.[0] ? 'x'.repeat(len[0]) : '';
	}
	/** Where a sound may be told by its name in a resource pack, and not only by one the game knows: which of the forms that is. */
	soundMember(members: Ref[]): Ref | undefined { return members.find((m) => { const r = this.resolve(m); return r.kind === 'struct' && r.fields.some((f) => f.key === 'sound_id'); }); }
	/** A sound that only a resource pack has: as an ID the game does not find it. */
	isPackSound(id: string): boolean { return !!this.data.workspace.weighed_sound_event?.includes(full(id)) && !(full(id).startsWith('minecraft:') && this.data.registry('sound_event')?.has(short(id))); }
	/** Suggested ids for an `id` attribute. */
	suggestIds(at: Record<string, any>): string[] {
		// Names the project uses (scoreboard objectives, teams, …), as the text component editor suggests them.
		const name = nameAttribute(at);
		if (name) return this.data.workspace['%' + name] ?? [];
		if (!at.id) return [];
		const o = at.id === true ? {} : at.id;
		if (!o.registry) return [];
		const ex = new Set(Object.values(o.exclude ?? {}).map((x) => full(String(x))));
		const strip = (s: string) => (o.path && s.includes(':' + o.path) ? s.replace(':' + o.path, ':') : s);
		const plainIds = o.tags === 'required' || o.tags === 'implicit' ? [] : this.data.ids(o.registry).filter((x) => !ex.has(x)).map(strip);
		const tags = o.tags ? this.data.ids(`tag/${o.registry}`).map((t) => (o.tags === 'implicit' ? '' : '#') + t) : [];
		return [...plainIds, ...tags].map((x) => (o.prefix ?? '') + x);
	}
}

/** The attribute of a string that names something of the project (`#[objective] string`), if any. */
export function nameAttribute(at: Record<string, any> | undefined): string | undefined {
	if (!at) return undefined;
	return ['objective', 'team', 'tag', 'score_holder', 'nbt_path', 'translation_key', 'item_slots', 'entity'].find((a) => at[a] !== undefined);
}

const PREFERRED: Record<string, string> = {
	item: 'stone', block: 'stone', enchantment: 'sharpness', mob_effect: 'speed', potion: 'swiftness', attribute: 'attack_damage', sound_event: 'entity.generic.eat',
	entity_type: 'pig', jukebox_song: 'cat', damage_type: 'player_attack', trim_material: 'diamond', trim_pattern: 'coast', instrument: 'ponder_goat_horn',
	map_decoration_type: 'target_x', consume_effect_type: 'clear_all_effects', dimension: 'overworld', loot_table: 'chests/simple_dungeon', equipment: 'iron',
	weighed_sound_event: 'block.note_block.harp', banner_pattern: 'stripe_bottom', attribute_modifier: 'example:modifier', font: 'default',
	// The effects of enchantments: a simple one each, not all_of, which is made of effects of its own kind.
	enchantment_entity_effect_type: 'run_function', enchantment_value_effect_type: 'add', enchantment_level_based_value_type: 'linear', enchantment_location_based_effect_type: 'attribute',
	// Conditions and providers: one that shows its form (an entity and its predicate), or a plain value.
	loot_condition_type: 'entity_properties', loot_number_provider_type: 'constant', int_provider_type: 'constant', block_predicate_type: 'matching_blocks',
	loot_score_provider_type: 'context', context_int_provider_type: 'constant', context_float_provider_type: 'constant', 'worldgen/block_state_provider_type': 'simple', stat_type: 'mined',
};
const PREFERRED_TAG: Record<string, string> = { damage_type: 'is_fire', banner_pattern: 'pattern_item/flower' };

/** Type arguments live in the struct that uses them, unless they access their own surroundings. */
const argEnv = (p: Ref, e: Env): Env => (p.n.k === 'disp' ? p.e : { ...p.e, frame: e.frame, key: e.key });

export function score(issues: Issue[]): number {
	return issues.reduce((s, i) => s + (i.severity === 'error' ? 100 + i.path.length * -1 : i.severity === 'warning' ? 10 : 1), 0);
}
function clampTo(n: number, r: Range, int: boolean): number {
	if (inRange(n, r)) return n;
	const [a, b, f] = r;
	if (a !== null && n <= a) return f & 1 ? (int || b === null || b >= a + 1 ? a + 1 : (a + b) / 2) : a;
	return f & 2 ? b! - (int ? 1 : 0.01) : b!;
}
function valueName(v: Val): string {
	if (v === null) return 'null';
	if (isRaw(v)) return v[RAW];
	if (isTyped(v)) return tr('component.typedArray', v[ARR]);
	if (Array.isArray(v)) return tr('component.listWord');
	return typeof v === 'object' ? tr('component.objectWord') : typeof v === 'string' ? tr('component.string') : typeof v === 'number' ? tr('component.number') : 'true/false';
}
export function closest(s: string, options: string[], max = 3): string[] {
	const limit = Math.max(2, Math.floor(s.length / 3));
	return options.map((o) => ({ o, d: distance(s, o, limit) })).filter((x) => x.d <= limit).sort((a, b) => a.d - b.d).slice(0, max).map((x) => x.o);
}
function distance(a: string, b: string, limit: number): number {
	if (Math.abs(a.length - b.length) > limit) return limit + 1;
	let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		prev = cur;
	}
	return prev[b.length];
}
