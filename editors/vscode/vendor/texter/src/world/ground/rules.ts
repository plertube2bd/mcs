/** Material rules (surface rules before 26.3): which blocks the ground is made of. Their kinds, and what they say in short. Nothing of the page here. */
import { compareVersions, full, short } from '../../item/core/data.ts';
import { get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { nameOf } from '../density/core.ts';

export const RULES = ['block', 'condition', 'sequence', 'bandlands', 'ore_vein'], CONDITIONS = ['biome', 'stone_depth', 'y_above', 'water', 'noise_threshold', 'vertical_gradient', 'above_preliminary_surface', 'steep', 'hole', 'temperature', 'not'];
export const kindOf = (v: Val | undefined): string => (typeof v === 'string' ? 'ref' : isObj(v) && typeof v.type === 'string' ? short(v.type) : '');
/** The value of the settings that holds the rules. */
export const ruleKey = (version: string) => (compareVersions(version, '26.3') >= 0 ? 'material_rule' : 'surface_rule');

/** The ID of a block state, however it is written. */
export const blockOf = (v: Val | undefined): string | undefined => { const id = typeof v === 'string' ? v : isObj(v) ? v.Name ?? v.id : undefined; return typeof id === 'string' ? full(id) : undefined; };
export const blockState = (id: string, version: string): Val => (compareVersions(version, '26.3') >= 0 ? id : { Name: id });

export function make(kind: string, version: string): Val {
  const type = full(kind), on = (v: Obj) => ({ type, ...v });
  switch (kind) {
    case 'block': return on({ result_state: blockState('minecraft:grass_block', version) });
    case 'condition': return on({ if_true: make('stone_depth', version), then_run: make('block', version) });
    case 'sequence': return on({ sequence: [] });
    case 'ore_vein': return on({ ore_block: blockState('minecraft:iron_ore', version), raw_ore_block: blockState('minecraft:raw_iron_block', version), filler_block: blockState('minecraft:tuff', version), raw_ore_chance: 0.02, density: 'minecraft:overworld/ore_vein/iron_density', richness: 'minecraft:overworld/ore_vein/richness', filler_gap: 'minecraft:overworld/ore_vein/gap' });
    case 'biome': return on({ biome_is: ['minecraft:desert'] });
    case 'stone_depth': return on({ offset: 0, surface_type: 'floor', add_surface_depth: false, secondary_depth_range: 0 });
    case 'y_above': return on({ anchor: { absolute: 64 }, surface_depth_multiplier: 0, add_stone_depth: false });
    case 'water': return on({ offset: 0, surface_depth_multiplier: 0, add_stone_depth: false });
    case 'noise_threshold': return on({ noise: 'minecraft:surface', min_threshold: 0, max_threshold: 1 });
    case 'vertical_gradient': return on({ random_name: 'minecraft:bedrock_floor', true_at_and_below: { above_bottom: 0 }, false_at_and_above: { above_bottom: 5 } });
    case 'not': return on({ invert: make('hole', version) });
    default: return { type };
  }
}

/** A rule with all conditions around it: they are read as one, "if a and b". */
export interface Row { /** Of the whole rule, and of what it does. */ path: Path; conditions: { path: Path; value: Val }[]; then: { path: Path; value: Val } }
export function rowOf(v: Val, path: Path): Row {
  const conditions: Row['conditions'] = [];
  let value = v, at = path;
  while (isObj(value) && kindOf(value) === 'condition') { conditions.push({ path: [...at, 'if_true'], value: value.if_true ?? {} }); at = [...at, 'then_run']; value = value.then_run ?? {}; }
  return { path, conditions, then: { path: at, value } };
}
/** How many rules there are in one. */
export const countOf = (v: Val | undefined): number => (Array.isArray(v) ? v.reduce<number>((a, x) => a + countOf(x), 0) : !isObj(v) ? (typeof v === 'string' ? 1 : 0) : kindOf(v) === 'sequence' ? countOf(v.sequence) : kindOf(v) === 'condition' ? countOf(v.then_run) : 1);
/** The IDs of rules, conditions and noises that one names. */
export function refsOf(v: Val | undefined, out = { rules: new Set<string>(), conditions: new Set<string>(), noises: new Set<string>(), functions: [] as Val[] }, asCondition = false) {
  if (typeof v === 'string') (asCondition ? out.conditions : out.rules).add(full(v));
  else if (isObj(v)) switch (kindOf(v)) {
    case 'sequence': if (Array.isArray(v.sequence)) for (const x of v.sequence) refsOf(x, out); break;
    case 'condition': refsOf(v.if_true, out, true); refsOf(v.then_run, out); break;
    case 'not': refsOf(v.invert, out, true); break;
    case 'noise_threshold': if (typeof v.noise === 'string') out.noises.add(full(v.noise)); break;
    case 'ore_vein': for (const k of ['density', 'richness', 'filler_gap']) if (v[k] !== undefined) out.functions.push(v[k]); break;
  }
  return out;
}

const list = (ids: string[]) => ids.slice(0, 3).map((x) => short(x).split('/').pop()).join(', ') + (ids.length > 3 ? ` +${ids.length - 3}` : '');
/** A height in few letters: Y 64, bottom +5, top −5, sea +2. */
export function heightText(v: Val | undefined): string {
  const o = isObj(v) ? v : {}, more = (n: number) => (n ? ` ${n < 0 ? '−' : '+'}${Math.abs(n)}` : '');
  return o.above_bottom !== undefined ? 'bottom' + more(num(o.above_bottom) ?? 0) : o.below_top !== undefined ? 'top' + more(-(num(o.below_top) ?? 0)) : o.relative_to_sea_level !== undefined ? 'sea' + more(num(o.relative_to_sea_level) ?? 0) : `Y ${num(o.absolute) ?? '?'}`;
}
const round = (n: number) => String(Number(n.toPrecision(3)));
/** What a rule or a condition says, as its capsule has it. */
export function textOf(v: Val | undefined): string {
  if (typeof v === 'string') return short(v);
  if (!isObj(v)) return '?';
  const kind = kindOf(v), n = (k: string) => num(v[k]) ?? 0, name = nameOf(kind);
  switch (kind) {
    case 'block': return short(blockOf(v.result_state) ?? '?');
    case 'biome': return `${name}: ${typeof v.biome_is === 'string' ? short(v.biome_is) : Array.isArray(v.biome_is) ? list(v.biome_is.map(String)) : '?'}`;
    case 'stone_depth': return `${name}: ${v.surface_type === 'ceiling' ? 'ceiling' : 'floor'}${n('offset') ? ` +${n('offset')}` : ''}${v.add_surface_depth ? ' + surface' : ''}${n('secondary_depth_range') ? ` + 0~${n('secondary_depth_range')}` : ''}`;
    case 'y_above': return `${name}: ${heightText(v.anchor)}`;
    case 'water': return `${name}: ${n('offset')}`;
    case 'noise_threshold': { const low = n('min_threshold'), high = n('max_threshold'), id = typeof v.noise === 'string' ? list([v.noise]) : '?'; return high > 1e6 ? `${id} ≥ ${round(low)}` : low < -1e6 ? `${id} ≤ ${round(high)}` : `${id} ${round(low)} ~ ${round(high)}`; }
    case 'vertical_gradient': return `${name}: ${heightText(v.true_at_and_below)} ~ ${heightText(v.false_at_and_above)}`;
    case 'not': return `Not ${textOf(v.invert)}`;
    case 'ore_vein': return `${name}: ${short(blockOf(v.ore_block) ?? '?')}`;
    default: return name || '?';
  }
}

/** Whether a rule always places a block, so that none after it has its turn. */
export const always = (v: Val | undefined): boolean => (kindOf(v) === 'sequence' ? isObj(v) && Array.isArray(v.sequence) && v.sequence.some(always) : ['block', 'bandlands'].includes(kindOf(v)));
/** The paths of the rules that never have their turn. */
export function unreached(v: Val | undefined, path: Path = []): Path[] {
  if (!isObj(v)) return [];
  if (kindOf(v) === 'condition') return unreached(v.then_run, [...path, 'then_run']);
  if (kindOf(v) !== 'sequence' || !Array.isArray(v.sequence)) return [];
  const last = v.sequence.findIndex(always), at = (i: number) => [...path, 'sequence', i];
  return v.sequence.flatMap((x, i) => (last >= 0 && i > last ? [at(i)] : unreached(x, at(i))));
}
/** Moves a rule to another place, before the one with the number `index` in the sequence at `list`; undefined when that is within itself. */
export function move(json: Obj, from: Path, list: Path, index: number): Obj | undefined {
  const within = (a: Path, b: Path) => b.length <= a.length && b.every((x, i) => x === a[i]), home = from.slice(0, -1), at = from.at(-1) as number;
  if (within(list, from)) return undefined;
  const value = get(json, from), source = get(json, home);
  if (value === undefined || !Array.isArray(source)) return undefined;
  const same = JSON.stringify(home) === JSON.stringify(list), to = [...list];
  let next = set(json, home, source.filter((_, i) => i !== at)) as Obj;
  // The way to the place goes past where it was.
  if (!same && within(list, home) && typeof to[home.length] === 'number' && (to[home.length] as number) > at) (to[home.length] as number)--;
  const there = get(next, to);
  if (!Array.isArray(there)) return undefined;
  const i = same && index > at ? index - 1 : index;
  next = set(next, to, [...there.slice(0, i), value, ...there.slice(i)]) as Obj;
  return next;
}
