import * as vscode from 'vscode';

export type ProviderKind = 'float' | 'int';

export const PROVIDER_GLOB = '**/context_{float,int}_provider/**/*.json';

const KIND_RE = /(?:^|[\\/])context_(float|int)_provider[\\/](?:.*[\\/])?[^\\/]+\.json$/i;
const ID_RE = /[\\/]data[\\/]([^\\/]+)[\\/]context_(?:float|int)_provider[\\/](.+)\.json$/i;

/** Kind of provider a file path belongs to, based on its folder. */
export function detectKind(fsPath: string): ProviderKind | undefined {
  const m = KIND_RE.exec(fsPath);
  return m ? (m[1].toLowerCase() as ProviderKind) : undefined;
}

/** Resource location of a provider file: data/<ns>/context_float_provider/<path>.json → ns:path */
export function providerId(fsPath: string): string | undefined {
  const m = ID_RE.exec(fsPath);
  return m ? `${m[1]}:${m[2].replace(/\\/g, '/')}` : undefined;
}

export function isProviderDoc(doc: vscode.TextDocument | undefined): boolean {
  return !!doc && doc.uri.scheme === 'file' && !!detectKind(doc.uri.fsPath);
}

export const PROVIDER_SELECTOR: vscode.DocumentSelector = [
  { pattern: '**/context_float_provider/**/*.json' },
  { pattern: '**/context_int_provider/**/*.json' },
];
