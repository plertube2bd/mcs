import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';

/** Page shell for a bundled webview: dist/<name>.js and dist/<name>.css. */
export function webviewHtml(webview: vscode.Webview, dist: vscode.Uri, name: string, strings: unknown, lang: string): string {
  const nonce = randomBytes(16).toString('hex');
  const url = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file));
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; style-src-attr 'unsafe-inline'; img-src data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${url(name + '.css')}">
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}">window.STRINGS = ${JSON.stringify(strings).replace(/</g, '\\u003c')};</script>
<script nonce="${nonce}" src="${url(name + '.js')}"></script>
</body>
</html>`;
}
