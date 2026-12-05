import * as vscode from 'vscode';
import { webviewHtml } from '../webviewHtml.ts';
import { fromLines, fromRuns, linesToRuns, splitLines, toRuns, type Run } from './component.ts';
import type { VersionChoice } from './definitions.ts';
import type { Found } from './detect.ts';
import { layOut, type Layout, type Quote } from './format.ts';
import { ACTIONS, type ShortcutSettings } from './shortcuts.ts';
import type { FromTextWebview, OutputLines, SpriteImage, SpriteList, ToTextWebview } from './protocol.ts';
import { parseValue } from './snbt.ts';
import type { Definitions } from './schema.ts';
import type { Completer } from './completer.ts';
import { language, t } from '../l10n.ts';
import { textStrings } from './strings.ts';
import * as mcs from '../../../../src/mcsView.ts';

export const VIEW_TYPE = 'mcsTexter.text';
const TAB_SIZE = 'mcsTexter.tabSize';

/** Spaces per level of indentation in JSON. */
function tabSize(uri: vscode.Uri): number {
  const value = vscode.workspace.getConfiguration(undefined, uri).get<unknown>(TAB_SIZE);
  // settings.json is written by hand, so it may hold anything.
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 16 ? value : 4;
}

const SHORTCUTS = 'mcsTexter.shortcuts';
export function shortcuts(): ShortcutSettings {
  const set = vscode.workspace.getConfiguration(SHORTCUTS);
  return Object.fromEntries(ACTIONS.map(a => [a, set.get<unknown>(a)]));
}

/** Where text is on a sign, by the label of what was found. */
const SIGN = /\b(front_text|back_text|Text[1-4])\b/;
const SHOW_LISTS = 'mcsTexter.showLists';
/** Only true, since settings.json may hold anything. */
const showLists = () => vscode.workspace.getConfiguration().get<unknown>(SHOW_LISTS) === true;

/** Remembers the height of the output for every tab. */
export interface OutputLinesStore {
  get(): OutputLines;
  set(lines: OutputLines): void;
}

export interface SpriteSource {
  list(version: string): Promise<SpriteList>;
  images(version: string, keys: string[]): Promise<Record<string, SpriteImage | null>>;
}

export interface VersionSource {
  definitions(uri: vscode.Uri): Definitions;
  choice(uri: vscode.Uri): VersionChoice;
  set(uri: vscode.Uri, version: string): Promise<void>;
}

/** One question at a time when several tabs close together. */
let questions: Promise<unknown> = Promise.resolve();

/** One tab of the editor window. Follows one component of one document as both change. */
export class TextPanel {
  private readonly panel: vscode.WebviewPanel;
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly disposed = new vscode.EventEmitter<void>();
  readonly onDidDispose = this.disposed.event;

  private document?: vscode.TextDocument;
  private found?: Found;
  private lastLabel = '';
  /** Component text as last read from or written to the document. */
  private source = '';
  private start = 0;
  private revision = 0;
  private ready = false;
  private opened = false;
  private closed = false;
  /** Unsaved content, on one line. Reaches the file only when saved. */
  private draft?: string;
  /** The Minecraft version the draft is written for. */
  private version = '';
  private conflict = false;
  /** Showing unsaved content from before a restart that is not linked to the file; see `open`. */
  private orphan = false;
  private orphanDraft?: string;
  /** Set while the component is deleted from the file: never mistake the next one for it. */
  private deleted?: { at: number; inside: number };
  private saving: Promise<unknown> = Promise.resolve();
  private readonly dist: vscode.Uri;

  constructor(extensionUri: vscode.Uri, private readonly find: (doc: vscode.TextDocument) => Found[], private readonly versions: VersionSource, private readonly outputLines: OutputLinesStore, private readonly sprites: SpriteSource, private readonly completer: Completer, column: vscode.ViewColumn, restored?: vscode.WebviewPanel) {
    const dist = vscode.Uri.joinPath(extensionUri, 'dist');
    const options = { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [dist] };
    // A tab that VS Code brings back after a restart is filled anew.
    this.panel = restored ?? vscode.window.createWebviewPanel(VIEW_TYPE, t('Text Component'), column, options);
    if (restored) restored.webview.options = options;
    this.dist = dist;
    this.panel.webview.html = webviewHtml(this.panel.webview, dist, 'text', textStrings(), language());
    this.subscriptions.push(
      this.panel.webview.onDidReceiveMessage((m: FromTextWebview) => this.receive(m)),
      vscode.workspace.onDidChangeTextDocument(e => {
        if (e.document.uri.toString() !== this.document?.uri.toString()) return;
        // After its tab was closed, the file comes back as another document.
        this.document = e.document;
        this.documentChanged(e.contentChanges);
      }),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (this.found && e.affectsConfiguration(TAB_SIZE, this.document?.uri)) this.post({ type: 'layout', layout: this.layout() });
        if (e.affectsConfiguration(SHOW_LISTS)) this.post({ type: 'showLists', showLists: showLists() });
        if (e.affectsConfiguration(SHORTCUTS)) this.post({ type: 'shortcuts', shortcuts: shortcuts() });
      }),
      vscode.workspace.onDidCloseTextDocument(d => { if (d === this.document) this.panel.dispose(); }),
    );
    this.panel.onDidDispose(() => {
      this.closed = true;
      this.disposed.fire();
      this.disposed.dispose();
      // A closing panel cannot be held open, so ask afterwards. Until then it keeps following the file,
      // which another tab may be saving to.
      questions = questions.then(() => this.askToSave()).catch(console.error)
        .finally(() => vscode.Disposable.from(...this.subscriptions).dispose());
    });
  }

  /** The editor's title, without the mark for unsaved changes. */
  get title(): string {
    const doc = this.document;
    return doc ? `${this.lastLabel} - ${doc.uri.path.split('/').pop()}:${mcs.posAt(doc, this.start).line + 1}` : this.lastLabel;
  }

  reveal() { this.panel.reveal(undefined, false); }

  /** Loads the page anew in the language now set; what is written stays, as on any reload. */
  relocalize() {
    if (this.closed) return;
    this.ready = false;
    this.panel.webview.html = webviewHtml(this.panel.webview, this.dist, 'text', textStrings(), language());
  }

  outputLinesChanged() {
    this.post({ type: 'outputLines', outputLines: this.outputLines.get() });
  }

  /** Closes without asking. */
  dispose() {
    this.draft = undefined;
    this.panel.dispose();
  }

  /**
   * `draft` is unsaved content that a restarted VS Code kept. As an `orphan` it is only shown:
   * `found` may be another component, which saving would overwrite.
   */
  open(document: vscode.TextDocument, found: Found, draft?: string, orphan = false) {
    this.document = document;
    this.version = this.versions.definitions(document.uri).version;
    this.orphan = orphan;
    this.orphanDraft = orphan ? draft : undefined;
    this.setDraft(orphan ? undefined : draft);
    this.deleted = undefined;
    this.opened = true;
    this.load(found);
  }

  isShowing(document: vscode.TextDocument, found: Found): boolean {
    return !this.orphan && this.document?.uri.toString() === document.uri.toString() && this.found?.start === found.start;
  }

  /** Asks what to do with the unsaved content of a closed tab. */
  private async askToSave() {
    if (this.draft === undefined) return;
    const save: vscode.MessageItem = { title: t('Save') };
    const answer = await vscode.window.showWarningMessage(
      t('Save the changes to the text component "{0}"?', this.title),
      { modal: true, detail: t('Your changes will be lost if you do not save them.') },
      save, { title: t("Don't Save"), isCloseAffordance: true });
    if (answer === save && !(await this.save())) {
      void vscode.window.showErrorMessage(t('The text component could not be saved because it is no longer in the file.'));
    }
  }

  private setDraft(draft: string | undefined) {
    this.draft = draft;
    if (draft === undefined) this.conflict = false;
    this.updateTitle();
  }

  private updateTitle() {
    if (this.closed || !this.document) return;
    this.panel.title = (this.draft === undefined ? '' : '● ') + this.title;
  }

  private anchorReal = 0; // .mcs: where `start` is in the real file

  private load(found: Found) {
    const doc = this.document!;
    this.found = found;
    this.lastLabel = found.label;
    this.start = found.start;
      this.anchorReal = mcs.toReal(this.document!, found.start);
    this.source = mcs.text(doc).slice(found.start, found.end);
    this.revision++;
    this.updateTitle();
    this.sendState();
  }

  private post(message: ToTextWebview) {
    if (this.ready && !this.closed) void this.panel.webview.postMessage(message);
  }

  private sendState() {
    if (!this.document || !this.found?.runs) return this.post({ type: 'lost' });
    this.post({
      type: 'state',
      state: {
        revision: this.revision,
        title: this.found.label,
        detail: this.detail(),
        runs: this.found.runs,
        layout: this.layout(),
        lines: this.found.lines,
        version: this.version,
        choice: this.versions.choice(this.document.uri),
        keybinds: this.versions.definitions(this.document.uri).keybinds,
        entityTypes: this.versions.definitions(this.document.uri).entityTypes ?? [],
        shortcuts: shortcuts(),
        onSign: SIGN.test(this.found.label),
        macro: this.found.macro,
        showLists: showLists(),
        source: this.shownSource(),
        outputLines: this.outputLines.get(),
        opened: this.opened,
        draft: this.draftRuns(),
        place: { uri: this.document.uri.toString(), start: this.start, label: this.found.label, text: this.source },
        conflict: this.conflict,
        orphan: this.orphan,
      },
    });
    if (this.ready) this.opened = false;
  }

  private draftRuns(): Run[] | undefined {
    const draft = this.draft ?? this.orphanDraft;
    return draft === undefined ? undefined : (this.found?.lines ? linesToRuns : toRuns)(parseValue(draft).value, this.version);
  }

  /** Reads the component again, and rewrites unsaved content, for another version of the game. */
  versionChanged() {
    if (!this.document) return;
    const { version } = this.versions.definitions(this.document.uri);
    this.post({ type: 'version', choice: this.versions.choice(this.document.uri) });
    if (version === this.version || this.orphan) return;
    const runs = this.draftRuns();
    this.version = version;
    if (runs && this.found) this.draft = this.found.lines ? fromLines(splitLines(runs), version) : fromRuns(runs, version);
    const found = this.find(this.document).find(f => f.start === this.start);
    if (found?.runs) this.load(found);
    else if (this.found) {
      this.found = undefined;
      this.revision++;
      this.post({ type: 'lost' });
    }
  }

  private detail(): string {
    const doc = this.document!;
    return `${vscode.workspace.asRelativePath(doc.uri)}:${mcs.posAt(doc, this.start).line + 1}`;
  }

  private layout(): Layout {
    const { inline, lines, quoted } = this.found!;
    const quote: Quote | undefined = quoted ? { style: inline ? 'snbt' : 'json', lines } : undefined;
    if (inline) return { inline: true, quote };
    const doc = this.document!;
    const line = doc.lineAt(mcs.posAt(doc, this.start).line).text;
    return {
      inline: false,
      quote,
      indent: ' '.repeat(tabSize(doc.uri)),
      base: /^\s*/.exec(line)![0],
      eol: doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
    };
  }

  private shownSource(): string {
    const layout = this.layout();
    return layout.inline ? this.source : this.source.replaceAll(layout.eol + layout.base, '\n');
  }

  /** Also after the version or the game folder was changed. */
  async sendSprites() {
    this.post({ type: 'sprites', list: await this.sprites.list(this.version) });
  }

  private async receive(message: FromTextWebview) {
    switch (message.type) {
      case 'ready':
        // Also sent again when the page reloads, as happens on moving between windows.
        this.ready = true;
        this.sendState();
        break;
      case 'draft':
        if (message.revision === this.revision && this.found) this.setDraft(message.source ?? undefined);
        break;
      case 'save':
        if (message.revision === this.revision && this.found) this.setDraft(message.source ?? undefined);
        await this.save();
        break;
      case 'version':
        if (this.document) await this.versions.set(this.document.uri, message.version).then(undefined, e => vscode.window.showErrorMessage(String(e instanceof Error ? e.message : e)));
        // Shows what it is now, whether that worked or not.
        this.versionChanged();
        break;
      case 'outputLines':
        this.outputLines.set(message.outputLines);
        break;
      case 'complete': {
        if (!this.document) break;
        this.post({ type: 'completions', id: message.id, answer: await this.completer.complete(message.question, this.versions.definitions(this.document.uri)) });
        break;
      }
      case 'sprites':
        await this.sendSprites();
        break;
      case 'spriteImages':
        this.post({ type: 'spriteImages', images: await this.sprites.images(this.version, message.sprites) });
        break;
      case 'copy':
        await vscode.env.clipboard.writeText(message.text);
        this.post({ type: 'copied' });
        break;
      case 'showSource': {
        if (!this.document) return;
        const doc = this.document;
        const range = new vscode.Range(mcs.posAt(doc, this.start), mcs.posAt(doc, this.start + this.source.length));
        const visible = vscode.window.visibleTextEditors.find(e => e.document === doc);
        await vscode.window.showTextDocument(doc, { viewColumn: visible?.viewColumn ?? vscode.ViewColumn.One, selection: range });
      }
    }
  }

  /** Writes the draft into the file and saves the file. */
  private save(): Promise<boolean> {
    const result = this.saving.then(() => this.write());
    this.saving = result.catch(() => {});
    return result;
  }

  private async write(): Promise<boolean> {
    if (!this.document) return false;
    if (this.document.isClosed) {
      // Its tab was closed; bring the file back and find the component again.
      this.document = await vscode.workspace.openTextDocument(this.document.uri);
      this.reload();
    }
    const doc = this.document;
    const draft = this.draft;
    if (draft === undefined) return saveFile(doc);
    if (!this.found) return false;
    const text = layOut(draft, this.layout());
    const previous = this.source;
    if (text !== previous) {
      const edit = new vscode.WorkspaceEdit();
      const from = mcs.posAt(doc, this.start);
      edit.replace(doc.uri, new vscode.Range(from, mcs.posAt(doc, this.start + previous.length)), mcs.escape(doc, from, text));
      this.source = text; // so our own change event is recognised
      if (!(await vscode.workspace.applyEdit(edit))) {
        this.source = previous;
        return false;
      }
    }
    // Saved only once it is on the disk: until then the draft and its mark stay, and saving again tries again.
    if (!(await saveFile(doc))) return false;
    // More may have been typed meanwhile.
    if (this.draft === draft) this.setDraft(undefined);
    this.conflict = false;
    this.post({ type: 'saved', source: draft, text: this.source });
    return true;
  }

  private documentChanged(changes: readonly vscode.TextDocumentContentChangeEvent[]) {
    if (!changes.length || this.orphan) return;
    if (this.document && mcs.isMcs(this.document.uri)) {
      const moved = mcs.follow(this.document, this.anchorReal, changes);
      this.anchorReal = moved.real;
      if (moved.offset >= 0) this.start = moved.offset;
      return this.reload();
    }
    let start = this.start;
    const end = start + this.source.length;
    for (const c of changes) {
      if (this.deleted) {
        // Put back, by undo for example.
        const { at, inside } = this.deleted;
        if (c.rangeOffset === at && c.text.startsWith(this.source, inside)) {
          this.deleted = undefined;
          start = at + inside;
        }
        continue;
      }
      if (c.text === '' && end > start && c.rangeOffset <= this.start && c.rangeOffset + c.rangeLength >= end) {
        this.deleted = { at: c.rangeOffset, inside: this.start - c.rangeOffset };
        continue;
      }
      if (c.rangeOffset + c.rangeLength <= this.start && c.rangeOffset < this.start) start += c.text.length - c.rangeLength;
    }
    this.start = start;
    this.reload();
  }

  private reload() {
    // The pack may have been changed without notice.
    if (this.versions.definitions(this.document!.uri).version !== this.version) return this.versionChanged();
    const text = mcs.text(this.document!);
    const all = this.find(this.document!);
    // Prefer the exact spot; otherwise the same thing in the command around it (its target may have been edited).
    const label = this.found?.label ?? this.lastLabel;
    const near = all.filter(f => f.label === label && f.lineStart <= this.start && this.start <= f.lineEnd);
    const nearest = (list: Found[]) => list.sort((a, b) => Math.abs(a.start - this.start) - Math.abs(b.start - this.start))[0];
    const exact = all.find(f => f.start === this.start);
    // With unsaved content, never take a different component for this one.
    const found = this.deleted ? undefined
      : exact && (this.draft === undefined || exact.label === label) ? exact
      : nearest(near) ?? nearest(all.filter(f => f.label === label && text.slice(f.start, f.end) === this.source));
    if (!found?.runs) {
      if (this.found) {
        this.found = undefined;
        this.revision++;
        this.post({ type: 'lost' });
      }
      return;
    }
    if (this.found && this.draft !== undefined && text.slice(found.start, found.end) !== this.source) {
      // Keep what is being written; saving replaces the new text.
      this.found = found;
      this.start = found.start;
      this.anchorReal = mcs.toReal(this.document!, found.start);
      this.source = text.slice(found.start, found.end);
      this.conflict = true;
      this.updateTitle();
      this.post({ type: 'moved', detail: this.detail(), start: this.start, text: this.source });
      this.post({ type: 'conflict' });
      return;
    }
    const same = this.found && text.slice(found.start, found.end) === this.source;
    if (same) {
      this.start = found.start;
      this.anchorReal = mcs.toReal(this.document!, found.start);
      this.found = found;
      this.updateTitle();
      this.post({ type: 'moved', detail: this.detail(), start: this.start, text: this.source });
    } else {
      this.load(found);
    }
  }
}

async function saveFile(doc: vscode.TextDocument): Promise<boolean> {
  try {
    return await doc.save();
  } catch (e) {
    console.error(e);
    return false;
  }
}
