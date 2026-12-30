/** DialogER, the dialog editor, opened and saved as the other editors of Datapack EditER are. */
import * as vscode from 'vscode';
import { commandSources } from '../computer/commandSource.ts';
import { FormEditor } from '../forms/editor.ts';
import { conditionUri } from '../forms/part.ts';
import { toSnbt, type Val } from '../item/core/value.ts';
import { onDidChangeLanguage, t } from '../lang.ts';
import { affectsPreviewFont } from '../previewFont.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { newDialog } from './core.ts';
import { DIALOG_PATH, dialogs, dialogSetting, fileOf, VIEW_TYPE } from './editor.ts';
import { dialogsIn } from './locate.ts';
import { DialogPictures } from './pictures.ts';
import { dialogOnLine, dialogSource } from './source.ts';

const FUNCTION = /\.mcfunction$/i;

export function registerDialogs(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  commandSources.dialog = dialogSource;
  const pictures = new DialogPictures();
  const editor = new FormEditor(ctx, shared.maximizer, shared.project, dialogs(pictures, ctx.extensionUri));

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

  /** The dialog of the command on a line: written out, by the ID of its file, or not there yet. */
  async function openLine(uri: vscode.Uri, line: number): Promise<boolean> {
    const doc = await vscode.workspace.openTextDocument(uri);
    let spot = dialogOnLine(doc, line);
    if (!spot) return false;
    if (spot.id) {
      const file = await fileOf(spot.id);
      if (file) await editor.open(file); else void vscode.window.showInformationMessage(t('dialog.notFound', spot.id));
      return true;
    }
    if (!spot.node) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(doc.positionAt(spot.end), doc.positionAt(spot.end)), ' ' + toSnbt(newDialog('notice', t('dialog.newTitle'), t('dialog.newButton')) as Val));
      if (!(await vscode.workspace.applyEdit(edit))) return true;
      spot = dialogOnLine(doc, line);
    }
    if (!spot?.node || spot.broken) { void vscode.window.showInformationMessage(t('dialog.broken')); return true; }
    const at = doc.positionAt(spot.from).line;
    await editor.open(conditionUri({ file: uri, path: [], root: 'dialog', line: at, lineText: doc.lineAt(at).text }));
    return true;
  }

  const lenses = new vscode.EventEmitter<void>();
  const watcher = vscode.workspace.createFileSystemWatcher('**/assets/**/*.{json,png}');
  ctx.subscriptions.push(
    lenses, watcher, { dispose: () => pictures.forget() },
    watcher.onDidChange(() => pictures.forget()), watcher.onDidCreate(() => pictures.forget()), watcher.onDidDelete(() => pictures.forget()),
    vscode.commands.registerCommand('mcsTexter.dialogs.edit', async (arg?: unknown, line?: unknown) => {
      const active = vscode.window.activeTextEditor;
      const uri = arg instanceof vscode.Uri ? arg : active?.document.uri;
      if (uri && DIALOG_PATH.test(uri.path)) { await editor.open(uri); return; }
      const at = typeof line === 'number' ? line : active && uri?.toString() === active.document.uri.toString() ? active.selection.active.line : undefined;
      if (uri && FUNCTION.test(uri.path) && at !== undefined && (await openLine(uri, at))) return;
      void vscode.window.showInformationMessage(t('dialog.openFirst'));
    }),
    // A dialog inside of another one, at a path of a JSON file or of the dialog of a command.
    vscode.commands.registerCommand('mcsTexter.dialogs.editAt', async (file: string, path: (string | number)[], line?: number) => {
      const uri = vscode.Uri.parse(file);
      const lineText = line === undefined ? undefined : (await vscode.workspace.openTextDocument(uri)).lineAt(line).text;
      await editor.open(conditionUri({ file: uri, path, root: 'dialog', line, lineText }));
    }),
    vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }, { language: 'mcfunction' }, { pattern: '**/*.mcfunction' }], {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses(doc) {
        if (!dialogSetting('codeLens', true)) return [];
        const lens = (line: number, title: string, ...more: number[]) => new vscode.CodeLens(new vscode.Range(line, 0, line, 0), { title, command: 'mcsTexter.dialogs.edit', arguments: [doc.uri, ...more] });
        if (DIALOG_PATH.test(doc.uri.path)) return [lens(0, t('dialog.lens'))];
        if (!FUNCTION.test(doc.uri.path)) return [];
        return dialogsIn(doc.getText()).filter((s) => !s.broken).map((s) => { const line = doc.positionAt(s.from).line; return lens(line, s.node || s.id ? t('dialog.lens') : t('dialog.lensNew'), line); });
      },
    }),
    onDidChangeLanguage(() => { pictures.forget(); editor.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.dialogs.codeLens')) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftFolder')) pictures.forget();
      if (affectsPreviewFont(e) || e.affectsConfiguration('mcsTexter.minecraftVersion')) void editor.versionsChanged();
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) void editor.versionsChanged(); }),
  );
}
