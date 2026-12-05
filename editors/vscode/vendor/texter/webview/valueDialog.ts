import { openDialog, reject } from './dialog.ts';
import { el } from './dom.ts';
import { S } from './strings.ts';
import { suggest } from './suggest.ts';

/** Fonts of the game itself; resource packs add their own. */
const FONTS = ['minecraft:default', 'minecraft:uniform', 'minecraft:alt', 'minecraft:illageralt'];
const FONT_ID = /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/;

export interface ValueRequest {
  name: 'font' | 'insertion';
  value?: string;
  onDone(value: string): void;
  onRemove?(): void;
  onClose(): void;
}

/** The dialog of a property that is a single text. */
export function openValueDialog({ name, value, onDone, onRemove, onClose }: ValueRequest) {
  const font = name === 'font';
  const input = el('input', { type: 'text', spellcheck: false, value: value ?? '', placeholder: font ? 'minecraft:uniform' : '' });
  input.addEventListener('input', () => input.setCustomValidity(''));
  const fonts = font ? suggest(input, { always: () => FONTS, list: true }) : undefined;
  openDialog({
    title: font ? S.font : S.insertion,
    body: [
      el('label', {}, el('span', {}, font ? S.fontId : S.insertionText, el('b', { title: S.required }, ' *')), input),
      ...(fonts ? [...fonts.list, fonts.popup] : []),
    ],
    submitLabel: S.apply,
    onRemove,
    onClose: () => {
      fonts?.destroy();
      onClose();
    },
    onSubmit: () => {
      // Spaces may be wanted in the inserted text, but never in an ID.
      const result = font ? input.value.trim() : input.value;
      if (result === '' || (font && !FONT_ID.test(result))) {
        reject(input, result === '' ? S.required : S.badFont);
        return false;
      }
      onDone(result);
      return true;
    },
  });
}
