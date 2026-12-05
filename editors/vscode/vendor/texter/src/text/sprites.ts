import * as vscode from 'vscode';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Jar } from './jar.ts';
import type { SpriteImage, SpriteList } from './protocol.ts';
import { supports } from './versions.ts';

/** definitions/sprites/<version>.json: for each atlas, [texture folder or null, start of the name, names]. */
type SpriteFile = Record<string, [string | null, string, string[]][]>;

/** The sprites of the game. Their names come with the extension, the pictures from the installed game. */
export class Sprites {
  private readonly lists = new Map<string, SpriteFile | undefined>();
  private jar?: { path: string; opened: Promise<Jar | undefined> };

  constructor(private readonly extensionUri: vscode.Uri) {}

  async list(version: string): Promise<SpriteList> {
    const file = this.load(version);
    return {
      version,
      atlases: Object.entries(file ?? {}).sort(([a], [b]) => rank(a) - rank(b)).map(([atlas, groups]) => ({
        atlas: 'minecraft:' + atlas,
        sprites: groups.flatMap(([, start, names]) => names.map(n => 'minecraft:' + start + n)),
      })),
      images: (await this.open(version)) !== undefined,
      limit: limit(),
    };
  }

  /** Pictures by "atlas sprite"; null where there is none. */
  async images(version: string, keys: string[]): Promise<Record<string, SpriteImage | null>> {
    const jar = await this.open(version);
    const textures = this.textures(version);
    const entries = await Promise.all(keys.map(async key => {
      try {
        const texture = textures.get(key);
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

function limit(): number {
  const value = vscode.workspace.getConfiguration('mcsTexter').get<unknown>('spriteLimit');
  // settings.json is written by hand, so it may hold anything.
  return typeof value === 'number' && Number.isInteger(value) && (value === -1 || value >= 1) ? value : 800;
}

/** What is mostly looked for comes first. */
function rank(atlas: string): number {
  const at = ['items', 'blocks', 'gui'].indexOf(atlas);
  return at < 0 ? 3 : at;
}

function gameFolder(): string {
  const set = vscode.workspace.getConfiguration('mcsTexter').get<unknown>('minecraftFolder');
  if (typeof set === 'string' && set.trim()) return set.trim();
  switch (process.platform) {
    case 'win32': return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), '.minecraft');
    case 'darwin': return path.join(os.homedir(), 'Library', 'Application Support', 'minecraft');
    default: return path.join(os.homedir(), '.minecraft');
  }
}
