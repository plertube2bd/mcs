/** The files of the game for the 3D pictures of FeaturER and StructurER: they are opened once for all tabs. */
import { GameAssets } from '../item/ext/assets.ts';
import { VERSIONS } from '../text/versions.ts';
import { LookMaker } from './feature/looks.ts';

/** The models of the blocks, by the version of the game; they are read anew after a while, as resource packs may change. */
const makers = new Map<string, { at: number; is: Promise<LookMaker>; assets: Promise<GameAssets>; close(): void }>();
/** That version of the game, or the newest one that is installed: most blocks look the same in it. */
async function installed(version: string): Promise<GameAssets> {
  const own = await GameAssets.open(version);
  if (own.installed) return own;
  for (const v of VERSIONS) { const other = v === version ? undefined : await GameAssets.open(v); if (other?.installed) { own.close(); return other; } other?.close(); }
  return own;
}
function of(version: string) {
  let m = makers.get(version);
  if (m && Date.now() - m.at > 30000) { m.close(); m = undefined; }
  if (!m) { const assets = installed(version); makers.set(version, (m = { at: Date.now(), is: assets.then((a) => new LookMaker(a)), assets, close: () => { setTimeout(() => void assets.then((a) => a.close()), 10000); } })); }
  return m;
}
export const makerFor = (version: string): Promise<LookMaker> => of(version).is;
/** The files of that game, among them its structures and tags. */
export const gameFor = (version: string): Promise<GameAssets> => of(version).assets;
