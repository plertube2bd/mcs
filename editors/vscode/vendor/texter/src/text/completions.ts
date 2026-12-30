import type { Field, Kind, Values } from './contents.ts';

/** What a field of a form is completed as. */

/** Lists of IDs that are offered as they are. */
export type IdList = 'item' | 'entity_type' | 'dialog' | 'storage' | 'translation' | 'atlas';

export type Context =
  /** A whole command, as in a function; a leading slash is left out. */
  | { type: 'command' }
  /** A target selector, a name or a UUID; with `holders`, the score holders of the project, too. */
  | { type: 'selector'; holders?: boolean }
  | { type: 'objective' }
  | { type: 'position' }
  /** A path into the NBT of an entity (as selected), of a block, or of a storage. */
  | { type: 'nbt'; entity?: string; block?: boolean; storage?: string }
  | { type: 'ids'; list: IdList }
  | { type: 'sprite'; atlas: string }
  /** The keys of the data components of an item, written as an object. */
  | { type: 'components' }
  /** A text component written out. */
  | { type: 'component' }
  /** An ingredient or result of a recipe: an item ID, with `tags` also a #tag, and several joined by |. */
  | { type: 'ingredient'; tags: boolean }
  /** A field of a recipe, which the recipe editor completes itself: its group, a trim pattern, potions. */
  | { type: 'recipeField'; field: 'group' | 'id' | 'potions'; registry?: string }
  /** IDs of a list the advancement editor gave, several joined by commas. */
  | { type: 'advancementIds'; list: string };

/** `input` tells apart the inputs of one page. */
export interface Question { context: Context; input: number; text: string; cursor: number }

export interface Completion {
  label: string;
  /** What to look for while typing; mostly the label. */
  filter: string;
  /** The part of the text that is replaced. */
  start: number;
  end: number;
  text: string;
  /** Where the cursor goes, counted from the start of the new text. */
  cursor: number;
}

export interface Completions { items: Completion[] }

/** What a field of a form is completed as; undefined when nothing is offered. */
export function commandFor(kind: Kind, field: Field, values: Values): Context | undefined {
  const value = (name: string) => String(values[name] ?? '').trim();
  const own = String(values[field.name] ?? '');
  switch (field.name) {
    case 'score.name': return { type: 'selector', holders: true };
    case 'score.objective': return { type: 'objective' };
    case 'selector': case 'entity': return { type: 'selector' };
    case 'block': return { type: 'position' };
    case 'storage': return { type: 'ids', list: 'storage' };
    case 'nbt':
      if (kind === 'Entity') return { type: 'nbt', entity: value('entity') || '@s' };
      if (kind === 'Block') return { type: 'nbt', block: true };
      return { type: 'nbt', storage: value('storage') };
    case 'translate': return { type: 'ids', list: 'translation' };
    case 'sprite': return { type: 'sprite', atlas: value('atlas') || 'minecraft:blocks' };
    case 'atlas': return { type: 'ids', list: 'atlas' };
  }
  // Plain words need no completing.
  return field.type === 'component' && /^\s*[{[]/.test(own) ? { type: 'component' } : undefined;
}

/** The same for a field of an event. */
export function eventCommandFor(action: string, field: string): Context | undefined {
  switch (`${action} ${field}`) {
    case 'run_command command': case 'suggest_command command': return { type: 'command' };
    case 'show_dialog dialog': return { type: 'ids', list: 'dialog' };
    case 'show_item id': return { type: 'ids', list: 'item' };
    case 'show_entity id': return { type: 'ids', list: 'entity_type' };
    case 'show_item components': return { type: 'components' };
  }
  return undefined;
}

/** What is offered for a field of an event in any case. */
export function eventChoices(action: string, field: string, maxStack = 99): string[] {
  switch (`${action} ${field}`) {
    case 'show_item count': return ['1', '16', '64', String(maxStack)].filter((v, i, all) => all.indexOf(v) === i);
    case 'change_page page': return ['1', '2', '3', '4', '5'];
    case 'open_url url': return ['https://'];
    case 'run_command command': return ['/'];
    case 'suggest_command command': return ['/'];
    case 'show_entity uuid': return [randomUuid()];
  }
  return [];
}

export function randomUuid(): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/** Where the word that is being written begins, as far as a list of completions goes. */
export function wordStart(text: string, cursor: number): number {
  return cursor - /[^\s,=[\]{}()]*$/.exec(text.slice(0, cursor))![0].length;
}

/** An ID without the minecraft: namespace, which may be written or left out: `#minecraft:planks` → `#planks`. */
const bare = (s: string) => s.replace(/^(["']?#?)minecraft:/, '$1');

/** Whether what is written is the start of a completion, with or without the minecraft: namespace on either. */
export function startsLike(filter: string, written: string): boolean {
  const f = filter.toLowerCase(), w = written.toLowerCase();
  return f.startsWith(w) || bare(f).startsWith(bare(w));
}

/** Those that fit what is written before the cursor, the ones that start with it first. */
export function fitting(items: Completion[], text: string, cursor: number): Completion[] {
  const rank = (item: Completion) => {
    let filter = item.filter.toLowerCase();
    let typed = text.slice(item.start, Math.max(item.start, cursor)).toLowerCase();
    // A key written in quotes, or with the namespace that the list leaves out or the one written leaves out.
    if (!/^["']/.test(filter)) typed = typed.replace(/^["']/, '');
    if (!filter.includes(':') || !typed.includes(':')) { filter = bare(filter); typed = bare(typed); }
    const at = filter.indexOf(typed);
    // Removing a component (!name) is less often meant than setting it.
    const removing = item.label.startsWith('!') && !typed.includes('!') ? .5 : 0;
    return at < 0 ? 2 : (at > 0 ? 1 : 0) + removing;
  };
  return items.map(item => ({ item, rank: rank(item) }))
    // What would change nothing is no help.
    .filter(({ item, rank }) => rank < 2 && text.slice(item.start, item.end) !== item.text)
    .sort((a, b) => a.rank - b.rank).map(x => x.item);
}
