// Just enough of the vscode module to run the extension in the tests.
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';

/** Settings by their whole name (mcsTexter.minecraftFolder); the defaults otherwise. */
export const settings: Record<string, unknown> = {};
/** The pack the workspace has: the test pack, or a copy of it that a test may change. */
export const pack = { root: nodePath.resolve('test', 'advancement', 'pack') };

export class Uri {
  readonly scheme = 'file';
  private constructor(readonly fsPath: string) {}
  static file(p: string) { return new Uri(p); }
  static joinPath(u: Uri, ...parts: string[]) { return new Uri(nodePath.join(u.fsPath, ...parts)); }
  toString() { return 'file:///' + this.fsPath.replace(/\\/g, '/'); }
}
export class RelativePattern { constructor(readonly base: unknown, readonly pattern: string) {} }
export class Range { constructor(...args: number[]) { void args; } }
export class WorkspaceEdit { replace() {} }
export class CodeLens { constructor(readonly range: Range, readonly command?: { title: string; command: string; arguments?: unknown[] }) {} }
export const lenses: any[] = [];
export const languages = { registerCodeLensProvider: (_s: unknown, p: unknown) => { lenses.push(p); return { dispose() {} }; } };
export class EventEmitter<T> { event = (_l: (e: T) => void) => ({ dispose() {} }); fire(_e: T) {} }
export const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 };
export const ViewColumn = { Active: -1, Beside: -2 };
export const StatusBarAlignment = { Left: 1, Right: 2 };

const disposable = { dispose() {} };
const event = () => disposable;

export const commandsRun: { id: string; args: unknown[] }[] = [];
export const registered = new Map<string, (...a: any[]) => unknown>();
export const commands = {
  registerCommand(id: string, f: (...a: any[]) => unknown) { registered.set(id, f); return disposable; },
  async executeCommand(id: string, ...args: unknown[]) { commandsRun.push({ id, args }); return registered.get(id)?.(...args); },
};

export const messages: string[] = [];
export interface FakePanel { title: string; webview: { html: string; posted: any[]; receive?: (m: unknown) => unknown }; }
export const panels: FakePanel[] = [];
/** What is answered where a path is asked for: the one that is offered, or another; null gives up. `asked`: what was offered. */
export const input = { answer: undefined as string | null | undefined, asked: [] as string[] };
export const window = {
  showInputBox: async (o: { value: string }) => { input.asked.push(o.value); return input.answer === null ? undefined : input.answer ?? o.value; },
  activeTextEditor: undefined as unknown,
  createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {}, text: '', tooltip: '', command: '' }),
  showErrorMessage: (m: string) => { messages.push('error: ' + m); return Promise.resolve(); },
  showWarningMessage: (m: string) => { messages.push('warning: ' + m); return Promise.resolve(undefined); },
  showInformationMessage: (m: string) => { messages.push('info: ' + m); return Promise.resolve(undefined); },
  showQuickPick: async (items: unknown[]) => items[0],
  showTextDocument: async () => undefined,
  onDidChangeActiveTextEditor: event,
  registerWebviewPanelSerializer: () => disposable,
  // No editors open yet: no window of them to share.
  tabGroups: { all: [] as unknown[] },
  createWebviewPanel(_type: string, title: string) {
    const panel: FakePanel & Record<string, unknown> = {
      title,
      webview: {
        html: '', posted: [], cspSource: 'vscode-resource:',
        asWebviewUri: (u: Uri) => u,
        postMessage(m: unknown) { panel.webview.posted.push(m); return Promise.resolve(true); },
        onDidReceiveMessage(f: (m: unknown) => unknown) { panel.webview.receive = f; return disposable; },
      } as any,
      onDidChangeViewState: event,
      onDidDispose: event,
      reveal() {},
    };
    panels.push(panel);
    return panel;
  },
};

export const workspace = {
  textDocuments: [] as unknown[],
  getConfiguration: (section?: string) => ({ get: (k: string, d?: unknown) => settings[section ? section + '.' + k : k] ?? d, inspect: () => undefined, update: async () => {} }),
  findFiles: async () => [Uri.file(nodePath.join(pack.root, 'pack.mcmeta'))],
  asRelativePath: (p: string) => p,
  onDidChangeConfiguration: event,
  onDidChangeWorkspaceFolders: event,
  createFileSystemWatcher: () => ({ onDidChange: event, onDidCreate: event, onDidDelete: event, dispose() {} }),
  fs: { delete: async () => {}, stat: async (u: Uri) => { if (!nodeFs.existsSync(u.fsPath)) throw new Error('not there'); return {}; } },
  applyEdit: async () => true,
};
export const env = { language: 'ko', clipboard: { writeText: async () => {} } };
/** Extensions that are installed; a test may add AdvancementER. */
export const installed = new Set<string>();
export const extensions = { getExtension: (id: string) => (installed.has(id) ? { id } : undefined), onDidChange: event };
