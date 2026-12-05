import * as vscode from 'vscode';
import fs from 'node:fs';
import path from 'node:path';
import * as jsonc from 'jsonc-parser';
import { t } from '../l10n.ts';
import { Schema } from './schema.ts';
import { AUTO, LATEST, packVersion } from './versions.ts';
import * as mcs from '../../../../src/mcsView.ts';

/** Definitions are one file per Minecraft version; see tools/update-definitions.mjs. */

const SETTING = 'mcsTexter.minecraftVersion';
const loaded = new Map<string, Schema>();

export interface VersionChoice {
  /** As set: Auto, or a version. */
  setting: string;
  /** The one used. */
  version: string;
  /** What Auto stands for here, and whether the pack says so. */
  auto: { version: string; fromPack: boolean };
}

export function versionFor(uri: vscode.Uri): VersionChoice {
  const set = vscode.workspace.getConfiguration(undefined, uri).get<unknown>(SETTING);
  const setting = typeof set === 'string' && set.toLowerCase() !== AUTO.toLowerCase() ? set : AUTO;
  const found = mcsProject(uri) ?? readPack(uri);
  const auto = { version: found ?? LATEST, fromPack: found !== undefined };
  return { setting, version: setting === AUTO ? auto.version : setting, auto };
}

/** The lowest version of mcs.json, if the editor has definitions for it (1.20.5 is the oldest). */
function mcsProject(uri: vscode.Uri): string | undefined {
  const v = mcs.projectVersion(uri);
  return v === undefined ? undefined : older(v, '1.20.5') ? '1.20.5' : v;
}
const older = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) < 0;

/** Sets it where it is set already, or else for the user. */
export async function setVersion(uri: vscode.Uri, version: string) {
  const config = vscode.workspace.getConfiguration(undefined, uri);
  const set = config.inspect(SETTING);
  const target = set?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
    : set?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await config.update(SETTING, version, target);
}

export function definitionsFor(extensionUri: vscode.Uri, uri: vscode.Uri): Schema {
  return load(extensionUri, versionFor(uri).version) ?? load(extensionUri, LATEST)!;
}

function load(extensionUri: vscode.Uri, version: string): Schema | undefined {
  const known = loaded.get(version);
  if (known) return known;
  // The setting is free text in settings.json; only accept a version.
  if (/^\d+(\.\d+)+$/.test(version)) {
    try {
      const file = vscode.Uri.joinPath(extensionUri, 'definitions', version + '.json').fsPath;
      const schema = new Schema(JSON.parse(fs.readFileSync(file, 'utf8')));
      loaded.set(version, schema);
      return schema;
    } catch (e) {
      if (version === LATEST) throw e;
    }
  }
  void vscode.window.showWarningMessage(t('The definitions for Minecraft {0} could not be loaded.', version));
  loaded.set(version, load(extensionUri, LATEST)!); // say it once
  return loaded.get(version);
}

// ---------- pack.mcmeta ----------

const PACK = 'pack.mcmeta';
/** Looked for anew after a while, since not every change is reported. */
const KEEP = 2000;
const packs = new Map<string, { time: number; version: string | undefined }>();

function readPack(uri: vscode.Uri): string | undefined {
  if (uri.scheme !== 'file') return undefined;
  const folder = path.dirname(uri.fsPath);
  const known = packs.get(folder);
  if (known && Date.now() - known.time < KEEP) return known.version;
  const version = findPack(folder);
  packs.set(folder, { time: Date.now(), version });
  return version;
}

/** The innermost pack around a folder. */
function findPack(folder: string): string | undefined {
  for (let at = folder; ; at = path.dirname(at)) {
    const file = path.join(at, PACK);
    if (fs.existsSync(file)) {
      try {
        const meta: unknown = jsonc.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
        return packVersion(meta, path.relative(at, folder).split(path.sep)[0]);
      } catch {
        return undefined;
      }
    }
    if (path.dirname(at) === at) return undefined;
  }
}

/** Also when a pack says something else. */
export function onDidChangeVersion(listener: () => void): vscode.Disposable {
  const changed = () => {
    packs.clear();
    listener();
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/' + PACK);
  return vscode.Disposable.from(
    watcher, watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed),
    vscode.workspace.onDidSaveTextDocument(d => { if (d.uri.path.endsWith('/' + PACK)) changed(); }),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration(SETTING)) listener(); }));
}
