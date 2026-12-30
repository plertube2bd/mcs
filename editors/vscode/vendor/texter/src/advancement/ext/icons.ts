/** Item icons from the jar of the installed game. Without the game, nodes show a letter instead. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Jar } from '../../text/jar.ts';
import { gameFolder } from '../../text/sprites.ts';

/** The .minecraft folder of the text component editor (mcsTexter.minecraftFolder). */
export { gameFolder } from '../../text/sprites.ts';

const jars = new Map<string, Promise<Jar | undefined>>();
const icons = new Map<string, Promise<string | null>>();

/** The jar of a version, or of a newer or older installed one when that version is not installed. */
function jarFor(version: string): Promise<Jar | undefined> {
  let j = jars.get(version);
  if (!j) {
    j = (async () => {
      const folder = path.join(gameFolder(), 'versions');
      let names: string[] = [];
      try { names = await fs.readdir(folder); } catch { return undefined; }
      // The version itself first, then its pre-releases, then any release.
      const order = [version, ...names.filter(n => n.startsWith(version + '-')).sort().reverse(), ...names.filter(n => /^\d+(\.\d+)+$/.test(n)).sort().reverse()];
      for (const n of order) {
        try { return await Jar.open(path.join(folder, n, n + '.jar')); } catch { /* not this one */ }
      }
      return undefined;
    })();
    jars.set(version, j);
  }
  return j;
}

/** The texture of an item: its own item texture, or that of its block. */
async function load(version: string, id: string): Promise<string | null> {
  const [ns, name] = id.includes(':') ? id.split(':', 2) : ['minecraft', id];
  if (ns !== 'minecraft' || !/^[a-z0-9_./-]+$/.test(name)) return null;
  const jar = await jarFor(version);
  if (!jar) return null;
  const tries = [`item/${name}`, `block/${name}`, `block/${name}_front`, `block/${name}_side`, `block/${name}_top`, `item/${name}_00`];
  // Models may name another texture: follow the item model one step.
  try {
    const model = await jar.read(`assets/minecraft/models/item/${name}.json`);
    const tex = model && JSON.parse(model.toString('utf8'))?.textures?.layer0;
    if (typeof tex === 'string') tries.unshift(tex.replace(/^minecraft:/, ''));
  } catch { /* none */ }
  for (const t of tries) {
    try {
      const png = await jar.read(`assets/minecraft/textures/${t}.png`);
      if (png && png.length > 24 && png.readUInt32BE(0) === 0x89504e47) return 'data:image/png;base64,' + png.toString('base64');
    } catch { /* next */ }
  }
  return null;
}

export function iconFor(version: string, id: string): Promise<string | null> {
  const key = version + '|' + id;
  let p = icons.get(key);
  if (!p) { p = load(version, id).catch(() => null); icons.set(key, p); }
  return p;
}
