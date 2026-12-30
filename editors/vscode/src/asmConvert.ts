// Turns simple asm commands into MC# code. The file is shown before and after, and nothing changes until the user applies it: all of it, or
// what they check in VS Code's Refactor Preview.
import * as vscode from 'vscode';
import { request } from './language.ts';

interface Range { start: { line: number; character: number }; end: { line: number; character: number } }
interface Result { error: string | null; converted: number; edits: { range: Range; text: string; before: string }[]; left: { range: Range; command: string; hint: string | null }[] }

const korean = vscode.env.language.startsWith('ko');
const say = (en: string, ko: string) => (korean ? ko : en);
/** The converted text, for the right side of the comparison. */
const SCHEME = 'mcs-converted';
let preview = '';
const toRange = (r: Range) => new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);

export function activate(context: vscode.ExtensionContext) {
	const hints = vscode.languages.createDiagnosticCollection('mcs-asm');
	context.subscriptions.push(
		hints,
		vscode.workspace.registerTextDocumentContentProvider(SCHEME, { provideTextDocumentContent: () => preview }),
		vscode.commands.registerCommand('mcs.convertAsm', (uri?: vscode.Uri, at?: vscode.Position) => convert(hints, uri, at)),
		vscode.workspace.onDidCloseTextDocument((d) => hints.delete(d.uri)),
		vscode.languages.registerCodeActionsProvider({ language: 'mcs', scheme: 'file' }, {
			provideCodeActions(doc, range) {
				if (!nearAsm(doc, range.start)) return [];
				const action = new vscode.CodeAction(say('Convert this asm to MC#', '이 asm을 MC#으로 변환'), vscode.CodeActionKind.RefactorRewrite);
				action.command = { command: 'mcs.convertAsm', title: action.title, arguments: [doc.uri, range.start] };
				return [action];
			},
		}, { providedCodeActionKinds: [vscode.CodeActionKind.RefactorRewrite] }),
	);
}

/** Is the cursor on an asm line or in an asm block? Only a guess, for the light bulb: the compiler looks properly. */
function nearAsm(doc: vscode.TextDocument, at: vscode.Position): boolean {
	if (/\basm\b/.test(doc.lineAt(at.line).text)) return true;
	for (let n = at.line - 1; n >= Math.max(0, at.line - 200); n--) {
		const line = doc.lineAt(n).text;
		if (/\basm\s*\{/.test(line)) return true;
		if (/^\s*\}|;\s*$/.test(line)) return false;
	}
	return false;
}

async function convert(hints: vscode.DiagnosticCollection, uri?: vscode.Uri, at?: vscode.Position) {
	const doc = uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
	if (doc?.languageId !== 'mcs') return;
	const version = doc.version;
	const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: say('MC#: converting asm and comparing the commands…', 'MC#: asm을 변환하고 명령을 비교하는 중…') },
		() => request<Result>('mcs/convertAsm', { textDocument: { uri: doc.uri.toString() }, ...(at ? { position: { line: at.line, character: at.character } } : {}) }));
	if (!result) return void vscode.window.showWarningMessage(say('The MC# compiler could not be started, or it is too old to convert asm.', 'MC# 컴파일러를 시작하지 못했거나, 변환을 지원하지 않는 이전 버전입니다.'));
	if (result.error) return void vscode.window.showWarningMessage(say('Fix the errors of the project first: ', '프로젝트의 오류를 먼저 고치세요: ') + result.error);
	const changed = say('The file was changed in the meantime. Try again.', '그사이 파일이 바뀌었습니다. 다시 시도하세요.');
	if (doc.version !== version) return void vscode.window.showWarningMessage(changed);

	// what stays asm although there is an API that a person can use
	const advice = result.left.filter((l) => l.hint);
	const summary = say(`${result.converted} command(s) can be converted, ${result.left.length} stay asm.`, `명령 ${result.converted}개를 변환할 수 있고, ${result.left.length}개는 asm으로 남습니다.`);
	if (result.edits.length) {
		const answer = await ask(doc, result, summary);
		if (!answer) return;
		if (doc.version !== version) return void vscode.window.showWarningMessage(changed);
		const edit = new vscode.WorkspaceEdit();
		for (const e of result.edits) edit.replace(doc.uri, toRange(e.range), e.text, { needsConfirmation: answer === 'choose', label: 'asm → MC#' });
		if (!(await vscode.workspace.applyEdit(edit, { isRefactoring: true }))) return;
	}
	const done = result.edits.length ? say('The asm was converted.', 'asm을 변환했습니다.') : summary;
	if (!advice.length) return void vscode.window.showInformationMessage(done);
	const show = say('Show what else could be MC#', '직접 바꿀 수 있는 것 보기');
	if ((await vscode.window.showInformationMessage(`${done} ${say(`${advice.length} more command(s) have an API that you can use by hand.`, `직접 바꿀 수 있는 명령이 ${advice.length}개 더 있습니다.`)}`, show)) !== show) return;
	// the places have moved when something was converted: look again
	const now = result.edits.length ? await request<Result>('mcs/convertAsm', { textDocument: { uri: doc.uri.toString() } }) : result;
	hints.set(doc.uri, (now?.left ?? []).filter((l) => l.hint).map((l) => {
		const d = new vscode.Diagnostic(toRange(l.range), `${say('MC# has an API for this', 'MC# API가 있습니다')}: ${l.hint}`, vscode.DiagnosticSeverity.Information);
		d.source = 'MC# asm';
		return d;
	}));
	await vscode.commands.executeCommand('workbench.actions.view.problems');
}

/** Shows the file before and after, and asks what to apply. */
async function ask(doc: vscode.TextDocument, result: Result, summary: string): Promise<'all' | 'choose' | undefined> {
	const text = doc.getText();
	preview = [...result.edits].map((e) => ({ start: doc.offsetAt(toRange(e.range).start), end: doc.offsetAt(toRange(e.range).end), text: e.text }))
		.sort((a, b) => b.start - a.start).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), text);
	const name = doc.uri.path.split('/').pop();
	// a new address each time, as VS Code keeps what it read from one
	const after = vscode.Uri.from({ scheme: SCHEME, path: `/${name}`, query: String(Date.now()) });
	await vscode.commands.executeCommand('vscode.diff', doc.uri, after, `${name}: asm → MC#`, { preview: true });
	const all = say('Apply all', '모두 적용'), choose = say('Choose…', '골라서 적용…');
	const answer = await vscode.window.showInformationMessage(`${summary} ${say('Both sides make the same commands on every Minecraft version of the project.', '양쪽은 프로젝트의 모든 마인크래프트 버전에서 같은 명령을 만듭니다.')}${/World\.GameRule/.test(result.edits.map((e) => e.text).join()) ? say(' Except game rules: they get the name that each version has.', ' 단, 게임 규칙은 버전마다 맞는 이름으로 바뀝니다.') : ''}`, all, choose);
	for (const tab of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) if (tab.input instanceof vscode.TabInputTextDiff && tab.input.modified.toString() === after.toString()) await vscode.window.tabGroups.close(tab);
	return answer === all ? 'all' : answer === choose ? 'choose' : undefined;
}
