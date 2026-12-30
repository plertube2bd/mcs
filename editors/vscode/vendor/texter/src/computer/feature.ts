import * as vscode from 'vscode';
import path from 'node:path';
import * as jsonc from 'jsonc-parser';
import { CalculatorEditorProvider, VIEW_TYPE, commandUri, partUri, loadModules, type Value } from './calculatorEditor.ts';
import { ProviderIndex, ProviderTree } from './providerIndex.ts';
import { PROVIDER_SELECTOR, type ProviderKind, detectKind, isProviderDoc, providerId } from './detect.ts';
import { applyLanguage, tr } from './i18n.ts';
import { affectsCalculator, calcSetting } from './settings.ts';
import { affectsNamespacedIds, namespacedIds } from '../namespacedIds.ts';
import { onDidChangeLanguage, t } from '../lang.ts';
import type { Shared } from '../text/feature.ts';

/*
 * The calculator for context_float_provider / context_int_provider files and /compute commands.
 * It came from the extension Datapack ComputER and is now part of Datapack EditER.
 */

/** Virtual-document scheme used as the "definition" target of Ctrl(+Alt)+Click. */
const SCHEME = 'mcs-texter-calc';
const MCFUNCTION: vscode.DocumentSelector = [{ pattern: '**/*.mcfunction' }, { language: 'mcfunction' }];

type Path = (string | number)[];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let Core: Any;
let Compute: Any;

/** u = file, p = JSON path (provider files) or l = line (mcfunction compute command) */
interface Target { u: string; p?: Path; l?: number }

function encodeTarget(t: Target): string { return Buffer.from(JSON.stringify(t), 'utf8').toString('base64url'); }
function decodeTarget(uri: vscode.Uri): Target | undefined {
  try { return JSON.parse(Buffer.from(uri.query, 'base64url').toString('utf8')); } catch { return undefined; }
}

function parseDoc(doc: vscode.TextDocument): { json: unknown; ok: boolean } {
  const errors: jsonc.ParseError[] = [];
  const json = jsonc.parse(doc.getText(), errors, { allowTrailingComma: true });
  return { json, ok: errors.length === 0 };
}

/** JSON path at the cursor, snapped to the nearest provider node. */
function slotAtOffset(doc: vscode.TextDocument, offset: number, kind: ProviderKind) {
  const { json, ok } = parseDoc(doc);
  if (!ok) return undefined;
  const tree = jsonc.parseTree(doc.getText());
  if (!tree) return undefined;
  const loc = jsonc.getLocation(doc.getText(), offset);
  const slot = Core.nearestSlot(json, kind, loc.path);
  const node = jsonc.findNodeAtLocation(tree, slot.path);
  return { json, slot, node };
}

function describe(json: unknown, kind: ProviderKind, p: Path): { formula: string; value: string } {
  const node = Core.getAt(json, p);
  const slot = Core.slotAt(json, kind, p) ?? { kind };
  const formula = Core.formulaText(Core.formula(node, slot.kind, p));
  const r = Core.simulate(node, slot.kind, { samples: 500 });
  let value: string;
  if (r.error) value = `⚠ ${r.error}`;
  else if (r.random) value = `≈ ${Core.fmtNum(r.mean, 'float')}  (${Core.fmtNum(r.min, slot.kind)} … ${Core.fmtNum(r.max, slot.kind)})`;
  else value = `= ${Core.fmtNum(r.value, slot.kind)}`;
  return { formula, value };
}

/** The compute command on a line of an mcfunction document (null if there is none). */
function computeAt(doc: vscode.TextDocument, line: number) {
  if (line < 0 || line >= doc.lineCount) return null;
  return Compute.parseLine(doc.lineAt(line).text);
}
const isMcfunction = (doc?: vscode.TextDocument) => !!doc && (doc.languageId === 'mcfunction' || doc.uri.path.endsWith('.mcfunction'));

export function registerCalculator(ctx: vscode.ExtensionContext, shared: Shared) {
  Core = require(path.join(ctx.extensionPath, 'media', 'computer', 'core.js'));
  applyLanguage(ctx.extensionPath);
  ({ Compute } = loadModules(ctx.extensionPath));
  const applyPrefix = () => Core.setTypePrefix(namespacedIds() ? 'minecraft:' : '');
  applyPrefix();

  const index = new ProviderIndex();
  ctx.subscriptions.push(index);
  index.scan();

  // ── The calculator (opened like Datapack EditER: its own window, locked group, ask to save on close) ──
  const calc = new CalculatorEditorProvider(ctx, index, shared.maximizer);
  const quiet = closeCalculatorsWithTheirWindow(ctx, calc);
  calc.beforeOpen = quiet; // opening into a new window also moves tabs between groups — not a window close

  // names for Score / Storage autocompletion: the same as the text editor's, from the whole datapack
  calc.facts = {
    get: async () => {
      const { objectives, holders, storages, storagePaths } = await shared.project.facts();
      return { objectives, holders, storages, storagePaths };
    },
  };
  ctx.subscriptions.push(shared.project.onDidChange(() => calc.sendFactsToAll()));

  // A tab that was open when VS Code was closed comes back, with its unsaved edits.
  ctx.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
    async deserializeWebviewPanel(panel, state: unknown) {
      const kept = state as { uri?: unknown; pending?: Value; line?: unknown } | undefined;
      try {
        if (typeof kept?.uri !== 'string') throw new Error('nothing kept');
        // The command line as it was read, to find it again for sure.
        await calc.open(vscode.Uri.parse(kept.uri), { restored: panel, pending: kept.pending, lineText: kept.pending && typeof kept.line === 'string' ? kept.line : undefined });
      } catch (e) {
        console.error(e);
        panel.dispose();
      }
    },
  }));

  // ── Explorer tree ──
  const tree = new ProviderTree(index);
  const view = vscode.window.createTreeView('mcsTexter.providers', { treeDataProvider: tree, showCollapseAll: true });
  ctx.subscriptions.push(view);

  // ── Status bar / context keys ──
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 200);
  status.command = 'mcsTexter.openCalculator';
  ctx.subscriptions.push(status);
  const updateContext = () => {
    const ed = vscode.window.activeTextEditor;
    const on = isProviderDoc(ed?.document);
    const cmd = ed && isMcfunction(ed.document) ? computeAt(ed.document, ed.selection.active.line) : null;
    vscode.commands.executeCommand('setContext', 'mcsTexter.isProvider', on);
    vscode.commands.executeCommand('setContext', 'mcsTexter.onCompute', !!cmd);
    if (on && ed) {
      const kind = detectKind(ed.document.uri.fsPath)!;
      status.text = `$(symbol-operator) ${kind === 'float' ? 'Float' : 'Int'} Provider`;
      status.tooltip = new vscode.MarkdownString(`**${providerId(ed.document.uri.fsPath) ?? ''}**\n\n${tr('x.statusTip')}`);
      status.show();
    } else if (cmd) {
      status.text = `$(symbol-operator) compute ${cmd.kind === 'int' ? 'Int' : 'Float'}`;
      status.tooltip = cmd.ok ? tr('x.statusTipPlain') : tr('x.computeErr', cmd.error);
      status.show();
    } else status.hide();
  };
  updateContext();
  ctx.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateContext), vscode.window.onDidChangeTextEditorSelection(updateContext));

  // ── Commands ──
  const cursorPath = (uri: vscode.Uri): Path | undefined => {
    const ed = vscode.window.activeTextEditor;
    if (!ed || ed.document.uri.toString() !== uri.toString()) return undefined;
    const kind = detectKind(uri.fsPath)!;
    return slotAtOffset(ed.document, ed.document.offsetAt(ed.selection.active), kind)?.slot.path;
  };
  /** What to open: a provider file, or the compute command on the cursor line of an mcfunction file. */
  const resolveTarget = (arg?: vscode.Uri, line?: number): { uri: vscode.Uri; focus?: Path } | undefined => {
    if (arg instanceof vscode.Uri) {
      if (typeof line === 'number') return { uri: commandUri(arg, line) };
      if (detectKind(arg.fsPath)) return { uri: arg, focus: cursorPath(arg) };
    }
    const ed = vscode.window.activeTextEditor;
    if (ed && isProviderDoc(ed.document)) return { uri: ed.document.uri, focus: cursorPath(ed.document.uri) };
    if (ed && isMcfunction(ed.document)) {
      const l = ed.selection.active.line;
      const c = computeAt(ed.document, l);
      if (c && c.ok) return { uri: commandUri(ed.document.uri, l) };
      if (c) { vscode.window.showWarningMessage(tr('x.computeCmdErr', c.error)); return undefined; }
    }
    return undefined;
  };
  const open = (mode: 'default' | 'beside' | 'window') => async (arg?: vscode.Uri, lineOrFocus?: number | Path) => {
    const t = resolveTarget(arg, typeof lineOrFocus === 'number' ? lineOrFocus : undefined);
    if (!t) {
      vscode.window.showInformationMessage(tr('x.runWhere'));
      return;
    }
    await calc.open(t.uri, { focusPath: Array.isArray(lineOrFocus) ? lineOrFocus : t.focus, mode });
  };
  ctx.subscriptions.push(
    vscode.commands.registerCommand('mcsTexter.openCalculator', open('default')),
    vscode.commands.registerCommand('mcsTexter.openCalculatorBeside', open('beside')),
    vscode.commands.registerCommand('mcsTexter.openCalculatorWindow', open('window')),
    // From the forms of other editors: a provider at a path of a JSON file.
    vscode.commands.registerCommand('mcsTexter.editProviderAt', (file: string, at: Path, kind: 'float' | 'int') => calc.open(partUri(vscode.Uri.parse(file), at, kind))),
    vscode.commands.registerCommand('mcsTexter.refreshProviders', () => index.scan()),
    vscode.commands.registerCommand('mcsTexter.newProvider', () => newProvider(calc, index)),
  );

  // ── CodeLens: provider files (top) and every compute line in mcfunction files ──
  const lensEmitter = new vscode.EventEmitter<void>();
  const lensOn = () => calcSetting('codeLens', true);
  ctx.subscriptions.push(
    lensEmitter,
    vscode.languages.registerCodeLensProvider(PROVIDER_SELECTOR, {
      onDidChangeCodeLenses: lensEmitter.event,
      provideCodeLenses(doc) {
        const kind = detectKind(doc.uri.fsPath);
        if (!lensOn() || !kind) return [];
        return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: tr('x.openCalc', kind === 'float' ? 'Float' : 'Int'), command: 'mcsTexter.openCalculator', arguments: [doc.uri, []] })];
      },
    }),
    vscode.languages.registerCodeLensProvider(MCFUNCTION, {
      onDidChangeCodeLenses: lensEmitter.event,
      provideCodeLenses(doc) {
        if (!lensOn() || !isMcfunction(doc)) return [];
        const lenses: vscode.CodeLens[] = [];
        for (let i = 0; i < doc.lineCount; i++) {
          const c = Compute.parseLine(doc.lineAt(i).text);
          if (!c) continue;
          const r = new vscode.Range(i, 0, i, 0);
          if (c.ok) lenses.push(new vscode.CodeLens(r, { title: tr('x.openCalc', c.kind === 'int' ? 'Int' : 'Float'), command: 'mcsTexter.openCalculator', arguments: [doc.uri, i] }));
          else lenses.push(new vscode.CodeLens(r, { title: `⚠ compute: ${c.error}`, command: '' }));
        }
        return lenses;
      },
    }),
    vscode.workspace.onDidChangeTextDocument((e) => { if (detectKind(e.document.uri.fsPath) || isMcfunction(e.document)) lensEmitter.fire(); }),
  );

  // ── Diagnostics for compute commands (syntax, provider, macro rules) ──
  const diags = vscode.languages.createDiagnosticCollection('mcsTexter.compute');
  const lint = (doc: vscode.TextDocument) => {
    if (!isMcfunction(doc)) return;
    const out: vscode.Diagnostic[] = [];
    for (let i = 0; i < doc.lineCount; i++) {
      const c = Compute.parseLine(doc.lineAt(i).text);
      if (!c || c.ok) continue;
      const len = doc.lineAt(i).text.length;
      const at = Math.min(c.errorPos ?? 0, len);
      const d = new vscode.Diagnostic(new vscode.Range(i, at, i, Math.max(at + 1, len)), c.error, vscode.DiagnosticSeverity.Error);
      d.source = 'compute';
      out.push(d);
    }
    diags.set(doc.uri, out);
  };
  vscode.workspace.textDocuments.forEach(lint);
  ctx.subscriptions.push(
    diags,
    vscode.workspace.onDidOpenTextDocument(lint),
    vscode.workspace.onDidChangeTextDocument((e) => lint(e.document)),
    vscode.workspace.onDidCloseTextDocument((d) => diags.delete(d.uri)),
  );

  // ── Hover: the math of the node under the cursor ──
  ctx.subscriptions.push(
    vscode.languages.registerHoverProvider(PROVIDER_SELECTOR, {
      provideHover(doc, pos) {
        const kind = detectKind(doc.uri.fsPath);
        if (!kind) return;
        const s = slotAtOffset(doc, doc.offsetAt(pos), kind);
        if (!s) return;
        const d = describe(s.json, kind, s.slot.path);
        const md = new vscode.MarkdownString();
        md.appendMarkdown(`**${s.slot.kind === 'float' ? 'Float' : 'Int'}** · \`${s.slot.path.join('.') || 'root'}\`\n\n`);
        md.appendCodeblock(`${d.formula}\n${d.value}`, 'text');
        md.appendMarkdown('\n' + tr('x.hoverOpen'));
        const range = s.node ? new vscode.Range(doc.positionAt(s.node.offset), doc.positionAt(s.node.offset + s.node.length)) : undefined;
        return new vscode.Hover(md, range && range.contains(pos) ? range : undefined);
      },
    }),
    vscode.languages.registerHoverProvider(MCFUNCTION, {
      provideHover(doc, pos) {
        const c = computeAt(doc, pos.line);
        if (!c || !c.ok || pos.character < c.providerStart || pos.character > c.providerEnd) return;
        const d = describe(c.provider, c.kind, []);
        const md = new vscode.MarkdownString();
        md.appendMarkdown(`**compute ${c.mode}**${c.scale ? ` · scale ${c.scale}` : ''}\n\n`);
        md.appendCodeblock(`${d.formula}\n${d.value}${c.macroLine ? tr('x.macroZero') : ''}`, 'text');
        md.appendMarkdown('\n' + tr('x.hoverOpen'));
        return new vscode.Hover(md, new vscode.Range(pos.line, c.providerStart, pos.line, c.providerEnd));
      },
    }),
  );

  // ── Ctrl+Click / Ctrl+Alt+Click: a definition that points at a virtual "calculator" document ──
  const link = (doc: vscode.TextDocument, origin: vscode.Range, t: Target): vscode.LocationLink[] => {
    const base = doc.uri.path.split('/').pop() ?? 'provider';
    return [{
      targetUri: vscode.Uri.from({ scheme: SCHEME, path: `/${base} ${tr('x.calculator')}`, query: encodeTarget(t) }),
      targetRange: new vscode.Range(0, 0, 3, 0),
      targetSelectionRange: new vscode.Range(0, 0, 0, 0),
      originSelectionRange: origin,
    }];
  };
  ctx.subscriptions.push(
    vscode.languages.registerDefinitionProvider(PROVIDER_SELECTOR, {
      provideDefinition(doc, pos) {
        const kind = detectKind(doc.uri.fsPath);
        if (!kind) return;
        const s = slotAtOffset(doc, doc.offsetAt(pos), kind);
        if (!s) return;
        const wordRange = doc.getWordRangeAtPosition(pos, /[\w:./#-]+/) ?? new vscode.Range(pos, pos);
        const node = s.node ? new vscode.Range(doc.positionAt(s.node.offset), doc.positionAt(s.node.offset + s.node.length)) : undefined;
        return link(doc, node && node.contains(pos) && node.isSingleLine ? node : wordRange, { u: doc.uri.toString(), p: s.slot.path });
      },
    }),
    vscode.languages.registerDefinitionProvider(MCFUNCTION, {
      provideDefinition(doc, pos) {
        const c = computeAt(doc, pos.line);
        if (!c || !c.ok || pos.character < c.commandStart) return;
        const word = doc.getWordRangeAtPosition(pos, /[^\s]+/) ?? new vscode.Range(pos, pos);
        return link(doc, word, { u: doc.uri.toString(), l: pos.line });
      },
    }),
  );

  // Content of the virtual document — shown in the Ctrl+hover preview.
  ctx.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
    async provideTextDocumentContent(uri) {
      const t = decodeTarget(uri);
      if (!t) return '';
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(t.u));
      if (typeof t.l === 'number') {
        const c = computeAt(doc, t.l);
        if (!c || !c.ok) return tr('x.cantReadCompute');
        const d = describe(c.provider, c.kind, []);
        return `${d.formula}\n   ${d.value}\n${tr('x.previewOpen')}\n`;
      }
      const kind = detectKind(doc.uri.fsPath)!;
      const { json, ok } = parseDoc(doc);
      if (!ok) return tr('x.jsonSyntax');
      const d = describe(json, kind, t.p ?? []);
      return `${d.formula}\n   ${d.value}\n${tr('x.previewOpen')}\n`;
    },
  }));

  // When the virtual document gets opened as a tab (= the click happened), swap it for the calculator.
  const handleTab = async (tab: vscode.Tab) => {
    const input = tab.input;
    if (!(input instanceof vscode.TabInputText) || input.uri.scheme !== SCHEME) return;
    const t = decodeTarget(input.uri);
    const column = tab.group.viewColumn;
    // close the placeholder tab first
    for (const g of vscode.window.tabGroups.all) {
      for (const x of g.tabs) {
        if (x.input instanceof vscode.TabInputText && x.input.uri.scheme === SCHEME) await vscode.window.tabGroups.close(x).then(undefined, () => undefined);
      }
    }
    if (!t) return;
    const file = vscode.Uri.parse(t.u);
    if (typeof t.l === 'number') await calc.open(commandUri(file, t.l), { column });
    else await calc.open(file, { focusPath: t.p, column });
  };
  ctx.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs((e) => { e.opened.forEach(handleTab); }));
  for (const g of vscode.window.tabGroups.all) for (const t of g.tabs) {
    if (t.input instanceof vscode.TabInputText && t.input.uri.scheme === SCHEME) vscode.window.tabGroups.close(t).then(undefined, () => undefined);
  }

  ctx.subscriptions.push(
    onDidChangeLanguage(() => {
      applyLanguage(ctx.extensionPath);
      calc.reloadAll();
      lensEmitter.fire();
      updateContext();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.shortcuts')) calc.shortcutsChanged();
      if (!affectsCalculator(e) && !affectsNamespacedIds(e)) return;
      applyPrefix();
      lensEmitter.fire();
      calc.reinitAll();
    }),
  );
  void askToRemoveComputer();
}

/** Datapack ComputER on its own would do everything twice (CodeLens, Ctrl+Alt+Enter, …). */
function askToRemoveComputer() {
  const ID = 'ddavid050a.datapack-computer';
  const check = async () => {
    if (!vscode.extensions.getExtension(ID)) return;
    const uninstall: vscode.MessageItem = { title: t('computer.uninstallDatapackComputER') };
    const answer = await vscode.window.showInformationMessage(
      t('computer.theCalculatorOfDatapackComputER'),
      uninstall);
    if (answer === uninstall) await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', ID).then(undefined, console.error);
  };
  void check();
}

/**
 * When the floating window that holds a calculator is closed, VS Code moves its editors back into the
 * main window. We want the calculator to close instead (the group is also locked, as Datapack EditER does):
 * a calculator tab that was just moved out of a tab group that no longer exists gets closed, and an unsaved
 * one then asks "Save the changes?" — Don't Save just closes it.
 */
function closeCalculatorsWithTheirWindow(ctx: vscode.ExtensionContext, calc: CalculatorEditorProvider): () => void {
  let quietUntil = 0;
  const isCalc = (t: vscode.Tab) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith(VIEW_TYPE) && calc.ownsTitle(t.label);
  const keyOf = (t: vscode.Tab) => t.label.replace(/^● /, '');
  const where = () => {
    const m = new Map<string, vscode.TabGroup>();
    for (const g of vscode.window.tabGroups.all) for (const t of g.tabs) if (isCalc(t)) m.set(keyOf(t), g);
    return m;
  };
  // VS Code re-creates its TabGroup objects when groups are added/removed, so keep every group object a
  // calculator was seen in (for a short while) and compare with the `closed` list of the group event.
  const seen = new Map<string, { group: vscode.TabGroup; at: number }[]>();
  let closedRecently: { group: vscode.TabGroup; at: number }[] = [];
  const closing = new Set<string>();
  const remember = () => {
    const now = Date.now();
    for (const [k, g] of where()) {
      const list = (seen.get(k) ?? []).filter((x) => now - x.at < 3000 || x.group === g);
      if (!list.some((x) => x.group === g)) list.push({ group: g, at: now });
      else list.forEach((x) => { if (x.group === g) x.at = now; });
      seen.set(k, list);
    }
  };
  const sweep = () => {
    const now = Date.now();
    closedRecently = closedRecently.filter((c) => now - c.at < 3000);
    if (now < quietUntil) { closedRecently = []; return; } // we are opening/moving a calculator ourselves
    if (!closedRecently.length) return;
    const current = where();
    for (const [k, g] of current) {
      if (closing.has(k)) continue;
      const history = seen.get(k) ?? [];
      // the calculator was in a group that just closed, and now lives in another group → its window was closed
      const fromClosed = history.some((h) => h.group !== g && closedRecently.some((c) => c.group === h.group));
      if (!fromClosed) continue;
      const tab = g.tabs.find((t) => isCalc(t) && keyOf(t) === k);
      if (!tab) continue;
      closing.add(k);
      seen.delete(k);
      vscode.window.tabGroups.close(tab).then(undefined, () => undefined).then(() => closing.delete(k));
    }
  };

  remember();
  ctx.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabGroups((e) => {
      const now = Date.now();
      closedRecently.push(...e.closed.map((group) => ({ group, at: now })));
      sweep();
      remember();
      setTimeout(sweep, 100); // tabs may be merged after the group event
    }),
    vscode.window.tabGroups.onDidChangeTabs(() => { sweep(); remember(); }),
  );
  return () => { quietUntil = Date.now() + 4000; closedRecently = []; };
}

async function newProvider(calc: CalculatorEditorProvider, index: ProviderIndex) {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) { vscode.window.showWarningMessage(tr('x.openFolder')); return; }
  const kindPick = await vscode.window.showQuickPick([
    { label: 'context_float_provider', pk: 'float' as ProviderKind, description: tr('x.kindFloat') },
    { label: 'context_int_provider', pk: 'int' as ProviderKind, description: tr('x.kindInt') },
  ], { title: tr('x.newKind') });
  if (!kindPick) return;
  const existing = index.all().find((e) => e.id)?.id?.split(':')[0];
  const id = await vscode.window.showInputBox({
    title: tr('x.newId'),
    prompt: tr('x.newPrompt'),
    value: `${existing ?? 'mypack'}:new_provider`,
    validateInput: (v) => (/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) ? undefined : tr('x.newInvalid')),
  });
  if (!id) return;
  const [ns, p] = id.split(':');
  const sample = index.all()[0];
  let rootUri = folders[0].uri;
  if (sample) {
    const m = /^(.*)[\\/]data[\\/][^\\/]+[\\/]context_(?:float|int)_provider[\\/]/i.exec(sample.uri.fsPath);
    if (m) rootUri = vscode.Uri.file(m[1]);
  }
  const uri = vscode.Uri.joinPath(rootUri, 'data', ns, `context_${kindPick.pk}_provider`, ...`${p}.json`.split('/'));
  try {
    await vscode.workspace.fs.stat(uri);
    vscode.window.showWarningMessage(tr('x.exists', id));
  } catch {
    await vscode.workspace.fs.writeFile(uri, Buffer.from(kindPick.pk === 'float' ? '1.0\n' : '1\n', 'utf8'));
  }
  await vscode.window.showTextDocument(uri);
  await calc.open(uri);
}

