import { el } from './dom.ts';
import { askImage, askList, DEFAULT_ATLAS, full, imageOf, key, namespaceOf, onSprites, spriteList, type Picked } from './sprites.ts';
import { S } from './strings.ts';

/** Choosing a sprite of the game or of an open resource pack from a searchable list. */

const GAME = 'minecraft';
const withoutNamespace = (id: string) => id.slice(id.indexOf(':') + 1);

export interface SpritePicker {
  dom: HTMLElement;
  focus(): void;
  destroy(): void;
}

export function spritePicker(initial: Picked, onPick: (picked: Picked, done: boolean) => void, onList: () => void): SpritePicker {
  let picked: Picked = { sprite: full(initial.sprite), atlas: full(initial.atlas || DEFAULT_ATLAS) };
  const search = el('input', { type: 'text', spellcheck: false, placeholder: S.searchSprites, 'aria-label': S.searchSprites, oninput: () => draw(), onkeydown: onSearchKey });
  /** The game, and each namespace of the resource packs that are open. */
  const namespace = el('select', { 'aria-label': S.namespace, title: S.namespace, onchange: () => { fillAtlases(); draw(); } });
  const atlas = el('select', { 'aria-label': S.fields.atlas, onchange: () => draw() });
  const grid = el('div', { className: 'sprites', role: 'listbox', 'aria-label': S.fields.sprite });
  const status = el('p', { className: 'note' });
  const warning = el('p', { className: 'note', hidden: true });
  const chosen = el('p', { className: 'chosen' });
  const dom = el('div', { className: 'picker' }, el('div', { className: 'spritebar' }, search, namespace, atlas), grid, status, warning, chosen);

  // Pictures are only asked for once they come into view.
  const seen = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) askImage((e.target as HTMLElement).dataset.key!);
  }, { root: grid, rootMargin: '150px' });

  function paint(cell: HTMLElement) {
    const image = imageOf(cell.dataset.key!);
    const picture = cell.firstElementChild as HTMLElement;
    if (!image) return;
    picture.style.backgroundImage = `url("${image.uri}")`;
    // The frames of an animation are stacked; show the first.
    picture.classList.toggle('animated', image.animated);
  }

  function choose(p: Picked, done: boolean) {
    picked = p;
    for (const cell of grid.children) cell.setAttribute('aria-selected', String((cell as HTMLElement).dataset.key === key(p)));
    showChosen();
    onPick(p, done);
  }
  function showChosen() {
    chosen.textContent = picked.sprite ? `${picked.sprite}  ·  ${S.fields.atlas}: ${picked.atlas}` : '';
  }

  /** Enter picks the first one found, and a second Enter confirms it. */
  function onSearchKey(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing) return;
    const first = (grid.firstElementChild as HTMLElement | null)?.dataset.key;
    if (!first || first === key(picked)) return;
    e.preventDefault();
    const [atlasName, sprite] = first.split(' ');
    choose({ sprite, atlas: atlasName }, false);
  }

  function draw() {
    seen.disconnect();
    const list = spriteList();
    if (!list) {
      status.textContent = S.loadingSprites;
      return;
    }
    const words = search.value.toLowerCase().split(/[\s_]+/).filter(Boolean);
    const found: (Picked & { rank: number })[] = [];
    for (const { atlas: name, sprites } of list.atlases) {
      if (atlas.value && atlas.value !== name) continue;
      for (const sprite of sprites) {
        if (namespaceOf(sprite) !== namespace.value) continue;
        const short = withoutNamespace(sprite);
        if (!words.every(w => short.includes(w))) continue;
        const base = short.split('/').pop()!;
        const query = words.join('_');
        // Items are what is mostly looked for.
        const rank = (base === query ? 0 : base.startsWith(query) ? 1 : 2) * 2 + (name === 'minecraft:items' ? 0 : 1);
        found.push({ sprite, atlas: name, rank });
      }
    }
    if (words.length) found.sort((a, b) => a.rank - b.rank || a.sprite.length - b.sprite.length || (a.sprite < b.sprite ? -1 : 1));
    // The one chosen comes first when nothing is searched for.
    else if (picked.sprite) found.sort((a, b) => Number(key(b) === key(picked)) - Number(key(a) === key(picked)));
    // Those of a pack are in the pack; those of the game need the game.
    const pictures = list.images || namespace.value !== GAME;
    const limit = list.limit === -1 ? found.length : list.limit;
    grid.replaceChildren(...found.slice(0, limit).map(p => {
      const short = withoutNamespace(p.sprite);
      const cell = el('button', {
        type: 'button', className: 'sprite', role: 'option', title: `${p.sprite}\n${p.atlas}`, 'data-key': key(p), 'aria-selected': String(key(p) === key(picked)),
        onclick: () => choose({ sprite: p.sprite, atlas: p.atlas }, false),
        ondblclick: () => choose({ sprite: p.sprite, atlas: p.atlas }, true),
      }, el('span', { className: 'picture' }), el('span', { className: 'name' }, short.split('/').pop()!));
      paint(cell);
      if (pictures) seen.observe(cell);
      return cell;
    }));
    grid.scrollTop = 0;
    grid.classList.toggle('names', !pictures);
    const count = found.length > limit ? S.spritesMore.replace('{0}', String(limit)).replace('{1}', String(found.length)) : S.spritesFound.replace('{0}', String(found.length));
    const unused = namespace.value !== GAME && list.outside[namespace.value];
    warning.textContent = unused ? S.outsideAtlases.replace('{0}', String(unused)) : '';
    warning.hidden = !unused;
    status.textContent = pictures ? count : `${count} ${S.noSpriteImages}`;
  }

  function fill() {
    const list = spriteList();
    if (!list) return;
    const packs = new Set(list.atlases.flatMap(a => a.sprites.map(namespaceOf)));
    for (const n of Object.keys(list.outside)) packs.add(n);
    packs.delete(GAME);
    // The list may come again with other packs open.
    const before = namespace.value || (picked.sprite ? namespaceOf(picked.sprite) : GAME);
    namespace.replaceChildren(el('option', { value: GAME }, GAME + ':'), ...[...packs].sort().map(n => el('option', { value: n }, n + ':')));
    namespace.value = packs.has(before) ? before : GAME;
    fillAtlases();
  }

  /** Those that have sprites of the namespace. */
  function fillAtlases() {
    const before = atlas.value;
    const counts = (spriteList()?.atlases ?? []).map(a => ({ atlas: a.atlas, count: a.sprites.filter(s => namespaceOf(s) === namespace.value).length })).filter(a => a.count);
    atlas.replaceChildren(el('option', { value: '' }, S.allAtlases), ...counts.map(a => el('option', { value: a.atlas }, `${a.atlas.replace('minecraft:', '')} (${a.count})`)));
    atlas.value = counts.some(a => a.atlas === before) ? before : '';
  }

  const stop = onSprites(what => {
    if (what === 'list') {
      fill();
      draw();
      onList();
    } else {
      for (const cell of grid.children) paint(cell as HTMLElement);
    }
  });
  fill();
  draw();
  showChosen();
  // Asked for each time: the version or the installed game may have changed.
  askList(true);

  return {
    dom,
    focus: () => search.focus(),
    destroy() {
      stop();
      seen.disconnect();
    },
  };
}
