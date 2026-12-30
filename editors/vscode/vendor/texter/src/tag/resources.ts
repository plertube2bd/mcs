// What there is of the registry of a tag: the IDs and tags of the game, and the tags of the datapacks of the workspace
// with what is in them.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { look, texturesOf, type Look } from '../item/core/look.ts';
import type { Val } from '../item/core/value.ts';
import type { GameAssets } from '../item/ext/assets.ts';
import { RecipePictures } from '../recipe/pictures.ts';
import { type Graph, OLD_FOLDERS, type Place, placeOf, tagsIn } from './core.ts';
import { candidates, nameKeys } from './pictures.ts';
import type { Pictures, Resources } from './protocol.ts';
import { idsOf, type Lists } from './registries.ts';

const foldersOf = (registry: string) => [registry, ...Object.entries(OLD_FOLDERS).filter(([, r]) => r === registry).map(([f]) => f)];
/** The files of the tags of a registry in the folders that are open. */
const files = (registry: string, name = '**/*') => vscode.workspace.findFiles(`**/data/*/tags/${foldersOf(registry).length > 1 ? `{${foldersOf(registry).join(',')}}` : registry}/${name}.json`, '**/node_modules/**', 5000);
export async function fileOf(place: Place, id: string): Promise<vscode.Uri | undefined> {
  const [ns, p] = id.split(':');
  return /^[a-z0-9_./-]+$/.test(p ?? '') ? (await files(place.registry, p)).find((u) => { const at = placeOf(u.path); return at?.id === `${ns}:${p}` && at.registry === place.registry; }) : undefined;
}

export class TagResources extends RecipePictures {
  constructor(private readonly extensionPath: string) { super(); }
  private lists?: Lists[];
  private readonly vanilla = new Map<string, Promise<Graph>>();
  override forget() { super.forget(); this.vanilla.clear(); }

  /** The tags of the game with those in them, when it is installed. */
  private game(a: GameAssets, registry: string): Promise<Graph> {
    const key = `${a.version} ${registry}`;
    let g = this.vanilla.get(key);
    if (!g) this.vanilla.set(key, (g = (async () => {
      const out: Graph = {};
      for (const folder of foldersOf(registry)) {
        const prefix = `data/minecraft/tags/${folder}/`;
        await Promise.all(a.names(prefix).filter((n) => n.endsWith('.json')).map(async (n) => { out['minecraft:' + n.slice(prefix.length, -5)] = tagsIn(await a.json(n) as Val); }));
      }
      return out;
    })()));
    return g;
  }

  async resources(uri: vscode.Uri, version: string): Promise<Resources | undefined> {
    const place = placeOf(uri.path);
    if (!place) return undefined;
    const { registry } = place, a = await this.open(version);
    this.lists ??= ['item', 'enchantment', 'tag'].map((f) => JSON.parse(fs.readFileSync(path.join(this.extensionPath, 'data', f, 'registries.json'), 'utf8')) as Lists);
    const ids = idsOf(this.lists, version, registry), listed = idsOf(this.lists, version, 'tag/' + registry), game = await this.game(a, registry);
    const graph: Graph = { ...game }, replaced = new Set<string>(), found = new Set<string>();
    await Promise.all((await files(registry)).map(async (u) => {
      const at = placeOf(u.path);
      if (at?.registry !== registry) return;
      found.add(at.id);
      if (u.toString() === uri.toString()) return;
      let json: { replace?: unknown } & object;
      try { json = jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8'), [], { allowTrailingComma: true }) ?? {}; } catch { return; }
      // One that replaces takes those of the game away; several of the workspace may all be loaded.
      if (json.replace === true && !replaced.has(at.id)) { replaced.add(at.id); graph[at.id] = (graph[at.id] ?? []).filter((x) => !(game[at.id] ?? []).includes(x)); }
      graph[at.id] = [...new Set([...(graph[at.id] ?? []), ...tagsIn(json as Val)])];
    }));
    const all = (ids ?? []).map((x) => 'minecraft:' + x), tags = [...new Set([...(listed ?? []).map((x) => 'minecraft:' + x), ...Object.keys(game), ...found])].sort();
    const lang = await a.lang(), names: Record<string, string> = {};
    for (const id of all) { const key = nameKeys(registry, id).find((k) => typeof lang[k] === 'string'); if (key) names[id] = lang[key]; }
    return { type: 'resources', version, registry, ids: all, tags, complete: { ids: !!ids, tags: !!listed }, graph, files: [...found], names };
  }

  async pictures(uri: vscode.Uri, version: string, ids: string[]): Promise<Pictures> {
    const registry = placeOf(uri.path)?.registry ?? '', a = await this.open(version);
    const out: Pictures = { type: 'pictures', version, pictures: {}, textures: {} };
    const texture = async (p: string) => { const t = out.textures[p] ?? await a.texture(p); if (t) out.textures[p] = t; return !!t; };
    await Promise.all(ids.slice(0, 300).map(async (id) => {
      out.pictures[id] = null;
      if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return;
      for (const c of candidates(registry, id)) {
        if ('texture' in c) { if (await texture(c.texture)) { out.pictures[id] = { texture: c.texture }; return; } continue; }
        // One without a model would be drawn as the missing one. Before 1.21.4 there were no item definitions.
        const [ns, item] = c.item.split(':');
        if (!(await a.json(`assets/${ns}/items/${item}.json`)) && !(await a.json(`assets/${ns}/models/item/${item}.json`))) continue;
        const key = `${version} ${JSON.stringify(c)}`;
        let l = this.looks.get(key);
        if (!l) { if (this.looks.size > 5000) this.looks.clear(); this.looks.set(key, (l = look(a, { itemId: c.item, components: (c.components ?? {}) as never }).catch(() => null))); }
        const found: Look | null = await l;
        if (!found?.draws.length) continue;
        // Only the picture: not the name, the lines and their letters.
        const plain: Look = { ...found, glint: false, name: [], lines: [], font: { glyphs: {}, spaces: {} } };
        for (const p of texturesOf(plain)) await texture(p);
        out.pictures[id] = { look: plain };
        return;
      }
    }));
    return out;
  }
}
