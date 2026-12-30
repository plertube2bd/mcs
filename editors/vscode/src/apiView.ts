// The API search in the side bar.
import * as vscode from 'vscode';
import { useAt } from './apiSearch.ts';
import { api } from './language.ts';

const TEXT = {
	en: { search: 'Name, command or description', hint: 'For example: SetBlock, /playsound, timer', none: 'Nothing found.', loading: 'Loading…', failed: 'The MC# compiler could not be started, or it is too old for the API search.', retry: 'Try again', insert: 'Insert', copy: 'Copy', more: 'More results: type more to narrow them down.' },
	ko: { search: '이름, 명령어, 설명으로 찾기', hint: '예: SetBlock, /playsound, 타이머', none: '찾은 것이 없습니다.', loading: '불러오는 중…', failed: 'MC# 컴파일러를 시작하지 못했거나, API 검색을 지원하지 않는 이전 버전입니다.', retry: '다시 시도', insert: '코드에 넣기', copy: '복사', more: '결과가 더 있습니다. 검색어를 더 입력해 좁혀 보세요.' },
};

export function activate(context: vscode.ExtensionContext) {
	const korean = vscode.env.language.startsWith('ko');
	let view: vscode.WebviewView | undefined;
	const load = async () => {
		const entries = await api().catch(() => undefined);
		void view?.webview.postMessage(entries ? { type: 'api', entries } : { type: 'failed' });
	};
	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider('mcs.api', {
			resolveWebviewView(v) {
				view = v;
				const dist = vscode.Uri.joinPath(context.extensionUri, 'dist');
				v.webview.options = { enableScripts: true, localResourceRoots: [dist] };
				v.webview.onDidReceiveMessage(async (m) => {
					if (m.type === 'load') await load();
					else if (m.type === 'copy') await vscode.env.clipboard.writeText(m.text);
					else if (m.type === 'insert') await insert(m.text, m.library);
				});
				v.onDidDispose(() => { view = undefined; });
				const at = (f: string) => v.webview.asWebviewUri(vscode.Uri.joinPath(dist, f));
				const text = JSON.stringify({ ...TEXT[korean ? 'ko' : 'en'], korean }).replace(/"/g, '&quot;');
				v.webview.html = `<!DOCTYPE html><html lang="${korean ? 'ko' : 'en'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${v.webview.cspSource}; script-src ${v.webview.cspSource};">
<link rel="stylesheet" href="${at('api.css')}"></head><body data-text="${text}"><script src="${at('api.js')}"></script></body></html>`;
			},
		}, { webviewOptions: { retainContextWhenHidden: true } }),
		vscode.commands.registerCommand('mcs.searchApi', async () => {
			const word = selectedWord();
			await vscode.commands.executeCommand('mcs.api.focus');
			void view?.webview.postMessage({ type: 'search', query: word });
		}),
	);
}

/** The word at the cursor of a .mcs file, to start the search with. */
function selectedWord(): string {
	const editor = vscode.window.activeTextEditor;
	if (editor?.document.languageId !== 'mcs') return '';
	const range = editor.selection.isEmpty ? editor.document.getWordRangeAtPosition(editor.selection.active) : editor.selection;
	const text = range ? editor.document.getText(range) : '';
	return text.includes('\n') ? '' : text;
}

async function insert(text: string, library: string) {
	const editor = [vscode.window.activeTextEditor, ...vscode.window.visibleTextEditors].find((e) => e?.document.languageId === 'mcs');
	if (!editor) return;
	const at = useAt(editor.document.getText(), library);
	if (at >= 0) await editor.edit((b) => b.insert(editor.document.positionAt(at), `use ${library};\n`), { undoStopBefore: true, undoStopAfter: false });
	const start = editor.selection.start;
	if (text.startsWith('.') && start.character > 0 && editor.document.getText(new vscode.Range(start.translate(0, -1), start)) === '.') text = text.slice(1);      // "Player.All." is there already
	const snippet = new vscode.SnippetString().appendText(text);
	if (text.endsWith('(')) snippet.appendTabstop(0).appendText(')');
	await editor.insertSnippet(snippet, undefined, { undoStopBefore: at < 0, undoStopAfter: true });
	await vscode.window.showTextDocument(editor.document, editor.viewColumn);
}
