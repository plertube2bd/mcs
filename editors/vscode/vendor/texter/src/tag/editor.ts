/**
 * TagER: tags of a data pack (JSON in a tags folder) as the list of what is in them, beside everything the registry of
 * the tag has.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import type { FormEditorSpec } from '../forms/editor.ts';
import { t } from '../lang.ts';
import { placeOf } from './core.ts';
import type { Open } from './protocol.ts';
import { fileOf, type TagResources } from './resources.ts';

export const VIEW_TYPE = 'mcsTexter.tags';
export const isTagFile = (file: string) => !!placeOf(file);
export const tagSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.tags').get<T>(name, fallback);

export const tags = (resources: TagResources): FormEditorSpec<Open> => ({
  viewType: VIEW_TYPE,
  section: 'mcsTexter.tags',
  icon: 'tags',
  page: 'tag',
  files: '**/data/*/tags/**/*.json',
  id: (file) => { const at = placeOf(file); return at ? '#' + at.id : path.basename(file, '.json'); },
  accepts: (json) => typeof json === 'object' && json !== null && !Array.isArray(json),
  refuses: (json) => (json === null || json === undefined ? t('tag.needsValues') : undefined),
  // The texts of what all editors have are those of the enchantment editor.
  prefixes: ['enchant.', 'tag.'],
  texts: () => ({ tabTitle: t('tag.tabTitle'), removed: t('tag.removed'), removedSave: t('tag.removedSave'), notJson: t('tag.notJson'), saveFailed: t('tag.saveFailed'), askSave: (id) => t('tag.askSave', id) }),
  async receive(message, file) {
    if (message.type === 'resources') { const r = await resources.resources(file.uri, message.version); if (r) file.post(r); return; }
    if (message.type === 'pictures') { file.post(await resources.pictures(file.uri, message.version, message.ids)); return; }
    const place = placeOf(file.uri.path), uri = place && await fileOf(place, message.id);
    if (uri) await vscode.commands.executeCommand('mcsTexter.tags.edit', uri);
    else void vscode.window.showInformationMessage(t('tag.notFound', '#' + message.id));
  },
});
