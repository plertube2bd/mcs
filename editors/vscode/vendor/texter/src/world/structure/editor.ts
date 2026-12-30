/** StructurER and TemplatER: structures of a data pack and where they are (worldgen/structure, worldgen/structure_set), and what they are made of (worldgen/template_pool, worldgen/processor_list). */
import { t } from '../../lang.ts';
import { compareVersions } from '../../item/core/data.ts';
import * as vscode from 'vscode';
import type { WorldEditor } from '../feature.ts';
import type { Block } from '../feature/space.ts';
import { copyAndOpen, FOLDER, namedBy, openFile, opens, readFiles } from '../files.ts';
import { gameFor, makerFor } from '../models.ts';
import { drawing } from '../settings.ts';
import { templateOf } from './nbt.ts';
import type { Template } from './template.ts';

const ID = /^([a-z0-9_.-]+):([a-z0-9_./-]+)$/;
/** The ID of a structure file, which was in another folder before 1.21. */
export function structureAt(path: string): string | undefined { const m = /\/data\/([^/]+)\/structures?\/(.+)\.nbt$/.exec(path); return m ? `${m[1]}:${m[2]}` : undefined; }
/** The files of the game that were read, by their version and ID. */
const read = new Map<string, Template | null>();
const MOST = 16_000_000;
export async function templateFor(id: string, version: string, near: vscode.Uri): Promise<Template | null> {
  const m = ID.exec(id);
  if (!m) return null;
  const root = /^(.*?)\/data\/[^/]+\//.exec(near.path)?.[1], now = compareVersions(version, '1.21') >= 0 ? ['structure', 'structures'] : ['structures', 'structure'];
  const open = async (uri: vscode.Uri) => { try { const b = await vscode.workspace.fs.readFile(uri); return b.length <= MOST ? templateOf(Buffer.from(b)) : null; } catch { return undefined; } };
  if (root !== undefined) for (const f of now) { const own = await open(near.with({ path: `${root}/data/${m[1]}/${f}/${m[2]}.nbt` })); if (own !== undefined) return own; }
  if (m[1] !== 'minecraft') { const other = (await vscode.workspace.findFiles(`**/data/${m[1]}/{structure,structures}/${m[2]}.nbt`, '**/{node_modules,.git}/**', 1))[0]; return (other && await open(other)) ?? null; }
  const key = `${version} ${id}`;
  if (read.has(key)) return read.get(key)!;
  const game = await gameFor(version);
  let is: Template | null = null;
  for (const f of now) { const b = await game.bytes(`data/minecraft/${f}/${m[2]}.nbt`); if (b) { try { is = templateOf(b); } catch { is = null; } break; } }
  if (read.size > 3000) read.clear();
  if (game.installed) read.set(key, is);
  return is;
}
/** The blocks of a tag: of the game, and of the open folders. */
async function blocksOf(id: string, version: string, seen = new Set<string>()): Promise<string[]> {
  const m = ID.exec(id);
  if (!m || seen.has(id)) return [];
  seen.add(id);
  const files: any[] = [], game = await gameFor(version);
  if (m[1] === 'minecraft') files.push(await game.json(`data/minecraft/tags/block/${m[2]}.json`) ?? await game.json(`data/minecraft/tags/blocks/${m[2]}.json`));
  for (const uri of await vscode.workspace.findFiles(`**/data/${m[1]}/tags/{block,blocks}/${m[2]}.json`, '**/{node_modules,.git}/**', 5)) try { files.push(JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'))); } catch { /* not one that can be read */ }
  const out = new Set<string>();
  for (const f of files) for (const v of Array.isArray(f?.values) ? f.values : []) { const s = String(typeof v === 'object' && v ? v.id : v); if (s.startsWith('#')) for (const x of await blocksOf(s.includes(':') ? s.slice(1) : 'minecraft:' + s.slice(1), version, seen)) out.add(x); else out.add(s.includes(':') ? s : 'minecraft:' + s); }
  return [...out];
}
type Built = 'structures' | 'sets' | 'pools' | 'processors';
const KINDS: Built[] = ['structures', 'sets', 'pools', 'processors'];
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const kindOf = (file: string | undefined): Built => { const k = file ? namedBy(file)?.kind : undefined; return k && (KINDS as string[]).includes(k) ? k as Built : 'structures'; };
export const structures: WorldEditor = {
  kind: 'structures',
  folder: FOLDER.structures,
  folders: [FOLDER.sets, FOLDER.pools, FOLDER.processors],
  page: 'structure',
  prefix: 'structure.',
  also: ['dimension.', 'ground.drag', 'noise.', 'biome.', 'feature.', 'density.openNoise', 'component.editInTagER'],
  accepts: (json) => typeof json === 'object' && json !== null,
  lens: (file) => ({ structures: t('structure.lens'), sets: t('structure.lensSet'), pools: t('structure.lensPool'), processors: t('structure.lensProcessors') })[kindOf(file)],
  openFirst: () => t('structure.openFirst'),
  texts: (file) => ({ tabTitle: { structures: t('structure.tabTitle'), sets: t('structure.tabSet'), pools: t('structure.tabPool'), processors: t('structure.tabProcessors') }[kindOf(file)], removed: t('ground.removed'), removedSave: t('ground.removedSave'), notJson: t('ground.notJson'), saveFailed: t('ground.saveFailed'), askSave: (id) => t('ground.askSave', id) }),
  async receive(message, file) {
    const version = String(message.version ?? '');
    if (message.type === 'settings') file.post(drawing());
    if (message.type === 'files') file.post(await readFiles([...KINDS, 'features'], message, file.uri));
    if (message.type === 'copy') await copyAndOpen(message, file);
    if (message.type === 'open' && opens(message.kind)) await openFile(message.kind, String(message.id), file.uri);
    if (message.type === 'looks' && Array.isArray(message.blocks)) file.post({ type: 'looks', version, ...(await (await makerFor(version)).looks(message.blocks as Block[], new Set(names(message.known)))) });
    if (message.type === 'templates') {
      const ids = names(message.ids).slice(0, 1000), { installed } = await gameFor(version);
      // Some at a time, for the first of many to be there soon.
      for (let i = 0; i < ids.length; i += 60) file.post({ type: 'templates', version, installed, is: Object.fromEntries(await Promise.all(ids.slice(i, i + 60).map(async (id) => [id, await templateFor(id, version, file.uri)]))) });
    }
    if (message.type === 'blockTags') file.post({ type: 'blockTags', version, is: Object.fromEntries(await Promise.all(names(message.ids).slice(0, 200).map(async (id) => [id, await blocksOf(id, version)]))) });
  },
};
