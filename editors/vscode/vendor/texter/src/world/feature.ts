/** WorldER: the editors of world generation, one for each kind of file, opened and saved as the other editors of Datapack EditER are. */
import * as vscode from 'vscode';
import * as path from 'node:path';
import { FormEditor, type FormEditorSpec } from '../forms/editor.ts';
import { conditionUri, type ConditionRoot } from '../forms/part.ts';
import { drafts } from '../drafts.ts';
import { onDidChangeLanguage } from '../lang.ts';
import type { EditorKind } from '../tabIcons.ts';
import type { Maximizer } from '../text/maximize.ts';
import type { ProjectIndex } from '../text/projectIndex.ts';
import { dimensionTypes } from './dimension/editor.ts';
import { noises } from './noise/editor.ts';
import { densities } from './density/editor.ts';
import { namedBy } from './files.ts';
import { noiseSettings } from './ground/editor.ts';
import { dimensions } from './realm/editor.ts';
import { biomes } from './biome/editor.ts';
import { features } from './feature/editor.ts';
import { carvers } from './carver/editor.ts';
import { presets } from './preset/editor.ts';
import { timelines } from './timeline/editor.ts';
import { structureAt, structures } from './structure/editor.ts';
import { worldPredicates } from './predicate.ts';
import { biomeSources } from './source/editor.ts';
import { DRAWING, drawing } from './settings.ts';

export interface WorldEditor {
  /** Its name in the settings, the commands and the tabs. */
  kind: EditorKind;
  /** The folder of its files in a namespace, such as dimension_type. */
  folder: string;
  /** Others whose files it edits too. */
  folders?: string[];
  page: string;
  /** Of the texts of its page. */
  prefix: string;
  /** Those of another page that it shows too. */
  also?: string[];
  /** Which JSON it edits: objects, if this is not there. */
  accepts?(json: unknown): boolean;
  /** What a part of another file is that it edits too. */
  part?: ConditionRoot;
  lens(file: string): string;
  /** Said when there is no such file to open. */
  openFirst(): string;
  texts: FormEditorSpec['texts'];
  /** Messages of its page beside those of every page. */
  receive?: FormEditorSpec['receive'];
  closed?: FormEditorSpec['closed'];
}
const EDITORS: WorldEditor[] = [dimensionTypes, noises, densities, noiseSettings, dimensions, biomes, features, carvers, structures, presets, timelines, worldPredicates, biomeSources];

/** namespace:path of a file in a folder of a data pack; undefined for another file. */
export function idIn(folder: string, file: string): string | undefined {
  const m = /\/data\/([^/]+)\/(.+)\.json$/i.exec(file.replace(/\\/g, '/'));
  return m && m[2].startsWith(folder + '/') ? `${m[1]}:${m[2].slice(folder.length + 1)}` : undefined;
}

export function registerWorld(ctx: vscode.ExtensionContext, shared: { maximizer: Maximizer; project: ProjectIndex }) {
  const lenses = new vscode.EventEmitter<void>();
  ctx.subscriptions.push(lenses);
  const editors = EDITORS.map((w) => {
    const section = `mcsTexter.${w.kind}`, folders = [w.folder, ...(w.folders ?? [])], idOf = (file: string) => folders.map((f) => idIn(f, file)).find((x) => x !== undefined), isFile = (uri: vscode.Uri) => idOf(uri.path) !== undefined;
    const editor = new FormEditor<any>(ctx, shared.maximizer, shared.project, {
      viewType: section, section, icon: w.kind, page: w.page, schema: 'world',
      files: !w.folder ? '**/*.none' : `**/data/*/${folders.length > 1 ? `{${folders.join(',')}}` : w.folder}/**/*.json`,
      id: (file) => idOf(file) ?? path.basename(file, '.json'),
      accepts: w.accepts ?? ((json) => typeof json === 'object' && json !== null && !Array.isArray(json)),
      // The texts of what all editors have are those of the enchantment editor.
      prefixes: ['enchant.', 'world.', w.prefix, ...(w.also ?? [])],
      texts: w.texts,
      closed: w.closed,
      async receive(message, file) {
        // The text component editor finds the text in the file.
        if (message.type === 'editText') { if (await file.saved()) await vscode.commands.executeCommand('mcsTexter.editTextComponentAt', file.uri.toString(), 0, Number.MAX_SAFE_INTEGER, message.path); return; }
        // The way to World AnalyzER, with what it is to show or to look for.
        if (message.type === 'seeds') { await vscode.commands.executeCommand('mcsTexter.seeds.open', { ...(typeof message.structure === 'string' ? { structure: message.structure } : {}), ...(typeof message.seed === 'string' ? { seed: message.seed } : {}), ...(typeof message.dimension === 'string' ? { dimension: message.dimension, tab: 'render' } : {}) }); return; }
        await w.receive?.(message, file);
      },
    });
    ctx.subscriptions.push(
      // A tab that was open when VS Code was closed comes back, with its unsaved changes.
      vscode.window.registerWebviewPanelSerializer(section, {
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
      }),
      vscode.commands.registerCommand(`${section}.edit`, async (arg?: unknown) => {
        const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
        if (!uri || !isFile(uri)) { void vscode.window.showInformationMessage(w.openFirst()); return; }
        await editor.open(uri);
      }),
      // One written out in another file, such as those of noise settings.
      ...(w.part ? [vscode.commands.registerCommand(`${section}.editAt`, (file: vscode.Uri, at: (string | number)[]) => editor.open(conditionUri({ file, path: at, root: w.part! })))] : []),
      vscode.languages.registerCodeLensProvider([{ language: 'json' }, { language: 'jsonc' }], {
        onDidChangeCodeLenses: lenses.event,
        provideCodeLenses(doc) {
          if (!vscode.workspace.getConfiguration(section).get<boolean>('codeLens', true) || !isFile(doc.uri)) return [];
          return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: w.lens(doc.uri.path), command: `${section}.edit`, arguments: [doc.uri] })];
        },
      }),
    );
    return editor;
  });
  const versions = () => { for (const e of editors) void e.versionsChanged(); };
  /** Files whose unsaved changes are not told yet: some times a second, also while something is dragged. */
  const stale = new Set<string>();
  const changed = (key: string) => {
    if (!/\/(worldgen|dimension_type|timeline|world_clock)\//.test(key) || !namedBy(vscode.Uri.parse(key).path)) return;
    if (!stale.size) setTimeout(() => { const keys = [...stale]; stale.clear(); for (const k of keys) for (const e of editors) e.tell({ type: 'stale', ...namedBy(vscode.Uri.parse(k).path) }); }, 80);
    stale.add(key);
  };
  // Saved here, in a text editor or by another program.
  const watcher = vscode.workspace.createFileSystemWatcher('**/data/*/{worldgen,dimension_type,timeline,world_clock,tags/worldgen,tags/timeline}/**/*.json'), blocks = vscode.workspace.createFileSystemWatcher('**/data/*/{structure,structures}/**/*.nbt'), built = (uri: vscode.Uri) => { const id = structureAt(uri.path); if (id) for (const e of editors) e.tell({ type: 'stale', kind: 'templates', id }); }, file = (uri: vscode.Uri) => changed(uri.toString());
  ctx.subscriptions.push(
    drafts.onDidChange(changed),
    blocks, blocks.onDidChange(built), blocks.onDidCreate(built), blocks.onDidDelete(built),
    watcher, watcher.onDidChange(file), watcher.onDidCreate(file), watcher.onDidDelete(file),
    vscode.workspace.onDidChangeTextDocument((e) => { if (e.contentChanges.length) file(e.document.uri); }),
    onDidChangeLanguage(() => { for (const e of editors) e.reloadAll(); lenses.fire(); }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (EDITORS.some((w) => e.affectsConfiguration(`mcsTexter.${w.kind}.codeLens`))) lenses.fire();
      if (e.affectsConfiguration('mcsTexter.minecraftVersion')) versions();
      // At once, also in windows that are not used now.
      if (DRAWING.some((x) => e.affectsConfiguration(x))) for (const x of editors) x.tell(drawing());
    }),
    // A datapack may say another version now.
    vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('/pack.mcmeta')) versions(); }),
  );
}
