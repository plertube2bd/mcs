// The Test Explorer for [Test] methods, and the buttons that run a program in the simulator or put it into Minecraft.
import * as vscode from 'vscode';
import * as cp from 'node:child_process';
import * as path from 'node:path';
import * as compiler from '../extension.js';
import { request } from './language.ts';
import { readResult, resultLines, type TestResult } from './testResults.ts';

interface Target { target: string; tests: { name: string; uri: string; range: { start: { line: number; character: number }; end: { line: number; character: number } } }[] }

const korean = vscode.env.language.startsWith('ko');
const say = (en: string, ko: string) => (korean ? ko : en);

export function activate(context: vscode.ExtensionContext) {
	const controller = vscode.tests.createTestController('mcs', 'MC#');
	const refresh = () => discover(controller);
	let timer: NodeJS.Timeout | undefined;
	const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 700); };
	const watcher = vscode.workspace.createFileSystemWatcher('**/{*.mcs,mcs.json}');
	controller.refreshHandler = refresh;
	controller.resolveHandler = async (item) => { if (!item) await refresh(); };
	controller.createRunProfile('Run', vscode.TestRunProfileKind.Run, (r, token) => run(controller, r, token), true);
	context.subscriptions.push(
		controller, watcher,
		watcher.onDidChange(soon), watcher.onDidCreate(soon), watcher.onDidDelete(soon),
		vscode.workspace.onDidOpenTextDocument((d) => { if (d.languageId === 'mcs') soon(); }),
		vscode.workspace.onDidChangeTextDocument((e) => { if (e.document.languageId === 'mcs') soon(); }),
		{ dispose: () => clearTimeout(timer) },
		vscode.commands.registerCommand('mcs.run', (uri?: vscode.Uri) => simulate(uri)),
		vscode.commands.registerCommand('mcs.deploy', (uri?: vscode.Uri) => deploy(context, uri)),
	);
	if (vscode.workspace.textDocuments.some((d) => d.languageId === 'mcs')) soon();
}

async function discover(controller: vscode.TestController) {
	const files = await vscode.workspace.findFiles('**/*.mcs', '**/{node_modules,out,bin,obj}/**', 3000);
	const open = vscode.workspace.textDocuments.filter((d) => d.languageId === 'mcs' && d.uri.scheme === 'file').map((d) => d.uri);
	const targets = files.length + open.length ? await request<Target[]>('mcs/tests', { uris: [...files, ...open].map(String) }).catch(() => undefined) : [];
	if (!targets) return;
	controller.items.replace(targets.map(({ target, tests }) => {
		const uri = vscode.Uri.file(target);
		const group = controller.createTestItem(target, vscode.workspace.asRelativePath(uri), uri);
		group.children.replace(tests.map((t) => {
			const item = controller.createTestItem(`${target}\n${t.name}`, t.name, vscode.Uri.parse(t.uri));
			item.range = new vscode.Range(t.range.start.line, t.range.start.character, t.range.end.line, t.range.end.character);
			return item;
		}));
		return group;
	}));
}

async function run(controller: vscode.TestController, request: vscode.TestRunRequest, token: vscode.CancellationToken) {
	await saveAll();
	const groups = new Map<vscode.TestItem, Set<vscode.TestItem>>();
	const chosen: vscode.TestItem[] = [];
	controller.items.forEach((g) => { if (!request.include) chosen.push(g); });
	for (const item of request.include ?? chosen) {
		const group = item.parent ?? item, set = groups.get(group) ?? new Set();
		if (item.parent) set.add(item); else item.children.forEach((c) => { set.add(c); });
		groups.set(group, set);
	}
	const testRun = controller.createTestRun(request);
	try {
		for (const [group, items] of groups) {
			for (const x of request.exclude ?? []) if (x === group) items.clear(); else items.delete(x);
			if (token.isCancellationRequested) break;
			if (items.size) await runTarget(testRun, group, items, token);
		}
	} finally { testRun.end(); }
}

function runTarget(testRun: vscode.TestRun, group: vscode.TestItem, items: Set<vscode.TestItem>, token: vscode.CancellationToken): Promise<void> {
	const cwd = path.dirname(group.id);
	const left = new Map([...items].map((i) => [i.label, i]));
	for (const i of items) testRun.started(i);
	const args = ['test', path.basename(group.id), '--json'];
	if (items.size < group.children.size) args.push('--only', [...left.keys()].join(','));
	const print = (text: string, item?: vscode.TestItem) => testRun.appendOutput(text.replace(/\r?\n/g, '\r\n') + '\r\n', undefined, item);

	const finished = (r: TestResult) => {
		const item = left.get(r.test);
		if (!item) return;
		left.delete(r.test);
		for (const line of resultLines(r)) print(line, item);
		if (r.ok) return testRun.passed(item);
		testRun.failed(item, r.runs.flatMap((one) => one.problems.map((p) => {
			const text = p.text.replace(/^.*?\(\d+\): /, '') + (one.versions.length < r.layers ? ` (Minecraft ${one.versions.join(', ')})` : '');
			const message = p.want !== null && p.got !== null ? vscode.TestMessage.diff(text, p.want, p.got) : new vscode.TestMessage(text);
			const file = p.file ? vscode.Uri.file(path.resolve(cwd, p.file)) : item.uri;
			if (file) message.location = new vscode.Location(file, p.file ? new vscode.Position(p.line! - 1, 0) : item.range!);
			return message;
		})));
	};

	return new Promise((done) => {
		const [command, ...pre] = compiler.compilerCommand(group.id);
		const child = cp.spawn(command, [...pre, ...args], { cwd, env: compiler.compilerEnv(), detached: process.platform !== 'win32' });
		// the simulator is a process of its own below the compiler
		const stop = token.onCancellationRequested(() => {
			if (process.platform === 'win32') cp.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
			else try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* it has just ended */ }
		});
		let rest = '', errors = '';
		child.stdout.setEncoding('utf8').on('data', (text: string) => {
			const lines = (rest + text).split(/\r?\n/);
			rest = lines.pop()!;
			for (const line of lines) { const r = readResult(line); if (r) finished(r); else if (line) errors += line + '\n'; }
		});
		child.stderr.setEncoding('utf8').on('data', (text: string) => { errors += text; });
		const end = (problem: string) => {
			stop.dispose();
			if (errors.trim()) print(errors.trim());
			if (token.isCancellationRequested) for (const i of left.values()) testRun.skipped(i);
			else for (const i of left.values()) testRun.errored(i, new vscode.TestMessage(errors.trim() || problem));
			done();
		};
		child.on('error', (e) => { errors += e.message; });
		child.on('close', (code) => end(say(`The compiler ended with code ${code} and said nothing about this test.`, `컴파일러가 이 테스트의 결과 없이 끝났습니다 (코드 ${code}).`)));
	});
}

const saveAll = async () => { for (const d of vscode.workspace.textDocuments) if (d.isDirty && (d.languageId === 'mcs' || d.uri.path.endsWith('/mcs.json'))) await d.save(); };

/** What the compiler is given for a file: the mcs.json above it, or the file itself. */
function targetOf(uri?: vscode.Uri): string | undefined {
	const doc = uri ? undefined : vscode.window.activeTextEditor?.document;
	const file = uri?.fsPath ?? (doc?.languageId === 'mcs' || doc?.uri.path.endsWith('/mcs.json') ? doc.uri.fsPath : undefined);
	if (!file) {
		void vscode.window.showInformationMessage(say('Open a .mcs file first.', '먼저 .mcs 파일을 여세요.'));
		return undefined;
	}
	return path.basename(file) === 'mcs.json' ? file : compiler.projectFile({ uri: vscode.Uri.file(file) }) ?? file;
}

async function start(name: string, target: string, args: string[]) {
	await saveAll();
	const [command, ...pre] = compiler.compilerCommand(target);
	const env = Object.fromEntries(Object.entries(compiler.compilerEnv()).filter((e): e is [string, string] => e[1] !== undefined));
	const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(target)) ?? vscode.TaskScope.Workspace;
	const task = new vscode.Task({ type: 'process' }, folder, name, 'MC#', new vscode.ProcessExecution(command, [...pre, ...args], { cwd: path.dirname(target), env }), '$mcs');
	task.presentationOptions = { clear: true, reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated };
	await vscode.tasks.executeTask(task);
}

async function simulate(uri?: vscode.Uri) {
	const target = targetOf(uri);
	if (target) await start(say('simulator', '시뮬레이터'), target, ['run', path.basename(target)]);
}

async function deploy(context: vscode.ExtensionContext, uri?: vscode.Uri) {
	const target = targetOf(uri);
	if (!target) return;
	const isProject = path.basename(target) === 'mcs.json';
	const args = isProject ? ['build', 'mcs.json'] : [path.basename(target)];
	const text = isProject ? Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.file(target))).toString('utf8') : '';
	if (!/^\s*"deploy"\s*:|[{,]\s*"deploy"\s*:/mi.test(text)) {
		const key = `mcs.deploy:${target}`;
		const instance = await vscode.window.showInputBox({
			title: say('Put the pack into Minecraft', '마인크래프트에 넣기'),
			prompt: say('Prism Launcher instance (name) or game folder. The datapack goes into the most recently played world; "deploy" and "world" in mcs.json set both.', 'Prism Launcher 인스턴스 이름이나 게임 폴더를 적으세요. 데이터팩은 가장 최근에 플레이한 월드에 들어갑니다. mcs.json의 "deploy"와 "world"로 정해 둘 수 있습니다.'),
			value: context.workspaceState.get<string>(key, ''),
			ignoreFocusOut: true,
		});
		if (!instance?.trim()) return;
		await context.workspaceState.update(key, instance.trim());
		args.push('--deploy', instance.trim());
	}
	await start(say('deploy', '배포'), target, args);
}
