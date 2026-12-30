import { commandSources } from '../../computer/commandSource.ts';
import { itemSource } from './source.ts';
import { tr } from '../core/i18n.ts';
import * as vscode from 'vscode';
import { complete, componentDoc, cursorAt, hover } from '../core/assist.ts';
import { GameData, short } from '../core/data.ts';
import { TRANSIENT, type FixOp } from '../core/engine.ts';
import { info } from '../core/info.ts';
import { targetAt, writeComponents, type Target } from '../core/locate.ts';
import { additionOps, fixAll, suitsItem } from '../core/rules.ts';
import { set, type Obj } from '../core/value.ts';
import { context, Workbench } from './context.ts';
import { EditorPanel, VIEW_TYPE } from './panel.ts';
import { affectsPreviewFont } from '../../previewFont.ts';
import { itemSetting, type ItemSetting } from './settings.ts';
import type { Shared } from '../../text/feature.ts';
import { onDidChangeLanguage } from '../../lang.ts';
import { affectsNamespacedIds, namespacedIds } from '../../namespacedIds.ts';
import { setNamespacedIds } from '../core/data.ts';
import * as mcs from '../../../../../src/mcsView.ts';

const SELECTOR: vscode.DocumentSelector = [{ language: 'json' }, { language: 'jsonc' }, { language: 'mcfunction' }, { language: 'mcs' }];
const conf = (k: ItemSetting, uri?: vscode.Uri) => itemSetting<boolean>(k, true, uri);
const applyOps = (c: Obj, ops: FixOp[]) => ops.reduce((o, op) => set(o, op.path, op.value) as Obj, c);

/** The item component editor, which came from Item ComponentER. */
export function registerItemComponents(ctx: vscode.ExtensionContext, shared: Shared) {
	const wb = new Workbench(ctx, shared.project);
	commandSources.item = (file, line, item, lineText) => itemSource(wb, file, line, item, lineText);
	EditorPanel.maximizer = shared.maximizer;
	setNamespacedIds(namespacedIds());
	// Resource packs, the game folder or the language may have changed.
	ctx.subscriptions.push(onDidChangeLanguage(() => { EditorPanel.forgetAssets(); EditorPanel.relocalize(); }), wb.onDidChange(() => EditorPanel.forgetAssets()),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('mcsTexter.minecraftFolder')) EditorPanel.forgetAssets();
			if (affectsPreviewFont(e)) EditorPanel.relook();
			// New IDs are written another way: the pages start again with it.
			if (affectsNamespacedIds(e)) { setNamespacedIds(namespacedIds()); EditorPanel.relocalize(); }
		}),
		{ dispose: () => EditorPanel.forgetAssets() });
	const range = (d: vscode.TextDocument, s: number, e: number) => new vscode.Range(mcs.posAt(d, s), mcs.posAt(d, e));
	const edit = (d: vscode.TextDocument, t: Target, components: Obj) => {
		const we = new vscode.WorkspaceEdit();
		const e = writeComponents(mcs.text(d), t, components);
		we.replace(d.uri, range(d, e.start, e.end), mcs.escape(d, mcs.posAt(d, e.start), e.text));
		return we;
	};

	// ---- diagnostics ----------------------------------------------------------------------------
	const diagnostics = vscode.languages.createDiagnosticCollection('mcsTexter.items');
	const timers = new Map<string, NodeJS.Timeout>();
	function diagnose(doc: vscode.TextDocument) {
		const a = conf('diagnostics', doc.uri) ? wb.analyse(doc) : undefined;
		if (!a) return diagnostics.delete(doc.uri);
		const hints = conf('hints', doc.uri);
		const out: vscode.Diagnostic[] = [];
		for (const { issue, start, end } of a.issues) {
			if (issue.severity === 'info' && !hints) continue;
			const d = new vscode.Diagnostic(range(doc, start, end), issue.message, { error: vscode.DiagnosticSeverity.Error, warning: vscode.DiagnosticSeverity.Warning, info: vscode.DiagnosticSeverity.Information }[issue.severity]);
			d.source = `Datapack EditER (${a.version})`;
			d.code = issue.code;
			out.push(d);
		}
		// JSON syntax is reported by VS Code itself
		if (wb.supports(doc) === 'mcfunction')
			for (const e of a.located.errors) {
				const d = new vscode.Diagnostic(range(doc, e.start, Math.max(e.end, e.start + 1)), e.message, vscode.DiagnosticSeverity.Error);
				d.source = 'Datapack EditER';
				d.code = 'syntax';
				out.push(d);
			}
		diagnostics.set(doc.uri, out);
	}
	function schedule(doc: vscode.TextDocument) {
		const k = doc.uri.toString();
		clearTimeout(timers.get(k));
		timers.set(k, setTimeout(() => { timers.delete(k); if (!doc.isClosed) diagnose(doc); }, 250));
	}

	// ---- status bar -----------------------------------------------------------------------------
	const status = vscode.window.createStatusBarItem('mcsTexter.items.version', vscode.StatusBarAlignment.Right, 90);
	status.name = tr('component.itemComponentsMinecraftVersion');
	status.command = 'mcsTexter.items.selectVersion';
	function updateStatus() {
		const doc = vscode.window.activeTextEditor?.document;
		const ok = !!doc && !!wb.supports(doc);
		void vscode.commands.executeCommand('setContext', 'mcsTexter.items.supported', ok);
		if (!ok) return status.hide();
		const v = wb.version(doc.uri);
		status.text = `$(symbol-property) MC ${v.version}`;
		status.tooltip = `${tr('component.itemComponentsMinecraftVersion')}: ${v.version} (${v.source})`;
		status.show();
	}

	const codeLensChanged = new vscode.EventEmitter<void>();
	const refreshAll = () => {
		vscode.workspace.textDocuments.forEach(schedule);
		updateStatus();
		codeLensChanged.fire();
	};
	ctx.subscriptions.push(
		diagnostics, status, codeLensChanged, wb.onDidChange(refreshAll),
		vscode.workspace.onDidOpenTextDocument(schedule),
		vscode.workspace.onDidChangeTextDocument((e) => schedule(e.document)),
		vscode.workspace.onDidCloseTextDocument((d) => { diagnostics.delete(d.uri); wb.forget(d); clearTimeout(timers.get(d.uri.toString())); }),
		vscode.window.onDidChangeActiveTextEditor(updateStatus),
		{ dispose: () => timers.forEach((t) => clearTimeout(t)) },
	);
	refreshAll();

	// ---- language features ----------------------------------------------------------------------
	const targetFor = (doc: vscode.TextDocument, offset: number) => {
		const a = wb.analyse(doc);
		const t = a && targetAt(a.located.targets, offset);
		return t && { a: a!, t };
	};
	ctx.subscriptions.push(
		vscode.languages.registerCompletionItemProvider(SELECTOR, {
			provideCompletionItems(doc, pos) {
				if (!conf('completion', doc.uri)) return;
				const offset = mcs.offAt(doc, pos);
				const x = targetFor(doc, offset);
				const c = x && cursorAt(x.t, offset);
				if (!x || !c) return;
				const r = range(doc, c.start, c.end);
				if (!r.isSingleLine) return;
				const K = vscode.CompletionItemKind;
				return complete(x.a.engine, x.t, c).map((s) => {
					const it = new vscode.CompletionItem({ label: s.label, description: s.detail }, { component: K.Module, field: s.required ? K.Property : K.Field, enum: K.EnumMember, id: K.Reference, value: K.Value }[s.kind]);
					it.insertText = s.insert;
					it.filterText = s.filter;
					it.sortText = s.sort;
					it.range = r;
					if (s.doc) it.documentation = new vscode.MarkdownString(s.doc);
					if (s.required) it.preselect = true;
					return it;
				});
			},
		}, '[', '{', ',', '=', ':', '"', '!', '#', '.', '/'),
		vscode.languages.registerHoverProvider(SELECTOR, {
			provideHover(doc, pos) {
				if (!conf('hover', doc.uri)) return;
				const offset = mcs.offAt(doc, pos);
				const x = targetFor(doc, offset);
				const c = x && cursorAt(x.t, offset);
				const h = x && c && hover(x.a.engine, x.t, c, offset);
				return h ? new vscode.Hover(new vscode.MarkdownString(h.text), range(doc, h.start, h.end)) : undefined;
			},
		}),
		vscode.languages.registerCodeLensProvider(SELECTOR, {
			onDidChangeCodeLenses: codeLensChanged.event,
			provideCodeLenses(doc) {
				if (!conf('codeLens', doc.uri)) return [];
				const a = wb.analyse(doc);
				const lines = new Map<number, number>();
				for (const t of a?.located.targets ?? []) { const l = mcs.posAt(doc, t.start).line; lines.set(l, (lines.get(l) ?? 0) + 1); }
				return a?.located.targets.map((t) => {
					const n = t.entries.length;
					// Lenses of one line stand side by side: say which item each one is for
					const name = lines.get(mcs.posAt(doc, t.start).line)! > 1 ? `${short(t.itemId ?? t.label)}: ` : '';
					const bad = a.issues.filter((i) => i.target === t && i.issue.severity !== 'info').length;
					return new vscode.CodeLens(range(doc, t.start, t.start), {
						title: name + (n ? tr('component.symbolPropertyEditComponents', n, bad ? tr('component.problems', bad) : '') : tr('component.addAddComponents')), command: 'mcsTexter.items.edit', arguments: [doc.uri, t.anchor],
					});
				});
			},
		}),
		vscode.languages.registerCodeActionsProvider(SELECTOR, {
			provideCodeActions(doc, sel, cctx) {
				const a = wb.analyse(doc);
				if (!a) return;
				const out: vscode.CodeAction[] = [];
				const s = mcs.offAt(doc, sel.start), e = mcs.offAt(doc, sel.end);
				for (const { target, issue, start, end } of a.issues) {
					if (end < s || start > e || !target.closed || target.errors.length) continue;
					for (const f of issue.fixes ?? []) {
						const act = new vscode.CodeAction(f.title, vscode.CodeActionKind.QuickFix);
						act.edit = edit(doc, target, applyOps(target.components, f.ops));
						act.isPreferred = f.preferred;
						act.diagnostics = cctx.diagnostics.filter((d) => d.message === issue.message);
						out.push(act);
					}
				}
				const t = targetAt(a.located.targets, s);
				if (t?.closed && !t.errors.length && a.issues.filter((i) => i.target === t && i.issue.fixes?.some((f) => f.preferred)).length > 1) {
					const act = new vscode.CodeAction(tr('component.fixAllProblemsOfThis'), vscode.CodeActionKind.QuickFix);
					act.edit = edit(doc, t, fixAll(a.engine, context(t)));
					out.push(act);
				}
				return out;
			},
		}, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
	);

	// ---- commands -------------------------------------------------------------------------------
	const current = async (uri?: vscode.Uri, anchor?: number) => {
		const doc = uri instanceof vscode.Uri && typeof anchor === 'number' ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
		if (!doc || !wb.supports(doc)) return undefined;
		const a = wb.analyse(doc)!;
		if (typeof anchor === 'number') return { doc, a, t: a.located.targets.find((t) => t.anchor === anchor) };
		const ed = vscode.window.activeTextEditor!;
		const offset = mcs.offAt(doc, ed.selection.active);
		let t = targetAt(a.located.targets, offset);
		// Outside of an item: the one of the line, or a choice between the items of the line or the file
		const same = a.located.targets.filter((x) => mcs.posAt(doc, x.start).line === ed.selection.active.line);
		if (!t) t = same.length === 1 ? same[0] : !same.length && a.located.targets.length === 1 ? a.located.targets[0] : undefined;
		if (!t && a.located.targets.length) {
			const choices = same.length ? same : a.located.targets;
			const where = (x: Target) => { const p = mcs.posAt(doc, x.start); return tr('component.lineColumn', p.line + 1, p.character + 1); };
			const pick = await vscode.window.showQuickPick(choices.map((x) => ({ label: x.itemId ?? x.label, description: where(x), detail: Object.keys(x.components).map((k) => k.replace('minecraft:', '')).join(', ') || undefined, x })), { placeHolder: tr('component.selectTheItemToEdit') });
			if (!pick) return 'cancelled' as const;
			t = pick.x;
		}
		return { doc, a, t };
	};
	/** Files that are open as tabs or in an editor. */
	const openDocuments = async (): Promise<vscode.TextDocument[]> => {
		const uris = new Map<string, vscode.Uri>();
		for (const tab of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) if (tab.input instanceof vscode.TabInputText) uris.set(tab.input.uri.toString(), tab.input.uri);
		for (const d of EditorPanel.documents()) uris.set(d.uri.toString(), d.uri);
		const docs = await Promise.all([...uris.values()].map(async (u) => { try { return await vscode.workspace.openTextDocument(u); } catch { return undefined; } }));
		return docs.filter((d): d is vscode.TextDocument => !!d && !!wb.supports(d));
	};
	ctx.subscriptions.push(
		vscode.commands.registerCommand('mcsTexter.items.edit', async (uri?: vscode.Uri, anchor?: number) => {
			const c = await current(uri, anchor);
			if (c === 'cancelled') return;
			if (!c?.t) {
				const go = tr('component.createANewItem');
				if ((await vscode.window.showInformationMessage(tr('component.thereIsNoItemTo'), go)) === go) await EditorPanel.open(wb);
				return;
			}
			await EditorPanel.open(wb, c.doc, c.t);
		}),
		// From the recipe editor: the item at a place of a file, such as the result of a recipe.
		vscode.commands.registerCommand('mcsTexter.items.editAt', async (uri: vscode.Uri, offset: number) => {
			const doc = await vscode.workspace.openTextDocument(uri);
			const a = wb.supports(doc) ? wb.analyse(doc) : undefined;
			const t = a && targetAt(a.located.targets, offset);
			if (!t) { void vscode.window.showInformationMessage(tr('component.thereIsNoItemTo')); return; }
			await EditorPanel.open(wb, doc, t);
		}),
		// The + button of the editor
		vscode.commands.registerCommand('mcsTexter.items.open', async () => {
			interface Item extends vscode.QuickPickItem { doc?: vscode.TextDocument; target?: Target; version?: number; create?: boolean }
			const list: Item[] = [{ label: `$(add) ${tr('component.createANewItem')}`, create: true }];
			for (const doc of await openDocuments()) {
				const targets = wb.locate(doc).targets;
				if (!targets.length) continue;
				list.push({ label: vscode.workspace.asRelativePath(doc.uri), kind: vscode.QuickPickItemKind.Separator });
				for (const target of targets)
					list.push({
						label: `${EditorPanel.showing(doc, target) ? '$(check) ' : ''}${target.itemId ?? target.label}`, description: `${doc.uri.path.split('/').pop()}:${mcs.posAt(doc, target.start).line + 1}`,
						detail: Object.keys(target.components).map((k) => k.replace('minecraft:', '')).join(', ') || undefined, doc, target, version: doc.version,
					});
			}
			const pick = await vscode.window.showQuickPick(list, { placeHolder: tr('component.selectTheItemToOpen'), matchOnDescription: true, matchOnDetail: true });
			if (pick?.create) await EditorPanel.open(wb);
			if (!pick?.doc || !pick.target) return;
			// The file may have changed while the list was open
			const target = pick.version === pick.doc.version ? pick.target : wb.locate(pick.doc).targets.find((x) => x.anchor === pick.target!.anchor && x.itemId === pick.target!.itemId);
			if (target) await EditorPanel.open(wb, pick.doc, target);
		}),
		vscode.commands.registerCommand('mcsTexter.items.save', () => EditorPanel.saveActive()),
		vscode.commands.registerCommand('mcsTexter.items.new', () => EditorPanel.open(wb)),
		vscode.commands.registerCommand('mcsTexter.items.addComponent', async () => {
			const c = await current();
			if (c === 'cancelled') return;
			if (!c?.t) { void vscode.window.showInformationMessage(tr('component.thereIsNoItemAt')); return; }
			const { doc, a, t } = c;
			if (!t.closed || t.errors.length) { void vscode.window.showWarningMessage(tr('component.fixTheSyntaxErrorsFirst')); return; }
			const used = new Set(Object.keys(t.components).map((k) => k.replace(/^!?(minecraft:)?/, '')));
			const items = a.engine.data.components().filter((id) => !TRANSIENT.has(id) && !used.has(id))
				.map((id) => ({ label: id, description: info(id)?.name, detail: info(id)?.desc, ok: !t.itemId || suitsItem(a.engine, id, t.itemId) }))
				.sort((x, y) => Number(y.ok) - Number(x.ok));
			const pick = await vscode.window.showQuickPick(items, { placeHolder: tr('component.componentToAddToRequired', t.itemId ?? t.label), matchOnDescription: true, matchOnDetail: true });
			if (!pick) return;
			const add = additionOps(a.engine, context(t), pick.label);
			await vscode.workspace.applyEdit(edit(doc, t, applyOps(t.components, add.ops)));
			if (add.notes.length) void vscode.window.showInformationMessage(add.notes.join(' / '));
		}),
		vscode.commands.registerCommand('mcsTexter.items.selectVersion', async () => {
			const doc = vscode.window.activeTextEditor?.document;
			const cur = vscode.workspace.getConfiguration('mcsTexter.items', doc?.uri);
			const latest = GameData.latest(wb.raw);
			const pick = await vscode.window.showQuickPick([
				{ label: 'auto', description: tr('component.detectedFromPackMcmeta') },
				...[...wb.raw.registries.versions].reverse().map((v) => ({ label: v.id, description: tr('component.packFormat', v.format.join('.'), v.id === latest ? tr('component.latestRelease') : v.release ? '' : ` · ${v.tag}`) })),
			], { placeHolder: tr('component.current', wb.version(doc?.uri).version) });
			if (pick) await cur.update('version', pick.label, vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
		}),
	);
	// Tabs do not come back after a restart, as those of the text component editor do not.
	ctx.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, { deserializeWebviewPanel: async (panel) => panel.dispose() }));
	return { workbench: wb, componentDoc };
}
