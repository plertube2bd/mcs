/** PredicatER, the predicate editor, opened and saved as the other editors of Datapack EditER are. */
import * as vscode from 'vscode';
import { FormEditor } from '../forms/editor.ts';
import { conditionUri, type ConditionRoot } from '../forms/part.ts';
import { onDidChangeLanguage, t } from '../lang.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { PREDICATE_PATH, predicates, predicateSetting, VIEW_TYPE } from './editor.ts';

export function registerPredicates(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const editor = new FormEditor(ctx, shared.maximizer, shared.project, predicates);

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
    vscode.commands.registerCommand('mcsTexter.predicates.edit', async (arg?: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
      if (!uri || !PREDICATE_PATH.test(uri.path)) {
        void vscode.window.showInformationMessage(t('predicate.openFirst'));
        return;
      }
      await editor.open(uri);
    }),
    // From the other editors: a condition at a path of a JSON file, or of the provider of a compute command, or of the components of an item in a command.
    vscode.commands.registerCommand('mcsTexter.predicates.editAt', (file: string, path: (string | number)[], root: ConditionRoot, line?: number, item?: number) => editor.open(conditionUri({ file: vscode.Uri.parse(file), path, root, line, item }))),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        if (!predicateSetting('codeLens', true) || !PREDICATE_PATH.test(doc.uri.path)) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: t('predicate.lens'), command: 'mcsTexter.predicates.edit', arguments: [doc.uri] })];
      },
    }),
    onDidChangeLanguage(() => { editor.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.predicates.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion')) void editor.versionsChanged();
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void editor.versionsChanged(); }),
  );
}
