/** The field of the formula: text, in which what is in brackets is a capsule, as in ComputER. */
import { h } from '../../item/webview/dom.ts';
import { writtenField } from '../../item/webview/undo.ts';

export interface FormulaField {
  el: HTMLElement;
  /** The formula as text, with its brackets. */
  value: string;
  /** The places in the text that are selected. */
  selection(): [number, number];
  select(from: number, to?: number): void;
  /** Puts text in place of what is selected, with the cursor `back` letters before its end. */
  insert(text: string, back?: number): void;
}
/** `look`: how a capsule is shown, by what is in its brackets. */
export function formulaField(look: (name: string) => { text: string; title: string; bad: boolean }, on: { input(): void; /** `index`: which of the capsules it is. */ open(name: string, index: number): void }): FormulaField {
  const el = h('div', { class: 'formula', contentEditable: 'true', spellcheck: false, role: 'textbox', 'aria-multiline': 'true', tabIndex: 0 });
  const written = (n: Node): string => (n instanceof HTMLElement && n.dataset.name !== undefined ? `[${n.dataset.name}]` : n.nodeType === Node.TEXT_NODE ? n.nodeValue!.replace(/\u00a0/g, ' ') : [...n.childNodes].map(written).join(''));
  function draw(text: string) {
    el.replaceChildren(...text.split(/(\[[^\]]+\])/).filter(Boolean).map((part) => {
      if (!/^\[[^\]]+\]$/.test(part)) return document.createTextNode(part);
      const name = part.slice(1, -1).trim(), as = look(name), pill = h('span', { class: `atom${as.bad ? ' bad' : ''}`, contentEditable: 'false', title: as.title }, as.text);
      pill.dataset.name = name;
      return pill;
    }));
    // The cursor has a place behind a capsule at the end.
    if (el.lastChild?.nodeType !== Node.TEXT_NODE) el.append(document.createTextNode(''));
  }
  function offset(node: Node, at: number): number {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.setEnd(node, at);
    return written(r.cloneContents()).length;
  }
  function selection(): [number, number] {
    const s = getSelection();
    if (!s?.rangeCount || !el.contains(s.anchorNode)) { const n = written(el).length; return [n, n]; }
    const r = s.getRangeAt(0);
    return [offset(r.startContainer, r.startOffset), offset(r.endContainer, r.endOffset)];
  }
  function place(at: number): [Node, number] {
    let before = 0;
    for (const [i, n] of [...el.childNodes].entries()) {
      const long = written(n).length;
      if (n.nodeType === Node.TEXT_NODE ? at <= before + long : at <= before) return n.nodeType === Node.TEXT_NODE ? [n, at - before] : [el, i];
      before += long;
      // Within a capsule there is no place: behind it.
      if (at < before) return [el, i + 1];
    }
    return [el, el.childNodes.length];
  }
  function select(from: number, to = from) { getSelection()?.setBaseAndExtent(...place(from), ...place(to)); }
  function insert(text: string, back = 0) {
    const [a, b] = selection(), now = written(el);
    draw(now.slice(0, a) + text + now.slice(b));
    el.focus();
    select(a + text.length - back);
    // As if it was typed.
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  /** Brackets that were just closed become a capsule. */
  function typed() {
    if ([...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE ? /\[[^\]]+\]/.test(n.nodeValue!) : (n as HTMLElement).dataset?.name === undefined)) { const [a] = selection(); draw(written(el)); select(a); }
    on.input();
  }
  let composing = false;
  el.addEventListener('compositionstart', () => { composing = true; });
  el.addEventListener('compositionend', () => { composing = false; typed(); });
  el.addEventListener('input', () => { if (!composing) typed(); });
  el.addEventListener('paste', (e) => { e.preventDefault(); insert(e.clipboardData?.getData('text/plain').replace(/\s+/g, ' ') ?? ''); });
  el.addEventListener('drop', (e) => e.preventDefault());
  for (const name of ['copy', 'cut'] as const) el.addEventListener(name, (e) => {
    const [a, b] = selection();
    if (a === b) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', written(el).slice(a, b));
    if (name === 'cut') insert('');
  });
  // As in ComputER: a click selects a capsule, two open it.
  const pillOf = (e: Event) => (e.target as Element).closest<HTMLElement>('.atom');
  el.addEventListener('click', (e) => { const p = pillOf(e); if (p && e.detail < 2 && !e.shiftKey) { const r = document.createRange(); r.selectNode(p); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); } });
  el.addEventListener('dblclick', (e) => { const p = pillOf(e); if (p) { e.preventDefault(); on.open(p.dataset.name!, [...el.querySelectorAll('.atom')].indexOf(p)); } });
  /** A click beside a capsule can put the cursor into it, where nothing can be written. */
  function leave() {
    const s = getSelection(), n = s?.isCollapsed ? s.anchorNode : null, p = (n instanceof Element ? n : n?.parentElement)?.closest('.atom');
    if (p && el.contains(p)) select(selection()[1]);
  }
  el.addEventListener('keydown', leave);
  document.addEventListener('selectionchange', () => {
    if (!composing) leave();
    const s = getSelection(), r = s?.rangeCount ? s.getRangeAt(0) : undefined;
    for (const p of el.querySelectorAll('.atom')) p.classList.toggle('chosen', !!r && !r.collapsed && el.contains(r.commonAncestorContainer) && r.intersectsNode(p));
  });
  writtenField(el, { read: () => written(el), write(text) { draw(text); select(text.length); on.input(); } });
  return { el, get value() { return written(el); }, set value(text) { draw(text); }, selection, select, insert };
}
