/**
 * EnchantER, the enchantment editor: enchantments of a data pack edited with forms, opened and saved as the
 * other editors of Datapack EditER are.
 */
import * as vscode from 'vscode';
import { onDidChangeLanguage, t } from '../lang.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { FormEditor } from '../forms/editor.ts';
import { ENCHANTMENT_PATH, enchantments, enchantSetting, VIEW_TYPE } from './editor.ts';

export function registerEnchantments(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const editor = new FormEditor(ctx, shared.maximizer, shared.project, enchantments);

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
    vscode.commands.registerCommand('mcsTexter.enchantments.edit', async (arg?: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !ENCHANTMENT_PATH.test(uri.path)) {
        void vscode.window.showInformationMessage(t('enchant.openEnchantmentFirst'));
        return;
      }
      await editor.open(uri);
    }),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        if (!enchantSetting('codeLens', true) || !ENCHANTMENT_PATH.test(doc.uri.path)) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: t('enchant.lens'), command: 'mcsTexter.enchantments.edit', arguments: [doc.uri] })];
      },
    }),
    onDidChangeLanguage(() => { editor.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.enchantments.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion')) void editor.versionsChanged();
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void editor.versionsChanged(); }),
  );
}
