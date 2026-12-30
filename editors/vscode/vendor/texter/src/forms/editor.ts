/**
 * Editors of one kind of JSON file of a data pack, drawn with the forms of the item component editor (EnchantER and
 * PredicatER). It opens and saves as the other editors do: in their window, with changes kept until Ctrl+S, a
 * question when it is closed with unsaved changes, and those changes back after a restart.
 */
import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as jsonc from 'jsonc-parser';
import { editorColumn } from '../editorTabs.ts';
import { lockActiveGroup } from '../groupLock.ts';
import { joinNames, projectNames } from '../projectLists.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { htmlLang, language, t, textsFor } from '../lang.ts';
import { commandSources, type CommandSource } from '../computer/commandSource.ts';
import { editJson } from '../computer/jsonEdit.ts';
import { followPart, partName, valueAt, withValue } from '../computer/part.ts';
import type { RawData } from '../item/core/data.ts';
import { namespacedIds } from '../namespacedIds.ts';
import { attachTabIcon, type EditorKind } from '../tabIcons.ts';
import { setVersion, versionFor } from '../text/definitions.ts';
import { maximizeDelay, type Maximizer } from '../text/maximize.ts';
import { addFormRegistries } from './registries.ts';
import { draftKey, drafts } from '../drafts.ts';
import { conditionPlace, conditionUri, isCondition, type ConditionPlace } from './part.ts';
import type { FileState, ToExtension, ToPage } from './protocol.ts';

/** What one editor has of its own. `M`: messages of its page beside those all pages send. */
export interface FormEditorSpec<M = any> {
  viewType: string;
  /** Its section of the settings. */
  section: string;
  icon: EditorKind;
  /** The definitions of its files: data/<schema>/schema.json, by default those of the enchantment editor. */
  schema?: 'world';
  /** dist/<page>.js and .css. */
  page: string;
  /** The files it edits, as a glob. */
  files: string;
  /** namespace:path of a file. */
  id(path: string): string;
  /** Whether JSON can be edited; other files are left to the text editor. */
  accepts(json: unknown): boolean;
  /** Why something cannot be written. */
  refuses?(json: unknown): string | undefined;
  /** The keys of lang/ its page asks for, beside those of the forms. */
  prefixes: string[];
  /** `file`: which one it is about, for an editor of more than one sort of files. */
  texts(file?: string): { tabTitle: string; removed: string; removedSave: string; notJson: string; saveFailed: string; askSave(id: string): string; /** Of a part of a file. */ partLost?: string; partLostUnsaved?: string };
  /** `saved` saves what is unsaved, and says whether the file is as the page has it. `post` answers the page. `path`: where in the file it is, or in the command of the line. */
  /** The page of a file is closed. */
  closed?(uri: vscode.Uri): void;
  receive?(message: M, file: { uri: vscode.Uri; path: (string | number)[]; line?: number; item?: number; saved(): Promise<boolean>; post(answer: unknown): void }): Promise<void>;
}

const loaded = new Map<string, RawData>();
/** The definitions of enchantments and predicates, or of world generation, with the registries and items of the item component editor. */
function formData(extensionPath: string, schema: 'enchantment' | 'world' = 'enchantment'): RawData {
  let raw = loaded.get(schema);
  if (!raw) {
    const load = (folder: string, n: string) => JSON.parse(fs.readFileSync(path.join(extensionPath, 'data', folder, `${n}.json`), 'utf8'));
    raw = { schema: load(schema, 'schema'), registries: load('item', 'registries'), items: load('item', 'items'), blocks: load('item', 'blocks') };
    addFormRegistries(raw, { ...(schema === 'world' ? load('tag', 'registries').reg : {}), ...load('enchantment', 'registries').reg });
    loaded.set(schema, raw);
  }
  return raw;
}

/** The texts of the forms, and of the editor itself. */
function pageTexts(prefixes: string[]) {
  const all = ['component.', ...prefixes].map((p) => textsFor(p));
  return { lang: all[0].lang, own: Object.assign({}, ...all.map((x) => x.own)) as Record<string, string>, english: Object.assign({}, ...all.map((x) => x.english)) as Record<string, string> };
}

async function readText(uri: vscode.Uri): Promise<string | undefined> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  try { return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'); } catch { return undefined; }
}

/** Where the unsaved changes of the editor around a condition are told. */
const keyOf = (p: ConditionPlace) => draftKey(p.file, p.line) + (p.item === undefined ? '' : `/${p.item}`);

class FormDocument {
  panel!: vscode.WebviewPanel;
  /** The editor it is in. */
  owner!: FormEditor<any>;
  file!: FileState;
  dirty = false;
  pending: unknown;
  /** The text of the file the unsaved changes started from. */
  base = '';
  conflict = false;
  /** Being written by the editor itself: what changes in the file meanwhile is its own save. */
  saving = false;
  closed = false;
  /** Counts what was told of its unsaved changes. */
  turn = 0;
  refreshIcon?: () => void;
  /** Of a condition in another file: what was there when it was read last, to find it again after the file changed. */
  known: unknown;
  /** The tab this one has a part of, which keeps and saves its changes, and what it is called there. */
  from?: { doc: FormDocument; id: string };
  name?: string;
  /** The command the condition is in. */
  source?: CommandSource;
  /** `uri`: the file itself, or that of the file a condition is in. */
  constructor(readonly uri: vscode.Uri, private readonly spec: FormEditorSpec, readonly place?: ConditionPlace) {}
  get id() {
    if (this.name) return this.name;
    if (!this.place) return this.spec.id(this.uri.path);
    return `${this.uri.path.split('/').pop() ?? ''}${this.place.line === undefined ? '' : ':' + (this.place.line + 1)} ${partName(this.place.path)}`.trim();
  }
  get address() { return (this.place ? conditionUri(this.place) : this.uri).toString(); }
  get title() { return this.id + ' - ' + this.spec.texts(this.uri.path).tabTitle; }
}

/** Those of all editors: one can have a tab with a part of what a tab of another has. */
const everyDoc = new Set<FormDocument>(), everyEditor = new Map<string, FormEditor<any>>();
/** The tab that keeps the changes of one. */
const rootOf = (doc: FormDocument): FormDocument => (doc.from ? rootOf(doc.from.doc) : doc);

export class FormEditor<M = never> {
  private readonly docs = new Map<string, FormDocument>();
  private questions: Promise<void> = Promise.resolve();
  /** How many conditions of other files were opened, so that each has its own key. */
  private opened = 0;

  constructor(private readonly ctx: vscode.ExtensionContext, private readonly maximizer: Maximizer, private readonly project: ProjectIndex, private readonly spec: FormEditorSpec<M>) {
    everyEditor.set(spec.section, this);
    const watcher = vscode.workspace.createFileSystemWatcher(spec.files);
    ctx.subscriptions.push(
      drafts.onDidChange((key) => { for (const d of this.docs.values()) if (d.place && keyOf(d.place) === key) void this.refresh(d); else this.sendParts(d, key); }),
      watcher,
      // New names in the functions, new files: the forms suggest them.
      project.onDidChange(() => { this.names = undefined; for (const d of this.docs.values()) if (!d.closed) void this.sendNames(d); }),
      watcher.onDidChange((u) => void this.fileChanged(u)),
      watcher.onDidCreate((u) => void this.fileChanged(u)),
      watcher.onDidDelete((u) => void this.fileChanged(u)),
      vscode.workspace.onDidChangeTextDocument((e) => { if (e.contentChanges.length) void this.fileChanged(e.document.uri); }),
    );
  }

  async open(uri: vscode.Uri, opts: { restored?: vscode.WebviewPanel; pending?: unknown; base?: string; from?: { doc: FormDocument; id: string; name: string; json: unknown } } = {}) {
    const place = conditionPlace(uri);
    // A condition is found by where it is now, which may be another place than its address says.
    const key = place ? `${uri.toString()}#${++this.opened}` : uri.toString();
    const existing = place ? (opts.restored || opts.from ? undefined : this.showing(place)) : this.docs.get(key);
    if (existing && !existing.closed) {
      opts.restored?.dispose();
      existing.panel.reveal(undefined, false);
      return;
    }
    const inWindow = vscode.workspace.getConfiguration(this.spec.section).get<string>('openIn', 'window') === 'window';
    const shared = opts.restored ? undefined : editorColumn();
    const newWindow = !opts.restored && shared === undefined && inWindow;

    const doc = new FormDocument(place?.file ?? uri, this.spec, place);
    doc.owner = this;
    if (place?.line !== undefined) doc.source = place.root === 'dialog' ? commandSources.dialog?.(place.file, place.line, place.lineText) : place.item === undefined ? commandSources.make?.(place.file, place.line, place.lineText) : commandSources.item?.(place.file, place.line, place.item, place.lineText);
    // Kept from before a restart: found by what it was then.
    if (place && opts.base) try { doc.known = JSON.parse(opts.base); } catch { /* found by its place */ }
    if (opts.from) { const { json, name, ...from } = opts.from; Object.assign(doc, { from, name, known: json }); }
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
    const panel = opts.restored ?? vscode.window.createWebviewPanel(this.spec.viewType, doc.title, { viewColumn: column, preserveFocus: false }, options);
    if (opts.restored) panel.webview.options = options;
    doc.panel = panel;
    // Files of other kinds, which may also be written by programs outside.
    const watcher = place && vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(place.file, '..'), place.file.path.split('/').pop()!));
    watcher?.onDidChange((u) => void this.fileChanged(u));
    watcher?.onDidCreate((u) => void this.fileChanged(u));
    watcher?.onDidDelete((u) => void this.fileChanged(u));
    this.docs.set(key, doc);
    everyDoc.add(doc);
    this.setTitle(doc);
    doc.refreshIcon = attachTabIcon(panel, this.spec.icon, () => doc.uri);
    panel.webview.html = this.html(panel.webview);
    panel.webview.onDidReceiveMessage((m: ToExtension | M) => void this.receive(doc, m).catch((e) => vscode.window.showErrorMessage(String(e instanceof Error ? e.message : e))));
    panel.onDidDispose(() => {
      doc.closed = true;
      this.spec.closed?.(doc.uri);
      everyDoc.delete(doc);
      if (this.docs.get(key) === doc) this.docs.delete(key);
      watcher?.dispose();
      drafts.set(doc, {});
      // As the other editors do: asked after the tab is gone, one question at a time.
      if (doc.from) { this.leave(doc, doc.from); return; }
      this.questions = this.questions.then(() => (doc.dirty ? this.askToSave(doc) : undefined)).catch(console.error).then(() => { doc.source?.dispose(); return this.loosen(doc); });
    });
    if (shared !== undefined) {
      panel.reveal(shared, false);
      if (inWindow) this.maximizer.maximize(doc.title);
    } else if (newWindow) {
      this.maximizer.windowOpening(maximizeDelay());
      await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow').then(undefined, () => undefined);
      await lockActiveGroup();
      this.maximizer.maximize(doc.title);
    }
  }

  // ---- tabs with a part of what another tab has --------------------------------------------------------------

  private partsOf(doc: FormDocument) { return [...everyDoc].filter((d) => d.from?.doc === doc && !d.closed); }
  /** Does something for all tabs with parts of one, and with parts of those. */
  private each(doc: FormDocument, f: (d: FormDocument) => void) { for (const d of this.partsOf(doc)) { f(d); this.each(d, f); } }
  /** The parts are as saved or unsaved as the file. */
  private tellOuter(doc: FormDocument) { this.each(doc, (d) => { this.post(d, { type: 'outer', dirty: doc.dirty, id: d.id }); this.setTitle(d); }); }
  /** Closed: what is in tabs of parts of it is in the tab it was in itself now. */
  private leave(doc: FormDocument, from: { doc: FormDocument; id: string }) {
    for (const d of this.partsOf(doc)) {
      d.from = { doc: from.doc, id: d.from!.id };
      this.post(from.doc, { type: 'partAdopted', id: d.from.id, from: from.id, path: d.place!.path.slice(doc.place!.path.length), name: d.name ?? '' });
    }
    this.post(from.doc, { type: 'partClosed', id: from.id });
  }
  /** The tab with the whole was closed, or begins anew: its parts are edited in the file by themselves from then on. */
  private async loosen(doc: FormDocument) {
    for (const d of this.partsOf(doc)) {
      d.from = undefined;
      await d.owner.load(d);
      d.base = d.file.text;
      this.post(d, { type: 'update', conflict: false, ...d.file });
      void d.owner.publish(d);
      this.setTitle(d);
      this.tellOuter(d);
    }
  }

  private async load(doc: FormDocument) {
    if (doc.from) {
      const choice = versionFor(doc.uri);
      doc.file = { uri: doc.address, text: JSON.stringify(doc.known), file: `${vscode.workspace.asRelativePath(doc.uri)} ${partName(doc.place!.path)}`, id: doc.id, version: choice.version, choice: { setting: choice.setting, auto: choice.auto }, root: doc.place!.root, empty: false, saved: doc.known, within: true };
      return;
    }
    if (doc.place) return this.loadCondition(doc, doc.place);
    const text = await readText(doc.uri);
    const choice = versionFor(doc.uri);
    const base = { uri: doc.address, text: text ?? '', file: vscode.workspace.asRelativePath(doc.uri), id: this.spec.id(doc.uri.path), version: choice.version, choice: { setting: choice.setting, auto: choice.auto } };
    if (text === undefined) { doc.file = { ...base, empty: false, error: this.spec.texts().removed }; return; }
    if (!text.trim()) { doc.file = { ...base, empty: true }; return; }
    const errors: jsonc.ParseError[] = [];
    const saved: unknown = jsonc.parse(text, errors, { allowTrailingComma: true });
    doc.file = errors.length || !this.spec.accepts(saved)
      ? { ...base, empty: false, error: this.spec.texts().notJson }
      : { ...base, empty: false, saved };
  }

  /** Reads the condition out of the file it is in. The text of the page is that of the condition alone. */
  private async loadCondition(doc: FormDocument, place: ConditionPlace) {
    let root: unknown, error: string | undefined;
    if (doc.source) {
      const read = await doc.source.read();
      if ('error' in read) error = read.error; else root = read.json;
      Object.assign(place, doc.source.where());
    } else {
      const text = await readText(doc.uri);
      const errors: jsonc.ParseError[] = [];
      if (text === undefined) error = this.spec.texts().removed;
      else root = jsonc.parse(text, errors, { allowTrailingComma: true });
      if (errors.length) error = this.spec.texts().partLost;
    }
    if (!error) {
      const at = followPart(root, place.path, doc.known, isCondition(place.root));
      if (at) { place.path = at; doc.known = valueAt(root, at); } else error = this.spec.texts().partLost;
      if (at && drafts.gone(keyOf(place), at, doc.known, isCondition(place.root), doc)) error = this.spec.texts().partLostUnsaved!;
    }
    const choice = versionFor(doc.uri);
    doc.file = {
      uri: doc.address, text: error ? doc.file?.text ?? '' : JSON.stringify(doc.known), file: vscode.workspace.asRelativePath(doc.uri) + (place.line === undefined ? '' : `:${place.line + 1}`), id: doc.id,
      version: choice.version, choice: { setting: choice.setting, auto: choice.auto }, root: place.root, inCommand: !!doc.source, macro: doc.source?.macro?.(), empty: false, ...(error ? { error } : { saved: doc.known }),
    };
  }

  /** The tab that already shows this condition, wherever it was when it was opened. */
  private showing(place: ConditionPlace): FormDocument | undefined {
    const at = (p: ConditionPlace) => JSON.stringify([p.file.toString(), p.path, p.line ?? null, p.item ?? null]);
    return [...this.docs.values()].find((d) => !d.closed && !d.file.error && d.place && at(d.place) === at(place));
  }

  private setTitle(doc: FormDocument) {
    if (!doc.closed) doc.panel.title = (rootOf(doc).dirty ? '● ' : '') + doc.title;
  }

  private post(doc: FormDocument, m: ToPage) {
    if (!doc.closed) void doc.panel.webview.postMessage(m);
  }

  private async receive(doc: FormDocument, message: ToExtension | M) {
    const m = message as ToExtension;
    switch (m.type) {
      case 'ready':
        // Its page is new, and knows nothing of the tabs with its parts.
        await this.loosen(doc);
        this.post(doc, { type: 'init', texts: pageTexts(this.spec.prefixes), raw: formData(this.ctx.extensionPath, this.spec.schema), namespacedIds: namespacedIds(), pending: doc.dirty ? doc.pending : undefined, conflict: doc.conflict, ...doc.file });
        void this.sendNames(doc);
        if (doc.from) this.post(doc, { type: 'outer', dirty: rootOf(doc).dirty, id: doc.id });
        if (drafts.parts(draftKey(doc.uri)).length) this.sendParts(doc, draftKey(doc.uri));
        break;
      case 'openPart':
        await ((m.editor && everyEditor.get(`mcsTexter.${m.editor}`)) ?? this).open(conditionUri({ file: doc.uri, path: [...(doc.place?.path ?? []), ...m.path], root: m.root ?? (m.editor === 'noises' ? 'noise' : doc.place?.root ?? 'density') }), { from: { doc, id: m.id, name: m.name, json: m.json } });
        break;
      case 'showPart': case 'partIs': case 'partGone': {
        const part = this.partsOf(doc).find((d) => d.from!.id === m.id);
        if (!part) { this.post(doc, { type: 'partClosed', id: m.id }); break; }
        if (m.type === 'showPart') part.panel.reveal(undefined, false);
        else if (m.type === 'partGone') { const all: FormDocument[] = []; this.each(part, (d) => all.push(d)); for (const d of [...all.reverse(), part]) d.panel.dispose(); } else {
          const was = part.place!.path.length;
          part.place!.path = [...(doc.place?.path ?? []), ...m.path];
          this.each(part, (d) => { d.place!.path = [...part.place!.path, ...d.place!.path.slice(was)]; });
          part.name = m.name;
          this.setTitle(part);
          this.post(part, { type: 'outer', dirty: rootOf(part).dirty, id: part.id });
          if (m.same) break;
          part.known = m.json;
          this.post(part, { type: 'within', json: m.json });
        }
        break;
      }
      case 'uses': {
        const uses: Record<string, number> = Object.fromEntries(m.ids.map((id) => [id, 0])), root = rootOf(doc), left: unknown[] = [root.dirty ? root.pending : root.file.saved];
        while (left.length) { const v = left.pop(), id = typeof v === 'string' ? (v.includes(':') ? v : 'minecraft:' + v) : ''; if (id in uses) uses[id]++; else if (v && typeof v === 'object') left.push(...Object.values(v)); }
        this.post(doc, { type: 'uses', uses });
        break;
      }
      case 'saveRefused':
        this.each(doc, (d) => this.post(d, m.clean ? { type: 'saved', ...d.file, saved: d.known } : { type: 'saveFailed' }));
        break;
      case 'dirty':
        if (doc.from) {
          doc.known = m.json;
          doc.dirty = m.dirty;
          doc.pending = m.dirty ? m.json : undefined;
          this.post(doc.from.doc, { type: 'partJson', id: doc.from.id, json: m.json });
          break;
        }
        if (m.dirty && !doc.dirty) doc.base = doc.file.text;
        doc.dirty = m.dirty;
        doc.pending = m.dirty ? m.json : undefined;
        if (!m.dirty) doc.conflict = false;
        this.setTitle(doc);
        this.tellOuter(doc);
        void this.publish(doc);
        break;
      case 'save':
        // The page it is in has its last change by then.
        if (doc.from) this.post(doc.from.doc, { type: 'saveNow' }); else await this.save(doc);
        break;
      case 'editTag': {
        const id = await vscode.commands.executeCommand<string | undefined>('mcsTexter.tags.editId', m.registry, m.id, doc.uri);
        if (id && id !== m.id) this.post(doc, { type: 'tagNamed', path: m.path, id });
        break;
      }
      case 'showSource':
        await this.showSource(doc);
        break;
      case 'version':
        await setVersion(doc.uri, String(m.version)).then(undefined, (e) => vscode.window.showErrorMessage(String(e instanceof Error ? e.message : e)));
        await this.versionsChanged();
        break;
      default:
        await this.spec.receive?.(message as M, { uri: doc.uri, path: doc.place?.path ?? [], line: doc.place?.line, item: doc.place?.item, saved: async () => !doc.dirty || this.save(doc), post: (answer) => { const to = (answer as { type?: string }).type === 'copied' ? rootOf(doc) : doc; if (!to.closed) void to.panel.webview.postMessage(answer); } });
    }
  }

  /** WorldER draws a file with what is changed in the editors of its parts, before they are saved. */
  private sendParts(doc: FormDocument, key: string) { if (this.spec.schema === 'world' && !doc.place && draftKey(doc.uri) === key) this.post(doc, { type: 'parts', parts: drafts.parts(key) }); }
  /** Tells all of its pages something. */
  tell(message: unknown) { for (const d of this.docs.values()) if (!d.closed) void d.panel.webview.postMessage(message); }

  /** The file as text; of a condition in it, that is selected. */
  private async showSource(doc: FormDocument) {
    const ed = await vscode.window.showTextDocument(doc.uri, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    if (!doc.place) return;
    const { line, path: at } = doc.place;
    const tree = line === undefined ? jsonc.parseTree(ed.document.getText(), [], { allowTrailingComma: true }) : undefined;
    const node = tree && jsonc.findNodeAtLocation(tree, at);
    const range = line !== undefined ? new vscode.Range(line, 0, line, 0) : node && new vscode.Range(ed.document.positionAt(node.offset), ed.document.positionAt(node.offset + node.length));
    if (!range) return;
    ed.selection = new vscode.Selection(range.start, range.end);
    ed.revealRange(range, vscode.TextEditorRevealType.InCenter);
  }

  private names?: Promise<Record<string, string[]>>;
  /** What the project names, for the forms to suggest: once for every page, until it changes. */
  private async sendNames(doc: FormDocument) {
    this.names ??= Promise.all([projectNames(this.project), this.project.fileIds()]).then(([a, b]) => joinNames(b, a));
    const names = await this.names.catch(() => ({}));
    if (!doc.closed) this.post(doc, { type: 'names', names });
  }

  /** The file changed on disk or in a text editor: the page follows it, unless it has unsaved changes. */
  private async fileChanged(uri: vscode.Uri) {
    const at = uri.toString();
    // After the calculators, which follow the line of a command.
    await Promise.resolve();
    for (const doc of [...this.docs.values()]) {
      // Its own save: the save reads the file again and tells the page itself.
      if (doc.uri.toString() !== at || doc.closed || doc.saving || doc.from) continue;
      await this.refresh(doc);
      if (doc.dirty) void this.publish(doc);
    }
  }

  /** Reads the file again and tells the page. */
  private async refresh(doc: FormDocument) {
    if (doc.closed || doc.saving || doc.from) return;
    const before = JSON.stringify(doc.file);
    await this.load(doc);
    // Something else in the file changed.
    if (doc.place && JSON.stringify(doc.file) === before) return;
    if (doc.dirty) doc.conflict = doc.base !== doc.file.text;
    this.setTitle(doc);
    this.post(doc, { type: 'update', conflict: doc.conflict, ...doc.file });
  }

  /** Tells the editors of something in the file what is not saved yet. */
  private async publish(doc: FormDocument) {
    const turn = ++doc.turn;
    if (!doc.dirty || doc.closed || doc.file.error) { drafts.set(doc, {}); return; }
    let json = doc.pending;
    if (doc.place) {
      const read = doc.source ? await doc.source.read() : { json: jsonc.parse((await readText(doc.uri)) ?? '', [], { allowTrailingComma: true }) as unknown };
      if (turn !== doc.turn || 'error' in read) return;
      json = withValue(read.json, doc.place.path, json);
    }
    drafts.set(doc, { [doc.place ? keyOf(doc.place) : draftKey(doc.uri)]: json }, doc.place && { path: doc.place.path, json: doc.pending });
  }

  /** The version of the game may be another now. */
  async versionsChanged() {
    for (const doc of [...this.docs.values()]) {
      await this.load(doc);
      this.post(doc, { type: 'update', conflict: doc.conflict, ...doc.file });
    }
  }

  /** Pages anew, in the language now set; unsaved changes come back with init. */
  reloadAll() { for (const d of this.docs.values()) if (!d.closed) { d.panel.webview.html = this.html(d.panel.webview); this.setTitle(d); } }

  private async save(doc: FormDocument): Promise<boolean> {
    // What is written; the page may change it again meanwhile.
    const sent = doc.pending;
    doc.saving = true;
    try {
      if (doc.dirty) {
        if (doc.file.error === this.spec.texts().removed) throw new Error(this.spec.texts().removedSave);
        const problem = this.spec.refuses?.(sent);
        if (problem) throw new Error(problem);
        if (doc.place) await this.writeCondition(doc, doc.place, sent); else await this.write(doc.uri, sent);
      }
      const newer = doc.dirty && doc.pending !== sent;
      doc.dirty = newer;
      if (!newer) doc.pending = undefined;
      doc.conflict = false;
      await this.load(doc);
      if (newer) doc.base = doc.file.text;
      void this.publish(doc);
      this.setTitle(doc);
      this.post(doc, { type: 'saved', ...doc.file });
      this.each(doc, (d) => { d.dirty = false; this.post(d, { type: 'saved', ...d.file, saved: d.known }); });
      this.tellOuter(doc);
      return true;
    } catch (e) {
      void vscode.window.showErrorMessage((e as Error).message);
      this.post(doc, { type: 'saveFailed' });
      this.each(doc, (d) => this.post(d, { type: 'saveFailed' }));
      return false;
    } finally {
      doc.saving = false;
    }
  }

  /** Changes only the condition in its file. */
  private async writeCondition(doc: FormDocument, place: ConditionPlace, json: unknown) {
    await this.loadCondition(doc, place);
    if (doc.file.error) throw new Error(doc.file.error);
    const before = doc.known;
    const read = doc.source ? await doc.source.read() : { json: jsonc.parse((await readText(doc.uri)) ?? '', [], { allowTrailingComma: true }) as unknown };
    if ('error' in read) throw new Error(read.error);
    const next = withValue(read.json, place.path, json);
    // As it will be: our own change finds it so.
    doc.known = json;
    try { await (doc.source ? doc.source.write(next) : this.write(doc.uri, next)); } catch (e) { doc.known = before; throw e; }
  }

  /** Changes only what differs, so that comments and the layout of the rest stay. */
  private async write(uri: vscode.Uri, json: unknown) {
    const td = await vscode.workspace.openTextDocument(uri);
    const old = td.getText();
    const eol = td.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const m = /\n([ \t]+)\S/.exec(old);
    const indent: string | number = !m ? 4 : m[1].includes('\t') ? '\t' : m[1].length;
    let text = old.trim() ? editJson(old, json, indent, eol) : undefined;
    if (text === undefined) text = (JSON.stringify(json, null, indent) + '\n').replace(/\r?\n/g, eol);
    if (text !== old) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(td.positionAt(0), td.positionAt(old.length)), text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(this.spec.texts().saveFailed);
    }
    if (td.isDirty && !(await td.save())) throw new Error(this.spec.texts().saveFailed);
  }

  /** A file with unsaved changes was closed: Save or Don't Save. */
  private async askToSave(doc: FormDocument) {
    const save: vscode.MessageItem = { title: t('enchant.save') };
    const answer = await vscode.window.showWarningMessage(this.spec.texts().askSave(doc.id), { modal: true, detail: t('enchant.lostDetail') },
      save, { title: t('enchant.dontSave'), isCloseAffordance: true });
    if (answer === save) await this.save(doc);
  }

  private html(w: vscode.Webview): string {
    const nonce = randomBytes(16).toString('hex');
    const dist = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', f));
    return `<!DOCTYPE html>
<html lang="${htmlLang(language())}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${w.cspSource}; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';${this.spec.schema === 'world' ? ' worker-src blob:;' : ''}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${dist(this.spec.page + '.css')}">
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${dist(this.spec.page + '.js')}"></script>
</body>
</html>`;
  }
}
