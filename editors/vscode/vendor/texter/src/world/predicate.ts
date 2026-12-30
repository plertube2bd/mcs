/** PredicatER of WorldER: the conditions of world generation that are written out in other files, on the page of PredicatER. */
import { t } from '../lang.ts';
import type { WorldEditor } from './feature.ts';

export const worldPredicates: WorldEditor = {
  kind: 'worldPredicates',
  // They have no files of their own.
  folder: '',
  page: 'predicate',
  prefix: 'predicate.',
  lens: () => '',
  openFirst: () => t('predicate.worldOpenFirst'),
  texts: () => ({ tabTitle: t('predicate.tabTitle'), removed: t('predicate.removed'), removedSave: t('predicate.removedSave'), notJson: t('predicate.notJson'), saveFailed: t('predicate.saveFailed'), askSave: (id) => t('predicate.askSave', id), partLost: t('predicate.partLost'), partLostUnsaved: t('predicate.partLostUnsaved') }),
};
