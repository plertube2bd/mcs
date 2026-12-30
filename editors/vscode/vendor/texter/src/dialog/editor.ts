/**
 * DialogER: dialogs of a data pack (JSON in a dialog folder) and those written out in dialog show commands, drawn as the
 * screen of the game beside the parts they are made of.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import * as jsonc from 'jsonc-parser';
import type { FormEditorSpec } from '../forms/editor.ts';
import { nodeAt, type Val } from '../item/core/value.ts';
import { t } from '../lang.ts';
import { previewFont } from '../previewFont.ts';
import { definitionsFor } from '../text/definitions.ts';
import { commandIssues } from './commands.ts';
import type { DialogPictures } from './pictures.ts';
import type { Open } from './protocol.ts';
import { dialogOnLine, needless } from './source.ts';

export const VIEW_TYPE = 'mcsTexter.dialogs';
/** Dialog files: JSON in a dialog folder of a namespace. */
export const DIALOG_PATH = /\/data\/[^/]+\/dialog\/(?:[^/]+\/)*[^/]+\.json$/i;
export const dialogSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.dialogs').get<T>(name, fallback);

/** namespace:path of a dialog file. */
export function dialogId(file: string): string {
  const m = /\/data\/([^/]+)\/dialog\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  return m ? `${m[1]}:${m[2]}` : path.basename(file, '.json');
}

/** The file of a dialog in the folders that are open. */
export async function fileOf(id: string): Promise<vscode.Uri | undefined> {
  const [, namespace, name] = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/.exec(id) ?? [];
  return name ? (await vscode.workspace.findFiles(`**/data/${namespace ?? 'minecraft'}/dialog/${name}.json`, '**/node_modules/**', 2))[0] : undefined;
}

export const dialogs = (pictures: DialogPictures, extensionUri: vscode.Uri): FormEditorSpec<Open> => ({
  viewType: VIEW_TYPE,
  section: 'mcsTexter.dialogs',
  icon: 'dialogs',
  page: 'dialog',
  files: '**/dialog/**/*.json',
  id: dialogId,
  accepts: (json) => typeof json === 'object' && json !== null && !Array.isArray(json),
  refuses: (json) => (json === null || json === undefined ? t('dialog.needsType') : undefined),
  // The texts of what all editors have are those of the enchantment editor.
  prefixes: ['enchant.', 'dialog.'],
  texts: () => ({
    tabTitle: t('dialog.tabTitle'), removed: t('dialog.removed'), removedSave: t('dialog.removedSave'), notJson: t('dialog.notJson'), saveFailed: t('dialog.saveFailed'),
    askSave: (id) => t('dialog.askSave', id), partLost: t('dialog.partLost'), partLostUnsaved: t('dialog.partLostUnsaved'),
  }),
  async receive(message, file) {
    if (message.type === 'draw') { file.post({ ...await pictures.draw(message.version, message.json, message.have, message.turn, previewFont(file.uri)), issues: commandIssues(message.json as Val, definitionsFor(extensionUri, file.uri)) }); return; }
    if (message.type === 'plainLine') {
      if (file.line === undefined) return;
      const doc = await vscode.workspace.openTextDocument(file.uri), spot = dialogOnLine(doc, file.line);
      if (!spot?.node || !needless(doc.getText(), spot, spot.node.val)) return;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(file.uri, new vscode.Range(doc.positionAt(spot.from), doc.positionAt(spot.from + 1)), '');
      if (!(await vscode.workspace.applyEdit(edit)) || !(await doc.save())) throw new Error(t('dialog.saveFailed'));
      return;
    }
    // The other editors edit what is in the file.
    if (!(await file.saved())) return;
    const uri = file.uri.toString(), at = [...file.path, ...message.path];
    if (message.type === 'editDialog') { await vscode.commands.executeCommand('mcsTexter.dialogs.editAt', uri, at, file.line); return; }
    const doc = await vscode.workspace.openTextDocument(file.uri);
    const spot = file.line === undefined ? undefined : dialogOnLine(doc, file.line);
    if (message.type === 'editText') {
      await vscode.commands.executeCommand('mcsTexter.editTextComponentAt', uri, spot?.start ?? 0, spot?.end ?? Number.MAX_SAFE_INTEGER, at);
      return;
    }
    const tree = spot ? undefined : jsonc.parseTree(doc.getText(), [], { allowTrailingComma: true });
    const found = spot?.node ? nodeAt(spot.node, at) : undefined;
    const offset = found ? (found.exact ? found.node.start : undefined) : tree && jsonc.findNodeAtLocation(tree, at)?.offset;
    if (offset !== undefined) await vscode.commands.executeCommand('mcsTexter.items.editAt', file.uri, offset + 1);
  },
});
