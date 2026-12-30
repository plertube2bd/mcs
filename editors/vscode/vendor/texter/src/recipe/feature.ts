/**
 * The recipe editor: crafting recipes on a crafting table. It came from RecipER and is now part of
 * Datapack EditER, opened and saved as the text component editor is.
 */
import * as vscode from 'vscode';
import { onDidChangeLanguage, t, textsFor } from '../lang.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import type { Maximizer } from '../text/maximize.ts';
import { RecipeEditorProvider, recipeSetting, VIEW_TYPE, type OpenMode } from './editor.ts';
import { RECIPE_PATH } from './recipe.ts';
import { setTexts } from './texts.ts';

const useLanguage = () => { const x = textsFor('recipe.'); setTexts(x.lang, x.own, x.english); };

export function registerRecipes(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  useLanguage();
  const recipes = new RecipeEditorProvider(ctx, shared.maximizer, shared.project);

  // A tab that was open when VS Code was closed comes back, with its unsaved changes.
  ctx.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
    async deserializeWebviewPanel(panel, state: unknown) {
      const kept = state as { uri?: unknown; pending?: unknown; base?: unknown } | undefined;
      try {
        if (typeof kept?.uri !== 'string') throw new Error('nothing kept');
        await recipes.open(vscode.Uri.parse(kept.uri), { restored: panel, pending: kept.pending, base: typeof kept.base === 'string' ? kept.base : undefined });
      } catch (e) {
        console.error(e);
        // Nothing to show: an empty tab would only be in the way.
        panel.dispose();
      }
    },
  }));

  const open = (mode: OpenMode) => async (arg?: unknown) => {
    const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
    if (!uri || !RECIPE_PATH.test(uri.path)) {
      void vscode.window.showInformationMessage(t('recipe.openRecipeFirst'));
      return;
    }
    await recipes.open(uri, { mode });
  };
  const lenses = new vscode.EventEmitter<void>();
  ctx.subscriptions.push(
    lenses,
    vscode.commands.registerCommand('mcsTexter.recipes.edit', open('default')),
    vscode.commands.registerCommand('mcsTexter.recipes.editBeside', open('beside')),
    vscode.commands.registerCommand('mcsTexter.recipes.editWindow', open('window')),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        // RecipER, while it is installed, puts its own above the same files: one is enough.
        if (!recipeSetting('codeLens', true) || !RECIPE_PATH.test(doc.uri.path) || reciper()) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: t('recipe.lens'), command: 'mcsTexter.recipes.edit', arguments: [doc.uri] })];
      },
    }),
    onDidChangeLanguage(() => { useLanguage(); recipes.forgetPictures(); recipes.reloadAll(); lenses.fire(); }),
    vscode.extensions.onDidChange(() => lenses.fire()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.recipes.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.shortcuts')) recipes.shortcutsChanged();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion') || e.affectsConfiguration('mcsTexter.minecraftFolder')) {
        recipes.forgetPictures();
        void recipes.versionsChanged();
      }
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void recipes.versionsChanged(); }),
  );
  void askToRemoveReciper();
}

/** RecipER on its own would do everything twice (CodeLens, the command, …). */
const RECIPER = ['reciper-local.reciper', 'ddavid050a.reciper'];
/** The ID of RecipER when it is installed. */
const reciper = () => RECIPER.find((x) => vscode.extensions?.getExtension(x));
async function askToRemoveReciper() {
  const id = reciper();
  if (!id) return;
  const uninstall: vscode.MessageItem = { title: t('recipe.uninstallReciper') };
  const answer = await vscode.window.showInformationMessage(t('recipe.reciperIsPartOf'), uninstall);
  if (answer === uninstall) await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', id).then(undefined, console.error);
}
