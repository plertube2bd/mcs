import type { SpriteImage, SpriteList, ToTextWebview } from '../src/text/protocol.ts';
import { vscode } from './host.ts';

/** The sprites of the game and their pictures, as far as the extension has sent them. */

export interface Picked { sprite: string; atlas: string }

export const DEFAULT_ATLAS = 'minecraft:blocks';
/** Pictures asked for in one message. */
const BATCH = 100;

let list: SpriteList | undefined;
let known = new Set<string>();
let namespaces = new Set<string>();
let listAsked = false;
const images = new Map<string, SpriteImage | null>();
const asked = new Set<string>();
let queue: string[] = [];
let timer: number | undefined;
const listeners = new Set<(what: 'list' | 'images') => void>();

/** Also how the extension names a picture. */
export const key = (p: Picked) => `${p.atlas} ${p.sprite}`;
/** An identifier with its namespace. */
export const full = (id: string) => (!id || /[^:]*:/.exec(id)?.[0].length! > 1 ? id : 'minecraft:' + id.replace(/^:/, ''));

export const namespaceOf = (id: string) => id.slice(0, id.indexOf(':'));

export const spriteList = () => list;
export const imageOf = (k: string) => images.get(k);

export function onSprites(listener: (what: 'list' | 'images') => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Whether the game or an open resource pack has this sprite; undefined while that is not known, as for a pack that is not open. */
export function knows(p: Picked): boolean | undefined {
  return namespaces.has(namespaceOf(full(p.sprite))) ? known.has(key({ sprite: full(p.sprite), atlas: full(p.atlas || DEFAULT_ATLAS) })) : undefined;
}

export function askList(again: boolean) {
  if (listAsked && !again) return;
  listAsked = true;
  vscode.postMessage({ type: 'sprites' });
}

export function askImage(k: string) {
  if (asked.has(k)) return;
  asked.add(k);
  queue.push(k);
  timer ??= window.setTimeout(() => {
    timer = undefined;
    for (let i = 0; i < queue.length; i += BATCH) vscode.postMessage({ type: 'spriteImages', sprites: queue.slice(i, i + BATCH) });
    queue = [];
  }, 40);
}

export function receiveSprites(message: Extract<ToTextWebview, { type: 'sprites' | 'spriteImages' }>) {
  if (message.type === 'sprites') {
    // Pictures of another version, or ones that were missing before the game was installed.
    if (list && (list.version !== message.list.version || list.images !== message.list.images || list.revision !== message.list.revision)) {
      images.clear();
      asked.clear();
    }
    // After an update, the extension may still be the older one until VS Code is started again.
    list = { ...message.list, outside: message.list.outside ?? {} };
    known = new Set(list.atlases.flatMap(a => a.sprites.map(sprite => key({ sprite, atlas: a.atlas }))));
    namespaces = new Set(list.atlases.flatMap(a => a.sprites.map(namespaceOf)));
    for (const l of [...listeners]) l('list');
  } else {
    for (const [k, image] of Object.entries(message.images)) images.set(k, image);
    for (const l of [...listeners]) l('images');
  }
}
