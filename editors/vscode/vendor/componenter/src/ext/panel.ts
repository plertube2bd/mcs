// The visual editor: a webview bound to an item in a document, or to a new item.
import { language, tr } from '../core/i18n.ts';
import * as vscode from 'vscode';
import type { ToExtension, ToWebview, ItemState } from '../webview/protocol.ts';
import { targetAt, writeComponents, writeItem, type Target } from '../core/locate.ts';
import { equal } from '../core/value.ts';
import type { Workbench } from './context.ts';
import type { Maximizer } from './window.ts';
import * as mcs from '../../../../src/mcsView.ts';

interface Show { viewColumn: vscode.ViewColumn; preserveFocus: boolean }

export class EditorPanel {
	private static panels = new Set<EditorPanel>();
	private readonly panel: vscode.WebviewPanel;
	private readonly subs: vscode.Disposable[] = [];
	private ready = false;
	private state: ItemState;
	private versionOverride?: string;
	private queued?: Pick<ItemState, 'components' | 'itemId'>;
	private applying = false;

	static maximizer?: Maximizer;
	private static opening: Promise<void> = Promise.resolve();
	/** Opens one after the other, so that a double click does not create two windows. */
	static open(wb: Workbench, doc?: vscode.TextDocument, target?: Target): Promise<void> {
		const run = EditorPanel.opening.then(() => EditorPanel.doOpen(wb, doc, target));
		EditorPanel.opening = run.catch(() => undefined);
		return run;
	}

	private static async doOpen(wb: Workbench, doc?: vscode.TextDocument, target?: Target) {
		const conf = vscode.workspace.getConfiguration('mcsItems', doc?.uri);
		const newWindow = conf.get<string>('openLocation', 'newWindow') === 'newWindow';
		if (doc && target) {
			const p = EditorPanel.showing(doc, target);
			if (p) {
				p.panel.reveal(undefined, !p.inWindow);
				return;
			}
		}
		// Further items become tabs next to the ones that are already open
		const open = [...EditorPanel.panels].filter((x) => x.inWindow === newWindow && x.panel.viewColumn !== undefined);
		const other = open.find((x) => x === EditorPanel.last) ?? open[0];
		if (other) {
			new EditorPanel(wb, doc, target, { viewColumn: other.panel.viewColumn!, preserveFocus: !newWindow && !!doc }).inWindow = newWindow;
			return;
		}
		if (!newWindow) {
			new EditorPanel(wb, doc, target);
			return;
		}
		const panel = new EditorPanel(wb, doc, target, { viewColumn: vscode.ViewColumn.Active, preserveFocus: false }, false);
		panel.inWindow = true;
		try {
			// Moving a webview reloads it, so it is only filled afterwards. The command moves the active editor.
			const maximize = conf.get<boolean>('maximizeNewWindow', true) ? EditorPanel.maximizer?.arm() : undefined;
			if (!(await panel.shown())) return;
			await maximize;
			await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
		} finally {
			panel.load();
			panel.panel.reveal(undefined, false);
		}
	}
	private inWindow = false;
	/** The editor of an item, if it is open. */
	static showing(doc: vscode.TextDocument, target: Target): EditorPanel | undefined {
		return [...EditorPanel.panels].find((p) => !p.lost && p.anchor === target.anchor && p.doc?.uri.toString() === doc.uri.toString());
	}
	/** Documents with open editors. */
	static documents(): vscode.TextDocument[] { return [...EditorPanel.panels].flatMap((p) => (p.doc ? [p.doc] : [])); }
	private async shown(): Promise<boolean> {
		for (let i = 0; i < 200 && !this.panel.active; i++) await new Promise((r) => setTimeout(r, 10));
		return this.panel.active;
	}

	private constructor(readonly wb: Workbench, private doc?: vscode.TextDocument, target?: Target, show: Show = { viewColumn: doc ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active, preserveFocus: !!doc }, load = true) {
		const media = this.media = vscode.Uri.joinPath(wb.ctx.extensionUri, 'dist');
		this.panel = vscode.window.createWebviewPanel('mcsItems', tr('Item Components'), show, {
			enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media],
		});
		EditorPanel.panels.add(this);
		EditorPanel.last = this;
		this.panel.onDidChangeViewState(() => { if (this.panel.active) EditorPanel.last = this; }, undefined, this.subs);
		this.state = this.read(target);
		const w = this.panel.webview;
		w.onDidReceiveMessage((m: ToExtension) => void this.receive(m), undefined, this.subs);
		this.panel.onDidDispose(() => {
			EditorPanel.panels.delete(this);
			if (EditorPanel.last === this) EditorPanel.last = undefined;
			this.subs.forEach((s) => s.dispose());
		});
		vscode.workspace.onDidChangeTextDocument((e) => this.documentChanged(e), undefined, this.subs);
		vscode.workspace.onDidSaveTextDocument((d) => { if (d === this.doc) this.postDirty(); }, undefined, this.subs);
		vscode.workspace.onDidCloseTextDocument((d) => { if (d === this.doc) void this.reopen(); }, undefined, this.subs);
		wb.onDidChange(() => { this.post({ type: 'ids', workspace: wb.workspaceIds }); this.refresh(); }, undefined, this.subs);
		if (load) this.load();
	}
	private readonly media: vscode.Uri;

	private load() {
		const { media } = this;
		const w = this.panel.webview;
		const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
		w.html = `<!DOCTYPE html><html lang="${language()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(media, 'webview.css'))}"></head>
<body><div id="app"></div><script nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(media, 'webview.js'))}"></script></body></html>`;
	}

	private post(m: ToWebview) { if (this.ready) void this.panel.webview.postMessage(m); }

	/** Documents are closed and reopened when their language changes or their tab is closed. */
	private async reopen() {
		const uri = this.doc!.uri;
		try { this.doc = await vscode.workspace.openTextDocument(uri); this.refresh(); } catch { this.panel.dispose(); }
	}

	private versionInfo() {
		const v = { ...this.wb.version(this.doc?.uri), lang: language() };
		return this.versionOverride ? { ...v, version: this.versionOverride, source: tr('selected in the editor') } : v;
	}
	private read(t?: Target): ItemState {
		const v = this.versionInfo();
		if (!this.doc) return { ...(this.state ?? { components: {}, itemId: 'minecraft:stick', count: 1 }), ...v, bound: false, predicate: false, format: 'command' };
		const name = vscode.workspace.asRelativePath(this.doc.uri);
		if (!t) return { ...this.state, ...v, broken: tr('The item was not found. It was deleted from the document or contains a syntax error.') };
		this.anchor = t.anchor;
		if (this.doc) this.anchorReal = mcs.toReal(this.doc, t.anchor);
		const err = t.errors[0] ?? (t.closed ? undefined : { message: tr('A bracket is not closed') });
		this.panelTitle(t);
		return {
			...v, bound: true, components: t.components, itemId: t.itemId, count: t.count ?? 1, predicate: t.predicate, format: t.kind, label: t.itemId ? undefined : t.label,
			file: `${name}:${mcs.posAt(this.doc, t.start).line + 1}`, canChangeItem: !!t.itemRange, broken: err && tr('The document contains a syntax error: {0}', err.message),
		};
	}
	private panelTitle(t: Target) {
		const doc = this.doc!;
		const name = (x: Target) => (x.itemId ?? x.label).replace(/^minecraft:/, '');
		const p = mcs.posAt(doc, t.start);
		// The column tells apart the same item twice on one line
		const twin = this.wb.locate(doc).targets.some((x) => x.anchor !== t.anchor && name(x) === name(t) && mcs.posAt(doc, x.start).line === p.line);
		const title = `${name(t)} - ${doc.uri.path.split('/').pop()}:${p.line + 1}${twin ? `:${p.character + 1}` : ''}`;
		if (this.panel.title !== title) this.panel.title = title;
	}
	private anchor = 0;
	/** The text around the item was replaced: only take an item that is recognisably the same */
	private lost = false;
	/** Text that replaced the item */
	private replaced?: [number, number];
	private target(): Target | undefined {
		if (!this.doc) return undefined;
		const { targets, errors } = this.wb.locate(this.doc);
		const free = targets.filter((x) => { const p = EditorPanel.showing(this.doc!, x); return !p || p === this; });
		let t: Target | undefined;
		if (this.lost) {
			const same = free.filter((x) => x.itemId === this.state.itemId && equal(x.components, this.state.components));
			const [a, b] = this.replaced ?? [0, 0];
			const inside = free.filter((x) => x.anchor >= a && x.anchor < b && x.itemId === this.state.itemId);
			t = same.sort((x, y) => Math.abs(x.anchor - this.anchor) - Math.abs(y.anchor - this.anchor))[0] ?? (inside.length === 1 ? inside[0] : undefined);
			if (!t) return undefined;
			this.lost = false;
			this.replaced = undefined;
			this.anchor = t.anchor;
			if (this.doc) this.anchorReal = mcs.toReal(this.doc, t.anchor);
		} else t = free.find((x) => x.anchor === this.anchor) ?? targetAt(free, this.anchor + 1);
		// A JSON file with syntax errors inside of the item must not be rewritten
		if (t?.kind !== 'command' && t) {
			const e = errors.find((x) => x.start >= t.start && x.end <= t.end + 1);
			if (e) return { ...t, errors: [e] };
		}
		return t;
	}

	private anchorReal = 0; // .mcs: where `anchor` is in the real file

	private documentChanged(e: vscode.TextDocumentChangeEvent) {
		if (e.document !== this.doc) return;
		this.postDirty();
		if (!e.contentChanges.length) return;
		if (mcs.isMcs(e.document.uri)) {
			const moved = mcs.follow(e.document, this.anchorReal, e.contentChanges);
			this.anchorReal = moved.real;
			if (moved.offset >= 0) this.anchor = moved.offset;
			this.lost = false;
			return this.refresh();
		}
		let delta = 0;
		let cover: vscode.TextDocumentContentChangeEvent | undefined;
		for (const c of e.contentChanges) {
			const removed = !this.applying && c.rangeOffset === this.anchor && c.rangeLength > 0 && !c.text;
			if (c.rangeOffset + c.rangeLength <= this.anchor) delta += c.text.length - c.rangeLength;
			else if (c.rangeOffset < this.anchor || removed) cover = c;
		}
		if (cover) {
			this.lost = true;
			this.anchor = cover.rangeOffset + delta;
			this.replaced = [this.anchor, this.anchor + cover.text.length];
		} else {
			this.anchor += delta;
			if (this.lost) this.replaced = undefined;
		}
		this.refresh();
	}
	/** Re-reads the document; tells the webview only if something differs from what it shows. */
	private refresh() {
		if (this.applying || this.queued) return;
		const next = this.read(this.target());
		if (this.lost) this.queued = undefined;
		const cur = this.state;
		this.state = next;
		if (!equal(next as any, cur as any)) this.post({ type: 'state', state: next });
	}

	private postDirty() { this.post({ type: 'dirty', dirty: !!this.doc?.isDirty }); }

	/** Saves the document of the active editor (Ctrl+S outside of the webview's own fields). */
	static saveActive() { ([...EditorPanel.panels].find((p) => p.panel.active) ?? EditorPanel.last)?.post({ type: 'save' }); }
	/** Most recently active: a moved editor is not always reported as active */
	private static last?: EditorPanel;

	private async save() {
		// Changes are written one after the other: wait for the last one
		for (let i = 0; i < 100 && (this.applying || this.queued); i++) await new Promise((r) => setTimeout(r, 20));
		if (!this.doc) return;
		const ok = !this.doc.isDirty || (await this.doc.save());
		this.post({ type: 'saved', ok });
		this.postDirty();
	}

	private async receive(m: ToExtension) {
		switch (m.type) {
			case 'ready':
				this.ready = true;
				this.post({ type: 'init', raw: this.wb.raw, workspace: this.wb.workspaceIds, state: this.state });
				this.postDirty();
				break;
			case 'save':
				await this.save();
				break;
			case 'change':
				this.state = { ...this.state, components: m.components, itemId: m.itemId, count: m.count };
				if (this.doc) {
					this.queued = { components: m.components, itemId: m.itemId };
					await this.flush();
				}
				break;
			case 'version':
				this.versionOverride = m.version === 'auto' ? undefined : m.version;
				this.state = { ...this.state, ...this.versionInfo() };
				this.post({ type: 'state', state: this.state });
				break;
			case 'copy':
				await vscode.env.clipboard.writeText(m.text);
				void vscode.window.setStatusBarMessage(tr('$(check) Copied'), 2000);
				break;
			case 'newFile':
				await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: m.text, language: m.lang }), vscode.ViewColumn.Beside);
				break;
			case 'insert': {
				const ed = vscode.window.visibleTextEditors.find((x) => this.wb.supports(x.document)) ?? vscode.window.activeTextEditor;
				if (!ed) { void vscode.window.showWarningMessage(tr('Open an editor to insert into first.')); return; }
				await ed.edit((b) => ed.selections.forEach((s) => b.replace(s, m.text)));
				break;
			}
			case 'reveal':
				if (this.doc) {
					const t = this.target();
					const ed = await vscode.window.showTextDocument(this.doc, { viewColumn: vscode.window.visibleTextEditors.find((x) => x.document === this.doc)?.viewColumn ?? vscode.ViewColumn.One });
					if (t) {
						const p = mcs.posAt(this.doc, t.start);
						ed.selection = new vscode.Selection(p, p);
						ed.revealRange(new vscode.Range(p, p), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
					}
				}
				break;
		}
	}

	/** Editors write one after the other: edits made for an older version of the document are rejected. */
	private static writing: Promise<unknown> = Promise.resolve();
	private async flush() {
		if (this.applying) return;
		this.applying = true;
		const before = EditorPanel.writing;
		let finished!: () => void;
		EditorPanel.writing = new Promise<void>((r) => { finished = r; });
		try {
			await before;
			while (this.queued && this.doc) {
				const q = this.queued;
				this.queued = undefined;
				const t = this.target();
				if (!t || t.errors.length || !t.closed) break;
				const text = mcs.text(this.doc);
				const edits = [];
				if (!equal(q.components, t.components) || Object.keys(q.components).join() !== Object.keys(t.components).join()) edits.push(writeComponents(text, t, q.components));
				if (q.itemId && q.itemId !== t.itemId) {
					const e = writeItem(t, q.itemId);
					const c = edits[0];
					// Touching edits are merged: VS Code does not guarantee their order
					if (e && c && c.start === e.end) edits[0] = { start: e.start, end: c.end, text: e.text + c.text };
					else if (e) edits.push(e);
				}
				if (!edits.length) continue;
				const we = new vscode.WorkspaceEdit();
				for (const e of edits) { const from = mcs.posAt(this.doc, e.start); we.replace(this.doc.uri, new vscode.Range(from, mcs.posAt(this.doc, e.end)), mcs.escape(this.doc, from, e.text)); }
				if (!(await vscode.workspace.applyEdit(we))) { void vscode.window.showErrorMessage(tr('The document could not be changed.')); break; }
			}
		} finally {
			this.applying = false;
			finished();
		}
		this.refresh();
	}
}
