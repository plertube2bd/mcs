/** Opens the file of an ID that another file names, in the editor of its kind. */
import * as vscode from 'vscode';
import { foldersOf, LINKS } from './erLinks.ts';
import { t } from './lang.ts';
import { askFile, writeNew } from './newFile.ts';
import { versionFor } from './text/definitions.ts';
import { compareVersions } from './text/versions.ts';
import { gameFor } from './world/models.ts';

/** One of the game is copied first, where one says; one that is nowhere is begun. The ID of what was opened, which is another one then. */
export async function openId(registry: string, id: string, near: vscode.Uri): Promise<string | undefined> {
  const link = LINKS[registry], [ns, name] = id.split(':'), { version } = versionFor(near), folders = foldersOf(registry, compareVersions(version, '1.21') < 0);
  if (!link || !name) return undefined;
  const open = (uri: vscode.Uri) => vscode.commands.executeCommand(`mcsTexter.${link.section}.edit`, uri), there = (uri: vscode.Uri) => vscode.workspace.fs.stat(uri).then(() => true, () => false);
  const pack = /^(.*?)\/data\/([^/]+)\//.exec(near.path);
  // That of the same data pack goes before those of others.
  for (const f of pack ? folders : []) { const own = near.with({ path: `${pack![1]}/data/${ns}/${f}/${name}.json` }); if (await there(own)) { await open(own); return id; } }
  for (const f of folders) { const other = (await vscode.workspace.findFiles(`**/data/${ns}/${f}/${name}.json`, '**/{node_modules,.git}/**', 1))[0]; if (other) { await open(other); return id; } }
  const root = pack ? near.with({ path: pack[1] }) : vscode.workspace.workspaceFolders?.[0]?.uri, game = ns === 'minecraft' ? await gameFor(version) : undefined;
  let json: unknown;
  for (const f of game ? folders : []) { const bytes = await game!.bytes(`data/${ns}/${f}/${name}.json`); if (bytes) { json = JSON.parse(bytes.toString('utf8')); break; } }
  if (!root || (json === undefined && (ns === 'minecraft' || !link.blank))) { void vscode.window.showInformationMessage(t('create.noFile', id)); return undefined; }
  const made = await askFile(root, folders[0], json === undefined ? id : `${pack && pack[2] !== 'minecraft' ? pack[2] : 'example'}:${name}`, { title: t('create.title', id), prompt: json === undefined ? undefined : t('create.copyPrompt', id) });
  if (!made) return undefined;
  if (!made.exists) { if (json === undefined) await vscode.workspace.fs.writeFile(made.uri, new Uint8Array()); else await writeNew(made.uri, json); }
  await open(made.uri);
  return made.id;
}
