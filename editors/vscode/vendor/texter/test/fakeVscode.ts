/** As much of the API of VS Code as the project index uses, run by the tests. */

type Listener<T> = (e: T) => unknown;

export class EventEmitter<T> {
  private listeners: Listener<T>[] = [];
  event = (listener: Listener<T>) => {
    this.listeners.push(listener);
    return new Disposable(() => { this.listeners = this.listeners.filter(l => l !== listener); });
  };
  fire(e: T) { for (const l of this.listeners) l(e); }
  dispose() { this.listeners = []; }
}

export class Disposable {
  constructor(private readonly done: () => void) {}
  static from(...all: { dispose(): unknown }[]) { return new Disposable(() => { for (const d of all) d.dispose(); }); }
  dispose() { this.done(); }
}

export class Uri {
  private constructor(readonly path: string) {}
  static file(path: string) { return new Uri(path); }
  static parse(text: string) { return new Uri(text.replace(/^file:\/\//, '')); }
  toString() { return 'file://' + this.path; }
}

/** What the tests do to the files. */
export const files = {
  created: new EventEmitter<Uri>(),
  changed: new EventEmitter<Uri>(),
  deleted: new EventEmitter<Uri>(),
  /** Answers reads of the disk; a test may hold them back. */
  read: async (_uri: Uri): Promise<Uint8Array> => new Uint8Array(),
  all: [] as Uri[],
};

export const env = { language: 'en' };
export const commands = { executeCommand: async () => undefined };
export const window = { showInformationMessage: async () => undefined };

export const workspace = {
  getConfiguration: () => ({ get: <T>(_name: string, fallback?: T) => fallback }),
  createFileSystemWatcher: () => ({ onDidCreate: files.created.event, onDidChange: files.changed.event, onDidDelete: files.deleted.event, dispose() {} }),
  onDidChangeTextDocument: new EventEmitter<unknown>().event,
  onDidChangeWorkspaceFolders: new EventEmitter<unknown>().event,
  getWorkspaceFolder: () => ({}),
  findFiles: async () => files.all,
  fs: { readFile: (uri: Uri) => files.read(uri) },
};
export class RelativePattern { constructor(readonly base: unknown, readonly pattern: string) {} }
