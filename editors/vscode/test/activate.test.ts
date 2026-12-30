// The built extension loads and activates against a stand-in for the `vscode` module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

test('dist/extension.js activates and registers every contributed command', () => {
	const require = createRequire(path.resolve('package.json'));
	const Module = require('node:module');
	const commands = new Set<string>();
	const stub: any = new Proxy(function () {}, {
		get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === Symbol.iterator ? function* () {} : stub),
		apply: () => stub,
		construct: () => stub,
	});
	const register = (id: string) => { assert.ok(!commands.has(id), `registered twice: ${id}`); commands.add(id); return stub; };
	class Emitter { event = () => stub; fire() {} dispose() {} }
	const vscode = new Proxy({
		EventEmitter: Emitter,
		Uri: { joinPath: (u: any, ...p: string[]) => { const f = path.join(u.fsPath, ...p); return { fsPath: f, path: f, scheme: 'file' }; }, from: (x: unknown) => x, file: (f: string) => ({ fsPath: f, path: f, scheme: 'file' }), parse: () => stub },
		commands: { registerCommand: register, registerTextEditorCommand: register, executeCommand: () => Promise.resolve() },
		workspace: new Proxy({ textDocuments: [], workspaceFolders: undefined, getConfiguration: () => ({ get: (_: string, d: unknown) => d, inspect: () => undefined }) }, { get: (t: any, k) => (k in t ? t[k] : stub) }),
		env: { language: 'en' },
		// listed by name: the bundle copies the module's own properties
		window: stub, languages: stub, extensions: stub, tests: stub, tasks: stub, TestRunProfileKind: stub, TestMessage: stub, Task: stub, TaskScope: stub, TaskRevealKind: stub, TaskPanelKind: stub, ProcessExecution: stub, Location: stub, SnippetString: stub,
		Disposable: stub, FileType: stub, FoldingRange: stub, DecorationRangeBehavior: stub, CodeActionKind: stub, CompletionItemKind: stub, CompletionItem: stub, Range: stub, Position: stub, Selection: stub, ViewColumn: stub, ThemeColor: stub, ThemeIcon: stub,
		MarkdownString: stub, Hover: stub, CodeLens: stub, Diagnostic: stub, DiagnosticSeverity: stub, StatusBarAlignment: stub, ConfigurationTarget: stub, TreeItem: stub,
		TreeItemCollapsibleState: stub, TabInputText: stub, TabInputWebview: stub, TabInputTextDiff: stub, WorkspaceEdit: stub, EndOfLine: stub, CodeAction: stub, RelativePattern: stub, ProgressLocation: stub, QuickPickItemKind: stub, CodeActionTriggerKind: stub, TreeDataProvider: stub,
	}, { get: (t: any, k) => (k in t ? t[k] : stub) });
	const load = Module._load;
	Module._load = function (request: string, ...rest: unknown[]) { return request === 'vscode' ? vscode : load.call(this, request, ...rest); };
	const errors: unknown[] = [];
	const log = console.error;
	console.error = (...a: unknown[]) => errors.push(a);
	try {
		const root = path.resolve('.');
		const uri = { fsPath: root, path: root, scheme: 'file' };
		require(path.resolve('dist/extension.js')).activate({ subscriptions: [], extensionUri: uri, globalStorageUri: uri, storageUri: uri, extension: { packageJSON: {} }, extensionMode: 1, extensionPath: root, asAbsolutePath: (p: string) => path.join(root, p), globalState: { get: (_: string, d: unknown) => d, update() {} }, workspaceState: { get: (_: string, d: unknown) => d, update() {} } });
	} finally {
		Module._load = load;
		console.error = log;
	}
	assert.deepEqual(errors, []);
	for (const c of require(path.resolve('package.json')).contributes.commands) assert.ok(commands.has(c.command), `not registered: ${c.command}`);
});
