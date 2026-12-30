// What the page asks for beside its file: pictures of items, the items of tags and other loot tables, from the
// datapacks of the workspace over the installed game.
import * as vscode from 'vscode';
import * as jsonc from 'jsonc-parser';
import { full } from '../item/core/data.ts';
import { look, texturesOf, type Look } from '../item/core/look.ts';
import type { Obj, Val } from '../item/core/value.ts';
import type { TextureData } from '../item/ext/assets.ts';
import { datapackOf, RecipePictures } from '../recipe/pictures.ts';
import { fileOf } from './editor.ts';
import type { Read } from './protocol.ts';

/** More items than any tag of the game has. */
const ALL = 5000;

export class LootPictures extends RecipePictures {
  async read(uri: vscode.Uri, version: string, items: Record<string, { id: string; components: Obj }>, tags: string[], tables: string[]): Promise<Read> {
    const a = await this.open(version), datapack = datapackOf(uri.fsPath);
    const out: Read = { type: 'read', version, looks: {}, textures: {}, tags: {}, tables: {} };
    await Promise.all([
      ...Object.entries(items).map(async ([key, item]) => {
        const kept = `${version} ${JSON.stringify([item.id, item.components])}`;
        let l = this.looks.get(kept);
        if (!l) { if (this.looks.size > 2000) this.looks.clear(); this.looks.set(kept, (l = look(a, { itemId: item.id, components: item.components }).catch(() => null))); }
        const found: Look | null = await l;
        // The picture and the name: not the tooltip and its letters.
        out.looks[key] = found && { ...found, lines: [], font: { glyphs: {}, spaces: {} } };
        for (const p of found ? texturesOf({ ...found, font: { glyphs: {}, spaces: {} } }) : []) { const t: TextureData | undefined = out.textures[p] ?? await a.texture(p); if (t) out.textures[p] = t; }
      }),
      ...tags.map(async (id) => { out.tags[id] = await this.tag(a, datapack, id, new Set(), ALL); }),
      ...tables.map(async (id) => { out.tables[id] = await this.table(a, id); }),
    ]);
    return out;
  }

  private async table(a: Awaited<ReturnType<RecipePictures['open']>>, id: string): Promise<Val | null> {
    const own = await fileOf(id);
    if (own) try { return (jsonc.parse(Buffer.from(await vscode.workspace.fs.readFile(own)).toString('utf8'), [], { allowTrailingComma: true }) as Val | undefined) ?? null; } catch { /* that of the game */ }
    const [ns, path] = full(id).split(':');
    if (!/^[a-z0-9_.-]+$/.test(ns) || !/^[a-z0-9_./-]+$/.test(path ?? '') || path.split('/').includes('..')) return null;
    // loot_tables before 1.21.
    return (await a.json(`data/${ns}/loot_table/${path}.json`)) ?? (await a.json(`data/${ns}/loot_tables/${path}.json`)) ?? null;
  }
}
