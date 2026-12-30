/** Worlds that were played: where they are, what they were made with, and their chunks. They are only read, never written. Nothing of VS Code here. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, inflate } from 'node:zlib';
import { Jar } from '../../text/jar.ts';
import { readNbt } from '../structure/nbt.ts';
import { readGroup, regionsOf, type Bytes } from './server.ts';

type Tag = ReturnType<typeof readNbt>;
const isMap = (v: unknown): v is Tag => !!v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v), map = (v: unknown): Tag => (isMap(v) ? v : {}), list = (v: unknown): unknown[] => (Array.isArray(v) ? v : ArrayBuffer.isView(v) ? [...v as unknown as number[]] : []);
const nbt = async (f: string): Promise<Tag | undefined> => { try { return readNbt(await fs.readFile(f)); } catch { return undefined; } };
/** A data pack, as a folder or a zip: its files that make worlds, by their names from `data/` on or from that of an overlay. */
export interface Pack { name: string; from: string }
const LEFT_OUT = new Set(['function', 'functions', 'advancement', 'advancements', 'test_instance', 'test_environment']), MOST = 40000;
/** Functions and what runs them stay out, as they would change the world. */
const wanted = (name: string) => { if (name === 'pack.mcmeta') return true; const p = name.split('/'), at = p[0] === 'data' ? 0 : p[1] === 'data' ? 1 : -1; return at >= 0 && /\.(json|nbt)$/.test(name) && !p.some((x) => x.startsWith('.') || x === '..' || x === 'node_modules') && !LEFT_OUT.has(p[at + 2]) && !(p[at + 2] === 'tags' && LEFT_OUT.has(p[at + 3])); };
export async function packFiles(from: string): Promise<{ names: string[]; read(name: string): Promise<Buffer | undefined>; close(): void }> {
  if ((await fs.stat(from)).isFile()) { const jar = await Jar.open(from); return { names: jar.names('').filter(wanted).slice(0, MOST), read: (n) => jar.read(n), close: () => void jar.close() }; }
  const names: string[] = [], walk = async (rel: string, deep: number): Promise<void> => { for (const e of await fs.readdir(path.join(from, rel), { withFileTypes: true }).catch(() => [])) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.name.startsWith('.') || e.name === 'node_modules' || names.length > MOST) continue; if (e.isDirectory()) { if (deep < 24) await walk(r, deep + 1); } else if (wanted(r)) names.push(r); } };
  if (await fs.stat(path.join(from, 'pack.mcmeta')).then(() => true, () => false)) names.push('pack.mcmeta');
  // Only those with data: what else lies in a folder may be a lot.
  for (const e of await fs.readdir(from, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && (e.name === 'data' || await fs.stat(path.join(from, e.name, 'data')).then((s) => s.isDirectory(), () => false))) await walk(e.name === 'data' ? 'data' : `${e.name}/data`, 0);
  return { names, read: (n) => fs.readFile(path.join(from, ...n.split('/'))).catch(() => undefined), close: () => undefined };
}
/** A JSON file with nothing in it, as one that was just made: the game would make no world because of it. */
export const isBlank = (name: string, b: Uint8Array) => name.endsWith('.json') && b.length < 64 && !Buffer.from(b).toString('utf8').trim();
export async function copyPack(from: string, to: string): Promise<void> {
  const p = await packFiles(from);
  try { for (const n of p.names) { const b = await p.read(n); if (!b || isBlank(n, b)) continue; const f = path.join(to, ...n.split('/')); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, b); } } finally { p.close(); }
}
/** What tells whether a pack is the same as before. */
export async function markOf(from: string): Promise<string> { const s = await fs.stat(from); if (s.isFile()) return `${s.size} ${s.mtimeMs}`; const p = await packFiles(from), sum = createHash('sha1'); for (const n of p.names.sort()) { sum.update(n + '\0'); const b = await p.read(n); if (b) sum.update(b); } return sum.digest('hex'); }

export interface Found { name: string; folder: string; played: number; version: string }
/** The worlds in a folder, those that were played last first. */
export async function savesIn(folder: string): Promise<Found[]> {
  const all = await Promise.all((await fs.readdir(folder, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map(async (e) => { const f = path.join(folder, e.name), d = map((await nbt(path.join(f, 'level.dat')))?.Data); return Object.keys(d).length ? { name: String(d.LevelName ?? e.name), folder: f, played: Number(d.LastPlayed ?? 0), version: String(map(d.Version).Name ?? '') } : undefined; }));
  return all.filter((x) => x !== undefined).sort((a, b) => b.played - a.played);
}
export interface Save extends Found {
  seed: string; structures: boolean; packs: Pack[];
  /** Its own dimensions, as those of a flat world or one with large biomes. */ dimensions: Record<string, unknown>;
  /** Where the one who played it last is, else where one begins. */ place?: { dimension: string; x: number; y: number; z: number; yaw: number; pitch: number };
}
/** What is yes or no is a number in NBT, and has to be told from others by its name. */
const YES_NO = new Set(['features', 'lakes', 'legacy_random_source', 'ore_veins_enabled', 'aquifers_enabled', 'disable_mob_generation', 'has_skylight', 'has_ceiling', 'has_fixed_time', 'has_ender_dragon_fight', 'ultrawarm', 'natural', 'piglin_safe', 'respawn_anchor_works', 'bed_works', 'has_raids']);
/** As JSON has it: numbers of all kinds, and lists. */
const plain = (v: unknown): unknown => (typeof v === 'bigint' ? Number(v) : isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'number' && YES_NO.has(k) ? x !== 0 : plain(x)])) : Array.isArray(v) || ArrayBuffer.isView(v) ? list(v).map(plain) : v);
export async function readSave(folder: string): Promise<Save | undefined> {
  const d = map((await nbt(path.join(folder, 'level.dat')))?.Data);
  if (!Object.keys(d).length) return undefined;
  const made = map((await nbt(path.join(folder, 'data', 'minecraft', 'world_gen_settings.dat')))?.data ?? d.WorldGenSettings), seed = made.seed ?? d.RandomSeed;
  if (typeof seed !== 'bigint' && typeof seed !== 'number') return undefined;
  // Those that are on, in their order; some may be built into a mod.
  const packs: Pack[] = [];
  for (const x of list(map(d.DataPacks).Enabled)) { const m = /^file\/([^/\\]+)$/.exec(String(x)); if (!m || m[1] === '..') continue; const from = path.join(folder, 'datapacks', m[1]); if (await fs.stat(from).then(() => true, () => false)) packs.push({ name: `${packs.length}-${m[1].replace(/\.zip$/i, '').replace(/[^\w.-]+/g, '_')}`, from }); }
  // The one who played last.
  const players: { f: string; at: number }[] = [];
  for (const dir of [path.join(folder, 'players', 'data'), path.join(folder, 'playerdata')]) for (const f of await fs.readdir(dir).catch(() => [])) if (f.endsWith('.dat')) players.push({ f: path.join(dir, f), at: (await fs.stat(path.join(dir, f)).catch(() => undefined))?.mtimeMs ?? 0 });
  const last = players.sort((a, b) => b.at - a.at)[0], who = isMap(d.Player) ? d.Player : last ? map(await nbt(last.f)) : {}, pos = list(who.Pos).map(Number), turn = list(who.Rotation).map(Number), spawn = map(d.spawn), begin = list(spawn.pos).map(Number), dimension = typeof who.Dimension === 'string' ? who.Dimension : 'minecraft:overworld';
  const place = pos.length === 3 ? { dimension, x: pos[0], y: pos[1], z: pos[2], yaw: turn[0] ?? 0, pitch: turn[1] ?? 0 } : begin.length === 3 ? { dimension: String(spawn.dimension ?? 'minecraft:overworld'), x: begin[0] + 0.5, y: begin[1], z: begin[2] + 0.5, yaw: Number(spawn.yaw ?? 0), pitch: 0 } : d.SpawnX !== undefined ? { dimension: 'minecraft:overworld', x: Number(d.SpawnX) + 0.5, y: Number(d.SpawnY), z: Number(d.SpawnZ) + 0.5, yaw: 0, pitch: 0 } : undefined;
  return { name: String(d.LevelName ?? path.basename(folder)), folder, played: Number(d.LastPlayed ?? 0), version: String(map(d.Version).Name ?? ''), seed: String(BigInt.asIntN(64, BigInt(seed))), structures: Number(made.generate_structures ?? made.generate_features ?? 1) !== 0, packs, dimensions: plain(map(made.dimensions)) as Record<string, unknown>, ...(place ? { place } : {}) };
}
const open = { 1: promisify(gunzip), 2: promisify(inflate) }, FULL = ['Status', 'status'].flatMap((k) => ['minecraft:full', 'full'].map((v) => Buffer.concat([Buffer.of(8, 0, k.length), Buffer.from(k), Buffer.of(0, v.length), Buffer.from(v)])));
/** The chunks of a group that are finished: at the edge of what was seen there are others, which are not. */
export async function savedGroup(folder: string, dimension: string, group: readonly [number, number], than?: ReadonlyMap<string, number>): Promise<Bytes[]> {
  const regions = await regionsOf(folder, dimension), all = regions ? await readGroup(regions, group).catch(() => []) : [];
  const is = await Promise.all(all.map(async (c) => {
    if (than && than.get(`${c.x} ${c.z}`) === c.at) return false;
    const body = c.data.subarray(1), kind = c.data[0];
    try { const raw = kind === 3 ? Buffer.from(body) : kind === 1 || kind === 2 ? await open[kind](body) as Buffer : undefined; return !!raw && FULL.some((f) => raw.includes(f)); } catch { return false; }
  }));
  return all.filter((_, i) => is[i]);
}
