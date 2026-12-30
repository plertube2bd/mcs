import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { GameAssets } from './item/ext/assets.ts';
import { VERSIONS } from './text/versions.ts';

/**
 * The icons of the tabs of the editors (mcsTexter.tabIcons). With the file icon theme, a tab shows the
 * icon the theme gives the file it edits: VS Code gives webview tabs no icon of a theme, so the picture is
 * looked up in the theme itself (themes drawn with a font, such as Seti, have none to give). With Minecraft
 * items, each editor has an item of the installed game.
 */

export type EditorKind = 'text' | 'items' | 'calculator' | 'recipes' | 'advancements' | 'enchantments' | 'predicates' | 'modifiers' | 'filters' | 'dialogs' | 'loots' | 'tags' | 'dimensionTypes' | 'noises' | 'densities' | 'noiseSettings' | 'dimensions' | 'biomes' | 'features' | 'carvers' | 'structures' | 'presets' | 'timelines' | 'seeds' | 'worldPredicates' | 'biomeSources';
type Icon = vscode.Uri | { light: vscode.Uri; dark: vscode.Uri } | undefined;

/** Textures of the game for each editor: a book and quill, a diamond pickaxe, redstone dust, a crafting table, a grass block, an enchanted book, a comparator, a smithing table, a hopper, an oak sign, a barrel, a name tag, an eye of ender, a note block. */
const ITEMS: Record<EditorKind, string> = {
  text: 'assets/minecraft/textures/item/writable_book.png',
  items: 'assets/minecraft/textures/item/diamond_pickaxe.png',
  calculator: 'assets/minecraft/textures/item/redstone.png',
  // A block: its front, as the tab has room for one face.
  recipes: 'assets/minecraft/textures/block/crafting_table_front.png',
  // The icon of minecraft:story/root, the first advancement of the game.
  advancements: 'assets/minecraft/textures/block/grass_block_side.png',
  enchantments: 'assets/minecraft/textures/item/enchanted_book.png',
  predicates: 'assets/minecraft/textures/item/comparator.png',
  worldPredicates: 'assets/minecraft/textures/item/comparator.png',
  modifiers: 'assets/minecraft/textures/block/smithing_table_front.png',
  filters: 'assets/minecraft/textures/item/hopper.png',
  dialogs: 'assets/minecraft/textures/item/oak_sign.png',
  loots: 'assets/minecraft/textures/block/barrel_top.png',
  tags: 'assets/minecraft/textures/item/name_tag.png',
  dimensionTypes: 'assets/minecraft/textures/item/ender_eye.png',
  noises: 'assets/minecraft/textures/block/note_block.png',
  densities: 'assets/minecraft/textures/block/stone.png',
  noiseSettings: 'assets/minecraft/textures/block/podzol_side.png',
  dimensions: 'assets/minecraft/textures/block/nether_portal.png',
  biomes: 'assets/minecraft/textures/block/oak_sapling.png',
  biomeSources: 'assets/minecraft/textures/block/grass_block_side.png',
  features: 'assets/minecraft/textures/block/redstone_ore.png',
  carvers: 'assets/minecraft/textures/block/pointed_dripstone_down_tip.png',
  structures: 'assets/minecraft/textures/block/structure_block.png',
  presets: 'assets/minecraft/textures/item/map.png',
  timelines: 'assets/minecraft/textures/item/clock_00.png',
  seeds: 'assets/minecraft/textures/item/wheat_seeds.png',
};

interface Entry { panel: vscode.WebviewPanel; kind: EditorKind; file: () => vscode.Uri | undefined }
const entries = new Set<Entry>();
let storage: vscode.Uri | undefined;
let itemIcons: Promise<Partial<Record<EditorKind, vscode.Uri>>> | undefined;
const themes = new Map<string, Promise<Theme | undefined>>();

export const tabIconSetting = () => (vscode.workspace.getConfiguration('mcsTexter').get<string>('tabIcons') === 'minecraft' ? 'minecraft' : 'fileIconTheme');

export function initTabIcons(ctx: vscode.ExtensionContext) {
  // A tab shows pictures of files: the storage of the extension as a file, not as vscode-userdata.
  storage = vscode.Uri.file(ctx.globalStorageUri.fsPath);
  const again = () => { themes.clear(); for (const e of entries) void apply(e); };
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcsTexter.tabIcons') || e.affectsConfiguration('workbench.iconTheme')) again();
      if (e.affectsConfiguration('mcsTexter.minecraftFolder')) { itemIcons = undefined; again(); }
    }),
    // A theme that was installed or removed.
    vscode.extensions.onDidChange(again),
  );
}

/** Gives a tab its icon, now and whenever the setting or the theme changes; call the result when the file changes. */
export function attachTabIcon(panel: vscode.WebviewPanel, kind: EditorKind, file: () => vscode.Uri | undefined): () => void {
  const entry: Entry = { panel, kind, file };
  entries.add(entry);
  panel.onDidDispose(() => entries.delete(entry));
  void apply(entry);
  return () => void apply(entry);
}

async function apply(e: Entry) {
  let icon: Icon;
  try {
    icon = tabIconSetting() === 'minecraft' ? (await itemIcon(e.kind)) : await themeIcon(e.file());
  } catch (err) {
    console.error(err);
  }
  if (entries.has(e)) e.panel.iconPath = icon;
}

// ---- Minecraft items ----------------------------------------------------------------------------

async function itemIcon(kind: EditorKind): Promise<vscode.Uri | undefined> {
  itemIcons ??= (async () => {
    // The newest version of the game that is installed.
    let assets: GameAssets | undefined;
    for (const v of VERSIONS.slice(0, 8)) {
      const a = await GameAssets.open(v);
      if (a.installed) { assets = a; break; }
      a.close();
    }
    if (!assets || !storage) return {};
    const folder = vscode.Uri.joinPath(storage, 'tabIcons');
    await vscode.workspace.fs.createDirectory(folder);
    const out: Partial<Record<EditorKind, vscode.Uri>> = {};
    for (const [k, p] of Object.entries(ITEMS) as [EditorKind, string][]) {
      const t = await assets.texture(p);
      if (!t) continue;
      if (k === 'dimensions') {
        // A portal in its frame: of the pictures that it goes through the first.
        const frame = await assets.texture('assets/minecraft/textures/block/obsidian.png'), file = vscode.Uri.joinPath(folder, `${k}.svg`), image = (uri: string, w: number, h: number) => `<image href="${uri}" xlink:href="${uri}" width="${w}" height="${h}" style="image-rendering:pixelated"/>`;
        await vscode.workspace.fs.writeFile(file, Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 16 16">${frame ? image(frame.uri, 16, 16) : '<rect width="16" height="16" fill="#140e20"/>'}<svg x="3" y="2" width="10" height="12" viewBox="0 0 ${t.w} ${t.w * 1.2}" preserveAspectRatio="none"><rect width="${t.w}" height="${t.w * 1.2}" fill="#4a1a86"/>${image(t.uri, t.w, t.h)}</svg></svg>`));
        out[k] = file;
        continue;
      }
      const file = vscode.Uri.joinPath(folder, `${k}.png`);
      await vscode.workspace.fs.writeFile(file, Buffer.from(t.uri.replace(/^data:image\/png;base64,/, ''), 'base64'));
      out[k] = file;
    }
    assets.close();
    return out;
  })();
  return (await itemIcons)[kind];
}

// ---- the file icon theme -------------------------------------------------------------------------

interface Section { file?: string; fileNames?: Record<string, string>; fileExtensions?: Record<string, string>; languageIds?: Record<string, string> }
interface Theme extends Section { folder: vscode.Uri; iconDefinitions?: Record<string, { iconPath?: string }>; light?: Section }

function loadTheme(id: string): Promise<Theme | undefined> {
  let t = themes.get(id);
  if (!t) {
    t = (async () => {
      for (const ext of vscode.extensions.all) {
        const c = (ext.packageJSON?.contributes?.iconThemes ?? []).find((x: { id?: string }) => x.id === id);
        if (!c?.path) continue;
        const file = vscode.Uri.joinPath(ext.extensionUri, c.path);
        const theme = jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(file)).toString('utf8'));
        return { ...theme, folder: vscode.Uri.joinPath(file, '..') };
      }
      return undefined;
    })().catch(() => undefined);
    themes.set(id, t);
  }
  return t;
}

/** As VS Code picks an icon: the file name, then its extensions from the longest, then its language. */
function pick(s: Section | undefined, name: string, languageId: string | undefined): string | undefined {
  if (!s) return undefined;
  let id = s.fileNames?.[name];
  const parts = name.split('.');
  for (let i = 1; i < parts.length && !id; i++) id = s.fileExtensions?.[parts.slice(i).join('.')];
  return id ?? (languageId ? s.languageIds?.[languageId] : undefined);
}

async function themeIcon(file: vscode.Uri | undefined): Promise<Icon> {
  const id = vscode.workspace.getConfiguration('workbench').get<string | null>('iconTheme');
  if (!id || !file) return undefined;
  const theme = await loadTheme(id);
  if (!theme) return undefined;
  const name = file.path.split('/').pop()!.toLowerCase();
  const languageId = vscode.workspace.textDocuments.find((d) => d.uri.toString() === file.toString())?.languageId
    ?? (name.endsWith('.mcfunction') ? 'mcfunction' : name.endsWith('.json') || name.endsWith('.mcmeta') ? 'json' : undefined);
  const image = (def: string | undefined) => {
    const p = def ? theme.iconDefinitions?.[def]?.iconPath : undefined;
    return p ? vscode.Uri.joinPath(theme.folder, p) : undefined;
  };
  const dark = image(pick(theme, name, languageId) ?? theme.file);
  // A light theme changes some of them; the rest stay.
  const light = image(pick(theme.light, name, languageId) ?? pick(theme, name, languageId) ?? theme.light?.file ?? theme.file) ?? dark;
  return dark && light ? { light, dark } : undefined;
}
