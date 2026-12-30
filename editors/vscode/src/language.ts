// Completion, hovers, parameters, definitions, references and the outline: the client of `mcs lsp`.
import * as vscode from 'vscode';
import { LanguageClient, type LanguageClientOptions } from 'vscode-languageclient/node';
import * as compiler from '../extension.js';
import type { ApiEntry } from './apiSearch.ts';

let client: LanguageClient | undefined;
let starting: Promise<LanguageClient | undefined> | undefined;
let output: vscode.OutputChannel;

export function activate(context: vscode.ExtensionContext) {
	output = vscode.window.createOutputChannel('MC# Language Server');
	const isOurs = (d: vscode.TextDocument) => d.languageId === 'mcs' && d.uri.scheme === 'file';
	context.subscriptions.push(
		output,
		vscode.commands.registerCommand('mcs.restartServer', restart),
		vscode.workspace.onDidOpenTextDocument((d) => { if (isOurs(d)) void start(); }),
		vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('mcs.compiler') || e.affectsConfiguration('mcs.languageServer')) void restart(); }),
	);
	if (vscode.workspace.textDocuments.some(isOurs)) void start();
}

/** The running server. It is started when the first .mcs file or the API search is opened. */
function start(): Promise<LanguageClient | undefined> {
	return (starting ??= launch());
}

async function launch() {
	if (!vscode.workspace.getConfiguration('mcs').get('languageServer', true)) return undefined;
	const file = vscode.workspace.textDocuments.find((d) => d.languageId === 'mcs' && d.uri.scheme === 'file')?.uri.fsPath;
	const [command, ...args] = compiler.compilerCommand(file);
	const options: LanguageClientOptions = {
		documentSelector: [{ language: 'mcs', scheme: 'file' }],
		synchronize: { fileEvents: vscode.workspace.createFileSystemWatcher('**/{*.mcs,mcs.json}') },
		outputChannel: output,
		initializationFailedHandler: () => false,
	};
	const c = new LanguageClient('mcs', 'MC# Language Server', { command, args: [...args, 'lsp'], options: { env: compiler.compilerEnv() } }, options);
	try {
		await c.start();
		return (client = c);
	} catch (e) {
		output.appendLine(`Could not start "${[command, ...args, 'lsp'].join(' ')}": ${e instanceof Error ? e.message : e}\nCompletion and the API search need a compiler that knows \`mcs lsp\`.`);
		return undefined;
	}
}

async function restart() {
	await starting;
	await stop();
	if (vscode.workspace.textDocuments.some((d) => d.languageId === 'mcs')) await start();
}

async function stop() {
	const c = client;
	client = starting = undefined;
	try { await c?.dispose(); } catch { /* it had already stopped */ }
}

export const deactivate = stop;

/** Asks the server. undefined: there is none. */
export async function request<T>(method: string, params: object): Promise<T | undefined> {
	const c = await start();
	if (!c) { starting = undefined; return undefined; }     // the next try may find a compiler
	return c.sendRequest<T>(method, params);
}

export const api = () => request<ApiEntry[]>('mcs/api', {});
