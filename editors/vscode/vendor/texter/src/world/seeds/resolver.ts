/** Coordinate ResolvER: blocks that are turned by their place are drawn as they lie in the game, and the places where they lie so are looked for. */
import { tr } from '../../item/core/i18n.ts';
import { full, short } from '../../item/core/data.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { Shelf } from '../feature/view.ts';
import type { Looks } from '../feature/looks.ts';
import { icon } from '../webview/icons.ts';
import { copyButton } from './copy.ts';
import { ARROWS, pixelsOf, textureOf, WIDE } from './arrows.ts';
import { cellsOf, grayOf, type Texture } from './shot.ts';
import { shotView } from './shotView.ts';
import { bitsIn, cluesOf, EDGE, fitsAt, isOld, looksOf, placesIn, readArrows, SIDES, TURNING, turned, VIEW, type Cell, type Clue, type Hit, type Range, type Side } from './turns.ts';

export interface Resolved { cells: Cell[]; block: string; side: Side; layer: number; x: number; z: number; radius: number; low: number; high: number; /** Whether it is not known where north is. */ lost: boolean; /** Whether the game has the resource pack with the arrows. */ arrows: boolean; /** Between which columns and rows blocks can be put down on each side. */ frames?: Partial<Record<Side, number[]>> }
export const EMPTY: Resolved = { cells: [], block: 'minecraft:grass_block', side: 'up', layer: 0, x: 0, z: 0, radius: 10000, low: 60, high: 80, lost: false, arrows: true };
interface Page {
  state: Resolved; save(): void; version(): string; post(m: unknown): void; worker(): Worker;
  button(cls: string, name: string, onclick: () => void, ...content: (Node | string)[]): HTMLButtonElement;
  science(v: number): string; lasting(s: number): string; countdown(): (left?: number) => string;
}
/** So many are kept, to be held against what is added; and so many are shown. */
const KEPT = 200_000, SHOWN = 200;
const CULL: Record<Side, number> = { up: 0, down: 1, east: 2, west: 3, south: 4, north: 5 }, SIZE = 58;

export function resolver(p: Page) {
  const { state, button } = p, shelf = new Shelf(), threads = () => workers.length || Math.max(1, Math.min(16, (navigator.hardwareConcurrency || 4) - 2));
  let workers: Worker[] = [], run = 0, running = false, busy = 0, done = 0, total = 0, began = 0, lasted = 0, trouble = '', hits: Hit[] = [], many = 0, chosen: Hit | undefined, later: ReturnType<typeof setTimeout> | undefined;
  /** What the last search found, once all of it was looked through: blocks that are added later are held against this. */
  let whole: { cells: Cell[]; by: string; hits: Hit[] } | undefined;
  let pace = 1e8;
  try { const v = Number(localStorage.getItem('turns.pace')); if (v > 0) pace = v; } catch { /* The usual one then. */ }
  const ways = () => (state.lost ? [0, 1, 2, 3] : [0]), clues = (cells = state.cells): Clue[][] | undefined => { const all = ways().map((n) => cluesOf(turned(cells, n))); return all.every((c) => c) ? all as Clue[][] : undefined; };
  /** All places are told from the first block that was put down. */
  const based = (): Cell[] => { const [b] = state.cells; return b ? state.cells.map((c) => ({ ...c, x: c.x - b.x, y: c.y - b.y, z: c.z - b.z })) : []; };
  const range = (): Range => ({ x: state.x, z: state.z, radius: state.radius, low: Math.min(state.low, state.high), high: Math.max(state.low, state.high) }), rangeKey = () => JSON.stringify([range(), state.lost, isOld(p.version())]);
  const keyOf = (c: { x: number; y: number; z: number; side: Side }) => `${c.side} ${c.x} ${c.y} ${c.z}`;

  // ---- what is drawn -----------------------------------------------------------------------------------------

  const grid = h('div', { class: 'turn-grid' }), sides = h('div', { class: 'segments', role: 'radiogroup' }), layer = h('span', { class: 'layer-number' }), note = h('small', { class: 'hint' }), warn = h('small', { class: 'hint warn' });
  const at = (c: number, r: number): [number, number, number] => { const { right, down, out } = VIEW[state.side]; return [0, 1, 2].map((i) => right[i] * c + down[i] * r + out[i] * state.layer + 0) as [number, number, number]; };
  const flat = (c: Cell): [number, number, number] => { const { right, down, out } = VIEW[state.side], d = (v: readonly number[]) => v[0] * c.x + v[1] * c.y + v[2] * c.z; return [d(right), d(down), d(out)]; };
  const styleOf = (look: number, size: number) => `width: ${size}px; height: ${size}px; transform: rotate(${(look % 4) * 90}deg)${look > 3 ? ' scaleX(-1)' : ''}`;
  /** The texture of a block as it is seen, of the resource pack or of the game, there with an arrow to where its top is. */
  function picture(block: string, side: Side, look: number, size = SIZE): HTMLElement {
    if (state.arrows) {
      const c = h('canvas', { width: WIDE, height: WIDE }), g = c.getContext('2d')!, t = textureOf(block, side);
      g.putImageData(new ImageData(pixelsOf(t), WIDE, WIDE), 0, 0);
      if (ARROWS[t].gray) { g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgb(145 189 89)'; g.fillRect(0, 0, WIDE, WIDE); }
      c.style.cssText = styleOf(look, size);
      return h('span', { class: 'turn-look' }, c);
    }
    const c = h('canvas', { width: 16, height: 16 }), g = c.getContext('2d')!, i = shelf.quads.has(block) ? shelf.icon({ id: block }, CULL[side]) : undefined;
    if (i) {
      g.drawImage(shelf.sheet, i.x, i.y, 16, 16, 0, 0, 16, 16);
      if (i.tint) { g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${i.tint.map((x) => Math.round(x * 255)).join()})`; g.fillRect(0, 0, 16, 16); }
    }
    c.style.cssText = styleOf(look, size);
    return h('span', { class: 'turn-look' }, c, Object.assign(h('span', { class: 'arrow' }, look > 3 ? '↿' : '↑'), { style: `transform: rotate(${(look % 4) * 90}deg)` }));
  }
  const turnTo = (key: string, look: number | undefined, place?: [number, number, number]) => {
    const i = state.cells.findIndex((c) => keyOf(c) === key);
    if (look === undefined) { if (i >= 0) state.cells.splice(i, 1); } else if (i >= 0) state.cells[i] = { ...state.cells[i], look }; else if (place) { const [x, y, z] = place; state.cells.push({ x, y, z, block: state.block, side: state.side, look }); }
    changed();
    grid.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
  };
  /** Where a block is, on its middle: once there is only one place. */
  const placeOn = (text: string) => { const all = text.split(' '); return h('span', { class: `turn-place${all.some((v) => v.length > 6) ? ' long' : ''}` }, ...all.map((v) => h('span', {}, v))); };
  /** At the edge there are no blocks yet: a column or a row is added on that side, and both at a corner. */
  const edgeCell = (dc: number, dr: number, frame: number[]) => h('button', { type: 'button', class: 'turn-cell more', 'data-more': `${dc} ${dr}`, title: tr('seed.turnWider'), 'aria-label': tr('seed.turnWider'), onclick: () => {
    if (dc) frame[dc < 0 ? 0 : 1] += dc;
    if (dr) frame[dr < 0 ? 2 : 3] += dr;
    p.save(); drawGrid();
  } }, '+');
  function drawGrid() {
    const here = state.cells.filter((c) => c.side === state.side && flat(c)[2] === state.layer), by = new Map(here.map((c) => [keyOf(c), c])), all = state.cells.filter((c) => c.side === state.side).map(flat);
    // Blocks are put down within the frame, which is never smaller than what is there; the cells around it make it larger.
    const f = (state.frames ??= {}), was = f[state.side] ?? (all.length ? [all[0][0], all[0][0] + 1, all[0][1], all[0][1] + 1] : [1, 2, 1, 2]), frame = f[state.side] = [Math.min(was[0], ...all.map((a) => a[0])), Math.max(was[1], ...all.map((a) => a[0])), Math.min(was[2], ...all.map((a) => a[1])), Math.max(was[3], ...all.map((a) => a[1]))];
    const [c0, c1, r0, r1] = [frame[0] - 1, frame[1] + 1, frame[2] - 1, frame[3] + 1];
    const own = looksOf(state.block, state.side), names = labels(), only = !!whole && many === 1 && !!chosen, focused = grid.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined, out: HTMLElement[] = [h('span', {})];
    for (let c = c0; c <= c1; c++) out.push(h('small', { class: 'edge' }, names.column(c, r0)));
    for (let r = r0; r <= r1; r++) {
      out.push(h('small', { class: 'edge' }, names.row(c0, r)));
      for (let c = c0; c <= c1; c++) {
        if (c === c0 || c === c1 || r === r0 || r === r1) { out.push(edgeCell(c === c0 ? -1 : c === c1 ? 1 : 0, r === r0 ? -1 : r === r1 ? 1 : 0, frame)); continue; }
        const place = at(c, r), key = keyOf({ x: place[0], y: place[1], z: place[2], side: state.side }), cell = by.get(key), looks = cell ? looksOf(cell.block, cell.side) : own, first = state.cells[0], base = !!cell && !!first && keyOf(first) === key;
        const b = h('button', { type: 'button', class: `turn-cell${cell ? ' set' : ''}${base ? ' base' : ''}`, 'data-key': key, disabled: !cell && !own.length, title: cell ? `${short(cell.block)}${base ? ' · ' + tr('seed.turnBase') : ''}${chosen ? '\n' + names.whole(cell) : ''}` : '', 'aria-label': cell ? `${short(cell.block)} ${'↑→↓←'[cell.look % 4]}` : '+',
          onclick: () => { if (!cell) { turnTo(key, own[0]?.look, place); return; } turnTo(key, looks[(looks.findIndex((l) => l.look === cell.look) + 1) % looks.length].look); },
          oncontextmenu: (e: Event) => { e.preventDefault(); if (cell) turnTo(key, undefined); },
          onkeydown: (e: KeyboardEvent) => {
            const arrow = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(e.key);
            if ((e.key === 'Delete' || e.key === 'Backspace') && cell) { e.preventDefault(); turnTo(key, undefined); }
            if (arrow >= 0) { e.preventDefault(); const to = looks.find((l) => l.look === arrow); if (to) turnTo(key, to.look, place); }
          } }, ...(cell ? [picture(cell.block, cell.side, cell.look), ...(only ? [placeOn(names.whole(cell))] : [])] : ['+']));
        out.push(b);
      }
    }
    grid.style.gridTemplateColumns = `auto repeat(${c1 - c0 + 1}, ${SIZE}px)`;
    grid.replaceChildren(...out);
    if (focused) grid.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
    grid.dataset.top = !state.lost && (state.side === 'up' || state.side === 'down') ? 'N' : '';
    note.textContent = own.length ? '' : tr('seed.turnSame', short(state.block));
  }
  /** Where the columns and rows are in the world, once a place is chosen. */
  function labels() {
    const [b] = state.cells, real = (x: number, y: number, z: number): [number, number, number] | undefined => { if (!chosen || !b) return undefined; let [a, c] = [x - b.x, z - b.z]; for (let n = 0; n < chosen.way; n++) [a, c] = [-c, a]; return [chosen.x + a, chosen.y + y - b.y, chosen.z + c]; };
    const axis = (v: readonly number[]) => v.findIndex((x) => x), name = (i: number, c: number, r: number) => { const is = real(...at(c, r)); if (!is) return ''; const k = chosen!.way % 2 && i !== 1 ? 2 - i : i; return `${'XYZ'[k]} ${is[k]}`; };
    return { column: (c: number, r: number) => name(axis(VIEW[state.side].right), c, r), row: (c: number, r: number) => name(axis(VIEW[state.side].down), c, r), whole: (c: Cell) => real(c.x, c.y, c.z)?.join(' ') ?? '' };
  }
  /** The texture of the game in shades of gray, as it is held against a screenshot. */
  function grayTexture(): Texture | undefined {
    const i = shelf.quads.has(state.block) ? shelf.icon({ id: state.block }, CULL[state.side]) : undefined;
    if (!i) return undefined;
    const c = h('canvas', { width: 16, height: 16 }), g = c.getContext('2d')!;
    g.drawImage(shelf.sheet, i.x, i.y, 16, 16, 0, 0, 16, 16);
    return { size: 16, data: grayOf(g.getImageData(0, 0, 16, 16).data, 16, 16).data };
  }
  const shot = shotView({
    worker: p.worker, wanted: () => ({ block: state.block, side: state.side, arrows: state.arrows, ...(state.arrows ? {} : { texture: grayTexture() }) }),
    take(told, top) {
      const ground = state.side === 'up' || state.side === 'down';
      Object.assign(state, { block: told.block, layer: 0, lost: ground && top === undefined, cells: cellsOf(told, state.side, top), frames: {} });
      lost.checked = state.lost;
      changed();
    },
  });
  const block = h('div', { class: 'turn-block' }), pickBlock = () => block.replaceChildren(state.arrows || shelf.quads.has(state.block) ? picture(state.block, state.side, 0, 30) : h('span', {}), combo(state.block, () => TURNING.map((value) => ({ value })), { 'aria-label': tr('seed.turnBlock'), onvalue: (t, sure) => { const id = full(t.trim()); if (id === state.block || !TURNING.includes(id) || (!sure && !t.includes(':'))) return; state.block = id; p.save(); draw(); } }));
  const kinds = h('div', { class: 'turn-tools' });
  function draw() {
    pickBlock();
    kinds.replaceChildren(h('div', { class: 'segments', role: 'radiogroup' }, ...([[true, tr('seed.turnArrows')], [false, tr('seed.turnGame')]] as const).map(([v, text]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === state.arrows), 'data-arrows': String(v), onclick: () => { state.arrows = v; p.save(); draw(); } }, text))), ...(state.arrows ? [h('button', { type: 'button', class: 'secondary', title: tr('seed.turnPackTip'), onclick: () => p.post({ type: 'arrowPack', version: p.version() }) }, tr('seed.turnPack'))] : [h('button', { type: 'button', class: 'secondary', title: tr('seed.turnPromptTip'), onclick: () => p.post({ type: 'arrowPrompt', version: p.version() }) }, tr('seed.turnPrompt'))]), shot.button());
    sides.replaceChildren(...SIDES.map((k) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === state.side), 'data-side': k, onclick: () => { state.side = k; state.layer = 0; p.save(); draw(); } }, tr(`seed.side.${k}`))));
    layer.textContent = String(state.layer);
    drawGrid();
    tell();
    shot.follow();
  }

  // ---- the search --------------------------------------------------------------------------------------------

  const go = h('button', { type: 'button', class: 'primary seed-go', onclick: () => (running ? stop() : start()) }), load = h('div', { class: 'seed-load' }), part = h('strong', {}), about = h('small', { class: 'hint' }), bar = h('i', {}), facts = h('div', { class: 'load-facts' });
  load.append(h('div', { class: 'load-head' }, part, about), h('div', { class: 'track' }, bar), facts);
  function stop() { run++; if (running) lasted = performance.now() - began; running = false; for (const w of workers) w.postMessage({ type: 'stop' }); draw(); show(); }
  function start() {
    const cells = based(), own = ways().map((n) => cluesOf(turned(cells, n)));
    if (!cells.length || own.some((c) => !c?.length)) return;
    if (!workers.length) workers = Array.from({ length: threads() }, () => { const w = p.worker(); w.onmessage = ({ data }) => take(data); w.onerror = (e) => { trouble = e.message; stop(); }; return w; });
    run++; hits = []; many = 0; chosen = undefined; whole = undefined; done = 0; trouble = ''; running = true; began = performance.now(); busy = workers.length; total = placesIn(range()) * own.length;
    asked = { cells: [...state.cells], by: rangeKey() };
    workers.forEach((w, i) => w.postMessage({ type: 'places', run, asked: { clues: own, range: range(), old: isOld(p.version()) }, part: i, parts: workers.length }));
    drawGrid(); tell(); show();
  }
  const remain = p.countdown();
  let asked: { cells: Cell[]; by: string } | undefined;
  function take(m: { run: number; done: number; hits: Hit[]; over?: boolean; error?: string }) {
    if (m.run !== run || !running) return;
    if (m.error) { trouble = m.error; stop(); return; }
    done += m.done; many += m.hits.length;
    if (hits.length < KEPT) for (const v of m.hits) hits.push(v);
    if (m.over && !--busy) {
      running = false; lasted = performance.now() - began;
      if (lasted > 700) { pace = done / (lasted / 1000) / workers.length; try { localStorage.setItem('turns.pace', String(pace)); } catch { /* Only for now then. */ } }
      near(); if (many <= KEPT && hits.length === many) whole = { ...asked!, hits };
      if (hits.length === 1) [chosen] = hits;
      drawGrid(); tell(); show();
      return;
    }
    if (!soon) soon = setTimeout(() => { soon = undefined; tell(); show(); }, 150);
  }
  let soon: ReturnType<typeof setTimeout> | undefined;
  const near = () => { hits = hits.slice(0, KEPT).sort((a, b) => (a.x - state.x) ** 2 + (a.z - state.z) ** 2 - ((b.x - state.x) ** 2 + (b.z - state.z) ** 2)); };
  const seconds = () => (placesIn(range()) * ways().length) / (pace * threads());
  /** With one more block, what was found is held against it; what is quick to look for is looked for at once. */
  function changed() {
    p.save();
    if (running) stop();
    const same = whole && whole.by === rangeKey() && state.cells.length >= whole.cells.length && whole.cells.every((c, i) => JSON.stringify(c) === JSON.stringify(state.cells[i]));
    if (same) {
      const cells = based(), own = ways().map((n) => cluesOf(turned(cells, n))), old = isOld(p.version());
      hits = own.some((c) => !c) ? [] : whole!.hits.filter((v) => fitsAt(own[v.way]!, v.x, v.y, v.z, old));
      many = hits.length;
      chosen = hits.length === 1 ? hits[0] : hits.find((v) => v === chosen);
    } else { hits = []; many = 0; chosen = undefined; whole = undefined; done = 0; clearTimeout(later); if (state.cells.length > 3 && seconds() < 8 && left() < KEPT / 4) later = setTimeout(start, 350); }
    draw(); show();
  }
  /** How many places there may be with these blocks. */
  const left = () => { const own = clues(); return own ? (placesIn(range()) * ways().length) / 2 ** bitsIn(own[0]) : 0; };
  function tell() {
    const own = clues(), bits = own ? bitsIn(own[0]) : 0, all = placesIn(range()) * ways().length, time = seconds(), took = (running ? performance.now() - began : lasted) / 1000, share = whole ? 1 : total ? Math.min(1, done / total) : 0, speed = done && took > 0.3 ? done / took : pace * threads();
    warn.textContent = trouble || (own ? '' : tr('seed.turnNever'));
    go.textContent = running ? tr('seed.stop') : tr('seed.start');
    go.classList.toggle('running', running);
    go.disabled = !running && (!own || !state.cells.length || !all);
    part.textContent = `${(share * 100).toFixed(share && share < 0.1 ? 2 : share < 1 ? 1 : 0)}%`;
    about.textContent = tr('seed.turnBits', bits.toFixed(bits % 1 ? 1 : 0), p.science(left() < 10 ? Math.round(left() * 100) / 100 : left()));
    bar.style.width = `${share * 100}%`;
    const cell = (name: string, value: string) => h('div', {}, h('small', {}, name), h('span', {}, value));
    facts.replaceChildren(cell(tr('seed.turnCounted'), `${p.science(whole ? all : done)} / ${p.science(all)}`), cell(tr('seed.pace'), tr('seed.perSecond', p.science(speed))), running ? cell(tr('seed.remain'), remain(share > 0.002 && took > 3 ? (took * (1 - share)) / share : time * (1 - share))) : cell(tr('seed.longest'), whole ? tr('seed.finished') : p.lasting(time)));
    if (!running) remain();
  }

  // ---- what was found ----------------------------------------------------------------------------------------

  const count = h('h2', {}), rows = h('div', { class: 'seed-rows' }), listed = new Map<string, HTMLElement>(), none = h('p', { class: 'hint' });
  function show() {
    count.textContent = `${tr('seed.turnFound')} ${many.toLocaleString('en-US')}`;
    none.textContent = running || many ? (many > SHOWN ? tr('seed.turnMore', SHOWN) : '') : whole ? tr('seed.turnNone') : state.cells.length ? '' : tr('seed.turnFirst');
    none.classList.toggle('warn', !!whole && !many);
    const tops = ['north', 'east', 'south', 'west'] as const;
    const now = hits.slice(0, SHOWN).map((v) => {
      const key = `${v.x} ${v.y} ${v.z} ${v.way} ${state.lost}`, row = listed.get(key) ?? h('div', { class: 'seed-result' }, h('button', { type: 'button', class: 'seed-number', 'data-place': `${v.x} ${v.y} ${v.z}`, onclick: () => { chosen = hits.find((x) => x.x === v.x && x.y === v.y && x.z === v.z && x.way === v.way); drawGrid(); show(); } }, h('strong', {}, `${v.x}  ${v.y}  ${v.z}`), h('small', {}, `Chunk ${v.x >> 4}, ${v.z >> 4}`, state.lost ? ` · ${tr('seed.turnTop', tr(`seed.side.${tops[v.way]}`))}` : '')),
      copyButton(p.post, `/tp @s ${v.x} ${v.y + 1} ${v.z}`));
      listed.set(key, row);
      row.classList.toggle('chosen', v === chosen);
      return row;
    });
    // A row stays as long as its place does: a button that is made anew while it is pressed is never clicked.
    if (rows.childElementCount !== now.length || now.some((el, n) => el !== rows.children[n])) rows.replaceChildren(...now);
    for (const [key, el] of listed) if (!el.isConnected && listed.size > 2 * SHOWN) listed.delete(key);
  }

  const number = (name: string, tip: string, key: 'x' | 'z' | 'radius' | 'low' | 'high', low: number, high: number) => { const f = h('input', { type: 'text', inputMode: 'numeric', value: String(state[key]), 'aria-label': name, oninput: () => { const v = Number(f.value), ok = !!f.value.trim() && Number.isInteger(v) && v >= low && v <= high; f.classList.toggle('invalid', !ok); if (ok) { state[key] = v; changed(); } } }); return h('label', { class: 'field-of', title: tip }, name, f); };
  const lost = h('input', { type: 'checkbox', checked: state.lost, onchange: () => { state.lost = lost.checked; changed(); } });
  const step = (by: number) => button('icon', by > 0 ? tr('seed.layerNext') : tr('seed.layerBefore'), () => { state.layer += by; p.save(); draw(); }, by > 0 ? '+' : '−');
  /** The answer of an AI, or arrows alone, are put down in place of what is there as soon as they are pasted. */
  const answer = h('textarea', { class: 'turn-answer', rows: 2, spellcheck: false, placeholder: tr('seed.turnPaste'), title: tr('seed.turnPasteTip'), 'aria-label': tr('seed.turnPaste'), oninput: () => {
    const is = readArrows(answer.value, state.block, state.side);
    answer.classList.toggle('invalid', !is && !!answer.value.trim());
    if (!is) { warn.textContent = answer.value.trim() ? tr('seed.turnPasteNone') : ''; return; }
    answer.value = '';
    Object.assign(state, { block: is.block, side: is.side, layer: 0, lost: is.lost, cells: is.cells, frames: {} });
    lost.checked = is.lost;
    changed();
  } });
  const left_ = h('section', { class: 'turn-left' },
    h('h2', {}, tr('seed.turnTitle')), kinds, shot.file, shot.el, answer, h('div', { class: 'turn-tools' }, block, h('span', { class: 'field-of' }, tr('seed.layer'), step(-1), layer, step(1)), button('icon', tr('seed.turnClear'), () => { state.cells.length = 0; state.frames = {}; state.layer = 0; changed(); }, icon('trash'))),
    sides, h('div', { class: 'turn-scroll' }, grid), note, warn, h('small', { class: 'hint' }, tr('seed.turnTip')),
    h('label', { class: 'round-check', title: tr('seed.turnLostTip') }, lost, tr('seed.turnLost')),
    h('div', { class: 'seed-place turn-range' }, number('X', tr('seed.turnMiddle'), 'x', -EDGE, EDGE), number('Z', tr('seed.turnMiddle'), 'z', -EDGE, EDGE), number(tr('seed.radius'), tr('seed.radiusBlocks'), 'radius', 0, 2 * EDGE), h('span', { class: 'field-of' }, number('Y', tr('seed.turnHeights'), 'low', -2032, 2031), '~', number('', tr('seed.turnHeights'), 'high', -2032, 2031)), go), load);
  const el = h('div', { id: 'resolver' }, left_, h('section', { class: 'seed-results' }, h('div', { class: 'seed-head' }, count), none, rows));
  shot.on(el);
  const ask = () => p.post({ type: 'looks', version: p.version(), blocks: TURNING.map((id) => ({ id })) });
  return { el, begin() { ask(); draw(); show(); }, renew() { ask(); changed(); }, rest() { if (running) stop(); }, looks(m: Looks) { void shelf.add(m).then(draw); } };
}
