// The `container` component as the window of its block in the game: a chest, a furnace, a hopper, …
import { short } from '../core/data.ts';
import { tr } from '../core/i18n.ts';
import type { Look } from '../core/look.ts';
import { get, isObj, items as listOf, num, toJson, toSnbt, type Obj, type Val } from '../core/value.ts';
import { itemFrom } from '../core/stack.ts';
import { h } from './dom.ts';
import { canvas, GUI, image, show, SIZE, tooltip } from './look.ts';
import type { TextureData, ToExtension } from './protocol.ts';

/** Where a window of the game has its slots, in pixels of its texture. */
interface Layout { tex?: string; height: number; cut: number; slots: [number, number][]; centered: boolean; big?: number[] }
const grid = (x: number, y: number, cols: number, rows: number): [number, number][] =>
	Array.from({ length: cols * rows }, (_, i) => [x + (i % cols) * 18, y + Math.floor(i / cols) * 18]);
const T = (n: string) => `assets/minecraft/textures/gui/container/${n}.png`;

export function layoutOf(itemId: string | undefined, used: number): Layout {
	const s = short(itemId ?? '');
	if (/shulker_box$/.test(s)) return { tex: T('shulker_box'), height: 166, cut: 71, slots: grid(8, 18, 9, 3), centered: false };
	if (/^(chest|trapped_chest|barrel)$|copper_chest$/.test(s)) return { tex: T('generic_54'), height: 222, cut: 71, slots: grid(8, 18, 9, 3), centered: false };
	if (/^(dispenser|dropper)$/.test(s)) return { tex: T('dispenser'), height: 166, cut: 77, slots: grid(62, 17, 3, 3), centered: true };
	if (s === 'crafter') return { tex: T('crafter'), height: 166, cut: 77, slots: grid(26, 17, 3, 3), centered: true };
	if (s === 'hopper') return { tex: T('hopper'), height: 133, cut: 44, slots: grid(44, 20, 5, 1), centered: false };
	if (/^(furnace|smoker|blast_furnace)$/.test(s)) return { tex: T(s), height: 166, cut: 77, slots: [[56, 17], [56, 53], [116, 35]], centered: true, big: [2] };
	if (s === 'brewing_stand') return { tex: T('brewing_stand'), height: 166, cut: 77, slots: [[56, 51], [79, 58], [102, 51], [79, 17], [17, 17]], centered: true };
	if (s === 'chiseled_bookshelf') return { height: 0, cut: 0, slots: grid(62, 18, 3, 2), centered: true };
	if (s === 'decorated_pot') return { height: 0, cut: 0, slots: [[80, 18]], centered: true };
	// Anything else: as many rows of nine as the slots used need.
	return { height: 0, cut: 0, slots: grid(8, 18, 9, Math.max(3, Math.ceil(used / 9))), centered: false };
}

export interface ContainerHost {
	itemId?: string;
	/** Items are copied as SNBT, or as JSON in JSON files. */
	snbt: boolean;
	title: string;
	font: 'editor' | 'minecraft';
	post(m: ToExtension): void;
	/** The new list of the component, after a change made here. */
	set(list: Val[]): void;
	/** Sends what was changed at once, before a tab is opened for a slot. */
	flush(): void;
	/** Asks the extension how items look; the answer comes through `answer`. */
	looks(items: { itemId?: string; components: Obj }[], gui?: string): Promise<{ looks: (Look | null)[]; textures: Record<string, TextureData> }>;
}

let selected: number | undefined;

// ---- copying and pasting slots ---------------------------------------------------------------------

/** What each slot does with Ctrl+C and Ctrl+V, while it has the focus. */
const clipboard = new WeakMap<Element, { copy(): string | undefined; paste(text: string): boolean }>();
/** The last item copied here, for when the clipboard of the system cannot be read. */
let copied: string | undefined;
let pasted = false;
document.addEventListener('copy', (e) => {
	const c = document.activeElement && clipboard.get(document.activeElement);
	const text = c?.copy();
	if (!text) return;
	e.preventDefault();
	e.clipboardData?.setData('text/plain', text);
	copied = text;
});
document.addEventListener('paste', (e) => {
	const c = document.activeElement && clipboard.get(document.activeElement);
	if (!c) return;
	const text = e.clipboardData?.getData('text/plain') || copied;
	if (!text) return;
	e.preventDefault();
	pasted = true;
	c.paste(text);
});

/** The window of the block with the items of the component in their slots. */
export function containerView(value: Val | undefined, host: ContainerHost): HTMLElement {
	const list = listOf(value) ?? [];
	const entries = list.map((e) => ({ slot: num(get(e, ['slot'])) ?? -1, item: isObj(e) && isObj(e.item) ? e.item : undefined, raw: e }));
	const used = Math.max(0, ...entries.map((e) => e.slot + 1));
	const L = layoutOf(host.itemId, used);
	const width = 176, height = L.tex ? L.cut + 7 : 18 + Math.ceil(L.slots.length ? (Math.max(...L.slots.map((s) => s[1])) - 18) / 18 + 1 : 1) * 18 + 8;
	const box = h('div', { class: 'mc-window' });
	box.style.width = `${width * GUI}px`;
	box.style.height = `${height * GUI}px`;
	const back = canvas(width * GUI, height * GUI);
	back.className = 'mc-window-back';
	box.append(back);
	const title = h('span', { class: 'mc-window-title' }, host.title);
	title.style.top = `${6 * GUI}px`;
	box.append(title);
	if (L.centered) { title.style.left = '0'; title.style.right = '0'; title.style.textAlign = 'center'; } else title.style.left = `${8 * GUI}px`;

	const items = L.slots.map((_, i) => entries.find((e) => e.slot === i));
	const extra = entries.filter((e) => e.slot < 0 || e.slot >= L.slots.length);
	const slots: HTMLElement[] = [];
	L.slots.forEach(([x, y], i) => {
		const big = L.big?.includes(i);
		const el = h('div', { class: `mc-slot${big ? ' big' : ''}${selected === i ? ' selected' : ''}`, tabindex: '0', role: 'button', 'aria-label': tr('component.slotLabel', i), title: '', draggable: items[i] ? 'true' : 'false' });
		el.style.left = `${(x - 1) * GUI}px`;
		el.style.top = `${(y - 1) * GUI}px`;
		el.dataset.slot = String(i);
		slots.push(el);
		box.append(el);
	});
	const section = h('div', { class: 'mc-container' }, box,
		h('p', { class: 'hint' }, tr('component.doubleClickASlotTo')),
		...(extra.length ? [h('p', { class: 'hint warn' }, tr('component.slotsThisBlockDoesNot', extra.map((e) => e.slot).join(', ')))] : []));

	// The background: the window of the game, cut above its inventory, or slots of its look.
	const x = back.getContext('2d')!;
	x.imageSmoothingEnabled = false;
	const plainBack = () => {
		x.fillStyle = '#c6c6c6'; x.fillRect(0, 0, back.width, back.height);
		x.fillStyle = '#fff'; x.fillRect(0, 0, back.width, 2 * GUI); x.fillRect(0, 0, 2 * GUI, back.height);
		x.fillStyle = '#555'; x.fillRect(0, back.height - 2 * GUI, back.width, 2 * GUI); x.fillRect(back.width - 2 * GUI, 0, 2 * GUI, back.height);
		for (const [sx, sy] of L.slots) {
			x.fillStyle = '#373737'; x.fillRect((sx - 1) * GUI, (sy - 1) * GUI, 18 * GUI, 18 * GUI);
			x.fillStyle = '#fff'; x.fillRect(sx * GUI, sy * GUI, 17 * GUI, 17 * GUI);
			x.fillStyle = '#8b8b8b'; x.fillRect(sx * GUI, sy * GUI, 16 * GUI, 16 * GUI);
		}
	};

	const send = (next: Val[]) => { host.set(next); };
	const remove = (slot: number) => send(list.filter((e) => num(get(e, ['slot'])) !== slot));
	const move = (from: number, to: number) => {
		if (from === to) return;
		send(list.map((e) => {
			const s = num(get(e, ['slot']));
			if (!isObj(e)) return e;
			if (s === from) return { ...e, slot: to };
			if (s === to) return { ...e, slot: from };
			return e;
		}));
	};

	void host.looks(items.map((e) => (e?.item ? { itemId: typeof e.item.id === 'string' ? e.item.id : undefined, components: isObj(e.item.components) ? e.item.components : {} } : { components: {} })), L.tex).then(async ({ looks, textures }) => {
		const img = L.tex ? await image(textures[L.tex]) : undefined;
		if (img) {
			// Textures of 256 pixels, or more in resource packs.
			const k = img.width / 256;
			x.drawImage(img, 0, 0, width * k, L.cut * k, 0, 0, width * GUI, L.cut * GUI);
			x.drawImage(img, 0, (L.height - 7) * k, width * k, 7 * k, 0, L.cut * GUI, width * GUI, 7 * GUI);
		} else plainBack();
		looks.forEach((l, i) => {
			const el = slots[i];
			const e = items[i];
			if (!l || !e) return;
			const pic = canvas(SIZE, SIZE);
			pic.className = 'mc-slot-item';
			el.append(pic);
			void show(pic, l, textures);
			const count = num(e.item?.count) ?? 1;
			if (count !== 1) el.append(h('span', { class: 'mc-count' }, String(count)));
			el.setAttribute('aria-label', tr('component.slotLabel', i) + ': ' + l.name.map((s) => s.text).join('') + (count !== 1 ? ` x${count}` : ''));
			if (!l.hidden) void tooltip(l, textures, host.font === 'minecraft').then((t) => {
				t.el.hidden = true;
				section.append(t.el);
				el.addEventListener('mousemove', (ev: MouseEvent) => {
					t.el.hidden = false;
					const pad = 12 * GUI, w = t.el.width;
					let left = ev.clientX;
					if (left + w - 8 * GUI > window.innerWidth) left = Math.max(-pad + 4, ev.clientX - 16 * GUI - (w - 2 * pad) - pad);
					t.el.style.left = `${left}px`;
					t.el.style.top = `${Math.min(Math.max(ev.clientY - 2 * pad, -pad + 4), window.innerHeight - t.el.height + pad - 4)}px`;
				});
				el.addEventListener('mouseleave', () => { t.el.hidden = true; });
			});
		});
	});

	slots.forEach((el, i) => {
		el.append(h('div', { class: 'mc-slot-light' }));
		clipboard.set(el, {
			copy: () => (items[i]?.item ? (host.snbt ? toSnbt(items[i]!.item) : toJson(items[i]!.item, '')) : undefined),
			paste: (text) => {
				const item = itemFrom(text);
				if (!item) return false;
				const rest = list.filter((e) => num(get(e, ['slot'])) !== i);
				send([...rest, { slot: i, item }]);
				return true;
			},
		});
		el.addEventListener('click', () => { selected = i; slots.forEach((s, j) => s.classList.toggle('selected', j === i)); el.focus(); });
		el.addEventListener('dblclick', () => {
			if (!items[i]) {
				// An empty slot gets an item to start from.
				send([...list, { slot: i, item: { id: 'minecraft:stone', count: 1 } }]);
			}
			host.flush();
			host.post({ type: 'openSlot', slot: i });
		});
		el.addEventListener('keydown', (ev: KeyboardEvent) => {
			if ((ev.key === 'Delete' || ev.key === 'Backspace') && items[i]) { ev.preventDefault(); remove(i); }
			const mod = (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey;
			// Kept here as well, in case the clipboard of the system is not given to the page.
			if (mod && ev.code === 'KeyC') copied = clipboard.get(el)?.copy() ?? copied;
			if (mod && ev.code === 'KeyV') {
				pasted = false;
				setTimeout(() => { if (!pasted && copied) clipboard.get(el)?.paste(copied); }, 60);
			}
			if (ev.key === 'Enter') el.dispatchEvent(new MouseEvent('dblclick'));
		});
		el.addEventListener('dragstart', (ev: DragEvent) => { ev.dataTransfer?.setData('text/x-slot', String(i)); });
		el.addEventListener('dragover', (ev: DragEvent) => { if (ev.dataTransfer?.types.includes('text/x-slot')) ev.preventDefault(); });
		el.addEventListener('drop', (ev: DragEvent) => {
			const from = Number(ev.dataTransfer?.getData('text/x-slot'));
			if (Number.isInteger(from)) { ev.preventDefault(); move(from, i); }
		});
	});
	return section;
}
