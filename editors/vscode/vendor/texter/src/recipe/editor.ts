import * as vscode from 'vscode';
import { lockActiveGroup } from '../groupLock.ts';
import { randomBytes } from 'node:crypto';
import { editorColumn } from '../editorTabs.ts';
import { htmlLang, language, t, textsFor } from '../lang.ts';
import { editJson } from '../computer/jsonEdit.ts';
import { complete, listCompletions, NO_DATA } from '../text/complete.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { compareVersions } from '../text/versions.ts';
import { GameData, type RawData } from '../item/core/data.ts';
import * as fs from 'node:fs/promises';
import { namespacedIds } from '../namespacedIds.ts';
import { attachTabIcon } from '../tabIcons.ts';
import * as jsonc from 'jsonc-parser';
import { definitionsFor, setVersion, versionFor } from '../text/definitions.ts';
import { maximizeDelay, type Maximizer } from '../text/maximize.ts';
import { shortcuts } from '../text/panel.ts';
import { datapackOf, RecipePictures } from './pictures.ts';
import type { FileState, ToExtension, ToPage } from './protocol.ts';
import { readFile } from './types.ts';
import { tr } from './texts.ts';

export const VIEW_TYPE = 'mcsTexter.recipes';

/** One open recipe file. */
class RecipeDocument {
  panel!: vscode.WebviewPanel;
  closed = false;
  refreshIcon?: () => void;
  /** The recipe as the page has it, while it differs from the file. */
  pending: unknown;
  dirty = false;
  /** The file changed while there were unsaved changes: saving replaces that change. */
  conflict = false;
  /** The text of the file the unsaved changes started from. */
  base = '';
  file: FileState = { text: '', empty: true, file: '', version: '', versionNote: '', choice: { setting: 'Auto', auto: { version: '', fromPack: false } }, namespacedIds: true };
  constructor(public uri: vscode.Uri) {}
  get title() { return `${this.uri.path.split('/').pop()} - ${t('recipe.title')}`; }
}

async function readText(uri: vscode.Uri): Promise<string | undefined> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  try { return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'); } catch { return undefined; }
}

export type OpenMode = 'default' | 'beside' | 'window';
export const recipeSetting = <T>(name: 'openIn' | 'codeLens', fallback: T) => vscode.workspace.getConfiguration('mcsTexter.recipes').get<T>(name, fallback);

/**
 * Opens recipes the way the text component editor opens its components: in the window it shares with
 * the other editors, a new maximized one if there is none. Changes stay in the editor until Ctrl+S, and
 * closing it with unsaved changes asks whether to save them.
 */
export class RecipeEditorProvider {
  private readonly docs = new Map<string, RecipeDocument>();
  private readonly pictures = new RecipePictures();
  private questions: Promise<void> = Promise.resolve();

  constructor(private readonly ctx: vscode.ExtensionContext, private readonly maximizer: Maximizer, private readonly project: ProjectIndex) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.json');
    ctx.subscriptions.push(
      watcher,
      watcher.onDidChange((u) => { this.groups = undefined; void this.fileChanged(u); }),
      watcher.onDidCreate((u) => { this.tags.clear(); this.groups = undefined; void this.fileChanged(u); }),
      watcher.onDidDelete((u) => { this.tags.clear(); this.groups = undefined; void this.fileChanged(u); }),
      vscode.workspace.onDidChangeTextDocument((e) => { if (e.contentChanges.length) void this.fileChanged(e.document.uri); }),
      // Renamed or moved: the editor goes along.
      vscode.workspace.onDidRenameFiles((e) => {
        for (const { oldUri, newUri } of e.files) {
          const d = this.docs.get(oldUri.toString());
          if (!d) continue;
          this.docs.delete(oldUri.toString());
          d.uri = newUri;
          this.docs.set(newUri.toString(), d);
          this.setTitle(d);
          d.refreshIcon?.();
          void this.fileChanged(newUri);
        }
      }),
      { dispose: () => this.pictures.forget() },
    );
  }

  async open(uri: vscode.Uri, opts: { mode?: OpenMode; restored?: vscode.WebviewPanel; pending?: unknown; base?: string } = {}) {
    const key = uri.toString();
    const existing = this.docs.get(key);
    if (existing && !existing.closed) {
      opts.restored?.dispose();
      existing.panel.reveal(undefined, false);
      return;
    }
    const mode = opts.mode ?? 'default';
    const inWindow = mode === 'window' || (mode === 'default' && recipeSetting('openIn', 'window') === 'window');
    // Beside the other editors, in their window, unless another place was asked for.
    const shared = opts.restored || mode !== 'default' ? undefined : editorColumn();
    const newWindow = !opts.restored && shared === undefined && inWindow;

    const doc = new RecipeDocument(uri);
    await this.load(doc);
    if (opts.pending !== undefined) {
      doc.pending = opts.pending;
      doc.dirty = true;
      doc.base = opts.base ?? doc.file.text;
      // Kept from before a restart: the file may have been changed since.
      doc.conflict = doc.base !== doc.file.text;
    }

    const column = shared ?? (newWindow ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside);
    const options = { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, 'dist')] };
    const panel = opts.restored ?? vscode.window.createWebviewPanel(VIEW_TYPE, doc.title, { viewColumn: column, preserveFocus: false }, options);
    if (opts.restored) panel.webview.options = options;
    doc.panel = panel;
    this.docs.set(key, doc);
    this.setTitle(doc);
    doc.refreshIcon = attachTabIcon(panel, 'recipes', () => doc.uri);
    panel.webview.html = this.html(panel.webview);
    panel.webview.onDidReceiveMessage((m: ToExtension) => this.receive(doc, m));
    panel.onDidDispose(() => {
      doc.closed = true;
      if (this.docs.get(doc.uri.toString()) === doc) this.docs.delete(doc.uri.toString());
      // As the text component editor does: ask after the tab is gone, one question at a time.
      if (doc.dirty) this.questions = this.questions.then(() => this.askToSave(doc)).catch(console.error);
    });

    if (shared !== undefined) {
      panel.reveal(shared, false);
      if (inWindow) this.maximizer.maximize(doc.title);
    } else if (newWindow) {
      this.maximizer.windowOpening(maximizeDelay());
      await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow').then(undefined, () => undefined);
      // The window belongs to the editors, as that of the text component editor does.
      await lockActiveGroup();
      this.maximizer.maximize(doc.title);
    }
  }

  /** Reads the file into doc.file. */
  private async load(doc: RecipeDocument) {
    const text = await readText(doc.uri);
    const choice = versionFor(doc.uri);
    const versionNote = choice.setting !== 'Auto' ? tr('recipe.versionFromSetting') : choice.auto.fromPack ? tr('recipe.versionFromPack') : tr('recipe.versionNewest');
    const base = { text: text ?? '', file: vscode.workspace.asRelativePath(doc.uri), version: choice.version, versionNote, choice: { setting: choice.setting, auto: choice.auto }, namespacedIds: namespacedIds() };
    if (text === undefined) { doc.file = { ...base, empty: false, error: tr('recipe.removed') }; return; }
    if (!text.trim()) { doc.file = { ...base, empty: true }; return; }
    try {
      doc.file = { ...base, empty: false, saved: readFile(text) };
    } catch (e) {
      doc.file = { ...base, empty: false, error: (e as Error).message };
    }
  }

  private setTitle(doc: RecipeDocument) {
    if (!doc.closed) doc.panel.title = (doc.dirty ? '● ' : '') + doc.title;
  }

  private post(doc: RecipeDocument, m: ToPage) {
    if (!doc.closed) void doc.panel.webview.postMessage(m);
  }

  private async receive(doc: RecipeDocument, m: ToExtension) {
    switch (m.type) {
      case 'ready':
        this.post(doc, { type: 'init', uri: doc.uri.toString(), texts: textsFor('recipe.'), shortcuts: shortcuts(), pending: doc.dirty ? doc.pending : undefined, conflict: doc.conflict, outputLines: this.ctx.globalState.get<number>('recipeOutputLines'), ...doc.file });
        break;
      case 'dirty':
        if (m.dirty && !doc.dirty) doc.base = doc.file.text;
        doc.dirty = m.dirty;
        doc.pending = m.dirty ? m.recipe : undefined;
        if (!m.dirty) doc.conflict = false;
        this.setTitle(doc);
        break;
      case 'save':
        await this.save(doc);
        break;
      case 'pictures':
        try {
          const found = await this.pictures.draw(doc.file.version, doc.uri.scheme === 'file' ? datapackOf(doc.uri.fsPath) : undefined, m.values.slice(0, 60).map(String), (m.gui ?? []).slice(0, 4).map(String));
          this.post(doc, { type: 'pictures', ...found });
        } catch (e) {
          console.error(e);
        }
        break;
      case 'complete': {
        if (m.question.context.type === 'recipeField') {
          const list = await this.fieldChoices(doc, m.question.context);
          this.post(doc, { type: 'completions', id: m.id, answer: { items: listCompletions(list, String(m.question.text), Number(m.question.cursor), namespacedIds()) } });
          break;
        }
        // As the text component editor completes its fields, with the items and item tags of this version.
        const definitions = definitionsFor(this.ctx.extensionUri, doc.uri).definitions;
        const data = { ...NO_DATA, version: definitions.version, ids: definitions.ids ?? {}, itemTags: await this.itemTags(doc.file.version), namespaced: namespacedIds() };
        const { context, text, cursor } = m.question;
        this.post(doc, { type: 'completions', id: m.id, answer: { items: complete(context, String(text), Number(cursor), data) } });
        break;
      }
      case 'version':
        await setVersion(doc.uri, m.version).then(undefined, (e) => vscode.window.showErrorMessage(String(e instanceof Error ? e.message : e)));
        // Shows what it is now, whether that worked or not.
        await this.versionsChanged();
        break;
      case 'editResult':
        await this.editResult(doc, m.path.map(String));
        break;
      case 'editTag': {
        const id = await vscode.commands.executeCommand<string | undefined>('mcsTexter.tags.editId', 'item', m.id, doc.uri);
        if (id && id !== m.id) this.post(doc, { type: 'tagNamed', place: m.place, from: m.id, id });
        break;
      }
      case 'showSource': {
        const visible = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === doc.uri.toString());
        await vscode.window.showTextDocument(doc.uri, { preview: false, viewColumn: visible?.viewColumn ?? vscode.ViewColumn.One });
        break;
      }
      case 'outputLines':
        // Kept for every recipe, as the text component editor keeps the height of its output.
        await this.ctx.globalState.update('recipeOutputLines', m.lines);
        for (const d of this.docs.values()) if (d !== doc) this.post(d, { type: 'outputLines', lines: m.lines });
        break;
      case 'copy':
        await vscode.env.clipboard.writeText(String(m.text));
        this.post(doc, { type: 'copied' });
        break;
    }
  }

  /**
   * The item component editor on the result. It writes into the file at once, so unsaved changes are saved
   * first; this editor then follows the file.
   */
  private async editResult(doc: RecipeDocument, path: string[]) {
    if (doc.dirty && !(await this.save(doc))) return;
    const td = await vscode.workspace.openTextDocument(doc.uri);
    const tree = jsonc.parseTree(td.getText());
    const node = tree && jsonc.findNodeAtLocation(tree, path);
    if (!node || node.type !== 'object') { void vscode.window.showInformationMessage(tr('recipe.noComponentsHere')); return; }
    await vscode.commands.executeCommand('mcsTexter.items.editAt', doc.uri, node.offset + 1);
  }

  /** Groups of the recipes of the workspace, kept until a JSON file changes. */
  private groups?: Promise<string[]>;
  /** The registries of the item component editor, for potions. */
  private registries?: RawData['registries'];

  /** What a field of a recipe can be: the groups of the workspace, IDs of a registry of the version, potions. */
  private async fieldChoices(doc: RecipeDocument, c: { field: string; registry?: string }): Promise<string[]> {
    if (c.field === 'group') {
      this.groups ??= (async () => {
        const out = new Set<string>();
        for (const uri of await vscode.workspace.findFiles('**/{recipe,recipes}/**/*.json', '**/node_modules/**', 3000)) {
          try {
            const g = jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'))?.group;
            if (typeof g === 'string' && g) out.add(g);
          } catch { /* not readable */ }
        }
        return [...out].sort();
      })();
      return this.groups;
    }
    if (c.field === 'id' && c.registry) return [...(await this.project.fileIds())[c.registry] ?? [], ...(definitionsFor(this.ctx.extensionUri, doc.uri).definitions.ids?.[c.registry] ?? []).map((id) => 'minecraft:' + id)];
    if (c.field === 'potions') {
      this.registries ??= JSON.parse(await fs.readFile(vscode.Uri.joinPath(this.ctx.extensionUri, 'data', 'item', 'registries.json').fsPath, 'utf8'));
      const regs = this.registries!;
      // The newest version the item data has that is not newer than that of the datapack.
      const known = regs.versions.filter((v) => compareVersions(v.id, doc.file.version) <= 0);
      const version = (known[known.length - 1] ?? regs.versions[0]).id;
      const data = new GameData({ registries: regs } as RawData, version);
      return [...data.ids('potion'), ...[...(await this.project.fileIds())['tag/potion'] ?? [], ...data.ids('tag/potion')].map((t) => '#' + t)];
    }
    return [];
  }

  /** Item tags of the game and of the workspace, kept until a JSON file is added or removed. */
  private readonly tags = new Map<string, Promise<string[]>>();
  private itemTags(version: string): Promise<string[]> {
    let t = this.tags.get(version);
    if (!t) {
      t = (async () => {
        const game = await this.pictures.gameTags(version).catch(() => [] as string[]);
        const own: string[] = [];
        for (const uri of await vscode.workspace.findFiles('**/data/*/tags/{item,items}/**/*.json', '**/node_modules/**', 2000)) {
          const m = /\/data\/([a-z0-9_.-]+)\/tags\/items?\/(.+)\.json$/.exec(uri.path);
          if (m) own.push(`#${m[1]}:${m[2]}`);
        }
        return [...new Set([...own, ...game])].sort();
      })();
      this.tags.set(version, t);
    }
    return t;
  }

  /** The file changed: typed in the text editor, by git, or it was removed. */
  private async fileChanged(uri: vscode.Uri) {
    const doc = this.docs.get(uri.toString());
    if (!doc || doc.closed) return;
    const before = doc.file.text + '\0' + doc.file.error;
    await this.load(doc);
    if (doc.file.text + '\0' + doc.file.error === before) return;
    // Unsaved changes stay; saving replaces what changed in the file.
    if (doc.dirty) doc.conflict = true;
    this.post(doc, { type: 'update', conflict: doc.conflict, ...doc.file });
  }

  /** Ctrl+S or Save: writes the recipe of the page into the file. */
  private async save(doc: RecipeDocument): Promise<boolean> {
    // What is written; the page may change the recipe again meanwhile.
    const sent = doc.pending;
    try {
      if (doc.dirty) {
        if (doc.file.error === tr('recipe.removed')) throw new Error(tr('recipe.removedSave'));
        await this.write(doc.uri, sent);
      } else {
        const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === doc.uri.toString());
        if (open?.isDirty && !(await open.save())) throw new Error(tr('recipe.err.save'));
      }
      // Changes made while it was written are not in the file: they stay unsaved, from the file as it is now.
      const newer = doc.dirty && doc.pending !== sent;
      doc.dirty = newer;
      if (!newer) doc.pending = undefined;
      doc.conflict = false;
      await this.load(doc);
      if (newer) doc.base = doc.file.text;
      this.setTitle(doc);
      this.post(doc, { type: 'saved', ...doc.file });
      return true;
    } catch (e) {
      void vscode.window.showErrorMessage((e as Error).message);
      this.post(doc, { type: 'saveFailed' });
      return false;
    }
  }

  /** Changes only what differs, so that comments and the layout of the rest stay. */
  private async write(uri: vscode.Uri, json: unknown) {
    const td = await vscode.workspace.openTextDocument(uri);
    const old = td.getText();
    const eol = td.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const m = /\n([ \t]+)\S/.exec(old);
    const indent: string | number = !m ? 2 : m[1].includes('\t') ? '\t' : m[1].length;
    let text = editJson(old, json, indent, eol);
    if (text === undefined) {
      text = JSON.stringify(json, null, indent) + (old.endsWith('\n') || !old.length ? '\n' : '');
      text = text.replace(/\r?\n/g, eol);
    }
    if (text !== old) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(td.positionAt(0), td.positionAt(old.length)), text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(tr('recipe.err.apply'));
    }
    if (td.isDirty && !(await td.save())) throw new Error(tr('recipe.err.save'));
  }

  /** A recipe with unsaved changes was closed: Save or Don't Save. */
  private async askToSave(doc: RecipeDocument) {
    const save: vscode.MessageItem = { title: tr('recipe.save') };
    const answer = await vscode.window.showWarningMessage(tr('recipe.askSave', doc.title), { modal: true, detail: tr('recipe.lostDetail') },
      save, { title: tr('recipe.dontSave'), isCloseAffordance: true });
    if (answer === save) await this.save(doc);
  }

  /** Pages anew, in the language now set; unsaved changes come back with init. */
  reloadAll() { for (const d of this.docs.values()) if (!d.closed) { d.panel.webview.html = this.html(d.panel.webview); this.setTitle(d); } }
  shortcutsChanged() { for (const d of this.docs.values()) this.post(d, { type: 'shortcuts', shortcuts: shortcuts() }); }
  /** The version of the game may be another now. */
  async versionsChanged() { for (const d of [...this.docs.values()]) { await this.load(d); this.post(d, { type: 'update', conflict: d.conflict, ...d.file }); } }
  forgetPictures() { this.pictures.forget(); this.tags.clear(); }

  private html(w: vscode.Webview): string {
    const nonce = randomBytes(16).toString('hex');
    const dist = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', f));
    return `<!DOCTYPE html>
<html lang="${htmlLang(language())}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${w.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${dist('recipe.css')}">
<title>${t('recipe.title')}</title>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${dist('recipe.js')}"></script>
</body>
</html>`;
  }
}
