/** FiltER: the filter of a pack.mcmeta, as the kinds of files of the game it hides beside the rules there are. */
import * as vscode from 'vscode';
import type { RegistryFile } from '../extraRegistries.ts';
import type { FormEditorSpec } from '../forms/editor.ts';
import { t } from '../lang.ts';
import type { Kind, Version } from './core.ts';
import type { Asked } from './protocol.ts';

export const VIEW_TYPE = 'mcsTexter.filters';

export const filters = (game: { versions(): Promise<Version[]>; lists(): Promise<RegistryFile>; kindOf(uri: vscode.Uri): Promise<Kind | undefined>; idsOf(version: string, list: string): Promise<string[] | undefined> }): FormEditorSpec<Asked> => ({
  viewType: VIEW_TYPE,
  section: 'mcsTexter.filters',
  icon: 'filters',
  page: 'filter',
  files: '**/pack.mcmeta',
  // The folder of the pack tells more than the name all of these files have.
  id: (path) => path.split('/').at(-2) || 'pack.mcmeta',
  accepts: (json) => typeof json === 'object' && json !== null && !Array.isArray(json),
  // The texts of what all editors have are those of the enchantment editor.
  prefixes: ['enchant.', 'pack.', 'filter.'],
  texts: () => ({ tabTitle: t('filter.tabTitle'), removed: t('filter.removed'), removedSave: t('filter.removedSave'), notJson: t('filter.notJson'), saveFailed: t('filter.saveFailed'), askSave: (id) => t('filter.askSave', id) }),
  async receive(message, file) {
    if (message.type === 'about') file.post({ type: 'about', kind: await game.kindOf(file.uri), versions: await game.versions(), lists: await game.lists() });
    else if (message.type === 'files') file.post({ type: 'files', version: message.version, list: message.list, ids: await game.idsOf(message.version, message.list) });
    else if (await file.saved()) await vscode.commands.executeCommand('mcsTexter.pack.autoFill', file.uri);
  },
});
