/** ModifiER, the item modifier editor, opened and saved as the other editors of Datapack EditER are. */
import * as vscode from 'vscode';
import { FormEditor } from '../forms/editor.ts';
import { conditionUri } from '../forms/part.ts';
import { onDidChangeLanguage, t } from '../lang.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { MODIFIER_PATH, modifiers, modifierSetting, VIEW_TYPE } from './editor.ts';

export function registerModifiers(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const editor = new FormEditor(ctx, shared.maximizer, shared.project, modifiers);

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
  ctx.subscriptions.push(
    lenses,
    vscode.commands.registerCommand('mcsTexter.modifiers.edit', async (arg?: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !MODIFIER_PATH.test(uri.path)) {
        void vscode.window.showInformationMessage(t('modifier.openFirst'));
        return;
      }
      await editor.open(uri);
    }),
    // The functions inside of a function, at a path of a JSON file.
    vscode.commands.registerCommand('mcsTexter.modifiers.editAt', (file: string, path: (string | number)[], root: 'modifier' | 'functions') => editor.open(conditionUri({ file: vscode.Uri.parse(file), path, root }))),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        if (!modifierSetting('codeLens', true) || !MODIFIER_PATH.test(doc.uri.path)) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: t('modifier.lens'), command: 'mcsTexter.modifiers.edit', arguments: [doc.uri] })];
      },
    }),
    onDidChangeLanguage(() => { editor.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.modifiers.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion')) void editor.versionsChanged();
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void editor.versionsChanged(); }),
  );
}
