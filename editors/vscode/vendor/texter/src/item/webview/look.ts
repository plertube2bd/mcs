// Draws the item as the game shows it in the inventory, with its name and its tooltip.
import type { Dir, Display, Draw, Element, Face, Font, Glyph, Layer, Look, Span, TexRef, Tint } from '../core/look.ts';
import type { TextureData } from './protocol.ts';
import { tr } from '../core/i18n.ts';
import { h } from './dom.ts';

/** Pixels of the picture for one pixel of the 16 of an inventory slot. */
const SCALE = 8;
export const SIZE = 16 * SCALE;
const GLINT = 'assets/minecraft/textures/misc/enchanted_glint_item.png';

type Canvas = HTMLCanvasElement;
export const canvas = (w: number, h: number): Canvas => Object.assign(document.createElement('canvas'), { width: w, height: h });
export const ctx2d = (c: Canvas) => { const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingEnabled = false; return x; };

const images = new Map<string, Promise<HTMLImageElement | undefined>>();
export function image(t: TextureData | undefined): Promise<HTMLImageElement | undefined> {
	if (!t) return Promise.resolve(undefined);
	let p = images.get(t.uri);
	if (!p) {
		p = new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => resolve(undefined); i.src = t.uri; });
		images.set(t.uri, p);
	}
	return p;
}

/** The texture of the game for something it cannot find: magenta and black squares. */
function missing(): Canvas {
	const c = canvas(16, 16), x = ctx2d(c);
	x.fillStyle = '#f800f8'; x.fillRect(0, 0, 16, 16);
	x.fillStyle = '#000'; x.fillRect(8, 0, 8, 8); x.fillRect(0, 8, 8, 8);
	return c;
}

/** One frame of a texture, made and tinted as the game does. */
async function layer(l: Layer, textures: Record<string, TextureData>): Promise<Canvas> {
	const frame = async (path: string): Promise<Canvas | undefined> => {
		const t = textures[path];
		const img = await image(t);
		if (!t || !img) return undefined;
		// An animation is a strip of square frames; the first one is shown.
		const h = t.animated && t.h > t.w ? t.w : t.h;
		const c = canvas(t.w, h);
		ctx2d(c).drawImage(img, 0, 0, t.w, h, 0, 0, t.w, h);
		return c;
	};
	let c: Canvas | undefined;
	if (typeof l.tex === 'string') c = await frame(l.tex);
	else if (l.tex) c = await permute(l.tex.permute, frame);
	if (!c) return missing();
	if (l.tint !== undefined) await tint(c, l.tint, textures);
	return c;
}

/** Colours of the base found in the palette key are replaced by those at the same place in the palette. */
async function permute(p: { base: string; key: string; palette: string }, frame: (path: string) => Promise<Canvas | undefined>): Promise<Canvas | undefined> {
	const [base, key, palette] = await Promise.all([frame(p.base), frame(p.key), frame(p.palette)]);
	if (!base || !key || !palette) return undefined;
	const k = ctx2d(key).getImageData(0, 0, key.width, key.height).data, q = ctx2d(palette).getImageData(0, 0, palette.width, palette.height).data;
	const map = new Map<number, number>();
	for (let i = 0; i < k.length && i < q.length; i += 4) map.set((k[i] << 16) | (k[i + 1] << 8) | k[i + 2], i);
	const x = ctx2d(base), img = x.getImageData(0, 0, base.width, base.height), d = img.data;
	for (let i = 0; i < d.length; i += 4) {
		const at = map.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
		if (at === undefined) continue;
		d[i] = q[at]; d[i + 1] = q[at + 1]; d[i + 2] = q[at + 2]; d[i + 3] = Math.round(d[i + 3] * q[at + 3] / 255);
	}
	x.putImageData(img, 0, 0);
	return base;
}

const colormaps = new Map<string, Promise<ImageData | undefined>>();
async function tint(c: Canvas, t: Tint, textures: Record<string, TextureData>) {
	let rgb: number;
	if (typeof t === 'number') rgb = t;
	else {
		// The place in the colour map, as the game finds it for the temperature and downfall of a biome.
		const path = `assets/minecraft/textures/colormap/${t.colormap}.png`;
		let map = colormaps.get(path);
		if (!map) {
			map = image(textures[path]).then((i) => { if (!i) return undefined; const m = canvas(i.width, i.height); const x = ctx2d(m); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height); });
			colormaps.set(path, map);
		}
		const m = await map;
		const temp = Math.min(1, Math.max(0, t.temperature)), down = Math.min(1, Math.max(0, t.downfall)) * temp;
		const x = Math.min(255, Math.floor((1 - temp) * 255)), y = Math.min(255, Math.floor((1 - down) * 255));
		const i = m ? (y * m.width + x) * 4 : -1;
		rgb = m && i >= 0 && i < m.data.length ? (m.data[i] << 16) | (m.data[i + 1] << 8) | m.data[i + 2] : 0x91bd59;
	}
	const x = ctx2d(c), img = x.getImageData(0, 0, c.width, c.height), d = img.data;
	const r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
	for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * r / 255; d[i + 1] = d[i + 1] * g / 255; d[i + 2] = d[i + 2] * b / 255; }
	x.putImageData(img, 0, 0);
}

// ---- models ---------------------------------------------------------------------------------------

type V = [number, number, number];
const rad = (d: number) => d * Math.PI / 180;
function rotate(p: V, axis: 'x' | 'y' | 'z', deg: number): V {
	const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
	const [x, y, z] = p;
	return axis === 'x' ? [x, c * y - s * z, s * y + c * z] : axis === 'y' ? [c * x + s * z, y, -s * x + c * z] : [c * x - s * y, s * x + c * y, z];
}
/** The corners of a face that the top left, top right and bottom left of its texture go to, as the game lays them. */
function corners(d: Dir, f: V, t: V): [V, V, V, V] {
	const [x1, y1, z1] = f, [x2, y2, z2] = t;
	switch (d) {
		case 'north': return [[x2, y2, z1], [x1, y2, z1], [x2, y1, z1], [x1, y1, z1]];
		case 'south': return [[x1, y2, z2], [x2, y2, z2], [x1, y1, z2], [x2, y1, z2]];
		case 'east': return [[x2, y2, z2], [x2, y2, z1], [x2, y1, z2], [x2, y1, z1]];
		case 'west': return [[x1, y2, z1], [x1, y2, z2], [x1, y1, z1], [x1, y1, z2]];
		case 'up': return [[x1, y2, z1], [x2, y2, z1], [x1, y2, z2], [x2, y2, z2]];
		case 'down': return [[x1, y1, z2], [x2, y1, z2], [x1, y1, z1], [x2, y1, z1]];
	}
}
const NORMALS: Record<Dir, V> = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
/** How light the game makes a face in the inventory: lit from above and from the left. */
function shadeOf(n: V): number {
	const up = Math.max(0, n[1]), left = Math.max(0, -n[0]), down = Math.max(0, -n[1]);
	return Math.min(1, Math.max(0.45, 0.6 + 0.46 * up + 0.28 * left - 0.1 * down));
}

async function drawModel(x: CanvasRenderingContext2D, d: Extract<Draw, { kind: 'model' }>, textures: Record<string, TextureData>) {
	const g: Display = d.gui;
	const place = (p: V): V => {
		let q: V = [(p[0] - 8) * g.scale[0], (p[1] - 8) * g.scale[1], (p[2] - 8) * g.scale[2]];
		q = rotate(rotate(rotate(q, 'z', g.rotation[2]), 'y', g.rotation[1]), 'x', g.rotation[0]);
		return [q[0] + g.translation[0], q[1] + g.translation[1], q[2] + g.translation[2]];
	};
	const turn = (p: V): V => rotate(rotate(rotate(p, 'z', g.rotation[2]), 'y', g.rotation[1]), 'x', g.rotation[0]);
	const faces: { pts: V[]; face: Face; light: number }[] = [];
	for (const e of d.elements) {
		for (const [dir, face] of Object.entries(e.faces) as [Dir, Face][]) {
			let pts = corners(dir, e.from, e.to) as V[];
			let n = NORMALS[dir];
			if (e.rotation && e.rotation.angle) pts = pts.map((p) => rotated(p, e.rotation!));
			if (e.rotation && e.rotation.angle) n = rotate(n, e.rotation.axis, e.rotation.angle);
			const placed = pts.map(place);
			// Seen from the front only; a mirrored scale turns the faces round.
			const flip = Math.sign(g.scale[0] * g.scale[1] * g.scale[2]) || 1;
			if (turn(n)[2] * flip <= 1e-6) continue;
			const seen = turn(n).map((v) => v * flip) as V;
			faces.push({ pts: placed, face, light: e.shade !== false && d.light === 'side' ? shadeOf(seen) : 1 });
		}
	}
	faces.sort((a, b) => a.pts.reduce((s, p) => s + p[2], 0) - b.pts.reduce((s, p) => s + p[2], 0));
	for (const f of faces) {
		const [tl, tr, bl] = uvCorners(f.pts, f.face.rotation);
		const scr = (p: V) => [(8 + p[0]) * SCALE, (8 - p[1]) * SCALE];
		const A = scr(tl), B = scr(tr), C = scr(bl);
		// The outline of the face, whichever way its texture is turned.
		const [P, Q, R, S] = [f.pts[0], f.pts[1], f.pts[3], f.pts[2]].map(scr);
		const outline = () => { x.beginPath(); x.moveTo(P[0], P[1]); x.lineTo(Q[0], Q[1]); x.lineTo(R[0], R[1]); x.lineTo(S[0], S[1]); x.closePath(); };
		for (const l of f.face.layers) {
			const tex = await layer(l, textures);
			const region = cut(tex, f.face.uv);
			x.save();
			outline(); x.clip();
			// The texture rectangle to the parallelogram of the face.
			x.setTransform((B[0] - A[0]) / region.width, (B[1] - A[1]) / region.width, (C[0] - A[0]) / region.height, (C[1] - A[1]) / region.height, A[0], A[1]);
			x.drawImage(region, 0, 0);
			x.restore();
		}
		if (f.light < 1) {
			x.save();
			outline(); x.clip();
			x.globalCompositeOperation = 'source-atop';
			x.fillStyle = `rgba(0,0,0,${1 - f.light})`;
			x.fillRect(0, 0, SIZE, SIZE);
			x.restore();
		}
	}
}
/** The part of a texture a face shows; a reversed uv mirrors it. */
function cut(tex: Canvas, uv: Face['uv']): Canvas {
	const [u1, v1, u2, v2] = uv;
	const sx = Math.min(u1, u2) * tex.width / 16, sy = Math.min(v1, v2) * tex.height / 16;
	const sw = Math.max(1, Math.round(Math.abs(u2 - u1) * tex.width / 16)), sh = Math.max(1, Math.round(Math.abs(v2 - v1) * tex.height / 16));
	const c = canvas(sw, sh), x = ctx2d(c);
	x.translate(u2 < u1 ? sw : 0, v2 < v1 ? sh : 0);
	x.scale(u2 < u1 ? -1 : 1, v2 < v1 ? -1 : 1);
	x.drawImage(tex, sx, sy, Math.max(1e-3, Math.abs(u2 - u1) * tex.width / 16), Math.max(1e-3, Math.abs(v2 - v1) * tex.height / 16), 0, 0, sw, sh);
	return c;
}

function rotated(p: V, r: NonNullable<Element['rotation']>): V {
	const o = r.origin;
	let q: V = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
	q = rotate(q, r.axis, r.angle);
	if (r.rescale) {
		const k = 1 / Math.cos(rad(Math.abs(r.angle)));
		q = q.map((v, i) => (['x', 'y', 'z'][i] === r.axis ? v : v * k)) as V;
	}
	return [q[0] + o[0], q[1] + o[1], q[2] + o[2]];
}
/** The texture turned by the rotation of the face: which corner its top left, top right and bottom left go to. */
function uvCorners(p: V[], rotation: number): [V, V, V] {
	// p: top left, top right, bottom left, bottom right
	const ring = [p[0], p[1], p[3], p[2]];
	const k = ((Math.round(rotation / 90) % 4) + 4) % 4;
	// Turned clockwise: the top left of the texture goes to the top right of the face, and so on.
	const at = (i: number) => ring[(i + k) % 4];
	return [at(0), at(1), at(3)];
}

// ---- the picture ----------------------------------------------------------------------------------

/** The item drawn once, without the glint. */
async function picture(l: Look, textures: Record<string, TextureData>): Promise<Canvas> {
	const c = canvas(SIZE, SIZE), x = ctx2d(c);
	for (const d of l.draws) {
		if (d.kind === 'flat') {
			for (const layerOf of d.layers) x.drawImage(await layer(layerOf, textures), 0, 0, SIZE, SIZE);
		} else await drawModel(x, d, textures);
	}
	return c;
}

const animations = new WeakMap<Canvas, number>();
/** Shows the picture, with the glint moving over it as in the game. */
export async function show(target: Canvas, l: Look, textures: Record<string, TextureData>) {
	const item = await picture(l, textures);
	const x = ctx2d(target);
	cancelAnimationFrame(animations.get(target) ?? 0);
	let animation = 0;
	const glint = l.glint ? await image(textures[GLINT]) : undefined;
	const frame = (time: number) => {
		x.clearRect(0, 0, SIZE, SIZE);
		x.drawImage(item, 0, 0);
		if (glint) {
			const g = canvas(SIZE, SIZE), gx = ctx2d(g);
			gx.imageSmoothingEnabled = true;
			const t = (time / 1000) % 8;
			const size = SIZE * 2;
			gx.save();
			gx.translate(SIZE / 2, SIZE / 2);
			gx.rotate(rad(-10));
			gx.translate(-SIZE / 2 + ((t / 8) * size) % size - size, 0);
			for (let i = -1; i < 3; i++) for (let j = -1; j < 2; j++) gx.drawImage(glint, i * size, j * size, size, size);
			gx.restore();
			gx.globalCompositeOperation = 'destination-in';
			gx.drawImage(item, 0, 0);
			x.save();
			x.globalCompositeOperation = 'lighter';
			x.globalAlpha = 0.75;
			x.drawImage(g, 0, 0);
			x.restore();
			// Stops once the picture is gone from the page.
			if (target.isConnected || time - started < 2000) { animation = requestAnimationFrame(frame); animations.set(target, animation); }
		}
	};
	const started = performance.now();
	frame(started);
}

/** Text of the game: its colours, styles and the scrambled letters of `obfuscated`. */
export function text(spans: Span[]): HTMLElement {
	return h('span', {}, ...spans.map((s) => {
		const el = h('span', { class: s.obfuscated ? 'mc-obf' : '' }, s.text);
		if (s.color) el.style.color = s.color;
		if (s.bold) el.style.fontWeight = 'bold';
		if (s.italic) el.style.fontStyle = 'italic';
		const deco = [s.underlined ? 'underline' : '', s.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ');
		if (deco) el.style.textDecoration = deco;
		return el;
	}));
}
setInterval(() => {
	const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
	for (const el of document.querySelectorAll<HTMLElement>('.mc-obf')) el.textContent = [...(el.dataset.text ??= el.textContent ?? '')].map((ch) => (ch === ' ' ? ' ' : letters[Math.floor(Math.random() * letters.length)])).join('');
}, 80);

// ---- the tooltip, as the game draws it -----------------------------------------------------------

/** Screen pixels for one pixel of the interface of the game. */
export const GUI = 2;
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export interface Measured { advance: number; /** How far the shadow and the second letter of bold are: half as far for those of Unifont. */ step?: number; draw(x: CanvasRenderingContext2D, at: number, top: number, color: string): void }

/** How far each character goes and how it is drawn, from the bitmaps of the font of the game. */
export async function typeface(font: Font, textures: Record<string, TextureData>, game: boolean): Promise<(ch: string) => Measured> {
	const glyphs = new Map<string, { img: HTMLImageElement; g: Glyph; width: number }>();
	for (const [ch, g] of game ? Object.entries(font.glyphs) : []) {
		const img = await image(textures[g.tex]);
		if (!img) continue;
		// The width of a character is up to its last column with a pixel in it.
		const c = canvas(Math.ceil(g.w), Math.ceil(g.h)), x = ctx2d(c);
		x.drawImage(img, g.x, g.y, g.w, g.h, 0, 0, g.w, g.h);
		const d = x.getImageData(0, 0, c.width, c.height).data;
		let last = -1;
		for (let col = c.width - 1; col >= 0 && last < 0; col--) for (let row = 0; row < c.height; row++) if (d[(row * c.width + col) * 4 + 3] > 0) { last = col; break; }
		glyphs.set(ch, { img, g, width: last + 1 });
	}
	const tinted = new Map<string, Canvas>();
	const paint = (ch: string, color: string) => {
		const key = ch + color;
		let c = tinted.get(key);
		if (!c) {
			const { img, g } = glyphs.get(ch)!;
			c = canvas(Math.ceil(g.w), Math.ceil(g.h));
			const x = ctx2d(c);
			x.drawImage(img, g.x, g.y, g.w, g.h, 0, 0, g.w, g.h);
			x.globalCompositeOperation = 'source-in';
			x.fillStyle = color;
			x.fillRect(0, 0, c.width, c.height);
			tinted.set(key, c);
		}
		return c;
	};
	// The font of VS Code, unless the font of the game was chosen.
	const family = game ? 'sans-serif' : getComputedStyle(document.body).fontFamily || 'sans-serif';
	const px = game ? 8 * GUI : 7 * GUI;
	const measurer = ctx2d(canvas(1, 1));
	measurer.font = `${px}px ${family}`;
	return (ch) => {
		const space = game ? font.spaces[ch] : undefined;
		if (space !== undefined) return { advance: space, draw: () => {} };
		const hex = game ? font.hex?.[ch] : undefined;
		if (hex) {
			const digits = hex.rows.length / 16, width = hex.right - hex.left + 1;
			return {
				advance: Math.floor(width / 2) + 1, step: 0.5,
				draw: (x, at, top, color) => {
					x.fillStyle = color;
					for (let r = 0; r < 16; r++) {
						const bits = BigInt('0x' + hex.rows.slice(r * digits, (r + 1) * digits)).toString(2).padStart(digits * 4, '0');
						for (const run of bits.slice(hex.left, hex.right + 1).matchAll(/1+/g)) x.fillRect((at + run.index / 2) * GUI, (top + r / 2) * GUI, run[0].length / 2 * GUI, GUI / 2);
					}
				},
			};
		}
		const found = glyphs.get(ch);
		if (found) {
			const scale = found.g.height / found.g.h;
			return {
				advance: Math.floor(0.5 + found.width * scale) + 1,
				draw: (x, at, top, color) => x.drawImage(paint(ch, color), at * GUI, (top + 7 - found.g.ascent) * GUI, found.g.w * scale * GUI, found.g.h * scale * GUI),
			};
		}
		// Not in the bitmaps (Korean, for example, which the game draws with Unifont): another font, as high.
		const width = measurer.measureText(ch).width / GUI;
		return {
			advance: game ? Math.ceil(width) + 1 : width,
			draw: (x, at, top, color) => { x.save(); x.font = `${px}px ${family}`; x.textBaseline = 'alphabetic'; x.fillStyle = color; x.fillText(ch, at * GUI, (top + 7.5) * GUI); x.restore(); },
		};
	};
}

/** The shadow of a colour of text: a quarter as bright. */
const shadowOf = (color: string) => {
	const n = parseInt(color.slice(1), 16);
	return `rgb(${((n >> 16) & 255) >> 2},${((n >> 8) & 255) >> 2},${(n & 255) >> 2})`;
};

/** One line, with colours, styles, shadow and the scrambled letters of `obfuscated`. */
export function line(x: CanvasRenderingContext2D, measure: (ch: string) => Measured, spans: Span[], left: number, top: number, shadow: boolean) {
	let at = left;
	for (const s of spans) {
		const color = s.color ?? '#FFFFFF';
		for (let ch of [...s.text]) {
			const m0 = measure(ch);
			if (s.obfuscated && ch !== ' ') {
				// Another character as wide, as the game picks.
				const same = [...LETTERS].filter((c) => measure(c).advance === m0.advance);
				if (same.length) ch = same[Math.floor(Math.random() * same.length)];
			}
			const m = measure(ch);
			const dx = shadow ? m.step ?? 1 : 0;
			const paintOne = (offset: number) => {
				x.save();
				if (s.italic) { x.translate((at + offset + dx) * GUI, (top + dx + 7) * GUI); x.transform(1, 0, -0.25, 1, 0, 0); x.translate(-(at + offset + dx) * GUI, -(top + dx + 7) * GUI); }
				m.draw(x, at + offset + dx, top + dx, shadow ? shadowOf(color) : color);
				x.restore();
			};
			paintOne(0);
			if (s.bold) paintOne(m.step ?? 1);
			const advance = m0.advance + (s.bold ? m.step ?? 1 : 0);
			x.fillStyle = shadow ? shadowOf(color) : color;
			if (s.underlined) x.fillRect((at - 1 + dx) * GUI, (top + 9 + dx) * GUI, (advance + 1) * GUI, GUI);
			if (s.strikethrough) x.fillRect((at - 1 + dx) * GUI, (top + 3.5 + dx) * GUI, (advance + 1) * GUI, GUI);
			at += advance;
		}
	}
}

/** A sprite stretched to a size by its nine slices, as the interface of the game does. */
export function nineSlice(x: CanvasRenderingContext2D, img: HTMLImageElement, t: TextureData, w: number, h: number) {
	const s = t.scaling;
	const unitsW = s?.width ?? img.width, unitsH = s?.height ?? img.height;
	const px = img.width / unitsW, py = img.height / unitsH;
	const b = typeof s?.border === 'number' ? { left: s.border, top: s.border, right: s.border, bottom: s.border } : s?.border ?? { left: 0, top: 0, right: 0, bottom: 0 };
	const cols: [number, number, number, number][] = [[0, b.left, 0, b.left], [b.left, unitsW - b.right, b.left, w - b.right], [unitsW - b.right, unitsW, w - b.right, w]];
	const rows: [number, number, number, number][] = [[0, b.top, 0, b.top], [b.top, unitsH - b.bottom, b.top, h - b.bottom], [unitsH - b.bottom, unitsH, h - b.bottom, h]];
	for (const [sx1, sx2, dx1, dx2] of cols) for (const [sy1, sy2, dy1, dy2] of rows) {
		if (sx2 <= sx1 || sy2 <= sy1 || dx2 <= dx1 || dy2 <= dy1) continue;
		x.drawImage(img, sx1 * px, sy1 * py, (sx2 - sx1) * px, (sy2 - sy1) * py, dx1 * GUI, dy1 * GUI, (dx2 - dx1) * GUI, (dy2 - dy1) * GUI);
	}
}

/** The tooltip of the item; the text starts 12 pixels in from its top left. */
export async function tooltip(l: Look, textures: Record<string, TextureData>, game: boolean): Promise<{ el: Canvas; redraw: () => void }> {
	const measure = await typeface(l.font, textures, game);
	const lines = [l.name, ...l.lines];
	const width = Math.ceil(Math.max(...lines.map((spans) => spans.reduce((n, s) => n + [...s.text].reduce((m, ch) => m + measure(ch).advance + (s.bold ? measure(ch).step ?? 1 : 0), 0), 0))));
	const tops = lines.map((_, i) => (i === 0 ? 0 : 12 + (i - 1) * 10));
	const height = lines.length === 1 ? 8 : tops[tops.length - 1] + 8;
	const W = width + 24, H = height + 24;
	const el = canvas(W * GUI, H * GUI);
	el.className = 'mc-tooltip';
	el.style.width = `${W * GUI}px`;
	el.style.height = `${H * GUI}px`;
	const [ns, p] = l.tooltip.split(':');
	const sprite = (part: string) => `assets/${ns}/textures/gui/sprites/${p === 'tooltip' ? 'tooltip/' + part : p + '_' + part}.png`;
	const back = await image(textures[sprite('background')]), frame = await image(textures[sprite('frame')]);
	const redraw = () => {
		const x = ctx2d(el);
		x.clearRect(0, 0, el.width, el.height);
		if (back && frame) {
			nineSlice(x, back, textures[sprite('background')], W, H);
			nineSlice(x, frame, textures[sprite('frame')], W, H);
		} else {
			// Before 1.21.2: a dark purple box with a lighter edge.
			const r = (x1: number, y1: number, x2: number, y2: number, c: string) => { x.fillStyle = c; x.fillRect(x1 * GUI, y1 * GUI, (x2 - x1) * GUI, (y2 - y1) * GUI); };
			const bg = 'rgba(16,0,16,0.94)';
			r(9, 8, W - 9, 9, bg); r(9, H - 9, W - 9, H - 8, bg); r(9, 9, W - 9, H - 9, bg); r(8, 9, 9, H - 9, bg); r(W - 9, 9, W - 8, H - 9, bg);
			const g = x.createLinearGradient(0, 10 * GUI, 0, (H - 10) * GUI);
			g.addColorStop(0, 'rgba(80,0,255,0.31)'); g.addColorStop(1, 'rgba(40,0,127,0.31)');
			x.fillStyle = g;
			x.fillRect(9 * GUI, 10 * GUI, GUI, (H - 20) * GUI); x.fillRect((W - 10) * GUI, 10 * GUI, GUI, (H - 20) * GUI);
			r(9, 9, W - 9, 10, 'rgba(80,0,255,0.31)'); r(9, H - 10, W - 9, H - 9, 'rgba(40,0,127,0.31)');
		}
		lines.forEach((spans, i) => { line(x, measure, spans, 12, 12 + tops[i], true); line(x, measure, spans, 12, 12 + tops[i], false); });
	};
	redraw();
	return { el, redraw };
}

/** The view at the top of the editor: the slot with the item, its name, and its tooltip when the mouse is over it. */
export function preview(l: Look, textures: Record<string, TextureData>, installed: boolean, version: string, font: 'editor' | 'minecraft' = 'editor'): HTMLElement {
	const pic = canvas(SIZE, SIZE);
	pic.className = 'look-picture';
	pic.setAttribute('role', 'img');
	const plain = (s: Span[]) => s.map((x) => x.text).join('');
	pic.setAttribute('aria-label', l.hidden ? plain(l.name) : [plain(l.name), ...l.lines.map(plain)].join('\n'));
	void show(pic, l, textures);
	// The white of the slot under the mouse, as in the inventory.
	const highlight = h('div', { class: 'look-highlight', hidden: true });
	const holder = h('div', { class: 'look-frame' }, pic, highlight);
	const section = h('section', { class: 'look', 'aria-label': tr('component.howTheItemLooksIn') }, holder, h('div', { class: 'look-name' }, text(l.name)));
	let tip: Awaited<ReturnType<typeof tooltip>> | undefined;
	let timer = 0;
	// A tooltip that the game hides does not show at all.
	if (!l.hidden) void tooltip(l, textures, font === 'minecraft').then((t) => {
		tip = t;
		t.el.hidden = true;
		section.append(t.el);
	});
	holder.addEventListener('mousemove', (e: MouseEvent) => {
		highlight.hidden = false;
		if (!tip) return;
		const el = tip.el;
		el.hidden = false;
		// Where the game puts it: the text 12 pixels right of and above the mouse, or left of it if there is no room.
		const w = el.width, h = el.height, pad = 12 * GUI;
		let left = e.clientX + pad - pad;
		if (left + w - 8 * GUI > window.innerWidth) left = Math.max(-pad + 4, e.clientX - 16 * GUI - (w - 2 * pad) - pad);
		let top = e.clientY - pad - pad;
		top = Math.min(Math.max(top, -pad + 4), window.innerHeight - h + pad - 4);
		el.style.left = `${left}px`;
		el.style.top = `${top}px`;
		if (!timer && l.lines.concat([l.name]).some((ln) => ln.some((x) => x.obfuscated))) timer = window.setInterval(() => tip?.redraw(), 50);
	});
	holder.addEventListener('mouseleave', () => {
		highlight.hidden = true;
		if (tip) tip.el.hidden = true;
		clearInterval(timer);
		timer = 0;
	});
	const notes: string[] = [];
	if (!installed) notes.push(tr('component.minecraftIsNotInstalledSo', version));
	if (l.approximate.length) notes.push(tr('component.drawnByTheGameIn', l.approximate.join(', ')));
	section.append(...notes.map((n) => h('div', { class: 'look-note' }, n)));
	return section;
}

/** The picture alone, for tests of how faces are laid. */
export const forTests = { corners, uvCorners };
export type { TexRef };
