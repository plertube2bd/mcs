// The visual editor: a webview bound to an item in a document, or to a new item.
import { language, tr } from '../core/i18n.ts';
import * as vscode from 'vscode';
import { lockActiveGroup } from '../../groupLock.ts';
import type { ToExtension, ToWebview, ItemState } from '../webview/protocol.ts';
import { targetAt, writeComponents, writeItem, type Target } from '../core/locate.ts';
import { equal, get, isObj, items as listOf, num, set, type Obj, type Path, type Val } from '../core/value.ts';
import * as jsonc from 'jsonc-parser';
import { short } from '../core/data.ts';
import type { Workbench } from './context.ts';
import { placeOf } from './source.ts';
import { draftKey, drafts } from '../../drafts.ts';
import { maximizeDelay, type Maximizer } from '../../text/maximize.ts';
import { editorColumn } from '../../editorTabs.ts';
import { previewFont } from '../../previewFont.ts';
import { itemSetting } from './settings.ts';
import { htmlLang, language as textLanguage, textsFor } from '../../lang.ts';
import { GameAssets } from './assets.ts';
import { namespacedIds } from '../../namespacedIds.ts';
import { attachTabIcon } from '../../tabIcons.ts';
import { look, texturesOf } from '../core/look.ts';
import * as mcs from '../../../../../src/mcsView.ts';

export const VIEW_TYPE = 'mcsTexter.items';

/** Where an item is in another: in a slot of its container, or at a path of its components (`components`: not an item, but the components something has to have). */
type Place = { slot: number } | { path: Path; kind: 'item' | 'components' };
/** can_break[0] */
const placeName = (path: Path) => path.map((k, i) => (typeof k === 'number' ? `[${k}]` : (i ? '.' : '') + short(k))).join('');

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
		const newWindow = itemSetting('openIn', 'window', doc?.uri) === 'window';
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
		// The window of the text component editor or the calculator, as they share theirs with each other.
		const shared = newWindow ? editorColumn() : undefined;
		if (shared !== undefined) {
			const p = new EditorPanel(wb, doc, target, { viewColumn: shared, preserveFocus: false });
			p.inWindow = true;
			EditorPanel.maximizer?.maximize(p.panel.title);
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
			if (!(await panel.shown())) return;
			EditorPanel.maximizer?.windowOpening(maximizeDelay());
			await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
			// The window belongs to the editors, as that of the text component editor does.
			await lockActiveGroup();
			EditorPanel.maximizer?.maximize(panel.panel.title);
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

	private constructor(readonly wb: Workbench, private doc?: vscode.TextDocument, target?: Target, show: Show = { viewColumn: doc ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active, preserveFocus: !!doc }, load = true, nest?: { parent: EditorPanel; place: Place }) {
		this.parent = nest?.parent;
		this.place = nest?.place ?? { slot: 0 };
		const media = this.media = vscode.Uri.joinPath(wb.ctx.extensionUri, 'dist');
		this.panel = vscode.window.createWebviewPanel(VIEW_TYPE, tr('component.itemComponents'), show, {
			enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media],
		});
		EditorPanel.panels.add(this);
		EditorPanel.last = this;
		attachTabIcon(this.panel, 'items', () => this.root().doc?.uri);
		this.panel.onDidChangeViewState(() => { if (this.panel.active) EditorPanel.last = this; }, undefined, this.subs);
		this.state = this.read(target);
		const w = this.panel.webview;
		w.onDidReceiveMessage((m: ToExtension) => void this.receive(m), undefined, this.subs);
		this.parent?.children.add(this);
		this.panel.onDidDispose(() => {
			EditorPanel.panels.delete(this);
			this.parent?.children.delete(this);
			for (const c of [...this.children]) c.panel.dispose();
			if (EditorPanel.last === this) EditorPanel.last = undefined;
			this.subs.forEach((s) => s.dispose());
		});
		vscode.workspace.onDidChangeTextDocument((e) => this.documentChanged(e), undefined, this.subs);
		vscode.workspace.onDidSaveTextDocument((d) => { if (d === this.doc) this.postDirty(); }, undefined, this.subs);
		vscode.workspace.onDidCloseTextDocument((d) => { if (d === this.doc) void this.reopen(); }, undefined, this.subs);
		this.subs.push(new vscode.Disposable(drafts.onDidChange((key) => { if (this.doc && draftKey(this.doc.uri) === key) this.refresh(); }).dispose));
		wb.onDidChange(() => { this.post({ type: 'ids', workspace: wb.workspaceIds }); this.refresh(); }, undefined, this.subs);
		if (load) this.load();
	}
	private readonly media: vscode.Uri;

	/** Loads every page anew, in the language now set. */
	static relocalize() { for (const p of EditorPanel.panels) { p.ready = false; p.load(); } }

	private load() {
		const { media } = this;
		const w = this.panel.webview;
		const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
		w.html = `<!DOCTYPE html><html lang="${htmlLang(textLanguage())}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${w.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(media, 'item.css'))}"></head>
<body><div id="app"></div><script nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(media, 'item.js'))}"></script></body></html>`;
	}

	private post(m: ToWebview) { if (this.ready) void this.panel.webview.postMessage(m); }

	/** The files of each version of the game, kept while nothing changes. */
	private static assets = new Map<string, Promise<GameAssets>>();
	/** Works out the looks of all editors again, after a setting changed. */
	static relook() { for (const p of EditorPanel.panels) p.sendLook(); }
	static forgetAssets() { for (const a of EditorPanel.assets.values()) void a.then((x) => x.close()); EditorPanel.assets.clear(); }
	private lookTimer?: ReturnType<typeof setTimeout>;
	private lookTurn = 0;
	/** Works out how the item looks, soon after it changed, and tells the page. */
	private sendLook() {
		clearTimeout(this.lookTimer);
		this.lookTimer = setTimeout(() => void this.lookNow(), 120);
	}
	private async lookNow() {
		const turn = ++this.lookTurn;
		const { version, itemId, components } = this.state;
		if (!itemId || !this.ready) return;
		let assets = EditorPanel.assets.get(version);
		if (!assets) { assets = GameAssets.open(version); EditorPanel.assets.set(version, assets); }
		try {
			const a = await assets;
			const l = await look(a, { itemId, components, defaults: this.wb.engine(version).data.defaults(itemId) });
			const textures: Record<string, NonNullable<Awaited<ReturnType<GameAssets['texture']>>>> = {};
			for (const p of texturesOf(l)) { const t = await a.texture(p); if (t) textures[p] = t; }
			if (turn === this.lookTurn) this.post({ type: 'look', look: l, textures, installed: a.installed, version, font: previewFont(this.doc?.uri) });
		} catch (e) {
			console.error(e);
		}
	}

	/** Documents are closed and reopened when their language changes or their tab is closed. */
	private async reopen() {
		const uri = this.doc!.uri;
		try { this.doc = await vscode.workspace.openTextDocument(uri); this.refresh(); } catch { this.panel.dispose(); }
	}

	// ---- items in the slots of a container --------------------------------------------------------

	/** The editor of the item this one is in, and where. */
	private parent?: EditorPanel;
	private place: Place;
	private readonly children = new Set<EditorPanel>();
	/** The editor of the item in the document, at the top of the containers. */
	private root(): EditorPanel { return this.parent ? this.parent.root() : this; }
	private static containerKey(c: Obj): string { return Object.keys(c).find((k) => short(k) === 'container') ?? 'minecraft:container'; }

	/** Where a place is in the components of this editor; undefined when it is empty. */
	private pathOf(place: Place): Path | undefined {
		if (!('slot' in place)) return get(this.state.components, place.path) === undefined ? undefined : place.path;
		const key = EditorPanel.containerKey(this.state.components);
		const i = (listOf(this.state.components[key]) ?? []).findIndex((e) => num(get(e, ['slot'])) === place.slot);
		return i >= 0 && get(this.state.components, [key, i, 'item']) !== undefined ? [key, i, 'item'] : undefined;
	}
	/** Where the components of this editor are in those of the item in the document. */
	private pathInRoot(): Path | undefined {
		if (!this.parent) return [];
		const up = this.parent.pathInRoot(), at = this.parent.pathOf(this.place);
		return up && at && [...up, ...at, ...('kind' in this.place && this.place.kind === 'components' ? [] : ['components'])];
	}

	/** The item at the place, as the editor of the item around it has it now. */
	private readPlace(): ItemState {
		const p = this.parent!, place = this.place;
		const v = this.versionInfo();
		const slot = 'slot' in place ? place.slot : undefined;
		const where = 'slot' in place ? tr('component.slotNumber', place.slot) : placeName(place.path);
		const file = slot !== undefined ? tr('component.itemSlot', p.panel.title, slot) : `${p.panel.title}, ${where}`;
		const at = p.pathOf(place);
		const value = at && get(p.state.components, at);
		const base = { ...v, bound: true, inFile: p.state.inFile, nested: true, format: p.state.format, file, ...(p.state.broken ? { broken: p.state.broken } : {}) };
		const setTitle = (title: string) => { if (this.panel && this.panel.title !== title) this.panel.title = title; };
		if ('kind' in place && place.kind === 'components') {
			if (!isObj(value)) return { ...(this.state ?? { components: {}, count: 1 }), ...base, predicate: true, broken: tr('component.partGone') };
			setTitle(where);
			return { ...base, components: value, count: 1, predicate: true, label: placeName(place.path.slice(0, -1)) };
		}
		const item: Obj | undefined = isObj(value) ? value : typeof value === 'string' ? { id: value } : undefined;
		if (!item) return { ...(this.state ?? { components: {}, count: 1 }), ...base, predicate: false, broken: slot !== undefined ? tr('component.slotIsEmptyNow', slot) : tr('component.partGone') };
		const itemId = typeof item.id === 'string' ? item.id : undefined;
		setTitle(`${short(itemId ?? 'air')} - ${where}`);
		return { ...base, components: isObj(item.components) ? item.components : {}, itemId, count: num(item.count) ?? 1, predicate: false, canChangeItem: true };
	}

	/** An item inside of this one changed in its editor: it goes into this one, and from there to the document. */
	private applyChild(child: EditorPanel) {
		const { place, state: item } = child;
		const stack = (old: Val | undefined): Val => {
			const id = item.itemId ?? 'minecraft:stone', has = Object.keys(item.components).length > 0;
			// An ID alone stays one while there is nothing else to say.
			if (typeof old === 'string' && !has && item.count === 1) return id;
			const next: Obj = { ...(isObj(old) ? old : {}), id };
			if (item.count !== 1 || 'count' in next || 'slot' in place) next.count = item.count;
			if (has) next.components = item.components; else delete next.components;
			return next;
		};
		let components: Obj;
		if ('slot' in place) {
			const key = EditorPanel.containerKey(this.state.components);
			const list = [...(listOf(this.state.components[key]) ?? [])];
			const i = list.findIndex((e) => num(get(e, ['slot'])) === place.slot);
			const old: Obj = i >= 0 && isObj(list[i]) ? list[i] as Obj : { slot: place.slot };
			const entry: Obj = { ...old, item: stack(isObj(old.item) || typeof old.item === 'string' ? old.item : undefined) };
			if (i >= 0) list[i] = entry; else list.push(entry);
			components = { ...this.state.components, [key]: list };
		} else {
			// Gone from the item around it: nothing to put it into.
			const old = get(this.state.components, place.path);
			if (old === undefined) return;
			components = set(this.state.components, place.path, place.kind === 'components' ? item.components : stack(old)) as Obj;
		}
		this.state = { ...this.state, components };
		this.post({ type: 'state', state: this.state });
		this.sendLook();
		void this.commit();
		for (const c of this.children) if (c !== child) c.parentChanged();
	}
	/** The editor of the item around it changed: this one may have too. */
	private parentChanged() {
		const next = this.readPlace();
		if (equal(next as any, this.state as any)) return;
		this.state = next;
		this.post({ type: 'state', state: next });
		this.sendLook();
		for (const c of this.children) c.parentChanged();
	}
	/** Writes what this editor has: into the container it is in, or into the document. */
	private async commit() {
		if (this.parent) { this.parent.applyChild(this); return; }
		if (this.doc) {
			this.queued = { components: this.state.components, itemId: this.state.itemId };
			await this.flush();
		}
	}
	private openPlace(place: Place) {
		const open = [...this.children].find((c) => JSON.stringify(c.place) === JSON.stringify(place));
		if (open) { open.panel.reveal(undefined, false); return; }
		const p = new EditorPanel(this.wb, undefined, undefined, { viewColumn: this.panel.viewColumn ?? vscode.ViewColumn.Active, preserveFocus: false }, true, { parent: this, place });
		p.inWindow = this.inWindow;
	}

	/** How the items of a container look, for the slots of its window. */
	private async looksFor(id: number, list: { itemId?: string; components: Obj }[], gui?: string) {
		const version = this.state.version;
		let assets = EditorPanel.assets.get(version);
		if (!assets) { assets = GameAssets.open(version); EditorPanel.assets.set(version, assets); }
		try {
			const a = await assets;
			const textures: Record<string, NonNullable<Awaited<ReturnType<GameAssets['texture']>>>> = {};
			const looks = await Promise.all(list.map(async (x) => {
				if (!x.itemId) return null;
				const l = await look(a, { itemId: x.itemId, components: x.components, defaults: this.wb.engine(version).data.defaults(x.itemId) });
				for (const p of texturesOf(l)) { const t = await a.texture(p); if (t) textures[p] = t; }
				return l;
			}));
			if (gui && /^assets\/minecraft\/textures\/gui\/container\/[a-z_0-9]+\.png$/.test(gui)) { const t = await a.texture(gui); if (t) textures[gui] = t; }
			this.post({ type: 'looks', id, looks, textures });
		} catch (e) {
			console.error(e);
		}
	}

	private versionInfo(): ReturnType<Workbench['version']> & { lang: ReturnType<typeof language> } {
		if (this.parent && !this.versionOverride) return this.parent.versionInfo();
		const v = { ...this.wb.version(this.doc?.uri), lang: language() };
		return this.versionOverride ? { ...v, version: this.versionOverride, source: tr('component.selectedInTheEditor') } : v;
	}
	private read(t?: Target): ItemState {
		if (this.parent) return this.readPlace();
		const v = this.versionInfo();
		if (!this.doc) return { ...(this.state ?? { components: {}, itemId: 'minecraft:stick', count: 1 }), ...v, bound: false, predicate: false, format: 'command' };
		const name = vscode.workspace.asRelativePath(this.doc.uri);
		if (!t) return { ...this.state, ...v, broken: tr('component.theItemWasNotFound') };
		this.anchor = t.anchor;
		const err = t.errors[0] ?? (t.closed ? undefined : { message: tr('component.aBracketIsNotClosed') });
		this.panelTitle(t);
		return {
			...v, bound: true, inFile: true, components: t.components, itemId: t.itemId, count: t.count ?? 1, predicate: t.predicate, format: t.kind, label: t.itemId ? undefined : t.label,
			file: `${name}:${mcs.posAt(this.doc, t.start).line + 1}`, canChangeItem: !!t.itemRange, broken: err ? tr('component.theDocumentContainsASyntax', err.message) : this.goneUnsaved(t) ? tr('component.itemLostUnsaved') : undefined,
		};
	}
	/** Whether the item is gone in what the editor of the whole file, such as the predicate editor, has not saved yet. */
	private goneUnsaved(t: Target): boolean {
		const key = draftKey(this.doc!.uri);
		if (t.kind !== 'json' || !drafts.has(key)) return false;
		const tree = jsonc.parseTree(mcs.text(this.doc!), [], { allowTrailingComma: true });
		const node = tree && jsonc.findNodeAtOffset(tree, t.start);
		return !!node && drafts.gone(key, jsonc.getNodePath(node), jsonc.getNodeValue(node), (v) => isObj(v as Val));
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
	private anchorAt = 0;
	private anchorReal = 0; // where anchor is in the real file, which is another place in .mcs files only
	private get anchor(): number { return this.anchorAt; }
	private set anchor(at: number) {
		this.anchorAt = at;
		if (this.doc) this.anchorReal = mcs.toReal(this.doc, at);
	}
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
			const inside = free.filter((x) => mcs.toReal(this.doc!, x.anchor) >= a && mcs.toReal(this.doc!, x.anchor) < b && x.itemId === this.state.itemId);
			t = same.sort((x, y) => Math.abs(x.anchor - this.anchor) - Math.abs(y.anchor - this.anchor))[0] ?? (inside.length === 1 ? inside[0] : undefined);
			if (!t) return undefined;
			this.lost = false;
			this.replaced = undefined;
			this.anchor = t.anchor;
		} else t = free.find((x) => x.anchor === this.anchor) ?? targetAt(free, this.anchor + 1);
		// A JSON file with syntax errors inside of the item must not be rewritten
		if (t?.kind !== 'command' && t) {
			const e = errors.find((x) => x.start >= t.start && x.end <= t.end + 1);
			if (e) return { ...t, errors: [e] };
		}
		return t;
	}

	private documentChanged(e: vscode.TextDocumentChangeEvent) {
		if (e.document !== this.doc) return;
		this.postDirty();
		if (!e.contentChanges.length) return;
		// The changes count in the real file.
		const anchor = this.anchorReal;
		const moveTo = (real: number) => { const at = mcs.fromReal(e.document, real); if (at >= 0) this.anchor = at; this.anchorReal = real; };
		let delta = 0;
		let cover: vscode.TextDocumentContentChangeEvent | undefined;
		for (const c of e.contentChanges) {
			const removed = !this.applying && c.rangeOffset === anchor && c.rangeLength > 0 && !c.text;
			if (c.rangeOffset + c.rangeLength <= anchor) delta += c.text.length - c.rangeLength;
			else if (c.rangeOffset < anchor || removed) cover = c;
		}
		if (cover) {
			this.lost = true;
			const at = cover.rangeOffset + delta;
			moveTo(at);
			this.replaced = [at, at + cover.text.length];
		} else {
			moveTo(anchor + delta);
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
		if (!equal(next as any, cur as any)) { this.post({ type: 'state', state: next }); this.sendLook(); for (const c of this.children) c.parentChanged(); }
	}

	private postDirty() { this.post({ type: 'dirty', dirty: !!this.root().doc?.isDirty }); for (const c of this.children) c.postDirty(); }

	/** Saves the document of the active editor (Ctrl+S outside of the webview's own fields). */
	static saveActive() { ([...EditorPanel.panels].find((p) => p.panel.active) ?? EditorPanel.last)?.post({ type: 'save' }); }
	/** Most recently active: a moved editor is not always reported as active */
	private static last?: EditorPanel;

	private async save() {
		if (this.parent) { await this.root().save(); this.post({ type: 'saved', ok: !this.root().doc?.isDirty }); return; }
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
				this.post({ type: 'init', raw: this.wb.raw, workspace: this.wb.workspaceIds, state: this.state, texts: textsFor('component.'), namespacedIds: namespacedIds() });
				this.postDirty();
				this.sendLook();
				break;
			case 'save':
				await this.save();
				break;
			case 'change':
				this.state = { ...this.state, components: m.components, itemId: m.itemId, count: m.count };
				this.sendLook();
				await this.commit();
				for (const c of this.children) c.parentChanged();
				break;
			case 'looks':
				await this.looksFor(m.id, m.items, m.gui);
				break;
			case 'openSlot':
				this.openPlace({ slot: m.slot });
				break;
			case 'openPart':
				if (this.pathOf({ path: m.path, kind: m.kind })) this.openPlace({ path: m.path, kind: m.kind });
				break;
			case 'editTag': {
				const near = this.root().doc?.uri ?? vscode.workspace.workspaceFolders?.[0]?.uri, id = near && await vscode.commands.executeCommand<string | undefined>('mcsTexter.tags.editId', m.registry, m.id, near);
				if (id && id !== m.id) this.post({ type: 'tagNamed', path: m.path, id });
				break;
			}
			case 'editPredicate': {
				const doc = this.root().doc;
				if (!doc) break;
				// What was changed last is in the file before the predicate editor reads it.
				await this.commit();
				await EditorPanel.writing;
				const t = this.root().target(), inside = this.pathInRoot();
				if (!t?.range || !inside) { void vscode.window.showWarningMessage(tr('component.textNotFound')); break; }
				const path = [...inside, ...m.path];
				if (t.kind === 'json') {
					// Found by its place in the file.
					const tree = jsonc.parseTree(mcs.text(doc), [], { allowTrailingComma: true });
					const node = tree && jsonc.findNodeAtOffset(tree, t.range[0]);
					if (node) await vscode.commands.executeCommand('mcsTexter.predicates.editAt', doc.uri.toString(), [...jsonc.getNodePath(node), ...path], m.root);
				} else {
					const { line, item } = placeOf(this.wb, doc, t);
					await vscode.commands.executeCommand('mcsTexter.predicates.editAt', doc.uri.toString(), path, m.root, line, item);
				}
				break;
			}
			case 'editText': {
				const doc = this.root().doc;
				if (!doc) break;
				// What was changed last is in the file before TextER reads it.
				await this.commit();
				await EditorPanel.writing;
				const t = this.root().target(), inside = this.pathInRoot();
				if (!t || !inside) { void vscode.window.showWarningMessage(tr('component.textNotFound')); break; }
				await vscode.commands.executeCommand('mcsTexter.editTextComponentAt', doc.uri.toString(), t.start, t.end, [...inside, ...m.path]);
				break;
			}
			case 'version':
				this.versionOverride = m.version === 'auto' ? undefined : m.version;
				this.state = { ...this.state, ...this.versionInfo() };
				this.post({ type: 'state', state: this.state });
				this.sendLook();
				break;
			case 'copy':
				await vscode.env.clipboard.writeText(m.text);
				void vscode.window.setStatusBarMessage(tr('component.checkCopied'), 2000);
				break;
			case 'newFile':
				await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: m.text, language: m.lang }), vscode.ViewColumn.Beside);
				break;
			case 'insert': {
				const ed = vscode.window.visibleTextEditors.find((x) => this.wb.supports(x.document)) ?? vscode.window.activeTextEditor;
				if (!ed) { void vscode.window.showWarningMessage(tr('component.openAnEditorToInsert')); return; }
				await ed.edit((b) => ed.selections.forEach((s) => b.replace(s, mcs.escape(ed.document, s.start, m.text))));
				break;
			}
			case 'reveal':
				if (this.parent) { this.parent.panel.reveal(undefined, false); break; }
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
				for (const e of edits) we.replace(this.doc.uri, new vscode.Range(mcs.posAt(this.doc, e.start), mcs.posAt(this.doc, e.end)), mcs.escape(this.doc, mcs.posAt(this.doc, e.start), e.text));
				if (!(await vscode.workspace.applyEdit(we))) { void vscode.window.showErrorMessage(tr('component.theDocumentCouldNotBeChanged')); break; }
			}
		} finally {
			this.applying = false;
			finished();
		}
		this.refresh();
	}
}
