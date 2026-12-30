// Version aware access to the generated data files.
import type { Obj, Val } from './value.ts';

export interface VersionInfo { id: string; tag: string; format: [number, number]; release: boolean }
export interface MNode {
	k: string; s?: string; u?: string; at?: Record<string, any>;
	m?: MNode[]; f?: MField[]; i?: any; v?: any; t?: any; r?: any; len?: Range; p?: string; a?: MNode[]; n?: string; ix?: { st?: string; dy?: string[] }[];
}
export interface MField { key?: string; dyn?: MNode; spread?: MNode; t?: MNode; o?: 1; d?: string; s?: string; u?: string; at?: Record<string, any> }
export type Range = [number | null, number | null, number];
export interface Dispatch { t: MNode; s?: string; u?: string; d?: string; ps?: string[] }
export interface Schema { commit: string; defs: Record<string, { t: MNode; ps?: string[]; d?: string }>; disp: Record<string, Record<string, Dispatch[]>> }
interface Pooled { pool: any[]; items: Record<string, [string, number][]> }
export interface RawData {
	schema: Schema;
	registries: { versions: VersionInfo[]; reg: Record<string, { v: string; g: Record<string, string> }> };
	items: Pooled & { values: Val[] };
	blocks: Pooled;
}

export const short = (id: string) => (id.startsWith('minecraft:') ? id.slice(10) : id);
export const full = (id: string) => (id.includes(':') ? id : `minecraft:${id}`);

/** Whether new IDs are written with minecraft: (mcsTexter.namespacedIds); set by the extension, and on the page by it. */
let namespaced = true;
export function setNamespacedIds(on: boolean) { namespaced = on; }
/** An ID of the game as new ones are written: `minecraft:food` or `food`. */
export const written = (id: string) => (namespaced ? full(id) : short(id));
/** A suggested key: an ID has its namespace there; names (scoreboard objectives, slots) have none, and get none. */
export const writtenKey = (key: string) => (key.includes(':') ? written(key) : key);

export function compareVersions(a: string, b: string): number {
	const x = a.split('.').map(Number), y = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return d;
	}
	return 0;
}
export function inRanges(r: string, i: number): boolean {
	return r.split(',').some((p) => {
		const [a, b = a] = p.split('-').map(Number);
		return i >= a && i <= b;
	});
}

/** Ids defined by the workspace, by registry (`tag/…` for tags). */
export type WorkspaceIds = Record<string, string[]>;

export class GameData {
	readonly index: number;
	workspace: WorkspaceIds = {};
	private regCache = new Map<string, Set<string> | undefined>();
	constructor(readonly raw: RawData, readonly version: string) {
		this.index = raw.registries.versions.findIndex((v) => v.id === version);
		if (this.index < 0) throw new Error(`Unknown version ${version}`);
	}
	static versions(raw: RawData) { return raw.registries.versions; }
	static latest(raw: RawData): string {
		return [...raw.registries.versions].reverse().find((v) => v.release)!.id;
	}

	active(x: { s?: string; u?: string }): boolean {
		return (!x.s || compareVersions(this.version, x.s) >= 0) && (!x.u || compareVersions(this.version, x.u) < 0);
	}
	atLeast(v: string) { return compareVersions(this.version, v) >= 0; }

	/** Vanilla entries (without `minecraft:`); undefined when the registry is unknown for this version. */
	registry(name: string): Set<string> | undefined {
		if (!this.regCache.has(name)) {
			const r = this.raw.registries.reg[name];
			let set: Set<string> | undefined;
			if (r && inRanges(r.v, this.index)) {
				set = new Set();
				for (const [k, v] of Object.entries(r.g)) if (inRanges(k, this.index)) for (const e of v.split(' ')) set.add(e);
			}
			this.regCache.set(name, set);
		}
		return this.regCache.get(name);
	}
	ids(name: string): string[] {
		const o = [...(this.registry(name) ?? [])].map(full).sort();
		return [...(this.workspace[name] ?? []), ...o];
	}

	private lookup(p: Pooled, id: string): any {
		for (const [r, i] of p.items[short(id)] ?? []) if (inRanges(r, this.index)) return p.pool[i];
		return undefined;
	}
	/** Default components of a vanilla item (`item_name` and `item_model` are always null). */
	defaults(item: string | undefined): Obj | undefined {
		if (!item) return undefined;
		const c = this.lookup(this.raw.items, item);
		if (!c) return undefined;
		return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, this.raw.items.values[v as number]]));
	}
	blockStates(block: string): Record<string, string[]> | undefined { return this.lookup(this.raw.blocks, block); }

	/** Component ids usable in this version. */
	components(): string[] {
		const reg = this.registry('data_component_type');
		return Object.entries(this.raw.schema.disp['minecraft:data_component'])
			.filter(([k, d]) => (reg ? reg.has(k) : d.some((x) => this.active(x))) && d.some((x) => this.active(x)))
			.map(([k]) => k).sort();
	}
	/** First/last versions a component exists in, for error messages. */
	componentVersions(id: string): { since: string; last: string } | undefined {
		const g = this.raw.registries.reg['data_component_type'].g;
		for (const [r, v] of Object.entries(g)) {
			if (!v.split(' ').includes(id)) continue;
			const idx = this.raw.registries.versions.map((_, i) => i).filter((i) => inRanges(r, i));
			return { since: this.raw.registries.versions[idx[0]].id, last: this.raw.registries.versions[idx[idx.length - 1]].id };
		}
		return undefined;
	}
}

/** Picks the newest known version whose data pack format is <= the given one. */
export function versionForFormat(raw: RawData, major: number, minor = 0): string {
	const vs = raw.registries.versions;
	const latest = vs.findIndex((v) => v.id === GameData.latest(raw));
	let best = 0;
	vs.forEach((v, i) => { if (v.format[0] < major || (v.format[0] === major && v.format[1] <= minor)) best = i; });
	// "Supports everything" formats such as 9999 should not select a pre-release
	if (best === vs.length - 1 && best > latest && major > vs[best].format[0]) best = latest;
	return vs[best].id;
}
