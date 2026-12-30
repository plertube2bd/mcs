/** The tags that decide where the game shows or uses a file, such as those of world presets and timelines. */
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { full } from '../item/core/data.ts';
import { isObj, type Val } from '../item/core/value.ts';
import { t } from '../lang.ts';
import { askFile, writeNew } from '../newFile.ts';

/** Puts a file into a tag of its data pack, or takes it out: in the tag that is there, or a new one where one says. */
export async function listIn(near: vscode.Uri, registry: string, tag: string, id: string, on: boolean) {
  const pack = /^(.*?)\/data\/[^/]+\//.exec(near.path)?.[1], [ns, name] = full(tag).split(':');
  if (pack === undefined || !['worldgen/world_preset', 'worldgen/flat_level_generator_preset', 'timeline'].includes(registry)) return;
  const root = near.with({ path: pack }), folder = `tags/${registry}`;
  let uri = near.with({ path: `${pack}/data/${ns}/${folder}/${name}.json` });
  if (!await vscode.workspace.fs.stat(uri).then(() => true, () => false)) {
    if (!on) return;
    const made = await askFile(root, folder, `${ns}:${name}`, { title: t('create.title', '#' + full(tag)), prompt: registry === 'timeline' ? t('timeline.tagPrompt') : t('preset.tagPrompt') });
    if (!made) return;
    if (!made.exists) { await writeNew(made.uri, { values: [id] }); return; }
    uri = made.uri;
  }
  // As it is written there, also what is not saved yet.
  const doc = await vscode.workspace.openTextDocument(uri), text = doc.getText(), json = jsonc.parse(text, [], { allowTrailingComma: true }) as Val | undefined, values = isObj(json) && Array.isArray(json.values) ? json.values : [];
  const at = values.findIndex((v) => full(String(isObj(v) ? v.id : v)) === id);
  if (on ? at >= 0 : at < 0) return;
  const edits = jsonc.modify(text, on ? (values.length ? ['values', values.length] : ['values']) : ['values', at], on ? (values.length ? id : [id]) : undefined, { formattingOptions: { insertSpaces: !/^\t/m.test(text), tabSize: /^( +)\S/m.exec(text)?.[1].length ?? 2 }, isArrayInsertion: on && values.length > 0 });
  await vscode.workspace.fs.writeFile(uri, Buffer.from(jsonc.applyEdits(text, edits), 'utf8'));
}
