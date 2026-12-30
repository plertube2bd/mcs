/** A condition inside of another file, edited by the predicate editor: where it is, as an address the page can keep. */
import * as vscode from 'vscode';
import { partName, type JsonPath } from '../computer/part.ts';

export const CONDITION_SCHEME = 'mcs-texter-condition';
/**
 * What may stand there: a predicate, also the ID of one, (before 26.3) only a list of conditions, what an item has to be, or what its components have to be;
 * for the item modifier editor a modifier (also the ID of one), or a list of functions; for the dialog editor a dialog; for the loot table editor a table; for the density function editor a function; for the noise editor a noise; for the predicate editor of WorldER a condition for blocks, or a rule of what is replaced; for the feature editor a feature, or one with its placement; for Biome SourcER a source of biomes.
 */
export type ConditionRoot = 'predicate' | 'ref' | 'list' | 'item' | 'components' | 'modifier' | 'functions' | 'dialog' | 'loot' | 'density' | 'noise' | 'block' | 'rule' | 'feature' | 'placed' | 'biomeSource';
const ROOTS: ConditionRoot[] = ['predicate', 'ref', 'list', 'item', 'components', 'modifier', 'functions', 'dialog', 'loot', 'density', 'noise', 'block', 'rule', 'feature', 'placed', 'biomeSource'];
/** `line`: that of the compute command it is in, when the file is a function; `path` is then one of its provider, or with `item` (which one of the line) of the components of an item. */
export interface ConditionPlace { file: vscode.Uri; path: JsonPath; root: ConditionRoot; line?: number; lineText?: string; item?: number }

export function conditionUri({ file, path, root, line, lineText, item }: ConditionPlace): vscode.Uri {
  return vscode.Uri.from({
    scheme: CONDITION_SCHEME,
    path: `/${file.path.split('/').pop() ?? 'file.json'} ${partName(path)}.condition`,
    query: Buffer.from(JSON.stringify({ u: file.toString(), p: path, r: root, l: line, t: lineText, i: item }), 'utf8').toString('base64url'),
  });
}
export function conditionPlace(uri: vscode.Uri): ConditionPlace | undefined {
  if (uri.scheme !== CONDITION_SCHEME) return undefined;
  try {
    const o = JSON.parse(Buffer.from(uri.query, 'base64url').toString('utf8'));
    if (!Array.isArray(o.p)) return undefined;
    return { file: vscode.Uri.parse(o.u), path: o.p, root: ROOTS.find((x) => x === o.r) ?? 'predicate', line: typeof o.l === 'number' ? o.l : undefined, lineText: typeof o.t === 'string' ? o.t : undefined, item: typeof o.i === 'number' ? o.i : undefined };
  } catch { return undefined; }
}

/** What the predicate editor can show at such a place. */
export const isCondition = (root: ConditionRoot) => (v: unknown) =>
  root === 'density' ? ['number', 'string'].includes(typeof v) || (typeof v === 'object' && v !== null && !Array.isArray(v)) : root === 'list' || root === 'functions' ? Array.isArray(v) : root === 'item' || root === 'components' || root === 'dialog' || root === 'loot' || root === 'noise' || root === 'block' || root === 'rule' || root === 'feature' || root === 'placed' || root === 'biomeSource' ? typeof v === 'object' && v !== null && !Array.isArray(v) : (typeof v === 'object' && v !== null) || ((root === 'ref' || root === 'modifier') && typeof v === 'string');
