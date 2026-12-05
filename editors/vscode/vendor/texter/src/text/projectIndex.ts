import * as vscode from 'vscode';
import { factsOfProvider } from '../computer/factScan.ts';
import { emptyFacts, factsOfFunction, idOfFile, mergeFacts, type ProjectFacts } from './project.ts';

/** Keeps what the open folders' datapacks declare, as their files change. */

const FILES = '**/*.{mcfunction,json}';
/** Enough for any datapack; more would only slow down the start. */
const MOST_FILES = 20_000;
const DELAY = 300;

export class ProjectIndex implements vscode.Disposable {
  private readonly byFile = new Map<string, ProjectFacts>();
  private merged?: ProjectFacts;
  private readonly subscriptions: vscode.Disposable[] = [];
  private ready?: Promise<void>;
  private pending = new Map<string, ReturnType<typeof setTimeout>>();
  /** Folders taken out of the workspace; what is read from them is not kept. */
  private removed: vscode.Uri[] = [];
  private readonly changed = new vscode.EventEmitter<void>();
  /** Soon after what the files say may have changed. */
  readonly onDidChange = this.changed.event;
  private changeTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    const watcher = vscode.workspace.createFileSystemWatcher(FILES);
    this.subscriptions.push(
      watcher,
      watcher.onDidCreate(uri => this.readSoon(uri)),
      watcher.onDidChange(uri => this.readSoon(uri)),
      watcher.onDidDelete(uri => this.forget(uri)),
      // What is typed counts before it is saved.
      vscode.workspace.onDidChangeTextDocument(e => { if (e.document.uri.scheme === 'file') this.readSoon(e.document.uri, e.document); }),
      vscode.workspace.onDidChangeWorkspaceFolders(e => this.foldersChanged(e)),
    );
  }

  dispose() {
    for (const t of this.pending.values()) clearTimeout(t);
    clearTimeout(this.changeTimer);
    this.changed.dispose();
    vscode.Disposable.from(...this.subscriptions).dispose();
  }

  async facts(): Promise<ProjectFacts> {
    this.ready ??= this.readAll();
    await this.ready;
    return this.merged ??= mergeFacts(this.byFile.values());
  }

  private foldersChanged(e: vscode.WorkspaceFoldersChangeEvent) {
    this.removed.push(...e.removed.map(f => f.uri));
    for (const key of [...this.byFile.keys(), ...this.pending.keys()]) {
      if (!this.gone(vscode.Uri.parse(key))) continue;
      this.byFile.delete(key);
      clearTimeout(this.pending.get(key));
      this.pending.delete(key);
    }
    this.changedNow();
    // Added folders are read on the next question.
    this.ready = undefined;
  }

  /** In a folder that was removed, and not in one that is open now. */
  private gone(uri: vscode.Uri): boolean {
    if (vscode.workspace.getWorkspaceFolder(uri)) return false;
    // As strings, which have the drive letter in lower case.
    const file = uri.toString() + '/';
    return this.removed.some(f => file.startsWith(f.toString().replace(/\/?$/, '/')));
  }

  private async readAll() {
    const uris = await vscode.workspace.findFiles(FILES, '**/{node_modules,.git}/**', MOST_FILES);
    await Promise.all(uris.map(uri => this.read(uri)));
  }

  private readSoon(uri: vscode.Uri, doc?: vscode.TextDocument) {
    if (!/\.(mcfunction|json)$/.test(uri.path)) return;
    const key = uri.toString();
    clearTimeout(this.pending.get(key));
    this.pending.set(key, setTimeout(() => {
      this.pending.delete(key);
      void this.read(uri, doc);
    }, DELAY));
  }

  private forget(uri: vscode.Uri) {
    this.byFile.delete(uri.toString());
    this.changedNow();
  }

  private changedNow() {
    this.merged = undefined;
    clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => this.changed.fire(), DELAY);
  }

  private async read(uri: vscode.Uri, doc?: vscode.TextDocument) {
    const path = uri.path;
    const id = idOfFile(path);
    const lang = /\/assets\/[^/]+\/lang\/en_us\.json$/.test(path);
    const provider = /\/context_(?:float|int)_provider\//.test(path) && path.endsWith('.json');
    if (!path.endsWith('.mcfunction') && !id && !lang && !provider) return;
    let facts = emptyFacts();
    try {
      const text = doc?.getText() ?? new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
      if (path.endsWith('.mcfunction')) facts = factsOfFunction(text);
      if (lang) facts.lang = Object.keys(JSON.parse(text) as object);
      if (provider) Object.assign(facts, factsOfProvider(JSON.parse(text)));
    } catch {
      // Unreadable for now; the next change reads it again.
    }
    if (id) facts[id.kind].push(id.id);
    // Its folder may have been removed while it was read.
    if (this.gone(uri)) return;
    this.byFile.set(uri.toString(), facts);
    this.changedNow();
  }
}
