import * as vscode from 'vscode';
import { FILE } from '../erLinks.ts';
import { webviewHtml } from '../webviewHtml.ts';
import { attachTabIcon } from '../tabIcons.ts';
import { fromLines, fromRuns, linesToRuns, splitLines, toRuns, type Run } from './component.ts';
import { recentCount, type Recent } from './colors.ts';
import type { VersionChoice } from './definitions.ts';
import { Book, booksOf, EMPTY_PAGE, type Page } from './book.ts';
import type { Found } from './detect.ts';
import { layOut, type Layout, type Quote } from './format.ts';
import { ACTIONS, type ShortcutSettings } from './shortcuts.ts';
import type { FromTextWebview, OutputLines, PageState, SpriteImage, SpriteList, ToTextWebview } from './protocol.ts';
import { parseValue } from './snbt.ts';
import type { Definitions } from './schema.ts';
import type { Completer } from './completer.ts';
import { htmlLang, language, t } from '../lang.ts';
import { textStrings } from './strings.ts';
import * as mcs from '../../../../src/mcsView.ts';
import { follow } from './follow.ts';
import { supports } from './versions.ts';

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

const RECENT_COLORS = 'mcsTexter.recentColors';

/** The colors and gradients used last, in any tab. */
export interface RecentColorsStore {
  get(): string[];
  add(color: string): void;
}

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
  /** Set when the pages of a written book are edited; `source` and `start` are then those of the whole list. */
  private book?: Book;
  private bookLabel = '';
  /** Component text as last read from or written to the document. */
  private source = '';
  private startAt = 0;
  private startReal = 0; // .mcs: where start is in the real file
  private realFile = ''; // the file as it was then
  private realText = ''; // the component as it is written there
  private get start(): number { return this.startAt; }
  private set start(at: number) {
    this.startAt = at;
    if (!this.document || !mcs.isMcs(this.document.uri)) return;
    this.startReal = mcs.toReal(this.document, at);
    this.realFile = this.document.getText();
  }
  private revision = 0;
  private ready = false;
  private opened = false;
  private closed = false;
  /** Unsaved content, on one line. Reaches the file only when saved. */
  private own?: string;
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
  private readonly refreshIcon: () => void;

  constructor(extensionUri: vscode.Uri, private readonly find: (doc: vscode.TextDocument) => Found[], private readonly versions: VersionSource, private readonly outputLines: OutputLinesStore, private readonly recent: RecentColorsStore, private readonly sprites: SpriteSource, private readonly completer: Completer, column: vscode.ViewColumn, restored?: vscode.WebviewPanel) {
    const dist = vscode.Uri.joinPath(extensionUri, 'dist');
    const options = { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [dist] };
    // A tab that VS Code brings back after a restart is filled anew.
    this.panel = restored ?? vscode.window.createWebviewPanel(VIEW_TYPE, t('text.textComponent'), column, options);
    if (restored) restored.webview.options = options;
    this.dist = dist;
    this.panel.webview.html = webviewHtml(this.panel.webview, dist, 'text', textStrings(), htmlLang(language()));
    this.refreshIcon = attachTabIcon(this.panel, 'text', () => this.document?.uri);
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
        if (e.affectsConfiguration(RECENT_COLORS)) this.recentColorsChanged();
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

  /** The unsaved content of what is shown. */
  private get draft(): string | undefined {
    const page = this.book?.current;
    if (!this.book) return this.own;
    return page?.fresh && page.draft === EMPTY_PAGE ? undefined : page?.draft;
  }
  private set draft(draft: string | undefined) {
    const page = this.book?.current;
    if (page) page.draft = draft ?? (page.fresh ? EMPTY_PAGE : undefined);
    else this.own = draft;
  }
  private get unsaved(): boolean { return this.book ? this.book.unsaved : this.own !== undefined; }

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
    this.panel.webview.html = webviewHtml(this.panel.webview, this.dist, 'text', textStrings(), htmlLang(language()));
  }

  outputLinesChanged() {
    this.post({ type: 'outputLines', outputLines: this.outputLines.get() });
  }

  recentColorsChanged() {
    this.post({ type: 'recentColors', recentColors: this.recentColors() });
  }

  private recentColors(): Recent {
    return { colors: this.recent.get(), count: recentCount(vscode.workspace.getConfiguration().get<unknown>(RECENT_COLORS)) };
  }

  /** Closes without asking. */
  dispose() {
    this.book = undefined;
    this.own = undefined;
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
    this.refreshIcon();
    const at = found.page && booksOf(this.find(document)).find(b => b.start === found.page!.start);
    if (!at) return this.load(found);
    const text = mcs.text(document);
    this.book = new Book(text, at, found.page!.index);
    this.bookLabel = at.label;
    this.start = at.start;
    this.source = text.slice(at.start, at.end);
    this.showPage();
  }

  /** All pages of a book are in one tab. */
  isShowing(document: vscode.TextDocument, found: Found): boolean {
    if (this.orphan || this.document?.uri.toString() !== document.uri.toString()) return false;
    return this.book ? !!this.found && found.page?.start === this.start : this.found?.start === found.start;
  }

  /** Turns to a page of the book shown. */
  turnTo(found: Found) {
    const index = this.book?.pages.findIndex(p => p.origin === found.page?.index) ?? -1;
    if (index < 0 || index === this.book!.index) return;
    this.book!.index = index;
    this.opened = true;
    this.showPage();
  }

  // ---------- pages of a book ----------

  /** Shows the page that is chosen now. */
  private showPage() {
    this.found = this.pageFound();
    this.lastLabel = this.found.label;
    this.revision++;
    this.updateTitle();
    this.sendState();
  }

  private pageFound(): Found {
    const book = this.book!, page = book.current;
    const label = `${this.bookLabel}[${book.index}]`;
    if (page.found) return { ...page.found, label };
    // As the other pages of the book are.
    const like = book.pages.find(p => p.found)?.found;
    return {
      label, start: this.start, end: this.start, lineStart: this.start, lineEnd: this.start,
      inline: like?.inline ?? !/\.(json|mcmeta)$/.test(this.document!.uri.path), lines: false,
      quoted: !supports(this.version, 'snbt'), macro: like?.macro,
      runs: page.fresh ? [] : undefined,
    };
  }

  private pageState(): PageState | undefined {
    return this.book && { index: this.book.index, count: this.book.pages.length, unsaved: this.book.unsavedElsewhere };
  }

  private layPage(page: Page): string {
    const like = page.found ?? this.pageFound();
    return layOut(page.draft!, this.layout({ ...like, quoted: page.found ? page.found.quoted : !supports(this.version, 'snbt') }, page.base));
  }

  private async page(action: 'previous' | 'next' | 'delete', revision: number) {
    if (!this.book || !this.found || revision !== this.revision || this.closed) return;
    if (action !== 'delete') this.book.turn(action === 'next' ? 1 : -1);
    else if (this.book.pages.length > 1) this.book.remove();
    else {
      // Without pages there is nothing left to show: written at once, and closed.
      const { current, changed } = this.book;
      this.book.remove();
      if (await this.write()) return this.dispose();
      this.book.pages.push(current);
      this.book.changed = changed;
      void vscode.window.showErrorMessage(t('text.theTextComponentCouldNot'));
    }
    this.opened = true;
    this.showPage();
  }

  /** Finds the book again after the file changed. */
  private reloadBook(book: Book) {
    const text = mcs.text(this.document!);
    const at = this.deleted ? undefined : this.nearest(booksOf(this.find(this.document!)), this.bookLabel, text);
    if (!at) return this.lose();
    const now = text.slice(at.start, at.end);
    const same = now === this.source;
    const shown = !!this.found;
    this.start = at.start;
    this.source = now;
    this.bookLabel = at.label;
    if (same) book.attach(text, at);
    else if (!book.unsaved) this.book = new Book(text, at, book.index);
    else {
      book.detach(text, at);
      this.conflict = true;
    }
    if (!shown || (!same && !this.conflict)) return this.showPage();
    this.found = this.pageFound();
    this.updateTitle();
    this.post({ type: 'moved', detail: this.detail(), start: this.start, text: this.source });
    if (!same) {
      this.post({ type: 'pages', pages: this.pageState()! });
      this.post({ type: 'conflict' });
    }
  }

  private async writeBook(book: Book): Promise<boolean> {
    const doc = this.document!;
    if (!book.unsaved) return saveFile(doc);
    if (!this.found) return false;
    const drafts = new Map(book.pages.map(p => [p, p.draft]));
    const text = book.write(p => this.layPage(p));
    const previous = this.source;
    if (text !== previous) {
      const origins = book.pages.map(p => p.origin);
      // As it will be in the file: our own change event finds it so.
      book.pages.forEach((p, i) => { p.origin = i; });
      this.source = text;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(doc.uri, new vscode.Range(mcs.posAt(doc, this.start), mcs.posAt(doc, this.start + previous.length)), mcs.escape(doc, mcs.posAt(doc, this.start), text));
      if (!(await vscode.workspace.applyEdit(edit))) {
        book.pages.forEach((p, i) => { p.origin = origins[i]; });
        this.source = previous;
        return false;
      }
    }
    if (!(await saveFile(doc))) return false;
    const shown = book.pages.length ? drafts.get(book.current) : undefined;
    const blank = book.current?.fresh && shown === EMPTY_PAGE;
    // More may have been typed meanwhile.
    for (const p of book.pages) {
      p.fresh = undefined;
      if (p.draft === drafts.get(p)) p.draft = undefined;
    }
    book.changed = false;
    this.conflict = false;
    this.updateTitle();
    if (shown !== undefined && !blank) this.post({ type: 'saved', source: shown, text: book.current.text });
    if (book.pages.length) this.post({ type: 'pages', pages: this.pageState()! });
    return true;
  }

  // ---------- content ----------

  /** Asks what to do with the unsaved content of a closed tab. */
  private async askToSave() {
    if (!this.unsaved) return;
    const save: vscode.MessageItem = { title: t('text.save') };
    const answer = await vscode.window.showWarningMessage(
      t('text.saveTheChangesToThe', this.title),
      { modal: true, detail: t('text.yourChangesWillBeLost') },
      save, { title: t('text.donTSave'), isCloseAffordance: true });
    if (answer === save && !(await this.save())) {
      void vscode.window.showErrorMessage(t('text.theTextComponentCouldNot'));
    }
  }

  private setDraft(draft: string | undefined) {
    this.draft = draft;
    if (!this.unsaved) this.conflict = false;
    this.updateTitle();
  }

  private updateTitle() {
    if (this.closed || !this.document) return;
    this.panel.title = (this.unsaved ? '● ' : '') + this.title;
  }

  private load(found: Found) {
    const doc = this.document!;
    this.found = found;
    this.lastLabel = found.label;
    this.start = found.start;
    this.source = mcs.text(doc).slice(found.start, found.end);
    this.revision++;
    this.updateTitle();
    this.sendState();
  }

  private post(message: ToTextWebview) {
    if (this.ready && !this.closed) void this.panel.webview.postMessage(message);
  }

  private sendState() {
    if (!this.document || !this.found?.runs) return this.post({ type: 'lost', pages: this.found && this.pageState() });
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
        recentColors: this.recentColors(),
        source: this.shownSource(),
        pages: this.pageState(),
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
    if (this.book) return this.bookVersionChanged(this.book, version);
    const runs = this.draftRuns();
    this.version = version;
    if (runs && this.found) this.draft = this.found.lines ? fromLines(splitLines(runs), version) : fromRuns(runs, version);
    const found = this.find(this.document).find(f => f.start === this.start);
    if (found?.runs) this.load(found);
    else this.lose();
  }

  private bookVersionChanged(book: Book, version: string) {
    for (const p of book.pages) {
      if (p.draft !== undefined && p.draft !== EMPTY_PAGE) p.draft = fromRuns(toRuns(parseValue(p.draft).value, this.version), version);
    }
    this.version = version;
    const text = mcs.text(this.document!);
    const at = booksOf(this.find(this.document!)).find(b => b.start === this.start);
    if (!at || text.slice(at.start, at.end) !== this.source) return this.reloadBook(book);
    book.attach(text, at);
    this.showPage();
  }

  /** What was shown is gone from the file, or cannot be read. */
  private lose() {
    if (!this.found) return;
    this.found = undefined;
    this.revision++;
    this.post({ type: 'lost' });
  }

  private detail(): string {
    const doc = this.document!;
    return `${vscode.workspace.asRelativePath(doc.uri)}:${mcs.posAt(doc, this.start).line + 1}`;
  }

  private layout({ inline, lines, quoted }: Found = this.found!, base = this.book?.current.base): Layout {
    const quote: Quote | undefined = quoted ? { style: inline ? 'snbt' : 'json', lines } : undefined;
    if (inline) return { inline: true, quote };
    const doc = this.document!;
    return {
      inline: false,
      quote,
      indent: ' '.repeat(tabSize(doc.uri)),
      base: base ?? /^\s*/.exec(doc.lineAt(mcs.posAt(doc, this.start).line).text)![0],
      eol: doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
    };
  }

  private shownSource(): string {
    const layout = this.layout();
    const page = this.book?.current;
    const source = page ? (page.fresh ? layOut(EMPTY_PAGE, layout) : page.text) : this.source;
    return layout.inline ? source : source.replaceAll(layout.eol + layout.base, '\n');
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
      case 'page':
        // After a save that is under way, which knows the pages by their places.
        await (this.saving = this.saving.then(() => this.page(message.action, message.revision)).catch(console.error));
        break;
      case 'version':
        if (this.document) await this.versions.set(this.document.uri, message.version).then(undefined, e => vscode.window.showErrorMessage(String(e instanceof Error ? e.message : e)));
        // Shows what it is now, whether that worked or not.
        this.versionChanged();
        break;
      case 'outputLines':
        this.outputLines.set(message.outputLines);
        break;
      case 'usedColor':
        this.recent.add(message.color);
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
      case 'editDialog':
        if (this.document) await vscode.commands.executeCommand('mcsTexter.tags.editId', FILE + 'dialog', message.id, this.document.uri);
        break;
      case 'showSource': {
        if (!this.document) return;
        const doc = this.document;
        const [start, end] = this.book?.current.found && this.found ? [this.found.start, this.found.end] : [this.start, this.start + this.source.length];
        const range = new vscode.Range(mcs.posAt(doc, start), mcs.posAt(doc, end));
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
    if (this.book) return this.writeBook(this.book);
    const draft = this.draft;
    if (draft === undefined) return saveFile(doc);
    if (!this.found) return false;
    const text = layOut(draft, this.layout());
    const previous = this.source;
    if (text !== previous) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(doc.uri, new vscode.Range(mcs.posAt(doc, this.start), mcs.posAt(doc, this.start + previous.length)), mcs.escape(doc, mcs.posAt(doc, this.start), text));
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
      if (!this.deleted) this.realText = this.realFile.slice(this.startReal, mcs.toRealIn(this.realFile, this.startAt + this.source.length));
      const moved = follow(this.startReal, this.realText, changes, this.deleted);
      this.deleted = moved.deleted;
      const start = mcs.fromReal(this.document, moved.start);
      if (start >= 0) this.start = start;
      this.startReal = moved.start;
      this.realFile = this.document.getText();
      return this.reload();
    }
    // A component put in right before this one moves it along, and is never taken for it.
    ({ start: this.start, deleted: this.deleted } = follow(this.start, this.source, changes, this.deleted));
    this.reload();
  }

  /** What was at `start`, in the file as it is now. */
  private nearest<T extends { label: string; start: number; end: number; lineStart: number; lineEnd: number }>(all: T[], label: string, text: string): T | undefined {
    // Prefer the exact spot; otherwise the same thing in the command around it (its target may have been edited).
    const near = all.filter(f => f.label === label && f.lineStart <= this.start && this.start <= f.lineEnd);
    const nearest = (list: T[]): T | undefined => list.sort((a, b) => Math.abs(a.start - this.start) - Math.abs(b.start - this.start))[0];
    const exact = all.find(f => f.start === this.start);
    // With unsaved content, never take a different component for this one.
    return exact && (!this.unsaved || exact.label === label) ? exact
      : nearest(near) ?? nearest(all.filter(f => f.label === label && text.slice(f.start, f.end) === this.source));
  }

  private reload() {
    // The pack may have been changed without notice.
    if (this.versions.definitions(this.document!.uri).version !== this.version) return this.versionChanged();
    if (this.book) return this.reloadBook(this.book);
    const text = mcs.text(this.document!);
    const found = this.deleted ? undefined : this.nearest(this.find(this.document!), this.found?.label ?? this.lastLabel, text);
    if (!found?.runs) return this.lose();
    if (this.found && this.draft !== undefined && text.slice(found.start, found.end) !== this.source) {
      // Keep what is being written; saving replaces the new text.
      this.found = found;
      this.start = found.start;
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
