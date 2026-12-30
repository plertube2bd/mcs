/** The advancements of the game itself, to copy into a data pack: from the jar of the installed game, or else from misode/mcmeta. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { get } from '../../net.ts';
import { Jar } from '../../text/jar.ts';
import { gameFolder } from './icons.ts';
import { advancementFolder, atLeast } from '../core/versions.ts';

export interface Vanilla { text: string; from: string }

/** The jar of exactly this version, or of one of its pre-releases. */
async function jarOf(version: string): Promise<{ jar: Jar; name: string } | undefined> {
  const folder = path.join(gameFolder(), 'versions');
  let names: string[] = [];
  try { names = await fs.readdir(folder); } catch { return undefined; }
  for (const n of [version, ...names.filter(n => n.startsWith(version + '-')).sort().reverse()]) {
    try { return { jar: await Jar.open(path.join(folder, n, n + '.jar')), name: n }; } catch { /* not this one */ }
  }
  return undefined;
}

/** The file of a vanilla advancement (minecraft:story/root) as the game of `version` has it; undefined when there is none. */
export async function vanillaAdvancement(version: string, id: string): Promise<Vanilla | undefined> {
  const [ns, rel] = id.split(':', 2);
  if (ns !== 'minecraft' || !rel || !/^[a-z0-9_./-]+$/.test(rel) || rel.split('/').includes('..')) return undefined;
  const file = `data/minecraft/${advancementFolder(version)}/${rel}.json`;
  const found = await jarOf(version);
  if (found) {
    try {
      const b = await found.jar.read(file);
      if (b) return { text: b.toString('utf8'), from: found.name };
    } finally { void found.jar.close(); }
    // The installed game does not have it: it is not an advancement of the game.
    return undefined;
  }
  // The version is not installed: the data of the game as published by misode/mcmeta.
  try {
    const r = await get(`https://raw.githubusercontent.com/misode/mcmeta/${version}-data/${file}`);
    if (r.status === 200) return { text: r.text, from: 'misode/mcmeta ' + version };
  } catch { /* offline */ }
  return undefined;
}

/**
 * The IDs of the advancements of the game, as parents to offer: from the jar of the installed game, without
 * the hundreds that unlock recipes. None when the version is not installed.
 */
export async function vanillaLists(version: string): Promise<{ advancement: string[]; background: string[] }> {
  const found = await jarOf(version);
  if (!found) return { advancement: [], background: [] };
  try {
    const prefix = `data/minecraft/${advancementFolder(version)}/`;
    const advancement = found.jar.names(prefix).filter(n => n.endsWith('.json') && !n.startsWith(prefix + 'recipes/')).map(n => 'minecraft:' + n.slice(prefix.length, -5)).sort();
    // Tab backgrounds: textures of blocks, items and the backgrounds of the game's tabs, written as the version
    // reads them (a texture ID since 1.21.5, a path before).
    const textures = 'assets/minecraft/textures/';
    const id = atLeast(version, '1.21.5');
    const background = ['gui/advancements/backgrounds/', 'block/', 'item/']
      .flatMap(folder => found.jar.names(textures + folder).filter(n => n.endsWith('.png')).sort())
      .map(n => (id ? 'minecraft:' + n.slice(textures.length, -4) : 'minecraft:' + n.slice('assets/minecraft/'.length)));
    return { advancement, background };
  } finally {
    void found.jar.close();
  }
}

/**
 * Pictures of tab backgrounds (minecraft:block/stone or minecraft:textures/block/stone.png) from the jar of the
 * installed game; null where there is none. Only textures of the game can be asked for.
 */
export async function backgroundImages(version: string, values: string[]): Promise<Record<string, { uri: string; animated: boolean } | null>> {
  const out: Record<string, { uri: string; animated: boolean } | null> = {};
  const found = await jarOf(version);
  try {
    for (const value of values.slice(0, 400)) {
      const rest = value.replace(/^minecraft:/, '').replace(/^textures\//, '').replace(/\.png$/, '');
      if (!/^[a-z0-9_./-]+$/.test(rest) || rest.split('/').includes('..') || !found) { out[value] = null; continue; }
      const file = `assets/minecraft/textures/${rest}.png`;
      const png = await found.jar.read(file).catch(() => undefined);
      if (!png) { out[value] = null; continue; }
      const meta = await found.jar.read(file + '.mcmeta').catch(() => undefined);
      let animated = false;
      try { animated = !!meta && 'animation' in JSON.parse(meta.toString('utf8')); } catch { /* not an animation */ }
      out[value] = { uri: 'data:image/png;base64,' + png.toString('base64'), animated };
    }
  } finally {
    if (found) void found.jar.close();
  }
  return out;
}

/**
 * The tab background of a minecraft: advancement of the game: that of its root, its parents followed in the
 * game. Null when an advancement is not there, a parent is not minecraft:, or the root has no background.
 */
export async function vanillaRootBackground(version: string, id: string): Promise<string | null> {
  const seen = new Set<string>();
  for (let at = id; !seen.has(at) && seen.size < 32; ) {
    seen.add(at);
    const found = await vanillaAdvancement(version, at);
    if (!found) return null;
    let json: { parent?: unknown; display?: { background?: unknown } };
    try { json = JSON.parse(found.text); } catch { return null; }
    if (typeof json.parent === 'string' && json.parent.trim()) {
      const parent = json.parent.includes(':') ? json.parent.trim() : 'minecraft:' + json.parent.trim();
      if (!parent.startsWith('minecraft:')) return null;
      at = parent;
      continue;
    }
    const background = json.display?.background;
    return typeof background === 'string' && background.trim() ? background.trim() : null;
  }
  return null;
}
