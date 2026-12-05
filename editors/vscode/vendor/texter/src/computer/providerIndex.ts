import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { PROVIDER_GLOB, type ProviderKind, detectKind, providerId } from './detect.ts';
import { tr } from './i18n.ts';

export interface ProviderEntry {
  uri: vscode.Uri;
  kind: ProviderKind;
  id?: string;
}

export interface RefMap {
  [id: string]: { kind: ProviderKind; json: unknown };
}

/** Keeps track of every context provider JSON file in the workspace. */
export class ProviderIndex implements vscode.Disposable {
  private entries = new Map<string, ProviderEntry>();
  private jsonCache = new Map<string, unknown>();
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;
  private readonly disposables: vscode.Disposable[] = [];

  constructor() {
    const watcher = vscode.workspace.createFileSystemWatcher(PROVIDER_GLOB);
    this.disposables.push(
      watcher,
      watcher.onDidCreate((u) => this.add(u)),
      watcher.onDidDelete((u) => { this.entries.delete(u.toString()); this.jsonCache.delete(u.toString()); this._onDidChange.fire(); }),
      watcher.onDidChange((u) => { this.jsonCache.delete(u.toString()); this._onDidChange.fire(); }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (this.entries.has(e.document.uri.toString())) this.jsonCache.delete(e.document.uri.toString());
      }),
      vscode.workspace.onDidOpenTextDocument((d) => { if (detectKind(d.uri.fsPath) && d.uri.scheme === 'file') this.add(d.uri); }),
      this._onDidChange,
    );
  }

  async scan(): Promise<void> {
    const files = await vscode.workspace.findFiles(PROVIDER_GLOB, '**/node_modules/**');
    this.entries.clear();
    this.jsonCache.clear();
    for (const u of files) this.addSilently(u);
    this._onDidChange.fire();
  }

  private addSilently(u: vscode.Uri): boolean {
    const kind = detectKind(u.fsPath);
    if (!kind || this.entries.has(u.toString())) return false;
    this.entries.set(u.toString(), { uri: u, kind, id: providerId(u.fsPath) });
    return true;
  }

  private add(u: vscode.Uri) {
    if (this.addSilently(u)) this._onDidChange.fire();
  }

  all(): ProviderEntry[] {
    return [...this.entries.values()].sort((a, b) => (a.id ?? a.uri.fsPath).localeCompare(b.id ?? b.uri.fsPath));
  }

  get size() { return this.entries.size; }

  byId(id: string, kind?: ProviderKind): ProviderEntry | undefined {
    const norm = id.includes(':') ? id : `minecraft:${id}`;
    return this.all().find((e) => e.id === norm && (!kind || e.kind === kind));
  }

  private async readJson(e: ProviderEntry): Promise<unknown> {
    const key = e.uri.toString();
    if (this.jsonCache.has(key)) return this.jsonCache.get(key);
    let text: string;
    const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === key);
    if (open) text = open.getText();
    else text = Buffer.from(await vscode.workspace.fs.readFile(e.uri)).toString('utf8');
    const errors: jsonc.ParseError[] = [];
    const json = jsonc.parse(text, errors, { allowTrailingComma: true });
    const val = errors.length ? undefined : json;
    this.jsonCache.set(key, val);
    return val;
  }

  /** id → parsed JSON for every provider, used for evaluating references. */
  async refs(): Promise<RefMap> {
    const out: RefMap = {};
    await Promise.all(this.all().map(async (e) => {
      if (!e.id) return;
      try { out[e.id] = { kind: e.kind, json: await this.readJson(e) }; } catch { /* ignore */ }
    }));
    return out;
  }

  dispose() { this.disposables.forEach((d) => d.dispose()); }
}

// ───────────────────────────── tree view ─────────────────────────────

type Node =
  | { t: 'kind'; kind: ProviderKind }
  | { t: 'ns'; kind: ProviderKind; ns: string }
  | { t: 'file'; entry: ProviderEntry };

export class ProviderTree implements vscode.TreeDataProvider<Node> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly index: ProviderIndex) {
    index.onDidChange(() => this._onDidChangeTreeData.fire());
  }

  getChildren(el?: Node): Node[] {
    const all = this.index.all();
    if (!el) {
      return (['float', 'int'] as ProviderKind[]).filter((k) => all.some((e) => e.kind === k)).map((kind) => ({ t: 'kind', kind }));
    }
    if (el.t === 'kind') {
      const ns = [...new Set(all.filter((e) => e.kind === el.kind).map((e) => (e.id ?? '?:').split(':')[0]))].sort();
      return ns.map((n) => ({ t: 'ns', kind: el.kind, ns: n }));
    }
    if (el.t === 'ns') {
      return all.filter((e) => e.kind === el.kind && (e.id ?? '?:').split(':')[0] === el.ns).map((entry) => ({ t: 'file', entry }));
    }
    return [];
  }

  getTreeItem(el: Node): vscode.TreeItem {
    if (el.t === 'kind') {
      const n = this.index.all().filter((e) => e.kind === el.kind).length;
      const it = new vscode.TreeItem(el.kind === 'float' ? 'Context Float Provider' : 'Context Int Provider', vscode.TreeItemCollapsibleState.Expanded);
      it.description = `${n}`;
      it.iconPath = new vscode.ThemeIcon(el.kind === 'float' ? 'symbol-number' : 'symbol-numeric');
      return it;
    }
    if (el.t === 'ns') {
      const it = new vscode.TreeItem(el.ns, vscode.TreeItemCollapsibleState.Expanded);
      it.iconPath = new vscode.ThemeIcon('symbol-namespace');
      return it;
    }
    const e = el.entry;
    const path = e.id ? e.id.split(':')[1] : vscode.workspace.asRelativePath(e.uri);
    const it = new vscode.TreeItem(path, vscode.TreeItemCollapsibleState.None);
    it.resourceUri = e.uri;
    it.iconPath = new vscode.ThemeIcon('symbol-operator');
    it.description = e.kind.toUpperCase();
    it.tooltip = new vscode.MarkdownString(`**${e.id ?? path}** · ${e.kind} provider\n\n${tr('x.treeTip')}`);
    it.contextValue = 'providerFile';
    it.command = { command: 'vscode.open', title: 'Open', arguments: [e.uri] };
    return it;
  }
}
