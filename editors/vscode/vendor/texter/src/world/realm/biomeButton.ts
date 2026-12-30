/** The way from a biome to BiomER. */
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import type { Val } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import type { Shell } from '../webview/shell.ts';

/** Of a biome of the game it goes to a copy of it. `file`: what the data packs have of an ID; `game`: what the game has. */
export function biomeButton(shell: Shell, name: string, file: (id: string) => Val | undefined, game: (id: string) => Val | undefined, count = ''): HTMLElement | undefined {
  const id = full(name), own = file(id) != null, json = own ? undefined : game(id);
  return own || json != null ? h('button', { type: 'button', class: 'secondary textER', title: own ? id : tr('realm.copyBiomeTip', short(id)), onclick: () => shell.send(own ? { type: 'open', kind: 'biomes', id } : { type: 'copy', kind: 'biomes', id, json }) }, tr('realm.editIn', 'BiomER'), count) : undefined;
}
