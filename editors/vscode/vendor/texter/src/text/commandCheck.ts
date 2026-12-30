/** Whether the game can read a command, following its own command tree to the end; what is wrong with it otherwise. */
import { argumentEnd, tokenEnd } from './commands.ts';
import type { CommandNode, Schema } from './schema.ts';
import { parseValue } from './snbt.ts';

export type CommandProblem =
  | { kind: 'empty' }
  /** There is no command of that name. */
  | { kind: 'unknown'; word: string }
  /** It goes on; one of these comes next. */
  | { kind: 'incomplete'; expected: string }
  /** Something else than one of these. */
  | { kind: 'argument'; word: string; expected: string }
  /** Text or data that is badly written. */
  | { kind: 'syntax'; word: string }
  /** The game has no item, block, … of that ID. */
  | { kind: 'id'; word: string }
  /** The command was at its end already. */
  | { kind: 'extra'; word: string }
  /** It sends a chat message as the player, which a click cannot. */
  | { kind: 'signed'; word: string };

const ID = /^#?(?:[a-z0-9_.-]*:)?[a-z0-9_./-]+$/;
const RANGE = /^(?:-?(?:\d+\.?\d*|\.\d+)|(?:-?(?:\d+(?:\.\d+)?|\.\d+))?\.\.(?:-?(?:\d+(?:\.\d+)?|\.\d+))?)$/;
const WORDS: Record<string, RegExp> = {
  objective: /^[\w.+-]+$/, team: /^[\w.+-]+$/, resource_location: ID, dimension: ID, function: ID, resource: ID, resource_key: ID, resource_or_tag: ID, resource_or_tag_key: ID,
  gamemode: /^(?:survival|creative|adventure|spectator)$/, swizzle: /^(?!.*(.).*\1)[xyz]{1,3}$/, entity_anchor: /^(?:eyes|feet)$/, operation: /^(?:[-+*/%]?=|<|>|><)$/,
  int_range: RANGE, float_range: RANGE, hex_color: /^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, template_mirror: /^(?:none|front_back|left_right)$/, template_rotation: /^(?:none|clockwise_90|counterclockwise_90|180)$/,
};
/** Registries that datapacks cannot add to: an ID of the game that is not in them is a mistake. */
const FIXED = new Set(['mob_effect', 'attribute']);

const short = (id: string) => id.replace(/^minecraft:/, '');

/** `click`: it is run by a click, in a dialog or a text. */
export function commandProblem(text: string, schema: Schema, click = false): CommandProblem | undefined {
  const { nodes, root } = schema.definitions.commands;
  const ids = schema.definitions.ids as Record<string, string[] | undefined>;
  const from = /^\s*\/?/.exec(text)![0].length, end = text.trimEnd().length;
  if (from >= end) return { kind: 'empty' };
  let worst: { at: number; problem: CommandProblem | undefined } = { at: -1, problem: undefined };
  let budget = 20_000, signed: string | undefined;
  const fail = (at: number, problem: CommandProblem | undefined) => { if (at > worst.at || (at === worst.at && (problem?.kind === 'id' || problem?.kind === 'syntax'))) worst = { at, problem }; return false; };
  const follow = (path: string[]) => { let n = nodes[root]; for (const p of path) n = nodes[n.c![p]]; return n; };
  const expected = (n: CommandNode) => {
    const all = Object.entries(n.c ?? {}).map(([name, id]) => (nodes[id].p ? `<${name}>` : name));
    return n === nodes[root] ? '…' : all.slice(0, 6).join(', ') + (all.length > 6 ? ', …' : '');
  };

  /** What is wrong with an argument that ends where it should; `false`: it is something else. */
  const check = (n: CommandNode, start: number, stop: number): CommandProblem | false | undefined => {
    const token = text.slice(start, stop), word = text.slice(start, tokenEnd(text, start));
    // The value that is put in is not known.
    if (token.includes('$(') && !/^[[{"']/.test(token)) return undefined;
    const known = (list: string[] | undefined, id: string) => !list || (id.includes(':') && !id.startsWith('minecraft:')) || list.includes(short(id));
    switch (n.p) {
      case 'component': case 'style': case 'nbt_tag': case 'nbt_compound_tag':
        try {
          const e = parseValue(text, start).end;
          return e < end && !/\s/.test(text[e]) ? { kind: 'syntax', word } : undefined;
        } catch { return { kind: 'syntax', word }; }
      case 'entity': case 'game_profile':
        if (!token.startsWith('@')) return undefined;
        return /^@[aeprsn](?:\[[^]*\])?$/.test(token) ? undefined : { kind: 'syntax', word };
      case 'item_stack': case 'item_predicate': case 'block_state': case 'block_predicate': {
        const id = /^[^[{]*/.exec(token)![0];
        if (n.p === 'item_predicate' && id === '*') return undefined;
        if (!ID.test(id) || (id.startsWith('#') && !n.p.endsWith('predicate'))) return false;
        if (!id.startsWith('#') && !known(ids[n.p.startsWith('item') ? 'item' : 'block'], id)) return { kind: 'id', word: id };
        return /[[{]/.test(token) && !/[\]}]$/.test(token) ? { kind: 'syntax', word } : undefined;
      }
    }
    if (WORDS[n.p!] && !WORDS[n.p!].test(token)) return false;
    return n.g && FIXED.has(n.g) && !token.startsWith('#') && !known(ids[n.g], token) ? { kind: 'id', word: token } : undefined;
  };

  /** Whether the rest from `i` can be read as what comes after a node. */
  const visit = (n: CommandNode, i: number, first: string): boolean => {
    if (budget-- <= 0) return true;
    const target = n.r ? follow(n.r) : n;
    if (i >= end) return n.x ? true : fail(i, /\$\([^)]*\)$/.test(text.slice(0, end)) ? undefined : { kind: 'incomplete', expected: expected(target) });
    const word = text.slice(i, tokenEnd(text, i)), plain = /^\S+/.exec(text.slice(i, end))![0];
    const top = target === nodes[root], name = top ? short(plain) : plain;
    const children = Object.entries(target.c ?? {});
    if (!children.length) return fail(i, { kind: 'extra', word });
    const skip = (at: number) => { while (at < end && /\s/.test(text[at])) at++; return at; };
    const literal = children.find(([k, id]) => !nodes[id].p && k === name);
    if (literal) { if (visit(nodes[literal[1]], skip(i + plain.length), top ? name : first)) return true; }
    for (const [, id] of children) {
      const c = nodes[id];
      if (!c.p) continue;
      const stop = argumentEnd(text.slice(0, end), i, c, end);
      if (stop === undefined) continue;
      const wrong = check(c, i, stop);
      if (wrong === false) continue;
      if (wrong) { fail(i, wrong); continue; }
      if (!visit(c, skip(stop), first)) continue;
      if (c.p === 'message') signed = first;
      return true;
    }
    // A macro may be any word, or several.
    if (word.includes('$(')) return fail(i, undefined);
    return literal ? false : fail(i, top ? { kind: 'unknown', word: plain } : { kind: 'argument', word, expected: expected(target) });
  };
  if (visit(nodes[root], from, '')) return click && signed ? { kind: 'signed', word: signed } : undefined;
  return worst.problem;
}
