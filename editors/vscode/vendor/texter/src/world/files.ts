/** What the files of WorldER name in other files: read from the same pack, or from another one of the workspace. */
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { draftKey, drafts } from '../drafts.ts';
import { t } from '../lang.ts';
import { askFile, writeNew } from '../newFile.ts';

export const FOLDER = { timelines: 'timeline', clocks: 'world_clock', timelineTags: 'tags/timeline', functions: 'worldgen/density_function', noises: 'worldgen/noise', rules: 'worldgen/material_rule', conditions: 'worldgen/material_condition', biomes: 'worldgen/biome', features: 'worldgen/placed_feature', shapes: 'worldgen/configured_feature', newShapes: 'worldgen/feature', carvers: 'worldgen/configured_carver', newCarvers: 'worldgen/carver', states: 'worldgen/block_state_provider', presets: 'worldgen/world_preset', flats: 'worldgen/flat_level_generator_preset', worldTags: 'tags/worldgen/world_preset', flatTags: 'tags/worldgen/flat_level_generator_preset', settings: 'worldgen/noise_settings', types: 'dimension_type', tags: 'tags/worldgen/biome', structures: 'worldgen/structure', sets: 'worldgen/structure_set', pools: 'worldgen/template_pool', processors: 'worldgen/processor_list' } as const;
export type Kind = keyof typeof FOLDER;
/** What a file is to those that name it. */
export function namedBy(path: string): { kind: Kind; id: string } | undefined {
  const m = /\/data\/([^/]+)\/((?:worldgen|dimension_type|timeline|world_clock|tags\/worldgen|tags\/timeline)\/.+)\.json$/.exec(path), kind = m && (Object.keys(FOLDER) as Kind[]).find((k) => m[2].startsWith(FOLDER[k] + '/'));
  return kind ? { kind, id: `${m![1]}:${m![2].slice(FOLDER[kind].length + 1)}` } : undefined;
}
/** The file of an ID: that of the pack of `near` if it has one, or of another pack of the workspace. */
export async function fileOf(kind: Kind, id: string, near: vscode.Uri): Promise<vscode.Uri | undefined> {
  const m = /^([a-z0-9_.-]+):([a-z0-9_./-]+)$/.exec(id);
  if (!m) return undefined;
  const rest = `/data/${m[1]}/${FOLDER[kind]}/${m[2]}.json`, root = /^(.*?)\/data\/[^/]+\/(?:worldgen|dimension)\//.exec(near.path)?.[1];
  if (root !== undefined) {
    const own = near.with({ path: root + rest });
    try { await vscode.workspace.fs.stat(own); return own; } catch { /* in another pack */ }
  }
  return (await vscode.workspace.findFiles('**' + rest, '**/{node_modules,.git}/**', 1))[0];
}
async function jsonOf(kind: Kind, id: string, near: vscode.Uri): Promise<unknown> {
  const uri = await fileOf(kind, id, near);
  if (!uri) return undefined;
  // As another editor has it, also before it is saved.
  const draft = drafts.json(draftKey(uri));
  if (draft !== undefined) return draft;
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  try { return jsonc.parse(open ? open.getText() : Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'), [], { allowTrailingComma: true }); } catch { return undefined; }
}
/** The files a page asks for by their IDs; null for one that is not in the workspace. */
export async function readFiles(kinds: Kind[], message: Record<string, unknown>, near: vscode.Uri): Promise<Record<string, unknown>> {
  const read = async (kind: Kind) => [kind, Object.fromEntries(await Promise.all((Array.isArray(message[kind]) ? message[kind] as string[] : []).slice(0, 500).map(async (id) => [id, (await jsonOf(kind, id, near)) ?? null])))] as const;
  return { type: 'files', ...Object.fromEntries(await Promise.all(kinds.map(read))) };
}
/** Writes something of the game into a file of the pack of `near`, where one says; in its namespace and with a name that is not there yet is what is offered. `over`: it takes the place of that of the game, whose name is in a file that no editor writes. The ID of it. */
async function copyOf(kind: Kind, id: string, json: unknown, near: vscode.Uri, over: boolean): Promise<string | undefined> {
  const m = /^(.*?)\/data\/([^/]+)\/(?:worldgen|dimension)\//.exec(near.path), name = /^[a-z0-9_.-]+:([a-z0-9_./-]+)$/.exec(id)?.[1];
  if (!m || !name || json === undefined || json === null) return undefined;
  const root = near.with({ path: m[1] }), ns = over ? id.slice(0, id.indexOf(':')) : m[2], taken = (own: string) => vscode.workspace.fs.stat(near.with({ path: `${m[1]}/data/${ns}/${FOLDER[kind]}/${own}.json` })).then(() => true, () => false);
  let own = name;
  // It is there already: it is opened as it is.
  if (over && await taken(own)) return id;
  for (let i = 2; i < 100 && await taken(own); i++) own = `${name}_${i}`;
  const made = await askFile(root, FOLDER[kind], `${ns}:${own}`, { title: t('create.title', id), prompt: over ? (kind === 'settings' ? t('create.replacePrompt', id) : t('create.overPrompt', id)) : t('create.copyPrompt', id), free: true });
  if (!made || made.exists) return undefined;
  await writeNew(made.uri, json);
  return made.id;
}
/** What a page asks for to edit something of the game: a copy of it, which the page names in its place, and which is opened then. */
export async function copyAndOpen(message: Record<string, unknown>, file: { uri: vscode.Uri; post(answer: unknown): void }) {
  const kind = message.kind as Openable, id = String(message.id), to = !(kind in OPENED) ? undefined : await copyOf(kind, id, message.json, file.uri, message.over === true);
  if (!to) return;
  file.post({ type: 'copied', kind, from: id, to });
  await openFile(kind, to, file.uri);
}
/** The editors of the files, by what they are to others. */
const OPENED = { functions: 'densities', noises: 'noises', rules: 'noiseSettings', conditions: 'noiseSettings', settings: 'noiseSettings', types: 'dimensionTypes', biomes: 'biomes', features: 'features', shapes: 'features', newShapes: 'features', structures: 'structures', sets: 'structures', pools: 'structures', processors: 'structures', carvers: 'carvers', newCarvers: 'carvers', states: 'features', presets: 'presets', flats: 'presets' } as const;
export type Openable = keyof typeof OPENED;
export const opens = (kind: unknown): kind is Openable => typeof kind === 'string' && kind in OPENED;
/** Opens the file of an ID in the editor of its kind. */
export async function openFile(kind: Openable, id: string, near: vscode.Uri) {
  const uri = await fileOf(kind, id, near);
  if (uri) await vscode.commands.executeCommand(`mcsTexter.${OPENED[kind]}.edit`, uri);
}
