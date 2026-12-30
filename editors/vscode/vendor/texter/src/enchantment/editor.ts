/**
 * EnchantER: enchantments of a data pack (JSON in an enchantment folder, Minecraft 1.21 and later) edited with
 * the forms of the item component editor, in tabs for the effects, the general values and the costs.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import type { FormEditorSpec } from '../forms/editor.ts';
import { t } from '../lang.ts';
import type { EditDescription, EditPredicate } from './protocol.ts';

export const VIEW_TYPE = 'mcsTexter.enchantments';
/** Enchantment files: JSON in an enchantment folder of a namespace. */
export const ENCHANTMENT_PATH = /\/data\/[^/]+\/enchantment\/(?:[^/]+\/)*[^/]+\.json$/i;
export const enchantSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.enchantments').get<T>(name, fallback);

/** namespace:path of an enchantment file. */
export function enchantmentId(file: string): string {
  const m = /\/data\/([^/]+)\/enchantment\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  return m ? `${m[1]}:${m[2]}` : path.basename(file, '.json');
}

export const enchantments: FormEditorSpec<EditDescription | EditPredicate> = {
  viewType: VIEW_TYPE,
  section: 'mcsTexter.enchantments',
  icon: 'enchantments',
  page: 'enchantment',
  files: '**/enchantment/**/*.json',
  id: enchantmentId,
  accepts: (json) => typeof json === 'object' && json !== null && !Array.isArray(json),
  prefixes: ['enchant.'],
  texts: () => ({
    tabTitle: t('enchant.tabTitle'), removed: t('enchant.removed'), removedSave: t('enchant.removedSave'), notJson: t('enchant.notJson'), saveFailed: t('enchant.saveFailed'),
    askSave: (id) => t('enchant.askSave', id),
  }),
  async receive(message, file) {
    if (message.type === 'editPredicate') {
      if (await file.saved()) await vscode.commands.executeCommand('mcsTexter.predicates.editAt', file.uri.toString(), message.path, message.root);
      return;
    }
    // The text component editor finds the description in the file.
    if (await file.saved()) await vscode.commands.executeCommand('mcsTexter.editTextComponentAt', file.uri.toString(), 0, Number.MAX_SAFE_INTEGER, ['description']);
  },
};
