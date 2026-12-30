// The lines of the tooltip of an item, as the game shows them when the mouse is over it (without F3+H).
import { full, short } from './data.ts';
import { isObj } from './value.ts';
import type { Span } from './look.ts';

type Lang = Record<string, string>;
type C = Record<string, any>;
type Spans = (v: any, lang: Lang, base?: Omit<Span, 'text'>) => Span[];

export const COLORS: Record<string, string> = {
	black: '#000000', dark_blue: '#0000AA', dark_green: '#00AA00', dark_aqua: '#00AAAA', dark_red: '#AA0000', dark_purple: '#AA00AA', gold: '#FFAA00', gray: '#AAAAAA',
	dark_gray: '#555555', blue: '#5555FF', green: '#55FF55', aqua: '#55FFFF', red: '#FF5555', light_purple: '#FF55FF', yellow: '#FFFF55', white: '#FFFFFF',
};
const TRIM_COLORS: Record<string, string> = {
	quartz: '#E3D4C4', iron: '#ECECEC', netherite: '#625859', redstone: '#971607', copper: '#B4684D', gold: '#DEB12D', emerald: '#11A036',
	diamond: '#6EECD2', lapis: '#416E97', amethyst: '#9A5CC6', resin: '#FC7812',
};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const HARMFUL = new Set(['slowness', 'mining_fatigue', 'instant_damage', 'nausea', 'blindness', 'hunger', 'weakness', 'poison', 'wither', 'levitation', 'unluck', 'darkness', 'infested', 'oozing', 'weaving', 'wind_charged', 'bad_omen', 'raid_omen', 'trial_omen']);
/** The effects of the potions of the game: effect, ticks (0 for instant), amplifier. */
const POTIONS: Record<string, [string, number, number][]> = {
	night_vision: [['night_vision', 3600, 0]], long_night_vision: [['night_vision', 9600, 0]], invisibility: [['invisibility', 3600, 0]], long_invisibility: [['invisibility', 9600, 0]],
	leaping: [['jump_boost', 3600, 0]], long_leaping: [['jump_boost', 9600, 0]], strong_leaping: [['jump_boost', 1800, 1]],
	fire_resistance: [['fire_resistance', 3600, 0]], long_fire_resistance: [['fire_resistance', 9600, 0]],
	swiftness: [['speed', 3600, 0]], long_swiftness: [['speed', 9600, 0]], strong_swiftness: [['speed', 1800, 1]],
	slowness: [['slowness', 1800, 0]], long_slowness: [['slowness', 4800, 0]], strong_slowness: [['slowness', 400, 3]],
	turtle_master: [['slowness', 400, 3], ['resistance', 400, 2]], long_turtle_master: [['slowness', 800, 3], ['resistance', 800, 2]], strong_turtle_master: [['slowness', 400, 5], ['resistance', 400, 3]],
	water_breathing: [['water_breathing', 3600, 0]], long_water_breathing: [['water_breathing', 9600, 0]],
	healing: [['instant_health', 0, 0]], strong_healing: [['instant_health', 0, 1]], harming: [['instant_damage', 0, 0]], strong_harming: [['instant_damage', 0, 1]],
	poison: [['poison', 900, 0]], long_poison: [['poison', 1800, 0]], strong_poison: [['poison', 432, 1]],
	regeneration: [['regeneration', 900, 0]], long_regeneration: [['regeneration', 1800, 0]], strong_regeneration: [['regeneration', 450, 1]],
	strength: [['strength', 3600, 0]], long_strength: [['strength', 9600, 0]], strong_strength: [['strength', 1800, 1]],
	weakness: [['weakness', 1800, 0]], long_weakness: [['weakness', 4800, 0]], luck: [['luck', 6000, 0]],
	slow_falling: [['slow_falling', 1800, 0]], long_slow_falling: [['slow_falling', 4800, 0]],
	wind_charged: [['wind_charged', 3600, 0]], weaving: [['weaving', 3600, 0]], oozing: [['oozing', 3600, 0]], infested: [['infested', 3600, 0]],
};
/** What the player has before items: the tooltip adds these to the attack modifiers of weapons. */
const BASE: Record<string, number> = { attack_damage: 1, attack_speed: 4 };
const SLOT_KEYS: Record<string, string> = {
	mainhand: 'mainhand', offhand: 'offhand', hand: 'hand', head: 'head', chest: 'chest', legs: 'legs', feet: 'feet', body: 'body', armor: 'armor', any: 'any', saddle: 'saddle',
};
const SLOT_NAMES: Record<string, string> = {
	mainhand: 'When in Main Hand:', offhand: 'When in Off Hand:', hand: 'When in Hand:', head: 'When on Head:', chest: 'When on Body:', legs: 'When on Legs:',
	feet: 'When on Feet:', body: 'When Equipped:', armor: 'When Equipped:', any: 'When Equipped:', saddle: 'When Saddled:',
};

/** `%s`, `%1$s` and `%%` of a translation, filled with plain strings. */
function fill(lang: Lang, key: string, fallback: string, ...args: string[]): string {
	const pattern = lang[key] ?? fallback;
	let i = 0;
	return pattern.replace(/%(?:(\d+)\$)?[sd]|%%/g, (m, n) => (m === '%%' ? '%' : args[n ? Number(n) - 1 : i++] ?? ''));
}
const plain = (spans: Span[]) => spans.map((s) => s.text).join('');
const gray = (text: string): Span[] => [{ text, color: COLORS.gray }];
const number = (n: number) => (Math.round(n * 100) / 100).toString();
const ticks = (t: number) => { const s = Math.floor(t / 20); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function itemName(id: string, lang: Lang): string {
	const f = full(id);
	return lang[`item.${f.replace(':', '.')}`] ?? lang[`block.${f.replace(':', '.')}`] ?? short(f);
}
const roman = (n: number, lang: Lang) => lang[`enchantment.level.${n}`] ?? ROMAN[n] ?? String(n);

function enchantments(list: any, lang: Lang): Span[][] {
	const levels = isObj(list?.levels) ? list.levels : isObj(list) ? list : {};
	return Object.entries(levels as Record<string, any>).map(([e, level]) => {
		const n = Number(level);
		const curse = /curse/.test(e);
		// Enchantments with one level only are named without it.
		const single = /(binding_curse|vanishing_curse|mending|infinity|silk_touch|flame|multishot|channeling|aqua_affinity)$/.test(e);
		const text = (lang[`enchantment.${full(e).replace(':', '.')}`] ?? short(e)) + (single && n === 1 ? '' : ` ${roman(n, lang)}`);
		return [{ text, color: curse ? COLORS.red : COLORS.gray }];
	});
}

function effects(c: C, item: string, lang: Lang): Span[][] {
	const p = c.potion_contents;
	const contents = typeof p === 'string' ? { potion: p } : p ?? {};
	const list: [string, number, number][] = [];
	if (typeof contents.potion === 'string') list.push(...(POTIONS[short(contents.potion)] ?? []));
	for (const e of Array.isArray(contents.custom_effects) ? contents.custom_effects : []) if (typeof e?.id === 'string') list.push([short(e.id), Number(e.duration ?? 1), Number(e.amplifier ?? 0)]);
	if (!list.length) return [gray(lang['effect.none'] ?? 'No Effects')];
	// Lingering potions and tipped arrows last a quarter and an eighth as long.
	const factor = short(item) === 'lingering_potion' ? 0.25 : short(item) === 'tipped_arrow' ? 0.125 : 1;
	return list.map(([id, duration, amp]) => {
		let text = lang[`effect.minecraft.${id}`] ?? id;
		if (amp > 0) text = fill(lang, 'potion.withAmplifier', '%s %s', text, lang[`potion.potency.${amp}`] ?? ROMAN[amp + 1] ?? String(amp + 1));
		if (duration > 20 || (duration > 0 && duration !== 1)) text = fill(lang, 'potion.withDuration', '%s (%s)', text, duration === -1 ? '∞' : ticks(duration * factor));
		return [{ text, color: HARMFUL.has(id) ? COLORS.red : COLORS.blue }];
	});
}

/** The modifiers of attributes, by slot, as the game lists them; those of weapons count what the player has. */
function attributes(c: C, lang: Lang): Span[][] {
	const a = c.attribute_modifiers;
	const list: any[] = Array.isArray(a) ? a : Array.isArray(a?.modifiers) ? a.modifiers : [];
	if (!list.length) return [];
	const order = ['any', 'mainhand', 'offhand', 'hand', 'feet', 'legs', 'chest', 'head', 'armor', 'body', 'saddle'];
	const out: Span[][] = [];
	for (const slot of order) {
		const here = list.filter((m) => short(String(m?.slot ?? 'any')) === slot && m?.display?.type !== 'minecraft:hidden' && m?.display?.type !== 'hidden');
		if (!here.length) continue;
		out.push([{ text: '' }]);
		out.push(gray(lang[`item.modifiers.${SLOT_KEYS[slot]}`] ?? SLOT_NAMES[slot]));
		for (const m of here) {
			// A modifier may be shown as a text of its own.
			if (m?.display && /override$/.test(String(m.display.type)) && m.display.value !== undefined) { out.push(spansOf(m.display.value, lang)); continue; }
			const attr = short(String(m.type ?? m.attribute ?? '')).replace(/^generic\.|^player\./, '');
			const name = lang[`attribute.name.${attr}`] ?? lang[`attribute.name.generic.${attr}`] ?? lang[`attribute.name.player.${attr}`] ?? attr;
			let amount = Number(m.amount ?? 0);
			const op = short(String(m.operation ?? 'add_value'));
			const percent = op !== 'add_value' && op !== 'addition';
			const base = /base_attack_(damage|speed)$/.test(String(m.id ?? m.name ?? '')) && BASE[attr] !== undefined;
			if (base) {
				amount += BASE[attr];
				out.push([{ text: ' ' + fill(lang, `attribute.modifier.equals.${percent ? 1 : 0}`, percent ? '%s%% %s' : '%s %s', number(percent ? amount * 100 : amount), name), color: COLORS.dark_green }]);
			} else if (amount > 0) out.push([{ text: fill(lang, `attribute.modifier.plus.${percent ? 1 : 0}`, percent ? '+%s%% %s' : '+%s %s', number(percent ? amount * 100 : amount), name), color: COLORS.blue }]);
			else if (amount < 0) out.push([{ text: fill(lang, `attribute.modifier.take.${percent ? 1 : 0}`, percent ? '-%s%% %s' : '-%s %s', number(percent ? -amount * 100 : -amount), name), color: COLORS.red }]);
		}
	}
	return out;
}
let spansOf: Spans = () => [];

function blocks(predicates: any, lang: Lang): Span[][] {
	const list = Array.isArray(predicates) ? predicates : Array.isArray(predicates?.predicates) ? predicates.predicates : predicates ? [predicates] : [];
	const out: Span[][] = [];
	for (const p of list) {
		const b = p?.blocks;
		for (const id of Array.isArray(b) ? b : typeof b === 'string' ? [b] : []) out.push([{ text: id.startsWith('#') ? id : itemName(id, lang), color: COLORS.dark_gray }]);
		if (!b) out.push([{ text: lang['item.canUse.unknown'] ?? 'Unknown', color: COLORS.dark_gray }]);
	}
	return out;
}

/** The lines under the name, in the order of the game. */
export function tooltipLines(c: C, item: string, lang: Lang, toSpans: Spans): Span[][] {
	spansOf = toSpans;
	const display = c.tooltip_display ?? {};
	const hidden = new Set((Array.isArray(display.hidden_components) ? display.hidden_components : []).map((x: string) => short(String(x))));
	// Before 1.21.5: show_in_tooltip in the component, and hide_additional_tooltip for those drawn by the item.
	const additional = ['banner_patterns', 'potion_contents', 'written_book_content', 'fireworks', 'firework_explosion', 'charged_projectiles', 'container', 'pot_decorations', 'instrument', 'jukebox_playable', 'bees', 'container_loot', 'map_id'];
	const shows = (k: string) => c[k] !== undefined && !hidden.has(k) && c[k]?.show_in_tooltip !== false && !(c.hide_additional_tooltip !== undefined && additional.includes(k));
	const out: Span[][] = [];
	const s = short(item);

	if (shows('instrument')) {
		const i = c.instrument;
		const text = typeof i === 'string' ? lang[`instrument.${full(i).replace(':', '.')}`] : i?.description !== undefined ? plain(toSpans(i.description, lang)) : undefined;
		if (text) out.push(gray(text));
	}
	if (shows('bees') && Array.isArray(c.bees)) out.push(gray(`${lang['container.beehive.bees'] ? fill(lang, 'container.beehive.bees', 'Bees: %s / %s', String(c.bees.length), '3') : `Bees: ${c.bees.length} / 3`}`));
	if (shows('container') && Array.isArray(c.container)) {
		const stacks = c.container.map((x: any) => x?.item ?? x).filter((x: any) => x?.id && short(String(x.id)) !== 'air');
		for (const st of stacks.slice(0, 5)) out.push([{ text: fill(lang, 'container.shulkerBox.itemCount', '%s x%s', st.components?.['minecraft:custom_name'] !== undefined ? plain(toSpans(st.components['minecraft:custom_name'], lang)) : itemName(st.id, lang), String(st.count ?? 1)), color: COLORS.white }]);
		if (stacks.length > 5) out.push([{ text: fill(lang, 'container.shulkerBox.more', 'and %s more...', String(stacks.length - 5)), color: COLORS.white, italic: true }]);
	}
	if (shows('banner_patterns') && Array.isArray(c.banner_patterns)) {
		for (const p of c.banner_patterns) {
			const pattern = typeof p?.pattern === 'string' ? full(p.pattern) : typeof p?.pattern?.translation_key === 'string' ? p.pattern.translation_key : undefined;
			const color = short(String(p?.color ?? 'white'));
			const key = pattern?.includes(':') ? `block.minecraft.banner.${short(pattern).replace(':', '.')}.${color}` : `${pattern}.${color}`;
			if (pattern) out.push(gray(lang[key] ?? `${color} ${short(pattern)}`));
		}
	}
	if (shows('pot_decorations') && Array.isArray(c.pot_decorations)) {
		out.push([{ text: '' }]);
		for (const d of c.pot_decorations) out.push(gray(itemName(String(d), lang)));
	}
	if (shows('written_book_content') && c.written_book_content) {
		const b = c.written_book_content;
		if (b.author) out.push(gray(fill(lang, 'book.byAuthor', 'by %1$s', String(b.author))));
		out.push(gray(lang[`book.generation.${Number(b.generation ?? 0)}`] ?? ['Original', 'Copy of original', 'Copy of a copy', 'Tattered'][Number(b.generation ?? 0)] ?? ''));
	}
	if (shows('charged_projectiles') && Array.isArray(c.charged_projectiles) && c.charged_projectiles.length) {
		const first = c.charged_projectiles[0];
		out.push([...gray(fill(lang, 'item.minecraft.crossbow.projectile', 'Projectile:') + ' '), { text: `[${itemName(String(first?.id ?? first), lang)}]`, color: COLORS.white }]);
	}
	if (shows('fireworks') && c.fireworks) {
		if (c.fireworks.flight_duration !== undefined) out.push(gray(`${lang['item.minecraft.firework_rocket.flight'] ?? 'Flight Duration:'} ${Number(c.fireworks.flight_duration)}`));
		for (const e of Array.isArray(c.fireworks.explosions) ? c.fireworks.explosions : []) out.push(...explosion(e, lang, '  '));
	}
	if (shows('firework_explosion') && c.firework_explosion) out.push(...explosion(c.firework_explosion, lang, ''));
	if (shows('potion_contents') && /potion$|tipped_arrow$/.test(s)) out.push(...effects(c, item, lang));
	if (shows('jukebox_playable') && c.jukebox_playable) {
		const song = typeof c.jukebox_playable === 'string' ? c.jukebox_playable : c.jukebox_playable.song;
		if (typeof song === 'string') out.push(gray(lang[`jukebox_song.${full(song).replace(':', '.')}`] ?? short(song)));
	}
	if (shows('trim') && c.trim) {
		const mat = short(String(c.trim.material ?? '')), pat = short(String(c.trim.pattern ?? ''));
		const color = TRIM_COLORS[mat] ?? COLORS.gray;
		out.push(gray(lang['item.minecraft.smithing_template.upgrade'] ?? 'Upgrade:'));
		out.push([{ text: ' ' + (lang[`trim_pattern.minecraft.${pat}`] ?? pat), color }]);
		out.push([{ text: ' ' + (lang[`trim_material.minecraft.${mat}`] ?? mat), color }]);
	}
	if (shows('stored_enchantments')) out.push(...enchantments(c.stored_enchantments, lang));
	if (shows('enchantments')) out.push(...enchantments(c.enchantments, lang));
	if (shows('dyed_color')) out.push([{ text: lang['item.dyed'] ?? 'Dyed', color: COLORS.gray, italic: true }]);
	if (shows('lore') && Array.isArray(c.lore)) for (const l of c.lore) out.push(toSpans(l, lang, { color: COLORS.dark_purple, italic: true }));
	if (shows('attribute_modifiers')) out.push(...attributes(c, lang));
	if (shows('unbreakable')) out.push([{ text: lang['item.unbreakable'] ?? 'Unbreakable', color: COLORS.blue }]);
	if (shows('can_break')) { const l = blocks(c.can_break, lang); if (l.length) out.push([{ text: '' }], gray(lang['item.canBreak'] ?? 'Can break:'), ...l); }
	if (shows('can_place_on')) { const l = blocks(c.can_place_on, lang); if (l.length) out.push([{ text: '' }], gray(lang['item.canPlace'] ?? 'Can be placed on:'), ...l); }
	return out;
}

function explosion(e: any, lang: Lang, indent: string): Span[][] {
	const shape = short(String(e?.shape ?? 'small_ball'));
	const out: Span[][] = [gray(indent + (lang[`item.minecraft.firework_star.shape.${shape}`] ?? shape))];
	const colors = (list: any, key: string) => {
		const names = (Array.isArray(list) ? list : []).map((n: number) => lang[`item.minecraft.firework_star.custom_color`] && !COLORS_BY_RGB[n] ? lang['item.minecraft.firework_star.custom_color'] : lang[`item.minecraft.firework_star.${COLORS_BY_RGB[n] ?? 'custom_color'}`] ?? COLORS_BY_RGB[n] ?? 'Custom');
		return names.length ? [gray(indent + (key ? `${lang[key] ?? 'Fade to'} ` : '') + names.join(', '))] : [];
	};
	out.push(...colors(e?.colors, ''), ...colors(e?.fade_colors, 'item.minecraft.firework_star.fade_to'));
	if (e?.has_trail) out.push(gray(indent + (lang['item.minecraft.firework_star.trail'] ?? 'Trail')));
	if (e?.has_twinkle) out.push(gray(indent + (lang['item.minecraft.firework_star.flicker'] ?? 'Twinkle')));
	return out;
}
/** The colours of firework stars, by the colour each dye gives them. */
const COLORS_BY_RGB: Record<number, string> = {
	15790320: 'white', 15435844: 'orange', 12801229: 'magenta', 6719955: 'light_blue', 14602026: 'yellow', 4312372: 'lime', 14188952: 'pink', 4408131: 'gray',
	11250603: 'light_gray', 2651799: 'cyan', 8073150: 'purple', 2437522: 'blue', 5320730: 'brown', 3887386: 'green', 11743532: 'red', 1973019: 'black',
};
