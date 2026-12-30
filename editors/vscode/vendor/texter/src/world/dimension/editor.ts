/** Dimension TypER: dimension types of a data pack (JSON in a dimension_type folder), in tabs beside a picture of the dimension. */
import { t } from '../../lang.ts';
import type { WorldEditor } from '../feature.ts';

export const dimensionTypes: WorldEditor = {
  kind: 'dimensionTypes',
  folder: 'dimension_type',
  page: 'dimensionType',
  prefix: 'dimension.',
  lens: () => t('dimension.lens'),
  openFirst: () => t('dimension.openFirst'),
  texts: () => ({ tabTitle: t('dimension.tabTitle'), removed: t('dimension.removed'), removedSave: t('dimension.removedSave'), notJson: t('dimension.notJson'), saveFailed: t('dimension.saveFailed'), askSave: (id) => t('dimension.askSave', id) }),
};
