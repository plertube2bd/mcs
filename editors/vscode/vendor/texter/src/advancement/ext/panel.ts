/** The editor window of one data pack: shows every advancement of the pack as a graph. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { lockActiveGroup } from '../../groupLock.ts';
import { joinNames, packFileIds, projectNames } from '../../projectLists.ts';
import { draftKey, drafts } from '../../drafts.ts';
import type { ProjectIndex } from '../../text/projectIndex.ts';
import type { Change, FromPage, ToPage } from '../core/protocol.ts';
import type { Point } from '../core/model.ts';
import { advancementFolder } from '../core/versions.ts';
import { FOLDERS, idOfFile, packIds, readNode, readText, samePath, scanAdvancements, setVersion, versionInfo } from './pack.ts';
import { registriesFor } from './registries.ts';
import { iconFor } from './icons.ts';
import { backgroundImages, vanillaAdvancement, vanillaLists, vanillaRootBackground } from './vanilla.ts';
import { spriteLimit } from '../../text/sprites.ts';
import { GameAssets, type TextureData } from '../../item/ext/assets.ts';
import { look, texturesOf, type Look } from '../../item/core/look.ts';
import type { Obj } from '../../item/core/value.ts';
import { ID_PATTERN, defaultBackground, newAdvancement, serialize } from '../core/model.ts';
import { atLeast } from '../core/versions.ts';
import { maximizeDelay, type Maximizer } from '../../text/maximize.ts';
import { editorColumn } from '../../editorTabs.ts';
import { namespacedIds } from '../../namespacedIds.ts';
import * as jsonc from 'jsonc-parser';
import { listCompletions } from '../../text/complete.ts';
import { askFile } from '../../newFile.ts';
import { htmlLang, language, onDidChangeLanguage, t, textsFor } from '../../lang.ts';
import { attachTabIcon } from '../../tabIcons.ts';

/** Only what someone set, not a default. */
function ownSetting(section: string, name: string): unknown {
  const s = vscode.workspace.getConfiguration(section).inspect<unknown>(name);
  return s?.workspaceFolderValue ?? s?.workspaceValue ?? s?.globalValue;
}
/** mcsTexter.advancements.openIn, or AdvancementER's openInNewWindow until it is set. */
function openIn(): 'window' | 'beside' {
  const set = ownSetting('mcsTexter.advancements', 'openIn') ?? (ownSetting('advancementer', 'openInNewWindow') === false ? 'beside' : undefined);
  return set === 'beside' ? 'beside' : 'window';
}

export const VIEW_TYPE = 'mcsTexter.advancements';



/** As the other editors write JSON: mcsTexter.tabSize, or that of AdvancementER until it is set. */
function indentSetting(): string {
  const n = ownSetting('mcsTexter', 'tabSize') ?? ownSetting('advancementer', 'tabSize') ?? vscode.workspace.getConfiguration('mcsTexter').get<unknown>('tabSize');
  return ' '.repeat(typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 16 ? n : 4);
}

export class GraphPanel {
  private static readonly panels = new Map<string, GraphPanel>();
  /** The panel that was active last, for the commands of the key bindings. */
  static active: GraphPanel | undefined;

  private readonly subscriptions: vscode.Disposable[] = [];
  private files = new Map<string, string>();
  private ready = false;
  private dirty = false;
  /** What is not saved, as the page last said. */
  private unsaved: Change[] = [];
  /** The parents of the advancement of this window in the datapack, as the page last told. */
  private parents: string[] = [];
  /** The save the page asked for last; what reads the file afterwards waits for it. */
  private saving: Promise<void> = Promise.resolve();
  /** The lists of IDs the page completes from. */
  private readonly idLists = new Map<string, string[]>();
  private closed = false;
  /** One question at a time when several windows close. */
  private static questions: Promise<void> = Promise.resolve();
  private focus?: string;
  private select?: string;
  /** The files the icons of the tree are read from, for the version in use. */
  private assets?: { version: string; opened: Promise<GameAssets> };
  /** Texts this panel wrote lately, so that the watcher does not report them back. */
  private readonly written = new Map<string, string>();
  private pending = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private readonly refreshIcon: () => void;
  /** The file of the advancement this window is for. */
  private focusFile(): vscode.Uri | undefined { const f = this.focus && this.files.get(this.focus); return f ? vscode.Uri.file(f) : undefined; }

  /** Maximizes the windows the editors open in; set by the extension. */
  static maximizer?: Maximizer;
  /** What the datapacks name (scoreboards, storages, …), as TextER suggests it. */
  static project?: ProjectIndex;

  /** One editor per advancement file; without one, the tree of the whole datapack. */
  private static keyOf(root: string, focus?: string) {
    return pathKey(path.resolve(root)) + (focus ? '|' + focus : '');
  }

  /** `select`: the advancement to show in the tree. */
  static async show(context: vscode.ExtensionContext, root: string, focus?: string, select?: string): Promise<void> {
    const key = GraphPanel.keyOf(root, focus);
    const open = GraphPanel.panels.get(key);
    if (open) {
      open.panel.reveal();
      if (focus) open.post({ type: 'focus', id: focus });
      if (select) open.post({ type: 'select', id: select });
      return;
    }
    // Where the other editors are, in their window; else a new maximized one, or beside the text editor.
    const inWindow = openIn() === 'window';
    const shared = inWindow ? editorColumn() : undefined;
    const column = shared ?? (inWindow ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside);
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'AdvancementER', { viewColumn: column, preserveFocus: false }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')],
    });
    const made = new GraphPanel(context, panel, root, key, focus);
    made.select = select;
    GraphPanel.panels.set(key, made);
    if (!inWindow) return;
    if (shared !== undefined) { GraphPanel.maximizer?.maximize(panel.title); return; }
    GraphPanel.maximizer?.windowOpening(maximizeDelay());
    await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow').then(undefined, () => undefined);
    // The window belongs to the editors, as that of the text component editor does.
    await lockActiveGroup();
    GraphPanel.maximizer?.maximize(panel.title);
  }

  /** Called from a restored window: the folder and the file are saved in the state of the page. */
  static restore(context: vscode.ExtensionContext, panel: vscode.WebviewPanel, root: string, focus?: string): void {
    const key = GraphPanel.keyOf(root, focus);
    panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')] };
    GraphPanel.panels.set(key, new GraphPanel(context, panel, root, key, focus));
  }

  private constructor(private readonly context: vscode.ExtensionContext, private readonly panel: vscode.WebviewPanel, private readonly root: string, private key: string, focus?: string) {
    this.focus = focus;
    this.refreshIcon = attachTabIcon(panel, 'advancements', () => this.focusFile());
    panel.webview.html = this.html();
    this.updateTitle();
    GraphPanel.active = this;
    this.subscriptions.push(
      panel.webview.onDidReceiveMessage((m: FromPage) => void this.receive(m).catch(e => vscode.window.showErrorMessage(String(e)))),
      panel.onDidChangeViewState(e => {
        if (!e.webviewPanel.active) return;
        GraphPanel.active = this;
        // Files may have been deleted meanwhile without the file watcher telling.
        void this.verify([...this.files.keys()]);
      }),
      panel.onDidDispose(() => this.dispose()),
      // New names in the functions: the forms suggest them.
      ...(GraphPanel.project ? [GraphPanel.project.onDidChange(() => { if (this.ready) void this.names().then(names => this.post({ type: 'names', names })); })] : []),
      onDidChangeLanguage(() => { this.post({ type: 'texts', texts: textsFor('advancement.') }); this.updateTitle(); }),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('mcsTexter.spriteLimit')) this.post({ type: 'spriteLimit', limit: spriteLimit() });
        if (e.affectsConfiguration('mcsTexter.minecraftVersion') || e.affectsConfiguration('advancementer.minecraftVersion')) this.sendVersion();
      }),
    );
    const pattern = new vscode.RelativePattern(vscode.Uri.file(root), `data/*/{${FOLDERS.join(',')}}/**/*.json`);
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    this.subscriptions.push(watcher, watcher.onDidChange(u => this.changed(u)), watcher.onDidCreate(u => this.changed(u)), watcher.onDidDelete(u => this.changed(u)));
    const mcmeta = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root), 'pack.mcmeta'));
    this.subscriptions.push(mcmeta, mcmeta.onDidChange(() => this.sendVersion()));
  }

  /** Places of the nodes are kept per advancement file. */
  /** Version 2: left to right; places of the earlier layout from top to bottom are not taken. */
  private get positionsKey() { return 'parts2:' + this.key; }

  /** Where the advancements of the tree were put: for the datapack, whichever window shows it. */
  private get treeKey() { return 'tree:' + pathKey(path.resolve(this.root)); }

  private html(): string {
    const nonce = randomBytes(16).toString('hex');
    const webview = this.panel.webview;
    const url = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist', file));
    const lang = htmlLang(language());
    // The folder is kept in the state of the page, so that VS Code can bring the window back after a restart.
    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; style-src-attr 'unsafe-inline'; img-src data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${url('advancement.css')}">
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}">window.PACK_ROOT = ${JSON.stringify(this.root).replace(/</g, '\\u003c')}; window.FOCUS_ID = ${JSON.stringify(this.focus ?? null).replace(/</g, '\\u003c')};</script>
<script nonce="${nonce}" src="${url('advancement.js')}"></script>
</body>
</html>`;
  }

  private post(m: ToPage) { if (!this.closed && (this.ready || m.type === 'init')) void this.panel.webview.postMessage(m); }

  private updateTitle() {
    this.panel.title = (this.dirty ? '● ' : '') + (this.focus ?? path.basename(this.root)) + ' - ' + (this.focus ? t('advancement.tabTitle') : t('advancement.tree'));
  }

  /** The names of the project, none when they cannot be read. */
  private async names(): Promise<Record<string, string[]>> {
    const [names, files] = await Promise.all([GraphPanel.project ? projectNames(GraphPanel.project).catch(() => ({})) : {}, packFileIds()]);
    // Tags of the pack are written with # here, as the game's are.
    const own = Object.fromEntries(Object.entries(files).map(([k, ids]) => [k, k.startsWith('tag/') ? ids.map(id => '#' + id) : ids]));
    return joinNames(own, names);
  }

  private async init() {
    const info = versionInfo(this.root);
    const scan = await scanAdvancements(this.root, indentSetting());
    this.files = scan.files;
    const ids = await packIds(this.root);
    const registries = joinNames({ ...mergeIds(registriesFor(this.context.extensionPath, info.version), ids), ...await vanillaLists(info.version) }, await this.names());
    this.post({
      type: 'init',
      packName: path.basename(this.root),
      dataPath: vscode.workspace.asRelativePath(path.join(this.root, 'data')),
      folder: path.relative(path.join(this.root, 'data'), this.files.get(this.focus ?? '') ?? this.fileFor(this.focus ?? 'minecraft:x')).split(path.sep)[1],
      version: info,
      nodes: scan.nodes,
      positions: this.context.workspaceState.get<Record<string, Point>>(this.positionsKey) ?? {},
      registries,
      focus: this.focus,
      select: this.select,
      treePlaces: this.context.workspaceState.get<Record<string, Point> | null>(this.treeKey, null),
      texts: textsFor('advancement.'),
      spriteLimit: spriteLimit(),
    });
    this.ready = true;
  }

  private sendVersion() {
    if (!this.ready) return;
    const info = versionInfo(this.root);
    void Promise.all([packIds(this.root), vanillaLists(info.version), this.names()]).then(([ids, vanilla, names]) => this.post({ type: 'version', version: info, registries: joinNames({ ...mergeIds(registriesFor(this.context.extensionPath, info.version), ids), ...vanilla }, names) }));
  }

  private async receive(m: FromPage) {
    switch (m.type) {
      case 'ready': return this.init();
      case 'save': this.saving = this.save(m.changes); return this.saving;
      case 'verify':
        this.parents = m.ids.map(String);
        return this.verify(this.parents);
      case 'vanillaRoot':
        if (!/^minecraft:[a-z0-9_./-]+$/.test(m.id)) return;
        this.post({ type: 'vanillaRoot', id: m.id, background: await vanillaRootBackground(versionInfo(this.root).version, m.id) });
        return;
      case 'backgroundImages':
        this.post({ type: 'backgroundImages', images: await backgroundImages(versionInfo(this.root).version, m.values.map(String)) });
        return;
      case 'editText': {
        await this.saving;
        const file = this.files.get(m.id);
        if (!file || (m.key !== 'title' && m.key !== 'description')) return;
        // TextER finds the component anywhere in the file (as it is open), under display.title or display.description.
        await vscode.commands.executeCommand('mcsTexter.editTextComponentAt', vscode.Uri.file(file).toString(), 0, Number.MAX_SAFE_INTEGER, ['display', m.key]);
        return;
      }
      case 'editPredicate': {
        await this.saving;
        const file = this.files.get(m.id);
        if (!file) return;
        const uri = vscode.Uri.file(file);
        if (m.root !== 'exact') { await vscode.commands.executeCommand('mcsTexter.predicates.editAt', uri.toString(), m.path, m.root); return; }
        // The item component editor finds them by the object that has them.
        const tree = jsonc.parseTree((await vscode.workspace.openTextDocument(uri)).getText());
        const owner = tree && jsonc.findNodeAtLocation(tree, m.path.slice(0, -1));
        if (owner) await vscode.commands.executeCommand('mcsTexter.items.editAt', uri, owner.offset + 1);
        return;
      }
      case 'editTag': {
        await this.saving;
        const file = this.files.get(m.id);
        const tag = file && await vscode.commands.executeCommand<string | undefined>('mcsTexter.tags.editId', m.registry, m.tag, vscode.Uri.file(file));
        if (tag && tag !== m.tag) this.post({ type: 'tagNamed', id: m.id, path: m.path, from: m.tag, tag });
        return;
      }
      case 'editIcon': {
        await this.saving;
        const file = this.files.get(m.id);
        if (!file) return;
        const uri = vscode.Uri.file(file);
        const text = (await vscode.workspace.openTextDocument(uri)).getText();
        const icon = jsonc.findNodeAtLocation(jsonc.parseTree(text) ?? ({} as jsonc.Node), ['display', 'icon']);
        if (!icon) return;
        await vscode.commands.executeCommand('mcsTexter.items.editAt', uri, icon.offset + 1);
        return;
      }
      case 'ids': this.idLists.set(m.name, m.ids.map(String)); return;
      case 'complete': {
        const q = m.question;
        const list = q.context.type === 'advancementIds' ? this.idLists.get(q.context.list) ?? [] : [];
        this.post({ type: 'completions', id: m.id, answer: { items: listCompletions(list, String(q.text), Number(q.cursor), namespacedIds(), ',') } });
        return;
      }
      case 'dirty': this.dirty = m.dirty; this.unsaved = m.changes ?? []; this.updateTitle(); this.publish(); return;
      case 'positions': return this.context.workspaceState.update(this.positionsKey, m.positions);
      case 'openAdvancement': {
        if (!ID_PATTERN.test(m.id)) return;
        // Not in the pack (as the disk says, not what was seen before): made here (a copy of the game's own for
        // minecraft:), then opened.
        const known = this.files.get(m.id);
        if (known && !(await exists(known))) {
          this.files.delete(m.id);
          this.post({ type: 'external', nodes: [], removed: [m.id] });
        }
        const id = this.files.has(m.id) ? m.id : await this.make(m.id);
        if (id && id !== m.id) this.post({ type: 'madeAs', from: m.id, id });
        if (id && this.files.has(id)) await GraphPanel.show(this.context, this.root, id);
        return;
      }
      case 'open': {
        const file = this.files.get(m.id);
        if (file) await vscode.window.showTextDocument(vscode.Uri.file(file), { viewColumn: vscode.ViewColumn.Beside });
        return;
      }
      case 'icons': {
        const version = versionInfo(this.root).version;
        const out: Record<string, string | null> = {};
        await Promise.all(m.ids.slice(0, 400).map(async id => { out[id] = await iconFor(version, id); }));
        this.post({ type: 'icons', icons: out });
        return;
      }
      case 'treeIcons': return this.treeIcons(m.icons);
      case 'treePlaces': {
        await this.context.workspaceState.update(this.treeKey, m.places ?? undefined);
        for (const p of GraphPanel.panels.values()) if (p !== this && p.treeKey === this.treeKey) p.post({ type: 'treePlaces', places: m.places });
        return;
      }
      case 'makeChild': return this.makeChild(m.parent, m.id);
      case 'setVersion': return setVersion(this.root, m.version);
      case 'copy': await vscode.env.clipboard.writeText(m.text); return;
      case 'error': void vscode.window.showErrorMessage(m.message); return;
    }
  }

  /** Tells the editors of something in the files what is not saved yet. */
  private publish() {
    const files: Record<string, unknown> = {};
    for (const c of this.dirty ? this.unsaved : []) {
      const file = this.files.get(c.from ?? c.id);
      if (file) files[draftKey(vscode.Uri.file(file))] = c.text === null ? undefined : jsonc.parse(c.text);
    }
    drafts.set(this, files);
  }

  /** The file of this window was renamed. */
  private refocus(id: string) {
    GraphPanel.panels.delete(this.key);
    const places = this.context.workspaceState.get(this.positionsKey);
    this.focus = id;
    this.key = GraphPanel.keyOf(this.root, id);
    this.refreshIcon();
    if (places) void this.context.workspaceState.update(this.positionsKey, places);
    GraphPanel.panels.set(this.key, this);
    this.updateTitle();
  }

  /** The icons of the tree with their models, components and the resource packs of the workspace. */
  private async treeIcons(icons: Record<string, { id: string; components: unknown }>) {
    const version = versionInfo(this.root).version;
    if (this.assets?.version !== version) {
      void this.assets?.opened.then(a => a.close());
      this.assets = { version, opened: GameAssets.open(version) };
    }
    const a = await this.assets.opened;
    const entries = Object.entries(icons);
    // Some at a time, so that the first of many are there soon.
    for (let i = 0; i < entries.length; i += 40) {
      const looks: Record<string, Look | null> = {}, textures: Record<string, TextureData> = {};
      await Promise.all(entries.slice(i, i + 40).map(async ([key, icon]) => {
        const l = await look(a, { itemId: String(icon.id), components: (typeof icon.components === 'object' && icon.components !== null ? icon.components : {}) as Obj }).catch(() => null);
        // Only the picture is needed: not the name, the lines and their letters.
        looks[key] = l?.draws.length ? { ...l, glint: false, name: [], lines: [], font: { glyphs: {}, spaces: {} } } : null;
        for (const p of looks[key] ? texturesOf(looks[key]!) : []) { const found = textures[p] ?? await a.texture(p); if (found) textures[p] = found; }
      }));
      this.post({ type: 'treeIcons', looks, textures });
    }
  }

  /** A new advancement under another, with what the game needs; shown in the tree at once. */
  private async makeChild(parent: string, id: string) {
    if (!ID_PATTERN.test(id) || !ID_PATTERN.test(parent)) throw new Error(t('advancement.idAllowed'));
    const file = this.fileFor(id, this.files.get(parent));
    if (this.files.has(id) || await exists(file)) throw new Error(t('advancement.idTaken'));
    const text = serialize(newAdvancement(parent, t('advancement.newTitle'), ''), indentSetting());
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Never over a file that is there after all.
    await fs.writeFile(file, text, { encoding: 'utf8', flag: 'wx' });
    this.files.set(id, file);
    this.post({ type: 'external', nodes: [readNode(id, text, indentSetting())], removed: [] });
    this.post({ type: 'select', id });
  }

  /** Makes the file of an advancement the pack does not have, where one says: the namespace and advancement folders with it. The ID it has there. */
  private async make(id: string): Promise<string | undefined> {
    const version = versionInfo(this.root).version;
    const vanilla = id.startsWith('minecraft:') ? await vanillaAdvancement(version, id) : undefined;
    if (id.startsWith('minecraft:') && !vanilla) {
      const go = t('advancement.makeEmpty');
      const answer = await vscode.window.showWarningMessage(t('advancement.notVanilla', id, version), go);
      if (answer !== go) return undefined;
    }
    const made = await askFile(vscode.Uri.file(this.root), path.relative(path.join(this.root, 'data'), this.fileFor(id)).split(path.sep)[1], id, { title: t('create.title', id) });
    if (!made) return undefined;
    const file = this.fileFor(made.id);
    const text = vanilla?.text ?? serialize(newAdvancement(undefined, t('advancement.newTitle'), defaultBackground(version, atLeast)), indentSetting());
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      // Never over a file that is there after all.
      await fs.writeFile(file, text, { encoding: 'utf8', flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    this.files.set(made.id, file);
    void vscode.window.showInformationMessage(vanilla ? t('advancement.madeFrom', vscode.workspace.asRelativePath(file), vanilla.from) : t('advancement.made', vscode.workspace.asRelativePath(file)));
    return made.id;
  }

  command(name: 'save' | 'undo' | 'redo') { this.post({ type: 'command', name }); }

  /** Where a new advancement goes: the folder of its namespace that is already used, or that of the version. */
  private fileFor(id: string, like?: string): string {
    const [ns, rel] = id.split(':', 2);
    let folder = advancementFolder(versionInfo(this.root).version);
    if (like) {
      const parts = path.relative(path.join(this.root, 'data'), like).split(path.sep);
      if (FOLDERS.includes(parts[1])) folder = parts[1];
    } else {
      for (const [other, file] of this.files) {
        if (other.startsWith(ns + ':')) { folder = path.relative(path.join(this.root, 'data'), file).split(path.sep)[1]; break; }
      }
    }
    const file = path.join(this.root, 'data', ns, folder, ...rel.split('/')) + '.json';
    // Whatever the ID: never a file outside of the data folder of the pack.
    const data = path.join(this.root, 'data') + path.sep;
    if (!ID_PATTERN.test(id) || !file.startsWith(data)) throw new Error(t('advancement.idAllowed'));
    return file;
  }

  private async save(changes: Change[]) {
    try {
      const removals: string[] = [];
      for (const c of changes) {
        const old = this.files.get(c.from ?? c.id);
        if (c.text === null) { if (old) removals.push(old); this.files.delete(c.id); continue; }
        const target = c.from && c.from !== c.id ? this.fileFor(c.id, old) : this.files.get(c.id) ?? this.fileFor(c.id, old);
        await this.write(target, c.text);
        if (c.from && c.from !== c.id) {
          if (c.from === this.focus) this.refocus(c.id);
          if (old && !samePath(old, target)) removals.push(old);
          this.files.delete(c.from);
        }
        this.files.set(c.id, target);
      }
      for (const file of removals) {
        this.written.set(pathKey(file), '');
        await vscode.workspace.fs.delete(vscode.Uri.file(file), { useTrash: true }).then(undefined, () => fs.rm(file, { force: true }));
        await removeEmptyFolders(path.dirname(file), this.root);
      }
      this.post({ type: 'saved', ok: true });
    } catch (e) {
      if (this.closed) void vscode.window.showErrorMessage(t('advancement.saveFailed') + ': ' + (e instanceof Error ? e.message : String(e)));
      else this.post({ type: 'saved', ok: false, message: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Through the document when it is open, so that it does not show the file as changed outside. */
  private async write(file: string, text: string) {
    this.written.set(pathKey(file), text);
    const doc = vscode.workspace.textDocuments.find(d => d.uri.scheme === 'file' && samePath(d.uri.fsPath, file));
    if (doc) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(t('advancement.saveFailed'));
      if (!(await doc.save())) throw new Error(t('advancement.saveFailed'));
      return;
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text, 'utf8');
  }

  private changed(uri: vscode.Uri) {
    this.pending.add(uri.fsPath);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 150);
  }

  private async flush() {
    const list = [...this.pending];
    this.pending.clear();
    const nodes = [], removed: string[] = [];
    for (const file of list) {
      const id = idOfFile(this.root, file);
      if (!id) continue;
      let text: string | undefined;
      try { text = await readText(file); } catch { text = undefined; }
      const mine = this.written.get(pathKey(file));
      if (mine !== undefined && (text ?? '') === mine) { this.written.delete(pathKey(file)); continue; }
      if (text === undefined) {
        if (this.files.has(id) && samePath(this.files.get(id)!, file)) { this.files.delete(id); removed.push(id); }
        continue;
      }
      this.files.set(id, file);
      nodes.push(readNode(id, text, indentSetting()));
    }
    if (nodes.length || removed.length) this.post({ type: 'external', nodes, removed });
    // The file of this window: told, as the text component editor does.
    if (this.focus && removed.includes(this.focus)) void vscode.window.showWarningMessage(t('advancement.fileDeletedWarn', this.focus));
  }

  /**
   * Advancements whose files are gone from the disk are gone for the page too; a parent of the advancement of
   * this window that is gone is told, as its tab is another then.
   */
  private async verify(ids: string[]) {
    const removed: string[] = [];
    for (const id of ids) {
      const file = this.files.get(id);
      if (file && !(await exists(file))) { this.files.delete(id); removed.push(id); }
    }
    if (!removed.length) return;
    this.post({ type: 'external', nodes: [], removed });
    const parents = removed.filter(id => this.parents.includes(id));
    if (parents.length) void vscode.window.showWarningMessage(t('advancement.parentDeleted', parents.join(', ')));
    if (this.focus && removed.includes(this.focus)) void vscode.window.showWarningMessage(t('advancement.fileDeletedWarn', this.focus));
  }

  private dispose() {
    GraphPanel.panels.delete(this.key);
    if (GraphPanel.active === this) GraphPanel.active = undefined;
    clearTimeout(this.timer);
    for (const s of this.subscriptions) s.dispose();
    this.closed = true;
    void this.assets?.opened.then(a => a.close());
    drafts.set(this, {});
    // As the other editors do: asked after the tab is gone, one question at a time.
    if (this.dirty && this.unsaved.length) GraphPanel.questions = GraphPanel.questions.then(() => this.askToSave()).catch(console.error);
  }

  /** An advancement with unsaved changes was closed: Save or Don't Save. */
  private async askToSave() {
    const save: vscode.MessageItem = { title: t('advancement.save') };
    const answer = await vscode.window.showWarningMessage(t('advancement.askSave', this.focus ?? this.unsaved[0].id), { modal: true, detail: t('advancement.lostDetail') },
      save, { title: t('advancement.dontSave'), isCloseAffordance: true });
    if (answer === save) await this.save(this.unsaved);
  }
}

/** The IDs of the pack go with those of the game. */
function mergeIds(game: Record<string, string[]>, pack: Record<string, string[]>): Record<string, string[]> {
  const out = { ...game };
  for (const [k, ids] of Object.entries(pack)) out[k] = [...new Set([...ids, ...(game[k] ?? [])])];
  return out;
}

async function removeEmptyFolders(dir: string, root: string) {
  const stop = path.join(root, 'data');
  while (dir.length > stop.length && dir.startsWith(stop)) {
    try {
      if ((await fs.readdir(dir)).length) return;
      await fs.rmdir(dir);
    } catch { return; }
    dir = path.dirname(dir);
  }
}

/** Whether a file is there now. */
async function exists(file: string): Promise<boolean> {
  try { await fs.access(file); return true; } catch { return false; }
}

/** A path as a key: the same file whatever its case on Windows, where names are so; as it is elsewhere. */
const pathKey = (file: string) => (process.platform === 'win32' ? file.toLowerCase() : file);
