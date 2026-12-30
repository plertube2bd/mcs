/** TagER, the tag editor, opened and saved as the other editors of Datapack EditER are. */
import * as vscode from 'vscode';
import { FormEditor } from '../forms/editor.ts';
import { onDidChangeLanguage, t } from '../lang.ts';
import { askFile, writeNew } from '../newFile.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { isTagFile, tags, tagSetting, VIEW_TYPE } from './editor.ts';
import { folderOf, placeOf } from './core.ts';
import { versionFor } from '../text/definitions.ts';
import { FILE } from '../erLinks.ts';
import { openId } from '../openId.ts';
import { fileOf, TagResources } from './resources.ts';

/**
 * Opens a tag that another file names. One that has no file in the folders that are open gets one: it is asked where. A tag
 * with another ID begins with the one that was named in it. The ID of the tag that was opened.
 */
async function editId(registry: string, id: string, near: vscode.Uri): Promise<string | undefined> {
  // Not a tag, but what has the ID itself.
  if (registry.startsWith(FILE)) return openId(registry.slice(FILE.length), id, near);
  const [ns, name] = id.split(':'), folder = folderOf(registry, versionFor(near).version), place = { id, registry: placeOf(`/data/a/tags/${folder}/a.json`)!.registry, folder };
  const there = await fileOf(place, id);
  if (there) { await vscode.commands.executeCommand('mcsTexter.tags.edit', there); return id; }
  const pack = /^(.*?)\/data\/([^/]+)\//.exec(near.path), root = pack ? near.with({ path: pack[1] }) : vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!root) return undefined;
  // A tag of the game is left as it is, unless its own path is given.
  const made = await askFile(root, 'tags/' + folder, `${ns === 'minecraft' && pack ? pack[2] : ns}:${name}`, { title: t('create.title', '#' + id), prompt: ns === 'minecraft' ? t('tag.createPrompt', `data/minecraft/tags/${folder}/${name}.json`) : undefined });
  if (!made) return undefined;
  // One that is there already is taken as it is.
  if (!made.exists) await writeNew(made.uri, { values: made.id === id ? [] : ['#' + id] });
  await vscode.commands.executeCommand('mcsTexter.tags.edit', made.uri);
  return made.id;
}

export function registerTags(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const resources = new TagResources(ctx.extensionPath);
  const editor = new FormEditor(ctx, shared.maximizer, shared.project, tags(resources));

  // A tab that was open when VS Code was closed comes back, with its unsaved changes.
  ctx.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
    async deserializeWebviewPanel(panel, state: unknown) {
      const kept = state as { uri?: unknown; pending?: unknown; base?: unknown } | undefined;
      try {
        if (typeof kept?.uri !== 'string') throw new Error('nothing kept');
        await editor.open(vscode.Uri.parse(kept.uri), { restored: panel, pending: kept.pending, base: typeof kept.base === 'string' ? kept.base : undefined });
      } catch (e) {
        console.error(e);
        panel.dispose();
      }
    },
  }));

  const lenses = new vscode.EventEmitter<void>();
  const watcher = vscode.workspace.createFileSystemWatcher('**/assets/**/*.{json,png}');
  ctx.subscriptions.push(
    lenses, watcher, { dispose: () => resources.forget() },
    watcher.onDidChange(() => resources.forget()), watcher.onDidCreate(() => resources.forget()), watcher.onDidDelete(() => resources.forget()),
    vscode.commands.registerCommand('mcsTexter.tags.edit', async (arg?: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !isTagFile(uri.path)) {
        void vscode.window.showInformationMessage(t('tag.openFirst'));
        return;
      }
      await editor.open(uri);
    }),
    vscode.commands.registerCommand('mcsTexter.tags.editId', editId),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        if (!tagSetting('codeLens', true) || !isTagFile(doc.uri.path)) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: t('tag.lens'), command: 'mcsTexter.tags.edit', arguments: [doc.uri] })];
      },
    }),
    onDidChangeLanguage(() => { resources.forget(); editor.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.tags.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftFolder')) resources.forget();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion')) void editor.versionsChanged();
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void editor.versionsChanged(); }),
  );
}
