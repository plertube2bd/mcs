/**
 * The background of the tab an advancement is shown in, as the work space behind the graph. A tab is drawn
 * with the background of its root: the advancement itself without a parent, else the parents are followed,
 * in the datapack, and for `minecraft:` ones that are not in it, in the game (asked of the extension). A
 * parent that is neither, or a root without a background, leaves the usual work space.
 */
import { displayOf, parentOf } from '../core/model.ts';
import { backgroundImage } from './backgroundPicker.ts';
import { store } from './store.ts';
import { vscode } from './ui.ts';

/** The background of the root of a `minecraft:` advancement of the game; null when there is none. */
const vanillaRoots = new Map<string, string | null>();
const asked = new Set<string>();

export function receiveVanillaRoot(id: string, background: string | null) {
  vanillaRoots.set(id, background);
}
/** Another version: other advancements. */
export function forgetVanillaRoots() { vanillaRoots.clear(); asked.clear(); }

/** The parents of the advancement of this window that are in the datapack, up to its root or the first that is not. */
export function packParents(): string[] {
  const out: string[] = [];
  let json = store.nodes.get(store.current)?.json;
  while (json) {
    const parent = parentOf(json);
    if (!parent || out.includes(parent) || !store.nodes.has(parent)) break;
    out.push(parent);
    json = store.nodes.get(parent)?.json;
  }
  return out;
}

/** The background of the tab of the advancement of this window, as written in its root; undefined for none (yet). */
export const tabBackgroundValue = () => backgroundOf(store.current);
/** That of the tab any advancement is in. */
export function backgroundOf(id: string): string | undefined {
  const seen = new Set<string>();
  while (!seen.has(id)) {
    seen.add(id);
    const json = store.nodes.get(id)?.json;
    if (json) {
      const parent = parentOf(json);
      if (!parent) {
        const background = displayOf(json)?.background;
        return typeof background === 'string' && background.trim() ? background.trim() : undefined;
      }
      id = parent;
      continue;
    }
    // Not in the datapack: the game's own, or nothing.
    if (!id.startsWith('minecraft:')) return undefined;
    if (vanillaRoots.has(id)) return vanillaRoots.get(id) ?? undefined;
    if (!asked.has(id)) { asked.add(id); vscode.postMessage({ type: 'vanillaRoot', id }); }
    return undefined;
  }
  // A loop of parents: no tab.
  return undefined;
}

/** The picture of the tab background, once it is there; undefined while it is not (or there is none). */
export function tabBackgroundPicture(): string | undefined {
  const value = tabBackgroundValue();
  if (!value) return undefined;
  const image = backgroundImage(value);
  // An animation is a strip of frames, which does not tile as one picture.
  return image && !image.animated ? image.uri : undefined;
}
