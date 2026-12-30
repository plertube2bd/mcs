import * as vscode from 'vscode';
import { lockActiveGroup } from '../groupLock.ts';
import path from 'node:path';
import { attachTabIcon } from '../tabIcons.ts';
import { namespacedIds } from '../namespacedIds.ts';
import * as jsonc from 'jsonc-parser';
import type { ProviderIndex } from './providerIndex.ts';
import type { Facts } from './factScan.ts';
import { type ProviderKind, detectKind, providerId } from './detect.ts';
import { currentLanguage, tr } from './i18n.ts';
import { calcSetting } from './settings.ts';
import { maximizeDelay, type Maximizer } from '../text/maximize.ts';
import { shortcuts } from '../text/panel.ts';
import { textStrings } from '../text/strings.ts';
import { editorColumn } from '../editorTabs.ts';
import { htmlLang, textsFor } from '../lang.ts';
import { follow } from '../text/follow.ts';
import { editJson } from './jsonEdit.ts';
import { draftKey, drafts } from '../drafts.ts';
import { commandSources, type CommandSource } from './commandSource.ts';
import { followPart, partName, valueAt, withValue } from './part.ts';

/*
 * A calculator edits either
 *   - a provider JSON file (data/<ns>/context_{float,int}_provider/…json), or
 *   - one /compute command line of an .mcfunction file (a virtual "…L12.compute" resource), or
 *   - a provider inside of another JSON file, such as a predicate (a virtual "….provider" resource).
 * Edits only mark the calculator unsaved; the file is overwritten on Ctrl+S / Save.
 */

export const VIEW_TYPE = 'mcsTexter.calculator';
export const CMD_SCHEME = 'mcs-texter-compute';
export const PART_SCHEME = 'mcs-texter-provider';

type Path = (string | number)[];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface Value { json: unknown; scale?: string; /** Of a command: float or integer, which can be changed. */ kind?: ProviderKind }

interface CommandTarget {
  type: 'command';
  file: vscode.Uri;
  line: number;
  lineText: string;
  /** Where the line starts in the file, followed through every edit as the text component editor follows its component. */
  start?: number;
  /** Set while the line is deleted from the file: never mistake the next one for it. */
  deleted?: { at: number; inside: number };
}
interface JsonTarget { type: 'json'; file: vscode.Uri }
/** `known`: what was there when it was read last, to find it again after the file changed. */
interface PartTarget { type: 'part'; file: vscode.Uri; path: Path; kind: ProviderKind; known?: unknown }

let Compute: Any;
let Snbt: Any;

export function loadModules(extensionPath: string) {
  Snbt = require(path.join(extensionPath, 'media', 'computer', 'snbt.js'));
  Compute = require(path.join(extensionPath, 'media', 'computer', 'compute.js'));
  return { Snbt, Compute };
}

/** The virtual resource for the compute command on `line` of `file`. */
export function commandUri(file: vscode.Uri, line: number): vscode.Uri {
  const base = file.path.split('/').pop() ?? 'function.mcfunction';
  return vscode.Uri.from({
    scheme: CMD_SCHEME,
    path: `/${base} L${line + 1}.compute`,
    query: Buffer.from(JSON.stringify({ u: file.toString(), l: line }), 'utf8').toString('base64url'),
  });
}
function decodeCommandUri(uri: vscode.Uri): { file: vscode.Uri; line: number } | undefined {
  try {
    const o = JSON.parse(Buffer.from(uri.query, 'base64url').toString('utf8'));
    return { file: vscode.Uri.parse(o.u), line: o.l };
  } catch { return undefined; }
}

/** The virtual resource for the provider at a path of a JSON file. */
export function partUri(file: vscode.Uri, at: Path, kind: ProviderKind): vscode.Uri {
  return vscode.Uri.from({
    scheme: PART_SCHEME,
    path: `/${file.path.split('/').pop() ?? 'file.json'} ${partName(at)}.provider`,
    query: Buffer.from(JSON.stringify({ u: file.toString(), p: at, k: kind }), 'utf8').toString('base64url'),
  });
}
function decodePartUri(uri: vscode.Uri): PartTarget | undefined {
  try {
    const o = JSON.parse(Buffer.from(uri.query, 'base64url').toString('utf8'));
    return Array.isArray(o.p) ? { type: 'part', file: vscode.Uri.parse(o.u), path: o.p, kind: o.k === 'int' ? 'int' : 'float' } : undefined;
  } catch { return undefined; }
}

async function readText(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
}

class CalcDocument {
  /** What is in the file now. */
  saved: Value = { json: 0 };
  /** Unsaved edits from the calculator; null = the expression currently has an error. */
  pending: Value | null | undefined;
  dirty = false;
  kind: ProviderKind = 'float';
  /** Set while the calculator cannot edit its provider; what is written stays, read-only. */
  loadError: string | undefined;
  /** Unsaved changes from before a restart whose command could not be found for sure: only shown. */
  orphan = false;
  panel!: vscode.WebviewPanel;
  closed = false;
  /** Counts what was told of its unsaved edits. */
  turn = 0;

  constructor(readonly uri: vscode.Uri, readonly target: JsonTarget | CommandTarget | PartTarget) {}

  get fileUri() { return this.target.file; }
  /** Tab title without the unsaved mark, e.g. "Float · damage.json" or "compute · tick.mcfunction:12". */
  get title() {
    const base = this.fileUri.path.split('/').pop() ?? '';
    return this.target.type === 'command' ? `compute · ${base}:${this.target.line + 1}` : `${this.kind === 'int' ? 'Int' : 'Float'} · ${base}${this.target.type === 'part' ? ' ' + partName(this.target.path) : ''}`;
  }
}

/**
 * Opens calculators the way the text editor opens: a webview panel that is moved into its own
 * window, whose editor group is then locked. Edits stay in the calculator until Ctrl+S / Save; closing a
 * calculator with unsaved edits asks "Save the changes?" (Save / Don't Save).
 */
export class CalculatorEditorProvider {
  private readonly docs = new Map<string, CalcDocument>();
  private readonly focusFor = new Map<string, Path>();
  /** How many command calculators were opened, so that each has its own key. */
  private opened = 0;
  private questions: Promise<void> = Promise.resolve();
  /** Commands without a calculator, followed for an editor of something in them. */
  private readonly sources = new Set<CalcDocument>();
  facts: { get(): Promise<Facts> } | undefined;
  /** Called right before the calculator opens/moves itself (lets the window-close watcher ignore it). */
  beforeOpen: (() => void) | undefined;

  constructor(private readonly ctx: vscode.ExtensionContext, private readonly index: ProviderIndex, private readonly maximizer: Maximizer) {
    commandSources.make = (file, line, lineText) => this.source(file, line, lineText);
    ctx.subscriptions.push(
      drafts.onDidChange((key) => { const d = [...this.docs.values()].find((x) => !x.closed && x.target.type === 'part' && draftKey(x.fileUri) === key); if (d) void this.fileChanged(d.fileUri); }),
      vscode.workspace.onDidChangeTextDocument((e) => this.fileChanged(e.document.uri, e.contentChanges)),
      index.onDidChange(() => this.forEachPanel(async (p) => p.webview.postMessage({ type: 'refs', refs: await this.index.refs() }))),
    );
  }

  private forEachPanel(fn: (p: vscode.WebviewPanel, d: CalcDocument) => void) {
    for (const d of this.docs.values()) if (!d.closed) fn(d.panel, d);
  }

  /** Is this tab title one of ours? (for the window-close watcher) */
  ownsTitle(label: string) {
    const l = label.replace(/^● /, '');
    for (const d of this.docs.values()) if (!d.closed && d.title === l) return true;
    return false;
  }

  // ───────────── opening ─────────────

  /**
   * Open (or reveal) the calculator for a provider file or a compute-command URI.
   * mode 'default' follows the `openIn` setting (new window unless changed).
   */
  async open(target: vscode.Uri, opts: { focusPath?: Path; mode?: 'default' | 'beside' | 'window'; column?: vscode.ViewColumn; restored?: vscode.WebviewPanel; pending?: Value; lineText?: string } = {}) {
    const isCommand = target.scheme === CMD_SCHEME;
    // A command is found by the line it is on now: one opened on line 5 may be on line 8 since, and
    // its address still says line 5 (keeps one calculator per command, whichever line it moved to).
    const key = isCommand || target.scheme === PART_SCHEME ? `${target.toString()}#${++this.opened}` : target.toString();
    const existing = isCommand ? (opts.restored ? undefined : this.showing(target)) : target.scheme === PART_SCHEME ? this.showingPart(target) : this.docs.get(key);
    if (existing && !existing.closed) {
      opts.restored?.dispose();
      existing.panel.reveal(undefined, false);
      if (opts.focusPath) existing.panel.webview.postMessage({ type: 'focus', path: opts.focusPath });
      return;
    }
    if (opts.focusPath) this.focusFor.set(target.toString(), opts.focusPath);
    this.beforeOpen?.();
    const mode = opts.mode ?? 'default';
    // A tab brought back after a restart stays where VS Code put it.
    const inWindow = mode === 'window' || (mode === 'default' && calcSetting('openIn', 'window') === 'window');
    // Beside the text component editor or other calculators, in their window, unless another place was asked for.
    const shared = opts.restored || mode !== 'default' ? undefined : editorColumn();
    const newWindow = !opts.restored && shared === undefined && inWindow;

    let doc: CalcDocument;
    if (target.scheme === CMD_SCHEME) {
      const t = decodeCommandUri(target);
      if (!t) throw new Error(tr('x.badCmdUri'));
      // A tab brought back after a restart knows the line it was written for.
      doc = new CalcDocument(target, { type: 'command', file: t.file, line: t.line, lineText: opts.lineText ?? '' });
    } else if (target.scheme === PART_SCHEME) {
      const t = decodePartUri(target);
      if (!t) throw new Error(tr('x.badCmdUri'));
      doc = new CalcDocument(target, t);
    } else doc = new CalcDocument(target, { type: 'json', file: target });
    await this.load(doc);
    if (opts.pending && !doc.loadError) doc.pending = opts.pending;
    // Shown, but not linked to the file: saving could overwrite another command.
    if (opts.pending && doc.orphan) doc.saved = opts.pending;

    const column = shared ?? (newWindow ? opts.column ?? vscode.ViewColumn.Active : opts.column ?? vscode.ViewColumn.Beside);
    const options = { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, 'media', 'computer'), vscode.Uri.joinPath(this.ctx.extensionUri, 'dist')] };
    const panel = opts.restored ?? vscode.window.createWebviewPanel(VIEW_TYPE, doc.title, { viewColumn: column, preserveFocus: false }, options);
    if (opts.restored) {
      panel.webview.options = options;
      panel.title = doc.title;
    }
    doc.panel = panel;
    this.docs.set(key, doc);
    attachTabIcon(panel, 'calculator', () => doc.fileUri);
    panel.webview.html = this.html(panel.webview);
    panel.webview.onDidReceiveMessage((m) => this.onMessage(doc, m));
    if (doc.pending) this.setDirty(doc, true);
    panel.onDidDispose(() => {
      doc.closed = true;
      if (this.docs.get(key) === doc) this.docs.delete(key);
      drafts.set(doc, {});
      // like TextER: ask after the tab is gone, one question at a time
      if (doc.dirty) this.questions = this.questions.then(() => this.askToSave(doc)).catch(console.error);
    });

    if (shared !== undefined) {
      panel.reveal(shared, false);
      if (inWindow) this.maximizer.maximize(doc.title);
    } else if (newWindow) {
      this.maximizer.windowOpening(maximizeDelay());
      await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow').then(undefined, () => undefined);
      // lock the new window's group, as the text editor does, so it belongs to the calculator alone
      await lockActiveGroup();
      this.maximizer.maximize(doc.title);
    }
  }

  /** Read the provider from disk into doc.saved. */
  private async load(doc: CalcDocument) {
    doc.loadError = undefined;
    if (doc.target.type === 'json') {
      doc.kind = detectKind(doc.fileUri.fsPath) ?? 'float';
      const text = await readText(doc.fileUri);
      const errors: jsonc.ParseError[] = [];
      const json = text.trim() ? jsonc.parse(text, errors, { allowTrailingComma: true }) : 0;
      if (errors.length) doc.loadError = tr('x.jsonFileErr');
      else doc.saved = { json };
      return;
    }
    if (doc.target.type === 'part') return this.loadPart(doc, doc.target);
    const t = doc.target;
    if (doc.orphan) { doc.loadError = tr('x.orphan'); return; }
    if (t.deleted) { doc.loadError = tr('x.cmdLost'); return; }
    const text = await readText(t.file);
    const lines = text.split(/\r?\n/);
    const starts = [0];
    for (const m of text.matchAll(/\r?\n/g)) starts.push(m.index + m[0].length);
    let idx: number;
    if (t.start === undefined) {
      idx = t.line;
      if (t.lineText && lines[idx] !== t.lineText) {
        // Moved while VS Code was closed: only where it is sure, as the text component editor does.
        const same = lines.flatMap((l, i) => (l === t.lineText ? [i] : []));
        if (same.length !== 1) { doc.orphan = true; doc.loadError = tr('x.orphan'); return; }
        idx = same[0];
      }
    } else {
      // The line that holds the place followed through the edits.
      idx = Math.max(0, starts.filter((s) => s <= t.start!).length - 1);
    }
    const line = lines[idx] ?? '';
    const p = Compute.parseLine(line);
    t.start = starts[idx] ?? text.length;
    t.line = idx;
    if (!p) { doc.loadError = t.lineText ? tr('x.cmdLost') : tr('x.noComputeOnLine', idx + 1); return; }
    t.lineText = line;
    doc.kind = p.kind ?? 'float';
    if (!p.ok) { doc.loadError = tr('x.computeCmdErr', p.error); return; }
    doc.saved = { json: p.provider, scale: p.scale, kind: doc.kind };
  }

  /** Reads the provider out of the file it is in. */
  private async loadPart(doc: CalcDocument, t: PartTarget) {
    doc.kind = t.kind;
    const text = await readText(t.file).catch(() => '');
    const errors: jsonc.ParseError[] = [];
    const root: unknown = jsonc.parse(text, errors, { allowTrailingComma: true });
    if (errors.length) { doc.loadError = tr('x.partLost'); return; }
    const at = followPart(root, t.path, t.known);
    if (!at) { doc.loadError = tr('x.partLost'); return; }
    t.path = at;
    t.known = valueAt(root, at);
    doc.saved = { json: t.known };
    if (drafts.gone(draftKey(t.file), at, t.known, undefined, doc)) doc.loadError = tr('x.partLostUnsaved');
  }

  /** Tells the editors of something in the provider what is not saved yet. */
  private async publish(doc: CalcDocument) {
    const turn = ++doc.turn, t = doc.target;
    if (!doc.dirty || doc.closed || doc.orphan) { drafts.set(doc, {}); return; }
    // An expression half written: as it was before.
    if (!doc.pending) return;
    let json = doc.pending.json;
    if (t.type === 'part') {
      const text = await readText(t.file).catch(() => '');
      if (turn !== doc.turn) return;
      json = withValue(jsonc.parse(text, [], { allowTrailingComma: true }), t.path, json);
    }
    drafts.set(doc, { [draftKey(t.file, t.type === 'command' ? t.line : undefined)]: json });
  }

  private setDirty(doc: CalcDocument, dirty: boolean) {
    doc.dirty = dirty;
    if (!doc.closed) doc.panel.title = (dirty ? '● ' : '') + doc.title;
    void this.publish(doc);
  }

  private async onMessage(doc: CalcDocument, m: Any) {
    switch (m.type) {
      case 'ready':
        await this.sendInit(doc);
        break;
      case 'dirty':
        // Only remember the edit — the file is written on save.
        doc.pending = m.dirty ? (m.valid ? { json: m.json, scale: m.scale, kind: m.kind } : null) : undefined;
        this.setDirty(doc, !!m.dirty);
        break;
      case 'save':
        await this.save(doc);
        break;
      case 'editPredicate': {
        // The predicate editor edits what is in the file.
        if ((doc.dirty && !(await this.save(doc))) || doc.loadError) break;
        const t = doc.target;
        await vscode.commands.executeCommand('mcsTexter.predicates.editAt', t.file.toString(), [...(t.type === 'part' ? t.path : []), ...m.path], 'ref', t.type === 'command' ? t.line : undefined);
        break;
      }
      case 'openText': {
        const ed = await vscode.window.showTextDocument(doc.fileUri, { preview: false, viewColumn: vscode.ViewColumn.One });
        if (doc.target.type === 'command') {
          const r = new vscode.Range(doc.target.line, 0, doc.target.line, 0);
          ed.selection = new vscode.Selection(r.start, r.start);
          ed.revealRange(r, vscode.TextEditorRevealType.InCenter);
        } else if (doc.target.type === 'part') {
          const tree = jsonc.parseTree(ed.document.getText(), [], { allowTrailingComma: true });
          const node = tree && jsonc.findNodeAtLocation(tree, doc.target.path);
          if (node) {
            const r = new vscode.Range(ed.document.positionAt(node.offset), ed.document.positionAt(node.offset + node.length));
            ed.selection = new vscode.Selection(r.start, r.end);
            ed.revealRange(r, vscode.TextEditorRevealType.InCenter);
          }
        }
        break;
      }
      case 'openRef': {
        const e = this.index.byId(String(m.id).replace(/^#/, ''), m.kind);
        if (!e) { vscode.window.showWarningMessage(tr('x.refNotFound', m.id, m.kind)); break; }
        await this.open(e.uri);
        break;
      }
      case 'copy':
        await vscode.env.clipboard.writeText(String(m.text));
        vscode.window.setStatusBarMessage(tr('x.copied'), 2000);
        break;
    }
  }

  private async sendInit(doc: CalcDocument) {
    const key = doc.uri.toString();
    const focusPath = this.focusFor.get(key);
    this.focusFor.delete(key);
    const isCmd = doc.target.type === 'command';
    let macroNames: string[] = [];
    if (isCmd) {
      const text = await readText(doc.fileUri).catch(() => '');
      macroNames = [...new Set([...text.matchAll(/\$\(([A-Za-z0-9_]+)\)/g)].map((x) => x[1]))].sort();
    }
    doc.panel.webview.postMessage({
      type: 'init',
      // kept by the page, so that the tab comes back after a restart
      uri: doc.uri.toString(),
      kind: doc.kind,
      id: isCmd ? `compute · ${vscode.workspace.asRelativePath(doc.fileUri)}:${(doc.target as CommandTarget).line + 1}` : doc.target.type === 'part' ? doc.title : providerId(doc.fileUri.fsPath) ?? doc.fileUri.path.split('/').pop(),
      fileName: vscode.workspace.asRelativePath(doc.fileUri),
      target: isCmd ? { type: 'command', line: (doc.target as CommandTarget).lineText, lineNumber: (doc.target as CommandTarget).line + 1, macroNames } : { type: 'json' },
      saved: doc.saved,
      pending: doc.pending ?? undefined,
      loadError: doc.loadError,
      orphan: doc.orphan,
      focusPath,
      shortcuts: shortcuts(),
      settings: { namespacedTypes: namespacedIds(), samples: calcSetting('samples', 2000), lang: currentLanguage() },
      refs: await this.index.refs(),
    });
    if (this.facts) doc.panel.webview.postMessage({ type: 'facts', facts: await this.facts.get() });
  }

  async sendFactsToAll() {
    if (!this.facts) return;
    const f = await this.facts.get();
    this.forEachPanel((p) => p.webview.postMessage({ type: 'facts', facts: f }));
  }
  reinitAll() { this.forEachPanel((_p, d) => this.sendInit(d)); }
  shortcutsChanged() { this.forEachPanel((p) => p.webview.postMessage({ type: 'shortcuts', shortcuts: shortcuts() })); }
  /** Rebuild every calculator page (after a language change); unsaved edits come back with init. */
  reloadAll() { this.forEachPanel((p) => { p.webview.html = this.html(p.webview); }); }

  /** The calculator already open on the command that is on this line now, which may have moved since it was opened. */
  private showing(target: vscode.Uri): CalcDocument | undefined {
    if (target.scheme !== CMD_SCHEME) return undefined;
    const t = decodeCommandUri(target);
    if (!t) return undefined;
    for (const d of this.docs.values()) {
      if (!d.closed && !d.loadError && d.target.type === 'command' && d.target.file.toString() === t.file.toString() && d.target.line === t.line) return d;
    }
    return undefined;
  }

  /** The calculator already open on this part of the file, wherever it was when it was opened. */
  private showingPart(target: vscode.Uri): CalcDocument | undefined {
    const t = decodePartUri(target);
    for (const d of this.docs.values()) {
      if (t && !d.closed && !d.loadError && d.target.type === 'part' && d.target.file.toString() === t.file.toString() && JSON.stringify(d.target.path) === JSON.stringify(t.path)) return d;
    }
    return undefined;
  }

  private source(file: vscode.Uri, line: number, lineText = ''): CommandSource {
    const t: CommandTarget = { type: 'command', file, line, lineText };
    const doc = new CalcDocument(commandUri(file, line), t);
    this.sources.add(doc);
    return {
      read: async () => { await this.load(doc); return doc.loadError ? { error: doc.loadError } : { json: doc.saved.json }; },
      write: async (json) => {
        if (doc.loadError) throw new Error(tr('x.cmdGone'));
        await this.writeCommand(doc, t, { ...doc.saved, json });
      },
      where: () => ({ line: t.line, lineText: t.lineText }),
      dispose: () => { this.sources.delete(doc); },
    };
  }

  /** Follows the line through edits, as the text component editor follows its component. */
  private follow(t: CommandTarget, changes: readonly vscode.TextDocumentContentChangeEvent[]) {
    if (t.start === undefined || !changes.length) return;
    ({ start: t.start, deleted: t.deleted } = follow(t.start, t.lineText, changes, t.deleted, true));
  }

  /** The underlying file changed (typed in the text editor, git, …). */
  private async fileChanged(uri: vscode.Uri, changes: readonly vscode.TextDocumentContentChangeEvent[] = []) {
    for (const d of this.sources) if (d.target.type === 'command' && d.fileUri.toString() === uri.toString()) this.follow(d.target, changes);
    for (const d of this.docs.values()) {
      if (d.closed || d.orphan || d.fileUri.toString() !== uri.toString()) continue;
      if (d.target.type === 'command') this.follow(d.target, changes);
      const look = () => JSON.stringify([d.saved, d.loadError, d.target.type === 'command' ? [d.target.line, d.target.lineText] : 0]);
      const before = look();
      await this.load(d).catch(() => undefined);
      if (look() === before) continue;
      this.setDirty(d, d.dirty); // the title shows the line
      d.panel.webview.postMessage({ type: 'update', saved: d.saved, loadError: d.loadError, ...this.where(d) });
    }
  }

  /** Where a command is now, for the page. */
  private where(doc: CalcDocument) {
    // Kept by the page, to find it again after a restart.
    if (doc.target.type === 'part') return { uri: partUri(doc.target.file, doc.target.path, doc.target.kind).toString() };
    if (doc.target.type !== 'command') return {};
    const t = doc.target;
    return { line: t.lineText, lineNumber: t.line + 1, id: `compute · ${vscode.workspace.asRelativePath(doc.fileUri)}:${t.line + 1}`, uri: commandUri(t.file, t.line).toString() };
  }

  /** Ctrl+S / Save: write the pending edit to the file. */
  private async save(doc: CalcDocument): Promise<boolean> {
    if (doc.pending === null) { if (!doc.closed) doc.panel.webview.postMessage({ type: 'saveFailed' }); return false; }
    try {
      // Nothing to write to: the changes stay unsaved until the command is back.
      if (doc.loadError && doc.target.type !== 'json') throw new Error(doc.target.type === 'part' ? doc.loadError : tr('x.cmdGone'));
      if (doc.pending !== undefined) {
        const v = doc.pending;
        if (doc.target.type === 'json') await this.writeJson(doc.fileUri, v.json);
        else if (doc.target.type === 'part') await this.writePart(doc.target, v.json);
        else await this.writeCommand(doc, doc.target, v);
        doc.saved = v;
        doc.pending = undefined;
      }
      this.setDirty(doc, false);
      if (!doc.closed) doc.panel.webview.postMessage({ type: 'saved', saved: doc.saved, ...this.where(doc) });
      return true;
    } catch (e) {
      vscode.window.showErrorMessage(String((e as Error).message ?? e));
      if (!doc.closed) doc.panel.webview.postMessage({ type: 'saveFailed' });
      return false;
    }
  }

  /** A calculator with unsaved edits was closed: Save / Don't Save. */
  private async askToSave(doc: CalcDocument) {
    const save: vscode.MessageItem = { title: tr('x.save') };
    const dontSave: vscode.MessageItem = { title: tr('x.dontSave'), isCloseAffordance: true };
    const answer = await vscode.window.showWarningMessage(tr('x.askSave', doc.title), { modal: true, detail: tr('x.lostDetail') }, save, dontSave);
    if (answer !== save) return;
    if (doc.pending === null) { vscode.window.showErrorMessage(tr('x.cantSaveClosed')); return; }
    await this.save(doc);
  }

  // ───────────── writing ─────────────

  private indentOf(text: string): string | number {
    const m = /\n([ \t]+)\S/.exec(text);
    if (!m) return 2;
    return m[1].includes('\t') ? '\t' : m[1].length;
  }

  private async writeJson(uri: vscode.Uri, json: unknown) {
    const td = await vscode.workspace.openTextDocument(uri);
    const old = td.getText();
    const eol = td.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    // Only what changed, so that comments and trailing commas stay; the whole file when it cannot be read.
    let text = editJson(old, json, this.indentOf(old), eol);
    if (text === undefined) {
      text = JSON.stringify(json, null, this.indentOf(old));
      if (old.endsWith('\n') || !old.length) text += '\n';
      text = text.replace(/\r?\n/g, eol);
    }
    if (text !== old) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(td.positionAt(0), td.positionAt(old.length)), text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(tr('x.applyJsonFail'));
    }
    if (td.isDirty && !(await td.save())) throw new Error(tr('x.saveJsonFail'));
  }

  /** Changes only the provider in its file. */
  private async writePart(t: PartTarget, json: unknown) {
    const root: unknown = jsonc.parse(await readText(t.file), [], { allowTrailingComma: true });
    const at = followPart(root, t.path, t.known);
    if (!at) throw new Error(tr('x.partLost'));
    const before = t.known;
    // As it will be: our own change finds it so.
    t.path = at;
    t.known = json;
    try { await this.writeJson(t.file, withValue(root, at, json)); } catch (e) { t.known = before; throw e; }
  }

  private async writeCommand(doc: CalcDocument, t: CommandTarget, v: Value) {
    const td = await vscode.workspace.openTextDocument(t.file);
    // The line followed through the edits; it must still be the one that was read.
    const idx = t.start === undefined ? t.line : td.positionAt(t.start).line;
    if (t.deleted || idx >= td.lineCount || td.lineAt(idx).text !== t.lineText) throw new Error(tr('x.cmdGone'));
    const parsed = Compute.parseLine(t.lineText);
    if (!parsed || parsed.providerStart === undefined) throw new Error(tr('x.cmdUnreadable'));
    const old = t.lineText;
    const newLine: string = Compute.buildLine(old, parsed, v.json, v.scale, v.kind);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(t.file, td.lineAt(idx).range, newLine);
    // So that our own change is recognised.
    t.line = idx;
    t.lineText = newLine;
    if (!(await vscode.workspace.applyEdit(edit))) { t.lineText = old; throw new Error(tr('x.applyFnFail')); }
    if (td.isDirty && !(await td.save())) throw new Error(tr('x.saveFnFail'));
    if (v.kind) doc.kind = v.kind;
  }

  // ───────────── html ─────────────

  private html(w: vscode.Webview): string {
    const media = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'media', 'computer', f));
    const nonce = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
    const dist = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', f));
    // The find widget and the shortcuts come from the text component editor, with its texts.
    const strings = `<script nonce="${nonce}">window.STRINGS = ${JSON.stringify(textStrings()).replace(/</g, '\\u003c')};</script>`;
    // The texts of the calculator in its language and in English, from lang/; the page reads no files itself.
    const own = `<script nonce="${nonce}">window.CalcL10n = ${JSON.stringify(textsFor('computer.', currentLanguage())).replace(/</g, '\\u003c')};</script>`;
    const scripts = [strings, own, `<script nonce="${nonce}" src="${dist('calcFind.js')}"></script>`,
      ...['i18n.js', 'core.js', 'expr.js', 'snbt.js', 'compute.js', 'calculator.js'].map((f) => `<script nonce="${nonce}" src="${media(f)}"></script>`)].join('\n');
    return `<!DOCTYPE html>
<html lang="${htmlLang(currentLanguage())}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${w.cspSource} data:; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${w.cspSource};">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${dist('calcFind.css')}">
<link rel="stylesheet" href="${media('calculator.css')}">
<title>Calculator</title>
</head>
<body>
<div id="app"><div class="boot">${tr('w.booting')}</div></div>
${scripts}
</body>
</html>`;
  }
}
