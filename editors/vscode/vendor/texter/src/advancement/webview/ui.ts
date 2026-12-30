/** Small helpers for building the page. */
import { t } from '../core/texts.ts';
import { vscode as host } from '../../../webview/host.ts';
import { suggest } from '../../../webview/suggest.ts';
export { setTexts, t, tr } from '../core/texts.ts';

/** The extension; the completions of TextER use it too, and it can be acquired only once. */
export const vscode = host as unknown as { postMessage(m: unknown): void; setState(s: unknown): void; getState(): unknown };


type Attrs = Record<string, string | number | boolean | undefined | ((e: any) => void)>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v);
    else if (k === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = Boolean(v);
    else if (k === 'list' && el instanceof HTMLInputElement) completeIds(el, String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/**
 * A list of IDs that inputs complete from (`list` of h): the extension keeps it, and answers as it answers the
 * other editors. Sent again only when it changed.
 */
const sent = new Map<string, string>();
export function datalist(name: string, ids: string[]): string {
  const all = ids.join('\n');
  if (sent.get(name) !== all) {
    sent.set(name, all);
    vscode.postMessage({ type: 'ids', name, ids });
  }
  return name;
}

/** Completions below the input while it has the focus; its popup is not left behind when the input goes. */
function completeIds(input: HTMLInputElement, list: string) {
  const { popup } = suggest(input, { around: () => ({ type: 'advancementIds', list }) });
  // In the dialog of a form, as a dialog is above everything else in the page.
  input.addEventListener('focus', () => { if (!popup.isConnected) (input.closest('dialog') ?? document.body).append(popup); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) popup.remove(); }, 0));
}

/** Asks for a line of text in a dialog; resolves to undefined when cancelled. */
export function ask(title: string, value: string, check?: (v: string) => string | undefined): Promise<string | undefined> {
  return new Promise(resolve => {
    const input = h('input', { type: 'text', value, spellcheck: 'false' });
    const problem = h('p', { class: 'problem' });
    const ok = h('button', { class: 'primary', type: 'submit' }, t('advancement.ok'));
    const dialog = h('dialog', {},
      h('form', { method: 'dialog' },
        h('h2', {}, title), input, problem,
        h('div', { class: 'buttons' }, h('button', { class: 'secondary', type: 'button', onclick: () => dialog.close() }, t('advancement.cancel')), ok)));
    let result: string | undefined;
    const validate = () => {
      const p = check?.(input.value.trim());
      problem.textContent = p ?? '';
      ok.disabled = !!p;
      return !p;
    };
    input.addEventListener('input', validate);
    dialog.querySelector('form')!.addEventListener('submit', e => {
      if (!validate()) { e.preventDefault(); return; }
      result = input.value.trim();
      // At once: the close event comes later, after what is clicked next.
      resolve(result);
    });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    validate();
    input.select();
  });
}

export interface MenuItem { label: string; run: () => void; disabled?: boolean; danger?: boolean }

let openMenu: HTMLElement | undefined;
export function closeMenu() { openMenu?.remove(); openMenu = undefined; }
export function menu(x: number, y: number, items: (MenuItem | '-')[]) {
  const el = h('div', { class: 'menu', role: 'menu' }, items.map(i => i === '-' ? h('div', { class: 'sep' }) : h('button', {
    class: 'menuitem' + (i.danger ? ' danger' : ''), role: 'menuitem', disabled: i.disabled,
    onclick: () => { closeMenu(); i.run(); },
  }, i.label)));
  popup(x, y, el);
  (el.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
}

/** Shows a floating element at a point, kept inside the window; closed by a click elsewhere or Esc. */
export function popup(x: number, y: number, el: HTMLElement) {
  closeMenu();
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
  el.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
  openMenu = el;
}
addEventListener('pointerdown', e => { if (openMenu && !openMenu.contains(e.target as Node)) closeMenu(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
addEventListener('blur', closeMenu);

/**
 * A warning in a bar at the top, as the recipe editor shows its problems: red for what cannot be done, yellow
 * for what was done otherwise. It goes at the next click or key outside it.
 */
export function warn(text: string, kind: 'error' | 'warning' = 'error') {
  let el = document.querySelector<HTMLElement>('.warnbar');
  if (!el) {
    el = h('div', { class: 'warnbar', role: 'alert' });
    const at = document.querySelector('.toolbar');
    if (at) at.after(el); else document.body.prepend(el);
  }
  el.textContent = text;
  el.className = 'warnbar ' + kind;
  el.hidden = false;
  const bar = el;
  // From the next action on (not the one that showed it).
  setTimeout(() => {
    const away = (e: Event) => {
      if (bar.contains(e.target as Node)) return;
      bar.hidden = true;
      removeEventListener('pointerdown', away, true);
      removeEventListener('keydown', away, true);
    };
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', away, true);
  }, 0);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string) {
  let el = document.querySelector<HTMLElement>('.toast');
  if (!el) { el = h('div', { class: 'toast', role: 'status' }); document.body.append(el); }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el!.hidden = true; }, 2600);
}

/** Whether keys go to a field rather than to the graph. */
export const typing = (e: Event) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};
