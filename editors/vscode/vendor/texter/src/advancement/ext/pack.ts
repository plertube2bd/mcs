/** Data packs on disk: where they are, which version they are for, and their advancements. */
import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { detectIndent, type NodeData } from '../core/model.ts';
import { AUTO, LATEST, VERSIONS, packVersion } from '../core/versions.ts';
import type { VersionInfo } from '../core/protocol.ts';

const SETTING = 'mcsTexter.minecraftVersion';
const OLD_SETTING = 'advancementer.minecraftVersion';
export const FOLDERS = ['advancement', 'advancements'];
/** Folders of other files that advancements name. */
const OTHERS: Record<string, string[]> = {
  recipe: ['recipe', 'recipes'],
  loot_table: ['loot_table', 'loot_tables'],
  function: ['function', 'functions'],
};

/** The innermost folder around `file` (or `file` itself) with a pack.mcmeta. */
export function packRootOf(file: string): string | undefined {
  let dir = file;
  try { if (!fsSync.statSync(file).isDirectory()) dir = path.dirname(file); } catch { dir = path.dirname(file); }
  for (;;) {
    if (fsSync.existsSync(path.join(dir, 'pack.mcmeta'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

/** Data packs of the workspace: folders with a pack.mcmeta and a data folder. */
export async function findPacks(): Promise<string[]> {
  const out: string[] = [];
  for (const uri of await vscode.workspace.findFiles('**/pack.mcmeta', '**/node_modules/**', 200)) {
    if (uri.scheme !== 'file') continue;
    const root = path.dirname(uri.fsPath);
    try { if ((await fs.stat(path.join(root, 'data'))).isDirectory()) out.push(root); } catch { /* a resource pack */ }
  }
  return out.sort();
}

function packFileVersion(root: string): string | undefined {
  try {
    return packVersion(JSON.parse(fsSync.readFileSync(path.join(root, 'pack.mcmeta'), 'utf8').replace(/^﻿/, '')));
  } catch {
    return undefined;
  }
}

export function versionInfo(root: string): VersionInfo {
  const config = vscode.workspace.getConfiguration(undefined, vscode.Uri.file(root));
  const own = (key: string) => { const s = config.inspect<unknown>(key); return s?.workspaceFolderValue ?? s?.workspaceValue ?? s?.globalValue; };
  const set = own(SETTING) ?? own(OLD_SETTING);
  const setting = typeof set === 'string' && VERSIONS.includes(set) ? set : AUTO;
  const auto = packFileVersion(root) ?? LATEST;
  return { setting, version: setting === AUTO ? auto : setting, auto, versions: VERSIONS };
}

export async function setVersion(root: string, version: string): Promise<void> {
  const config = vscode.workspace.getConfiguration(undefined, vscode.Uri.file(root));
  const set = config.inspect(SETTING);
  const target = set?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
    : set?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await config.update(SETTING, version, target);
}

async function walk(dir: string, out: string[], depth = 0): Promise<void> {
  if (depth > 32) return;
  let entries: fsSync.Dirent[];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out, depth + 1);
    else if (e.isFile()) out.push(p);
  }
}

async function namespaces(root: string): Promise<string[]> {
  try {
    return (await fs.readdir(path.join(root, 'data'), { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name);
  } catch {
    return [];
  }
}

/** The ID of an advancement file, or undefined for other files. */
export function idOfFile(root: string, file: string): string | undefined {
  const rel = path.relative(path.join(root, 'data'), file).split(path.sep);
  if (rel.length < 3 || rel[0] === '..' || !FOLDERS.includes(rel[1]) || !rel[rel.length - 1].endsWith('.json')) return undefined;
  return `${rel[0]}:${rel.slice(2).join('/').slice(0, -5)}`;
}

export function readNode(id: string, text: string, fallbackIndent: string): NodeData {
  const clean = text.replace(/^﻿/, '');
  try {
    const json = JSON.parse(clean);
    if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('not an object');
    return { id, json, text, indent: detectIndent(clean, fallbackIndent) };
  } catch (e) {
    return { id, json: null, text, indent: fallbackIndent, error: e instanceof Error ? e.message : String(e) };
  }
}

export interface Scan {
  nodes: NodeData[];
  /** Where each advancement is. */
  files: Map<string, string>;
}

export async function scanAdvancements(root: string, indent: string): Promise<Scan> {
  const nodes: NodeData[] = [];
  const files = new Map<string, string>();
  for (const ns of await namespaces(root)) {
    for (const folder of FOLDERS) {
      const list: string[] = [];
      await walk(path.join(root, 'data', ns, folder), list);
      for (const file of list) {
        const id = idOfFile(root, file);
        if (!id || files.has(id)) continue;
        files.set(id, file);
        nodes.push(readNode(id, await readText(file), indent));
      }
    }
  }
  return { nodes, files };
}

/** The text of a file, as VS Code has it when it is open (perhaps with unsaved changes). */
export async function readText(file: string): Promise<string> {
  const open = vscode.workspace.textDocuments.find(d => d.uri.scheme === 'file' && samePath(d.uri.fsPath, file));
  if (open) return open.getText();
  return fs.readFile(file, 'utf8');
}

export const samePath = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** IDs of recipes, loot tables and functions of the pack, by registry. */
export async function packIds(root: string): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const [registry, folders] of Object.entries(OTHERS)) {
    const ids = new Set<string>();
    for (const ns of await namespaces(root)) {
      for (const folder of folders) {
        const list: string[] = [];
        const base = path.join(root, 'data', ns, folder);
        await walk(base, list);
        for (const f of list) {
          const ext = registry === 'function' ? '.mcfunction' : '.json';
          if (f.endsWith(ext)) ids.add(`${ns}:${path.relative(base, f).split(path.sep).join('/').slice(0, -ext.length)}`);
        }
      }
    }
    out[registry] = [...ids].sort();
  }
  return out;
}
