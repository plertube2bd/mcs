/**
 * Auto Fill and Edit Filter above a pack.mcmeta: the one asks for the kind of the pack and a version of the game and
 * writes its formats, the other opens FiltER.
 */
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { onDidChangeLanguage, t } from '../lang.ts';
import { get } from '../net.ts';
import { fill, formatOf, formatText, isVersions, type Kind, matching, readSummary, type Version } from './core.ts';
import { FormEditor } from '../forms/editor.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { filters, VIEW_TYPE } from './editor.ts';

const MCMETA = 'https://raw.githubusercontent.com/misode/mcmeta/';
const SUMMARY = MCMETA + 'summary/versions/data.json';
const KEPT = 'packVersions';
const PACK = /\/pack\.mcmeta$/i;

export function registerPack(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const read = async (name: string) => JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(ctx.extensionUri, 'data', 'pack', `${name}.json`))));
  /** Those of the extension, or newer ones that were fetched. */
  async function known(): Promise<Version[]> {
    const own: Version[] = await read('versions');
    const kept = ctx.globalState.get<unknown>(KEPT);
    return isVersions(kept) && kept.length > own.length ? kept : own;
  }
  /** Snapshots come out more often than the extension does. */
  async function latest(): Promise<Version[] | undefined> {
    try {
      const r = await get(SUMMARY);
      const versions = r.status === 200 ? readSummary(JSON.parse(r.text)) : undefined;
      if (versions) await ctx.globalState.update(KEPT, versions);
      return versions;
    } catch {
      return undefined; // offline
    }
  }

  const lists = new Map<string, Promise<string[] | undefined>>();
  /** The IDs of files of the game that are not part of the extension; undefined when they cannot be fetched. */
  function idsOf(version: string, list: string): Promise<string[] | undefined> {
    const key = `${version}-registries/${list}`;
    let found = lists.get(key);
    if (!found) {
      found = (async () => {
        try {
          const r = await get(`${MCMETA}${key}/data.min.json`);
          const ids: unknown = r.status === 200 ? JSON.parse(r.text) : undefined;
          return Array.isArray(ids) && ids.length ? ids.filter((x): x is string => typeof x === 'string') : undefined;
        } catch {
          return undefined;
        }
      })();
      lists.set(key, found);
      // Asked again the next time.
      void found.then((ids) => { if (!ids) lists.delete(key); });
    }
    return found;
  }

  /** The kind of the pack by the folders beside its file, where these tell. */
  async function kindOf(uri: vscode.Uri): Promise<Kind | undefined> {
    const has = async (folder: string) => { try { await vscode.workspace.fs.stat(vscode.Uri.joinPath(uri, '..', folder)); return true; } catch { return false; } };
    const [data, assets] = await Promise.all([has('data'), has('assets')]);
    return assets === data ? undefined : data ? 'data' : 'resource';
  }

  type Item = vscode.QuickPickItem & { kind_?: Kind; version?: Version };
  /** The popup: the kind first, then the version, with a way back. */
  async function ask(first: Kind): Promise<{ kind: Kind; version: Version } | undefined> {
    const names: Record<Kind, string> = { data: t('pack.dataPack'), resource: t('pack.resourcePack') };
    let versions = await known(), kind: Kind | undefined;
    const pick = vscode.window.createQuickPick<Item>();
    return new Promise((resolve) => {
      let answer: { kind: Kind; version: Version } | undefined;
      const draw = () => {
        const k = kind;
        pick.title = t('pack.autoFill') + (k ? ' · ' + names[k] : '');
        pick.placeholder = k ? t('pack.enterVersion') : t('pack.chooseKind');
        pick.buttons = k ? [vscode.QuickInputButtons.Back] : [];
        if (!k) { pick.items = [first, first === 'data' ? 'resource' as const : 'data' as const].map((x) => ({ label: names[x], kind_: x })); return; }
        // Filtered here, so that the version typed is the first one.
        const found = matching(versions, pick.value);
        pick.items = found.length ? found.slice(0, 600).map((v) => ({ label: v[0], description: `pack_format ${formatText(formatOf(v, k))}` + (v[3] ? ' · ' + t('pack.snapshot') : ''), alwaysShow: true, version: v }))
          : [{ label: t('pack.noVersion', pick.value.trim()), alwaysShow: true }];
      };
      pick.onDidChangeValue(() => { if (kind) draw(); });
      pick.onDidTriggerButton(() => { kind = undefined; pick.value = ''; draw(); });
      pick.onDidAccept(() => {
        const [item] = pick.selectedItems;
        if (item?.kind_) { kind = item.kind_; pick.value = ''; draw(); return; }
        if (!kind || !item?.version) return;
        answer = { kind, version: item.version };
        pick.hide();
      });
      pick.onDidHide(() => { resolve(answer); pick.dispose(); });
      draw();
      pick.show();
      pick.busy = true;
      void latest().then((v) => {
        pick.busy = false;
        // Drawn again only when there are more: the one that is chosen would be lost.
        if (!v || v.length <= versions.length) return;
        versions = v;
        if (kind) draw();
      });
    });
  }

  const packFile = (arg: unknown): vscode.Uri | undefined => {
    const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
    if (uri && PACK.test(uri.path)) return uri;
    void vscode.window.showInformationMessage(t('pack.openFirst'));
    return undefined;
  };
  const layout = (doc: vscode.TextDocument): [number, string] => [vscode.workspace.getConfiguration('mcsTexter', doc.uri).get<number>('tabSize', 4), doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'];
  /** Changes the text in its editor, unsaved: undo takes it back. */
  async function write(doc: vscode.TextDocument, text: string): Promise<vscode.TextEditor> {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
    await vscode.workspace.applyEdit(edit);
    return vscode.window.showTextDocument(doc);
  }

  async function autoFill(arg?: unknown) {
    const uri = packFile(arg);
    if (!uri) return;
    const got = await ask(await kindOf(uri) ?? 'data');
    if (!got) return;
    const doc = await vscode.workspace.openTextDocument(uri);
    const next = fill(doc.getText(), got.kind, formatOf(got.version, got.kind), ...layout(doc));
    if (next === undefined) { void vscode.window.showErrorMessage(t('pack.notJson')); return; }
    const editor = await write(doc, next);
    // An empty description is what is left to write.
    const node = jsonc.parseTree(next), about = node && jsonc.findNodeAtLocation(node, ['pack', 'description']);
    if (about?.value === '') { const at = doc.positionAt(about.offset + 1); editor.selection = new vscode.Selection(at, at); editor.revealRange(new vscode.Range(at, at)); }
  }

  const editor = new FormEditor(ctx, shared.maximizer, shared.project, filters({ versions: known, lists: async () => (await read('files')).reg, kindOf, idsOf }));
  // A tab that was open when VS Code was closed comes back, with its unsaved changes.
  ctx.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
    async deserializeWebviewPanel(panel, state: unknown) {
      const kept = state as { uri?: unknown; pending?: unknown; base?: unknown } | undefined;
      try {
        if (typeof kept?.uri !== 'string') throw new Error('nothing kept');
        await editor.open(vscode.Uri.parse(kept.uri), { restored: panel, pending: kept.pending, base: typeof kept.base === 'string' ? kept.base : undefined });
      } catch (e) {
        console.error(e);
        panel.dispose();
      }
    },
  }));

  const lenses = new vscode.EventEmitter<void>();
  ctx.subscriptions.push(
    lenses,
    vscode.commands.registerCommand('mcsTexter.pack.autoFill', autoFill),
    vscode.commands.registerCommand('mcsTexter.filters.edit', async (arg?: unknown) => { const uri = packFile(arg); if (uri) await editor.open(uri); }),
    vscode.languages.registerCodeLensProvider({ pattern: '**/pack.mcmeta' }, {
      onDidChangeCodeLenses: lenses.event,
      provideCodeLenses: (doc) => [[t('pack.autoFill'), 'pack.autoFill'], [t('filter.lens'), 'filters.edit']].map(([title, name]) =>
        new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title, command: 'mcsTexter.' + name, arguments: [doc.uri] })),
    }),
    onDidChangeLanguage(() => { editor.reloadAll(); lenses.fire(); }),
  );
}
