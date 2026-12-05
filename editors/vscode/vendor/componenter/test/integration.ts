// Runs inside of a real VS Code (see scripts/test-vscode.mjs).
import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { EditorPanel } from '../src/ext/panel.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => T | undefined | false | Promise<T | undefined | false>, what: string): Promise<T> {
	for (const t0 = Date.now(); Date.now() - t0 < 10000; ) {
		const v = await f();
		if (v) return v;
		await wait(100);
	}
	throw new Error(`timeout: ${what}`);
}

/** "title|bounds|colors|maximized" of the windows of this VS Code instance (Windows only). */
function windows(): string[] {
	const script = `
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @"
using System; using System.Drawing; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W { delegate bool P(IntPtr h, IntPtr l);
[DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
[StructLayout(LayoutKind.Sequential)] public struct R { public int l,t,r,b; }
[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
[DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
[DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
static int Colors(IntPtr h, R w) { using (var b = new Bitmap(w.r-w.l, w.b-w.t)) using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); var c = new HashSet<int>(); for (int y = 0; y < b.Height; y += 2) for (int x = 0; x < b.Width; x += 3) c.Add(b.GetPixel(x, y).ToArgb()); return c.Count; } }
public static List<string> All(uint want) { var r = new List<string>(); EnumWindows((h,l)=>{ uint p; GetWindowThreadProcessId(h, out p); if (p==want && IsWindowVisible(h)) { var s=new StringBuilder(500); GetWindowText(h,s,500); if (s.Length>0) { R w; GetWindowRect(h, out w); r.Add(s+"|"+w.l+","+w.t+","+w.r+","+w.b+"|"+Colors(h, w)+"|"+IsZoomed(h)); }; } return true; }, IntPtr.Zero); return r; } }
"@
[W]::All(${process.env.VSCODE_PID})`;
	const enc = Buffer.from(script, 'utf16le').toString('base64');
	return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((l) => l.trim()).filter(Boolean);
}
const uiWindows = () => windows().filter((l) => l.includes('apple - a.mcfunction:2')).map((l) => l.split('|').pop());

export async function run(): Promise<void> {
	const log: string[] = [];
	try {
		const ext = vscode.extensions.getExtension('ddavid050a.item-componenter')!;
		const api = await ext.activate();
		const root = vscode.workspace.workspaceFolders![0].uri;
		const fn = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'data/test/function/a.mcfunction'));
		let ed = await vscode.window.showTextDocument(fn);
		assert.strictEqual(fn.languageId, 'mcfunction');

		// version from pack.mcmeta
		assert.deepStrictEqual(api.workbench.version(fn.uri).version, '1.21.11');
		log.push('version');

		// diagnostics
		const diags = await until(() => { const d = vscode.languages.getDiagnostics(fn.uri).filter((x) => x.source?.startsWith('Item ComponentER')); return d.length ? d : undefined; }, 'diagnostics');
		assert.deepStrictEqual(diags.map((d) => [d.code, fn.getText(d.range)]), [['missing', 'food'], ['requires', 'food']]);
		log.push('diagnostics');

		// completion
		const pos = fn.positionAt(fn.getText().indexOf('nutrition'));
		const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', fn.uri, pos);
		const labels = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
		assert.ok(labels.includes('saturation'), labels.slice(0, 10).join());
		log.push('completion');

		// hover
		const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', fn.uri, pos);
		assert.ok(hovers.some((h) => h.contents.some((c) => (c as vscode.MarkdownString).value.includes('required'))));
		log.push('hover');

		// code lens
		const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', fn.uri);
		assert.ok(lenses.some((l) => l.command?.command === 'itemComponenter.edit'));
		log.push('codelens');

		// quick fix
		const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', fn.uri, diags[0].range);
		const all = actions.find((a) => a.title.includes('Fix all problems'))!;
		assert.ok(all, actions.map((a) => a.title).join());
		await vscode.workspace.applyEdit(all.edit!);
		assert.strictEqual(fn.lineAt(0).text, 'give @s minecraft:stick[food={nutrition:1,saturation:0},minecraft:consumable={consume_seconds:1.6,animation:"eat"}] 3');
		log.push('quickfix');

		// editor panel bound to the document, driven through its message handler
		const line2 = fn.offsetAt(new vscode.Position(1, 0));
		const anchor = line2 + fn.lineAt(1).text.indexOf('apple');
		await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, anchor);
		await until(() => vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => t.label === 'apple - a.mcfunction:2')), 'panel');
		log.push('panel opens');

		// default: a new, maximized window; the placeholder is gone and the main window keeps its editors
		const uiGroup = () => vscode.window.tabGroups.all.find((g) => g.tabs.some((t) => t.label === 'apple - a.mcfunction:2'))!;
		await until(() => uiGroup().tabs.length === 1, 'placeholder closed');
		assert.strictEqual(vscode.window.tabGroups.all.length, 2);
		const layout = () => JSON.stringify([vscode.window.visibleTextEditors.map((e) => [e.document.uri.path, e.viewColumn]), vscode.window.tabGroups.all.map((g) => [g.viewColumn, g.isActive, g.tabs.map((t) => [t.label, t.isActive])])]);
		await until(() => vscode.window.visibleTextEditors.some((e) => e.document === fn), 'document stays visible').catch((e) => { throw new Error(`${e.message} ${layout()}`); });
		const win = process.platform === 'win32';
		if (win) await until(() => uiWindows().join() === 'True', 'maximized').catch((e) => { throw new Error(`${e.message} ${JSON.stringify(windows())} pid ${process.env.VSCODE_PID} ${layout()}`); });
		if (win) {
			await until(() => api.maximizer.lastDelay !== undefined, 'helper');
			log.push(`maximized ${api.maximizer.lastDelay} ms after arming`);
		}
		log.push('maximized new window');
		// an unpainted window only has a handful of colors
		const colors = () => Number(windows().find((l) => l.includes('apple - a.mcfunction:2'))?.split('|')[2] ?? 0);
		if (win) await until(() => colors() > 100, 'window is painted').catch((e) => { throw new Error(`${e.message} ${windows()}`); });
		log.push('window is painted');

		// a second command reuses the panel, a new item becomes a tab of the same window
		await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, anchor);
		await vscode.commands.executeCommand('itemComponenter.new');
		await until(() => uiGroup().tabs.length === 2, 'tab in the same window');
		assert.strictEqual(vscode.window.tabGroups.all.length, 2);
		await vscode.window.tabGroups.close([...uiGroup().tabs]);
		await until(() => vscode.window.tabGroups.all.length === 1, 'window closes with its last editor');
		log.push('window reuse');

		// several items of one file: a tab each
		const tabLabels = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).map((x) => x.label).filter((x) => x.includes(' - a.mcfunction')).sort();
		await vscode.window.showTextDocument(fn, vscode.ViewColumn.One);
		const anchors = () => api.workbench.locate(fn).targets.map((x: any) => x.anchor) as number[];
		for (const a of [...anchors(), ...anchors()]) await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, a);
		await until(() => tabLabels().join() === 'apple - a.mcfunction:2,stick - a.mcfunction:1', 'two tabs').catch((e) => { throw new Error(`${e.message} ${layout()}`); });
		assert.strictEqual(vscode.window.tabGroups.all.length, 2);
		assert.strictEqual(uiGroup().tabs.length, 2);
		log.push('a tab per item');
		// the + button offers the items of the open files
		const pickOpen = vscode.commands.executeCommand('itemComponenter.open');
		await wait(800);
		await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem'); // first entry: new item
		await pickOpen;
		await until(() => uiGroup().tabs.length === 3, 'new item through +');
		assert.strictEqual(vscode.window.tabGroups.all.length, 2);
		log.push('+ button');
		await vscode.window.tabGroups.close([...uiGroup().tabs]);
		await until(() => vscode.window.tabGroups.all.length === 1, 'all tabs closed');
		await wait(300);

		const cfg = vscode.workspace.getConfiguration('itemComponenter');
		await cfg.update('maximizeNewWindow', false, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, anchor);
		if (win) await until(() => uiWindows().join() === 'False', 'not maximized').catch((e) => { throw new Error(`${e.message} ${JSON.stringify(windows())} ${layout()}`); });
		await vscode.window.tabGroups.close([...uiGroup().tabs]);
		await until(() => vscode.window.tabGroups.all.length === 1, 'closed');
		log.push('not maximized');

		assert.ok(vscode.env.language.startsWith('en') && !/[\uAC00-\uD7A3]/.test((await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', fn.uri)).map((l) => l.command?.title).join()));
		log.push('language');

		await cfg.update('maximizeNewWindow', true, vscode.ConfigurationTarget.Global);
		if (win) {
			await api.maximizer.start();
			for (let i = 0; i < 4; i++) {
				api.maximizer.lastDelay = undefined;
				const t0 = Date.now();
				await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, anchor);
				const opened = Date.now() - t0;
				await until(() => api.maximizer.lastDelay !== undefined, 'helper again');
				await wait(1500);
				log.push(`round ${i}: command ${opened} ms, maximized after ${api.maximizer.lastDelay} ms, ${windows().filter((l) => l.includes('apple - a.mcfunction:2'))}`);
				assert.deepStrictEqual(uiWindows(), ['True']);
				assert.ok(colors() > 100, 'painted');
				await vscode.window.tabGroups.close([...uiGroup().tabs]);
				await until(() => vscode.window.tabGroups.all.length === 1, 'closed again');
				await wait(500);
			}
		}

		await cfg.update('openLocation', 'beside', vscode.ConfigurationTarget.Global);
		await vscode.window.showTextDocument(fn);
		await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, anchor);
		await until(uiGroup, 'beside');
		assert.strictEqual(uiGroup().viewColumn, vscode.ViewColumn.Two);
		if (win) assert.strictEqual(windows().length, 1, JSON.stringify(windows()));
		log.push('beside');
		ed = await vscode.window.showTextDocument(fn, vscode.ViewColumn.One);

		const target = api.workbench.locate(fn).targets.find((t: any) => t.anchor === anchor);
		const panel = new (EditorPanel as any)(api.workbench, fn, target);
		const posted: any[] = [];
		panel.ready = true;
		panel.post = (m: any) => posted.push(m);
		// the script in the webview starts (CSP, resource roots) and asks for its data
		await until(() => posted.find((p) => p.type === 'init'), 'webview script');
		const change = (components: any, itemId: string) => panel.receive({ type: 'change', components, itemId, count: 1 });
		await change({ 'minecraft:rarity': 'epic' }, 'apple');
		assert.strictEqual(fn.lineAt(1).text, 'give @s apple[minecraft:rarity="epic"]');
		// item and components at once
		await change({ 'minecraft:rarity': 'rare' }, 'minecraft:bread');
		assert.strictEqual(fn.lineAt(1).text, 'give @s minecraft:bread[minecraft:rarity="rare"]');
		// rapid changes: the last one wins
		await Promise.all([1, 2, 3].map((n) => change({ 'minecraft:max_stack_size': n }, 'minecraft:bread')));
		await until(() => fn.lineAt(1).text === 'give @s minecraft:bread[minecraft:max_stack_size=3]', `rapid: ${fn.lineAt(1).text}`);
		assert.deepStrictEqual(posted.filter((p) => p.type === 'state'), [], 'own edits are not echoed');
		await change({}, 'minecraft:bread');
		assert.strictEqual(fn.lineAt(1).text, 'give @s minecraft:bread');
		log.push('panel -> document');

		// Ctrl+S: changes that are still being written are saved as well
		const disk = () => fs.readFileSync(fn.uri.fsPath, 'utf8').split(/\r?\n/)[1];
		assert.ok(fn.isDirty);
		void change({ 'minecraft:rarity': 'rare' }, 'minecraft:bread');
		await panel.receive({ type: 'save' });
		assert.strictEqual(disk(), 'give @s minecraft:bread[minecraft:rarity="rare"]');
		assert.ok(!fn.isDirty);
		assert.ok(posted.some((p) => p.type === 'saved' && p.ok));
		assert.deepStrictEqual(posted.filter((p) => p.type === 'dirty').pop(), { type: 'dirty', dirty: false });
		await panel.receive({ type: 'save' });
		await change({}, 'minecraft:bread');
		assert.ok(fn.isDirty);
		// the keybinding reaches the active editor, which answers through its webview
		await cfg.update('openLocation', 'newWindow', vscode.ConfigurationTarget.Global);
		await vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((x) => x.label === 'apple - a.mcfunction:2'));
		await vscode.window.showTextDocument(fn, vscode.ViewColumn.One);
		await vscode.commands.executeCommand('itemComponenter.edit', fn.uri, anchor);
		await wait(2500);
		await vscode.commands.executeCommand('itemComponenter.save');
		await until(() => !fn.isDirty, 'saved from the window').catch((e) => { throw new Error(`${e.message} ${layout()}`); });
		assert.strictEqual(disk(), 'give @s minecraft:bread');
		ed = await vscode.window.showTextDocument(fn, vscode.ViewColumn.One);
		log.push('save');

		{
			const two = await vscode.workspace.openTextDocument({ language: 'mcfunction', content: 'give @s stick\ngive @s apple\ngive @s stone\n' });
			const te = await vscode.window.showTextDocument(two, vscode.ViewColumn.One);
			const mk = (i: number) => {
				const p = new (EditorPanel as any)(api.workbench, two, api.workbench.locate(two).targets[i]);
				p.ready = true;
				p.msgs = [];
				p.post = (m: any) => p.msgs.push(m);
				return p;
			};
			const [p1, p2] = [mk(0), mk(1)];
			const send = (p: any, components: any, itemId: string) => p.receive({ type: 'change', components, itemId, count: 1 });
			await send(p1, { rarity: 'epic' }, 'stick');
			await send(p2, { rarity: 'rare' }, 'apple');
			await Promise.all([send(p1, { rarity: 'common' }, 'stick'), send(p2, { max_stack_size: 5 }, 'apple')]);
			await until(() => two.getText() === 'give @s stick[rarity="common"]\ngive @s apple[max_stack_size=5]\ngive @s stone\n', `both edits: ${two.getText()}`);
			assert.deepStrictEqual([p1.panel.title.split(' - ')[0], p2.panel.title.split(' - ')[0]], ['stick', 'apple']);
			// deleting the line of the second must not make it take over the third
			const line = (n: number) => new vscode.Range(n, 0, n + 1, 0);
			await te.edit((b) => b.delete(line(1)));
			await until(() => p2.msgs.some((m: any) => m.state?.broken), 'deleted item');
			await send(p2, { rarity: 'epic' }, 'apple');
			assert.strictEqual(two.getText(), 'give @s stick[rarity="common"]\ngive @s stone\n');
			await send(p1, { rarity: 'rare' }, 'stick');
			assert.strictEqual(two.lineAt(0).text, 'give @s stick[rarity="rare"]');
			// it is found again when it comes back
			p2.state = { ...p2.state, components: { max_stack_size: 5 } };
			await te.edit((b) => b.insert(new vscode.Position(0, 0), 'give @s apple[max_stack_size=5]\n'));
			await send(p2, { max_stack_size: 6 }, 'apple');
			await send(p1, { rarity: 'epic' }, 'stick');
			assert.strictEqual(two.getText(), 'give @s apple[max_stack_size=6]\ngive @s stick[rarity="epic"]\ngive @s stone\n');
			// rewriting the line keeps the same item
			await te.edit((b) => b.replace(line(1), 'give @a stick[rarity="rare"] 2\n'));
			await send(p1, { rarity: 'common' }, 'stick');
			assert.strictEqual(two.lineAt(1).text, 'give @a stick[rarity="common"] 2');
			p1.panel.dispose();
			p2.panel.dispose();
			ed = await vscode.window.showTextDocument(fn, vscode.ViewColumn.One);
		}
		log.push('several editors of a document');

		{
			// several items on one line
			const one = await vscode.workspace.openTextDocument({ language: 'mcfunction', content: 'summon zombie ~ ~ ~ {equipment:{mainhand:{id:"minecraft:stick",components:{"minecraft:damage":1}},offhand:{id:"minecraft:stick",count:1},head:{id:"minecraft:iron_helmet",components:{"minecraft:rarity":"epic"}}}}\ngive @s apple\n' });
			let oe = await vscode.window.showTextDocument(one, vscode.ViewColumn.One);
			const lens = (await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', one.uri)).map((l) => l.command!.title).sort();
			// the first line has three items, the second one: only the first are named
			assert.deepStrictEqual(lens, ['$(add) Add components', 'iron_helmet: $(symbol-property) Edit 1 components', 'stick: $(add) Add components', 'stick: $(symbol-property) Edit 1 components · 1 problems']);
			// the cursor outside of the items asks which one; on an item it opens that one
			oe.selection = new vscode.Selection(0, 2, 0, 2);
			const asked = vscode.commands.executeCommand('itemComponenter.edit');
			await wait(800);
			await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
			await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
			await asked;
			const titles = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).map((x) => x.label).filter((x) => x.includes('Untitled'));
			await until(() => titles().length === 1, 'picked item').catch((e) => { throw new Error(`${e.message} ${layout()}`); });
			assert.match(titles()[0], /^stick - Untitled-\d+:1:\d+$/);
			oe = await vscode.window.showTextDocument(one, vscode.ViewColumn.One);
			oe.selection = new vscode.Selection(0, one.lineAt(0).text.indexOf('iron_helmet'), 0, one.lineAt(0).text.indexOf('iron_helmet'));
			await vscode.commands.executeCommand('itemComponenter.edit');
			await until(() => titles().some((x) => x.startsWith('iron_helmet - Untitled') && /:1$/.test(x)), 'item at the cursor');
			oe = await vscode.window.showTextDocument(one, vscode.ViewColumn.One);
			oe.selection = new vscode.Selection(1, 2, 1, 2);
			await vscode.commands.executeCommand('itemComponenter.edit');
			await until(() => titles().some((x) => x.startsWith('apple - Untitled') && /:2$/.test(x)), 'only item of the line');
			await vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((x) => x.label.includes('Untitled-') && x.label.includes(' - ')));
			ed = await vscode.window.showTextDocument(fn, vscode.ViewColumn.One);
		}
		log.push('several items on a line');

		// typing above moves the anchor, typing inside updates the panel
		await ed.edit((b) => b.insert(new vscode.Position(0, 0), '# comment\n'));
		await change({ 'minecraft:rarity': 'epic' }, 'minecraft:bread');
		assert.strictEqual(fn.lineAt(2).text, 'give @s minecraft:bread[minecraft:rarity="epic"]');
		posted.length = 0;
		const at = fn.positionAt(fn.getText().indexOf('"epic"'));
		await ed.edit((b) => b.replace(new vscode.Range(at, at.translate(0, 6)), 'rare'));
		await until(() => posted.find((p) => p.state?.components['minecraft:rarity'] === 'rare'), 'document -> panel');
		posted.length = 0;
		const end = fn.lineAt(2).range.end;
		await ed.edit((b) => b.delete(new vscode.Range(end.translate(0, -1), end)));
		await until(() => posted.find((p) => p.state?.broken), 'broken');
		const before = fn.getText();
		await change({ 'minecraft:rarity': 'common' }, 'minecraft:bread');
		assert.strictEqual(fn.getText(), before, 'a broken item is never rewritten');
		await ed.edit((b) => b.insert(fn.lineAt(2).range.end, ']'));
		await until(() => posted.find((p) => p.state && !p.state.broken), 'recovers');
		log.push('document -> panel');

		// JSON
		const js = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'data/test/recipe/r.json'));
		await vscode.window.showTextDocument(js);
		const jt = api.workbench.locate(js).targets[0];
		const jp = new (EditorPanel as any)(api.workbench, js, jt);
		jp.ready = true;
		await jp.receive({ type: 'change', components: { 'minecraft:max_damage': 5 }, itemId: 'minecraft:apple', count: 1 });
		const o = JSON.parse(js.getText());
		assert.deepStrictEqual(o.result, { id: 'minecraft:apple', components: { 'minecraft:max_damage': 5 } });
		const jd = await until(() => { const d = vscode.languages.getDiagnostics(js.uri).filter((x) => x.source?.startsWith('Item ComponentER')); return d.length >= 2 ? d : undefined; }, 'json diagnostics');
		assert.deepStrictEqual(jd.map((d) => d.code).sort(), ['conflict', 'requires']);
		const jl = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', js.uri, js.positionAt(js.getText().indexOf('"minecraft:max_damage"')));
		assert.ok(jl.items.some((i) => (typeof i.label === 'object' ? i.label.label : i.label) === 'food'), 'json completion');
		// the setting applies to functions and JSON alike
		const complete = async (d: vscode.TextDocument, at: string, want: string) => (await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', d.uri, d.positionAt(d.getText().indexOf(at)))).items
			.some((i) => (typeof i.label === 'object' ? i.label.label : i.label) === want && !!i.documentation);
		const both = async () => [await complete(fn, 'nutrition', 'saturation') || await complete(fn, 'food', 'rarity'), await complete(js, '"minecraft:max_damage"', 'food')];
		assert.deepStrictEqual(await both(), [true, true]);
		await cfg.update('completion.enable', false, vscode.ConfigurationTarget.Global);
		assert.deepStrictEqual(await both(), [false, false]);
		await cfg.update('completion.enable', undefined, vscode.ConfigurationTarget.Global);
		assert.deepStrictEqual(await both(), [true, true]);
		log.push('json');

		// ids of the workspace are suggested, unknown vanilla ids are not errors when defined here
		await until(() => api.workbench.workspaceIds.enchantment?.includes('test:zap'), 'workspace ids');
		log.push('workspace ids');

		await vscode.commands.executeCommand('itemComponenter.new');
		await until(() => vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => t.label === 'Item Components')), 'new item');
		log.push('new item');
		log.push('OK');
	} catch (e: any) {
		log.push(`FAIL ${e?.stack ?? e}`);
		throw e;
	} finally {
		fs.writeFileSync(process.env.ITEM_COMPONENTER_LOG!, log.join('\n'));
	}
}
