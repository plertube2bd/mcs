import { el } from './dom.ts';
import { S } from './strings.ts';

export interface DialogOptions {
  title: string;
  /** Shown in place of the last part of the title, such as a choice of what the dialog is for. */
  titleControl?: HTMLElement;
  body: Node[];
  submitLabel: string;
  /** Returns false to keep the dialog open. */
  onSubmit(): boolean;
  onRemove?(): void;
  onClose(): void;
}

/** The open ones; each was opened from the one before it. */
const open: { dialog: HTMLDialogElement; title: string }[] = [];

export function closeDialogs() {
  for (const { dialog } of [...open].reverse()) dialog.close();
}

/** Submits the topmost open dialog, if there is one. */
export function submitDialog(): boolean {
  // A closed one stays in the list for a moment.
  const top = open.filter(o => o.dialog.open).pop();
  if (!top) return false;
  top.dialog.querySelector('form')!.requestSubmit();
  return true;
}

export const isDialogOpen = () => open.some(o => o.dialog.open);

export function openDialog(options: DialogOptions): HTMLDialogElement {
  const form = el('form', { method: 'dialog' },
    el('h2', {}, ...[...open.filter(o => o.dialog.open).map(o => o.title + ' › ')], options.titleControl ?? options.title),
    ...options.body,
    el('div', { className: 'buttons' },
      ...(options.onRemove ? [el('button', { type: 'button', className: 'secondary remove', onclick: () => { options.onRemove!(); dialog.close(); } }, S.remove)] : []),
      el('button', { type: 'button', className: 'secondary', onclick: () => dialog.close() }, S.cancel),
      el('button', { type: 'submit', className: 'primary' }, options.submitLabel)));
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (options.onSubmit()) dialog.close();
  });
  const dialog = el('dialog', { 'aria-label': options.title }, form);
  open.push({ dialog, title: options.title });
  dialog.addEventListener('close', () => {
    dialog.remove();
    open.splice(open.findIndex(o => o.dialog === dialog), 1);
    options.onClose();
  });
  // Enter that finishes a Hangul syllable must not submit.
  dialog.addEventListener('keydown', e => { if (e.key === 'Enter' && e.isComposing) e.preventDefault(); });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function reject(input: HTMLInputElement | HTMLTextAreaElement, message: string) {
  input.setCustomValidity(message);
  input.reportValidity();
}
