/** World AnalyzER: a window of its own, with World RenderER, which shows the world of a seed, and Seed ReversER, which looks for seeds, in the worlds of the open data packs or of the game. */
import * as vscode from 'vscode';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as jsonc from 'jsonc-parser';
import type { Obj } from '../../item/core/value.ts';
import { editorColumn } from '../../editorTabs.ts';
import { lockActiveGroup } from '../../groupLock.ts';
import { htmlLang, language, onDidChangeLanguage, t, textsFor } from '../../lang.ts';
import { attachTabIcon } from '../../tabIcons.ts';
import { versionFor } from '../../text/definitions.ts';
import { maximizeDelay, type Maximizer } from '../../text/maximize.ts';
import { VERSIONS } from '../../text/versions.ts';
import { makerFor } from '../models.ts';
import { answer } from '../standing.ts';
import { Looks, prepare } from '../real/answer.ts';
import { RealHost } from '../real/host.ts';
import { drawing } from '../settings.ts';
import type { Version } from '../../pack/core.ts';
import { gameFolder } from '../../text/sprites.ts';
import { GameAssets } from '../../item/ext/assets.ts';
import { short } from '../../item/core/data.ts';
import { arrowPack, promptOf } from './arrowPack.ts';
import { textureOf } from './arrows.ts';
import { SIGN_TEXTURES } from './signs.ts';
import { TURNING } from './turns.ts';
import type { Ask, ToExtension, ToPage, WorldFiles } from './protocol.ts';

const VIEW_TYPE = 'mcsTexter.seeds', PROMPT = 'Screenshot to arrows (AI prompt).txt';
const FOLDERS: [keyof WorldFiles, string][] = [['pools', 'worldgen/template_pool'], ['processors', 'worldgen/processor_list'], ['functions', 'worldgen/density_function'], ['noises', 'worldgen/noise'], ['settings', 'worldgen/noise_settings'], ['structures', 'worldgen/structure'], ['sets', 'worldgen/structure_set'], ['dimensions', 'dimension'], ['tags', 'tags/worldgen/biome'], ['biomes', 'worldgen/biome'], ['placed', 'worldgen/placed_feature'], ['features', 'worldgen/feature'], ['states', 'worldgen/block_state_provider'], ['features', 'worldgen/configured_feature'], ['rules', 'worldgen/material_rule'], ['conditions', 'worldgen/material_condition'], ['types', 'dimension_type']];
/** By their IDs: they are read in any order, and a page tells by their text whether something is another. */
const inOrder = (all: WorldFiles): WorldFiles => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))])) as unknown as WorldFiles;
/** All files that a world is computed from. */
export async function filesOf(): Promise<WorldFiles> {
  const out: WorldFiles = { pools: {}, processors: {}, functions: {}, noises: {}, settings: {}, dimensions: {}, structures: {}, sets: {}, tags: {}, biomes: {}, placed: {}, features: {}, states: {}, rules: {}, conditions: {}, types: {} }, all = await vscode.workspace.findFiles('**/data/*/{dimension_type,worldgen/material_rule,worldgen/material_condition,worldgen/biome,worldgen/placed_feature,worldgen/block_state_provider,worldgen/feature,worldgen/configured_feature,worldgen/density_function,worldgen/noise,worldgen/noise_settings,worldgen/structure,worldgen/structure_set,dimension,tags/worldgen/biome}/**/*.json', '**/{node_modules,.git}/**', 5000);
  await Promise.all(all.map(async (uri) => {
    const m = /\/data\/([^/]+)\/(.+)\.json$/.exec(uri.path), found = m && FOLDERS.find(([, f]) => m[2].startsWith(f + '/'));
    if (!found) return;
    try { const v: unknown = jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'), [], { allowTrailingComma: true }); if (v !== undefined && v !== null) (out[found[0]] as Record<string, unknown>)[`${m![1]}:${m![2].slice(found[1].length + 1)}`] = v; } catch { /* one that cannot be read is left out */ }
  }));
  return inOrder(out);
}
/** Those of a list of files with their names from `data/` on. */
function filesFrom(all: [string, string][]): WorldFiles {
  const out: WorldFiles = { pools: {}, processors: {}, functions: {}, noises: {}, settings: {}, dimensions: {}, structures: {}, sets: {}, tags: {}, biomes: {}, placed: {}, features: {}, states: {}, rules: {}, conditions: {}, types: {} };
  for (const [name, text] of all) { const m = /(?:^|\/)data\/([^/]+)\/(.+)\.json$/.exec(name), found = m && FOLDERS.find(([, f]) => m[2].startsWith(f + '/')), v: unknown = found && jsonc.parse(text, [], { allowTrailingComma: true }); if (found && v !== undefined && v !== null) (out[found[0]] as Record<string, unknown>)[`${m![1]}:${m![2].slice(found[1].length + 1)}`] = v; }
  return out;
}
/** The version whose rules a world has: its own, or that it is a later one of. */
const versionOf = (name: string) => VERSIONS.find((v) => name === v || name.startsWith(v + '.') || name.startsWith(v + '-')) ?? VERSIONS[0];
const versionNow = () => { const uri = vscode.window.activeTextEditor?.document.uri ?? vscode.workspace.workspaceFolders?.[0]?.uri; return uri ? versionFor(uri).version : VERSIONS[0]; };
let panel: vscode.WebviewPanel | undefined, ready = false;

/** Its own texts, and those that all 3D views have. */
const texts = () => { const a = textsFor('seed.'), b = textsFor('noise.speed'); return { ...a, own: { ...a.own, ...b.own }, english: { ...a.english, ...b.english } }; };

export function registerSeeds(ctx: vscode.ExtensionContext, maximizer: Maximizer) {
  const post = (m: ToPage) => { if (ready) void panel?.webview.postMessage(m); };
  let asked: Ask | undefined, version = '';
  const looks = new Looks();
  prepare(ctx, filesFrom);
  const real = new RealHost(ctx, (m) => post(m), filesFrom);
  const refresh = async () => { if (ready) post({ type: 'files', version, files: await filesOf() }); };
  /** The textures of what stands for the structures on the map, from the version or another one that is installed. */
  const signs = async (v: string) => {
    const textures: Record<string, string> = {};
    for (const id of [v, ...[...VERSIONS].reverse().filter((x) => x !== v)]) {
      const left = SIGN_TEXTURES.filter((n) => !textures[n]);
      if (!left.length) break;
      const game = await GameAssets.open(id);
      try { if (game.installed) for (const n of left) { const is = await game.texture(`assets/minecraft/textures/${n}.png`); if (is) textures[n] = is.uri; } } finally { game.close(); }
    }
    return textures;
  };
  /** What an AI is asked to read the arrows out of a screenshot; nothing when no game is installed, whose textures it needs. */
  const promptFor = async (v: string) => {
    for (const id of [v, ...VERSIONS.filter((x) => x !== v)]) {
      const game = await GameAssets.open(id);
      try {
        if (!game.installed) continue;
        const textures: Record<string, string> = {};
        for (const block of TURNING) { const is = await game.texture(`assets/minecraft/textures/block/${textureOf(block, 'up')}.png`); if (is) textures[short(block)] = is.uri.slice(is.uri.indexOf(',') + 1); }
        return Buffer.from(promptOf(await fs.readFile(path.join(ctx.extensionPath, 'data', 'world', 'arrow-prompt.txt'), 'utf8'), textures));
      } finally { game.close(); }
    }
    return undefined;
  };
  /** Asks where the resource pack with the arrows goes, or only what an AI is asked: the pack where the game has its packs, if that is there. */
  const saveArrows = async (v: string, pack: boolean) => {
    const folder = vscode.Uri.file(path.join(gameFolder(), 'resourcepacks')), there = pack && await vscode.workspace.fs.stat(folder).then(() => true, () => false), name = pack ? 'Coordinate ResolvER.zip' : PROMPT;
    const to = await vscode.window.showSaveDialog({ title: pack ? t('seed.turnPack') : t('seed.turnPrompt'), filters: pack ? { ZIP: ['zip'] } : { TXT: ['txt'] }, defaultUri: there ? vscode.Uri.joinPath(folder, name) : vscode.Uri.file(path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir(), name)) });
    if (!to) return;
    try {
      const prompt = await promptFor(v);
      if (!prompt) void vscode.window.showWarningMessage(t('seed.turnNoGame'));
      if (pack) await vscode.workspace.fs.writeFile(to, arrowPack(v, JSON.parse(await fs.readFile(path.join(ctx.extensionPath, 'data', 'pack', 'versions.json'), 'utf8')) as Version[], prompt && { [PROMPT]: prompt }));
      else if (prompt) await vscode.workspace.fs.writeFile(to, prompt); else return;
      void vscode.window.showInformationMessage(pack ? t('seed.turnPackSaved') : t('seed.turnPromptSaved'));
    } catch (e) { void vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e)); }
  };
  const html = (w: vscode.Webview) => {
    const nonce = randomBytes(16).toString('hex'), dist = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, 'dist', f));
    return `<!DOCTYPE html>
<html lang="${htmlLang(language())}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${w.cspSource}; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; worker-src blob:;">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${dist('seeds.css')}">
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${dist('seeds.js')}"></script>
</body>
</html>`;
  };
  const show = (p: vscode.WebviewPanel) => {
    panel = p;
    ready = false;
    attachTabIcon(p, 'seeds', () => undefined);
    p.onDidDispose(() => { if (panel === p) { panel = undefined; ready = false; void real.close(); } });
    p.webview.onDidReceiveMessage(async (m: ToExtension) => {
      if (m.type === 'ready') {
        const files = await filesOf();
        ready = true;
        real.forget(); looks.forget();
        // Those of the version that the page is for, and of all that it may be.
        post({ type: 'init', texts: texts(), version, versions: [...VERSIONS], files, settings: drawing() as unknown as Obj, ...(asked ? { ask: asked } : {}) });
        asked = undefined;
      }
      if (m.type === 'copy') { await vscode.env.clipboard.writeText(m.text); post({ type: 'copied' }); void vscode.window.setStatusBarMessage(t('seed.copied', m.text.split('\n')[0]), 2500); }
      if (m.type === 'looks') post({ type: 'looks', version: m.version, ...(await (await makerFor(m.version)).looks(m.blocks, new Set())) });
      if (m.type === 'signs') post({ type: 'signs', textures: await signs(m.version) });
      if (m.type === 'arrowPack' || m.type === 'arrowPrompt') await saveArrows(m.version, m.type === 'arrowPack');
      if (m.type === 'paste') post({ type: 'pasted', row: m.row, text: await vscode.env.clipboard.readText() });
      if (m.type === 'templates') await answer(m, (x) => post(x as ToPage));
      if (m.type === 'realAsk') real.ask(m);
      if (m.type === 'openSave') await real.openSave(versionOf);
      if (m.type === 'closeSave') real.closeSave();
      if (m.type === 'realAgree') void real.agree();
      if (m.type === 'realRetry') real.retry();
      if (m.type === 'realRest') await real.rest();
      if (m.type === 'realLooks') await looks.answer(m, (x) => post(x as ToPage));
      if (m.type === 'files') await refresh();
    });
    p.webview.html = html(p.webview);
  };
  const open = async (ask?: Ask) => {
    version = versionNow();
    if (panel) { panel.reveal(); if (ask) post({ type: 'ask', ...ask }); return; }
    asked = ask;
    // Beside the other editors, in their window; else in a new maximized one.
    const shared = editorColumn();
    show(vscode.window.createWebviewPanel(VIEW_TYPE, 'World AnalyzER', { viewColumn: shared ?? vscode.ViewColumn.Active, preserveFocus: false }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')] }));
    if (shared === undefined) {
      maximizer.windowOpening(maximizeDelay());
      await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow').then(undefined, () => undefined);
      await lockActiveGroup();
    }
    maximizer.maximize('World AnalyzER');
  };
  let late: ReturnType<typeof setTimeout> | undefined;
  const watcher = vscode.workspace.createFileSystemWatcher('**/data/*/{worldgen,dimension,dimension_type,tags/worldgen}/**/*.json'), changed = () => { real.changed(); clearTimeout(late); late = setTimeout(() => void refresh(), 400); };
  ctx.subscriptions.push(
    real, watcher, watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed),
    vscode.commands.registerCommand('mcsTexter.seeds.open', (ask?: unknown) => open(typeof ask === 'object' && ask !== null && !(ask instanceof vscode.Uri) ? ask as Ask : undefined)),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, { async deserializeWebviewPanel(p) { version = versionNow(); show(p); } }),
    onDidChangeLanguage(() => { if (panel) { ready = false; panel.webview.html = html(panel.webview); } }),
  );
}
