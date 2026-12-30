/**
 * The tab background chosen from pictures of the game, as the Atlas of the text component editor offers
 * sprites: a search, the folders, and at most `mcsTexter.spriteLimit` pictures at once. The pictures
 * come from the installed game, and are asked for only once they come into view.
 */
import { L } from '../core/texts.ts';
import { store } from './store.ts';
import { h, t, tr, vscode } from './ui.ts';

export interface BackgroundImage { uri: string; animated: boolean }

/** Pictures by background value; null where the game has none. */
const images = new Map<string, BackgroundImage | null>();
const asked = new Set<string>();
const painters = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let waiting: string[] = [];

function ask(value: string) {
  if (asked.has(value)) return;
  asked.add(value);
  waiting.push(value);
  // Asked together, as they come into view.
  clearTimeout(timer);
  timer = setTimeout(() => { while (waiting.length) vscode.postMessage({ type: 'backgroundImages', values: waiting.splice(0, 200) }); }, 30);
}

/** The pictures the extension read. */
export function receiveBackgroundImages(found: Record<string, BackgroundImage | null>) {
  for (const [k, v] of Object.entries(found)) images.set(k, v);
  for (const p of painters) p();
}
/** The picture of a background, asked for if it is not there yet; null where the game has none. */
export function backgroundImage(value: string): BackgroundImage | null | undefined {
  if (!images.has(value)) ask(value);
  return images.get(value);
}
/** Called whenever pictures come. */
export function onBackgroundImages(listener: () => void) { painters.add(listener); }

/** Another version: other pictures. */
export function forgetBackgroundImages() { images.clear(); asked.clear(); }

const FOLDERS = ['gui/advancements/backgrounds/', 'block/', 'item/'];
/** The folder of a value in either form (minecraft:block/stone, minecraft:textures/block/stone.png). */
const restOf = (value: string) => value.replace(/^minecraft:/, '').replace(/^textures\//, '').replace(/\.png$/, '');

export function backgroundPicker(current: string, onPick: (value: string, done: boolean) => void): { dom: HTMLElement; destroy(): void } {
  let picked = current;
  const search = h('input', { type: 'text', spellcheck: 'false', class: 'bgsearch', placeholder: tr(L('advancement.searchBackgrounds')) });
  const folder = h('select', { class: 'bgfolder' },
    h('option', { value: '' }, tr(L('advancement.allFolders'))), ...FOLDERS.map(f => h('option', { value: f }, f.replace(/\/$/, ''))));
  const grid = h('div', { class: 'sprites', role: 'listbox', 'aria-label': t('advancement.background') });
  const status = h('p', { class: 'note' });
  const dom = h('div', { class: 'bgpicker' }, h('div', { class: 'spritebar' }, search, folder), grid, status);

  const seen = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) ask((e.target as HTMLElement).dataset.value!);
  }, { root: grid, rootMargin: '150px' });

  function paint(cell: HTMLElement) {
    const image = images.get(cell.dataset.value!);
    const picture = cell.firstElementChild as HTMLElement;
    if (image) { picture.style.backgroundImage = `url("${image.uri}")`; picture.classList.toggle('animated', image.animated); }
    else if (image === null) cell.classList.add('missing');
  }
  const repaint = () => { for (const cell of grid.children) paint(cell as HTMLElement); };
  painters.add(repaint);

  function choose(value: string, done: boolean) {
    picked = value;
    for (const cell of grid.children) cell.setAttribute('aria-selected', String((cell as HTMLElement).dataset.value === value));
    onPick(value, done);
  }

  function draw() {
    seen.disconnect();
    const all = store.registries.background ?? [];
    const words = search.value.toLowerCase().split(/[\s_/:]+/).filter(Boolean);
    const found = all.filter(v => {
      const rest = restOf(v);
      return (!folder.value || rest.startsWith(folder.value)) && words.every(w => rest.includes(w));
    });
    const query = words.join('_');
    if (words.length) found.sort((a, b) => {
      const rank = (v: string) => { const base = restOf(v).split('/').pop()!; return base === query ? 0 : base.startsWith(query) ? 1 : 2; };
      return rank(a) - rank(b) || a.length - b.length || (a < b ? -1 : 1);
    });
    // What is chosen comes first while nothing is searched for.
    else found.sort((a, b) => Number(b === picked) - Number(a === picked));
    const limit = store.spriteLimit === -1 ? found.length : store.spriteLimit;
    grid.replaceChildren(...found.slice(0, limit).map(v => {
      const name = restOf(v);
      const cell = h('button', {
        type: 'button', class: 'sprite', role: 'option', title: v, 'data-value': v, 'aria-selected': String(v === picked),
        onclick: () => choose(v, false), ondblclick: () => choose(v, true),
      }, h('span', { class: 'picture' }), h('span', { class: 'name' }, name.split('/').pop()!));
      paint(cell);
      seen.observe(cell);
      return cell;
    }));
    grid.scrollTop = 0;
    const count = found.length > limit ? t('advancement.backgroundsMore', limit, found.length) : t('advancement.backgroundsFound', found.length);
    status.textContent = all.length ? count : t('advancement.noBackgrounds');
  }
  search.addEventListener('input', draw);
  folder.addEventListener('change', draw);
  // Enter takes the first one found.
  search.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const first = (grid.firstElementChild as HTMLElement | null)?.dataset.value;
    if (first) choose(first, false);
  });
  draw();
  setTimeout(() => search.focus());
  return { dom, destroy() { seen.disconnect(); painters.delete(repaint); } };
}
