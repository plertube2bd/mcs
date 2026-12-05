import { LATEST, supports, type Feature } from '../src/text/versions.ts';

/** The Minecraft version that is being written for. */

let version = LATEST;
let types: Set<string> | undefined;
let keys: string[] = [];

/** What the version has, for checking what is written. */
export function setDefinitions(entityTypes: string[], keybinds: string[]) {
  types = new Set(entityTypes);
  keys = keybinds;
}
export const entityTypes = () => types;
export const keybindsOf = () => keys;
const listeners = new Set<() => void>();

export const currentVersion = () => version;
export const has = (feature: Feature) => supports(version, feature);

export function setVersion(to: string) {
  if (to === version) {
    // The rest may have come along anew.
    for (const l of [...listeners]) l();
    return;
  }
  version = to;
  for (const l of [...listeners]) l();
}

export function onVersion(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
