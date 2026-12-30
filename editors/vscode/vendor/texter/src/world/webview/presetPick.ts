/** The presets at the top of every editor of WorldER: the files of the game, which of them the file is now, and an empty one to begin from nothing. */
import { tr } from '../../item/core/i18n.ts';
import { clone, type Obj } from '../../item/core/value.ts';
import { h } from '../../item/webview/dom.ts';
import { preset, presetNames, presetOf, type Presets } from '../presets.ts';

/** No name of a file. */
const EMPTY = '{}';
export interface PresetHost {
  files(): Presets; version(): string;
  /** The file as it is now, and what it is to be. */
  json(): Obj; choose(json: Obj): void;
  /** What one is called; its name if this is not there. */
  label?(name: string): string;
}
/** `show`: to be called after every change; what is none of them is said to be made by the user. */
export function presetPicker(host: PresetHost) {
  // Several files of the game are the same: the one that was chosen is shown.
  let picked: string | undefined, listed = '';
  const pick = h('select', { class: 'pill', id: 'preset' }), name = h('span', {}), el = h('label', { class: 'presets' }, name, pick);
  const show = () => {
    const files = host.files(), version = host.version(), names = presetNames(files, version), of = names.join(), json = host.json();
    if (of !== listed) {
      listed = of;
      name.textContent = tr('world.preset');
      pick.setAttribute('aria-label', tr('world.preset'));
      pick.replaceChildren(h('option', { value: '', disabled: true, hidden: true }, tr('world.custom')), h('option', { value: EMPTY }, tr('world.empty')), ...names.map((n) => h('option', { value: n }, host.label?.(n) ?? n)));
    }
    pick.value = !Object.keys(json).length ? EMPTY : presetOf(files, json, version, picked) ?? '';
  };
  pick.onchange = () => { picked = pick.value; host.choose(picked === EMPTY ? {} : clone(preset(host.files(), picked, host.version())!) as Obj); show(); };
  return { el, show };
}
