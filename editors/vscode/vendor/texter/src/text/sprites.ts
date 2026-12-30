import * as vscode from 'vscode';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Jar } from './jar.ts';
import { outside, packAtlases, type PackAtlas, type SpriteFile } from './packSprites.ts';
import { ResourcePacks } from './resourcePacks.ts';
import type { SpriteImage, SpriteList } from './protocol.ts';
import { supports } from './versions.ts';

/** Milliseconds to wait for the resource packs. */
const PATIENCE = 700;

/**
 * The sprites of the game and of the resource packs that are open. The names of the game's come with the
 * extension (definitions/sprites/<version>.json), the pictures from the installed game.
 */
export class Sprites {
  private readonly lists = new Map<string, SpriteFile | undefined>();
  private jar?: { path: string; opened: Promise<Jar | undefined> };

  private readonly packs = new ResourcePacks();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly watching = this.packs.onDidChange(() => this.changed.fire());
  private merged?: { version: string; revision: number; atlases: Promise<Map<string, PackAtlas>>; outside: Promise<Record<string, number>> };

  constructor(private readonly extensionUri: vscode.Uri) {}

  async list(version: string): Promise<SpriteList> {
    const file = this.load(version);
    const revision = this.packs.revision;
    const reading = this.fromPacks(version);
    // The game's own do not wait for a long search of the folders; the packs follow when they are read.
    const packs = await Promise.race([reading, new Promise<undefined>(done => setTimeout(done, PATIENCE))]) ?? new Map<string, PackAtlas>();
    const ready = packs === await Promise.race([reading, undefined]);
    if (!ready) void reading.then(() => { if (this.packs.revision === revision) this.changed.fire(); });
    return {
      version,
      revision: revision * 2 + Number(ready),
      outside: ready ? await this.merged!.outside : {},
      atlases: Object.entries(file ?? {}).sort(([a], [b]) => rank(a) - rank(b)).map(([atlas, groups]) => {
        const pack = packs.get(atlas);
        const own = groups.flatMap(([, start, names]) => names.map(n => 'minecraft:' + start + n)).filter(s => !pack?.removed(s));
        return { atlas: 'minecraft:' + atlas, sprites: [...new Set([...own, ...pack?.sprites.keys() ?? []])] };
      }),
      images: (await this.open(version)) !== undefined,
      limit: spriteLimit(),
    };
  }

  private fromPacks(version: string): Promise<Map<string, PackAtlas>> {
    const { revision } = this.packs;
    if (this.merged?.version !== version || this.merged.revision !== revision) {
      const files = this.packs.files();
      const atlases = files.then(({ textures, sources }) => packAtlases(this.load(version) ?? {}, textures, sources));
      this.merged = { version, revision, atlases, outside: Promise.all([files, atlases]).then(([{ textures }, merged]) => outside(textures, merged)) };
    }
    return this.merged.atlases;
  }

  /** Pictures by "atlas sprite"; null where there is none. */
  async images(version: string, keys: string[]): Promise<Record<string, SpriteImage | null>> {
    const jar = await this.open(version);
    const textures = this.textures(version);
    const packs = await this.fromPacks(version);
    const entries = await Promise.all(keys.map(async key => {
      try {
        const [atlas, sprite] = key.split(' ');
        // A picture of a pack takes the place of the game's.
        const picture = packs.get(atlas.replace(/^minecraft:/, ''))?.sprites.get(sprite);
        if (picture && 'file' in picture) {
          const read = await this.packs.picture(picture.file);
          return [key, read ? { uri: 'data:image/png;base64,' + Buffer.from(read.png).toString('base64'), animated: read.animated } : null] as const;
        }
        const texture = picture?.jar ?? textures.get(key);
        const png = texture && await jar?.read(texture);
        if (!png) return [key, null] as const;
        const meta = await jar!.read(texture + '.mcmeta');
        const animated = !!meta && 'animation' in JSON.parse(meta.toString('utf8'));
        return [key, { uri: 'data:image/png;base64,' + png.toString('base64'), animated }] as const;
      } catch {
        return [key, null] as const;
      }
    }));
    return Object.fromEntries(entries);
  }

  dispose() {
    this.watching.dispose();
    this.changed.dispose();
    this.packs.dispose();
    void this.jar?.opened.then(j => j?.close());
  }

  private load(version: string): SpriteFile | undefined {
    if (!supports(version, 'objects')) return undefined;
    if (!this.lists.has(version)) {
      let file: SpriteFile | undefined;
      try {
        file = JSON.parse(fs.readFileSync(vscode.Uri.joinPath(this.extensionUri, 'definitions', 'sprites', version + '.json').fsPath, 'utf8'));
      } catch (e) {
        console.error(e);
      }
      this.lists.set(version, file);
    }
    return this.lists.get(version);
  }

  /** Only textures that are in the list, so that nothing else can be asked for. */
  private textures(version: string): Map<string, string> {
    const textures = new Map<string, string>();
    for (const [atlas, groups] of Object.entries(this.load(version) ?? {})) {
      for (const [folder, start, names] of groups) {
        if (folder === null) continue;
        for (const n of names) textures.set(`minecraft:${atlas} minecraft:${start}${n}`, `assets/minecraft/textures/${folder}${n}.png`);
      }
    }
    return textures;
  }

  private open(version: string): Promise<Jar | undefined> {
    const file = path.join(gameFolder(), 'versions', version, version + '.jar');
    if (this.jar?.path !== file) {
      void this.jar?.opened.then(j => j?.close());
      const opened = Jar.open(file).catch(() => undefined);
      this.jar = { path: file, opened };
      // Looked for again next time: the game may be installed meanwhile.
      void opened.then(j => { if (!j && this.jar?.opened === opened) this.jar = undefined; });
    }
    return this.jar!.opened;
  }
}

/** How many sprites a list shows at once (mcsTexter.spriteLimit); -1 for all. */
export function spriteLimit(): number {
  const value = vscode.workspace.getConfiguration('mcsTexter').get<unknown>('spriteLimit');
  // settings.json is written by hand, so it may hold anything.
  return typeof value === 'number' && Number.isInteger(value) && (value === -1 || value >= 1) ? value : 800;
}

/** What is mostly looked for comes first. */
function rank(atlas: string): number {
  const at = ['items', 'blocks', 'gui'].indexOf(atlas);
  return at < 0 ? 3 : at;
}

export function gameFolder(): string {
  const set = vscode.workspace.getConfiguration('mcsTexter').get<unknown>('minecraftFolder');
  if (typeof set === 'string' && set.trim()) return set.trim();
  switch (process.platform) {
    case 'win32': return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), '.minecraft');
    case 'darwin': return path.join(os.homedir(), 'Library', 'Application Support', 'minecraft');
    default: return path.join(os.homedir(), '.minecraft');
  }
}
