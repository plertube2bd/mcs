/** The sprites that resource packs add to the atlases of the game, found as the game does. */

/** For each atlas of the game, [texture folder or null, start of the name, names]; a folder ends with "/". */
export type SpriteFile = Record<string, [string | null, string, string[]][]>;

/** A picture of a pack: assets/<namespace>/textures/<path>.png. */
export interface PackTexture { namespace: string; path: string; file: string }
/** What the packs write in assets/minecraft/atlases/<atlas>.json, by atlas. */
export type PackSources = Map<string, unknown[]>;

/** Where the picture of a sprite is; undefined when it is put together by the game. */
export type Picture = { file: string } | { jar: string } | undefined;
export interface PackAtlas {
  sprites: Map<string, Picture>;
  /** Sprites of the game that a pack takes out. */
  removed(sprite: string): boolean;
}

const full = (id: string) => (id.includes(':') ? id : 'minecraft:' + id);
const text = (v: unknown): v is string => typeof v === 'string';
/** An empty source is the whole folder of textures. */
const folderOf = (source: string) => { const path = source.replace(/^minecraft:/, '').replace(/^\/+|\/+$/g, ''); return path && path + '/'; };
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function packAtlases(game: SpriteFile, textures: PackTexture[], sources: PackSources): Map<string, PackAtlas> {
  const files = new Map(textures.map(t => [`${t.namespace}:${t.path}`, t.file]));
  const atlases = new Map<string, PackAtlas>();
  // The game has only its own atlases; others that a pack writes are never read.
  for (const [atlas, groups] of Object.entries(game)) {
    const sprites = new Map<string, Picture>();
    const filters: ((sprite: string) => boolean)[] = [];
    const directory = (folder: string, prefix: string) => {
      for (const t of textures) if (t.path.startsWith(folder)) sprites.set(`${t.namespace}:${prefix}${t.path.slice(folder.length)}`, { file: t.file });
    };
    for (const [folder, start, names] of groups) {
      // The folders of the game's atlases are looked for in every namespace.
      if (folder?.endsWith('/')) directory(folder, start);
      else if (folder !== null) {
        for (const n of names) {
          const file = files.get('minecraft:' + folder + n);
          if (file) sprites.set('minecraft:' + start + n, { file });
        }
      }
    }
    for (const source of sources.get(atlas) ?? []) read(source, sprites, filters, directory, files);
    atlases.set(atlas, { sprites, removed: sprite => filters.some(f => f(sprite)) });
  }
  return atlases;
}

/** How many textures of each namespace are in no atlas, so that no text can show them. */
export function outside(textures: PackTexture[], atlases: Map<string, PackAtlas>): Record<string, number> {
  const inside = new Set([...atlases.values()].flatMap(a => [...a.sprites.values()].map(p => (p && 'file' in p ? p.file : ''))));
  const counts: Record<string, number> = {};
  for (const t of textures) if (!inside.has(t.file)) counts[t.namespace] = (counts[t.namespace] ?? 0) + 1;
  return counts;
}

function read(source: unknown, sprites: Map<string, Picture>, filters: ((sprite: string) => boolean)[], directory: (folder: string, prefix: string) => void, files: Map<string, string>) {
  // Written by hand, so it may hold anything.
  const s = (typeof source === 'object' && source ? source : {}) as Record<string, unknown>;
  switch (text(s.type) ? s.type.replace(/^minecraft:/, '') : '') {
    case 'directory':
      if (text(s.source)) directory(folderOf(s.source), text(s.prefix) ? s.prefix : '');
      break;
    case 'single': {
      if (!text(s.resource)) break;
      const resource = full(s.resource), file = files.get(resource);
      const [namespace, path] = resource.split(':');
      if (file || namespace === 'minecraft') sprites.set(full(text(s.sprite) ? s.sprite : resource), file ? { file } : { jar: `assets/minecraft/textures/${path}.png` });
      break;
    }
    case 'unstitch':
      for (const region of list(s.regions)) {
        const sprite = (region as { sprite?: unknown } | null)?.sprite;
        if (text(sprite)) sprites.set(full(sprite), undefined);
      }
      break;
    case 'paletted_permutations':
      for (const texture of list(s.textures).filter(text)) {
        for (const name of Object.keys(s.permutations ?? {})) sprites.set(full(texture) + (text(s.separator) ? s.separator : '_') + name, undefined);
      }
      break;
    case 'filter': {
      const { namespace, path } = (s.pattern ?? {}) as { namespace?: unknown; path?: unknown };
      try {
        const matches = [namespace, path].map(p => (text(p) ? new RegExp(`^(?:${p})$`) : undefined));
        const out = (sprite: string) => sprite.split(':').every((part, i) => matches[i]?.test(part) ?? true);
        // What comes after it stays.
        for (const sprite of [...sprites.keys()]) if (out(sprite)) sprites.delete(sprite);
        filters.push(out);
      } catch { /* not an expression */ }
    }
  }
}
