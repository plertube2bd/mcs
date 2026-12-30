/** Block coordinates and those of chunks beside each other: what is written on one side is told on the other. */
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';
import { placeIn } from './place.ts';

const MOST = 30_000_000;
export const chunkOf = (block: number) => Math.floor(block / 16);
export function converter(): HTMLElement {
  const hint = h('small', { class: 'hint' }), field = (name: string, axis: 'X' | 'Z') => h('input', { type: 'text', inputMode: 'numeric', placeholder: axis, 'aria-label': `${name} ${axis}`, spellcheck: false });
  const block = [field('Block', 'X'), field('Block', 'Z')], chunk = [field('Chunk', 'X'), field('Chunk', 'Z')];
  const read = (f: HTMLInputElement, most: number) => { const t = f.value.trim(), v = Number(t), ok = !!t && Number.isFinite(v) && Math.abs(v) <= most; f.classList.toggle('invalid', !!t && !ok && t !== '-'); return ok ? Math.floor(v) : undefined; };
  /** Which blocks the chunk has. */
  const tell = () => { const at = chunk.map((f) => read(f, MOST / 16)); hint.textContent = at.every((v) => v !== undefined) ? tr('seed.blocks', at[0]! * 16, at[0]! * 16 + 15, at[1]! * 16, at[1]! * 16 + 15) : ''; };
  block.forEach((f, i) => { f.oninput = () => { const v = read(f, MOST); chunk[i].value = v === undefined ? '' : String(chunkOf(v)); tell(); }; });
  chunk.forEach((f, i) => { f.oninput = () => { const v = read(f, MOST / 16); block[i].value = v === undefined ? '' : String(v * 16); block[i].classList.remove('invalid'); tell(); }; });
  // What F3+C copies has both at once.
  for (const f of block) f.addEventListener('paste', (e) => { const p = placeIn(e.clipboardData?.getData('text/plain') ?? ''); if (!p) return; e.preventDefault(); [p.x, p.z].forEach((v, i) => { block[i].value = String(Math.floor(v)); block[i].dispatchEvent(new Event('input')); }); });
  return h('div', { class: 'seed-convert', title: tr('seed.convertTip') }, h('span', { class: 'hint' }, 'Block'), ...block, h('span', { class: 'hint' }, '⇄'), h('span', { class: 'hint' }, 'Chunk'), ...chunk, hint);
}
