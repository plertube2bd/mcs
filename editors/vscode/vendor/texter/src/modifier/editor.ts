/**
 * ModifiER: item modifiers of a data pack (JSON in an item_modifier folder) as the list of functions they apply, with
 * the forms of the item component editor.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import * as jsonc from 'jsonc-parser';
import type { FormEditorSpec } from '../forms/editor.ts';
import { t } from '../lang.ts';
import type { Open } from './protocol.ts';

export const VIEW_TYPE = 'mcsTexter.modifiers';
/** Item modifier files: JSON in an item_modifier folder of a namespace, which was item_modifiers before 1.21. */
export const MODIFIER_PATH = /\/data\/[^/]+\/item_modifiers?\/(?:[^/]+\/)*[^/]+\.json$/i;
export const modifierSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.modifiers').get<T>(name, fallback);

/** namespace:path of an item modifier file. */
export function modifierId(file: string): string {
  const m = /\/data\/([^/]+)\/item_modifiers?\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  return m ? `${m[1]}:${m[2]}` : path.basename(file, '.json');
}

/** The file of an item modifier in the folders that are open. */
async function fileOf(id: string): Promise<vscode.Uri | undefined> {
  const [, namespace, name] = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/.exec(id) ?? [];
  if (!name) return undefined;
  return (await vscode.workspace.findFiles(`**/data/${namespace ?? 'minecraft'}/{item_modifier,item_modifiers}/${name}.json`, '**/node_modules/**', 2))[0];
}

export const modifiers: FormEditorSpec<Open> = {
  viewType: VIEW_TYPE,
  section: 'mcsTexter.modifiers',
  icon: 'modifiers',
  page: 'modifier',
  files: '**/{item_modifier,item_modifiers}/**/*.json',
  id: modifierId,
  accepts: (json) => typeof json === 'object' && json !== null,
  refuses: (json) => (json === null || json === undefined ? t('modifier.needsOne') : undefined),
  // The texts of what all editors have are those of the enchantment editor.
  prefixes: ['enchant.', 'modifier.'],
  texts: () => ({
    tabTitle: t('modifier.tabTitle'), removed: t('modifier.removed'), removedSave: t('modifier.removedSave'), notJson: t('modifier.notJson'), saveFailed: t('modifier.saveFailed'),
    askSave: (id) => t('modifier.askSave', id), partLost: t('modifier.partLost'), partLostUnsaved: t('modifier.partLostUnsaved'),
  }),
  async receive(message, file) {
    if (message.type === 'openModifier') {
      const uri = await fileOf(message.id);
      if (uri) await vscode.commands.executeCommand('mcsTexter.modifiers.edit', uri);
      else void vscode.window.showInformationMessage(t('modifier.notFound', message.id));
      return;
    }
    // The other editors edit what is in the file.
    if (!(await file.saved())) return;
    const uri = file.uri.toString(), at = [...file.path, ...message.path];
    switch (message.type) {
      case 'editProvider': await vscode.commands.executeCommand('mcsTexter.editProviderAt', uri, at, message.kind); break;
      case 'editPredicate': await vscode.commands.executeCommand('mcsTexter.predicates.editAt', uri, at, message.root); break;
      case 'editModifier': await vscode.commands.executeCommand('mcsTexter.modifiers.editAt', uri, at, message.root); break;
      case 'editText': await vscode.commands.executeCommand('mcsTexter.editTextComponentAt', uri, 0, Number.MAX_SAFE_INTEGER, at); break;
      case 'editComponents': {
        // Found by the function that has them.
        const tree = jsonc.parseTree((await vscode.workspace.openTextDocument(file.uri)).getText(), [], { allowTrailingComma: true });
        const owner = tree && jsonc.findNodeAtLocation(tree, at.slice(0, -1));
        if (owner) await vscode.commands.executeCommand('mcsTexter.items.editAt', file.uri, owner.offset + 1);
      }
    }
  },
};
