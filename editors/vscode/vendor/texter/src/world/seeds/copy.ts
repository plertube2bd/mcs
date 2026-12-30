/** The button that copies, as in TextER: a clipboard, which is a check mark for a moment once it is copied. */
import { checkIcon, clipboardIcon } from '../../../webview/icons.ts';
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';

let last: HTMLButtonElement | undefined;
const timers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();
export function copyButton(post: (m: { type: 'copy'; text: string }) => void, text: string | (() => string), name = tr('seed.copy')): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'copy', title: typeof text === 'string' ? `${name}\n${text}` : name, 'aria-label': name, onclick: () => { last = b; post({ type: 'copy', text: typeof text === 'string' ? text : text() }); } }, clipboardIcon());
  return b;
}
/** What was asked for is on the clipboard now. */
export function copied() {
  const b = last;
  if (!b) return;
  last = undefined;
  clearTimeout(timers.get(b));
  b.replaceChildren(checkIcon());
  timers.set(b, setTimeout(() => b.replaceChildren(clipboardIcon()), 1500));
}
