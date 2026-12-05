import type { Context } from '../src/text/completions.ts';
import { selectorsOf } from '../src/text/selectors.ts';
import { el } from './dom.ts';
import { suggest } from './suggest.ts';
import { currentVersion } from './version.ts';

/** The fields of the Score form: names on the left, objectives on the right. */
export function scoreLists(holder: HTMLInputElement, objective: HTMLInputElement, [holderRow, objectiveRow]: HTMLElement[], around: (name: string) => Context | undefined) {
  const holders = suggest(holder, { around: () => around('score.name'), list: true, always: () => selectorsOf(currentVersion()) });
  const objectives = suggest(objective, { around: () => around('score.objective'), list: true });
  return {
    body: [
      el('div', { className: 'columns' }, el('div', { className: 'column' }, holderRow, ...holders.list), el('div', { className: 'column' }, objectiveRow, ...objectives.list)),
      holders.popup, objectives.popup,
    ],
    destroy: () => {
      holders.destroy();
      objectives.destroy();
    },
  };
}
