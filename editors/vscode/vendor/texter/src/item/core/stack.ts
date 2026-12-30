// Item stacks as text, for copying them between the slots of containers.
import { isObj, parse, type Obj } from './value.ts';

/** An item from copied text: an item stack, a slot of a container, or just the id of an item. */
export function itemFrom(text: string): Obj | undefined {
	const t = text.trim();
	if (/^[a-z0-9_.-]+:[a-z0-9_./-]+$|^[a-z0-9_./-]+$/.test(t)) return { id: t.includes(':') ? t : `minecraft:${t}`, count: 1 };
	const { node, errors } = parse(t, true);
	if (errors.length || !isObj(node.val)) return undefined;
	const v = node.val;
	const item = isObj(v.item) && typeof v.item.id === 'string' ? v.item : typeof v.id === 'string' ? v : undefined;
	return item ? { ...item, count: item.count ?? 1 } : undefined;
}
