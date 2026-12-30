/**
 * PredicatER: predicates of a data pack (JSON in a predicate folder) as a tree of conditions, with the form of the
 * chosen one beside it.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import * as jsonc from 'jsonc-parser';
import type { FormEditorSpec } from '../forms/editor.ts';
import { t } from '../lang.ts';
import type { EditComponents, EditPart, EditProvider } from './protocol.ts';

export const VIEW_TYPE = 'mcsTexter.predicates';
/** Predicate files: JSON in a predicate folder of a namespace, which was predicates before 1.21. */
export const PREDICATE_PATH = /\/data\/[^/]+\/predicates?\/(?:[^/]+\/)*[^/]+\.json$/i;
export const predicateSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.predicates').get<T>(name, fallback);

/** namespace:path of a predicate file. */
export function predicateId(file: string): string {
  const m = /\/data\/([^/]+)\/predicates?\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  return m ? `${m[1]}:${m[2]}` : path.basename(file, '.json');
}

/** The file of a predicate in the folders that are open. */
async function fileOf(id: string): Promise<vscode.Uri | undefined> {
  const [, namespace, name] = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/.exec(id) ?? [];
  if (!name) return undefined;
  const found = await vscode.workspace.findFiles(`**/data/${namespace ?? 'minecraft'}/{predicate,predicates}/${name}.json`, '**/node_modules/**', 2);
  return found[0];
}

export const predicates: FormEditorSpec<EditProvider | EditComponents | EditPart> = {
  viewType: VIEW_TYPE,
  section: 'mcsTexter.predicates',
  icon: 'predicates',
  page: 'predicate',
  files: '**/{predicate,predicates}/**/*.json',
  id: predicateId,
  // Before 26.3, a predicate may be a list of conditions.
  accepts: (json) => typeof json === 'object' && json !== null,
  refuses: (json) => (json === null || json === undefined ? t('predicate.needsOne') : undefined),
  // The texts of what all editors have are those of the enchantment editor.
  prefixes: ['enchant.', 'predicate.'],
  texts: () => ({
    tabTitle: t('predicate.tabTitle'), removed: t('predicate.removed'), removedSave: t('predicate.removedSave'), notJson: t('predicate.notJson'), saveFailed: t('predicate.saveFailed'),
    askSave: (id) => t('predicate.askSave', id), partLost: t('predicate.partLost'), partLostUnsaved: t('predicate.partLostUnsaved'),
  }),
  async receive(message, file) {
    if (message.type === 'editProvider') {
      // The calculator edits what is in the file.
      if (await file.saved()) await vscode.commands.executeCommand('mcsTexter.editProviderAt', file.uri.toString(), [...file.path, ...message.path], message.kind);
      return;
    }
    if (message.type === 'editPart') {
      if (await file.saved()) await vscode.commands.executeCommand('mcsTexter.predicates.editAt', file.uri.toString(), [...file.path, ...message.path], 'components', file.line, file.item);
      return;
    }
    if (message.type === 'editComponents') {
      if (!(await file.saved())) return;
      // Found by the object that has them.
      const tree = jsonc.parseTree((await vscode.workspace.openTextDocument(file.uri)).getText(), [], { allowTrailingComma: true });
      const owner = tree && jsonc.findNodeAtLocation(tree, [...file.path, ...message.path.slice(0, -1)]);
      if (owner) await vscode.commands.executeCommand('mcsTexter.items.editAt', file.uri, owner.offset + 1);
      return;
    }
    const { id } = message;
    const uri = await fileOf(id);
    if (uri) await vscode.commands.executeCommand('mcsTexter.predicates.edit', uri);
    else void vscode.window.showInformationMessage(t('predicate.notFound', id));
  },
};
