// Pictures of the items of a recipe, worked out as the item component editor does for the item at its top:
// models and textures come from the installed game and the resource packs of the workspace.
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { GameAssets, type TextureData } from '../item/ext/assets.ts';
import { look, texturesOf, type Look } from '../item/core/look.ts';

/** What a slot needs of a look: the picture, and the name and lines of its tooltip. */
export type Picture = Look;
export interface Pictures {
  version: string;
  installed: boolean;
  /** The slots these are for, as the page showed them. */
  values: string[];
  /** The items each slot shows, in turn when it can hold several. */
  slots: string[][];
  looks: Record<string, Picture | null>;
  textures: Record<string, TextureData>;
}

/** At most this many items of a tag take turns in a slot. */
const CHOICES = 24;
const SAFE = /^[a-z0-9_.-]+$/;
const SAFE_PATH = /^[a-z0-9_./-]+$/;
const full = (id: string) => (id.includes(':') ? id : 'minecraft:' + id);

/** The datapack a recipe file is in: the folder above its data folder. */
export function datapackOf(file: string): string | undefined {
  const parts = file.split(path.sep);
  const at = parts.lastIndexOf('data');
  return at > 0 ? parts.slice(0, at).join(path.sep) : undefined;
}

export class RecipePictures {
  private readonly assets = new Map<string, Promise<GameAssets>>();
  protected readonly looks = new Map<string, Promise<Look | null>>();

  /** Forgets what was read, after the game or the resource packs may have changed. */
  forget() {
    for (const a of this.assets.values()) void a.then((x) => x.close());
    this.assets.clear();
    this.looks.clear();
  }

  protected open(version: string): Promise<GameAssets> {
    let a = this.assets.get(version);
    if (!a) { a = GameAssets.open(version); this.assets.set(version, a); }
    return a;
  }

  /** The items of a tag, from the datapack of the recipe over the game's, with the tags in it opened. */
  protected async tag(a: GameAssets, datapack: string | undefined, id: string, seen = new Set<string>(), most = CHOICES): Promise<string[]> {
    if (seen.has(id)) return [];
    seen.add(id);
    const [ns, p] = full(id).split(':');
    if (!SAFE.test(ns) || !SAFE_PATH.test(p) || p.split('/').includes('..')) return [];
    let values: unknown[] = [];
    for (const folder of ['item', 'items']) {
      const vanilla = await a.json(`data/${ns}/tags/${folder}/${p}.json`);
      let own: any;
      if (datapack) {
        try { own = JSON.parse((await fs.readFile(path.join(datapack, 'data', ns, 'tags', folder, ...p.split('/')) + '.json', 'utf8')).replace(/^﻿/, '')); } catch { /* none */ }
      }
      if (vanilla || own) {
        values = [...(own?.replace ? [] : Array.isArray(vanilla?.values) ? vanilla.values : []), ...(Array.isArray(own?.values) ? own.values : [])];
        break;
      }
    }
    const out: string[] = [];
    for (const v of values) {
      const s = typeof v === 'string' ? v : typeof (v as any)?.id === 'string' ? (v as any).id : undefined;
      if (!s) continue;
      out.push(...(s.startsWith('#') ? await this.tag(a, datapack, s.slice(1), seen, most) : [full(s)]));
      if (out.length >= most) break;
    }
    return [...new Set(out)].slice(0, most);
  }

  /** The item tags of the game, as #minecraft:path. */
  async gameTags(version: string): Promise<string[]> {
    const a = await this.open(version);
    return [...new Set(['item', 'items'].flatMap((folder) => {
      const prefix = `data/minecraft/tags/${folder}/`;
      return a.names(prefix).filter((n) => n.endsWith('.json')).map((n) => '#minecraft:' + n.slice(prefix.length, -5));
    }))];
  }

  /** Slots as the page shows them: `minecraft:stick`, `#minecraft:planks`, or several joined by |. */
  async draw(version: string, datapack: string | undefined, values: string[], gui: string[] = []): Promise<Pictures> {
    const a = await this.open(version);
    const windows: Record<string, TextureData> = {};
    for (const p of gui) {
      if (!/^assets\/minecraft\/textures\/gui\/container\/[a-z_0-9]+\.png$/.test(p)) continue;
      const t = await a.texture(p);
      if (t) windows[p] = t;
    }
    const slots = await Promise.all(values.map(async (slot) => {
      const ids: string[] = [];
      for (const part of slot.split('|').map((s) => s.trim()).filter(Boolean)) {
        ids.push(...(part.startsWith('#') ? await this.tag(a, datapack, part.slice(1)) : [full(part)]));
      }
      return [...new Set(ids)].slice(0, CHOICES);
    }));
    const looks: Record<string, Picture | null> = {};
    const textures: Record<string, TextureData> = { ...windows };
    await Promise.all([...new Set(slots.flat())].map(async (id) => {
      const key = `${version} ${id}`;
      let l = this.looks.get(key);
      if (!l) { l = look(a, { itemId: id, components: {} }).catch(() => null); this.looks.set(key, l); }
      const found = await l;
      if (!found || !found.draws.length) { looks[id] = null; return; }
      looks[id] = found;
      for (const p of texturesOf(found)) {
        const t = await a.texture(p);
        if (t) textures[p] = t;
      }
    }));
    return { version, installed: a.installed, values, slots, looks, textures };
  }
}
