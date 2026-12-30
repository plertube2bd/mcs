// How an item looks in the game: its model, textures, tints, glint, name and tooltip.
// Everything is read from the game and from the resource packs of the workspace through `Assets`;
// nothing of the game comes with the extension.
import { full, short } from './data.ts';
import { isObj, isRaw, isTyped, num, RAW, type Obj, type Val } from './value.ts';
import { tooltipLines } from './tooltip.ts';

/** Reads the files of the game and of the resource packs, by their path such as `assets/minecraft/items/stick.json`. */
export interface Assets {
	json(path: string): Promise<any | undefined>;
	/** Whether there is a texture, and its size. */
	texture(path: string): Promise<{ w: number; h: number; animated: boolean } | undefined>;
	/** Translations in the language shown, over the English ones. */
	lang(): Promise<Record<string, string>>;
	/** The rows of characters in a font of the game made of hexadecimal files (Unifont), when it is there. */
	hex?(zip: string, chars: string[]): Promise<Record<string, string>>;
}

export type Dir = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';
/** A texture by its path; or one made from others by a paletted permutation; null for the missing texture. */
export type TexRef = string | { permute: { base: string; key: string; palette: string } } | null;
/** A colour, or a place in a colour map (grass, foliage) found by temperature and downfall. */
export type Tint = number | { colormap: string; temperature: number; downfall: number };
export interface Layer { tex: TexRef; tint?: Tint }
export interface Face { layers: Layer[]; uv: [number, number, number, number]; rotation: number }
export interface Element {
	from: [number, number, number]; to: [number, number, number];
	rotation?: { origin: [number, number, number]; axis: 'x' | 'y' | 'z'; angle: number; rescale?: boolean };
	faces: Partial<Record<Dir, Face>>;
	shade?: boolean;
}
export interface Display { rotation: [number, number, number]; translation: [number, number, number]; scale: [number, number, number] }
export type Draw =
	| { kind: 'flat'; layers: Layer[] }
	| { kind: 'model'; elements: Element[]; gui: Display; light: 'front' | 'side' };
/** Where a character is in a bitmap of the font of the game: its cell, and how high and how far up it is drawn. */
export interface Glyph { tex: string; x: number; y: number; w: number; h: number; height: number; ascent: number }
/** The characters of a text in the font of the game; those not in it are drawn with another font. */
export interface Font { glyphs: Record<string, Glyph>; spaces: Record<string, number>; /** From Unifont: 16 rows of pixels half as large, of which those from left to right are drawn. */ hex?: Record<string, { rows: string; left: number; right: number }> }
export interface Span { text: string; color?: string; bold?: boolean; italic?: boolean; underlined?: boolean; strikethrough?: boolean; obfuscated?: boolean }
export interface Look {
	/** Drawn one over the other; empty when the item has no model to show. */
	draws: Draw[];
	glint: boolean;
	name: Span[];
	/** The lines of the tooltip under the name. */
	lines: Span[][];
	/** The tooltip is hidden in the game. */
	hidden: boolean;
	/** Parts that are only like the game, such as models the game draws in code. */
	approximate: string[];
	/** The sprites of the tooltip, without `_background` and `_frame`, as `tooltip_style` names them. */
	tooltip: string;
	font: Font;
}

// ---- values ---------------------------------------------------------------------------------------

/** A value of the components as plain JavaScript. */
export function js(v: Val | undefined): any {
	if (v === undefined || v === null) return v;
	if (isRaw(v)) { const n = num(v); return n ?? v[RAW]; }
	if (isTyped(v)) return v.items.map(js);
	if (Array.isArray(v)) return v.map(js);
	if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, js(x)]));
	return v;
}

/** The components, by their short id, with the defaults of the item under those that are set; `!id` removes one. */
export function effective(components: Obj, defaults: Obj | undefined): Record<string, any> {
	const out: Record<string, any> = {};
	for (const [k, v] of Object.entries(defaults ?? {})) out[short(k)] = js(v);
	for (const [k, v] of Object.entries(components)) {
		if (k.startsWith('!')) delete out[short(k.slice(1))];
		else out[short(k)] = js(v);
	}
	return out;
}

const id = (s: unknown): string | undefined => (typeof s === 'string' && /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(s) && !s.split(/[:/]/).includes('..') ? full(s) : undefined);
/** `minecraft:item/stick` in the folder `models` → `assets/minecraft/models/item/stick.json` */
const asset = (folder: string, rl: string, ext: string) => { const [ns, p] = full(rl).split(':'); return `assets/${ns}/${folder}/${p}${ext}`; };
export const texturePath = (rl: string) => asset('textures', rl, '.png');

const rgb = (v: unknown): number | undefined => {
	if (typeof v === 'number') return v & 0xffffff;
	if (Array.isArray(v) && v.length >= 3) return v.slice(0, 3).reduce((a: number, c: number) => (a << 8) | Math.round(Math.min(1, Math.max(0, c)) * 255), 0);
	return undefined;
};

// ---- colours of the game ---------------------------------------------------------------------------

export const DYES: Record<string, number> = {
	white: 0xf9fffe, orange: 0xf9801d, magenta: 0xc74ebd, light_blue: 0x3ab3da, yellow: 0xfed83d, lime: 0x80c71f, pink: 0xf38baa, gray: 0x474f52,
	light_gray: 0x9d9d97, cyan: 0x169c9c, purple: 0x8932b8, blue: 0x3c44aa, brown: 0x835432, green: 0x5e7c16, red: 0xb02e26, black: 0x1d1d21,
};
/** Colours of the effects, for potions without a colour of their own. */
const EFFECTS: Record<string, number> = {
	speed: 0x33ebff, slowness: 0x8bafe0, haste: 0xd9c043, mining_fatigue: 0x4a4217, strength: 0xffc700, instant_health: 0xf82423, instant_damage: 0xa9656a,
	jump_boost: 0xfdff84, nausea: 0x551d4a, regeneration: 0xcd5cab, resistance: 0x9146f0, fire_resistance: 0xff9900, water_breathing: 0x98dac0,
	invisibility: 0xf6f6f6, blindness: 0x1f1f23, night_vision: 0xc2ff66, hunger: 0x587653, weakness: 0x484d48, poison: 0x87a363, wither: 0x736156,
	health_boost: 0xf87d23, absorption: 0x2552a5, saturation: 0xf82423, glowing: 0x94a061, levitation: 0xceffff, luck: 0x59c106, unluck: 0xc0a44d,
	slow_falling: 0xf3cfb9, conduit_power: 0x1dc2d1, dolphins_grace: 0x88a3be, bad_omen: 0x0b6138, hero_of_the_village: 0x44ff44, darkness: 0x292721,
	trial_omen: 0x16a6a6, raid_omen: 0xde4058, wind_charged: 0xbdc9ff, weaving: 0x78695a, oozing: 0x99ffa3, infested: 0x8c9b8c,
};
const POTIONS: Record<string, string[]> = {
	night_vision: ['night_vision'], invisibility: ['invisibility'], leaping: ['jump_boost'], fire_resistance: ['fire_resistance'], swiftness: ['speed'],
	slowness: ['slowness'], turtle_master: ['slowness', 'resistance'], water_breathing: ['water_breathing'], healing: ['instant_health'], harming: ['instant_damage'],
	poison: ['poison'], regeneration: ['regeneration'], strength: ['strength'], weakness: ['weakness'], luck: ['luck'], slow_falling: ['slow_falling'],
	wind_charged: ['wind_charged'], weaving: ['weaving'], oozing: ['oozing'], infested: ['infested'],
};
const WATER = 0x385dc6;
export const TEXT_COLORS: Record<string, string> = {
	black: '#000000', dark_blue: '#0000AA', dark_green: '#00AA00', dark_aqua: '#00AAAA', dark_red: '#AA0000', dark_purple: '#AA00AA', gold: '#FFAA00', gray: '#AAAAAA',
	dark_gray: '#555555', blue: '#5555FF', green: '#55FF55', aqua: '#55FFFF', red: '#FF5555', light_purple: '#FF55FF', yellow: '#FFFF55', white: '#FFFFFF',
};
const RARITY: Record<string, string> = { common: 'white', uncommon: 'yellow', rare: 'aqua', epic: 'light_purple' };

function potionColor(c: Record<string, any>, fallback: number): number {
	const p = c.potion_contents;
	const contents = typeof p === 'string' ? { potion: p } : p ?? {};
	if (typeof contents.custom_color === 'number') return contents.custom_color & 0xffffff;
	const effects: { id: string; amplifier: number }[] = [];
	const potion = typeof contents.potion === 'string' ? short(contents.potion).replace(/^(long|strong)_/, '') : undefined;
	for (const e of potion ? POTIONS[potion] ?? [] : []) effects.push({ id: e, amplifier: 0 });
	for (const e of Array.isArray(contents.custom_effects) ? contents.custom_effects : []) if (typeof e?.id === 'string') effects.push({ id: short(e.id), amplifier: Number(e.amplifier ?? 0) });
	const known = effects.filter((e) => EFFECTS[e.id] !== undefined);
	if (!known.length) return potion && !['water', 'mundane', 'thick', 'awkward'].includes(potion) ? fallback : potion ? WATER : fallback;
	let r = 0, g = 0, b = 0, n = 0;
	for (const e of known) {
		const w = e.amplifier + 1, col = EFFECTS[e.id];
		r += ((col >> 16) & 255) * w; g += ((col >> 8) & 255) * w; b += (col & 255) * w; n += w;
	}
	return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
}
const dyeColor = (c: Record<string, any>, fallback: number) => rgb(isObj(c.dyed_color) ? (c.dyed_color as any).rgb : c.dyed_color) ?? (fallback & 0xffffff);

// ---- item definitions -----------------------------------------------------------------------------

interface Chosen { model?: string; tints?: any[]; special?: any; base?: string }

/** Follows an item definition of 1.21.4 and later as the game would show the item in the inventory. */
function choose(node: any, c: Record<string, any>, out: Chosen[], depth = 0): void {
	if (!node || typeof node !== 'object' || depth > 32) return;
	const type = short(String(node.type ?? ''));
	const prop = short(String(node.property ?? ''));
	switch (type) {
		case 'model': if (id(node.model)) out.push({ model: id(node.model), tints: Array.isArray(node.tints) ? node.tints : [] }); return;
		case 'composite': for (const m of Array.isArray(node.models) ? node.models : []) choose(m, c, out, depth + 1); return;
		case 'special': out.push({ special: node.model, base: id(node.base) }); return;
		case 'condition': return choose(condition(prop, node, c) ? node.on_true : node.on_false, c, out, depth + 1);
		case 'select': {
			const value = select(prop, node, c);
			const hit = value === undefined ? undefined : (Array.isArray(node.cases) ? node.cases : []).find((k: any) => (Array.isArray(k.when) ? k.when : [k.when]).some((w: unknown) => same(w, value)));
			return choose(hit ? hit.model : node.fallback, c, out, depth + 1);
		}
		case 'range_dispatch': {
			const value = range(prop, node, c) * (typeof node.scale === 'number' ? node.scale : 1);
			let best: any;
			for (const e of Array.isArray(node.entries) ? node.entries : []) if (typeof e.threshold === 'number' && e.threshold <= value && (!best || e.threshold >= best.threshold)) best = e;
			return choose(best ? best.model : node.fallback, c, out, depth + 1);
		}
		case 'bundle/selected_item': case 'empty': default: return;
	}
}
const same = (a: unknown, b: unknown): boolean => typeof a === 'string' && typeof b === 'string' ? full(a) === full(b) || a === b : JSON.stringify(a) === JSON.stringify(b);
function condition(prop: string, node: any, c: Record<string, any>): boolean {
	switch (prop) {
		case 'has_component': return c[short(String(node.component ?? ''))] !== undefined;
		case 'damaged': return Number(c.damage ?? 0) > 0 && c.max_damage !== undefined && c.unbreakable === undefined;
		case 'broken': return c.max_damage !== undefined && Number(c.damage ?? 0) >= Number(c.max_damage) - 1;
		case 'custom_model_data': return !!c.custom_model_data?.flags?.[Number(node.index ?? 0)];
		default: return false; // in use, carried, selected, … are not in the inventory
	}
}
function select(prop: string, node: any, c: Record<string, any>): unknown {
	switch (prop) {
		case 'display_context': return 'gui';
		case 'main_hand': return 'right';
		case 'custom_model_data': return c.custom_model_data?.strings?.[Number(node.index ?? 0)];
		case 'trim_material': return typeof c.trim?.material === 'string' ? full(c.trim.material) : undefined;
		case 'block_state': return c.block_state?.[String(node.block_state_property ?? '')];
		case 'charge_type': { const p = c.charged_projectiles; return Array.isArray(p) && p.length ? (p.some((x: any) => short(String(x?.id ?? '')) === 'firework_rocket') ? 'rocket' : 'arrow') : 'none'; }
		case 'component': { const v = c[short(String(node.component ?? ''))]; return typeof v === 'string' ? full(v) : v; }
		default: return undefined; // time, dimension, entity: not known here
	}
}
function range(prop: string, node: any, c: Record<string, any>): number {
	switch (prop) {
		case 'custom_model_data': return Number(c.custom_model_data?.floats?.[Number(node.index ?? 0)] ?? 0);
		case 'damage': { const d = Number(c.damage ?? 0), m = Number(c.max_damage ?? 0); return node.normalize === false ? d : m > 0 ? Math.min(1, Math.max(0, d / m)) : 0; }
		case 'count': return node.normalize === false ? 1 : 1 / Number(c.max_stack_size ?? 64);
		case 'bundle/fullness': return Array.isArray(c.bundle_contents) ? Math.min(1, c.bundle_contents.reduce((n: number, s: any) => n + Number(s?.count ?? 1), 0) / 64) : 0;
		default: return 0;
	}
}

// ---- models ---------------------------------------------------------------------------------------

interface Model { textures: Record<string, string>; elements?: any[]; gui?: Display; light?: 'front' | 'side'; generated: boolean; entity: boolean }
const BLOCK_GUI: Display = { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] };

class Resolver {
	private models = new Map<string, Promise<Model | undefined>>();
	readonly approximate = new Set<string>();
	constructor(readonly assets: Assets) {}

	model(rl: string, depth = 0): Promise<Model | undefined> {
		let m = this.models.get(rl);
		if (!m) { m = this.load(rl, depth); this.models.set(rl, m); }
		return m;
	}
	private async load(rl: string, depth: number): Promise<Model | undefined> {
		const r = full(rl);
		if (r === 'minecraft:builtin/generated') return { textures: {}, generated: true, entity: false };
		if (r === 'minecraft:builtin/entity') return { textures: {}, generated: false, entity: true };
		if (depth > 32) return undefined;
		const j = await this.assets.json(asset('models', r, '.json'));
		if (!j || typeof j !== 'object') return undefined;
		const parent = id(j.parent) ? await this.model(id(j.parent)!, depth + 1) : undefined;
		const gui = j.display?.gui;
		return {
			textures: { ...(parent?.textures ?? {}), ...(isObj(j.textures) ? j.textures as Record<string, string> : {}) },
			elements: Array.isArray(j.elements) ? j.elements : parent?.elements,
			gui: gui ? { rotation: vec(gui.rotation, 0), translation: vec(gui.translation, 0), scale: vec(gui.scale, 1) } : parent?.gui,
			light: j.gui_light === 'front' || j.gui_light === 'side' ? j.gui_light : parent?.light,
			generated: parent?.generated ?? false,
			entity: parent?.entity ?? false,
		};
	}
	/** `#layer0` and the like, to a texture path; null for none. */
	texture(m: Model, ref: string | undefined, depth = 0): string | null {
		if (!ref || depth > 16) return null;
		if (ref.startsWith('#')) return this.texture(m, m.textures[ref.slice(1)], depth + 1);
		const r = id(ref);
		return r ? texturePath(r) : null;
	}
	/** A texture as it can be drawn: a file, one made by an atlas, or the missing texture. */
	async ref(path: string | null): Promise<TexRef> {
		if (!path) return null;
		if (await this.assets.texture(path)) return path;
		return (await this.permutation(path)) ?? null;
	}
	private atlases?: Promise<any[]>;
	private async permutation(path: string): Promise<TexRef | undefined> {
		this.atlases ??= Promise.all(['blocks', 'items', 'armor_trims'].map((a) => this.assets.json(`assets/minecraft/atlases/${a}.json`))).then((l) => l.filter(Boolean));
		const m = /^assets\/([^/]+)\/textures\/(.+)\.png$/.exec(path);
		if (!m) return undefined;
		const name = `${m[1]}:${m[2]}`;
		for (const atlas of await this.atlases) {
			for (const s of Array.isArray(atlas.sources) ? atlas.sources : []) {
				if (short(String(s.type)) !== 'paletted_permutations' || !Array.isArray(s.textures) || !isObj(s.permutations)) continue;
				const sep = typeof s.separator === 'string' ? s.separator : '_';
				for (const t of s.textures) {
					const base = id(t);
					if (!base || !name.startsWith(base + sep)) continue;
					const palette = await this.palette(id((s.permutations as any)[name.slice(base.length + sep.length)]));
					const key = await this.palette(id(s.palette_key));
					if (palette && key) return { permute: { base: texturePath(base), key, palette } };
				}
			}
		}
		return undefined;
	}

	/** Palettes are textures; since 26.1 they are in the folder `palettes`. */
	private async palette(rl: string | undefined): Promise<string | undefined> {
		if (!rl) return undefined;
		const [ns, p] = rl.split(':');
		const paths = [texturePath(rl), `assets/${ns}/textures/palettes/${p}.png`];
		for (const path of paths) if (await this.assets.texture(path)) return path;
		return paths[0];
	}

	/** A model as something to draw, with the tints of its layers or faces. */
	async draw(rl: string, tint: (index: number) => Tint | undefined): Promise<Draw | undefined> {
		const m = await this.model(rl);
		if (!m) return { kind: 'flat', layers: [{ tex: null }] };
		if (m.generated || !m.elements) {
			if (!m.generated && !m.elements) return undefined;
			const layers: Layer[] = [];
			for (let i = 0; m.textures[`layer${i}`] !== undefined; i++) layers.push({ tex: await this.ref(this.texture(m, `#layer${i}`)), tint: tint(i) });
			return { kind: 'flat', layers: layers.length ? layers : [{ tex: null }] };
		}
		const elements: Element[] = [];
		for (const e of m.elements) {
			const faces: Element['faces'] = {};
			for (const [d, f] of Object.entries(isObj(e.faces) ? e.faces : {}) as [Dir, any][]) {
				const t = tint(typeof f.tintindex === 'number' ? f.tintindex : -1);
				faces[d] = { layers: [{ tex: await this.ref(this.texture(m, f.texture)), tint: typeof f.tintindex === 'number' ? t : undefined }], uv: Array.isArray(f.uv) ? f.uv.slice(0, 4) as Face['uv'] : defaultUv(d, e.from, e.to), rotation: Number(f.rotation ?? 0) };
			}
			elements.push({ from: vec(e.from, 0), to: vec(e.to, 16), rotation: e.rotation ? { origin: vec(e.rotation.origin, 8), axis: e.rotation.axis, angle: Number(e.rotation.angle ?? 0), rescale: !!e.rotation.rescale } : undefined, faces, shade: e.shade !== false });
		}
		return { kind: 'model', elements, gui: m.gui ?? BLOCK_GUI, light: m.light ?? 'side' };
	}
}
const vec = (v: unknown, d: number): [number, number, number] => (Array.isArray(v) ? [0, 1, 2].map((i) => Number(v[i] ?? d)) : [d, d, d]) as [number, number, number];
function defaultUv(d: Dir, f: number[], t: number[]): Face['uv'] {
	switch (d) {
		case 'up': case 'down': return [f[0], f[2], t[0], t[2]];
		case 'north': case 'south': return [f[0], 16 - t[1], t[0], 16 - f[1]];
		default: return [f[2], 16 - t[1], t[2], 16 - f[1]];
	}
}

// ---- tints ----------------------------------------------------------------------------------------

function tintOf(t: any, c: Record<string, any>): Tint | undefined {
	if (!t || typeof t !== 'object') return undefined;
	const def = typeof t.default === 'number' ? t.default : -1;
	switch (short(String(t.type ?? ''))) {
		case 'constant': return rgb(t.value);
		case 'dye': return dyeColor(c, def);
		case 'potion': return potionColor(c, def & 0xffffff);
		case 'map_color': return rgb(c.map_color) ?? (def & 0xffffff);
		case 'firework': {
			const colors = Array.isArray(c.firework_explosion?.colors) ? c.firework_explosion.colors : [];
			if (!colors.length) return def & 0xffffff;
			const sum = colors.reduce((a: number[], x: number) => [a[0] + ((x >> 16) & 255), a[1] + ((x >> 8) & 255), a[2] + (x & 255)], [0, 0, 0]);
			return (Math.round(sum[0] / colors.length) << 16) | (Math.round(sum[1] / colors.length) << 8) | Math.round(sum[2] / colors.length);
		}
		case 'custom_model_data': return rgb(c.custom_model_data?.colors?.[Number(t.index ?? 0)]) ?? (def & 0xffffff);
		case 'grass': return { colormap: 'grass', temperature: Number(t.temperature ?? 0.5), downfall: Number(t.downfall ?? 1) };
		case 'team': return def & 0xffffff;
		default: return undefined;
	}
}
/** Before 1.21.4 the game tinted these in code. */
function oldTint(item: string, index: number, c: Record<string, any>): Tint | undefined {
	const s = short(item);
	if (index === 0 && /^leather_|^leather_horse_armor$|^wolf_armor$/.test(s)) return dyeColor(c, 0xa06540);
	if (index === 0 && /potion$/.test(s)) return potionColor(c, 0xf800f8);
	if (index === 0 && s === 'tipped_arrow') return potionColor(c, 0xf800f8);
	if (index === 1 && s === 'filled_map') return rgb(c.map_color) ?? 0x46402e;
	if (index === 0 && /^(grass_block|short_grass|grass|tall_grass|fern|large_fern|vine|sugar_cane)$/.test(s)) return { colormap: 'grass', temperature: 0.5, downfall: 1 };
	if (index === 0 && s === 'birch_leaves') return 0x80a755;
	if (index === 0 && s === 'spruce_leaves') return 0x619961;
	if (index === 0 && /_leaves$/.test(s) && !/cherry|azalea|pale_oak/.test(s)) return 0x48b518;
	if (index === 0 && s === 'lily_pad') return 0x71c35c;
	return undefined;
}

// ---- models the game draws in code ----------------------------------------------------------------

/** Faces of a box laid out on an entity texture as the game does: [u, v] is the corner, the size is [w, h, d]. */
function box(from: [number, number, number], size: [number, number, number], uv: [number, number], tex: { w: number; h: number }, layers: (base: Layer) => Layer[], grow = 0): Element {
	const [w, h, d] = size, [u, v] = uv;
	const s = (x: number, y: number, x2: number, y2: number): Face['uv'] => [x * 16 / tex.w, y * 16 / tex.h, x2 * 16 / tex.w, y2 * 16 / tex.h];
	const face = (r: Face['uv'], rotation = 0): Face => ({ layers: layers({ tex: null }), uv: r, rotation });
	return {
		from: [from[0] - grow, from[1] - grow, from[2] - grow], to: [from[0] + w + grow, from[1] + h + grow, from[2] + d + grow],
		faces: {
			up: face(s(u + d, v, u + d + w, v + d)),
			down: face(s(u + d + w, v + d, u + d + 2 * w, v)),
			north: face(s(u + d, v + d, u + d + w, v + d + h)),
			south: face(s(u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h)),
			west: face(s(u + d + w, v + d, u + 2 * d + w, v + d + h)),
			east: face(s(u, v + d, u + d, v + d + h)),
		},
	};
}
/** Chests are built upwards, so the first square of a box on their texture is its bottom, not its top as for heads. */
const upright = (el: Element): Element => ({ ...el, faces: { ...el.faces, up: el.faces.down, down: el.faces.up } });
/** Turned half round, as the game turns chests and heads to face the viewer in the inventory. */
function turnAround(el: Element): Element {
	const f = el.faces;
	const half = (x: Face | undefined) => (x ? { ...x, rotation: (x.rotation + 180) % 360 } : undefined);
	const faces: Element['faces'] = { north: f.south, south: f.north, east: f.west, west: f.east, up: half(f.up), down: half(f.down) };
	for (const k of Object.keys(faces) as Dir[]) if (!faces[k]) delete faces[k];
	return { ...el, from: [16 - el.to[0], el.from[1], 16 - el.to[2]], to: [16 - el.from[0], el.to[1], 16 - el.from[2]], faces };
}
const withTex = (el: Element, tex: TexRef, tint?: Tint, extra: Layer[] = []): Element => ({ ...el, faces: Object.fromEntries(Object.entries(el.faces).map(([d, f]) => [d, { ...f!, layers: [{ tex, tint }, ...extra] }])) });

async function special(r: Resolver, s: any, base: string | undefined, c: Record<string, any>, item: string): Promise<Draw | undefined> {
	const type = short(String(s?.type ?? ''));
	const gui = base ? (await r.model(base))?.gui : undefined;
	const first = async (...paths: string[]) => { for (const p of paths) { const t = await r.assets.texture(p); if (t) return { path: p, ...t }; } return undefined; };
	const T = (p: string) => `assets/minecraft/textures/${p}.png`;
	const model = (elements: Element[], g = gui ?? BLOCK_GUI): Draw => ({ kind: 'model', elements, gui: g, light: 'side' });
	const patterns = async (folder: 'banner' | 'shield'): Promise<Layer[]> => {
		const out: Layer[] = [];
		for (const p of Array.isArray(c.banner_patterns) ? c.banner_patterns : []) {
			const asset = typeof p?.pattern === 'string' ? full(p.pattern) : typeof p?.pattern?.asset_id === 'string' ? full(p.pattern.asset_id) : undefined;
			if (!asset) continue;
			const [ns, name] = asset.split(':');
			out.push({ tex: await r.ref(`assets/${ns}/textures/entity/${folder}/${name}.png`), tint: DYES[short(String(p.color ?? 'white'))] ?? DYES.white });
		}
		return out;
	};
	switch (type) {
		case 'banner': {
			const wood = await first(T('entity/banner/banner_base'), T('entity/banner_base'));
			const mask = await first(T('entity/banner/base'));
			if (!wood) return undefined;
			const color = DYES[short(String(s.color ?? 'white'))] ?? DYES.white;
			const layers = [...(mask ? [{ tex: mask.path, tint: color }] : []), ...await patterns('banner')];
			// The pole, the bar and the cloth of the banner model, standing at the middle of the block.
			// The top of the cloth is at the top of the bar it hangs from.
			const flag = box([-2, -6.5, 7.5], [20, 40, 1], [0, 0], wood, () => []);
			const pole = box([7, -9, 7], [2, 42, 2], [44, 0], wood, () => []);
			const bar = box([-2, 31.5, 6], [20, 2, 2], [0, 42], wood, () => []);
			r.approximate.add('banner');
			return model([withTex(pole, wood.path), withTex(bar, wood.path), { ...flag, faces: Object.fromEntries(Object.entries(flag.faces).map(([d, f]) => [d, { ...f!, layers: [{ tex: wood.path }, ...((d === 'north' || d === 'south') ? layers : [])] }])) }],
				{ rotation: [30, 20, 0], translation: [0, -3.25, 0], scale: [0.39, 0.39, 0.39] });
		}
		case 'shield': {
			const has = Array.isArray(c.banner_patterns) && c.banner_patterns.length || c.base_color !== undefined;
			const tex = has ? await first(T('entity/shield/base'), T('entity/shield_base')) : await first(T('entity/shield/base_nopattern'), T('entity/shield_base_nopattern'));
			if (!tex) return undefined;
			const layers: Layer[] = has ? [{ tex: tex.path }, ...(c.base_color !== undefined ? [{ tex: tex.path, tint: DYES[short(String(c.base_color))] ?? DYES.white }] : []), ...await patterns('shield')] : [{ tex: tex.path }];
			const plate = box([2, -3, 7], [12, 22, 1], [0, 0], tex, () => []);
			const handle = box([7, 5, 8], [2, 6, 6], [26, 0], tex, () => []);
			r.approximate.add('shield');
			return model([{ ...plate, faces: Object.fromEntries(Object.entries(plate.faces).map(([d, f]) => [d, { ...f!, layers: d === 'north' ? layers : [{ tex: tex.path }] }])) }, withTex(handle, tex.path)],
				{ rotation: [15, -25, -5], translation: [-1.5, 0.5, 0], scale: [0.65, 0.65, 0.65] });
		}
		case 'chest': {
			const name = id(s.texture) ?? 'minecraft:normal';
			const [ns, p] = name.split(':');
			const tex = await first(`assets/${ns}/textures/entity/chest/${p}.png`);
			if (!tex) return undefined;
			return model([withTex(box([1, 0, 1], [14, 10, 14], [0, 19], tex, () => []), tex.path), withTex(box([1, 9, 1], [14, 5, 14], [0, 0], tex, () => []), tex.path), withTex(box([7, 7, 0], [2, 4, 1], [0, 0], tex, () => []), tex.path)].map((e) => turnAround(upright(e))));
		}
		case 'shulker_box': {
			const name = id(s.texture) ?? 'minecraft:shulker';
			const [ns, p] = name.split(':');
			const tex = await first(`assets/${ns}/textures/entity/shulker/${p}.png`);
			if (!tex) return undefined;
			return model([withTex(box([0, 0, 0], [16, 8, 16], [0, 28], tex, () => []), tex.path), withTex(box([0, 4, 0], [16, 12, 16], [0, 0], tex, () => []), tex.path)]);
		}
		case 'head': case 'player_head': {
			const kind = type === 'player_head' ? 'player' : short(String(s.kind ?? 'skeleton'));
			const own = id(s.texture);
			const paths: Record<string, string[]> = {
				skeleton: ['entity/skeleton/skeleton'], wither_skeleton: ['entity/skeleton/wither_skeleton'], zombie: ['entity/zombie/zombie'],
				creeper: ['entity/creeper/creeper'], piglin: ['entity/piglin/piglin'], player: ['entity/player/wide/steve', 'entity/steve'],
			};
			const tex = own ? await first(texturePath(own)) : await first(...(paths[kind] ?? []).map(T));
			if (!tex) return undefined;
			if (kind === 'player' && c.profile !== undefined) r.approximate.add('player_head');
			const els = [withTex(box([4, 0, 4], [8, 8, 8], [0, 0], tex, () => []), tex.path)];
			if (kind === 'player' || kind === 'zombie') els.push(withTex(box([4, 0, 4], [8, 8, 8], [32, 0], tex, () => [], 0.5), tex.path));
			return model(els.map(turnAround));
		}
		default: {
			// Drawn by the game in code; the picture of its model, if it has one, or else its particle.
			r.approximate.add(type || item);
			const m = base ? await r.model(base) : undefined;
			const particle = m ? r.texture(m, '#particle') : null;
			return { kind: 'flat', layers: [{ tex: await r.ref(particle) }] };
		}
	}
}

// ---- text -----------------------------------------------------------------------------------------

/** A text component (JSON, SNBT or a JSON string of an older version) as spans. */
export function spans(v: any, lang: Record<string, string>, base: Omit<Span, 'text'> = {}, depth = 0): Span[] {
	if (depth > 16 || v === undefined || v === null) return [];
	if (typeof v === 'string') {
		const t = v.trim();
		if ((t.startsWith('{') || t.startsWith('[') || t.startsWith('"')) && depth === 0) {
			try { return spans(JSON.parse(t), lang, base, depth + 1); } catch { /* plain text */ }
		}
		return [{ ...base, text: v }];
	}
	if (typeof v === 'number' || typeof v === 'boolean') return [{ ...base, text: String(v) }];
	if (Array.isArray(v)) {
		if (!v.length) return [];
		const head = spans(v[0], lang, base, depth + 1);
		const style = typeof v[0] === 'object' && !Array.isArray(v[0]) ? styleOf(v[0], base) : base;
		return [...head, ...v.slice(1).flatMap((x) => spans(x, lang, style, depth + 1))];
	}
	if (typeof v !== 'object') return [];
	const style = styleOf(v, base);
	let own: Span[] = [];
	if (typeof v.text === 'string' || typeof v.text === 'number') own = [{ ...style, text: String(v.text) }];
	else if (typeof v.translate === 'string') {
		const pattern = lang[v.translate] ?? (typeof v.fallback === 'string' ? v.fallback : v.translate);
		const args: any[] = Array.isArray(v.with) ? v.with : [];
		let i = 0;
		for (const part of pattern.split(/(%(?:\d+\$)?[sd]|%%)/)) {
			if (part === '%%') own.push({ ...style, text: '%' });
			else if (/^%(?:\d+\$)?[sd]$/.test(part)) {
				const n = /^%(\d+)\$/.exec(part);
				own.push(...spans(args[n ? Number(n[1]) - 1 : i++], lang, style, depth + 1));
			} else if (part) own.push({ ...style, text: part });
		}
	} else if (typeof v.keybind === 'string') own = [{ ...style, text: lang[v.keybind] ?? v.keybind }];
	else if (v.score && typeof v.score === 'object') own = [{ ...style, text: `[${v.score.name ?? ''}:${v.score.objective ?? ''}]` }];
	else if (typeof v.selector === 'string') own = [{ ...style, text: v.selector }];
	else if (typeof v.nbt === 'string') own = [{ ...style, text: `[${v.nbt}]` }];
	const extra = Array.isArray(v.extra) ? v.extra.flatMap((x: any) => spans(x, lang, style, depth + 1)) : [];
	return [...own, ...extra];
}
function styleOf(v: any, base: Omit<Span, 'text'>): Omit<Span, 'text'> {
	const s = { ...base };
	if (typeof v.color === 'string') s.color = TEXT_COLORS[v.color] ?? (/^#[0-9a-f]{6}$/i.test(v.color) ? v.color : s.color);
	for (const k of ['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated'] as const) if (typeof v[k] === 'boolean' || typeof v[k] === 'number') s[k] = !!v[k];
	return s;
}
// ---- the font of the game -------------------------------------------------------------------------

/** The first and last column with a pixel in it. */
function inked(rows: string): { left: number; right: number } {
	const digits = rows.length / 16;
	let all = 0n;
	for (let i = 0; i < 16; i++) all |= BigInt('0x' + rows.slice(i * digits, (i + 1) * digits));
	const bits = all.toString(2).padStart(digits * 4, '0');
	const left = bits.indexOf('1');
	return left < 0 ? { left: 0, right: digits * 4 - 1 } : { left, right: bits.lastIndexOf('1') };
}

/** The bitmaps and spaces of `minecraft:default` that the characters of a text are in. */
export async function fontFor(assets: Assets, text: string): Promise<Font> {
	const font: Font = { glyphs: {}, spaces: {} };
	const providers: any[] = [];
	const add = async (rl: string, depth: number) => {
		const j = depth < 8 ? await assets.json(asset('font', rl, '.json')) : undefined;
		for (const p of Array.isArray(j?.providers) ? j.providers : []) {
			if (short(String(p.type)) === 'reference' && id(p.id) && p.filter?.uniform !== true) await add(id(p.id)!, depth + 1);
			else providers.push(p);
		}
	};
	await add('minecraft:default', 0);
	const letters = [...new Set([...text])];
	const hex: Record<string, Promise<Record<string, string>>> = {};
	for (const ch of letters) {
		for (const p of providers) {
			const type = short(String(p.type));
			if (type === 'space' && isObj(p.advances) && typeof (p.advances as any)[ch] === 'number') { font.spaces[ch] = (p.advances as any)[ch]; break; }
			if (type === 'unihex' && assets.hex && id(p.hex_file) && p.filter?.jp !== true) {
				const zip = id(p.hex_file)!;
				// All that no bitmap had, read at once.
				hex[zip] ??= assets.hex(zip, letters);
				const rows = (await hex[zip])[ch];
				if (!rows) continue;
				const code = ch.codePointAt(0)!;
				const size = (Array.isArray(p.size_overrides) ? p.size_overrides : []).find((o: any) => code >= (String(o?.from).codePointAt(0) ?? Infinity) && code <= (String(o?.to).codePointAt(0) ?? -1));
				(font.hex ??= {})[ch] = { rows, ...(size ? { left: Number(size.left) || 0, right: Number(size.right) || 0 } : inked(rows)) };
				break;
			}
			if (type !== 'bitmap' || !Array.isArray(p.chars) || !id(p.file)) continue;
			const row = p.chars.findIndex((r: unknown) => typeof r === 'string' && [...r].includes(ch));
			if (row < 0) continue;
			// The file of a bitmap is named with its extension.
			const tex = asset('textures', id(p.file)!, '');
			const size = await assets.texture(tex);
			if (!size) continue;
			const cols = Math.max(...p.chars.map((r: string) => [...r].length)), rows = p.chars.length;
			const w = size.w / cols, h = size.h / rows;
			font.glyphs[ch] = { tex, x: [...p.chars[row]].indexOf(ch) * w, y: row * h, w, h, height: typeof p.height === 'number' ? p.height : 8, ascent: Number(p.ascent ?? 7) };
			break;
		}
	}
	return font;
}

// ---- the whole item -------------------------------------------------------------------------------

export interface LookInput { itemId?: string; components: Obj; defaults?: Obj }

export async function look(assets: Assets, input: LookInput): Promise<Look> {
	const item = full(input.itemId ?? 'minecraft:air');
	const c = effective(input.components, input.defaults);
	const r = new Resolver(assets);
	const draws: Draw[] = [];
	const modelId = id(c.item_model) ?? item;
	const [ns, path] = modelId.split(':');
	const def = await assets.json(`assets/${ns}/items/${path}.json`);
	if (def?.model) {
		const chosen: Chosen[] = [];
		choose(def.model, c, chosen);
		for (const x of chosen) {
			const d = x.special ? await special(r, x.special, x.base, c, item) : x.model ? await r.draw(x.model, (i) => tintOf(x.tints?.[i], c)) : undefined;
			if (d) draws.push(d);
		}
	} else if (short(item) !== 'air') {
		// Before 1.21.4: the model of the item, with the overrides of custom_model_data.
		let rl = `${ns}:item/${path}`;
		const j = await assets.json(asset('models', rl, '.json'));
		const cmd = typeof c.custom_model_data === 'number' ? c.custom_model_data : undefined;
		for (const o of Array.isArray(j?.overrides) ? j.overrides : []) {
			const p = o?.predicate ?? {};
			const ok = Object.entries(p).every(([k, v]) => k === 'custom_model_data' ? (cmd ?? 0) >= Number(v) : k === 'damaged' ? Number(v) === 0 : k === 'damage' ? 0 >= Number(v) : Number(v) <= 0);
			if (ok && id(o.model)) rl = id(o.model)!;
		}
		const m = await r.model(rl);
		if (m?.entity) {
			const s = /banner$/.test(item) ? { type: 'banner', color: short(item).replace(/_banner$/, '') } : short(item) === 'shield' ? { type: 'shield' } : /chest$/.test(item) ? { type: 'chest', texture: short(item) === 'chest' ? 'normal' : short(item).replace(/_chest$/, '') } : { type: short(item) };
			const d = await special(r, s, rl, c, item);
			if (d) draws.push(d);
		} else {
			const d = await r.draw(rl, (i) => oldTint(item, i, c));
			if (d) draws.push(d);
		}
	}
	const glint = typeof c.enchantment_glint_override === 'boolean' ? c.enchantment_glint_override
		: !!Object.keys((isObj(c.enchantments?.levels) ? c.enchantments.levels : c.enchantments) ?? {}).length;

	// The name and the tooltip.
	const lang = await assets.lang();
	const enchanted = !!Object.keys((isObj(c.enchantments?.levels) ? c.enchantments.levels : c.enchantments) ?? {}).length;
	let rarity = typeof c.rarity === 'string' ? c.rarity : 'common';
	if (enchanted) rarity = rarity === 'rare' ? 'epic' : rarity === 'epic' ? 'epic' : 'rare';
	const nameStyle = { color: TEXT_COLORS[RARITY[rarity] ?? 'white'] };
	const fallbackName = (): Span[] => {
		const key = [`item.${item.replace(':', '.')}`, `block.${item.replace(':', '.')}`].find((k) => lang[k] !== undefined);
		if (/potion$|tipped_arrow$/.test(item) && typeof (c.potion_contents?.potion ?? c.potion_contents) === 'string') {
			const p = short(String(c.potion_contents?.potion ?? c.potion_contents)).replace(/^(long|strong)_/, '');
			const k = `item.${item.replace(':', '.')}.effect.${p}`;
			if (lang[k]) return [{ ...nameStyle, text: lang[k] }];
		}
		const owner = typeof c.profile === 'string' ? c.profile : typeof c.profile?.name === 'string' ? c.profile.name : undefined;
		if (short(item) === 'player_head' && owner) return [{ ...nameStyle, text: (lang['block.minecraft.player_head.named'] ?? "%s's Head").replace('%s', owner) }];
		if (short(item) === 'written_book' && typeof c.written_book_content?.title === 'string') return [{ ...nameStyle, text: c.written_book_content.title }];
		if (short(item) === 'written_book' && typeof c.written_book_content?.title?.raw === 'string') return [{ ...nameStyle, text: c.written_book_content.title.raw }];
		return [{ ...nameStyle, text: key ? lang[key] : short(item) }];
	};
	const name = c.custom_name !== undefined ? spans(c.custom_name, lang, { ...nameStyle, italic: true })
		: c.item_name !== undefined && c.item_name !== null ? spans(c.item_name, lang, nameStyle) : fallbackName();
	const display = c.tooltip_display ?? {};
	const lines = tooltipLines(c, item, lang, spans);
	const text = [name, ...lines].flat().map((s) => s.text).join('') + 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
	const style = id(c.tooltip_style);
	return {
		draws, glint, name, lines,
		hidden: display.hide_tooltip === true || c.hide_tooltip !== undefined,
		approximate: [...r.approximate],
		tooltip: style ? `${style.split(':')[0]}:tooltip/${style.split(':')[1]}` : 'minecraft:tooltip',
		font: await fontFor(assets, text),
	};
}

/** The textures a look needs, to be read and sent along with it. */
export function texturesOf(l: Look): string[] {
	const out = new Set<string>(['assets/minecraft/textures/misc/enchanted_glint_item.png', 'assets/minecraft/textures/colormap/grass.png']);
	const add = (t: TexRef) => { if (typeof t === 'string') out.add(t); else if (t) { out.add(t.permute.base); out.add(t.permute.key); out.add(t.permute.palette); } };
	for (const g of Object.values(l.font.glyphs)) out.add(g.tex);
	for (const part of ['background', 'frame']) {
		const [ns, p] = l.tooltip.split(':');
		out.add(`assets/${ns}/textures/gui/sprites/${p === 'tooltip' ? 'tooltip/' + part : p + '_' + part}.png`);
	}
	for (const d of l.draws) {
		if (d.kind === 'flat') d.layers.forEach((x) => add(x.tex));
		else for (const e of d.elements) for (const f of Object.values(e.faces)) f!.layers.forEach((x) => add(x.tex));
	}
	return [...out];
}
