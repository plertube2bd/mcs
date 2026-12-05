// Rules between components that the schema cannot express: what a component needs to have an effect,
// what it conflicts with and which items it is meant for.
import { tr } from './i18n.ts';
import { COMPONENT, TRANSIENT, closest, type Engine, type Fix, type FixOp, type Issue } from './engine.ts';
import { full, short } from './data.ts';
import { initialValue } from './presets.ts';
import { clone, get, isObj, items, num, set, type Obj, type Path, type Val } from './value.ts';

export interface Context {
	/** Values keyed by the id as written; removed components start with `!` */
	components: Obj;
	itemId?: string;
	count?: number;
	/** Exact predicate (`components` of an item predicate): no removals, no dependencies */
	predicate?: boolean;
}

interface Requirement {
	needs: string[];
	/** any of them is enough */
	any?: boolean;
	since?: string;
	until?: string;
	level: 'warning' | 'info';
	why: string;
	/** add automatically when the component is added in the editor */
	auto?: boolean;
	/** items for which the requirement does not apply */
	unless?: RegExp;
	/** components of the item that make the requirement irrelevant */
	unlessHas?: string[];
}

export const REQUIREMENTS: Record<string, Requirement[]> = {
	max_damage: [{ needs: ['damage'], level: 'warning', auto: true, why: 'An item only loses durability if it has both max_damage and damage' }],
	damage: [{ needs: ['max_damage'], level: 'warning', auto: true, why: 'damage has no effect without max_damage' }],
	food: [{ needs: ['consumable'], since: '1.21.2', level: 'warning', auto: true, why: 'Since 1.21.2 an item also needs consumable to be eaten' }],
	potion_duration_scale: [{ needs: ['potion_contents'], level: 'warning', auto: true, why: 'It scales the duration of the effects in potion_contents' }],
	potion_contents: [{ needs: ['consumable'], since: '1.21.2', level: 'info', why: 'It needs consumable to be drunk for its effects', unless: /^(splash_potion|lingering_potion|tipped_arrow)$/ }],
	ominous_bottle_amplifier: [{ needs: ['consumable'], since: '1.21.2', level: 'info', auto: true, why: 'It needs consumable to be drunk for its effects' }],
	suspicious_stew_effects: [{ needs: ['consumable'], since: '1.21.2', level: 'info', auto: true, why: 'It needs consumable to be eaten for its effects' }],
	repairable: [{ needs: ['max_damage'], level: 'warning', auto: true, why: 'Only items with durability can be repaired' }],
	unbreakable: [{ needs: ['max_damage'], level: 'info', why: 'It has no effect on items without durability' }],
	glider: [{ needs: ['equippable'], level: 'warning', auto: true, why: 'Gliding requires the item to be worn' }],
	enchantable: [{ needs: ['enchantments'], level: 'warning', why: 'Items whose enchantments component was removed cannot be enchanted' }],
	trim: [{ needs: ['equippable'], since: '1.21.2', level: 'info', why: 'Armor trims are shown on equippable items' }],
	use_remainder: [{ needs: ['consumable'], level: 'info', why: 'Only consumed items leave something behind', unlessHas: ['use_remainder'] }],
	use_effects: [{ needs: ['consumable', 'blocks_attacks', 'kinetic_weapon'], any: true, level: 'info', why: 'It only affects items that can be used (held right click)', unless: /^(bow|crossbow|trident|spyglass|brush|goat_horn|shield|bundle|.*_bundle)$/ }],
	map_decorations: [{ needs: ['map_id'], level: 'info', why: 'It needs a map to be shown on (map_id)' }],
};

/** Components whose behaviour is hard coded to certain items. */
export const ITEM_AFFINITY: Record<string, RegExp> = {
	charged_projectiles: /^crossbow$/,
	bundle_contents: /bundle$/,
	map_id: /^filled_map$/, map_color: /^filled_map$/, map_decorations: /^filled_map$/,
	written_book_content: /^written_book$/,
	writable_book_content: /^writable_book$/,
	fireworks: /^firework_rocket$/,
	firework_explosion: /^firework_star$/,
	lodestone_tracker: /^compass$/,
	bees: /^(beehive|bee_nest)$/,
	bucket_entity_data: /_bucket$/,
	debug_stick_state: /^debug_stick$/,
	recipes: /^knowledge_book$/,
	base_color: /^shield$/,
	banner_patterns: /(_banner|^shield)$/,
	pot_decorations: /^decorated_pot$/,
	stored_enchantments: /^enchanted_book$/,
	instrument: /^goat_horn$/,
	note_block_sound: /^player_head$/,
	profile: /^player_head$/,
	container: /(chest|shulker_box|barrel|hopper|dispenser|dropper|furnace|smoker|campfire|crafter|decorated_pot|bookshelf|brewing_stand|shelf)$/,
	container_loot: /(chest|shulker_box|barrel|hopper|dispenser|dropper|crafter|decorated_pot|suspicious_sand|suspicious_gravel)$/,
	lock: /(chest|shulker_box|barrel|hopper|dispenser|dropper|furnace|smoker|crafter|brewing_stand|beacon)$/,
	'painting/variant': /^painting$/,
	intangible_projectile: /^(arrow|spectral_arrow|tipped_arrow|trident|firework_rocket)$/,
};
const BLOCK_ONLY = new Set(['block_state', 'block_entity_data']);

const RENAMED: Record<string, { to: string; value?: (v: Val) => Val }> = {
	fire_resistant: { to: 'damage_resistant', value: () => ({ types: '#minecraft:is_fire' }) },
	hide_tooltip: { to: 'tooltip_display', value: () => ({ hide_tooltip: true }) },
	hide_additional_tooltip: { to: 'tooltip_display' },
	swing_animation: { to: 'attack_animation', value: (v) => v },
};

/** Effective view of an item: explicit components on top of the item's defaults. */
export class Effective {
	readonly defaults?: Obj;
	private set = new Map<string, Val>();
	private removed = new Set<string>();
	constructor(readonly engine: Engine, readonly ctx: Context) {
		this.defaults = engine.data.defaults(ctx.itemId);
		for (const [k, v] of Object.entries(ctx.components)) {
			if (k.startsWith('!')) this.removed.add(short(k.slice(1)));
			else this.set.set(short(k), v);
		}
	}
	/** true / false, or undefined when the item (and so its defaults) is unknown */
	has(id: string): boolean | undefined {
		if (this.set.has(id)) return true;
		if (this.removed.has(id)) return false;
		return this.defaults ? id in this.defaults : undefined;
	}
	explicit(id: string) { return this.set.has(id); }
	get(id: string): Val | undefined {
		if (this.set.has(id)) return this.set.get(id);
		if (this.removed.has(id)) return undefined;
		return this.defaults?.[id];
	}
}

/** Key to use for a component that is added to the map: keeps the namespace style. */
export function keyFor(components: Obj, id: string): string {
	const existing = Object.keys(components).find((k) => short(k.replace(/^!/, '')) === id && !k.startsWith('!'));
	return existing ?? full(id);
}

function requirementActive(engine: Engine, r: Requirement) {
	return (!r.since || engine.data.atLeast(r.since)) && (!r.until || !engine.data.atLeast(r.until)) && r.needs.some((n) => engine.componentDispatch(n));
}
function unmet(e: Effective, id: string, r: Requirement): string[] {
	if (!requirementActive(e.engine, r)) return [];
	if (r.unless && e.ctx.itemId && r.unless.test(short(e.ctx.itemId))) return [];
	if (r.unlessHas?.some((h) => e.defaults && h in e.defaults)) return [];
	// `undefined`: the base item is unknown and may already provide it
	const missing = r.needs.filter((n) => !e.has(n));
	if (r.any) return missing.length === r.needs.length ? [r.needs[0]] : [];
	return missing;
}
/** Everything that has to change together with adding `id` (dependencies, conflict resolution). */
export function additionOps(engine: Engine, ctx: Context, id: string): { ops: FixOp[]; notes: string[] } {
	const components: Obj = { ...ctx.components };
	const ops: FixOp[] = [];
	const notes: string[] = [];
	const put = (cid: string, value: Val) => {
		for (const k of Object.keys(components)) if (k.startsWith('!') && short(k.slice(1)) === cid) { delete components[k]; ops.push({ path: [k] }); }
		const key = keyFor(components, cid);
		components[key] = value;
		ops.push({ path: [key], value });
	};
	const add = (cid: string, depth: number) => {
		const e = new Effective(engine, { ...ctx, components });
		// Start from the item's own value when it has one, so that editing it is incremental
		const def = e.defaults?.[cid];
		const usable = def !== undefined && def !== null && !(isObj(def) && !Object.keys(def).length && !['consumable'].includes(cid)) && !(Array.isArray(def) && !def.length);
		put(cid, usable && cid !== 'max_stack_size' ? clone(def) : initialValue(engine, cid, components, ctx.itemId));
		if (depth > 4) return;
		for (const r of REQUIREMENTS[cid] ?? []) {
			if (!r.auto) continue;
			for (const need of unmetOrUnknown(new Effective(engine, { ...ctx, components }), cid, r)) {
				notes.push(tr('{0} → {1} was added: {2}', cid, need, tr(r.why)));
				add(need, depth + 1);
			}
		}
		if (cid === 'max_damage') {
			const x = new Effective(engine, { ...ctx, components });
			const size = num(x.get('max_stack_size'));
			if (size !== undefined ? size > 1 : !x.explicit('max_stack_size') && ctx.itemId === undefined) {
				put('max_stack_size', 1);
				notes.push(tr('max_damage → max_stack_size was set to 1: items with durability cannot stack'));
			}
		}
	};
	if (!ctx.predicate) add(id, 0);
	else put(id, initialValue(engine, id, components, ctx.itemId));
	return { ops, notes };
}
function unmetOrUnknown(e: Effective, id: string, r: Requirement): string[] {
	if (!requirementActive(e.engine, r)) return [];
	if (e.defaults) return unmet(e, id, r);
	return r.needs.filter((n) => !e.explicit(n));
}

/** Validates a whole components map: schema + cross component rules. Paths are relative to the map. */
export function validateComponents(engine: Engine, ctx: Context, depth = 0): Issue[] {
	const out: Issue[] = [];
	const { components } = ctx;
	const e = new Effective(engine, ctx);
	const available = new Set(engine.data.components());
	const seen = new Map<string, string>();

	for (const key of Object.keys(components)) {
		const removal = key.startsWith('!');
		const id = short(removal ? key.slice(1) : key);
		const path = [key];
		const remove: Fix = { title: tr('Remove "{0}"', key), ops: [{ path }] };
		if (removal && ctx.predicate) { out.push({ path, severity: 'error', code: 'removal', onKey: true, message: tr('Components cannot be removed (!) in item predicates'), fixes: [remove] }); continue; }
		if (seen.has(id)) out.push({ path, severity: 'error', code: 'duplicate', onKey: true, message: tr('Component "{0}" is duplicated ("{1}")', id, seen.get(id)), fixes: [remove] });
		seen.set(id, key);
		if (key.includes('$(')) continue;

		if (TRANSIENT.has(id)) {
			out.push({ path, severity: 'error', code: 'transient', onKey: true, message: tr('"{0}" is internal to the game and cannot be used in data packs', id), fixes: [remove] });
			continue;
		}
		if (!available.has(id)) {
			const fixes: Fix[] = [];
			const v = engine.data.componentVersions(id);
			const ren = RENAMED[id];
			if (ren && available.has(ren.to) && !e.explicit(ren.to)) {
				const value = removal ? undefined : ren.value ? ren.value(components[key]) : undefined;
				if (value !== undefined) fixes.push({ title: tr('Convert to "{0}"', ren.to), preferred: true, ops: [{ path }, { path: [full(ren.to)], value }] });
			}
			if (!v) for (const c of closest(id, [...available])) fixes.push({ title: tr('Change to "{0}"', c), ops: [{ path }, { path: [(removal ? '!' : '') + (key.includes(':') ? full(c) : c)], value: components[key] }] });
			fixes.push(remove);
			const hint = ren && available.has(ren.to) ? tr(' → use "{0}"', ren.to) : '';
			out.push({
				path, severity: 'error', code: 'unavailable', onKey: true, fixes,
				message: v ? tr('"{0}" is not available in {1} ({2}){3}', id, engine.data.version, v.since === v.last ? v.since : `${v.since} ~ ${v.last}`, hint) : tr('Unknown component "{0}"', key),
			});
			continue;
		}
		if (removal) {
			const val = components[key];
			if (isObj(val) ? Object.keys(val).length : val !== null && depth === 0 && !isObj(val)) out.push({ path, severity: 'warning', code: 'removal', message: tr('The value of a removal (!) must be an empty object {}'), fixes: [{ title: tr('Change to {}'), ops: [{ path, value: {} }] }] });
			if (e.defaults && !(id in e.defaults)) out.push({ path, severity: 'info', code: 'removal', onKey: true, message: tr('{0} has no default "{1}" component to remove', short(ctx.itemId!), id), fixes: [remove] });
			continue;
		}
		const ref = engine.component(id, components, ctx.itemId)!;
		out.push(...engine.validate(ref, components[key], path));
		if (!ctx.predicate) out.push(...nested(engine, key, components[key], depth));
	}
	if (!ctx.predicate) out.push(...crossRules(engine, e));
	return out;
}

/** Applies preferred fixes until none is left. */
export function fixAll(engine: Engine, ctx: Context): Obj {
	let components = ctx.components;
	for (let i = 0; i < 50; i++) {
		const fix = validateComponents(engine, { ...ctx, components }).filter((x) => x.severity !== 'info').flatMap((x) => x.fixes ?? []).find((f) => f.preferred);
		if (!fix) break;
		components = fix.ops.reduce((c, op) => set(c, op.path, op.value) as Obj, components);
	}
	return components;
}

/** Cross component rules for item stacks stored inside of components (containers, remainders …). */
function nested(engine: Engine, key: string, value: Val, depth: number): Issue[] {
	if (depth > 4) return [];
	const out: Issue[] = [];
	const visit = (v: Val, path: Path) => {
		const list = items(v);
		if (list) return list.forEach((x, i) => visit(x, [...path, i]));
		if (!isObj(v)) return;
		const id = v.id;
		if (typeof id === 'string' && isObj(v.components) && engine.data.registry('item')?.has(short(id)))
			out.push(...validateComponents(engine, { components: v.components, itemId: id, count: num(v.count) }, depth + 1)
				.filter((i) => !SCHEMA_CODES.has(i.code))
				.map((i) => ({ ...i, path: [...path, 'components', ...i.path], fixes: i.fixes?.map((f) => ({ ...f, ops: f.ops.map((o) => ({ ...o, path: [...path, 'components', ...o.path] })) })) })));
		for (const k of Object.keys(v)) if (k !== 'components' || typeof id !== 'string') visit(v[k], [...path, k]);
	};
	if (short(key) !== 'custom_data') visit(value, [key]);
	return out;
}
/** Already reported by the outer schema validation */
const SCHEMA_CODES = new Set(['type', 'missing', 'range', 'integer', 'enum', 'length', 'id', 'registry', 'key', 'unknown', 'literal', 'deprecated', 'color', 'text', 'nbt', 'uuid', 'divisible']);

function crossRules(engine: Engine, e: Effective): Issue[] {
	const out: Issue[] = [];
	const { components, itemId } = e.ctx;
	const keyOf = (id: string) => Object.keys(components).find((k) => !k.startsWith('!') && short(k) === id)!;
	const item = itemId && e.defaults ? short(itemId) : undefined;
	const addFix = (id: string): Fix => {
		const a = additionOps(engine, e.ctx, id);
		const extra = a.ops.filter((o) => o.value !== undefined).map((o) => String(o.path[0])).filter((k) => short(k) !== id);
		return { title: tr('Add "{0}"{1}', id, extra.length ? ` (+ ${extra.map(short).join(', ')})` : ''), preferred: true, ops: a.ops };
	};
	const here = (id: string) => ({ path: [keyOf(id)] as Path, onKey: true });

	for (const [id, reqs] of Object.entries(REQUIREMENTS)) {
		if (!e.explicit(id) || !engine.componentDispatch(id)) continue;
		for (const r of reqs) {
			const m = unmet(e, id, r);
			if (m.length) out.push({ ...here(id), severity: e.defaults ? r.level : 'info', code: 'requires', message: tr('{0}"{1}" needs "{2}": {3}', e.defaults ? '' : tr('(unless the base item has it) '), id, r.any ? r.needs.filter((n) => engine.componentDispatch(n)).join(tr('" or "')) : m.join('", "'), tr(r.why)), fixes: m.map(addFix) });
		}
	}

	// Damageable items cannot stack
	const maxDamage = num(e.get('max_damage')), stack = num(e.get('max_stack_size'));
	if (maxDamage !== undefined && stack !== undefined && stack > 1 && (e.explicit('max_damage') || e.explicit('max_stack_size'))) {
		const k = e.explicit('max_damage') ? 'max_damage' : 'max_stack_size';
		const fixes: Fix[] = [{ title: tr('Set max_stack_size to 1'), preferred: true, ops: [{ path: [keyFor(components, 'max_stack_size')], value: 1 }] }];
		if (e.explicit('max_damage')) fixes.push({ title: tr('Remove max_damage'), ops: [{ path: [keyOf('max_damage')] }] });
		else fixes.push({ title: tr('Remove durability (max_damage)'), ops: [{ path: ['!minecraft:max_damage'], value: {} }] });
		out.push({ ...here(k), severity: 'error', code: 'conflict', message: tr('Items with durability (max_damage) cannot stack: max_stack_size is {0}{1}', stack, e.explicit('max_stack_size') ? '' : tr(' (default of the item)')), fixes });
	}
	const damage = num(e.get('damage'));
	if (e.explicit('damage') && maxDamage !== undefined && damage !== undefined && damage > maxDamage)
		out.push({ path: [keyOf('damage')], severity: 'warning', code: 'damage', message: tr('damage ({0}) is greater than max_damage ({1})', damage, maxDamage), fixes: [{ title: tr('Change to {0}', maxDamage), ops: [{ path: [keyOf('damage')], value: maxDamage }] }] });
	if (e.ctx.count !== undefined && stack !== undefined && e.ctx.count > stack && e.explicit('max_stack_size'))
		out.push({ path: [keyOf('max_stack_size')], severity: 'error', code: 'count', message: tr('The count ({0}) is greater than max_stack_size ({1})', e.ctx.count, stack) });

	// Stacks inside containers must respect their own maximum
	for (const id of ['container', 'bundle_contents', 'charged_projectiles']) {
		if (!e.explicit(id)) continue;
		const key = keyOf(id);
		const slots = new Set<number>();
		items(components[key])?.forEach((entry, i) => {
			const path: Path = id === 'container' ? [key, i, 'item'] : [key, i];
			const stackVal = get(components[key], path.slice(1));
			const iid = get(stackVal, ['id']), count = num(get(stackVal, ['count']));
			if (typeof iid === 'string' && count !== undefined) {
				const inner = get(stackVal, ['components']);
				const max = num(new Effective(engine, { components: isObj(inner) ? inner : {}, itemId: iid }).get('max_stack_size'));
				if (max !== undefined && count > max) out.push({ path: [...path, 'count'], severity: 'error', code: 'count', message: tr('At most {1} of {0} fit in a stack', short(iid), max), fixes: [{ title: tr('Change to {0}', max), ops: [{ path: [...path, 'count'], value: max }] }] });
			}
			const slot = num(get(entry, ['slot']));
			if (id === 'container' && slot !== undefined) {
				if (slots.has(slot)) out.push({ path: [key, i, 'slot'], severity: 'warning', code: 'slot', message: tr('Slot {0} is duplicated (it replaces the previous item)', slot) });
				slots.add(slot);
			}
		});
	}

	if (e.explicit('kinetic_weapon') && isObj(components[keyOf('kinetic_weapon')])) {
		const k = keyOf('kinetic_weapon');
		const v = components[k] as Obj;
		if (!['damage_conditions', 'knockback_conditions', 'dismount_conditions'].some((c) => c in v))
			out.push({ ...here('kinetic_weapon'), severity: 'warning', code: 'requires', message: tr('Without any condition (damage/knockback/dismount_conditions) it has no effect'), fixes: [{ title: tr('Add damage_conditions'), preferred: true, ops: [{ path: [k, 'damage_conditions'], value: { max_duration_ticks: 200 } }] }] });
	}
	if (e.explicit('profile')) {
		const k = keyOf('profile');
		const v = components[k];
		if (isObj(v) && !Object.keys(v).length) out.push({ ...here('profile'), severity: 'info', code: 'requires', message: tr('name, id or properties is needed to show a player'), fixes: [{ title: tr('Add name'), preferred: true, ops: [{ path: [k, 'name'], value: 'Steve' }] }] });
	}
	if (e.explicit('tool')) {
		const k = keyOf('tool');
		items(get(components[k], ['rules']))?.forEach((r, i) => {
			if (isObj(r) && !('speed' in r) && !('correct_for_drops' in r)) out.push({ path: [k, 'rules', i], severity: 'warning', code: 'requires', message: tr('The rule needs speed or correct_for_drops to have an effect'), fixes: [{ title: tr('Add speed'), preferred: true, ops: [{ path: [k, 'rules', i, 'speed'], value: 6 }] }] });
		});
	}

	// Replaced defaults
	const defMods = items(e.defaults?.attribute_modifiers) ?? items(get(e.defaults?.attribute_modifiers, ['modifiers']));
	if (e.explicit('attribute_modifiers') && defMods?.length) {
		const k = keyOf('attribute_modifiers');
		const cur = items(components[k]) ?? items(get(components[k], ['modifiers']));
		const ident = (m: Val) => JSON.stringify([get(m, ['type']), get(m, ['id']) ?? get(m, ['uuid'])]).replace(/minecraft:/g, '');
		const lost = cur ? defMods.filter((d) => !cur.some((c) => ident(c) === ident(d))) : [];
		if (cur && lost.length) {
			const path: Path = Array.isArray(components[k]) ? [k] : [k, 'modifiers'];
			out.push({ ...here('attribute_modifiers'), severity: 'info', code: 'replaces', message: tr('{1} default attributes of {0} are lost ({2})', item, lost.length, lost.map((l) => short(String(get(l, ['type'])))).join(', ')), fixes: [{ title: tr('Keep the default attributes'), ops: [{ path, value: [...clone(lost), ...cur] }] }] });
		}
	}

	// Hard coded item behaviour
	if (item) {
		for (const key of Object.keys(components)) {
			if (key.startsWith('!')) continue;
			const id = short(key);
			if (!suitsItem(engine, id, item)) out.push({ path: [key], onKey: true, severity: 'info', code: 'affinity', message: tr('"{0}" may have no effect on {1}', id, item) });
		}
	}
	return out;
}

/** Whether a component is expected to do something on an item. */
export function suitsItem(engine: Engine, id: string, item: string): boolean {
	item = short(item);
	const def = engine.data.defaults(item);
	if (!def || id in def) return true;
	const r = ITEM_AFFINITY[id];
	if (r) return r.test(item);
	if (BLOCK_ONLY.has(id)) return !!engine.data.registry('block')?.has(item) || ['redstone', 'string', 'wheat_seeds'].includes(item);
	if (id.includes('/')) {
		const mob = id.split('/')[0];
		return item.endsWith('_spawn_egg') || item.includes(mob) || (mob === 'axolotl' && item.includes('bucket')) || item === mob;
	}
	return true;
}

export { COMPONENT };
