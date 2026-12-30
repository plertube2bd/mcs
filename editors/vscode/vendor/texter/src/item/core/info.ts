// Names, descriptions and categories of components; their texts are in lang/en_us.json and lang/ko_kr.json.
import { tr } from './i18n.ts';
import { CATEGORY, CATEGORY_LIST, type Category } from './categories.ts';

export type { Category } from './categories.ts';
export interface Info { name: string; desc: string; cat: Category }

export const categories = (): Record<Category, string> => Object.fromEntries(CATEGORY_LIST.map((c) => [c, tr(`component.category.${c}`)])) as Record<Category, string>;

const words = (s: string) => s.replace(/_/g, ' ');
const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** The text of a key, or the words of the id where there is none. */
const named = (key: string, id: string) => { const text = tr(key); return text === key ? words(id) : text; };

export function info(id: string): Info | undefined {
	const cat = CATEGORY[id];
	if (cat) return { cat, name: tr(`component.info.${id}.name`), desc: tr(`component.info.${id}.desc`) };
	// The variants of mobs that spawn eggs and the like carry, such as wolf/collar.
	const [mob, part] = id.split('/');
	if (!part) return undefined;
	const m = named(`component.mob.${mob}`, mob), p = named(`component.part.${part}`, part);
	return { cat: 'entity', name: capital(tr('component.info.mobPart.name', m, p)), desc: capital(tr('component.info.mobPart.desc', m, p)) };
}
