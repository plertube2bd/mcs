/** LootER, the loot table editor, opened and saved as the other editors of Datapack EditER are. */
import * as vscode from 'vscode';
import { FormEditor } from '../forms/editor.ts';
import { conditionUri } from '../forms/part.ts';
import { onDidChangeLanguage, t } from '../lang.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { LOOT_PATH, loots, lootSetting, VIEW_TYPE } from './editor.ts';
import { LootPictures } from './pictures.ts';

export function registerLoots(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const pictures = new LootPictures();
  const editor = new FormEditor(ctx, shared.maximizer, shared.project, loots(pictures));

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
    lenses, watcher, { dispose: () => pictures.forget() },
    watcher.onDidChange(() => pictures.forget()), watcher.onDidCreate(() => pictures.forget()), watcher.onDidDelete(() => pictures.forget()),
    vscode.commands.registerCommand('mcsTexter.loots.edit', async (arg?: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !LOOT_PATH.test(uri.path)) {
        void vscode.window.showInformationMessage(t('loot.openFirst'));
        return;
      }
      await editor.open(uri);
    }),
    // A table written out in another one, at a path of a JSON file.
    vscode.commands.registerCommand('mcsTexter.loots.editAt', (file: string, path: (string | number)[]) => editor.open(conditionUri({ file: vscode.Uri.parse(file), path, root: 'loot' }))),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        if (!lootSetting('codeLens', true) || !LOOT_PATH.test(doc.uri.path)) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: t('loot.lens'), command: 'mcsTexter.loots.edit', arguments: [doc.uri] })];
      },
    }),
    onDidChangeLanguage(() => { pictures.forget(); editor.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.loots.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftFolder')) pictures.forget();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion')) void editor.versionsChanged();
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void editor.versionsChanged(); }),
  );
}
