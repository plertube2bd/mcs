import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import type { PackSources, PackTexture } from './packSprites.ts';

/** The resource packs in the folders that are open. */

const FILES = '**/assets/*/{textures/**/*.png,atlases/*.json}';
const MAX_FILES = 50_000;
const MAX_PICTURE = 4_000_000;
/** Many files change together, as when a branch is switched. */
const SETTLE = 400;

export interface PackFiles { textures: PackTexture[]; sources: PackSources }

export class ResourcePacks implements vscode.Disposable {
  private read?: Promise<PackFiles>;
  /** Changes with every change of the packs. */
  revision = 0;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly subscriptions: vscode.Disposable[] = [this.changed];

  constructor() {
    const watcher = vscode.workspace.createFileSystemWatcher('**/assets/**');
    const change = () => {
      this.read = undefined;
      this.revision++;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.changed.fire(), SETTLE);
    };
    this.subscriptions.push(watcher, watcher.onDidCreate(change), watcher.onDidChange(change), watcher.onDidDelete(change), vscode.workspace.onDidChangeWorkspaceFolders(change));
  }

  dispose() {
    clearTimeout(this.timer);
    for (const s of this.subscriptions) s.dispose();
  }

  files(): Promise<PackFiles> {
    return this.read ??= this.find().catch(e => {
      console.error(e);
      return { textures: [], sources: new Map() };
    });
  }

  async picture(file: string): Promise<{ png: Uint8Array; animated: boolean } | undefined> {
    const uri = vscode.Uri.parse(file);
    if ((await vscode.workspace.fs.stat(uri)).size > MAX_PICTURE) return undefined;
    const png = await vscode.workspace.fs.readFile(uri);
    let animated = false;
    try {
      animated = 'animation' in await json(vscode.Uri.parse(file + '.mcmeta'));
    } catch { /* most have none */ }
    return { png, animated };
  }

  private async find(): Promise<PackFiles> {
    const textures: PackTexture[] = [];
    const sources: PackSources = new Map();
    const uris = await vscode.workspace.findFiles(FILES, '**/node_modules/**', MAX_FILES);
    // The same order each time, whatever the search finds first.
    for (const uri of uris.sort((a, b) => (a.path < b.path ? -1 : 1))) {
      const [, namespace, kind, path] = /^.*\/assets\/([^/]+)\/(textures|atlases)\/(.+)\.(?:png|json)$/.exec(uri.path) ?? [];
      if (kind === 'textures') textures.push({ namespace, path, file: uri.toString() });
      else if (kind === 'atlases' && namespace === 'minecraft') {
        try {
          const read = (await json(uri) as { sources?: unknown }).sources;
          if (Array.isArray(read)) sources.set(path, [...sources.get(path) ?? [], ...read]);
        } catch { /* being written, or broken */ }
      }
    }
    return { textures, sources };
  }
}

async function json(uri: vscode.Uri): Promise<object> {
  // Comments and trailing commas do not keep the game from reading it.
  const value = jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8').replace(/^\uFEFF/, ''), [], { allowTrailingComma: true }) as unknown;
  if (typeof value !== 'object' || !value) throw new Error('not an object');
  return value;
}
