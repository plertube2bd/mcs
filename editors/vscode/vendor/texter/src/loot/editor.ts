/**
 * LootER: loot tables of a data pack (JSON in a loot_table folder) as pools of entries, with the properties of the chosen
 * one, how likely each entry is, and a simulation.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import * as jsonc from 'jsonc-parser';
import type { FormEditorSpec } from '../forms/editor.ts';
import { t } from '../lang.ts';
import type { LootPictures } from './pictures.ts';
import type { Open } from './protocol.ts';

export const VIEW_TYPE = 'mcsTexter.loots';
/** Loot table files: JSON in a loot_table folder of a namespace, which was loot_tables before 1.21. */
export const LOOT_PATH = /\/data\/[^/]+\/loot_tables?\/(?:[^/]+\/)*[^/]+\.json$/i;
export const lootSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.loots').get<T>(name, fallback);

/** namespace:path of a loot table file. */
export function lootId(file: string): string {
  const m = /\/data\/([^/]+)\/loot_tables?\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  return m ? `${m[1]}:${m[2]}` : path.basename(file, '.json');
}

/** The file of a loot table in the folders that are open. */
export async function fileOf(id: string): Promise<vscode.Uri | undefined> {
  const [, namespace, name] = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/.exec(id) ?? [];
  return name ? (await vscode.workspace.findFiles(`**/data/${namespace ?? 'minecraft'}/{loot_table,loot_tables}/${name}.json`, '**/node_modules/**', 2))[0] : undefined;
}

export const loots = (pictures: LootPictures): FormEditorSpec<Open> => ({
  viewType: VIEW_TYPE,
  section: 'mcsTexter.loots',
  icon: 'loots',
  page: 'loot',
  files: '**/{loot_table,loot_tables}/**/*.json',
  id: lootId,
  accepts: (json) => typeof json === 'object' && json !== null && !Array.isArray(json),
  refuses: (json) => (json === null || json === undefined ? t('loot.needsPool') : undefined),
  // The names of conditions and functions are those of their editors.
  prefixes: ['enchant.', 'predicate.', 'modifier.', 'loot.'],
  texts: () => ({
    tabTitle: t('loot.tabTitle'), removed: t('loot.removed'), removedSave: t('loot.removedSave'), notJson: t('loot.notJson'), saveFailed: t('loot.saveFailed'),
    askSave: (id) => t('loot.askSave', id), partLost: t('loot.partLost'), partLostUnsaved: t('loot.partLostUnsaved'),
  }),
  async receive(message, file) {
    if (message.type === 'read') { file.post(await pictures.read(file.uri, message.version, message.items, message.tags, message.tables)); return; }
    // The other editors edit what is in the file.
    if (!(await file.saved())) return;
    const uri = file.uri.toString(), at = [...file.path, ...message.path];
    switch (message.type) {
      case 'editLoot': await vscode.commands.executeCommand('mcsTexter.loots.editAt', uri, at); break;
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
});
