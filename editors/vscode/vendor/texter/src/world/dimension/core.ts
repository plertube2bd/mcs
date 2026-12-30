/** Dimension types: which values belong together, the presets of the game, and what the picture of one shows. Nothing of the page or VS Code here. */
import { isObj, num, type Obj, type Path, type Val } from '../../item/core/value.ts';

export const TABS = {
  geometry: ['min_y', 'height', 'logical_height', 'coordinate_scale', 'has_ceiling'],
  visuals: ['has_skylight', 'ambient_light', 'effects', 'skybox', 'cardinal_light', 'cloud_height'],
  gameplay: ['infiniburn', 'has_ender_dragon_fight', 'bed_works', 'respawn_anchor_works', 'has_raids', 'natural', 'piglin_safe', 'ultrawarm'],
  time: ['has_fixed_time', 'fixed_time', 'default_clock', 'timelines'],
  spawning: ['monster_spawn_light_level', 'monster_spawn_block_light_limit'],
  attributes: ['attributes'],
} as const;
export type Tab = keyof typeof TABS;
/** Where a value is edited; geometry for one that is not known. */
export const tabOf = (key: string): Tab => (Object.keys(TABS) as Tab[]).find((t) => (TABS[t] as readonly string[]).includes(key)) ?? 'geometry';

// ---- problems ----------------------------------------------------------------------------------------------

/** What the definitions do not say, but the game checks when it loads the file. */
export function problemsOf(json: Obj): { path: Path; kind: 'logical' | 'top'; max: number }[] {
  const min = num(json.min_y), height = num(json.height), logical = num(json.logical_height), out: { path: Path; kind: 'logical' | 'top'; max: number }[] = [];
  if (height !== undefined && logical !== undefined && logical > height) out.push({ path: ['logical_height'], kind: 'logical', max: height });
  if (min !== undefined && height !== undefined && min + height > 2032) out.push({ path: ['height'], kind: 'top', max: 2032 });
  return out;
}

// ---- the environment attributes ------------------------------------------------------------------------------

/** The value of an attribute, also of one with a modifier; its key may be written without minecraft:. */
export function attribute(json: Obj, id: string): Val | undefined {
  const all = isObj(json.attributes) ? json.attributes : {}, v = all['minecraft:' + id] ?? all[id];
  return isObj(v) && 'argument' in v && 'modifier' in v ? v.argument : v;
}
/** A color as the page draws it, from #rrggbb, #aarrggbb, a number or a list of parts. */
export function css(v: Val | undefined): string | undefined {
  const of = (rgb: number) => '#' + (rgb & 0xffffff).toString(16).padStart(6, '0');
  if (typeof v === 'string') return /^#[0-9a-f]{6}$/i.test(v) ? v : /^#[0-9a-f]{8}$/i.test(v) ? '#' + v.slice(3) : undefined;
  if (typeof v === 'number') return of(v);
  if (!Array.isArray(v)) return undefined;
  const parts = v.map((x) => num(x) ?? 0).slice(0, 3);
  return parts.length === 3 ? of(parts.reduce((s, x) => s * 256 + Math.max(0, Math.min(255, Math.round(x * 255))), 0)) : undefined;
}

// ---- the picture -------------------------------------------------------------------------------------------

export interface View {
  kind: 'overworld' | 'nether' | 'end';
  min: number; height: number;
  /** The highest block, and the highest that portals and chorus fruit reach. */
  top: number; limit: number;
  /** The height the ground is drawn at: that of the game, or a part of a world that has it not. */
  ground: number;
  ceiling: boolean;
  sky: string;
  light: 'sun' | 'moon' | undefined;
  clouds?: { y: number; color: string };
  scale: number;
}
export function view(json: Obj): View {
  const min = num(json.min_y) ?? 0, height = Math.max(1, num(json.height) ?? 256), logical = num(json.logical_height) ?? height;
  const effects = typeof json.effects === 'string' ? json.effects.replace(/^minecraft:/, '') : undefined, skylight = json.has_skylight === true, ceiling = json.has_ceiling === true;
  const kind = json.skybox === 'end' || effects === 'the_end' ? 'end' : json.cardinal_light === 'nether' || effects === 'the_nether' || (json.skybox === 'none' && !skylight) ? 'nether' : 'overworld';
  const time = num(json.fixed_time), night = time !== undefined && ((time % 24000) + 24000) % 24000 > 12999;
  const wanted = kind === 'nether' ? 31 : 63, room = ceiling ? Math.min(logical, height) : height, inside = wanted > min + 4 && wanted < min + room - 8;
  const cloudY = num(attribute(json, 'visual/cloud_height') ?? json.cloud_height);
  const clouds = cloudY !== undefined && cloudY > min && cloudY < min + height && kind === 'overworld' ? { y: cloudY, color: css(attribute(json, 'visual/cloud_color')) ?? '#ffffff' } : undefined;
  return {
    kind, min, height, top: min + height - 1, limit: min + logical - 1, ground: inside ? wanted : min + room * (kind === 'nether' ? 0.25 : 0.4), ceiling, scale: num(json.coordinate_scale) ?? 1,
    // The Nether and the End show no sky of a color, but their fog.
    sky: kind === 'overworld' ? css(attribute(json, 'visual/sky_color')) ?? (night ? '#0b1026' : '#78a7ff') : css(attribute(json, 'visual/fog_color')) ?? (kind === 'nether' ? '#331313' : '#181318'),
    light: kind === 'overworld' && skylight && json.skybox !== 'none' ? (night ? 'moon' : 'sun') : undefined, clouds,
  };
}
