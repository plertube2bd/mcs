/** Asks where a file goes before one is created in a data pack: no editor creates one without it. */
import * as vscode from 'vscode';
import { t } from './lang.ts';

export interface NewFile { uri: vscode.Uri; id: string; exists: boolean }
/** The ID of a file of a pack by its path from the pack, when it is in the folder that is asked for. */
export function idAt(file: string, folder: string): string | undefined {
  const m = /^data\/([a-z0-9_.-]+)\/([a-z0-9_./-]+)\.json$/.exec(file.trim());
  return m && m[2].startsWith(folder + '/') && m[2].length > folder.length + 1 && !/(^|\/)(\/|\.{1,2}(\/|$)|$)/.test(m[2]) ? `${m[1]}:${m[2].slice(folder.length + 1)}` : undefined;
}
/** `folder`: what is after the namespace, such as worldgen/feature; `id`: what is offered; `free`: it may not be there yet. Nothing when it was given up. */
export async function askFile(root: vscode.Uri, folder: string, id: string, ask: { title: string; prompt?: string; free?: boolean }): Promise<NewFile | undefined> {
  const [ns, name] = id.split(':'), value = `data/${ns}/${folder}/${name}.json`, at = (file: string) => vscode.Uri.joinPath(root, ...file.trim().split('/')), there = (uri: vscode.Uri) => vscode.workspace.fs.stat(uri).then(() => true, () => false);
  const file = await vscode.window.showInputBox({
    title: ask.title, prompt: ask.prompt ?? t('create.prompt'), value, valueSelection: [value.lastIndexOf('/') + 1, value.length - 5], ignoreFocusOut: true,
    validateInput: async (v) => (!idAt(v, folder) ? t('create.bad', `data/<namespace>/${folder}/<name>.json`) : ask.free && await there(at(v)) ? t('create.taken') : undefined),
  });
  const made = file && idAt(file, folder);
  if (!made) return undefined;
  const uri = at(file);
  return { uri, id: made, exists: await there(uri) };
}
export const writeNew = (uri: vscode.Uri, json: unknown) => vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(json, null, 2) + '\n', 'utf8'));
